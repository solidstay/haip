import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { PgDialect } from 'drizzle-orm/pg-core';
import { RoomService } from './room.service';
import { RoomController } from './room.controller';
import { BulkWebsiteVisibilityDto } from './dto/bulk-website-visibility.dto';
const propertyId = 'a0000001-0000-4000-a000-000000000001';
const id = 'a0000002-0000-4000-a000-000000000001';
const second = 'a0000002-0000-4000-a000-000000000002';
const actor = { userId: 'staff-1', userEmail: 'staff@example.test', ipAddress: null };
function setup() {
  const rows = [{ id, showOnWebsite: true }, { id: second, showOnWebsite: false }];
  const lock = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ orderBy: () => ({ for: lock }) });
  const updateWhere = vi.fn().mockResolvedValue(undefined);
  const set = vi.fn().mockReturnValue({ where: updateWhere });
  const audit = vi.fn().mockResolvedValue(undefined);
  const tx = { select: () => ({ from: () => ({ where }) }), update: vi.fn(() => ({ set })), insert: () => ({ values: audit }) };
  return { service: new RoomService({ transaction: (fn: any) => fn(tx) } as never), rows, tx, set, where, lock, updateWhere, audit };
}
describe('bulk room visibility', () => {
  it('locks the complete tenant list and only updates changed rows with actor audit', async () => {
    const { service, rows, where, updateWhere, audit, lock } = setup();
    expect(await service.setAllWebsiteVisibility(propertyId, { showOnWebsite: false, expectedListings: rows }, actor)).toEqual({ changed: 1 });
    expect(new PgDialect().sqlToQuery(where.mock.calls[0][0]).params).toEqual([propertyId, true]);
    expect(new PgDialect().sqlToQuery(updateWhere.mock.calls[0][0]).params).toEqual([propertyId, id]);
    expect(lock).toHaveBeenCalledWith('update');
    expect(audit).toHaveBeenCalledWith([expect.objectContaining({ entityId: id, propertyId, userId: actor.userId, previousValue: { showOnWebsite: true }, newValue: { showOnWebsite: false } })]);
  });
  it.each(['missing', 'foreign', 'changed', 'duplicate'])('rejects %s snapshot before any write', async kind => {
    const { service, rows, tx } = setup();
    const expected = kind === 'missing' ? rows.slice(0, 1) : kind === 'foreign' ? rows.map(row => ({ ...row, id: propertyId })) : kind === 'changed' ? rows.map(row => ({ ...row, showOnWebsite: true })) : [rows[0], rows[0]];
    await expect(service.setAllWebsiteVisibility(propertyId, { showOnWebsite: false, expectedListings: expected }, actor)).rejects.toMatchObject({ status: 409 });
    expect(tx.update).not.toHaveBeenCalled();
  });
  it('can explicitly restore all rooms', async () => {
    const { service, rows, updateWhere } = setup();
    expect(await service.setAllWebsiteVisibility(propertyId, { showOnWebsite: true, expectedListings: rows }, actor)).toEqual({ changed: 1 });
    expect(new PgDialect().sqlToQuery(updateWhere.mock.calls[0][0]).params).toEqual([propertyId, second]);
  });
  it.each([{}, { showOnWebsite: 'false', expectedListings: [] }, { showOnWebsite: true, expectedListings: [{ id, showOnWebsite: null }] }, { showOnWebsite: true, expectedListings: [{ id, showOnWebsite: true }, { id, showOnWebsite: true }] }])('validates the full snapshot', async value => {
    expect((await validate(plainToInstance(BulkWebsiteVisibilityDto, value))).length).toBeGreaterThan(0);
  });
  it('requires room management permission', () => {
    expect(Reflect.getMetadata('permissions', RoomController.prototype.setAllWebsiteVisibility)).toEqual(['ops.manage']);
  });
});
