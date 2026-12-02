import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPortfolioWindow } from './portfolio-window';
import { api } from './api';

vi.mock('./api', () => ({ api: { get: vi.fn() } }));
type Row = { id: string; propertyId: string; arrivalDate: string };
const source: Record<string, Row[]> = {
  a: Array.from({ length: 30 }, (_, index) => ({ id: `a-${String(index).padStart(2, '0')}`, propertyId: 'a', arrivalDate: `2027-01-${String(index + 1).padStart(2, '0')}` })),
  b: Array.from({ length: 30 }, (_, index) => ({ id: `b-${String(index).padStart(2, '0')}`, propertyId: 'b', arrivalDate: `2027-02-${String(index + 1).padStart(2, '0')}` })),
};
const compare = (a: Row, b: Row) => a.arrivalDate.localeCompare(b.arrivalDate) || a.id.localeCompare(b.id);

beforeEach(() => {
  vi.mocked(api.get).mockReset().mockImplementation(async (_path, config) => {
    const { propertyId, page, limit } = config?.params as { propertyId: string; page: number; limit: number };
    const rows = source[propertyId];
    return { data: { data: rows.slice((page - 1) * limit, page * limit), total: rows.length } } as never;
  });
});

describe('portfolio window', () => {
  it('merges globally ordered pages and keeps real totals across properties', async () => {
    const first = await fetchPortfolioWindow<Row>(['a', 'b'], '/v1/reservations', {}, 1, 20, compare);
    const second = await fetchPortfolioWindow<Row>(['a', 'b'], '/v1/reservations', {}, 2, 20, compare);
    expect(first.total).toBe(60);
    expect(first.rows.map(row => row.id)).toEqual(source.a.slice(0, 20).map(row => row.id));
    expect(second.rows.map(row => row.id)).toEqual([...source.a.slice(20), ...source.b.slice(0, 10)].map(row => row.id));
    expect(vi.mocked(api.get).mock.calls.every(([, options]) => options?.params?.propertyId !== 'portfolio')).toBe(true);
  });
  it('rejects a partial or cross-property result instead of showing an incomplete list', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('one property unavailable'));
    await expect(fetchPortfolioWindow<Row>(['a', 'b'], '/v1/reservations', {}, 1, 20, compare)).rejects.toThrow();
    vi.mocked(api.get).mockImplementationOnce(async () => ({ data: { data: [source.b[0]], total: 1 } }) as never);
    await expect(fetchPortfolioWindow<Row>(['a'], '/v1/reservations', {}, 1, 20, compare)).rejects.toThrow('Cross-property');
  });
});
