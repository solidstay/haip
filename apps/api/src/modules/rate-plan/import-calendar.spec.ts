import { compareCalendar } from './import-calendar.service';
import type { ImportCalendarDto } from './dto/import-calendar.dto';

type Plan = Parameters<typeof compareCalendar>[0];
type Row = Parameters<typeof compareCalendar>[1][number];
const plan = { isActive: true, roomTypeId: 'room', type: 'bar', channelCodes: ['booking_engine'], currencyCode: 'GBP' } as Plan;
const dto: ImportCalendarDto = {
  source: 'feed:room', refreshedAt: '2026-03-01T10:00:00Z', roomTypeId: 'room', currency: 'GBP',
  nights: ['2026-03-01', '2026-03-02'].map(date => ({ date, price: 99, minStay: 2, closedToArrival: false, closedToDeparture: false })),
};
const rows = dto.nights.map(n => ({ startDate: n.date, endDate: n.date, rateOverride: '99.00', minLos: 2,
  importSource: dto.source, closedToArrival: false, closedToDeparture: false, isClosed: false })) as Row[];
const imported = { ...plan, importSource: dto.source, importRevision: new Date(dto.refreshedAt) };

describe('external dated rate calendar', () => {
  it('creates only missing nights and replays unchanged input without replacing rows', () => {
    expect(compareCalendar(plan, [], dto).write).toEqual(dto.nights);
    expect(compareCalendar(imported, rows, dto)).toMatchObject({ write: [], remove: [] });
  });
  it('rolls a calendar forward without replacing the overlapping night', () => {
    const next = { ...dto, nights: [dto.nights[1]!, { ...dto.nights[1]!, date: '2026-03-03' }] };
    expect(compareCalendar(imported, rows, next)).toMatchObject({ write: [next.nights[1]], remove: [rows[0]] });
  });
  it('rejects gaps, conflicting version, rewinds and shortening', () => {
    expect(() => compareCalendar(plan, [], { ...dto, nights: [dto.nights[0]!, dto.nights[0]!] })).toThrow(/consecutive/);
    expect(() => compareCalendar(imported, rows, { ...dto, refreshedAt: '2026-02-28T10:00:00Z' })).toThrow(/newer revision/);
    expect(() => compareCalendar(imported, rows, { ...dto, nights: dto.nights.map(n => ({ ...n, price: 100 })) })).toThrow(/same source revision/);
    expect(() => compareCalendar(imported, rows, { ...dto, nights: dto.nights.slice(0, 1) })).toThrow(/truncate/);
  });
  it('protects manually entered rates, another source, adjustments, room and currency', () => {
    expect(() => compareCalendar(plan, [{ ...rows[0]!, importSource: null }], dto)).toThrow(/overlap/);
    expect(() => compareCalendar({ ...plan, importSource: 'different' }, rows, dto)).toThrow(/source/);
    for (const change of [{ roomTypeId: 'other' }, { currencyCode: 'USD' }, { channelCodes: ['ota'] },
      { losAdjustments: [{ minNights: 3, adjustmentType: 'percentage' as const, adjustmentValue: 5 }] }]) {
      expect(() => compareCalendar({ ...plan, ...change }, [], dto)).toThrow(/matching/);
    }
  });
  it('imports only nights within the rate plan dates and rejects a disjoint window', () => {
    const ranged = { ...plan, validFrom: '2026-03-02', validTo: '2026-03-02' };
    expect(compareCalendar(ranged, [{ ...rows[0]!, importSource: null }], dto)).toMatchObject({
      from: '2026-03-02', to: '2026-03-02', clipped: true, write: [dto.nights[1]], remove: [],
    });
    expect(() => compareCalendar({ ...plan, validTo: '2026-02-28' }, [], dto)).toThrow(/outside the rate plan dates/);
  });
  it('keeps already published future prices outside a newly shortened plan', () => {
    expect(compareCalendar({ ...imported, validTo: '2026-03-01' }, rows, dto)).toMatchObject({
      from: '2026-03-01', to: '2026-03-01', clipped: true, write: [], remove: [],
    });
  });
});

describe('changing imported calendar source', () => {
  const replacement = { ...dto, source:'new:room', refreshedAt:'2026-03-01T09:00:00Z' };

  it('replaces only the expected source and leaves unrelated staff dates in place', () => {
    const manual = {...rows[0]!,startDate:'2026-03-20',endDate:'2026-03-20',importSource:null};
    expect(compareCalendar(imported,[...rows,manual],replacement,dto.source))
      .toMatchObject({write:replacement.nights,remove:rows});
    expect(() => compareCalendar(imported, rows, replacement, 'unexpected')).toThrow(/source changed/);
    expect(() => compareCalendar(imported, rows, replacement)).toThrow(/source/);
  });

  it('rejects an overlapping manual rule and an incomplete replacement', () => {
    expect(() => compareCalendar(imported,[...rows,{...rows[0]!,importSource:null}],replacement,dto.source)).toThrow(/overlap/);
    expect(() => compareCalendar(imported,rows,{...replacement,nights:[replacement.nights[0]!]},dto.source)).toThrow(/truncate/);
  });

  it('replays a successful replacement after a lost response', () => {
    const replaced = {...imported,importSource:replacement.source,importRevision:new Date(replacement.refreshedAt)};
    expect(compareCalendar(replaced,rows.map(r=>({...r,importSource:replacement.source})),replacement,dto.source))
      .toMatchObject({write:[],remove:[]});
  });
});
