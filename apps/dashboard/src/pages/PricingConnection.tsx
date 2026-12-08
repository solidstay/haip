import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueries, useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useProperty } from '../context/PropertyContext';

const base = '/v1/admin/pricing-connection';
const quiet = { skipErrorToast: true };
const section = 'rounded-xl border border-gray-200 bg-white p-4 sm:p-5';
const field = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-telivity-navy';
const secondary = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium disabled:opacity-50';
const primary = 'rounded-lg bg-telivity-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const time = (ms: number) => new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(ms);
const day = (date: string) => new Intl.DateTimeFormat(undefined, {day:'numeric', month:'short', timeZone:'UTC'}).format(new Date(date + 'T12:00:00Z'));
const frequency = (n: number) => n === 60 ? 'Every hour' : n === 1440 ? 'Daily' : 'Every ' + n / 60 + ' hours';
const unpack = (response: {data: any}) => response.data?.data ?? response.data;
interface Mapping { propertyId: string; roomTypeId: string; ratePlanId: string; id: string; pms: string }
interface State {
  provider: string; propertyIds: string[]; connected: boolean; enabled: boolean; busy: boolean; version: number;
  lastSuccess: number | null; next: number | null; error: string | null; intervalMinutes: number; intervals: number[];
  listings: {id: string; pms: string; name: string; syncOn: boolean}[]; mappings: Mapping[];
}
interface Preview {
  from: string; to: string; previewToken: string;
  rooms: {listing: string; currency: string; sample: {date: string; price: number; minStay: number; closedToArrival: boolean; closedToDeparture: boolean}[]}[];
}
interface Plan { id: string; name: string; roomTypeId: string; type: string; isActive: boolean; channelCodes?: string[]; currencyCode?: string; importSource?: string }
interface Target { ratePlanId: string; roomTypeId: string; propertyId: string; label: string; occupied: boolean }

export function usePricingAccess(enabled = true) {
  const { hasRole } = useAuth();
  return useQuery({ queryKey: ['pricing-connection-access'], enabled: enabled && hasRole('admin'), retry: false, staleTime: 60_000,
    queryFn: async () => unpack(await api.get(base + '/access', quiet)) as {available: boolean; provider?: string} });
}

export default function PricingConnection() {
  const query = useQuery({ queryKey: ['pricing-connection-status'], queryFn: async () => unpack(await api.get(base, quiet)) as State,
    retry: false, refetchInterval: q => q.state.data?.busy || (q.state.data?.next && q.state.data.next <= Date.now()) ? 2000 : 30000 });
  if (!query.data) return <p role={query.isError ? 'alert' : 'status'}>{query.isError ? 'Pricing settings are unavailable for this account.' : 'Loading pricing settings…'}</p>;
  return <ConnectionForm state={query.data} refresh={() => query.refetch()} />;
}

