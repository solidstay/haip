import { BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { auditLogs, icalFeeds } from '@telivityhaip/database';
import { PgDialect } from 'drizzle-orm/pg-core';
import { IcalService } from './ical.service';

const PROPERTY_ID = 'aaaaaaaa-0000-4000-a000-000000000001';
const OTHER_PROPERTY_ID = 'bbbbbbbb-0000-4000-a000-000000000002';
const ROOM_TYPE_ID = 'cccccccc-0000-4000-a000-000000000003';
const FEED_ID = 'dddddddd-0000-4000-a000-000000000004';

function config() {
  return {
    get: vi.fn((key: string) => {
      if (key === 'ICAL_SIGNING_SECRET') return 'test-ical-secret';
      if (key === 'PUBLIC_API_BASE_URL') return 'https://api.example.com';
      return undefined;
    }),
  };
}

function selectDb(rows: any[], orderByRows?: any[]) {
  let i = 0;
  return {
    select: vi.fn(() => {
      const stage = i++;
      return {
        from: vi.fn(() => ({
          where: vi.fn(() => (
            stage === 1 && orderByRows
              ? { orderBy: vi.fn().mockResolvedValue(orderByRows) }
              : Promise.resolve(rows)
          )),
        })),
      };
    }),
  };
}

describe('IcalService', () => {
  let cfg: ReturnType<typeof config>;

  beforeEach(() => {
    cfg = config();
  });

  it('rejects import feed creation when the room type is outside the property', async () => {
    const db = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn().mockResolvedValue([]),
        })),
      })),
      insert: vi.fn(),
      transaction: vi.fn(),
    };
    const service = new IcalService(db as any, cfg as any);

    await expect(
      service.create({
        propertyId: PROPERTY_ID,
        roomTypeId: ROOM_TYPE_ID,
        direction: 'import',
        name: 'Airbnb',
        sourceUrl: 'https://calendar.example.com/a.ics',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('does not find a feed without a matching propertyId', async () => {
    const db = selectDb([]);
    const service = new IcalService(db as any, cfg as any);

    await expect(service.findById(FEED_ID, OTHER_PROPERTY_ID)).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each([
    [undefined, 'https://api.example.com'],
    ['', 'https://api.example.com'],
    ['   ', 'https://api.example.com'],
    [' https://ical.example.com/api/v1/ ', 'https://ical.example.com/api/v1'],
  ])('creates a compact export using base override %s and stores only the token hash', async (override, expectedBase) => {
    const originalGet = cfg.get.getMockImplementation()!;
    cfg.get.mockImplementation(key => key === 'ICAL_EXPORT_BASE_URL' ? override : originalGet(key));
    const feed = {
      id: FEED_ID,
      propertyId: PROPERTY_ID,
      roomTypeId: ROOM_TYPE_ID,
      direction: 'export',
      name: 'Vrbo export',
      sourceUrl: null,
      tokenHash: null,
      isActive: true,
      lastSyncAt: null,
      lastSyncStatus: null,
      lastSyncError: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    let storedTokenHash: string | undefined;
    const auditValues = vi.fn();
    const tx = {
      insert: vi.fn((table: any) => ({
        values: vi.fn((values: any) => {
          if (table === auditLogs) {
            auditValues(values);
            return Promise.resolve();
          }
          return { returning: vi.fn().mockResolvedValue([feed]) };
        }),
      })),
      update: vi.fn((table: any) => ({
        set: vi.fn((values: any) => {
          expect(table).toBe(icalFeeds);
          storedTokenHash = values.tokenHash;
          return {
            where: vi.fn(() => ({
              returning: vi.fn().mockResolvedValue([{ ...feed, tokenHash: values.tokenHash }]),
            })),
          };
        }),
      })),
    };
    const db = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn().mockResolvedValue([{ id: ROOM_TYPE_ID }]),
        })),
      })),
      transaction: vi.fn(async (cb: any) => cb(tx)),
    };
    const service = new IcalService(db as any, cfg as any);

    const result = await service.create({
      propertyId: PROPERTY_ID,
      roomTypeId: ROOM_TYPE_ID,
      direction: 'export',
      name: 'Vrbo export',
    });

    expect(result.exportUrl?.split('?')[0]).toBe(`${expectedBase}/ical/export.ics`);
    const url = new URL(result.exportUrl!);
    expect(url.searchParams.get('token')).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(createHash('sha256').update(url.searchParams.get('token')!).digest('hex')).toBe(storedTokenHash);
    expect(result.feed).not.toHaveProperty('tokenHash');
    expect(storedTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(auditValues).toHaveBeenCalledWith(expect.objectContaining({
      propertyId: PROPERTY_ID,
      action: 'create',
      entityType: 'ical_feed',
      entityId: FEED_ID,
    }));
  });

  it('exports busy reservation blocks after token verification', async () => {
    const baseFeed = {
      id: FEED_ID,
      propertyId: PROPERTY_ID,
      roomTypeId: ROOM_TYPE_ID,
      direction: 'export',
      name: 'Google bridge',
      sourceUrl: null,
      isActive: true,
      lastSyncAt: null,
      lastSyncStatus: null,
      lastSyncError: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const payload = Buffer.from(JSON.stringify({ kind: 'ical-export', feedId: FEED_ID, propertyId: PROPERTY_ID, roomTypeId: ROOM_TYPE_ID, nonce: 'legacy-fixture' })).toString('base64url');
    const token = `${payload}.${createHmac('sha256', 'test-ical-secret').update(payload).digest('base64url')}`;
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const stageRows = [ [{ ...baseFeed, tokenHash }], [{ id: 'res-1', arrivalDate: '2026-09-01', departureDate: '2026-09-04' }], [{ id: 'unit-1' }], [] ];
    const db = { select: vi.fn(() => {
      const rows = stageRows.shift();
      const chain = { where: vi.fn(() => Object.assign(Promise.resolve(rows), { orderBy: vi.fn().mockResolvedValue(rows) })) };
      return { from: vi.fn(() => ({ ...chain, innerJoin: vi.fn(() => chain) })) };
    }) };
    const service = new IcalService(db as any, cfg as any);

    const ics = await service.exportCalendar(token);

    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toMatch(/UID:haip-calendar-v1-[a-f0-9]{64}@haip/);
    expect(ics).toContain('DTSTART;VALUE=DATE:20260901');
    expect(ics).toContain('DTEND;VALUE=DATE:20260904');
  });
  it('scopes compact credentials by exact token hash, active state and export direction', async () => {
    const token = 'a'.repeat(32);
    const where = vi.fn().mockResolvedValue([{ id: FEED_ID, propertyId: PROPERTY_ID }]);
    const db = { select: vi.fn(() => ({ from: vi.fn(() => ({ where })) })) };
    const service = new IcalService(db as any, cfg as any);
    expect(await (service as any).verifyExportToken(token)).toEqual({ id: FEED_ID, propertyId: PROPERTY_ID });
    const query = new PgDialect().sqlToQuery(where.mock.calls[0]![0]);
    expect(query.params).toEqual([createHash('sha256').update(token).digest('hex'), 'export', true]);
    expect(query.sql).toContain('"token_hash"');
    where.mockResolvedValue([]);
    await expect((service as any).verifyExportToken(token)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each(['', 'invalid', 'a'.repeat(31), 'a'.repeat(33), 'a'.repeat(31) + '!' ])('rejects malformed credentials before querying: %s', async token => {
    const db = { select: vi.fn() };
    const service = new IcalService(db as any, cfg as any);
    await expect((service as any).verifyExportToken(token)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.select).not.toHaveBeenCalled();
  });

  it('uses the dedicated short base only when explicitly configured', () => {
    const service = new IcalService({} as any, cfg as any);
    cfg.get.mockImplementation(key => key === 'ICAL_EXPORT_SHORT_BASE_URL' ? ' https://ical.example.test/ ' : undefined);
    expect((service as any).exportUrlForToken('a'.repeat(32))).toBe(`https://ical.example.test/${'a'.repeat(32)}.ics`);
  });

  it.each([undefined, 'all_busy', 'booked_only'] as const)('exports reservations and selects imported blocks by mode %s', async exportMode => {
    const token = 'b'.repeat(32);
    const stageRows = [
      [{ id: FEED_ID, propertyId: PROPERTY_ID, roomTypeId: ROOM_TYPE_ID, roomId: 'unit-1', exportMode }],
      [{ id: 'reservation', roomId: 'unit-1', arrivalDate: '2027-02-01', departureDate: '2027-02-03' }],
      [{ id: 'unit-1' }],
      [{ feedId: 'import', roomId: 'unit-1', startDate: '2027-02-07', endDate: '2027-02-09' }],
    ];
    const db = { select: vi.fn(() => {
      const rows = stageRows.shift();
      const chain = { where: vi.fn(() => Object.assign(Promise.resolve(rows), { orderBy: vi.fn().mockResolvedValue(rows) })) };
      return { from: vi.fn(() => ({ ...chain, innerJoin: vi.fn(() => chain) })) };
    }) };
    const service = new IcalService(db as any, cfg as any);
    const ics = await service.exportCalendar(token);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270201');
    expect(ics).toContain('DTEND;VALUE=DATE:20270203');
    expect(ics.includes('DTSTART;VALUE=DATE:20270207')).toBe(exportMode !== 'booked_only');
    expect(db.select).toHaveBeenCalledTimes(exportMode === 'booked_only' ? 3 : 4);
  });

  it('updates the export option without rotating credentials and audits the change', async () => {
    const feed = { id: FEED_ID, propertyId: PROPERTY_ID, roomTypeId: ROOM_TYPE_ID, direction: 'export', exportMode: 'all_busy', tokenHash: 'stored-hash' };
    const set = vi.fn((patch: any) => ({ where: vi.fn(() => ({ returning: vi.fn().mockResolvedValue([{ ...feed, ...patch }]) })) }));
    const values = vi.fn().mockResolvedValue(undefined);
    const tx = {
      select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => ({ for: vi.fn().mockResolvedValue([feed]) })) })) })),
      update: vi.fn(() => ({ set })),
    };
    const db = { ...selectDb([feed]), transaction: vi.fn(async cb => cb(tx)), insert: vi.fn(() => ({ values })) };
    const service = new IcalService(db as any, cfg as any);
    const result = await service.update(FEED_ID, PROPERTY_ID, { exportMode: 'booked_only' });
    expect(set).toHaveBeenCalledWith({ exportMode: 'booked_only', updatedAt: expect.any(Date) });
    expect(result.exportMode).toBe('booked_only');
    expect(result).not.toHaveProperty('tokenHash');
    expect(values).toHaveBeenCalledWith(expect.objectContaining({
      propertyId: PROPERTY_ID, previousValue: expect.objectContaining({ exportMode: 'all_busy' }),
      newValue: expect.objectContaining({ exportMode: 'booked_only' }),
    }));
  });

  it('rejects export options on import feeds without changing inventory', async () => {
    const db = { ...selectDb([{ direction: 'import' }]), transaction: vi.fn() };
    const service = new IcalService(db as any, cfg as any);
    await expect(service.create({ propertyId: PROPERTY_ID, roomTypeId: ROOM_TYPE_ID, direction: 'import', name: 'External', sourceUrl: 'https://calendar.example.com/a.ics', exportMode: 'booked_only' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update(FEED_ID, PROPERTY_ID, { exportMode: 'all_busy' })).rejects.toBeInstanceOf(BadRequestException);
    expect(db.transaction).not.toHaveBeenCalled();
  });

});
