import 'reflect-metadata';
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { BookingEngineConfigService } from './booking-engine-config.service';
import { BookingEngineController } from './booking-engine.controller';
const propertyId = 'a0000001-0000-4000-a000-000000000001';
function setup(config: object) {
  const where = vi.fn().mockResolvedValue([{ roomTypeId: 'type-a', from: '2030-01-01', through: '2030-12-31' }]);
  const db = { select: vi.fn().mockReturnValue({ from: vi.fn().mockReturnValue({ innerJoin: vi.fn().mockReturnValue({ where }) }) }) };
  const service = new BookingEngineConfigService(db as never, { get: vi.fn() } as never);
  vi.spyOn(service, 'isWebsiteVisible').mockResolvedValue(true);
  vi.spyOn(service, 'getConfig').mockResolvedValue(config as never);
  return { service, db, where };
}
describe('public rate coverage', () => {
  it('omits coverage for a hidden property', async () => {
    const { service, db } = setup({ isEnabled: true });
    vi.mocked(service.isWebsiteVisible).mockResolvedValue(false);
    expect(await service.getPublicRateCoverage(propertyId)).toEqual([]);
    expect(db.select).not.toHaveBeenCalled();
  });
  it('scopes the query to the credential property and active sellable room types and plans', async () => {
    const { service, db, where } = setup({ isEnabled: true, sellableRoomTypeIds: ['type-a'], sellableRatePlanIds: ['plan-a'] });
    const result = await service.getPublicRateCoverage(propertyId);
    expect(result).toEqual([{ roomTypeId: 'type-a', from: '2030-01-01', through: '2030-12-31' }]);
    expect(Object.keys(db.select.mock.calls[0][0])).toEqual(['ratePlanId', 'roomTypeId', 'from', 'through', 'importSource', 'importStatus']);
    const sql = new PgDialect().sqlToQuery(where.mock.calls[0][0]);
    expect(sql.params).toEqual([true, true, propertyId, true, 'plan-a', 'type-a']);
    expect(sql.sql).toContain('"room_types"."show_on_website"');
    expect(sql.sql).toContain('"rate_plans"."property_id"');
  });
  it.each([
    { isEnabled: false, sellableRoomTypeIds: ['type-a'], sellableRatePlanIds: ['plan-a'] },
    { isEnabled: true, sellableRoomTypeIds: [], sellableRatePlanIds: ['plan-a'] },
    { isEnabled: true, sellableRoomTypeIds: ['type-a'], sellableRatePlanIds: [] },
  ])('does not expose coverage when booking or either allow-list is closed', async config => {
    const { service, db } = setup(config);
    expect(await service.getPublicRateCoverage(propertyId)).toEqual([]);
    expect(db.select).not.toHaveBeenCalled();
  });
  it('uses the imported window and omits unavailable imported plans', async () => {
    const {service,where} = setup({isEnabled:true,sellableRoomTypeIds:['type-a'],sellableRatePlanIds:['plan-a','plan-b']});
    where.mockResolvedValue([
      {ratePlanId:'plan-a',roomTypeId:'type-a',from:'2030-01-03',through:null,
        importSource:'feed', importStatus:{from:'2030-01-01',through:'2030-02-01'}},
      {ratePlanId:'plan-b',roomTypeId:'type-a',from:null,through:null,importSource:'feed',importStatus:null},
    ] as never);
    expect(await service.getPublicRateCoverage(propertyId)).toEqual([
      {ratePlanId:'plan-a',roomTypeId:'type-a',from:'2030-01-03',through:'2030-02-01'},
    ]);
  });
  it('takes property scope from the verified booking key, never a caller query', async () => {
    const getPublicRateCoverage = vi.fn().mockResolvedValue([]);
    const controller = new BookingEngineController({} as never, { getPublicRateCoverage } as never);
    await controller.rateCoverage({ bookingEngine: { propertyId }, query: { propertyId: 'other' } });
    expect(getPublicRateCoverage).toHaveBeenCalledWith(propertyId);
  });
});
