import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { PropertyService } from './property.service';
import { PropertyController } from './property.controller';
import { BookingEngineConfigService } from '../booking-engine/booking-engine-config.service';
const id = 'a0000001-0000-4000-a000-000000000001';
const actor = { userId: 'staff-1', userEmail: 'staff@example.test', ipAddress: null };
function setup(current: object | undefined) {
  const lock = vi.fn().mockResolvedValue(current ? [current] : []);
  const where = vi.fn().mockReturnValue({ for: lock });
  const set = vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([{ id, showOnWebsite: false }]) }) });
  const audit = vi.fn().mockResolvedValue(undefined);
  const tx = { select: () => ({ from: () => ({ where }) }), update: vi.fn(() => ({ set })), insert: vi.fn(() => ({ values: audit })) };
  return { service: new PropertyService({ transaction: (fn: any) => fn(tx) } as never), tx, set, audit, where, lock };
}
describe('property website visibility', () => {
  it('changes only the tenant publication flag and timestamp, preserving individual room choices', async () => {
    const { service, set, audit, where, lock, tx } = setup({ id, showOnWebsite: true });
    await service.setWebsiteVisibility(id, { showOnWebsite: false, expectedShowOnWebsite: true }, actor);
    expect(new PgDialect().sqlToQuery(where.mock.calls[0][0]).params).toEqual([id]);
    expect(lock).toHaveBeenCalledWith('update');
    expect(set).toHaveBeenCalledWith({ showOnWebsite: false, updatedAt: expect.any(Date) });
    expect(tx.update).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ propertyId: id, userId: actor.userId, previousValue: { showOnWebsite: true }, newValue: { showOnWebsite: false } }));
  });
  it.each([[undefined, 404], [{ id, showOnWebsite: false }, 409]])('rejects missing and stale properties', async (row, status) => {
    const { service, tx } = setup(row as object | undefined);
    await expect(service.setWebsiteVisibility(id, { showOnWebsite: false, expectedShowOnWebsite: true }, actor)).rejects.toMatchObject({ status });
    expect(tx.update).not.toHaveBeenCalled();
  });
  it('checks authenticated tenant membership before calling the service', () => {
    const service = { setWebsiteVisibility: vi.fn() };
    const controller = new PropertyController(service as never, { get: () => 'true' } as never);
    expect(() => controller.setWebsiteVisibility(id, { showOnWebsite: false, expectedShowOnWebsite: true }, actor)).toThrow('access');
    expect(service.setWebsiteVisibility).not.toHaveBeenCalled();
  });
  it.each([{ rows: [] }, { rows: [{ isActive: true, showOnWebsite: false }] }, { rows: [{ isActive: false, showOnWebsite: true }] }])('fails closed for unavailable property rows', async ({ rows }) => {
    const service = new BookingEngineConfigService({ select: () => ({ from: () => ({ where: async () => rows }) }) } as never, {} as never);
    expect(await service.isWebsiteVisible(id)).toBe(false);
  });
  it('holds a scoped share lock during the final booking recheck', async () => {
    const lock = vi.fn().mockResolvedValue([{ isActive: true, showOnWebsite: true }]);
    const where = vi.fn().mockReturnValue({ for: lock });
    const tx = { select: () => ({ from: () => ({ where }) }) };
    const service = new BookingEngineConfigService({} as never, {} as never);
    expect(await service.isWebsiteVisible(id, tx, true)).toBe(true);
    expect(new PgDialect().sqlToQuery(where.mock.calls[0][0]).params).toEqual([id]);
    expect(lock).toHaveBeenCalledWith('share');
  });
});
