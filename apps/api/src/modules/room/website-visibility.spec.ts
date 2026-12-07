import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { validate } from 'class-validator';
import { PgDialect } from 'drizzle-orm/pg-core';
import { roomTypes } from '@telivityhaip/database';
import { RoomService } from './room.service';
import { WebsiteVisibilityDto } from './dto/website-visibility.dto';
import { RoomController } from './room.controller';
const propertyId = 'a0000001-0000-4000-a000-000000000001';
const id = 'a0000002-0000-4000-a000-000000000001';
const actor = { userId: 'staff-1', userEmail: 'staff@example.test', ipAddress: null };
function setup(current: object | undefined) {
  const lock = vi.fn().mockResolvedValue(current ? [current] : []);
  const selectWhere = vi.fn().mockReturnValue({ for: lock });
  const set = vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([{ id, showOnWebsite: false }]) }) });
  const audit = vi.fn().mockResolvedValue(undefined);
  const tx = { select: () => ({ from: () => ({ where: selectWhere }) }), update: vi.fn(() => ({ set })), insert: vi.fn(() => ({ values: audit })) };
  const service = new RoomService({ transaction: (fn: any) => fn(tx) } as never);
  return { service, tx, set, audit, selectWhere, lock };
}
describe('website visibility', () => {
  it('uses stable saved listing order after a hide/restore update', async () => {
    const orderBy = vi.fn().mockResolvedValue([{ id }]);
    const service = new RoomService({ select: () => ({ from: () => ({ where: () => ({ orderBy }) }) }) } as never);
    expect(await service.findAllRoomTypes(propertyId)).toEqual([{ id }]);
    expect(orderBy).toHaveBeenCalledWith(roomTypes.sortOrder, roomTypes.createdAt, roomTypes.id);
  });
  it('locks the scoped listing, changes only visibility and audits the actor', async () => {
    const { service, set, audit, selectWhere, lock } = setup({ id, showOnWebsite: true });
    await service.setWebsiteVisibility(id, propertyId, { showOnWebsite: false, expectedShowOnWebsite: true }, actor);
    expect(new PgDialect().sqlToQuery(selectWhere.mock.calls[0][0]).params).toEqual([id, propertyId]);
    expect(lock).toHaveBeenCalledWith('update');
    expect(set).toHaveBeenCalledWith({ showOnWebsite: false, updatedAt: expect.any(Date) });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ propertyId, entityId: id, userId: actor.userId, previousValue: { showOnWebsite: true }, newValue: { showOnWebsite: false } }));
  });
  it('rejects a missing/foreign listing without writing', async () => {
    const { service, tx } = setup(undefined);
    await expect(service.setWebsiteVisibility(id, propertyId, { showOnWebsite: false, expectedShowOnWebsite: true }, actor)).rejects.toMatchObject({ status: 404 });
    expect(tx.update).not.toHaveBeenCalled();
  });
  it('rejects a stale staff save', async () => {
    const { service, tx } = setup({ id, showOnWebsite: false });
    await expect(service.setWebsiteVisibility(id, propertyId, { showOnWebsite: false, expectedShowOnWebsite: true }, actor)).rejects.toMatchObject({ status: 409 });
    expect(tx.update).not.toHaveBeenCalled();
  });
  it('can show a hidden listing again without touching inventory', async () => {
    const { service, set } = setup({ id, showOnWebsite: false });
    await service.setWebsiteVisibility(id, propertyId, { showOnWebsite: true, expectedShowOnWebsite: false }, actor);
    expect(set).toHaveBeenCalledWith({ showOnWebsite: true, updatedAt: expect.any(Date) });
  });
  it.each([null, undefined, 'false', 0])('requires explicit boolean fields (%s)', async value => {
    const dto = Object.assign(new WebsiteVisibilityDto(), { showOnWebsite: value, expectedShowOnWebsite: value });
    expect(await validate(dto)).toHaveLength(2);
  });
  it('requires management permission on the staff route', () => {
    expect(Reflect.getMetadata('permissions', RoomController.prototype.setWebsiteVisibility)).toEqual(['ops.manage']);
  });
});
