import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RatePlanService } from './rate-plan.service';
import { GuestCountAdjustmentDto } from './dto/rate-adjustment.dto';
import { EffectiveRateQueryDto } from './dto/effective-rate-query.dto';
import { selectGuestCountAdjustment } from './rate-pricing.util';

const plan = { id: 'rate-a', propertyId: 'property-a', type: 'bar', baseAmount: '100.00', currencyCode: 'USD' };
const tiers = [
  { minGuests: 4, adjustmentType: 'fixed' as const, adjustmentValue: 30 },
  { minGuests: 3, adjustmentType: 'fixed' as const, adjustmentValue: 15 },
];
function setup(rows: any[] = [], extra = {}) {
  const where = vi.fn().mockResolvedValue(rows);
  const db = { select: () => ({ from: () => ({ where }) }) };
  const service = new RatePlanService(db);
  vi.spyOn(service, 'findById').mockResolvedValue({ ...plan, ...extra } as any);
  return { service, where, db };
}

describe('Dated and guest-count rates', () => {
  it('shows the same dated override used for guest rates and falls back outside the managed window', async () => {
    const { service, where } = setup([{ rateOverride: '69.00', startDate: '2027-01-10', endDate: '2027-01-10', minLos: 2, importSource: 'feed' }]);
    const calendar = await service.nightlyCalendar(plan.id, plan.propertyId, '2027-01-10', '2027-01-11');
    expect(calendar.days.map(n => [n.date,n.price])).toEqual([['2027-01-10',69],['2027-01-11',100]]);
    expect(calendar.days[0]!.rules[0]).toMatchObject({ minLos: 2, imported: true });
    expect(where).toHaveBeenCalledTimes(1);
    expect(await validate(plainToInstance(EffectiveRateQueryDto, { nights: '3' }))).toHaveLength(0);
    await expect(service.nightlyCalendar(plan.id, plan.propertyId, '2027-02-31', '2027-03-10')).rejects.toThrow();
    await expect(service.nightlyCalendar(plan.id, plan.propertyId, '2027-01-01', '2027-03-10')).rejects.toThrow();
  });
  it('uses the covered absolute amount before applying the highest guest tier', async () => {
    const { service, where } = setup([{ rateOverride: '160.00' }], { guestCountAdjustments: tiers });
    const result = await service.calculateDerivedRate(plan.id, plan.propertyId, { stayDate: '2027-02-01', guests: 4 });
    expect(result.baseRate).toBe(160);
    expect(result.effectiveRate).toBe(190);
    const query = new PgDialect().sqlToQuery(where.mock.calls[0]![0]);
    expect(query.params).toEqual(['property-a', 'rate-a', '2027-02-01', '2027-02-01']);
    expect(query.sql).toContain('"start_date" <=');
    expect(query.sql).toContain('"end_date" >=');
  });
  it('uses the original base amount outside dated windows and leaves unconfigured plans unchanged', async () => {
    const { service } = setup();
    expect((await service.calculateDerivedRate(plan.id, plan.propertyId, { stayDate: '2027-02-02', guests: 4 })).effectiveRate).toBe(100);
  });
  it('does not silently fall back when overlapping dated prices disagree', async () => {
    const { service } = setup([{ rateOverride: '160.00' }, { rateOverride: '170.00' }]);
    await expect(service.calculateDerivedRate(plan.id, plan.propertyId, { stayDate: '2027-02-01' })).rejects.toThrow(/Conflicting/);
  });
  it('ignores restriction-only windows and accepts duplicate identical overrides including zero', async () => {
    const { service } = setup([{ rateOverride: null }, { rateOverride: '0.00' }, { rateOverride: '0' }]);
    expect((await service.calculateDerivedRate(plan.id, plan.propertyId, { stayDate: '2027-02-01' })).effectiveRate).toBe(0);
  });
  it('uses the parent dated amount for a derived plan', async () => {
    const { service } = setup([{ rateOverride: '160.00' }]);
    vi.mocked(service.findById).mockResolvedValueOnce({ ...plan, type: 'derived', parentRatePlanId: 'parent', derivedAdjustmentType: 'percentage', derivedAdjustmentValue: '-10' } as any).mockResolvedValueOnce({ ...plan, id: 'parent' } as any);
    // Parent has an absolute override; the derived plan has no own override.
    const db = { select: vi.fn().mockReturnValueOnce({ from: () => ({ where: async () => [{ rateOverride: '160.00' }] }) }).mockReturnValueOnce({ from: () => ({ where: async () => [] }) }) };
    expect((await service.calculateDerivedRate(plan.id, plan.propertyId, { stayDate: '2027-02-01' }, db)).effectiveRate).toBe(144);
  });
  it('applies guest tiers after length-of-stay adjustments without mutating tier order', async () => {
    const { service } = setup([{ rateOverride: '160.00' }], { guestCountAdjustments: tiers, losAdjustments: [{ minNights: 7, adjustmentType: 'percentage', adjustmentValue: -10 }] });
    expect((await service.calculateDerivedRate(plan.id, plan.propertyId, { stayDate: '2027-02-01', nights: 7, guests: 3 })).effectiveRate).toBe(159);
    expect(selectGuestCountAdjustment(tiers, 2)).toBeNull();
    expect(selectGuestCountAdjustment(tiers, 4)?.adjustmentValue).toBe(30);
    expect(tiers.map(t => t.minGuests)).toEqual([4, 3]);
  });
  it('validates positive integer guest counts and tier thresholds', async () => {
    expect(await validate(plainToInstance(EffectiveRateQueryDto, { guests: '3' }))).toHaveLength(0);
    expect(await validate(plainToInstance(EffectiveRateQueryDto, { guests: '0' }))).not.toHaveLength(0);
    expect(await validate(plainToInstance(GuestCountAdjustmentDto, { minGuests: 1.5, adjustmentType: 'fixed', adjustmentValue: 15 }))).not.toHaveLength(0);
  });
});
