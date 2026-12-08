import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { addDays, format } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../../lib/api';
import { displayDay, roomPrice } from './PricingSource';

interface StayRule {
  minLos?: number | null;
  maxLos?: number | null;
  isClosed?: boolean;
  closedToArrival?: boolean;
  closedToDeparture?: boolean;
  imported?: boolean;
}

export function stayRules(rules: StayRule[]) {
  const minimum = Math.max(1, ...rules.map(r => r.minLos ?? 1));
  const maximum = Math.min(Infinity, ...rules.map(r => r.maxLos ?? Infinity));
  const other: string[] = [];
  if (Number.isFinite(maximum)) other.push(`Maximum ${maximum} ${maximum === 1 ? 'night' : 'nights'}`);
  if (rules.some(r => r.isClosed)) other.push('Closed for bookings');
  if (rules.some(r => r.closedToArrival)) other.push('No check-in');
  if (rules.some(r => r.closedToDeparture)) other.push('No check-out');
  return { minimum: `${minimum} ${minimum === 1 ? 'night' : 'nights'}`, other };
}

type Night = { date: string; price: number | null; rules: StayRule[] };
const dateKey = (date: Date) => format(date, 'yyyy-MM-dd');
const step = (date: string, count: number) => dateKey(addDays(new Date(date + 'T12:00:00'), count));
const arrow = 'rounded border border-gray-300 p-1.5 hover:bg-gray-50';
const cell = 'px-2 py-2 sm:px-3';
export default function RatePlanCalendar({ ratePlanId, propertyId, connected, variable }: {
  ratePlanId: string; propertyId: string; connected: boolean; variable: boolean;
}) {
  const [from, setFrom] = useState(() => dateKey(new Date()));
  const to = step(from, 13);
  const query = useQuery({
    queryKey: ['nightly-calendar', ratePlanId, propertyId, from, to],
    queryFn: async () => {
      const r = await api.get(`/v1/rate-plans/${ratePlanId}/nightly-calendar`, { params: { propertyId, from, to } });
      return (r.data.data ?? r.data) as { currency: string; days: Night[] };
    },
    refetchInterval: 60000,
  });
  return <section aria-label="Nightly prices" className="rounded-lg border border-gray-200 bg-white">
    <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-4">
      <div><h2 className="font-semibold text-telivity-navy">Nightly prices</h2>
        {variable && <p className="text-xs text-telivity-slate">Room price for one guest staying one night.</p>}</div>
      <div className="flex items-center gap-2">
        <label className="text-xs text-telivity-slate">From <input type="date" value={from} onChange={e => { if (e.target.value && e.target.validity.valid) setFrom(e.target.value); }} className="ml-1 rounded border border-gray-300 px-2 py-1 text-sm" /></label>
        <button type="button" className={arrow} aria-label="Previous 14 nights" onClick={() => setFrom(step(from,-14))}><ChevronLeft size={16}/></button>
        <button type="button" className={arrow} aria-label="Next 14 nights" onClick={() => setFrom(step(from,14))}><ChevronRight size={16}/></button>
      </div>
    </div>
    {query.isError ? <p role="alert" className="p-3 text-sm">Nightly prices could not load. <button className="underline" onClick={() => query.refetch()}>Try again</button></p>
      : !query.data ? <p role="status" className="p-3 text-sm">Loading nightly prices…</p>
      : <table className="w-full text-left text-sm">
        <thead className="border-y border-gray-200 bg-gray-50 text-xs text-telivity-slate"><tr>
          {['Night','Room price','Minimum stay','Other stay rules'].map(label => <th scope="col" key={label} className={cell}>{label}</th>)}
        </tr></thead>
        <tbody>{query.data.days.map(day => {
          const rules = stayRules(day.rules);
          return <tr key={day.date} className="border-b border-gray-100 last:border-0"><th scope="row" className={cell+' font-normal'}>{displayDay(day.date)}</th>
            <td className={cell+' font-semibold tabular-nums'}>{day.price === null ? 'Prices unavailable' : roomPrice(day.price,query.data.currency)}
              {connected && day.price !== null && !day.rules.some(r=>r.imported) && <span className="block text-xs font-normal text-telivity-slate">PMS price</span>}</td>
            <td className={cell}>{day.price === null ? '—' : rules.minimum}</td><td className={cell}>{rules.other.join(' · ') || '—'}</td></tr>;
        })}</tbody></table>}
  </section>;
}