function ConnectionForm({state, refresh}: {state: State; refresh: () => Promise<unknown>}) {
  const { properties, propertyId } = useProperty();
  const [key, setKey] = useState('');
  const [editKey, setEditKey] = useState(false);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<(Preview & {version: number}) | null>(null);
  const [pending, setPending] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const waiting = Boolean(pending || state.busy);
  const currentPreview = preview?.version === state.version ? preview : null;
  const targetQueries = useQueries({ queries: state.propertyIds.map(id => ({
    queryKey: ['pricing-connection-targets', id], queryFn: async (): Promise<Target[]> => {
      const options = { ...quiet, params: {propertyId: id} };
      const [plans, rooms] = await Promise.all([api.get('/v1/rate-plans', options), api.get('/v1/rooms/types', options)]);
      const roomNames = new Map<string,string>(unpack(rooms).map((r: {id:string; name:string}) => [r.id, r.name]));
      return (unpack(plans) as Plan[]).filter(p => p.type === 'bar' && p.isActive && p.roomTypeId && roomNames.has(p.roomTypeId)
        && p.channelCodes?.length && p.channelCodes.every(channel => channel === 'booking_engine')).map(p => ({
          ratePlanId: p.id, roomTypeId: p.roomTypeId, propertyId: id, occupied: Boolean(p.importSource),
          label: roomNames.get(p.roomTypeId) + ' · ' + p.name }));
    },
  })) });
  const targets = targetQueries.flatMap(q => q.data ?? []);
  const label = (target: Target) => (properties.find(p => p.id === target.propertyId)?.name ?? 'Property') + ' · ' + target.label;
  const mappings = [...state.mappings];
  for (const listing of state.listings) {
    if (mappings.some(m => m.id === listing.id)) continue;
    const target = targets.find(t => t.ratePlanId === choices[listing.id]);
    if (target) mappings.push({id:listing.id, pms:listing.pms, ratePlanId:target.ratePlanId, roomTypeId:target.roomTypeId, propertyId:target.propertyId});
  }

  async function act(action: string, values: Record<string, unknown> = {}) {
    setPending(action); setError(''); setMessage('');
    try {
      const result = unpack(await api.post(base + '/' + action, {version: state.version, ...values}, quiet));
      if (action === 'preview') setPreview({...result, version: state.version});
      else {
        setPreview(null);
        if (action === 'connect') { setKey(''); setEditKey(false); }
        if (action === 'enable') setChoices({});
        const messages: Record<string,string> = {connect:'Account connected.', discover:'Listing directory refreshed.', schedule:'Check frequency saved.',
          check:'Price check requested.', enable:'Sync enabled. The first check is due now.', pause:'Automatic checks paused. Current nightly prices are retained.'};
        setMessage(messages[action]);
      }
    } catch (e: any) { setError(e?.response?.data?.message || 'Could not complete the request. Please try again.'); }
    finally { await refresh(); setPending(''); }
  }

  return <section className="max-w-5xl space-y-4 pb-8 text-telivity-navy">
    <header><h1 className="text-2xl font-semibold">{state.provider}</h1>
      <p className="mt-1 text-sm text-telivity-slate">Bring nightly prices and stay rules into your direct-booking rate plans.</p></header>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <div role="status" aria-live="polite" className={message || pending ? 'text-sm' : 'sr-only'}>{pending ? 'Working…' : message}</div>
    <section className={section}><div className="flex flex-wrap items-center justify-between gap-3"><div>
      <h2 className="font-semibold">Pricing account</h2><p className="mt-1 text-sm text-telivity-slate">{state.connected ? 'Connected to ' + state.provider : 'Connect an account to see its listings.'}</p>
    </div>{state.connected && !editKey && <button className={secondary} disabled={waiting} onClick={() => setEditKey(true)}>Update account key</button>}</div>
    {(editKey || !state.connected) && <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={e => {e.preventDefault(); void act('connect', {key});}}>
      <label className="grid gap-1 text-sm">Customer API key<input className={field} type="password" autoComplete="new-password" value={key} onChange={e=>setKey(e.target.value)} required /></label>
      <button className={primary} disabled={waiting || !key.trim()}>Connect account</button>
      {editKey && <button type="button" className={secondary} onClick={() => {setKey(''); setEditKey(false);}}>Cancel</button>}
    </form>}</section>
    {state.connected && <><section className={section}><div className="flex flex-wrap items-center justify-between gap-3"><div>
      <h2 className="font-semibold">Listing matches</h2><p className="mt-1 text-sm text-telivity-slate">Choose the room and rate plan that should receive each listing’s prices.</p></div>
      <button className={secondary} disabled={waiting} onClick={()=>act('discover')}>Refresh listings</button></div>
      {targetQueries.some(q=>q.isError) && <p role="alert" className="mt-3 text-sm">Some room and rate plan names could not be loaded.</p>}
      <ul className="mt-3 divide-y divide-gray-200">{state.listings.map(listing => {
        const match = state.mappings.find(m=>m.id===listing.id), target = targets.find(t=>t.ratePlanId===match?.ratePlanId);
        return <li key={listing.id} className="grid gap-2 py-3 text-sm sm:grid-cols-2 sm:items-center"><div className="font-medium">{listing.name}</div>
          {match ? <div>{target ? <Link className="text-telivity-teal underline" to={'/rate-plans/' + match.ratePlanId + '?propertyId=' + (propertyId === match.propertyId ? propertyId : 'portfolio') + '&ratePropertyId=' + match.propertyId}>{label(target)}</Link> : 'Matched rate plan'}</div>
          : listing.syncOn ? <select aria-label={'Room and rate plan for ' + listing.name} className={field+' w-full min-w-0'} disabled={waiting} value={choices[listing.id] || ''} onChange={e=>{setChoices({...choices,[listing.id]:e.target.value});setPreview(null);}}>
            <option value="">Choose room and rate plan</option>{targets.filter(t=>!t.occupied && !mappings.some(m=>m.id!==listing.id && m.ratePlanId===t.ratePlanId)).map(t=><option key={t.ratePlanId} value={t.ratePlanId}>{label(t)}</option>)}</select>
          : <span>Turn on Sync Prices in {state.provider} to match this listing.</span>}</li>;
      })}</ul>
      {!state.listings.length && <p className="py-3 text-sm">No listings found. Refresh after adding a listing to the pricing account.</p>}
      <button className={secondary} disabled={waiting || !mappings.length} onClick={()=>act('preview',{mappings})}>Preview prices</button>
      {currentPreview && <section className="mt-4 border-t border-gray-200 pt-4" aria-label="Price preview"><h3 className="font-semibold">Price preview</h3>
        <p className="mt-1 text-sm text-telivity-slate">First three nights of the calendar from {day(currentPreview.from)} to {day(currentPreview.to)}.</p>
        {currentPreview.rooms.map(room=><div key={room.listing} className="mt-3"><h4 className="text-sm font-medium">{state.listings.find(l=>l.id===room.listing)?.name}</h4>
          <ul className="mt-1 flex flex-wrap gap-2">{room.sample.map(n=><li key={n.date} className="rounded-lg bg-gray-50 px-3 py-2 text-sm">
            {day(n.date)} · {new Intl.NumberFormat(undefined,{style:'currency',currency:room.currency,maximumFractionDigits:2}).format(n.price)}<span className="block text-xs text-telivity-slate">{n.minStay}-night minimum{n.closedToArrival && ' · No check-in'}{n.closedToDeparture && ' · No check-out'}</span>
          </li>)}</ul></div>)}
        {(!state.enabled || mappings.length !== state.mappings.length) && <button className={primary+' mt-4'} disabled={waiting} onClick={()=>act('enable',{previewToken:currentPreview.previewToken})}>Enable sync</button>}
      </section>}
    </section>
    <section className={section}><div className="flex flex-wrap justify-between gap-3"><div><h2 className="font-semibold">Automatic price checks</h2>
      <p className="mt-1 text-sm">{state.busy ? 'Check in progress' : state.enabled ? 'Sync is on' : 'Sync is paused'}</p></div>
      {state.enabled && <button className={secondary+' inline-flex items-center gap-2 self-start'} disabled={waiting} onClick={()=>act('check')}><RefreshCw size={15} aria-hidden="true"/>Check now</button>}</div>
      <dl className="my-4 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-telivity-slate">Last successful check</dt><dd>{state.lastSuccess ? time(state.lastSuccess) : 'Awaiting first check'}</dd></div>
      <div><dt className="text-telivity-slate">Next check</dt><dd>{state.enabled && state.next ? state.next <= Date.now() ? 'Due now' : time(state.next) : 'Paused'}</dd></div></dl>
      {state.error && <p role="alert" className="mb-3 text-sm text-amber-900">{state.error}{state.enabled && ' The next check will retry.'}</p>}
      <div className="flex flex-wrap items-end justify-between gap-3 border-t border-gray-200 pt-3"><label className="grid gap-1 text-sm">Check frequency
        <select className={field} value={state.intervalMinutes} disabled={waiting} onChange={e=>act('schedule',{intervalMinutes:Number(e.target.value)})}>{state.intervals.map(n=><option key={n} value={n}>{frequency(n)}</option>)}</select></label>
        {state.enabled ? <button className={secondary} disabled={waiting} onClick={()=>act('pause')}>Pause sync</button> : <p className="text-sm text-telivity-slate">Preview your matches to enable sync.</p>}</div>
    </section></>}
  </section>;
}
