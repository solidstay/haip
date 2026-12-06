import { describe, it, expect } from 'vitest';
import { groupIcalCalendars } from './ical-groups';
import type { IcalFeed } from './ical';
const base: IcalFeed = { id: 'a', propertyId: 'p', roomTypeId: 't', name: 'Channel', direction: 'import', sourceUrl: null, isActive: true, lastSyncAt: null, lastSyncStatus: null };
describe('Calendar grouping boundaries', () => {
  it('does not silently assign legacy or pooled feeds to the only physical unit', () => {
    const result = groupIcalCalendars([base, { ...base, id: 'b', direction: 'export' }], [{ id: 't', propertyId: 'p', name: 'Type' }], [{ id: 'r', propertyId: 'p', roomTypeId: 't', number: '101' }]);
    expect(result).toHaveLength(2);
    expect(result.find(g => g.roomId === 'r')?.imports).toHaveLength(0);
    expect(result.find(g => g.roomId === null)?.imports).toEqual([base]);
    expect(result.find(g => g.roomId === null)?.exports).toHaveLength(1);
  });
  it('does not resolve a feed to another property or a different room type', () => {
    const result = groupIcalCalendars([{ ...base, roomId: 'r' }], [], [{ id: 'r', propertyId: 'other', roomTypeId: 't', number: '101' }]);
    expect(result.find(g => g.propertyId === 'p')?.room).toBeUndefined();
    expect(result.find(g => g.propertyId === 'other')?.imports).toHaveLength(0);
  });
});
