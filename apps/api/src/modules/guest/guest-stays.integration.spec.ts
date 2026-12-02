import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '@telivityhaip/database';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GuestService } from './guest.service';

const databaseUrl = process.env['GUEST_STAYS_TEST_DATABASE_URL'];
describe.skipIf(!databaseUrl)('guest stay history on PostgreSQL', () => {
  const client = postgres(databaseUrl ?? 'postgresql://localhost/unavailable');
  const db = drizzle(client, { schema });
  const service = new GuestService(db);
  let propertyA: string, propertyB: string, guestId: string, otherGuestId: string;
  let roomTypeA: string, roomTypeB: string, rateA: string, rateB: string, roomA: string;
  beforeEach(async () => {
    propertyA = randomUUID(); propertyB = randomUUID(); guestId = randomUUID(); otherGuestId = randomUUID();
    roomTypeA = randomUUID(); roomTypeB = randomUUID(); rateA = randomUUID(); rateB = randomUUID(); roomA = randomUUID();
    await db.insert(schema.properties).values([propertyA, propertyB].map((id, i) => ({ id, name: `Synthetic guest stays ${i}`, code: id.slice(0, 20), countryCode: 'GB', timezone: 'UTC', currencyCode: 'GBP', totalRooms: 1 })));
    await db.insert(schema.roomTypes).values([{ id: roomTypeA, propertyId: propertyA, name: 'Synthetic room A', code: 'A', maxOccupancy: 2, defaultOccupancy: 2 }, { id: roomTypeB, propertyId: propertyB, name: 'Synthetic room B', code: 'B', maxOccupancy: 2, defaultOccupancy: 2 }]);
    await db.insert(schema.rooms).values({ id: roomA, propertyId: propertyA, roomTypeId: roomTypeA, number: '101' });
    await db.insert(schema.ratePlans).values([{ id: rateA, propertyId: propertyA, roomTypeId: roomTypeA, name: 'Test A', code: 'A', type: 'bar', baseAmount: '100', currencyCode: 'GBP' }, { id: rateB, propertyId: propertyB, roomTypeId: roomTypeB, name: 'Test B', code: 'B', type: 'bar', baseAmount: '100', currencyCode: 'GBP' }]);
    await db.insert(schema.guests).values([{ id: guestId, firstName: 'Synthetic', lastName: 'Guest' }, { id: otherGuestId, firstName: 'Other', lastName: 'Guest' }]);
  });
  afterEach(async () => {
    for (const propertyId of [propertyA, propertyB]) {
      await db.delete(schema.reservationGuests).where(eq(schema.reservationGuests.propertyId, propertyId));
      await db.delete(schema.reservations).where(eq(schema.reservations.propertyId, propertyId));
      await db.delete(schema.bookings).where(eq(schema.bookings.propertyId, propertyId));
      await db.delete(schema.ratePlans).where(eq(schema.ratePlans.propertyId, propertyId));
      await db.delete(schema.rooms).where(eq(schema.rooms.propertyId, propertyId));
      await db.delete(schema.roomTypes).where(eq(schema.roomTypes.propertyId, propertyId));
      await db.delete(schema.properties).where(eq(schema.properties.id, propertyId));
    }
    await db.delete(schema.guests).where(eq(schema.guests.id, guestId));
    await db.delete(schema.guests).where(eq(schema.guests.id, otherGuestId));
  });
  afterAll(async () => { await client.end(); });
  async function stay(propertyId: string, leadGuestId: string, arrivalDate: string, roomId?: string) {
    const bookingId = randomUUID();
    await db.insert(schema.bookings).values({ id: bookingId, propertyId, guestId: leadGuestId, confirmationNumber: bookingId, source: 'direct' });
    const [row] = await db.insert(schema.reservations).values({ propertyId, bookingId, guestId: leadGuestId, roomTypeId: propertyId === propertyA ? roomTypeA : roomTypeB, ratePlanId: propertyId === propertyA ? rateA : rateB, roomId, arrivalDate, departureDate: '2027-12-10', nights: 3, totalAmount: '300', currencyCode: 'GBP', status: 'confirmed' }).returning();
    return row!;
  }
  it('returns primary and accompanying stays at the requested property only, then hides an erased profile', async () => {
    const primary = await stay(propertyA, guestId, '2027-12-01', roomA);
    const companion = await stay(propertyA, otherGuestId, '2027-12-02');
    await db.insert(schema.reservationGuests).values({ propertyId: propertyA, reservationId: companion.id, guestId, role: 'accompanying' });
    const elsewhere = await stay(propertyB, guestId, '2027-12-03');
    const result = await service.listStays(guestId, propertyA);
    expect(result.map((row: any) => row.id)).toEqual([companion.id, primary.id]);
    expect(result[1]).toMatchObject({ confirmationNumber: primary.bookingId, roomNumber: '101', status: 'confirmed' });
    expect(result.some((row: any) => row.id === elsewhere.id)).toBe(false);
    await expect(service.listStays(otherGuestId, propertyB)).rejects.toBeInstanceOf(NotFoundException);
    await db.update(schema.guests).set({ isDeleted: true }).where(eq(schema.guests.id, guestId));
    await expect(service.listStays(guestId, propertyA)).rejects.toBeInstanceOf(NotFoundException);
    expect((await db.select({ id: schema.reservations.id }).from(schema.reservations).where(eq(schema.reservations.id, primary.id)))).toHaveLength(1);
  });
});
