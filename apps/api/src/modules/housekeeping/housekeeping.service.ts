import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { eq, and, sql, desc, asc, inArray, gte, lt, lte, gt, ne, isNotNull, or } from 'drizzle-orm';
import { housekeepingTasks, rooms, reservations, guests, properties, roomTypes, users, userRoles, rolePermissions, serviceRequests } from '@telivityhaip/database';
import { DRIZZLE } from '../../database/database.module';
import { WebhookService, type WebhookPayload } from '../webhook/webhook.service';
import { lockRoomInventory } from '../reservation/room-allocation';
import { RoomStatusService } from '../room/room-status.service';
import { type CreateTaskDto } from './dto/create-task.dto';
import { type UpdateTaskDto } from './dto/update-task.dto';
import { type ListTasksDto } from './dto/list-tasks.dto';
import { type AssignTaskDto } from './dto/assign-task.dto';
import { type AutoAssignDto } from './dto/auto-assign.dto';
import { type CompleteTaskDto } from './dto/complete-task.dto';
import { type InspectTaskDto } from './dto/inspect-task.dto';
import {
  CHECKLIST_TEMPLATES,
  ADA_EXTRA_ITEMS,
  VIP_EXTRA_ITEMS,
} from './checklist-templates';

type HousekeepingTask = typeof housekeepingTasks.$inferSelect;
type TurnoverFields = Pick<Partial<HousekeepingTask>, 'reservationId' | 'turnoverSource' | 'readyBy' | 'vacantAt' | 'vacantBy'>;
const PLANNED_STAY_STATUSES = ['confirmed', 'assigned', 'checked_in', 'stayover', 'due_out'] as const;

function automaticInspectionDelay(settings?: { requireInspection?: unknown; autoInspectionDelayMinutes?: unknown } | null): number | null {
  const delay = settings?.autoInspectionDelayMinutes;
  return settings?.requireInspection !== false && typeof delay === 'number' && Number.isInteger(delay) && delay >= 1 && delay <= 1440
    ? delay : null;
}

@Injectable()
export class HousekeepingService {
  constructor(
    @Inject(DRIZZLE) private readonly db: any,
    private readonly webhookService: WebhookService,
    private readonly roomStatusService: RoomStatusService,
  ) {}

  async create(dto: CreateTaskDto, db = this.db, turnover: TurnoverFields = {}) {
    // FK ownership (security audit #6): verify roomId belongs to dto.propertyId
    // BEFORE generating the checklist or inserting the task. Without this, a
    // caller at property A could create a housekeeping task pointing at a room
    // in property B (and the checklist generator would happily read B's room
    // metadata — though the inner generate() lookups are now also scoped).
    const [room] = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(and(eq(rooms.id, dto.roomId), eq(rooms.propertyId, dto.propertyId)));
    if (!room) {
      throw new BadRequestException(`room ${dto.roomId} not found in this property`);
    }

    let checklist = dto.checklist;
    let priority = dto.priority ?? 0;

    if (!checklist) {
      const generated = await this.generateChecklist(dto.type, dto.roomId, dto.propertyId);
      checklist = generated.items;
      if (generated.isVip && priority <= 0) {
        priority = 5;
      }
    } else {
      const isVip = await this.nextGuestIsVip(dto.roomId, dto.propertyId);
      if (isVip && priority <= 0) {
        priority = 5;
      }
    }

    const [task] = await db
      .insert(housekeepingTasks)
      .values({
        propertyId: dto.propertyId,
        roomId: dto.roomId,
        type: dto.type,
        status: 'pending',
        priority,
        // serviceDate arrives as a YYYY-MM-DD string; the column is a timestamp, so Drizzle
        // needs a Date (a raw string throws "value.toISOString is not a function").
        serviceDate: new Date(dto.serviceDate),
        notes: dto.notes,
        checklist,
        ...turnover,
      })
      .returning();

    return task;
  }

  async findById(id: string, propertyId: string) {
    const results = await this.db
      .select({
        task: housekeepingTasks,
        roomNumber: rooms.number,
        roomFloor: rooms.floor,
        roomBuilding: rooms.building,
      })
      .from(housekeepingTasks)
      .leftJoin(rooms, eq(housekeepingTasks.roomId, rooms.id))
      .where(
        and(
          eq(housekeepingTasks.id, id),
          eq(housekeepingTasks.propertyId, propertyId),
        ),
      );

    if (!results.length) {
      throw new NotFoundException(`Housekeeping task ${id} not found`);
    }

    const { task, roomNumber, roomFloor, roomBuilding } = results[0];
    return {
      ...task,
      room: { number: roomNumber, floor: roomFloor, building: roomBuilding },
    };
  }

  async list(dto: ListTasksDto) {
    const conditions: any[] = [
      eq(housekeepingTasks.propertyId, dto.propertyId),
    ];

    if (dto.status) conditions.push(eq(housekeepingTasks.status, dto.status as any));
    if (dto.type) conditions.push(eq(housekeepingTasks.type, dto.type as any));
    if (dto.assignedTo) conditions.push(eq(housekeepingTasks.assignedTo, dto.assignedTo));
    if (dto.serviceDate) {
      const dayStart = new Date(dto.serviceDate + 'T00:00:00');
      const dayEnd = new Date(dayStart);
      dayEnd.setDate(dayEnd.getDate() + 1);
      conditions.push(gte(housekeepingTasks.serviceDate, dayStart));
      conditions.push(lt(housekeepingTasks.serviceDate, dayEnd));
    }
    if (dto.roomId) conditions.push(eq(housekeepingTasks.roomId, dto.roomId));

    const page = dto.page ?? 1;
    const limit = dto.limit ?? 50;
    const offset = (page - 1) * limit;
    const whereClause = and(...conditions);

    const [rows, countResult] = await Promise.all([
      this.db
        .select({
          task: housekeepingTasks,
          roomNumber: rooms.number,
        })
        .from(housekeepingTasks)
        .leftJoin(rooms, eq(housekeepingTasks.roomId, rooms.id))
        .where(whereClause)
        .orderBy(desc(housekeepingTasks.priority), asc(housekeepingTasks.serviceDate), asc(housekeepingTasks.id))
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(housekeepingTasks)
        .where(whereClause),
    ]);

    const data = rows.map((r: any) => ({
      ...r.task,
      roomNumber: r.roomNumber,
    }));

    return {
      data,
      total: Number(countResult[0]?.count ?? 0),
      page,
      limit,
    };
  }

