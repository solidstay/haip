import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, ne, or } from 'drizzle-orm';
import { housekeepingTasks, lostAndFoundItems, properties, rooms, userRoles } from '@telivityhaip/database';
import { DRIZZLE } from '../../database/database.module';
import type { AuthUser } from '../auth/current-user.decorator';
import { userCanAccessProperty } from '../auth/property-access';
import { PermissionsService } from '../auth/permissions.service';
import { HousekeepingService } from '../housekeeping/housekeeping.service';
import { LostAndFoundService } from '../lost-and-found/lost-and-found.service';
import { ServiceRequestsService } from '../service-requests/service-requests.service';
import { WebhookService } from '../webhook/webhook.service';

@Injectable()
export class CleaningService {
  constructor(
    @Inject(DRIZZLE) private readonly db: any,
    private readonly permissions: PermissionsService,
    private readonly housekeeping: HousekeepingService,
    private readonly items: LostAndFoundService,
    private readonly requests: ServiceRequestsService,
    private readonly events: WebhookService,
  ) {}

  private async identity(user?: AuthUser) {
    if (!user || user.rateImportOnly) throw new ForbiddenException('Sign in with a cleaning worker account.');
    const local = await this.permissions.findLocalUser(user.sub);
    if (!local || local.status !== 'active') throw new ForbiddenException('Sign in with an active cleaning worker account.');
    return { user, id: local.id };
  }

  private async canWork(identity: Awaited<ReturnType<CleaningService['identity']>>, propertyId: string) {
    if (!userCanAccessProperty(identity.user, propertyId)) return false;
    return (await this.permissions.getEffectivePermissions(identity.id, propertyId)).includes('housekeeping.work');
  }

  async work(user?: AuthUser) {
    const identity = await this.identity(user);
    const memberships: { id: string; name: string }[] = await this.db.selectDistinct({ id: properties.id, name: properties.name })
      .from(userRoles).innerJoin(properties, and(eq(properties.id, userRoles.propertyId), eq(properties.isActive, true)))
      .where(eq(userRoles.userId, identity.id)).orderBy(asc(properties.name));
    const visible = (await Promise.all(memberships.map(async property =>
      await this.canWork(identity, property.id) ? property : null))).flatMap(property => property ? [property] : []);
    if (!visible.length && !user?.roles.includes('cleaning_worker')) throw new ForbiddenException('Your account has no assigned cleaning properties.');

    const work = await Promise.all(visible.map(async property => {
      const today = await this.housekeeping.getPropertyBusinessDate(property.id);
      const rows: { task: typeof housekeepingTasks.$inferSelect; unit: string }[] = await this.db
        .select({ task: housekeepingTasks, unit: rooms.number }).from(housekeepingTasks)
        .innerJoin(rooms, and(eq(rooms.id, housekeepingTasks.roomId), eq(rooms.propertyId, property.id)))
        .where(and(eq(housekeepingTasks.assignedTo, identity.id), eq(housekeepingTasks.propertyId, property.id),
          ne(housekeepingTasks.status, 'skipped'), or(gte(housekeepingTasks.serviceDate, new Date(today)),
            inArray(housekeepingTasks.status, ['assigned', 'in_progress']))))
        .orderBy(asc(housekeepingTasks.serviceDate), asc(rooms.number));
      const from = rows[0]?.task.serviceDate.toISOString().slice(0, 10) ?? today;
      const details = await this.housekeeping.planningDetails(property.id, rows.map(row => row.task), from);
      return {
        property: { ...property, today },
        tasks: rows.map(({ task, unit }, index) => ({
          ...details[index], id: task.id, propertyId: property.id, propertyName: property.name,
          unit, today, type: task.type, status: task.status, checklist: (task.checklist ?? []).map(({ item, checked }) => ({ item, checked })),
          waitingForDeparture: !!task.turnoverSource && !task.vacantAt,
          mayConfirmVacant: !!task.turnoverSource && !task.reservationId && !task.vacantAt &&
            task.status === 'assigned' && details[index]!.date <= today,
        })),
      };
    }));
    const ids = visible.map(property => property.id);
    const found = ids.length ? await this.db.select({
      id: lostAndFoundItems.id, property: properties.name, unit: rooms.number,
      description: lostAndFoundItems.description, notes: lostAndFoundItems.notes,
      status: lostAndFoundItems.status, foundAt: lostAndFoundItems.foundAt, tagCode: lostAndFoundItems.tagCode,
    }).from(lostAndFoundItems)
      .innerJoin(properties, eq(properties.id, lostAndFoundItems.propertyId))
      .leftJoin(rooms, and(eq(rooms.id, lostAndFoundItems.roomId), eq(rooms.propertyId, lostAndFoundItems.propertyId)))
      .where(and(eq(lostAndFoundItems.reportedBy, identity.id), inArray(lostAndFoundItems.propertyId, ids)))
      .orderBy(desc(lostAndFoundItems.foundAt)) : [];

    return { properties: work.map(row => row.property), tasks: work.flatMap(row => row.tasks), found };
  }

