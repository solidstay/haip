import { Injectable, Inject, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { eq, and, inArray, sql } from 'drizzle-orm';
import { rooms, roomTypes, reservations, properties, auditLogs } from '@telivityhaip/database';
import { randomUUID } from 'node:crypto';
import { CreateIndividualRoomDto } from './dto/create-individual-room.dto';
import { actorFields, type AuditActor } from '../../common/audit/audit-actor';
import { BulkWebsiteVisibilityDto } from './dto/bulk-website-visibility.dto';
import { WebsiteVisibilityDto } from './dto/website-visibility.dto';
import { DRIZZLE } from '../../database/database.module';
import { CreateRoomTypeDto } from './dto/create-room-type.dto';
import { CreateRoomDto } from './dto/create-room.dto';
import { UpdateRoomDto } from './dto/update-room.dto';
import { UpdateRoomTypeDto } from './dto/update-room-type.dto';

/** Stay statuses that pin a physical room — retyping would desync reservation.roomTypeId. */
const ROOM_TYPE_MOVE_BLOCKING_RESERVATION_STATUSES = [
  'assigned',
  'checked_in',
  'stayover',
  'due_out',
] as const;

@Injectable()
export class RoomService {
  constructor(@Inject(DRIZZLE) private readonly db: any) {}

  // --- Room Types ---

  async createRoomType(dto: CreateRoomTypeDto & { propertyId: string }) {
    const [roomType] = await this.db
      .insert(roomTypes)
      .values(dto)
      .returning();
    return roomType;
  }

  async findAllRoomTypes(propertyId: string) {
    return this.db
      .select()
      .from(roomTypes)
      .where(
        and(eq(roomTypes.propertyId, propertyId), eq(roomTypes.isActive, true)),
      )
      .orderBy(roomTypes.sortOrder, roomTypes.createdAt, roomTypes.id);
  }

  async findRoomTypeById(id: string, propertyId: string) {
    const [roomType] = await this.db
      .select()
      .from(roomTypes)
      .where(and(eq(roomTypes.id, id), eq(roomTypes.propertyId, propertyId)));
    if (!roomType) {
      throw new NotFoundException(`Room type ${id} not found`);
    }
    return roomType;
  }

  async setAllWebsiteVisibility(propertyId: string, dto: BulkWebsiteVisibilityDto, actor: AuditActor) {
    return this.db.transaction(async (tx: any) => {
      const current = await tx.select().from(roomTypes)
        .where(and(eq(roomTypes.propertyId, propertyId), eq(roomTypes.isActive, true))).orderBy(roomTypes.id).for('update');
      const expected = new Map(dto.expectedListings.map(row => [row.id, row.showOnWebsite]));
      if (expected.size !== dto.expectedListings.length || current.length !== expected.size || current.some((row: any) => expected.get(row.id) !== row.showOnWebsite)) {
        throw new ConflictException('Room listings changed. Reload the rooms before saving.');
      }
      const changed = current.filter((row: any) => row.showOnWebsite !== dto.showOnWebsite);
      if (!changed.length) return { changed: 0 };
      await tx.update(roomTypes).set({ showOnWebsite: dto.showOnWebsite, updatedAt: new Date() })
        .where(and(eq(roomTypes.propertyId, propertyId), inArray(roomTypes.id, changed.map((row: any) => row.id))));
      await tx.insert(auditLogs).values(changed.map((row: any) => ({ propertyId, ...actorFields(actor), action: 'update',
        entityType: 'room_type', entityId: row.id, description: 'room_type.website_visibility_updated',
        previousValue: { showOnWebsite: row.showOnWebsite }, newValue: { showOnWebsite: dto.showOnWebsite } })));
      return { changed: changed.length };
    });
  }

  async setWebsiteVisibility(id: string, propertyId: string, dto: WebsiteVisibilityDto, actor: AuditActor) {
    return this.db.transaction(async (tx: any) => {
      // Shares the listing lock used by direct booking: a committed hide rejects new bookings.
      const [current] = await tx.select().from(roomTypes)
        .where(and(eq(roomTypes.id, id), eq(roomTypes.propertyId, propertyId))).for('update');
      if (!current) throw new NotFoundException('Room type not found');
      if (current.showOnWebsite !== dto.expectedShowOnWebsite) {
        throw new ConflictException('Website visibility changed. Reload this room before saving.');
      }
      if (current.showOnWebsite === dto.showOnWebsite) return current;
      const [updated] = await tx.update(roomTypes)
        .set({ showOnWebsite: dto.showOnWebsite, updatedAt: new Date() })
        .where(and(eq(roomTypes.id, id), eq(roomTypes.propertyId, propertyId))).returning();
      await tx.insert(auditLogs).values({ propertyId, ...actorFields(actor), action: 'update',
        entityType: 'room_type', entityId: id, description: 'room_type.website_visibility_updated',
        previousValue: { showOnWebsite: current.showOnWebsite },
        newValue: { showOnWebsite: dto.showOnWebsite } });
      return updated;
    });
  }

  async updateRoomType(id: string, propertyId: string, dto: UpdateRoomTypeDto) {
    // Scoped read first: throws NotFound for another tenant's id, and gives us
    // the current values so a partial update can be validated as a whole.
    // Deliberately NOT findAllRoomTypes' isActive filter — a retired type must
    // remain reactivatable.
    const existing = await this.findRoomTypeById(id, propertyId);

    const maxOccupancy = dto.maxOccupancy ?? existing.maxOccupancy;
    const defaultOccupancy = dto.defaultOccupancy ?? existing.defaultOccupancy;

    // Checked against the MERGED result, not against dto alone: sending only
    // maxOccupancy could otherwise leave a stored defaultOccupancy above it.
    if (defaultOccupancy > maxOccupancy) {
      throw new BadRequestException(
        `defaultOccupancy (${defaultOccupancy}) cannot exceed maxOccupancy (${maxOccupancy})`,
      );
    }

    // Lowering capacity must not orphan a party that is already booked in.
    // Without this the edit succeeds and the damage appears later, at assign or
    // check-in, on a stay whose guest count no longer fits the type it was
    // booked into -- far from the change that caused it.
    if (maxOccupancy < existing.maxOccupancy) {
      const [tooBig] = await this.db
        .select({
          id: reservations.id,
          adults: reservations.adults,
          children: reservations.children,
        })
        .from(reservations)
        .where(
          and(
            eq(reservations.propertyId, propertyId),
            eq(reservations.roomTypeId, id),
            inArray(reservations.status, [...ROOM_TYPE_MOVE_BLOCKING_RESERVATION_STATUSES]),
            sql`${reservations.adults} + ${reservations.children} > ${maxOccupancy}`,
          ),
        )
        .limit(1);
      if (tooBig) {
        throw new BadRequestException(
          `Cannot reduce maxOccupancy to ${maxOccupancy}: reservation ${tooBig.id} on this ` +
            `room type is booked for ${tooBig.adults + tooBig.children} guests`,
        );
      }
    }

    // Retiring a type that rooms still point at would strand them: they would
    // keep a roomTypeId that no longer appears in the room-type list, so the
    // dashboard renders a blank type and availability search cannot price them.
    if (dto.isActive === false && existing.isActive) {
      const [inUse] = await this.db
        .select({ id: rooms.id, number: rooms.number })
        .from(rooms)
        .where(and(eq(rooms.propertyId, propertyId), eq(rooms.roomTypeId, id)))
        .limit(1);
      if (inUse) {
        throw new BadRequestException(
          `Cannot deactivate room type ${existing.name}: room ${inUse.number} still uses it`,
        );
      }
    }

    const [roomType] = await this.db
      .update(roomTypes)
      .set({ ...dto, updatedAt: new Date() })
      .where(and(eq(roomTypes.id, id), eq(roomTypes.propertyId, propertyId)))
      .returning();
    if (!roomType) {
      throw new NotFoundException(`Room type ${id} not found`);
    }
    return roomType;
  }

  // --- Rooms ---

  async createIndividualRoom(dto: CreateIndividualRoomDto) {
    return this.db.transaction(async (tx: any) => {
      // Serialize this workflow per property, including duplicate submissions.
      const [property] = await tx.select({ id: properties.id }).from(properties)
        .where(eq(properties.id, dto.propertyId)).for('update');
      if (!property) throw new NotFoundException('Property not found');
      const number = dto.number.trim();
      const [duplicate] = await tx.select({ id: rooms.id }).from(rooms)
        .where(and(eq(rooms.propertyId, dto.propertyId), eq(rooms.number, number)));
      if (duplicate) throw new BadRequestException('A room with this number / label already exists.');
      const [type] = await tx.insert(roomTypes).values({
        propertyId: dto.propertyId, name: dto.name.trim(), code: randomUUID().slice(0, 20),
        maxOccupancy: dto.maxOccupancy, defaultOccupancy: dto.maxOccupancy, floor: dto.floor,
      }).returning();
      const [room] = await tx.insert(rooms).values({
        propertyId: dto.propertyId, roomTypeId: type.id, number, floor: dto.floor,
      }).returning();
      await tx.insert(auditLogs).values([
        { propertyId: dto.propertyId, action: 'create', entityType: 'room_type',
          entityId: type.id, description: 'room_type.created', newValue: type },
        { propertyId: dto.propertyId, action: 'create', entityType: 'room',
          entityId: room.id, description: 'room.created', newValue: room },
      ]);
      return room;
    });
  }

  async createRoom(dto: CreateRoomDto) {
    // FK ownership (security audit #5): verify the caller's roomTypeId belongs
    // to dto.propertyId before insert. Schema FK alone permits cross-tenant
    // links because it only constrains row id.
    const [rt] = await this.db
      .select({ id: roomTypes.id })
      .from(roomTypes)
      .where(and(eq(roomTypes.id, dto.roomTypeId), eq(roomTypes.propertyId, dto.propertyId)));
    if (!rt) {
      throw new BadRequestException(`room type ${dto.roomTypeId} not found in this property`);
    }
    const [room] = await this.db.insert(rooms).values(dto).returning();
    return room;
  }

  async findAllRooms(propertyId: string, roomTypeId?: string) {
    const conditions = [
      eq(rooms.propertyId, propertyId),
      eq(rooms.isActive, true),
    ];
    if (roomTypeId) {
      conditions.push(eq(rooms.roomTypeId, roomTypeId));
    }
    return this.db
      .select()
      .from(rooms)
      .where(and(...conditions));
  }

  async findRoomById(id: string, propertyId: string) {
    const [room] = await this.db
      .select()
      .from(rooms)
      .where(and(eq(rooms.id, id), eq(rooms.propertyId, propertyId)));
    if (!room) {
      throw new NotFoundException(`Room ${id} not found`);
    }
    return room;
  }

  async updateRoom(id: string, propertyId: string, dto: UpdateRoomDto) {
    const existing = await this.findRoomById(id, propertyId);

    // FK ownership: a roomTypeId in the update is client-supplied — verify it
    // belongs to THIS property before writing, or an update could re-point a
    // room at another tenant's type (same rule as inbound-reservation mapping).
    if (dto.roomTypeId && dto.roomTypeId !== existing.roomTypeId) {
      const [type] = await this.db
        .select({ id: roomTypes.id })
        .from(roomTypes)
        .where(and(eq(roomTypes.id, dto.roomTypeId), eq(roomTypes.propertyId, propertyId)));
      if (!type) {
        throw new NotFoundException(`Room type ${dto.roomTypeId} not found for this property`);
      }

      // Occupied / in-stay rooms must not change type — assign/check-in enforce
      // room.roomTypeId === reservation.roomTypeId; a silent retype breaks that.
      if (existing.status === 'occupied') {
        throw new BadRequestException(
          `Cannot move room ${existing.number} to another type while status is occupied`,
        );
      }

      const [linked] = await this.db
        .select({ id: reservations.id })
        .from(reservations)
        .where(
          and(
            eq(reservations.propertyId, propertyId),
            eq(reservations.roomId, id),
            inArray(reservations.status, [...ROOM_TYPE_MOVE_BLOCKING_RESERVATION_STATUSES]),
          ),
        )
        .limit(1);
      if (linked) {
        throw new BadRequestException(
          `Cannot move room ${existing.number} to another type while it is linked to an active stay (${linked.id})`,
        );
      }
    }

    const [room] = await this.db
      .update(rooms)
      .set({ ...dto, updatedAt: new Date() })
      .where(and(eq(rooms.id, id), eq(rooms.propertyId, propertyId)))
      .returning();
    if (!room) {
      throw new NotFoundException(`Room ${id} not found`);
    }
    return room;
  }
}
