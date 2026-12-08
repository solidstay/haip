import {
  Injectable,
  Inject,
  Optional,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { eq, and, lte, gte, isNotNull, isNull, sql } from 'drizzle-orm';
import { ratePlans, rateRestrictions, roomTypes, cancellationPolicies, groupProfiles, properties, rooms, reservations } from '@telivityhaip/database';
import { importedCoverage } from './imported-coverage';
import { DRIZZLE } from '../../database/database.module';
import { WebhookService } from '../webhook/webhook.service';
import { CreateRatePlanDto } from './dto/create-rate-plan.dto';
import { UpdateRatePlanDto } from './dto/update-rate-plan.dto';
import { CreateRateRestrictionDto } from './dto/create-rate-restriction.dto';
import { UpdateRateRestrictionDto } from './dto/update-rate-restriction.dto';
import { EffectiveRateQueryDto } from './dto/effective-rate-query.dto';
import {
  applyRateAdjustment,
  nightsBetween,
  selectLosAdjustment,
  selectGuestCountAdjustment,
  type GuestCountAdjustment,
  selectOccupancyBand,
  type LosAdjustment,
  type OccupancyBand,
} from './rate-pricing.util';

export interface EffectiveRateResult {
  effectiveRate: number;
  currency: string;
  baseRate: number;
  nights?: number;
  occupancyPct?: number;
  guestCountAdjustment?: GuestCountAdjustment | null;
  losAdjustment?: LosAdjustment | null;
  occupancyAdjustment?: OccupancyBand | null;
}

@Injectable()
export class RatePlanService {
  constructor(
    @Inject(DRIZZLE) private readonly db: any,
    @Optional() private readonly webhookService?: WebhookService,
  ) {}

  /**
   * Enforce rate-plan sellability for a stay [checkIn, checkOut). Throws 400 if
   * the plan is inactive, the stay is outside validFrom/validTo, or a restriction
   * blocks it: stop-sell (closed), closed-to-arrival on the check-in date,
   * closed-to-departure on the check-out date, or a min/max length-of-stay
   * violation.
   *
   * validTo is the inclusive last consumed night. Checkout is exclusive, so a
   * stay departing the day after validTo is still sellable; a stay that consumes
   * any night after validTo is not.
   *
   * The BOOK path MUST call this. SEARCH only *surfaces* restrictions (it doesn't
   * hard-block CTA/CTD), so without this guard a direct create-reservation call —
   * including one driven by an LLM — could book a date the hotel marked unbookable.
   */
  async assertSellable(
    propertyId: string,
    ratePlanId: string,
    checkIn: string,
    checkOut: string,
    db?: any,
  ): Promise<void> {
    const conn = db ?? this.db;
    const nights = Math.ceil(
      (new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86_400_000,
    );
    if (!(nights > 0)) {
      throw new BadRequestException('Check-out must be after check-in');
    }

    // Plan lookup is scoped by both ids — never infer propertyId from the row.
    const [plan] = await conn
      .select()
      .from(ratePlans)
      .where(and(eq(ratePlans.id, ratePlanId), eq(ratePlans.propertyId, propertyId)));
    if (!plan) {
      throw new NotFoundException(`Rate plan ${ratePlanId} not found`);
    }
    if (plan.isActive === false) {
      throw new BadRequestException('Rate plan is inactive');
    }

    const lastConsumedNight = this.addDaysIso(checkOut, -1);
    if (
      (plan.validFrom && checkIn < plan.validFrom) ||
      (plan.validTo && lastConsumedNight > plan.validTo)
    ) {
      throw new BadRequestException('Rate plan is not valid for the complete stay');
    }

    if (plan.importSource) {
      const coverage = importedCoverage(plan.importStatus);
      if (!coverage || checkIn < coverage.from || lastConsumedNight > coverage.through) {
        throw new BadRequestException('Nightly prices are not available for the complete stay');
      }
    }

    // Restrictions overlapping the stay (scoped by property — multi-tenancy).
    const restrictions = await conn
      .select()
      .from(rateRestrictions)
      .where(
        and(
          eq(rateRestrictions.propertyId, propertyId),
          eq(rateRestrictions.ratePlanId, ratePlanId),
          lte(rateRestrictions.startDate, checkOut),
          gte(rateRestrictions.endDate, checkIn),
        ),
      );

    // A restriction row "covers" a date when its range includes it (ISO dates compare lexically).
    const covers = (r: any, date: string) => r.startDate <= date && r.endDate >= date;

    const consumedRestrictions = restrictions.filter((r: any) => r.startDate < checkOut);
    if (consumedRestrictions.some((r: any) => r.isClosed)) {
      throw new BadRequestException('Rate plan is closed (stop-sell) for the selected dates');
    }
    if (restrictions.some((r: any) => r.closedToArrival && covers(r, checkIn))) {
      throw new BadRequestException('Rate plan is closed to arrival on the check-in date');
    }
    if (restrictions.some((r: any) => r.closedToDeparture && covers(r, checkOut))) {
      throw new BadRequestException('Rate plan is closed to departure on the check-out date');
    }

    const minLos = consumedRestrictions.reduce(
      (m: number | undefined, r: any) => (r.minLos ? Math.max(m ?? 0, r.minLos) : m),
      undefined,
    );
    const maxLos = consumedRestrictions.reduce(
      (m: number | undefined, r: any) => (r.maxLos ? Math.min(m ?? Infinity, r.maxLos) : m),
      undefined,
    );
    if (minLos && nights < minLos) {
      throw new BadRequestException(`Minimum length of stay is ${minLos} night(s)`);
    }
    if (maxLos && maxLos !== Infinity && nights > maxLos) {
      throw new BadRequestException(`Maximum length of stay is ${maxLos} night(s)`);
    }
  }

  // --- Rate Plans ---

  async create(dto: CreateRatePlanDto & { propertyId: string }) {
    // FK ownership (security audit follow-on): roomTypeId is required on the
    // DTO. Without scoping to dto.propertyId, a caller at property A could
    // create a rate plan pointing at property B's room type. The existing
    // derived-parent check below already scopes parentRatePlanId.
    const propertyId = dto.propertyId;
    const [rt] = await this.db
      .select({ id: roomTypes.id })
      .from(roomTypes)
      .where(and(eq(roomTypes.id, dto.roomTypeId), eq(roomTypes.propertyId, propertyId)));
    if (!rt) {
      throw new BadRequestException(`room type ${dto.roomTypeId} not found in this property`);
    }
    if (dto.cancellationPolicyId) {
      const [policy] = await this.db
        .select({ id: cancellationPolicies.id })
        .from(cancellationPolicies)
        .where(
          and(
            eq(cancellationPolicies.id, dto.cancellationPolicyId),
            eq(cancellationPolicies.propertyId, propertyId),
          ),
        );
      if (!policy) {
        throw new BadRequestException(
          `cancellation policy ${dto.cancellationPolicyId} not found in this property`,
        );
      }
    }
    if (dto.groupProfileId) {
      const [gp] = await this.db
        .select({ id: groupProfiles.id })
        .from(groupProfiles)
        .where(
          and(
            eq(groupProfiles.id, dto.groupProfileId),
            eq(groupProfiles.propertyId, propertyId),
          ),
        );
      if (!gp) {
        throw new BadRequestException(
          `group profile ${dto.groupProfileId} not found in this property`,
        );
      }
    }
    if (dto.type === 'derived') {
      if (!dto.parentRatePlanId || !dto.derivedAdjustmentType || !dto.derivedAdjustmentValue) {
        throw new BadRequestException(
          'Derived rate plans require parentRatePlanId, derivedAdjustmentType, and derivedAdjustmentValue',
        );
      }
      // Verify parent exists — must be in same property
      const [parent] = await this.db
        .select()
        .from(ratePlans)
        .where(
          and(
            eq(ratePlans.id, dto.parentRatePlanId),
            eq(ratePlans.propertyId, propertyId),
          ),
        );
      if (!parent) {
        throw new NotFoundException(`Parent rate plan ${dto.parentRatePlanId} not found`);
      }
      // Prevent circular reference
      if (parent.parentRatePlanId === dto.parentRatePlanId) {
        throw new BadRequestException('Circular derived rate chain detected');
      }
    }

    const [ratePlan] = await this.db
      .insert(ratePlans)
      .values(dto)
      .returning();
    return ratePlan;
  }

  async findAll(propertyId: string) {
    return this.db
      .select()
      .from(ratePlans)
      .where(
        and(eq(ratePlans.propertyId, propertyId), eq(ratePlans.isActive, true)),
      );
  }

  async findById(id: string, propertyId: string, db?: any, lockForUpdate = false) {
    const conn = db ?? this.db;
    const query = conn
      .select()
      .from(ratePlans)
      .where(and(eq(ratePlans.id, id), eq(ratePlans.propertyId, propertyId)));
    const [ratePlan] = lockForUpdate ? await query.for('update') : await query;
    if (!ratePlan) {
      throw new NotFoundException(`Rate plan ${id} not found`);
    }
    return ratePlan;
  }

  async update(id: string, propertyId: string, dto: UpdateRatePlanDto) {
    // FK ownership (security audit follow-on): UpdateRatePlanDto omits propertyId
    // and roomTypeId but NOT parentRatePlanId. Without scoping that FK to the
    // request's propertyId, a caller could re-parent a rate plan onto another
    // tenant's chain. Verify before the update.
    if (dto.parentRatePlanId) {
      const [parent] = await this.db
        .select({ id: ratePlans.id })
        .from(ratePlans)
        .where(and(eq(ratePlans.id, dto.parentRatePlanId), eq(ratePlans.propertyId, propertyId)));
      if (!parent) {
        throw new BadRequestException(`parent rate plan ${dto.parentRatePlanId} not found in this property`);
      }
    }
    if (dto.cancellationPolicyId) {
      const [policy] = await this.db
        .select({ id: cancellationPolicies.id })
        .from(cancellationPolicies)
        .where(
          and(
            eq(cancellationPolicies.id, dto.cancellationPolicyId),
            eq(cancellationPolicies.propertyId, propertyId),
          ),
        );
      if (!policy) {
        throw new BadRequestException(
          `cancellation policy ${dto.cancellationPolicyId} not found in this property`,
        );
      }
    }
    const [ratePlan] = await this.db
      .update(ratePlans)
      .set({ ...dto, updatedAt: new Date() })
      .where(and(eq(ratePlans.id, id), eq(ratePlans.propertyId, propertyId)))
      .returning();
    if (!ratePlan) {
      throw new NotFoundException(`Rate plan ${id} not found`);
    }
    // Drive channel ARI delta when base price / plan fields change in the PMS UI.
    await this.webhookService?.emit(
      'rate_plan.updated',
      'rate_plan',
      ratePlan.id,
      {
        ratePlanId: ratePlan.id,
        startDate: new Date().toISOString().slice(0, 10),
        endDate: this.addDaysIso(new Date().toISOString().slice(0, 10), 90),
      },
      propertyId,
    );
    return ratePlan;
  }

  /**
   * Calculate the effective rate for a rate plan.
   * Resolves derived chains, then applies LOS and occupancy-based adjustments
   * when stay context (nights / dates) is provided.
   */
  async calculateDerivedRate(
    id: string,
    propertyId: string,
    context?: EffectiveRateQueryDto,
    db?: any,
    lockForUpdate = false,
  ): Promise<EffectiveRateResult> {
    const ratePlan = await this.findById(id, propertyId, db, lockForUpdate);

    const stayDate = context?.stayDate ?? context?.checkIn;
    if (ratePlan.importSource && stayDate) {
      const coverage = importedCoverage(ratePlan.importStatus);
      if (!coverage || stayDate < coverage.from || stayDate > coverage.through) {
        throw new BadRequestException('Nightly prices are not available for this date');
      }
    }
    let baseRate: number;
    if (ratePlan.type !== 'derived' || !ratePlan.parentRatePlanId) {
      baseRate = Number(ratePlan.baseAmount);
    } else {
      const parent = await this.findById(
        ratePlan.parentRatePlanId,
        propertyId,
        db,
        lockForUpdate,
      );
      const parentAmount = await this.datedBaseAmount(parent.id, propertyId, Number(parent.baseAmount), stayDate, db);
      const adjustmentValue = Number(ratePlan.derivedAdjustmentValue);

      if (ratePlan.derivedAdjustmentType === 'percentage') {
        baseRate = parentAmount * (1 + adjustmentValue / 100);
      } else {
        baseRate = parentAmount + adjustmentValue;
      }
    }

    baseRate = await this.datedBaseAmount(id, propertyId, baseRate, stayDate, db);
    let effectiveRate = baseRate;
    let nights = context?.nights;
    if (!nights && context?.checkIn && context?.checkOut) {
      nights = nightsBetween(context.checkIn, context.checkOut);
    }

    const losAdjustment = selectLosAdjustment(
      ratePlan.losAdjustments as LosAdjustment[] | null,
      nights ?? 0,
    );
    if (losAdjustment) {
      effectiveRate = applyRateAdjustment(effectiveRate, losAdjustment);
    }

    let occupancyPct: number | undefined;
    let occupancyAdjustment: OccupancyBand | null = null;
    if (stayDate && ratePlan.occupancyBands?.length) {
      occupancyPct = await this.getStayOccupancyPct(propertyId, stayDate, db);
      occupancyAdjustment = selectOccupancyBand(
        ratePlan.occupancyBands as OccupancyBand[],
        occupancyPct,
      );
      if (occupancyAdjustment) {
        effectiveRate = applyRateAdjustment(effectiveRate, occupancyAdjustment);
      }
    }

    const guestCountAdjustment = selectGuestCountAdjustment(
      ratePlan.guestCountAdjustments, context?.guests ?? 0,
    );
    if (guestCountAdjustment) {
      effectiveRate = applyRateAdjustment(effectiveRate, guestCountAdjustment);
    }

    return {
      guestCountAdjustment,
      effectiveRate: Math.max(0, Number(effectiveRate.toFixed(2))),
      currency: ratePlan.currencyCode,
      baseRate: Math.max(0, Number(baseRate.toFixed(2))),
      ...(nights ? { nights } : {}),
      ...(occupancyPct != null ? { occupancyPct: Math.round(occupancyPct * 100) / 100 } : {}),
      losAdjustment: losAdjustment ?? null,
      occupancyAdjustment: occupancyAdjustment ?? null,
    };
  }

  async nightlyCalendar(id: string, propertyId: string, from: string, to: string) {
    const validDay = (day: string) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
      && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
    const count = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
    if (!validDay(from) || !validDay(to) || count < 1 || count > 31) {
      throw new BadRequestException('Select a period of 1 to 31 nights');
    }
    const plan = await this.findById(id, propertyId);
    const rows = await this.db.select().from(rateRestrictions).where(and(
      eq(rateRestrictions.propertyId, propertyId), eq(rateRestrictions.ratePlanId, id),
      lte(rateRestrictions.startDate, to), gte(rateRestrictions.endDate, from),
    ));
    const simple = plan.type !== 'derived' && !plan.occupancyBands?.length && !plan.losAdjustments?.length && !plan.guestCountAdjustments?.length;
    const days = [];
    const coverage = importedCoverage(plan.importStatus);
    for (let i = 0; i < count; i++) {
      const date = this.addDaysIso(from, i);
      const rules = rows.filter((r: typeof rateRestrictions.$inferSelect) => r.startDate <= date && date <= r.endDate);
      const hasPrice = !plan.importSource || (coverage && date >= coverage.from && date <= coverage.through);
      const price = !hasPrice ? null : simple ? this.pickDatedAmount(rules, Number(plan.baseAmount))
        : (await this.calculateDerivedRate(id, propertyId, { stayDate: date, nights: 1, guests: 1 })).effectiveRate;
      days.push({ date, price, rules: rules.map((r: typeof rateRestrictions.$inferSelect) => ({
        minLos: r.minLos, maxLos: r.maxLos, isClosed: r.isClosed,
        closedToArrival: r.closedToArrival, closedToDeparture: r.closedToDeparture, imported: !!r.importSource,
      })) });
    }
    return { currency: plan.currencyCode, days };
  }

  /** Absolute dated prices also govern direct quotes, not only channel ARI. */
  private async datedBaseAmount(
    ratePlanId: string, propertyId: string, fallback: number,
    stayDate?: string, db?: any,
  ): Promise<number> {
    if (!stayDate) return fallback;
    const rows = await (db ?? this.db).select().from(rateRestrictions).where(and(
      eq(rateRestrictions.propertyId, propertyId),
      eq(rateRestrictions.ratePlanId, ratePlanId),
      lte(rateRestrictions.startDate, stayDate),
      gte(rateRestrictions.endDate, stayDate),
    ));
    return this.pickDatedAmount(rows, fallback);
  }

  private pickDatedAmount(rows: { rateOverride: string | null }[], fallback: number): number {
    const amounts = [...new Set<number>(rows
      .filter((r: any) => r.rateOverride != null)
      .map((r: any) => Number(r.rateOverride)))];
    // Never choose an arbitrary price when overlapping windows disagree.
    if (amounts.length > 1 || amounts.some((n) => !Number.isFinite(n) || n < 0)) {
      throw new BadRequestException('Conflicting or invalid dated rate overrides');
    }
    return amounts[0] ?? fallback;
  }

  /**
   * Projected occupancy % for a stay date (confirmed/in-house reservations).
   */
  async getStayOccupancyPct(propertyId: string, stayDate: string, db?: any): Promise<number> {
    const conn = db ?? this.db;
    const [property] = await conn
      .select({ totalRooms: properties.totalRooms })
      .from(properties)
      .where(eq(properties.id, propertyId));
    const totalRooms = property?.totalRooms ?? 0;

    const roomStatusCounts = await conn
      .select({
        status: rooms.status,
        count: sql<number>`count(*)::int`,
      })
      .from(rooms)
      .where(and(eq(rooms.propertyId, propertyId), eq(rooms.isActive, true)))
      .groupBy(rooms.status);

    let unavailableRooms = 0;
    for (const row of roomStatusCounts) {
      if (row.status === 'out_of_order' || row.status === 'out_of_service') {
        unavailableRooms += row.count;
      }
    }
    const availableRooms = totalRooms - unavailableRooms;

    const [soldResult] = await conn
      .select({ count: sql<number>`count(distinct ${reservations.id})::int` })
      .from(reservations)
      .where(
        and(
          eq(reservations.propertyId, propertyId),
          sql`${reservations.status} not in ('cancelled', 'no_show')`,
          lte(reservations.arrivalDate, stayDate),
          sql`${reservations.departureDate} > ${stayDate}`,
        ),
      );

    const roomsSold = soldResult?.count ?? 0;
    return availableRooms > 0 ? (roomsSold / availableRooms) * 100 : 0;
  }

  // --- Rate Restrictions ---

  private async assertEditableWindow(tx: any, propertyId: string, ratePlanId: string, start: string, end: string) {
    if (start > end) throw new BadRequestException('End date precedes start date');
    const [overlap] = await tx.select({ id: rateRestrictions.id }).from(rateRestrictions).where(and(
      eq(rateRestrictions.propertyId, propertyId), eq(rateRestrictions.ratePlanId, ratePlanId),
      isNotNull(rateRestrictions.importSource), lte(rateRestrictions.startDate, end), gte(rateRestrictions.endDate, start),
    )).limit(1);
    if (overlap) throw new ConflictException('An imported calendar manages these dates');
  }

  async createRestriction(
    ratePlanId: string,
    propertyId: string,
    dto: CreateRateRestrictionDto,
  ) {
    const restriction = await this.db.transaction(async (tx: any) => {
      const plan = await this.findById(ratePlanId, propertyId, tx, true);
      if (plan.importSource) await this.assertEditableWindow(tx, propertyId, ratePlanId, dto.startDate, dto.endDate);
      const [created] = await tx.insert(rateRestrictions).values({ ...dto, ratePlanId, propertyId }).returning();
      return created;
    });
    await this.webhookService?.emit(
      'rate_restriction.created',
      'rate_restriction',
      restriction.id,
      {
        ratePlanId,
        startDate: restriction.startDate,
        endDate: restriction.endDate,
      },
      propertyId,
    );
    return restriction;
  }

  async findRestrictions(ratePlanId: string, propertyId: string) {
    await this.findById(ratePlanId, propertyId); // Verify rate plan exists + tenant scope
    return this.db
      .select()
      .from(rateRestrictions)
      .where(
        and(
          eq(rateRestrictions.ratePlanId, ratePlanId),
          eq(rateRestrictions.propertyId, propertyId),
        ),
      );
  }

  async updateRestriction(
    id: string,
    propertyId: string,
    dto: UpdateRateRestrictionDto,
    ratePlanId: string,
  ) {
    const restriction = await this.db.transaction(async (tx: any) => {
      const plan = await this.findById(ratePlanId, propertyId, tx, true);
      const scope = and(eq(rateRestrictions.id, id), eq(rateRestrictions.propertyId, propertyId), eq(rateRestrictions.ratePlanId, ratePlanId));
      const [current] = await tx.select().from(rateRestrictions).where(scope).for('update');
      if (!current) throw new NotFoundException(`Rate restriction ${id} not found`);
      if (current.importSource) throw new ConflictException('This restriction is managed by an imported calendar');
      if (plan.importSource) await this.assertEditableWindow(tx, propertyId, ratePlanId, dto.startDate ?? current.startDate, dto.endDate ?? current.endDate);
      const [updated] = await tx.update(rateRestrictions).set({ ...dto, updatedAt: new Date() }).where(scope).returning();
      return updated;
    });
    await this.webhookService?.emit(
      'rate_restriction.updated',
      'rate_restriction',
      restriction.id,
      {
        ratePlanId: restriction.ratePlanId,
        startDate: restriction.startDate,
        endDate: restriction.endDate,
      },
      propertyId,
    );
    return restriction;
  }

  async deleteRestriction(id: string, propertyId: string, ratePlanId: string) {
    const [restriction] = await this.db
      .delete(rateRestrictions)
      .where(
        and(
          eq(rateRestrictions.id, id),
          eq(rateRestrictions.ratePlanId, ratePlanId),
          isNull(rateRestrictions.importSource),
          eq(rateRestrictions.propertyId, propertyId),
        ),
      )
      .returning();
    if (!restriction) {
      throw new NotFoundException(`Rate restriction ${id} not found`);
    }
    await this.webhookService?.emit(
      'rate_restriction.deleted',
      'rate_restriction',
      id,
      {
        ratePlanId: restriction.ratePlanId,
        startDate: restriction.startDate,
        endDate: restriction.endDate,
      },
      propertyId,
    );
    return { deleted: true };
  }

  private addDaysIso(dateStr: string, days: number): string {
    const d = new Date(`${dateStr}T00:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
}