  private async job(user: AuthUser | undefined, propertyId: string, taskId: string) {
    const identity = await this.identity(user);
    if (!await this.canWork(identity, propertyId)) throw new NotFoundException('Cleaning job not found.');
    const [match] = await this.db.select({ task: housekeepingTasks }).from(housekeepingTasks)
      .innerJoin(properties, and(eq(properties.id, housekeepingTasks.propertyId), eq(properties.isActive, true)))
      .where(and(eq(housekeepingTasks.id, taskId),
      eq(housekeepingTasks.propertyId, propertyId), eq(housekeepingTasks.assignedTo, identity.id), ne(housekeepingTasks.status, 'skipped')));
    if (!match) throw new NotFoundException('Cleaning job not found.');
    return { task: match.task as typeof housekeepingTasks.$inferSelect, workerId: identity.id };
  }

  async vacant(user: AuthUser | undefined, propertyId: string, id: string) {
    const { workerId } = await this.job(user, propertyId, id);
    await this.housekeeping.confirmVacant(id, propertyId, workerId, workerId);
    return { updated: true };
  }

  async start(user: AuthUser | undefined, propertyId: string, id: string) {
    const { workerId } = await this.job(user, propertyId, id);
    await this.housekeeping.startTask(id, propertyId, workerId);
    return { updated: true };
  }

  async checklist(user: AuthUser | undefined, propertyId: string, id: string, checked: boolean[], complete: boolean) {
    const { task, workerId } = await this.job(user, propertyId, id);
    const items = task.checklist ?? [];
    if (items.length !== checked.length) throw new BadRequestException('The checklist changed. Refresh the job.');
    if (complete && checked.some(done => !done)) throw new BadRequestException('Complete the checklist first.');
    const checklist = items.map((item, index) => ({ ...item, checked: checked[index]! }));
    if (complete) {
      await this.housekeeping.completeTask(id, propertyId, { checklist }, workerId);
    } else {
      await this.housekeeping.saveWorkerChecklist(id, propertyId, workerId, checklist);
    }
    return { updated: true };
  }

  async found(user: AuthUser | undefined, propertyId: string, id: string, item: { description: string; storageLocation: string }) {
    const { task, workerId } = await this.job(user, propertyId, id);
    const entry = await this.items.create({
      propertyId, roomId: task.roomId, reservationId: task.reservationId ?? undefined,
      description: item.description.trim(), notes: item.storageLocation.trim(),
    }, workerId);
    await this.events.emit('housekeeping.item_reported', 'lost_and_found_item', entry.id, { roomId: task.roomId }, propertyId);
    return { tagCode: entry.tagCode };
  }

  async report(user: AuthUser | undefined, propertyId: string, id: string, description: string) {
    const { task, workerId } = await this.job(user, propertyId, id);
    const text = description.trim();
    const entry = await this.requests.create({ propertyId, roomId: task.roomId, reservationId: task.reservationId ?? undefined,
      title: text.slice(0, 100), description: text, type: 'maintenance', requestedBy: workerId });
    await this.events.emit('housekeeping.issue_reported', 'service_request', entry.id, { roomId: task.roomId }, propertyId);
    return { reported: true };
  }
}