  async update(id: string, propertyId: string, dto: UpdateTaskDto) {
    const task = await this.findByIdRaw(id, propertyId);

    if (task.status === 'completed' || task.status === 'inspected') {
      throw new BadRequestException(
        `Cannot update task in '${task.status}' status`,
      );
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (dto.priority !== undefined) updates['priority'] = dto.priority;
    if (dto.notes !== undefined) updates['notes'] = dto.notes;
    if (dto.maintenanceRequired !== undefined) updates['maintenanceRequired'] = dto.maintenanceRequired;
    if (dto.maintenanceNotes !== undefined) updates['maintenanceNotes'] = dto.maintenanceNotes;
    if (dto.checklist !== undefined) updates['checklist'] = dto.checklist;

    const [updated] = await this.db
      .update(housekeepingTasks)
      .set(updates)
      .where(
        and(
          eq(housekeepingTasks.id, id),
          eq(housekeepingTasks.propertyId, propertyId),
        ),
      )
      .returning();

    return updated;
  }

  async delete(id: string, propertyId: string) {
    const task = await this.findByIdRaw(id, propertyId);

    const nonDeletable = ['in_progress', 'completed', 'inspected'];
    if (nonDeletable.includes(task.status)) {
      throw new BadRequestException(
        `Cannot delete task in '${task.status}' status`,
      );
    }

    await this.db
      .delete(housekeepingTasks)
      .where(
        and(
          eq(housekeepingTasks.id, id),
          eq(housekeepingTasks.propertyId, propertyId),
        ),
      );

    return { deleted: true };
  }

  async assign(taskId: string, propertyId: string, dto: AssignTaskDto) {
    const task = await this.findByIdRaw(taskId, propertyId);

    if (task.status !== 'pending') {
      throw new BadRequestException(
        `Cannot assign task in '${task.status}' status — must be pending`,
      );
    }

    // Bug 5: atomic conditional claim. Two concurrent assigns both pass the
    // read-then-check above, but only one UPDATE with status='pending'
    // matches. The loser raises ConflictException with precise detail.
    const updated = await this.claimTaskTransition(
      taskId,
      propertyId,
      ['pending'],
      {
        assignedTo: dto.assignedTo,
        assignedAt: new Date(),
        status: 'assigned',
        updatedAt: new Date(),
      },
      'assigned',
    );

    await this.webhookService.emit(
      'housekeeping.task_assigned',
      'housekeeping_task',
      updated.id,
      { assignedTo: dto.assignedTo, roomId: task.roomId, type: task.type },
      propertyId,
    );

    return updated;
  }

  async startTask(taskId: string, propertyId: string, assignee?: string) {
    const original = await this.findByIdRaw(taskId, propertyId);
    const start = async (tx: any, task: HousekeepingTask) => {
      this.requireAssignee(task, assignee);
      if (task.status !== 'assigned') throw new BadRequestException(`Cannot start task in '${task.status}' status — must be assigned`);
      if (task.turnoverSource) {
        if (!task.vacantAt) throw new ConflictException('Confirm departure before starting this clean.');
        const room = await this.assertVacantUnit(tx, task);
        if (!['vacant_dirty', 'clean'].includes(room.status)) throw new ConflictException('The unit is no longer ready to clean.');
      }
      return this.claimTaskTransition(taskId, propertyId, ['assigned'], {
        status: 'in_progress', startedAt: new Date(), updatedAt: new Date(),
      }, 'in_progress', tx, assignee);
    };
    const updated = original.turnoverSource
      ? await this.withTurnoverTask(taskId, propertyId, start)
      : await start(this.db, original);
    await this.emitTaskUpdate(updated);
    return updated;
  }

  async saveWorkerChecklist(id: string, propertyId: string, workerId: string, checklist: NonNullable<HousekeepingTask['checklist']>) {
    const updated = await this.claimTaskTransition(id, propertyId, ['in_progress'], {
      checklist, updatedAt: new Date(),
    }, 'in_progress', this.db, workerId);
    await this.emitTaskUpdate(updated);
  }

  async unassign(taskId: string, propertyId: string) {
    const task = await this.findByIdRaw(taskId, propertyId);

    if (task.status !== 'assigned') {
      throw new BadRequestException(
        `Cannot unassign task in '${task.status}' status — must be assigned`,
      );
    }

    // Bug 5: atomic claim
    const updated = await this.claimTaskTransition(
      taskId,
      propertyId,
      ['assigned'],
      {
        assignedTo: null,
        assignedAt: null,
        status: 'pending',
        updatedAt: new Date(),
      },
      'pending',
    );

    return updated;
  }

  async autoAssign(dto: AutoAssignDto) {
    // Get all pending tasks for this property + date, joined with rooms for sorting
    const tasks = await this.db
      .select({
        taskId: housekeepingTasks.id,
        priority: housekeepingTasks.priority,
        floor: rooms.floor,
        building: rooms.building,
      })
      .from(housekeepingTasks)
      .leftJoin(rooms, eq(housekeepingTasks.roomId, rooms.id))
      .where(
        and(
          eq(housekeepingTasks.propertyId, dto.propertyId),
          eq(housekeepingTasks.serviceDate, new Date(dto.serviceDate)),
          eq(housekeepingTasks.status, 'pending' as any),
        ),
      )
      .orderBy(
        desc(housekeepingTasks.priority),
        asc(rooms.floor),
        asc(rooms.building),
      );

    // Bug 5: each assign() now uses a conditional-update-by-status claim.
    // If another request claimed a task in between the SELECT above and the
    // UPDATE here (e.g. concurrent autoAssign or manual assign), the claim
    // fails and we simply skip that task rather than 500. Order: claim first,
    // webhook after — handled inside assign().
    let assigned = 0;
    for (let i = 0; i < tasks.length; i++) {
      const housekeeper = dto.housekeepers[i % dto.housekeepers.length]!;
      try {
        await this.assign(tasks[i]!.taskId, dto.propertyId, { assignedTo: housekeeper });
        assigned++;
      } catch (err: any) {
        // Task was already claimed by a concurrent caller, or transitioned
        // out of 'pending' between the select and the update — skip.
        if (err instanceof ConflictException || err instanceof BadRequestException) {
          continue;
        }
        throw err;
      }
    }

    return { assigned, total: tasks.length };
  }

  async completeTask(taskId: string, propertyId: string, dto: CompleteTaskDto = {}, assignee?: string) {
    const task = await this.findByIdRaw(taskId, propertyId);

    this.requireAssignee(task, assignee);
    if (task.status !== 'in_progress') {
      throw new BadRequestException(
        `Cannot complete task in '${task.status}' status — must be in_progress`,
      );
    }

    const updates: Record<string, unknown> = {
      status: 'completed',
      completedAt: new Date(),
      updatedAt: new Date(),
    };
    if (dto.checklist) updates['checklist'] = dto.checklist;
    if (dto.notes !== undefined) updates['notes'] = dto.notes;
    if (dto.maintenanceRequired !== undefined) updates['maintenanceRequired'] = dto.maintenanceRequired;
    if (dto.maintenanceNotes !== undefined) updates['maintenanceNotes'] = dto.maintenanceNotes;

    // Check if property requires inspection (needed before claim so we know
    // which terminal status to set atomically)
    const [property] = await this.db
      .select({ settings: properties.settings })
      .from(properties)
      .where(eq(properties.id, propertyId));

    const requireInspection = (property?.settings as any)?.requireInspection ?? true;
    const controlsVacancy = task.type === 'checkout' || task.type === 'inspection';
    if (!requireInspection || !controlsVacancy) {
      // Skip inspection — go straight to inspected
      updates['status'] = 'inspected';
      updates['inspectedAt'] = new Date();
    }

    // Bug 5: atomic claim FIRST — only a task still in_progress may
    // complete, and only one concurrent completion wins. Side effects
    // (room transitions, maintenance task, webhook) run after the claim.
    const complete = async (tx: any, current: HousekeepingTask) => {
      this.requireAssignee(current, assignee);
      return this.claimTaskTransition(taskId, propertyId, ['in_progress'], updates, String(updates['status']), tx, assignee);
    };
    let updated: HousekeepingTask;
    if (task.turnoverSource) {
      const completed = await this.withTurnoverTask(taskId, propertyId, async (tx, current) => {
        const room = await this.assertVacantUnit(tx, current);
        const result = await complete(tx, current);
        if (room.status === 'vacant_dirty') {
          await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'clean', undefined, undefined, tx);
        } else if (room.status !== 'clean') {
          throw new ConflictException('The unit is no longer ready to clean.');
        }
        if (!requireInspection) {
          await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'inspected', undefined, undefined, tx);
          await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'guest_ready', undefined, undefined, tx);
        }
        return { result, previousStatus: room.status };
      });
      updated = completed.result;
      const newStatus = requireInspection ? 'clean' : 'guest_ready';
      if (completed.previousStatus !== newStatus) {
        await this.webhookService.emit('room.status_changed', 'room', task.roomId,
          { previousStatus: completed.previousStatus, newStatus }, propertyId);
      }
    } else {
      updated = await complete(this.db, task);
      if (controlsVacancy) {
        const roomStatus = await this.roomStatusService.getRoomStatus(task.roomId, propertyId);
        if (roomStatus.status === 'vacant_dirty') {
          await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'clean');
        }
        if (!requireInspection) {
          await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'inspected');
          await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'guest_ready');
        }
      }
    }

    await this.webhookService.emit(
      'housekeeping.task_completed',
      'housekeeping_task',
      updated.id,
      { roomId: task.roomId, type: task.type, maintenanceRequired: dto.maintenanceRequired ?? false },
      propertyId,
    );

    // Auto-create maintenance task if flagged
    if (dto.maintenanceRequired) {
      await this.create({
        propertyId,
        roomId: task.roomId,
        type: 'maintenance',
        priority: 5,
        serviceDate: new Date().toISOString().split('T')[0]!,
        notes: dto.maintenanceNotes,
      });
    }

    return updated;
  }

  async inspectionSettings(propertyId: string) {
    const [property] = await this.db.select({ settings: properties.settings })
      .from(properties).where(eq(properties.id, propertyId));
    if (!property) throw new NotFoundException('Property not found.');
    return { delayMinutes: automaticInspectionDelay(property.settings), inspectionRequired: property.settings?.requireInspection !== false };
  }

  async setInspectionSettings(propertyId: string, delayMinutes: number | null) {
    const newSettings = delayMinutes === null
      ? sql`coalesce(${properties.settings}, '{}'::jsonb) - 'autoInspectionDelayMinutes'`
      : sql`jsonb_set(coalesce(${properties.settings}, '{}'::jsonb), '{autoInspectionDelayMinutes}', to_jsonb(${delayMinutes}::int))`;
    const [property] = await this.db.update(properties).set({ settings: newSettings, updatedAt: new Date() })
      .where(and(eq(properties.id, propertyId), delayMinutes === null ? undefined
        : sql`(${properties.settings}->>'requireInspection') IS DISTINCT FROM 'false'`))
      .returning({ settings: properties.settings });
    if (!property) throw new ConflictException('Automatic inspection is available when the property requires inspection.');
    return { delayMinutes: automaticInspectionDelay(property.settings), inspectionRequired: property.settings?.requireInspection !== false };
  }

  async autoInspectDueRooms(propertyId: string, now = new Date()) {
    const { delayMinutes } = await this.inspectionSettings(propertyId);
    if (delayMinutes === null) return 0;
    const cutoff = new Date(now.getTime() - delayMinutes * 60_000);
    const candidates: { id: string }[] = await this.db.selectDistinctOn([housekeepingTasks.roomId], {
      id: housekeepingTasks.id,
    }).from(housekeepingTasks).innerJoin(rooms, and(eq(rooms.id, housekeepingTasks.roomId),
      eq(rooms.propertyId, propertyId), eq(rooms.status, 'clean'), eq(rooms.isActive, true)))
      .where(and(eq(housekeepingTasks.propertyId, propertyId), eq(housekeepingTasks.status, 'completed'),
        inArray(housekeepingTasks.type, ['checkout', 'inspection']), lte(housekeepingTasks.completedAt, cutoff)))
      .orderBy(asc(housekeepingTasks.roomId), desc(housekeepingTasks.completedAt), desc(housekeepingTasks.id));
    let passed = 0;
    for (const { id } of candidates) {
      try {
        const updated = await this.withTurnoverTask(id, propertyId, async (tx, task) => {
          const [property] = await tx.select({ settings: properties.settings })
            .from(properties).where(and(eq(properties.id, propertyId), eq(properties.isActive, true))).for('share');
          const delay = automaticInspectionDelay(property?.settings);
          if (delay === null || task.status !== 'completed' || !task.completedAt || task.maintenanceRequired ||
              task.completedAt.getTime() + delay * 60_000 > now.getTime()) return;
          const room = await this.assertVacantUnit(tx, task);
          if (room.status !== 'clean') return;

          const [newerWork] = await tx.select({ id: housekeepingTasks.id }).from(housekeepingTasks).where(and(
            eq(housekeepingTasks.propertyId, propertyId), eq(housekeepingTasks.roomId, task.roomId),
            ne(housekeepingTasks.id, id), inArray(housekeepingTasks.type, ['checkout', 'inspection', 'maintenance']),
            or(
              and(inArray(housekeepingTasks.status, ['completed', 'inspected']), gt(housekeepingTasks.completedAt, task.completedAt)),
              eq(housekeepingTasks.status, 'in_progress'),
              and(eq(housekeepingTasks.type, 'maintenance'), inArray(housekeepingTasks.status, ['pending', 'assigned'])),
            ),
          )).limit(1);
          if (newerWork) return;
          const [issue] = await tx.select({ id: serviceRequests.id }).from(serviceRequests).where(and(
            eq(serviceRequests.propertyId, propertyId), eq(serviceRequests.roomId, task.roomId),
            eq(serviceRequests.type, 'maintenance'), inArray(serviceRequests.status, ['open', 'in_progress']),
          )).limit(1);
          if (issue) return;

          const result = await this.claimTaskTransition(id, propertyId, ['completed'], {
            status: 'inspected', inspectedAt: now, inspectedBy: null, autoInspected: true, updatedAt: now,
          }, 'inspected', tx);
          await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'inspected', undefined, undefined, tx);
          await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'guest_ready', undefined, undefined, tx);
          return result;
        });
        if (updated) {
          await this.webhookService.emit('room.status_changed', 'room', updated.roomId,
            { previousStatus: 'clean', newStatus: 'guest_ready' }, propertyId);
          await this.webhookService.emit('housekeeping.task_updated', 'housekeeping_task', updated.id,
            { status: 'inspected', method: 'automatic', roomId: updated.roomId }, propertyId);
          passed++;
        }
      } catch (error) {
        if (!(error instanceof ConflictException || error instanceof NotFoundException)) throw error;
      }
    }
    return passed;
  }

  async inspectTask(taskId: string, propertyId: string, dto: InspectTaskDto) {
    const task = await this.findByIdRaw(taskId, propertyId);

    if (task.status !== 'completed') {
      throw new BadRequestException(
        `Cannot inspect task in '${task.status}' status — must be completed`,
      );
    }

    if (dto.passed) {
      const updates: Record<string, unknown> = {
        status: 'inspected',
        inspectedBy: dto.inspectedBy,
        inspectedAt: new Date(),
        updatedAt: new Date(),
      };
      if (dto.checklist) updates['checklist'] = dto.checklist;
      if (dto.notes !== undefined) updates['notes'] = dto.notes;

      if (task.turnoverSource) {
        const updated = await this.withTurnoverTask(taskId, propertyId, async (tx, current) => {
          const room = await this.assertVacantUnit(tx, current);
          if (room.status !== 'clean') throw new ConflictException('This unit is no longer ready for inspection.');
          const result = await this.claimTaskTransition(taskId, propertyId, ['completed'], updates, 'inspected', tx);
          await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'inspected', undefined, undefined, tx);
          await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'guest_ready', undefined, undefined, tx);
          return result;
        });
        await this.webhookService.emit('room.status_changed', 'room', task.roomId,
          { previousStatus: 'clean', newStatus: 'guest_ready' }, propertyId);
        await this.emitTaskUpdate(updated);
        return updated;
      }

      const updated = await this.claimTaskTransition(taskId, propertyId, ['completed'], updates, 'inspected');
      await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'inspected');
      await this.roomStatusService.transitionStatus(task.roomId, propertyId, 'guest_ready');

      return updated;
    }

    // Failed inspection — reset task for re-cleaning
    const updates: Record<string, unknown> = {
      status: 'pending',
      assignedTo: null,
      assignedAt: null,
      startedAt: null,
      completedAt: null,
      updatedAt: new Date(),
    };
    if (dto.notes) {
      updates['notes'] = `Inspector notes: ${dto.notes}${task.notes ? `\n${task.notes}` : ''}`;
    }

    // Bug 5: atomic claim from 'completed'
    const updated = await this.claimTaskTransition(
      taskId,
      propertyId,
      ['completed'],
      updates,
      'pending',
    );

    // Room stays at 'clean' — no transition (clean → vacant_dirty not valid)
    return updated;
  }

  async skipTask(taskId: string, propertyId: string, reason?: string) {
    const task = await this.findByIdRaw(taskId, propertyId);

    if (task.status !== 'pending' && task.status !== 'assigned') {
      throw new BadRequestException(
        `Cannot skip task in '${task.status}' status — must be pending or assigned`,
      );
    }

    // Bug 5: atomic claim — only pending/assigned can skip
    const updated = await this.claimTaskTransition(
      taskId,
      propertyId,
      ['pending', 'assigned'],
      {
        status: 'skipped',
        notes: reason ? `Skipped: ${reason}` : task.notes,
        updatedAt: new Date(),
      },
      'skipped',
    );

    return updated;
  }

  /**
   * Atomic state-machine transition for housekeeping tasks (Bug 5,
   * PR-A pattern). See ReservationService.claimTransition for rationale.
   */
  private async claimTaskTransition(
    taskId: string,
    propertyId: string,
    allowedFromStatuses: string[],
    updateData: Record<string, unknown>,
    targetStatus: string,
    db = this.db,
    assignee?: string,
  ): Promise<HousekeepingTask> {
    const statusCondition = allowedFromStatuses.length === 1
      ? eq(housekeepingTasks.status, allowedFromStatuses[0]! as any)
      : inArray(housekeepingTasks.status, allowedFromStatuses as any);

    const claimed = await db
      .update(housekeepingTasks)
      .set(updateData)
      .where(
        and(
          eq(housekeepingTasks.id, taskId),
          eq(housekeepingTasks.propertyId, propertyId),
          statusCondition,
          assignee ? eq(housekeepingTasks.assignedTo, assignee) : undefined,
        ),
      )
      .returning();

    if (claimed && claimed.length > 0) {
      return claimed[0];
    }

    const [current] = await db
      .select()
      .from(housekeepingTasks)
      .where(
        and(
          eq(housekeepingTasks.id, taskId),
          eq(housekeepingTasks.propertyId, propertyId),
        ),
      );
    if (!current || (assignee && current.assignedTo !== assignee)) {
      throw new NotFoundException(`Housekeeping task ${taskId} not found`);
    }
    throw new ConflictException(
      `Cannot transition task from '${current.status}' to '${targetStatus}' ` +
      `(concurrent modification? expected one of: ${allowedFromStatuses.join(', ')})`,
    );
  }

  // propertyId is REQUIRED so the room/reservation reads below stay tenant-scoped:
  // roomId comes from the request body, so without an `eq(...propertyId)` filter a
  // caller at property A could pass a roomId from property B and leak that room's
  // ADA status / next-guest VIP level (cross-tenant IDOR).
  private async nextGuestIsVip(roomId: string, propertyId: string): Promise<boolean> {
    const [nextReservation] = await this.db
      .select({ vipLevel: guests.vipLevel })
      .from(reservations)
      .leftJoin(guests, eq(reservations.guestId, guests.id))
      .where(
        and(
          eq(reservations.roomId, roomId),
          eq(reservations.propertyId, propertyId),
          inArray(reservations.status, ['confirmed', 'assigned'] as any),
        ),
      )
      .orderBy(asc(reservations.arrivalDate))
      .limit(1);

    return !!(nextReservation?.vipLevel && nextReservation.vipLevel !== 'none');
  }

  private async generateChecklist(
    taskType: string,
    roomId: string,
    propertyId: string,
  ): Promise<{ items: Array<{ item: string; checked: boolean; notes?: string }>; isVip: boolean }> {
    const template = CHECKLIST_TEMPLATES[taskType];
    if (!template) return { items: [], isVip: false };

    const items = template.map((item) => ({ ...item }));

    // Check if room is ADA accessible (scoped to the property)
    const [room] = await this.db
      .select({ isAccessible: rooms.isAccessible })
      .from(rooms)
      .where(and(eq(rooms.id, roomId), eq(rooms.propertyId, propertyId)));

    if (room?.isAccessible) {
      items.push(...ADA_EXTRA_ITEMS.map((item) => ({ ...item })));
    }

    const isVip = await this.nextGuestIsVip(roomId, propertyId);
    if (isVip) {
      items.push(...VIP_EXTRA_ITEMS.map((item) => ({ ...item })));
    }

    return { items, isVip };
  }

  async getDashboard(propertyId: string, serviceDate?: string) {
    const resolvedDate = await this.resolveServiceDate(propertyId, serviceDate);
    const { dayStart, dayEnd } = this.serviceDateDayRange(resolvedDate);

    // Room summary
    const roomSummaryRaw = await this.roomStatusService.getPropertyRoomSummary(propertyId);
    const roomSummary: Record<string, number> = {
      total: 0,
      vacant_clean: 0,
      vacant_dirty: 0,
      clean: 0,
      inspected: 0,
      guest_ready: 0,
      occupied: 0,
      out_of_order: 0,
      out_of_service: 0,
    };
    for (const row of roomSummaryRaw) {
      const count = Number(row.count);
      roomSummary[row.status] = count;
      roomSummary['total'] = (roomSummary['total'] ?? 0) + count;
    }

    // Task summary
    const taskSummaryRaw = await this.db
      .select({
        status: housekeepingTasks.status,
        count: sql<number>`count(*)::int`,
      })
      .from(housekeepingTasks)
      .where(
        and(
          eq(housekeepingTasks.propertyId, propertyId),
          gte(housekeepingTasks.serviceDate, dayStart),
          lt(housekeepingTasks.serviceDate, dayEnd),
        ),
      )
      .groupBy(housekeepingTasks.status);

    const taskSummary: Record<string, number> = {
      total: 0, pending: 0, assigned: 0, in_progress: 0, completed: 0, inspected: 0, skipped: 0,
    };
    for (const row of taskSummaryRaw) {
      const count = Number(row.count);
      taskSummary[row.status] = count;
      taskSummary['total'] = (taskSummary['total'] ?? 0) + count;
    }

    // Housekeeper summary
    const housekeeperSummary = await this.db
      .select({
        housekeeperId: housekeepingTasks.assignedTo,
        tasksAssigned: sql<number>`count(*)::int`,
        tasksCompleted: sql<number>`count(*) filter (where ${housekeepingTasks.status} in ('completed', 'inspected'))::int`,
        tasksInProgress: sql<number>`count(*) filter (where ${housekeepingTasks.status} = 'in_progress')::int`,
        avgTurnTimeMinutes: sql<number>`avg(extract(epoch from (${housekeepingTasks.completedAt} - ${housekeepingTasks.startedAt})) / 60)`,
      })
      .from(housekeepingTasks)
      .where(
        and(
          eq(housekeepingTasks.propertyId, propertyId),
          gte(housekeepingTasks.serviceDate, dayStart),
          lt(housekeepingTasks.serviceDate, dayEnd),
          sql`${housekeepingTasks.assignedTo} is not null`,
        ),
      )
      .groupBy(housekeepingTasks.assignedTo);

    // Urgent rooms — high priority or maintenance flagged
    const urgentRooms = await this.db
      .select({
        roomId: housekeepingTasks.roomId,
        roomNumber: rooms.number,
        floor: rooms.floor,
        status: rooms.status,
        taskStatus: housekeepingTasks.status,
        priority: housekeepingTasks.priority,
        maintenanceRequired: housekeepingTasks.maintenanceRequired,
      })
      .from(housekeepingTasks)
      .leftJoin(rooms, eq(housekeepingTasks.roomId, rooms.id))
      .where(
        and(
          eq(housekeepingTasks.propertyId, propertyId),
          gte(housekeepingTasks.serviceDate, dayStart),
          lt(housekeepingTasks.serviceDate, dayEnd),
          sql`(${housekeepingTasks.priority} >= 5 or ${housekeepingTasks.maintenanceRequired} = true)`,
        ),
      )
      .orderBy(desc(housekeepingTasks.priority));

    return {
      date: resolvedDate,
      roomSummary,
      taskSummary,
      housekeeperSummary: housekeeperSummary.map((h: any) => ({
        ...h,
        avgTurnTimeMinutes: h.avgTurnTimeMinutes ? Number(h.avgTurnTimeMinutes) : null,
      })),
      urgentRooms: urgentRooms.map((r: any) => ({
        roomId: r.roomId,
        roomNumber: r.roomNumber,
        floor: r.floor,
        status: r.status,
        taskStatus: r.taskStatus,
        priority: r.priority,
        reason: r.maintenanceRequired ? 'maintenance flagged' : 'high priority',
      })),
    };
  }

  async getAnalytics(propertyId: string, startDate?: string, endDate?: string) {
    const period = await this.resolveAnalyticsPeriod(propertyId, startDate, endDate);
    const { dayStart } = this.serviceDateDayRange(period.start);
    const { dayEnd } = this.serviceDateDayRange(period.end);

    const baseWhere = and(
      eq(housekeepingTasks.propertyId, propertyId),
      gte(housekeepingTasks.serviceDate, dayStart),
      lt(housekeepingTasks.serviceDate, dayEnd),
      sql`${housekeepingTasks.status} in ('completed', 'inspected')`,
    );

    // Overall metrics
    const metrics = (await this.db
      .select({
        avgTurnTimeMinutes: sql<number>`avg(extract(epoch from (${housekeepingTasks.completedAt} - ${housekeepingTasks.startedAt})) / 60)`,
        medianTurnTimeMinutes: sql<number>`percentile_cont(0.5) within group (order by extract(epoch from (${housekeepingTasks.completedAt} - ${housekeepingTasks.startedAt})) / 60)`,
        totalTasksCompleted: sql<number>`count(*)::int`,
        maintenanceIssueCount: sql<number>`count(*) filter (where ${housekeepingTasks.maintenanceRequired} = true)::int`,
        inspectedCount: sql<number>`count(*) filter (where ${housekeepingTasks.status} = 'inspected')::int`,
      })
      .from(housekeepingTasks)
      .where(baseWhere))[0] ?? {
      avgTurnTimeMinutes: 0,
      medianTurnTimeMinutes: 0,
      totalTasksCompleted: 0,
      maintenanceIssueCount: 0,
      inspectedCount: 0,
    };

    // Tasks by type
    const tasksByTypeRaw = await this.db
      .select({
        type: housekeepingTasks.type,
        count: sql<number>`count(*)::int`,
      })
      .from(housekeepingTasks)
      .where(baseWhere)
      .groupBy(housekeepingTasks.type);

    const tasksByType: Record<string, number> = {};
    for (const row of tasksByTypeRaw) {
      tasksByType[row.type] = Number(row.count);
    }

    // By room type
    const byRoomType = await this.db
      .select({
        roomTypeName: roomTypes.name,
        avgTurnTimeMinutes: sql<number>`avg(extract(epoch from (${housekeepingTasks.completedAt} - ${housekeepingTasks.startedAt})) / 60)`,
        taskCount: sql<number>`count(*)::int`,
      })
      .from(housekeepingTasks)
      .leftJoin(rooms, eq(housekeepingTasks.roomId, rooms.id))
      .leftJoin(roomTypes, eq(rooms.roomTypeId, roomTypes.id))
      .where(baseWhere)
      .groupBy(roomTypes.name);

    // By housekeeper
    const byHousekeeper = await this.db
      .select({
        housekeeperId: housekeepingTasks.assignedTo,
        tasksCompleted: sql<number>`count(*)::int`,
        avgTurnTimeMinutes: sql<number>`avg(extract(epoch from (${housekeepingTasks.completedAt} - ${housekeepingTasks.startedAt})) / 60)`,
      })
      .from(housekeepingTasks)
      .where(
        and(baseWhere, sql`${housekeepingTasks.assignedTo} is not null`),
      )
      .groupBy(housekeepingTasks.assignedTo);

    const total = Number(metrics.totalTasksCompleted ?? 0);
    const inspectionPassRate = total > 0 ? Number(metrics.inspectedCount ?? 0) / total : 0;
    const maintenanceIssueRate = total > 0 ? Number(metrics.maintenanceIssueCount ?? 0) / total : 0;

    // Distinct housekeepers
    const housekeeperCount = byHousekeeper.length || 1;

    return {
      period: { start: period.start, end: period.end },
      metrics: {
        avgTurnTimeMinutes: metrics.avgTurnTimeMinutes ? Number(metrics.avgTurnTimeMinutes) : 0,
        medianTurnTimeMinutes: metrics.medianTurnTimeMinutes ? Number(metrics.medianTurnTimeMinutes) : 0,
        totalTasksCompleted: total,
        tasksByType,
        inspectionPassRate,
        maintenanceIssueRate,
        avgTasksPerHousekeeper: total / housekeeperCount,
      },
      byRoomType: byRoomType.map((r: any) => ({
        roomTypeName: r.roomTypeName,
        avgTurnTimeMinutes: r.avgTurnTimeMinutes ? Number(r.avgTurnTimeMinutes) : 0,
        taskCount: Number(r.taskCount),
      })),
      byHousekeeper: byHousekeeper.map((h: any) => ({
        housekeeperId: h.housekeeperId,
        tasksCompleted: Number(h.tasksCompleted),
        avgTurnTimeMinutes: h.avgTurnTimeMinutes ? Number(h.avgTurnTimeMinutes) : 0,
      })),
    };
  }

  /**
   * Ops forecast for a service date: expected checkout vs stayover task volumes
   * derived from in-house reservations (same signals as generate-stayover-tasks).
   */
  async getOpsForecast(propertyId: string, date: string) {
    const inHouseStatuses = ['assigned', 'checked_in', 'stayover', 'due_out'] as const;
    const baseWhere = and(
      eq(reservations.propertyId, propertyId),
      inArray(reservations.status, [...inHouseStatuses]),
      sql`${reservations.roomId} is not null`,
    );

    const [checkoutRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(reservations)
      .where(and(baseWhere, eq(reservations.departureDate, date)));

    const [stayoverRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(reservations)
      .where(
        and(
          baseWhere,
          lte(reservations.arrivalDate, date),
          gt(reservations.departureDate, date),
        ),
      );

    return {
      date,
      expectedCheckouts: Number(checkoutRow?.count ?? 0),
      expectedStayovers: Number(stayoverRow?.count ?? 0),
    };
  }

  async generateStayoverTasks(propertyId: string, serviceDate: string) {
    const occupiedRooms = await this.roomStatusService.getRoomsByStatus(propertyId, 'occupied');

    let created = 0;
    let skipped = 0;

    for (const room of occupiedRooms) {
      // Check if a stayover task already exists for this room + date
      const [existing] = await this.db
        .select({ id: housekeepingTasks.id })
        .from(housekeepingTasks)
        .where(
          and(
            eq(housekeepingTasks.propertyId, propertyId),
            eq(housekeepingTasks.roomId, room.id),
            eq(housekeepingTasks.serviceDate, new Date(serviceDate)),
            eq(housekeepingTasks.type, 'stayover' as any),
          ),
        );

      if (existing) {
        skipped++;
        continue;
      }

      await this.create({
        propertyId,
        roomId: room.id,
        type: 'stayover',
        priority: 0,
        serviceDate,
      });
      created++;
    }

    return { created, skipped };
  }

  async scheduleTurnover(propertyId: string, roomId: string, serviceDate: string, source: string, readyBy?: string) {
    await this.resolveServiceDate(propertyId, serviceDate);
    if (serviceDate < await this.getPropertyBusinessDate(propertyId)) throw new BadRequestException('Choose today or a future departure date.');
    const task = await this.db.transaction(async (tx: any) => {
      await this.lockTurnoverRoom(tx, roomId, propertyId);
      const existing = await this.findUnitTurnover(tx, propertyId, roomId, serviceDate);
      if (existing) {
        if (existing.turnoverSource && existing.turnoverSource !== source) {
          throw new ConflictException('This unit already has a turnover for that date.');
        }
        if (!['pending', 'assigned'].includes(existing.status) || existing.vacantAt) return existing;
        const [updated] = await tx.update(housekeepingTasks).set({ turnoverSource: source, readyBy: readyBy ?? null })
          .where(eq(housekeepingTasks.id, existing.id)).returning();
        return updated;
      }
      return this.create({ propertyId, roomId, serviceDate, type: 'checkout' }, tx, { turnoverSource: source, readyBy });
    });
    await this.emitTaskUpdate(task);
    return task;
  }

  async editTurnover(id: string, propertyId: string, serviceDate: string, readyBy?: string) {
    await this.resolveServiceDate(propertyId, serviceDate);
    const task = await this.db.transaction(async (tx: any) => {
      const current = await this.findByIdRaw(id, propertyId, tx);
      await this.lockTurnoverRoom(tx, current.roomId, propertyId);
      const latest = await this.findByIdRaw(id, propertyId, tx);
      if (latest.roomId !== current.roomId) throw new ConflictException('The unit changed. Refresh the turnover.');
      if (!latest.turnoverSource || latest.vacantAt || !['pending', 'assigned'].includes(latest.status)) {
        throw new ConflictException('Only a turnover waiting for departure can be edited.');
      }
      if (latest.reservationId && this.taskDate(latest) !== serviceDate) {
        throw new BadRequestException('Change the departure date on the reservation.');
      }
      const other = await this.findUnitTurnover(tx, propertyId, latest.roomId, serviceDate);
      if (other && other.id !== id) throw new ConflictException('This unit already has a turnover for that date.');
      return this.claimTaskTransition(id, propertyId, ['pending', 'assigned'], {
        serviceDate: new Date(serviceDate), readyBy: readyBy ?? null, updatedAt: new Date(),
      }, 'scheduled', tx);
    });
    await this.emitTaskUpdate(task);
    return task;
  }

  async confirmVacant(id: string, propertyId: string, actor: string | null, assignee?: string) {
    const { task, previousStatus } = await this.withTurnoverTask(id, propertyId, async (tx, current) => {
      this.requireAssignee(current, assignee);
      if (!current.turnoverSource || current.reservationId) {
        throw new BadRequestException('Release a reservation turnover by recording checkout.');
      }
      if (current.vacantAt) return { task: current, previousStatus: undefined };
      if (!['pending', 'assigned'].includes(current.status)) throw new ConflictException('This turnover cannot be released.');
      const today = await this.getPropertyBusinessDate(propertyId, tx);
      if (this.taskDate(current) > today) throw new BadRequestException('The turnover is scheduled for a future date.');
      const room = await this.assertVacantUnit(tx, current);
      if (room.status !== 'vacant_dirty') {
        // An external guest can leave while the PMS room still says guest ready.
        // Confirming vacancy changes this unit only, never a reservation or its inventory.
        await tx.update(rooms).set({ status: 'vacant_dirty', updatedAt: new Date() })
          .where(and(eq(rooms.id, current.roomId), eq(rooms.propertyId, propertyId)));
      }
      const task = await this.claimTaskTransition(id, propertyId, ['pending', 'assigned'], {
        vacantAt: new Date(), vacantBy: actor, updatedAt: new Date(),
      }, 'released', tx, assignee);
      return { task, previousStatus: room.status === 'vacant_dirty' ? undefined : room.status };
    });
    if (previousStatus) {
      await this.webhookService.emit('room.status_changed', 'room', task.roomId,
        { previousStatus, newStatus: 'vacant_dirty', turnoverTaskId: task.id }, propertyId);
    }
    await this.emitTaskUpdate(task);
    return task;
  }

  async listCleaners(propertyId: string) {
    return this.db.selectDistinct({ id: users.id, name: users.name }).from(userRoles)
      .innerJoin(users, and(eq(users.id, userRoles.userId), eq(users.status, 'active')))
      .innerJoin(rolePermissions, and(eq(rolePermissions.roleId, userRoles.roleId),
        eq(rolePermissions.propertyId, userRoles.propertyId), eq(rolePermissions.permissionKey, 'housekeeping.work')))
      .where(eq(userRoles.propertyId, propertyId)).orderBy(asc(users.name));
  }

  async turnoverList(propertyId: string, date?: string) {
    const start = await this.resolveServiceDate(propertyId, date);
    const end = this.addDays(start, 7);
    const range = and(eq(housekeepingTasks.propertyId, propertyId), eq(housekeepingTasks.type, 'checkout'),
      gte(housekeepingTasks.serviceDate, new Date(start)), lt(housekeepingTasks.serviceDate, new Date(end)));
    const rows = await this.db.select({
      task: housekeepingTasks, roomNumber: rooms.number, assigneeName: users.name, scheduledDeparture: reservations.departureDate,
    }).from(housekeepingTasks)
      .innerJoin(rooms, and(eq(rooms.id, housekeepingTasks.roomId), eq(rooms.propertyId, propertyId)))
      .leftJoin(users, eq(users.id, housekeepingTasks.assignedTo))
      .leftJoin(reservations, and(eq(reservations.id, housekeepingTasks.reservationId), eq(reservations.propertyId, propertyId)))
      .where(range).orderBy(asc(housekeepingTasks.serviceDate), asc(rooms.number));
    const details = await this.planningDetails(propertyId, rows.map((row: any) => row.task), start);
    return { start, today: await this.getPropertyBusinessDate(propertyId), tasks: rows.map((row: any, i: number) => ({
      ...row.task, ...details[i], roomNumber: row.roomNumber, assigneeName: row.assigneeName,
      scheduledDeparture: row.scheduledDeparture ?? this.taskDate(row.task),
    })) };
  }

  async planningDetails(propertyId: string, tasks: HousekeepingTask[], from: string) {
    if (!tasks.length) return [];
    const [property] = await this.db.select({ checkInTime: properties.checkInTime })
      .from(properties).where(eq(properties.id, propertyId));
    const arrivals: { roomId: string; arrivalDate: string; id: string }[] = await this.db.select({
      roomId: reservations.roomId, arrivalDate: reservations.arrivalDate, id: reservations.id,
    }).from(reservations).where(and(eq(reservations.propertyId, propertyId),
      inArray(reservations.roomId, [...new Set(tasks.map(task => task.roomId))]),
      inArray(reservations.status, [...PLANNED_STAY_STATUSES]), gte(reservations.arrivalDate, from)))
      .orderBy(asc(reservations.arrivalDate));
    return tasks.map(task => {
      const date = this.taskDate(task);
      const next = arrivals.find(arrival => arrival.roomId === task.roomId &&
        arrival.id !== task.reservationId && arrival.arrivalDate >= date);
      const sameDay = next?.arrivalDate === date;
      return { date, nextArrival: next?.arrivalDate ?? null, sameDay: sameDay || !!task.readyBy,
        readyBy: task.readyBy ?? (sameDay ? property?.checkInTime ?? '15:00' : null) };
    });
  }

  @OnEvent('reservation.confirmed')
  @OnEvent('reservation.room_assigned')
  @OnEvent('reservation.room_moved')
  @OnEvent('reservation.modified')
  @OnEvent('reservation.checked_in')
  @OnEvent('reservation.checked_out')
  @OnEvent('reservation.cancelled')
  @OnEvent('reservation.no_show')
  async syncReservationTurnover(event: WebhookPayload) {
    if (!event.propertyId) return;
    await this.reconcileTurnover(event.propertyId, event.entityId);
  }

  async reconcileTurnover(propertyId: string, reservationId: string) {
    const task = await this.db.transaction(async (tx: any) => {
      const [stay] = await tx.select().from(reservations).where(and(
        eq(reservations.propertyId, propertyId), eq(reservations.id, reservationId),
      )).for('update');
      if (!stay) return;
      const [linked] = await tx.select().from(housekeepingTasks).where(and(
        eq(housekeepingTasks.propertyId, propertyId), eq(housekeepingTasks.reservationId, reservationId),
        ne(housekeepingTasks.status, 'skipped'),
      ));
      if (linked && ['in_progress', 'completed', 'inspected'].includes(linked.status)) return;
      if (!stay.roomId || ![...PLANNED_STAY_STATUSES, 'checked_out'].includes(stay.status)) {
        if (linked && !linked.vacantAt) return this.claimTaskTransition(linked.id, propertyId, ['pending', 'assigned'], {
          status: 'skipped', updatedAt: new Date(),
        }, 'skipped', tx);
        return;
      }
      const roomIds = [...new Set<string>(linked ? [linked.roomId, stay.roomId] : [stay.roomId])].sort();
      for (const roomId of roomIds) await this.lockTurnoverRoom(tx, roomId, propertyId);
      const current = linked ? await this.findByIdRaw(linked.id, propertyId, tx) : undefined;
      if (current && !['pending', 'assigned'].includes(current.status)) return;
      const checkedOut = stay.status === 'checked_out';
      const date = checkedOut ? await this.getPropertyBusinessDate(propertyId, tx, stay.checkedOutAt ?? new Date()) : stay.departureDate;
      const existing = await this.findUnitTurnover(tx, propertyId, stay.roomId, date);
      if (existing?.reservationId && existing.reservationId !== reservationId) {
        throw new ConflictException('Another reservation already has a turnover for this unit and day.');
      }
      const vacancy = checkedOut ? { vacantAt: stay.checkedOutAt ?? new Date(), vacantBy: null } : {};
      if (!current && !existing) {
        return this.create({ propertyId, roomId: stay.roomId, serviceDate: date, type: 'checkout' }, tx,
          { turnoverSource: 'reservation', reservationId, ...vacancy });
      }
      if (current && existing && current.id !== existing.id) {
        if (!['pending', 'assigned'].includes(existing.status)) {
          // A manual clean was already fulfilled on the actual departure date.
          await this.claimTaskTransition(current.id, propertyId, ['pending', 'assigned'],
            { status: 'skipped', updatedAt: new Date() }, 'skipped', tx);
          return existing;
        }
        await this.claimTaskTransition(existing.id, propertyId, ['pending', 'assigned'],
          { status: 'skipped', updatedAt: new Date() }, 'skipped', tx);
      }
      const target = current ?? existing;
      if (!target || !['pending', 'assigned'].includes(target.status)) return;
      const moved = target.roomId !== stay.roomId;
      if (target.reservationId === reservationId && !moved && this.taskDate(target) === date &&
          (!checkedOut || target.vacantAt)) return;
      return this.claimTaskTransition(target.id, propertyId, ['pending', 'assigned'], {
        roomId: stay.roomId, serviceDate: new Date(date), reservationId, turnoverSource: 'reservation',
        ...(moved ? { assignedTo: null, assignedAt: null, status: 'pending', vacantAt: null, vacantBy: null } : {}),
        ...vacancy, updatedAt: new Date(),
      }, 'scheduled', tx);
    });
    if (task) await this.emitTaskUpdate(task);
  }

  async syncUpcomingTurnovers(propertyId: string) {
    const today = await this.getPropertyBusinessDate(propertyId);
    const upcoming: { id: string }[] = await this.db.select({ id: reservations.id }).from(reservations).where(and(
      eq(reservations.propertyId, propertyId), inArray(reservations.status, [...PLANNED_STAY_STATUSES]),
      isNotNull(reservations.roomId), gte(reservations.departureDate, today), lt(reservations.departureDate, this.addDays(today, 30)),
    ));
    const unreleased: { reservationId: string }[] = await this.db.select({ reservationId: housekeepingTasks.reservationId })
      .from(housekeepingTasks).where(and(eq(housekeepingTasks.propertyId, propertyId),
        inArray(housekeepingTasks.status, ['pending', 'assigned']), isNotNull(housekeepingTasks.reservationId),
        sql`${housekeepingTasks.vacantAt} IS NULL`));
    const ids = new Set([...upcoming.map(stay => stay.id), ...unreleased.map(task => task.reservationId)]);
    for (const id of ids) await this.reconcileTurnover(propertyId, id);

  }

  private taskDate(task: HousekeepingTask) {
    return task.serviceDate.toISOString().slice(0, 10);
  }

  private async findUnitTurnover(tx: any, propertyId: string, roomId: string, date: string): Promise<HousekeepingTask | undefined> {
    const [task] = await tx.select().from(housekeepingTasks).where(and(
      eq(housekeepingTasks.propertyId, propertyId), eq(housekeepingTasks.roomId, roomId),
      eq(housekeepingTasks.type, 'checkout'), eq(housekeepingTasks.serviceDate, new Date(date)),
      ne(housekeepingTasks.status, 'skipped'),
    )).orderBy(sql`(${housekeepingTasks.turnoverSource} IS NOT NULL) DESC`, asc(housekeepingTasks.createdAt)).limit(1);
    return task;
  }

  private async lockTurnoverRoom(tx: any, roomId: string, propertyId: string) {
    const [room] = await tx.select().from(rooms).where(and(eq(rooms.id, roomId), eq(rooms.propertyId, propertyId))).for('update');
    if (!room?.isActive) throw new NotFoundException('The unit is unavailable in this property.');
    return room;
  }

  private async withTurnoverTask<T>(id: string, propertyId: string, action: (tx: any, task: HousekeepingTask) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx: any) => {
      const first = await this.findByIdRaw(id, propertyId, tx);
      const [room] = await tx.select({ roomTypeId: rooms.roomTypeId }).from(rooms)
        .where(and(eq(rooms.id, first.roomId), eq(rooms.propertyId, propertyId)));
      if (!room) throw new NotFoundException('The unit is unavailable.');
      await lockRoomInventory(tx, propertyId, room.roomTypeId);
      await this.lockTurnoverRoom(tx, first.roomId, propertyId);
      const fresh = await this.findByIdRaw(id, propertyId, tx);
      if (fresh.roomId !== first.roomId) throw new ConflictException('The unit changed. Refresh the job.');
      return action(tx, fresh);
    });
  }

  private async assertVacantUnit(tx: any, task: HousekeepingTask) {
    const room = await this.lockTurnoverRoom(tx, task.roomId, task.propertyId);
    if (['occupied', 'out_of_order', 'out_of_service'].includes(room.status)) {
      throw new ConflictException('The unit is occupied or out of service.');
    }
    const [occupied] = await tx.select({ id: reservations.id }).from(reservations).where(and(
      eq(reservations.propertyId, task.propertyId), eq(reservations.roomId, task.roomId),
      inArray(reservations.status, ['checked_in', 'stayover', 'due_out']),
    )).limit(1);
    if (occupied) throw new ConflictException('The unit still has a checked-in guest.');
    return room;
  }

  private requireAssignee(task: HousekeepingTask, assignee?: string) {
    if (assignee && task.assignedTo !== assignee) throw new NotFoundException('Cleaning job not found.');
  }

  async emitTaskUpdate(task: HousekeepingTask) {
    await this.webhookService.emit('housekeeping.task_updated', 'housekeeping_task', task.id, {
      roomId: task.roomId, status: task.status,
    }, task.propertyId);
  }

  @OnEvent('room.status_changed')
  async handleRoomStatusChanged(payload: WebhookPayload) {
    if (payload.data['newStatus'] !== 'vacant_dirty' || payload.data['turnoverTaskId']) return;
    if (typeof payload.data['checkoutReservationId'] === 'string') {
      return this.reconcileTurnover(payload.propertyId!, payload.data['checkoutReservationId']);
    }

    const propertyId = payload.propertyId!;
    const roomId = payload.entityId;
    const today = await this.getPropertyBusinessDate(propertyId);
    const task = await this.db.transaction(async (tx: any) => {
      await this.lockTurnoverRoom(tx, roomId, propertyId);
      const existing = await this.findUnitTurnover(tx, propertyId, roomId, today);
      if (existing) return;
      return this.create({ propertyId, roomId, type: 'checkout', priority: 0, serviceDate: today }, tx);
    });
    if (task) await this.emitTaskUpdate(task);
  }

  private static readonly BUSINESS_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  private isValidBusinessDate(date: string): boolean {
    if (!HousekeepingService.BUSINESS_DATE_RE.test(date)) return false;
    const [y, m, d] = date.split('-').map(Number);
    const dt = new Date(Date.UTC(y!, m! - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
  }

  private serviceDateDayRange(dateStr: string): { dayStart: Date; dayEnd: Date } {
    const dayStart = new Date(dateStr + 'T00:00:00');
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);
    return { dayStart, dayEnd };
  }

  private addDays(dateStr: string, days: number): string {
    const d = new Date(dateStr + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().split('T')[0]!;
  }

  private async resolveServiceDate(propertyId: string, serviceDate?: string): Promise<string> {
    if (!serviceDate) {
      return this.getPropertyBusinessDate(propertyId);
    }
    if (!this.isValidBusinessDate(serviceDate)) {
      throw new BadRequestException('serviceDate must be a valid date (YYYY-MM-DD)');
    }
    return serviceDate;
  }

  private async resolveAnalyticsPeriod(
    propertyId: string,
    startDate?: string,
    endDate?: string,
  ): Promise<{ start: string; end: string }> {
    const today = await this.getPropertyBusinessDate(propertyId);
    const end = endDate ?? today;
    if (!this.isValidBusinessDate(end)) {
      throw new BadRequestException('endDate must be a valid date (YYYY-MM-DD)');
    }
    const start = startDate ?? this.addDays(end, -30);
    if (!this.isValidBusinessDate(start)) {
      throw new BadRequestException('startDate must be a valid date (YYYY-MM-DD)');
    }
    if (start > end) {
      throw new BadRequestException('startDate must be on or before endDate');
    }
    return { start, end };
  }

  /**
   * Bug 6: compute today's business date (YYYY-MM-DD) in the property's
   * configured timezone rather than server UTC. Intl.DateTimeFormat + en-CA
   * gives ISO-ordered parts which we concatenate directly.
   */
  async getPropertyBusinessDate(propertyId: string, db = this.db, at = new Date()): Promise<string> {
    const [property] = await db
      .select({ timezone: properties.timezone })
      .from(properties)
      .where(eq(properties.id, propertyId));

    const tz = (property?.timezone as string | undefined) ?? 'UTC';
    try {
      // en-CA formats as YYYY-MM-DD natively
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(at);
    } catch {
      // Bad timezone on the property row — fall back to UTC rather than throw.
      return at.toISOString().split('T')[0]!;
    }
  }

  private async findByIdRaw(id: string, propertyId: string, db = this.db): Promise<HousekeepingTask> {
    const [task] = await db
      .select()
      .from(housekeepingTasks)
      .where(
        and(
          eq(housekeepingTasks.id, id),
          eq(housekeepingTasks.propertyId, propertyId),
        ),
      );

    if (!task) {
      throw new NotFoundException(`Housekeeping task ${id} not found`);
    }

    return task;
  }
}
