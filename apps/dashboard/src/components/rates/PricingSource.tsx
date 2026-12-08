import { Link2 } from 'lucide-react';

export interface CalendarConnection {
  importSource?: string | null;
  importStatus?: {
    providerName?: string;
    providerUrl?: string;
    listingName?: string;
    intervalMinutes?: number;
    checkedAt: string;
    from: string;
    through: string;
  } | null;
}

export function roomPrice(amount: number | string, currency?: string | null) {
  return currency ? new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(amount)) : String(amount);
}

export function displayDay(iso: string) {
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso + 'T12:00:00'));
}

export function sourceName(plan: CalendarConnection) {
  return plan.importSource ? plan.importStatus?.providerName || 'Connected pricing service' : 'Managed in PMS';
}

export function updateOverdue(plan: CalendarConnection, now = Date.now()) {
  const status = plan.importStatus;
  return !!status?.intervalMinutes && now > Date.parse(status.checkedAt) + (status.intervalMinutes + 15) * 60000;
}

export default function PricingSource({ plan }: { plan: CalendarConnection }) {
  const status = plan.importStatus;
  if (!plan.importSource) return <p className="mb-4 text-sm text-telivity-slate">Prices and stay rules are managed in this PMS.</p>;
  const late = updateOverdue(plan);
  return <section aria-label="Pricing connection" className="mb-4 rounded-lg border border-gray-200 bg-white px-4 py-3">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-pricing-provider={status?.providerName}>
      <Link2 aria-hidden="true" data-pricing-provider-fallback="" size={17} className="text-telivity-slate" />
      <h2 className="font-semibold text-telivity-navy">{sourceName(plan)} connection</h2>
      <span className={`rounded px-2 py-0.5 text-xs font-medium ${late ? 'bg-amber-50 text-amber-900' : 'bg-green-50 text-green-900'}`}>{late ? 'Update overdue' : 'Connected'}</span>
      {status?.providerUrl?.startsWith('https://') && <a className="ml-auto text-sm font-medium text-telivity-teal underline" href={status.providerUrl} target="_blank" rel="noopener noreferrer">Open {sourceName(plan)}</a>}
    </div>
    {status?.listingName && <p className="mt-1 break-words text-sm text-telivity-slate">Linked listing · {status.listingName}</p>}
    {status ? <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 border-t border-gray-100 pt-2 text-sm">
      <div><dt className="text-xs text-telivity-mid-grey">Last successful sync</dt><dd><time dateTime={status.checkedAt}>{new Intl.DateTimeFormat(undefined, { day:'numeric', month:'short', hour:'numeric', minute:'2-digit', timeZoneName:'short' }).format(new Date(status.checkedAt))}</time></dd></div>
      {status.intervalMinutes && <div><dt className="text-xs text-telivity-mid-grey">Sync frequency</dt><dd>{status.intervalMinutes % 60 === 0 ? `Every ${status.intervalMinutes / 60} hours` : `Every ${status.intervalMinutes} minutes`}</dd></div>}
      <div><dt className="text-xs text-telivity-mid-grey">Prices through</dt><dd>{displayDay(status.through)}</dd></div>
    </dl> : <p className="mt-2 text-sm text-telivity-slate">Sync details will appear after the next successful import.</p>}
    {late && <p className="mt-2 text-sm text-amber-900">The latest scheduled update is overdue. The calendar still uses the last prices received.</p>}
  </section>;
}
