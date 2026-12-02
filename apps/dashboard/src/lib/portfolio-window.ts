import { api } from './api';

/** A portfolio is a UI selection. Each request remains scoped and authorised by the API. */
export async function fetchPortfolioWindow<T extends { id: string; propertyId: string }>(
  propertyIds: string[],
  endpoint: string,
  filters: Record<string, string>,
  page: number,
  pageSize: number,
  compare: (a: T, b: T) => number,
): Promise<{ rows: T[]; total: number }> {
  const wanted = page * pageSize;
  if (!Number.isSafeInteger(wanted) || wanted < 1) throw new Error('Invalid portfolio page');
  let next = 0;
  const results: { rows: T[]; total: number }[] = new Array(propertyIds.length);
  // Limit simultaneous property requests without assuming a fixed portfolio size.
  await Promise.all(Array.from({ length: Math.min(4, propertyIds.length) }, async () => {
    while (next < propertyIds.length) {
      const index = next++;
      const propertyId = propertyIds[index];
      const rows: T[] = [];
      let total = 0;
      const limit = Math.min(100, wanted);
      for (let sourcePage = 1; rows.length < wanted; sourcePage++) {
        const response = await api.get(endpoint, { params: { ...filters, propertyId, page: sourcePage, limit } });
        const outer = response.data;
        const payload = Array.isArray(outer?.data) && 'total' in outer ? outer : outer?.data ?? outer;
        const batch = (Array.isArray(payload) ? payload : payload?.data) as T[] | undefined;
        if (!Array.isArray(batch)) throw new Error('Invalid portfolio response');
        if (batch.some(row => row.propertyId !== propertyId)) throw new Error('Cross-property response');
        if (sourcePage === 1) {
          total = Number(Array.isArray(payload) ? batch.length : payload.total);
          if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid portfolio total');
        }
        rows.push(...batch);
        if (rows.length >= total || batch.length === 0) {
          if (batch.length === 0 && rows.length < total) throw new Error('Incomplete portfolio response');
          break;
        }
      }
      results[index] = { rows, total };
    }
  }));
  return {
    rows: results.flatMap(result => result.rows).sort(compare).slice((page - 1) * pageSize, wanted),
    total: results.reduce((sum, result) => sum + result.total, 0),
  };
}
