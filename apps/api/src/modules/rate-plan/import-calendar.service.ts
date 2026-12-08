import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { auditLogs, ratePlans, rateRestrictions } from '@telivityhaip/database';
import { DRIZZLE } from '../../database/database.module';
import { ImportCalendarDto } from './dto/import-calendar.dto';

type StoredNight = typeof rateRestrictions.$inferSelect;
type Plan = typeof ratePlans.$inferSelect;

export function compareCalendar(plan: Plan, rows: StoredNight[], dto: ImportCalendarDto, expectedSource?: string) {
  const requestedFrom = dto.nights[0]!.date;
  const requestedTo = dto.nights[dto.nights.length - 1]!.date;
  if (dto.nights.some((n, i) => Date.parse(n.date) !== Date.parse(requestedFrom) + i * 86400000)) {
    throw new BadRequestException('Calendar must cover consecutive nights in order');
  }
  if (!plan.isActive || plan.roomTypeId !== dto.roomTypeId || plan.currencyCode !== dto.currency ||
      plan.type !== 'bar' || !plan.channelCodes?.length || plan.channelCodes.some(c => c !== 'booking_engine') || plan.losAdjustments?.length || plan.occupancyBands?.length ||
      plan.guestCountAdjustments?.length) {
    throw new ConflictException('Calendar requires a matching active base rate plan without adjustments');
  }
  const from = plan.validFrom && plan.validFrom > requestedFrom ? plan.validFrom : requestedFrom;
  const to = plan.validTo && plan.validTo < requestedTo ? plan.validTo : requestedTo;
  if (from > to) throw new ConflictException('The price calendar falls outside the rate plan dates');
  const clipped = from !== requestedFrom || to !== requestedTo;
  const nights = dto.nights.filter(night => night.date >= from && night.date <= to);
  if (expectedSource && (expectedSource === dto.source ||
      (plan.importSource !== expectedSource && plan.importSource !== dto.source))) {
    throw new ConflictException('The previous calendar source changed');
  }
  const replacing = !!expectedSource && plan.importSource === expectedSource;
  if (!replacing && ((plan.importSource && plan.importSource !== dto.source) ||
      (plan.importRevision && plan.importRevision.getTime() > Date.parse(dto.refreshedAt)))) {
    throw new ConflictException('Another source or newer revision already owns this calendar');
  }
  const owned = rows.filter(r => r.importSource === (replacing ? expectedSource : dto.source));
  const ownedSource = replacing ? expectedSource : dto.source;
  if (rows.some(r => r.importSource !== ownedSource && r.startDate <= to && r.endDate >= from)) {
    throw new ConflictException('Existing staff restrictions overlap the calendar');
  }
  if (owned.length && (!owned.some(r => r.startDate <= from) || !owned.every(r => r.endDate <= requestedTo))) {
    throw new ConflictException('The calendar window cannot move backwards or truncate future rates');
  }
  if (replacing) return { from, to, clipped, write: nights, remove: owned };
  const byDate = new Map(owned.map(r => [r.startDate, r]));
  const remove = owned.filter(r => r.startDate < from);
  const write = nights.filter(n => {
    const row = byDate.get(n.date);
    if (!row) return true;
    if (row.endDate === n.date && Number(row.rateOverride) === n.price && row.minLos === n.minStay &&
        row.closedToArrival === n.closedToArrival && row.closedToDeparture === n.closedToDeparture &&
        !row.isClosed && row.maxLos == null && row.dayOfWeekOverrides == null) return false;
    if (plan.importRevision?.getTime() === Date.parse(dto.refreshedAt)) {
      throw new ConflictException('Conflicting data for the same source revision');
    }
    remove.push(row);
    return true;
  });
  return { from, to, clipped, write, remove };
}

@Injectable()
export class ImportCalendarService {
  constructor(@Inject(DRIZZLE) private readonly db: any) {}

  async apply(propertyId: string, ratePlanId: string, dto: ImportCalendarDto, actor: string, expectedSource?: string) {
    return this.db.transaction(async (tx: any) => {
      const identity = and(eq(ratePlans.propertyId, propertyId), eq(ratePlans.id, ratePlanId));
      const [plan] = await tx.select().from(ratePlans).where(identity).for('update');
      if (!plan) throw new NotFoundException('Rate plan not found');
      const scope = and(eq(rateRestrictions.propertyId, propertyId), eq(rateRestrictions.ratePlanId, ratePlanId));
      const rows = await tx.select().from(rateRestrictions).where(scope).for('update');
      const { write, remove, from, to, clipped } = compareCalendar(plan, rows, dto, expectedSource);
      const summary = { from, to, clipped, written: write.length, removed: remove.length };
      if (dto.preview) return { ...summary, changedDates: write, removedDates: remove.map(r => r.startDate) };
      const status = {
        providerUrl: dto.providerUrl ?? plan.importStatus?.providerUrl,
        providerName: dto.providerName ?? plan.importStatus?.providerName,
        listingName: dto.listingName ?? plan.importStatus?.listingName,
        intervalMinutes: dto.intervalMinutes ?? plan.importStatus?.intervalMinutes,
        checkedAt: new Date().toISOString(), from, through: to,
      };
      if (!remove.length && !write.length && plan.importRevision?.getTime() === Date.parse(dto.refreshedAt)) {
        await tx.update(ratePlans).set({ importStatus: status }).where(identity);
        return summary;
      }
      if (remove.length) {
        await tx.delete(rateRestrictions).where(and(scope, eq(rateRestrictions.importSource, plan.importSource ?? dto.source),
          inArray(rateRestrictions.id, remove.map(r => r.id))));
      }
      if (write.length) {
        await tx.insert(rateRestrictions).values(write.map(n => ({
          propertyId, ratePlanId, importSource: dto.source, startDate: n.date, endDate: n.date,
          rateOverride: n.price.toFixed(2), minLos: n.minStay, closedToArrival: n.closedToArrival,
          closedToDeparture: n.closedToDeparture,
        })));
      }
      await tx.update(ratePlans).set({ importSource: dto.source, importRevision: new Date(dto.refreshedAt), importStatus: status }).where(identity);
      await tx.insert(auditLogs).values({ propertyId, entityType: 'rate_plan', entityId: ratePlanId,
        action: expectedSource ? 'rate_calendar.source_replaced' : 'rate_calendar.imported', previousValue: remove,
        newValue: { actor, source: dto.source, expectedSource, refreshedAt: dto.refreshedAt, ...summary, nights: write } });
      return summary;
    });
  }

  async release(propertyId: string, ratePlanId: string, source: string, actor: string) {
    return this.db.transaction(async (tx: any) => {
      const identity = and(eq(ratePlans.propertyId, propertyId), eq(ratePlans.id, ratePlanId));
      const [plan] = await tx.select().from(ratePlans).where(identity).for('update');
      if (!plan) throw new NotFoundException('Rate plan not found');
      if (plan.importSource !== source) throw new ConflictException('Import source does not match');
      const removed = await tx.delete(rateRestrictions).where(and(eq(rateRestrictions.propertyId, propertyId),
        eq(rateRestrictions.ratePlanId, ratePlanId), eq(rateRestrictions.importSource, source))).returning();
      await tx.update(ratePlans).set({ importSource: null, importRevision: null, importStatus: null }).where(identity);
      await tx.insert(auditLogs).values({ propertyId, entityType: 'rate_plan', entityId: ratePlanId,
        action: 'rate_calendar.released', previousValue: removed, newValue: { actor, source } });
      return { removed: removed.length };
    });
  }
}
