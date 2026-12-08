interface Bounds {
  from?: string | null;
  through?: string | null;
}

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

/** The last priced date is an inclusive night. A stay may depart the next day. */
export function importedCoverage(status: Bounds | null | undefined): { from: string; through: string } | null {
  const { from, through } = status ?? {};
  if (!from || !through || !isoDay.test(from) || !isoDay.test(through) || through < from) return null;
  return { from, through };
}
