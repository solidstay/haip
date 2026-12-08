import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '@telivityhaip/database';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HousekeepingService } from './housekeeping.service';
import { RoomStatusService } from '../room/room-status.service';
import { CleaningService } from '../cleaning/cleaning.service';
import { LostAndFoundService } from '../lost-and-found/lost-and-found.service';
import { ServiceRequestsService } from '../service-requests/service-requests.service';
import type { WebhookService } from '../webhook/webhook.service';
import type { PermissionsService } from '../auth/permissions.service';
import type { AuthUser } from '../auth/current-user.decorator';

const url = process.env['CLEANING_TEST_DATABASE_URL'];
describe.skipIf(!url)('turnovers in a disposable HAIP database', () => {
  const client = postgres(url ?? 'postgresql://localhost/unavailable');
  const db = drizzle(client, { schema });
  const emitted = { emit: vi.fn().mockResolvedValue(undefined) } as unknown as WebhookService;
  const roomStatus = new RoomStatusService(db, emitted);
  const service = new HousekeepingService(db, emitted, roomStatus);
  const items = new LostAndFoundService(db);
  const requests = new ServiceRequestsService(db, service);
  let propertyId: string, typeId: string, roomId: string, second: string, ratePlanId: string, guestId: string, bookingId: string;
  let today: string;
  const tomorrow = () => addDays(today, 1);
  const workerId = randomUUID();
  const otherWorker = randomUUID();
  function addDays(day: string, days: number) {
    return new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
  }

  beforeEach(async () => {
    propertyId = randomUUID(); typeId = randomUUID(); roomId = randomUUID(); second = randomUUID(); ratePlanId = randomUUID();
    guestId = randomUUID(); bookingId = randomUUID();
    await db.insert(schema.properties).values({ id: propertyId, name: 'Synthetic turnover property', code: propertyId.slice(0, 20),
      countryCode: 'GB', timezone: 'Europe/London', currencyCode: 'GBP', totalRooms: 2 });
    await db.insert(schema.roomTypes).values({ id: typeId, propertyId, name: 'Synthetic unit type', code: 'APT', maxOccupancy: 4, defaultOccupancy: 2 });
    await db.insert(schema.rooms).values([roomId, second].map((id, i) => ({ id, propertyId, roomTypeId: typeId, number: 'Synthetic unit ' + i, status: 'guest_ready' as const })));
    await db.insert(schema.ratePlans).values({ id: ratePlanId, propertyId, roomTypeId: typeId, name: 'Synthetic rate', code: 'TEST', type: 'bar', baseAmount: '100', currencyCode: 'GBP' });
    await db.insert(schema.guests).values({ id: guestId, firstName: 'Synthetic', lastName: 'Guest' });
    await db.insert(schema.bookings).values({ id: bookingId, propertyId, guestId, confirmationNumber: bookingId, source: 'direct' });
    today = await service.getPropertyBusinessDate(propertyId);
  });
  afterAll(() => client.end());

  async function stay(values: Partial<typeof schema.reservations.$inferInsert> = {}) {
    const [row] = await db.insert(schema.reservations).values({ propertyId, bookingId, guestId, roomTypeId: typeId, roomId,
      ratePlanId, arrivalDate: today, departureDate: tomorrow(), nights: 1, totalAmount: '100', currencyCode: 'GBP', status: 'assigned', ...values }).returning();
    return row!;
  }
  const taskRows = () => db.select().from(schema.housekeepingTasks).where(eq(schema.housekeepingTasks.propertyId, propertyId));
  const readRoom = () => roomStatus.getRoomStatus(roomId, propertyId);

  it('deduplicates concurrent manual scheduling and vacancy, then reflects checklist, inspection and availability', async () => {
    const [a,b] = await Promise.all([
      service.scheduleTurnover(propertyId, roomId, today, 'airbnb', '14:00'),
      service.scheduleTurnover(propertyId, roomId, today, 'airbnb', '14:00'),
    ]);
    expect(a.id).toBe(b.id);
    await service.assign(a.id, propertyId, { assignedTo: workerId });
    await expect(service.startTask(a.id, propertyId, workerId)).rejects.toThrow('Confirm departure');
    const [first, second] = await Promise.all([
      service.confirmVacant(a.id, propertyId, workerId, workerId),
      service.confirmVacant(a.id, propertyId, otherWorker),
    ]);
    expect(first.vacantAt?.getTime()).toBe(second.vacantAt?.getTime());
    expect(first.vacantBy).toBe(second.vacantBy);
    expect((await readRoom()).status).toBe('vacant_dirty');
    await service.startTask(a.id, propertyId, workerId);
    const checklist = (a.checklist ?? []).map(item => ({ ...item, checked: true }));
    await service.saveWorkerChecklist(a.id, propertyId, workerId, checklist);
    expect((await service.completeTask(a.id, propertyId, { checklist }, workerId)).status).toBe('completed');
    expect((await readRoom()).status).toBe('clean');
    await service.inspectTask(a.id, propertyId, { passed: true, inspectedBy: otherWorker });
    expect((await readRoom()).status).toBe('guest_ready');
    expect(await taskRows()).toHaveLength(1);
  });

  it('blocks occupied units, future departure and other cleaners', async () => {
    const task = await service.scheduleTurnover(propertyId, roomId, today, 'booking.com');
    await service.assign(task.id, propertyId, { assignedTo: workerId });
    await expect(service.confirmVacant(task.id, propertyId, otherWorker, otherWorker)).rejects.toThrow('job not found');
    const next = await service.scheduleTurnover(propertyId, second, tomorrow(), 'booking.com');
    await expect(service.confirmVacant(next.id, propertyId, workerId)).rejects.toThrow('future date');
    await stay({ status: 'checked_in' });
    await expect(service.confirmVacant(task.id, propertyId, workerId, workerId)).rejects.toThrow('checked-in guest');
    expect((await readRoom()).status).toBe('guest_ready');
  });

  it('updates planned work after reassignment and skips it when cancelled', async () => {
    const reservation = await stay();
    await service.reconcileTurnover(propertyId, reservation.id);
    const [task] = await taskRows();
    await service.assign(task!.id, propertyId, { assignedTo: workerId });
    await db.update(schema.reservations).set({ roomId: second, departureDate: addDays(today, 2) }).where(eq(schema.reservations.id, reservation.id));
    await service.reconcileTurnover(propertyId, reservation.id);
    const [changed] = await taskRows();
    expect(changed).toMatchObject({ id: task!.id, roomId: second, status: 'pending', assignedTo: null });
    await db.update(schema.reservations).set({ status: 'cancelled' }).where(eq(schema.reservations.id, reservation.id));
    await service.reconcileTurnover(propertyId, reservation.id);
    expect((await taskRows())[0]?.status).toBe('skipped');
  });

  it('merges a matching manual task and releases that same task on early checkout', async () => {
    const reservation = await stay({ arrivalDate: addDays(today, -1) });
    const planned = await service.scheduleTurnover(propertyId, roomId, tomorrow(), 'booking.com');
    await service.reconcileTurnover(propertyId, reservation.id);
    await service.assign(planned.id, propertyId, { assignedTo: workerId });
    await db.update(schema.reservations).set({ status: 'checked_out', checkedOutAt: new Date() }).where(eq(schema.reservations.id, reservation.id));
    await db.update(schema.rooms).set({ status: 'vacant_dirty' }).where(eq(schema.rooms.id, roomId));
    await Promise.all([service.reconcileTurnover(propertyId, reservation.id), service.handleRoomStatusChanged({
      event: 'room.status_changed', entityType: 'room', entityId: roomId, propertyId,
      data: { newStatus: 'vacant_dirty', checkoutReservationId: reservation.id }, timestamp: new Date().toISOString(),
    })]);
    const [task] = await taskRows();
    expect(task).toMatchObject({ id: planned.id, reservationId: reservation.id, assignedTo: workerId, serviceDate: new Date(today), vacantAt: expect.any(Date) });
    expect(await taskRows()).toHaveLength(1);
  });

  it('leaves iCal busy dates alone and uses the next assigned arrival to highlight urgency', async () => {
    const [feed] = await db.insert(schema.icalFeeds).values({ propertyId, roomTypeId: typeId, roomId,
      name: 'Synthetic block', direction: 'import', isActive: true }).returning();
    await db.insert(schema.icalBlocks).values({ propertyId, roomTypeId: typeId, feedId: feed!.id, externalUid: randomUUID(),
      sourceChecksum: 'synthetic', startDate: today, endDate: tomorrow() });
    await service.syncUpcomingTurnovers(propertyId);
    expect(await taskRows()).toHaveLength(0);
    await service.scheduleTurnover(propertyId, roomId, today, 'booking.com');
    await stay({ arrivalDate: today });
    expect((await service.turnoverList(propertyId)).tasks[0]).toMatchObject({ nextArrival: today, sameDay: true, readyBy: '15:00' });
  });

  it('limits worker writes and found-item reads to their own work and reuses manager records', async () => {
    const task = await service.scheduleTurnover(propertyId, roomId, today, 'airbnb');
    await service.assign(task.id, propertyId, { assignedTo: workerId });
    const auth: AuthUser = { sub: workerId, email: 'synthetic@example.test', name: 'Synthetic worker', roles: ['cleaning_worker'], propertyIds: [propertyId] };
    const permissions = {
      findLocalUser: async (id: string) => ({ id, status: 'active' }),
      getEffectivePermissions: async () => ['housekeeping.work'],
    } as unknown as PermissionsService;
    const cleaning = new CleaningService(db, permissions, service, items, requests, emitted);
    await expect(cleaning.start({ ...auth, sub: otherWorker }, propertyId, task.id)).rejects.toThrow('job not found');
    await expect(cleaning.start({ ...auth, propertyIds: [] }, propertyId, task.id)).rejects.toThrow('job not found');
    await cleaning.found(auth, propertyId, task.id, { description: 'Synthetic keys', storageLocation: 'Office' });
    await cleaning.report(auth, propertyId, task.id, 'Synthetic leaking shower');
    const [lost] = await items.list({ propertyId });
    expect(lost).toMatchObject({ reportedBy: workerId, roomId, notes: 'Office' });
    const [request] = await requests.list({ propertyId });
    expect(request).toMatchObject({ roomId, requestedBy: workerId });
    const conversions = await Promise.allSettled([
      requests.createLinkedTask(request.id, { propertyId, serviceDate: today }),
      requests.createLinkedTask(request.id, { propertyId, serviceDate: today }),
    ]);
    expect(conversions.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect((await taskRows()).filter(row => row.type === 'maintenance')).toHaveLength(1);
  });
  async function completeToday() {
    const task = await service.scheduleTurnover(propertyId, roomId, today, 'airbnb');
    await service.assign(task.id, propertyId, { assignedTo: workerId });
    await service.confirmVacant(task.id, propertyId, workerId, workerId);
    await service.startTask(task.id, propertyId, workerId);
    return service.completeTask(task.id, propertyId);
  }

  it('auto-inspects only after the configured delay and records one automatic pass under concurrency', async () => {
    const finished = await completeToday();
    const completion = finished.completedAt!.getTime();
    expect(await service.autoInspectDueRooms(propertyId, new Date(completion + 10 * 60_000))).toBe(0);
    await db.update(schema.properties).set({ settings: { requireInspection: true, lateCheckoutFee: 27 } })
      .where(eq(schema.properties.id, propertyId));
    await service.setInspectionSettings(propertyId, 5);
    expect(await service.autoInspectDueRooms(propertyId, new Date(completion + 4 * 60_000))).toBe(0);
    expect((await readRoom()).status).toBe('clean');
    const due = new Date(completion + 5 * 60_000);
    const outcomes = await Promise.all([service.autoInspectDueRooms(propertyId, due), service.autoInspectDueRooms(propertyId, due)]);
    expect(outcomes[0]! + outcomes[1]!).toBe(1);
    expect((await taskRows())[0]).toMatchObject({ status: 'inspected', autoInspected: true, inspectedAt: due, inspectedBy: null });
    expect((await readRoom()).status).toBe('guest_ready');
    const [property] = await db.select().from(schema.properties).where(eq(schema.properties.id, propertyId));
    expect(property?.settings).toMatchObject({ lateCheckoutFee: 27, autoInspectionDelayMinutes: 5 });
  });

  it('keeps maintenance and occupied units from auto-passing, and the operator can turn the timer off', async () => {
    const completed = await completeToday();
    await service.setInspectionSettings(propertyId, 1);
    const after = new Date(completed.completedAt!.getTime() + 60_000);
    const issue = await requests.create({ propertyId, roomId, type: 'maintenance', title: 'Synthetic issue' });
    expect(await service.autoInspectDueRooms(propertyId, after)).toBe(0);
    await requests.update(issue.id, propertyId, { status: 'done' });
    const inHouse = await stay({ status: 'checked_in' });
    expect(await service.autoInspectDueRooms(propertyId, after)).toBe(0);
    await db.update(schema.reservations).set({ status: 'checked_out' }).where(eq(schema.reservations.id, inHouse.id));
    await service.setInspectionSettings(propertyId, null);
    expect(await service.autoInspectDueRooms(propertyId, after)).toBe(0);
    await service.setInspectionSettings(propertyId, 1);
    expect(await service.autoInspectDueRooms(propertyId, after)).toBe(1);
  });

});
