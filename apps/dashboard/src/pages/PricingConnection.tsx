import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useProperty } from '../context/PropertyContext';

const base = '/v1/admin/pricing-connection';
const quiet = { skipErrorToast: true };
const section = 'rounded-xl border border-gray-200 bg-white p-4 sm:p-5';
const field = 'min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-telivity-navy';
const secondary = 'min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium disabled:opacity-50';
const primary = 'min-h-11 rounded-lg bg-telivity-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const time = (ms: number) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(ms);
const day = (date: string, year?: 'numeric') => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year, timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));
const frequency = (n: number) => n === 60 ? 'Every hour' : n === 1440 ? 'Daily' : 'Every ' + n / 60 + ' hours';
const propertyCount = (count: number) => count + (count === 1 ? ' property' : ' properties');
const unpack = (response: { data: any }) => response.data?.data ?? response.data;

interface Mapping { propertyId: string; roomTypeId: string; ratePlanId: string; id: string; pms: string }
interface Listing { id: string; pms: string; name: string; syncOn: boolean }
interface Account { id: string; name: string; listings: Listing[] }
interface Match { propertyId: string; accountId: string; mappings: Mapping[] }
interface PropertySync extends Omit<Match, 'accountId'> {
  accountId: string | null; enabled: boolean; busy: boolean; intervalMinutes: number | null;
  next: number | null; lastSuccess: number | null; pricesThrough?: string | null; error: string | null;
  overdue?: boolean; pendingReplacement?: { mapping: Mapping } | null;
}
interface State {
  provider: string; propertyIds: string[]; version: number; accounts: Account[]; properties: PropertySync[];
  defaultIntervalMinutes: number; intervals: number[];
}
interface Outcome { propertyId: string; error?: string }
interface Preview {
  previewToken: string | null;
  results: (Outcome & { to?: string; replacement?: boolean;
    rooms?: { listing: string; currency: string; to?: string; limitedByPlanEnd?: boolean;
      sample: { date: string; price: number; minStay: number; closedToArrival: boolean; closedToDeparture: boolean }[] }[] })[];
}
interface Plan { id: string; name: string; roomTypeId: string; type: string; isActive: boolean; channelCodes?: string[]; importSource?: string }
interface Target { ratePlanId: string; roomTypeId: string; label: string; occupied: boolean }

function matchesListing(mapping: Mapping, listing: Pick<Listing, 'id' | 'pms'>) {
  return mapping.id === listing.id && mapping.pms === listing.pms;
}

function matchedListing(account: Account | undefined, mapping: Mapping) {
  return account?.listings.find(listing => matchesListing(mapping, listing));
}

function planLink(mapping: Mapping, propertyId?: string | null) {
  const scope = propertyId === mapping.propertyId ? propertyId : 'portfolio';
  return '/rate-plans/' + mapping.ratePlanId + '?' + new URLSearchParams({propertyId: scope, ratePropertyId: mapping.propertyId});
}

export function usePricingAccess(enabled = true) {
  const { hasRole } = useAuth();
  return useQuery({ queryKey: ['pricing-connection-access'], enabled: enabled && hasRole('admin'), retry: false, staleTime: 60_000,
    queryFn: async () => unpack(await api.get(base + '/access', quiet)) as {available: boolean; provider?: string} });
}

export default function PricingConnection() {
  const { propertyId } = useProperty();
  const query = useQuery({ queryKey: ['pricing-connection-status'], queryFn: async () => unpack(await api.get(base, quiet)) as State,
    retry: false, refetchInterval: q => q.state.data?.properties?.some(p => p.busy || (p.next !== null && p.next <= Date.now())) ? 2000 : 30000 });
  if (!query.data) return <p role={query.isError ? 'alert' : 'status'}>{query.isError ? 'Pricing settings are unavailable.' : 'Loading pricing settings…'}</p>;
  return <Workspace key={propertyId ?? 'portfolio'} state={query.data} refresh={() => query.refetch()} />;
}

function Workspace({ state, refresh }: { state: State; refresh: () => Promise<unknown> }) {
  const { properties, propertyId } = useProperty();
  const portfolio = !propertyId || propertyId === 'portfolio';
  const named = (id: string) => properties.find(p => p.id === id)?.name ?? 'Property';
  const visible = state.properties.filter(p => portfolio || propertyId === p.propertyId);
  const [selectedIds, setSelectedIds] = useState(() => visible.length === 1 ? [visible[0].propertyId] : []);
  const selected = visible.filter(p => selectedIds.includes(p.propertyId));
  const [accountForm, setAccountForm] = useState<{ id?: string; name: string; key: string } | null>(null);
  const [drafts, setDrafts] = useState<Match[] | null>(null);
  const [preview, setPreview] = useState<(Preview & { version: number }) | null>(null);
  const [pending, setPending] = useState('');
  const [message, setMessage] = useState('');
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [error, setError] = useState('');
  const [override, setOverride] = useState('default');
  const currentPreview = preview?.version === state.version ? preview : null;
  const readyCount = currentPreview?.results.filter(row => !row.error).length ?? 0;
  const replacing = currentPreview?.results.some(row => row.replacement && !row.error);
  const hasSelection = selected.length > 0;
  const selectedScopes = selected.map(p => p.propertyId);

  async function act(action: string, values: Record<string, unknown> = {}) {
    setPending(action);
    setError('');
    setMessage('');
    setOutcomes([]);
    try {
      const result = unpack(await api.post(base + '/' + action, { version: state.version, ...values }, quiet));
      if (action === 'preview') {
        setPreview({ ...result, version: state.version });
      } else {
        setPreview(null);
        if (action === 'connect') setAccountForm(null);
        if (action === 'enable') {
          const failed = preview?.results.filter(item => item.error).map(item => item.propertyId) ?? [];
          setDrafts(current => failed.length ? current?.filter(item => failed.includes(item.propertyId)) ?? null : null);
          setOutcomes(preview?.results.filter(item => item.error) ?? []);
        }
        else setOutcomes(result.results?.filter((item: Outcome) => item.error) ?? []);
        const count = result.results?.filter((item: Outcome) => !item.error).length ?? 0;
        const messages: Record<string, string> = {
          connect: 'Account saved.', discover: 'Listings refreshed.', 'default-schedule': 'Default frequency saved.',
          check: `Price check requested for ${propertyCount(count)}.`, enable: replacing ? 'Replacement queued. Current prices stay in use until the new calendar is accepted.' : 'Sync enabled for the previewed matches.',
          schedule: `Frequency saved for ${propertyCount(count)}.`, pause: `Paused sync for ${propertyCount(count)}. Current rates are retained.`,
          resume: `Resumed sync for ${propertyCount(count)}.`, 'cancel-replacement': 'Replacement cancelled.',
        };
        setMessage(messages[action]);
      }
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Could not complete the request. Please try again.');
    } finally {
      await refresh();
      setPending('');
    }
  }

  function changeSelection(ids: string[]) {
    setSelectedIds(ids);
    setDrafts(null);
    setPreview(null);
    setOutcomes([]);
    setMessage('');
  }

  function changeDraft(next: Match) {
    setDrafts(current => current?.map(draft => draft.propertyId === next.propertyId ? next : draft) ?? null);
    setPreview(null);
  }

  return <section className="max-w-6xl space-y-4 pb-8 text-telivity-navy">
    <header>
      <h1 className="text-2xl font-semibold" data-pricing-provider={state.provider}>{state.provider}</h1>
      <p className="mt-1 text-sm text-telivity-slate">Set up nightly pricing for one property or manage several together.</p>
    </header>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <div role="status" className={message || pending ? 'text-sm' : 'sr-only'}>{pending ? 'Working…' : message}</div>
    {outcomes.length > 0 && <ul aria-label="Properties that were skipped" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
      {outcomes.map(p => <li key={p.propertyId}>{named(p.propertyId)} · {p.error}</li>)}
    </ul>}

    {portfolio && <section className={section}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Pricing accounts</h2>
        <button className={secondary} disabled={!!pending} onClick={() => setAccountForm({name:'',key:''})}>Add account</button>
      </div>
      {state.accounts.length === 0 && <p className="mt-2 text-sm text-telivity-slate">Connect a {state.provider} account to choose its listings.</p>}
      <ul className="divide-y divide-gray-200">
        {state.accounts.map(a => <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <div><p className="font-medium">{a.name}</p><p className="text-telivity-slate">{a.listings.length} {a.listings.length === 1 ? 'listing' : 'listings'} · {propertyCount(state.properties.filter(p => p.accountId === a.id).length)}</p></div>
          <div className="flex flex-wrap gap-2">
            <button className={secondary} aria-label={'Refresh listings for ' + a.name} disabled={!!pending} onClick={() => act('discover', { accountId: a.id })}>Refresh listings</button>
            <button className={secondary} aria-label={'Edit ' + a.name} disabled={!!pending} onClick={() => setAccountForm({id:a.id,name:a.name,key:''})}>Edit</button>
          </div>
        </li>)}
      </ul>
      {accountForm && <form className="mt-3 flex flex-wrap items-end gap-3 border-t border-gray-200 pt-4" onSubmit={(event: FormEvent) => { event.preventDefault(); void act('connect', { accountId: accountForm.id, name: accountForm.name, key: accountForm.key }); }}>
        <label className="grid gap-1 text-sm">Account name<input className={field} required maxLength={80} value={accountForm.name} onChange={e => setAccountForm({...accountForm,name:e.target.value})} /></label>
        <label className="grid gap-1 text-sm">Customer API key<input className={field} type="password" autoComplete="new-password" maxLength={512} required={!accountForm.id} placeholder={accountForm.id ? 'Keep current key' : undefined} value={accountForm.key} onChange={e => setAccountForm({...accountForm,key:e.target.value})} /></label>
        <button className={primary} disabled={!!pending}>{accountForm.id ? 'Save account' : 'Connect account'}</button>
        <button className={secondary} type="button" disabled={!!pending} onClick={() => setAccountForm(null)}>Cancel</button>
      </form>}
    </section>}

    <section className={section} aria-labelledby="pricing-property-sync">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 id="pricing-property-sync" className="font-semibold">Property sync</h2>{portfolio && <p className="mt-1 text-sm text-telivity-slate">Select the properties you want to manage together.</p>}</div>
        {portfolio && <label className="grid gap-1 text-sm">Default check frequency<select className={field} value={state.defaultIntervalMinutes} disabled={!!pending} onChange={e => act('default-schedule', {intervalMinutes:Number(e.target.value)})}>
          {state.intervals.map(n => <option key={n} value={n}>{frequency(n)}</option>)}
        </select></label>}
      </div>
      {!portfolio && state.accounts.length === 0 && <p className="mt-3 text-sm text-telivity-slate">Choose All Properties to connect a pricing account.</p>}
      {visible.length === 0 ? <p className="mt-4 text-sm">Pricing sync is unavailable for this property. Choose All Properties to see eligible properties.</p> : <>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-y border-gray-200 py-2">
          <label className="inline-flex min-h-10 items-center gap-2 px-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-telivity-teal" checked={selected.length === visible.length} disabled={!!pending}
            ref={input => { if (input) input.indeterminate = hasSelection && selected.length < visible.length; }}
            onChange={event => changeSelection(event.target.checked ? visible.map(p => p.propertyId) : [])} />Select all</label>
          <span className="mr-auto text-sm text-telivity-slate">{selected.length} selected</span>
          <button className={secondary} disabled={!!pending || !selected.some(p => !p.pendingReplacement) || !state.accounts.length} onClick={() => {
            setDrafts(selected.filter(p => !p.pendingReplacement).map(p => ({ propertyId:p.propertyId, accountId:p.accountId ?? (state.accounts.length === 1 ? state.accounts[0].id : ''), mappings:p.mappings })));
            setPreview(null);
          }}>Set up matches</button>
          <button className={secondary} disabled={!!pending || !selected.some(p => p.enabled && !p.busy)} onClick={() => act('check', {propertyIds:selectedScopes})}>Check now</button>
          <button className={secondary} disabled={!!pending || !selected.some(p => p.enabled && !p.busy)} onClick={() => act('pause', {propertyIds:selectedScopes})}>Pause</button>
          <button className={secondary} disabled={!!pending || !selected.some(p => !p.enabled && p.mappings.length)} onClick={() => act('resume', {propertyIds:selectedScopes})}>Resume</button>
        </div>
        <ul className="divide-y divide-gray-200">
          {visible.map(p => {
            const account = state.accounts.find(a => a.id === p.accountId);
            const propertyName = named(p.propertyId);
            return <li key={p.propertyId} className="grid gap-2 py-3 text-sm lg:grid-cols-[minmax(0,1.35fr)_minmax(8rem,0.65fr)_minmax(10rem,1fr)]">
              <div>
                <label className="flex items-start gap-2 font-medium">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-telivity-teal" checked={selectedIds.includes(p.propertyId)} disabled={!!pending}
                    onChange={event => changeSelection(event.target.checked ? [...selectedIds,p.propertyId] : selectedIds.filter(id => id !== p.propertyId))} />
                  {propertyName}
                </label>
                <div className="ml-6 mt-1 space-y-1">
                  <p className="text-telivity-slate">{account?.name ?? 'Manual rates'}</p>
                  {p.mappings.length > 0 && <ul aria-label={'Matched listings for ' + propertyName} className="space-y-1">
                    {p.mappings.map(m => {
                      const listingName = matchedListing(account, m)?.name ?? 'Listing no longer in the account directory';
                      return <li key={m.ratePlanId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="break-words">{listingName}</span>
                        <Link className="text-xs font-medium text-telivity-teal underline" to={planLink(m, propertyId)}
                          aria-label={'View rate plan for ' + listingName + ' at ' + propertyName}>Rate plan</Link>
                      </li>;
                    })}
                  </ul>}
                </div>
              </div>
              <div>
                <p className={p.error || p.overdue ? 'font-medium text-amber-900' : 'font-medium'}>
                  {p.busy ? 'Checking…' : !p.mappings.length ? 'Ready to set up' : !p.enabled ? 'Paused'
                    : p.error || p.overdue ? 'Needs attention' : p.pendingReplacement ? 'Replacement queued'
                    : p.lastSuccess ? 'Up to date' : 'Waiting for first check'}
                </p>
                <p className="text-telivity-slate">{frequency(p.intervalMinutes ?? state.defaultIntervalMinutes)}{p.intervalMinutes === null && ' · Default'}</p>
                {p.pendingReplacement && <div className="mt-1 text-telivity-slate">
                  <p>Current prices stay in use until the replacement is accepted.</p>
                  <button className="mt-1 text-sm font-medium underline disabled:opacity-50" disabled={!!pending || p.busy}
                    onClick={() => act('cancel-replacement', {propertyIds:[p.propertyId]})}>Cancel replacement<span className="sr-only"> for {propertyName}</span></button>
                </div>}
              </div>
              <div className="text-telivity-slate">
                {p.pricesThrough && <p className="font-medium text-telivity-navy">Prices through {day(p.pricesThrough, 'numeric')}</p>}
                {p.lastSuccess !== null && <p>Last successful check · {time(p.lastSuccess)}</p>}
                {p.next !== null && <p>Next check · {p.next <= Date.now() ? 'Due now' : time(p.next)}</p>}
                {(p.error || p.overdue) && <div className="mt-1 text-amber-900">
                  <p>{p.error || 'The scheduled price check is overdue.'}</p>
                  {p.enabled && <button className="mt-1 text-sm font-medium underline disabled:opacity-50"
                    disabled={!!pending || p.busy} onClick={() => act('check', {propertyIds:[p.propertyId]})}>Retry check<span className="sr-only"> for {propertyName}</span></button>}
                </div>}
              </div>
            </li>;
          })}
        </ul>
        <div className="flex flex-wrap items-end gap-2 border-t border-gray-200 pt-3">
          <label className="grid gap-1 text-sm">Frequency for selected properties<select className={field} value={override} onChange={e => setOverride(e.target.value)}>
            <option value="default">Use default</option>{state.intervals.map(n => <option key={n} value={n}>{frequency(n)}</option>)}
          </select></label>
          <button className={secondary} disabled={!!pending || !hasSelection} onClick={() => act('schedule', {propertyIds:selectedScopes,intervalMinutes:override === 'default' ? null : Number(override)})}>Apply frequency</button>
        </div>
      </>}
    </section>

    {drafts && <section className={section} aria-label="Listing matches">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-semibold">Listing matches</h2>
        {drafts.length > 1 && state.accounts.length > 1 && <label className="grid gap-1 text-sm">Account for selected properties<select className={field} value="" disabled={!!pending} onChange={e => {
          const accountId = e.target.value;
          setDrafts(drafts.map(draft => ({...draft,accountId})));
          setPreview(null);
        }}>
          <option value="" disabled>Choose an account</option>{state.accounts.map(a => <option value={a.id} key={a.id}>{a.name}</option>)}
        </select></label>}
      </div>
      <div className="mt-3 divide-y divide-gray-200">
        {drafts.map(draft => {
          const saved = state.properties.find(p => p.propertyId === draft.propertyId);
          return <MatchEditor key={draft.propertyId} draft={draft} name={named(draft.propertyId)} accounts={state.accounts}
            saved={saved} scopeId={propertyId}
            used={state.properties.flatMap(p => p.mappings).concat(drafts.flatMap(d => d.mappings))}
            propertyName={named} disabled={!!pending} onChange={changeDraft} />;
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={!!pending || drafts.some(d => !d.accountId || !d.mappings.length)} onClick={() => act('preview', {matches:drafts})}>Preview prices</button>
        <button className={secondary} disabled={!!pending} onClick={() => {setDrafts(null);setPreview(null);}}>Close matches</button>
      </div>
      {currentPreview && <section className="mt-4 border-t border-gray-200 pt-4" aria-label="Price preview">
        <h3 className="font-semibold">Price preview</h3>
        {currentPreview.results.map(row => {
          const account = state.accounts.find(a => a.id === drafts.find(d => d.propertyId === row.propertyId)?.accountId);
          return <div key={row.propertyId} className="mt-3 text-sm">
            <h4 className="font-medium">{named(row.propertyId)}</h4>
            {row.error && <p className="text-amber-900">{row.error}</p>}
            {row.rooms?.map(room => {
              const cutoff = room.to ?? row.to;
              return <div key={room.listing} className="my-2">
                <p>{account?.listings.find(l => l.id === room.listing)?.name ?? 'Matched listing'}</p>
                {cutoff && <p className="text-telivity-slate">
                  <strong className="font-medium text-telivity-navy">Last bookable night {day(cutoff, 'numeric')}</strong>
                  {room.limitedByPlanEnd && ' · Rate plan ends on this date'}
                </p>}
                <ul className="mt-1 flex flex-wrap gap-2">{room.sample.map(night => <li key={night.date} className="rounded-lg bg-gray-50 px-3 py-2">
                  {day(night.date)} · {new Intl.NumberFormat(undefined,{style:'currency',currency:room.currency}).format(night.price)}
                  <span className="block text-xs text-telivity-slate">{night.minStay}-night minimum{night.closedToArrival && ' · No check-in'}{night.closedToDeparture && ' · No check-out'}</span>
                </li>)}</ul>
              </div>;
            })}
          </div>;
        })}
        {currentPreview.previewToken && <button className={primary+' mt-3'} disabled={!!pending} onClick={() => act('enable', {previewToken:currentPreview.previewToken})}>{replacing ? 'Confirm changes for ' : 'Enable sync for '}{propertyCount(readyCount)}</button>}
      </section>}
    </section>}
  </section>;
}

function MatchEditor({ draft, name, accounts, saved, scopeId, used, propertyName, disabled, onChange }: {
  draft: Match; name: string; accounts: Account[]; saved?: PropertySync; scopeId: string | null;
  used: Mapping[]; propertyName: (id: string) => string; disabled: boolean; onChange: (draft: Match) => void;
}) {
  const [listingId, setListingId] = useState('');
  const [planId, setPlanId] = useState('');
  const [editingRatePlan, setEditingRatePlan] = useState<string | null>(null);
  const account = accounts.find(a => a.id === draft.accountId);
  const savedAccount = accounts.find(a => a.id === saved?.accountId);
  const query = useQuery({
    queryKey: ['pricing-connection-targets', draft.propertyId],
    queryFn: async (): Promise<Target[]> => {
      const options = { ...quiet, params: { propertyId:draft.propertyId } };
      const [plans, rooms] = await Promise.all([api.get('/v1/rate-plans', options), api.get('/v1/rooms/types', options)]);
      const roomNames = new Map<string,string>(unpack(rooms).map((r: { id:string; name:string }) => [r.id, r.name]));
      return (unpack(plans) as Plan[]).filter(p => p.type === 'bar' && p.isActive && p.roomTypeId && roomNames.has(p.roomTypeId)
        && p.channelCodes?.length && p.channelCodes.every(channel => channel === 'booking_engine')).map(p => ({
          ratePlanId:p.id, roomTypeId:p.roomTypeId, occupied:Boolean(p.importSource), label:roomNames.get(p.roomTypeId) + ' · ' + p.name,
        }));
    },
  });
  const targets = query.data ?? [];
  const listings = (account?.listings ?? []).map(listing => {
    const linkedHere = draft.mappings.some(mapping => matchesListing(mapping, listing));
    const otherProperties = [...new Set(used.filter(mapping => mapping.propertyId !== draft.propertyId && matchesListing(mapping, listing))
      .map(mapping => propertyName(mapping.propertyId)))];
    const status = !listing.syncOn ? 'Sync Prices is off'
      : linkedHere ? 'Matched here'
      : otherProperties.length ? 'Also used by ' + otherProperties.join(', ') : '';
    return {listing, status, available: listing.syncOn && !linkedHere};
  });
  const availableListings = listings.filter(row => row.available);
  const changedMatch = saved?.mappings.find(old => draft.mappings.some(m => m.ratePlanId === old.ratePlanId && !matchesListing(old, m)));
  const hasNewMatch = saved && draft.mappings.length > saved.mappings.length;
  const availablePlans = targets.filter(t => !t.occupied && !draft.mappings.some(m => m.ratePlanId === t.ratePlanId));
  const pickedListing = availableListings.find(({listing}) => listing.id === listingId)?.listing;
  const pickedPlan = availablePlans.find(t => t.ratePlanId === planId);
  const existingListing = draft.mappings.length === 1 ? matchedListing(account, draft.mappings[0]) : undefined;
  const listingValue = pickedListing?.id ?? existingListing?.id ?? '';

  function addMatch() {
    if (!pickedListing || !pickedPlan) return;
    const mapping = { id:pickedListing.id, pms:pickedListing.pms, ratePlanId:pickedPlan.ratePlanId, roomTypeId:pickedPlan.roomTypeId, propertyId:draft.propertyId };
    onChange({...draft,mappings:[...draft.mappings,mapping]});
    setListingId('');
    setPlanId('');
  }

  return <fieldset className="min-w-0 pb-4 pt-3" disabled={disabled}>
    <legend className="text-sm font-semibold">{name}</legend>
    <label className="grid max-w-sm gap-1 text-sm">Pricing account for {name}<select className={field} value={draft.accountId} onChange={e => {
      onChange({...draft,accountId:e.target.value});setListingId('');setPlanId('');setEditingRatePlan(null);
    }}>
      <option value="">Choose account</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select></label>
    {query.isError && <p role="alert" className="mt-2 text-sm">Room and rate plan names could not be loaded.</p>}
    {draft.mappings.length > 0 && <ul className="mt-2 space-y-1 text-sm">
      {draft.mappings.map(m => {
        const original = saved?.mappings.find(old => old.ratePlanId === m.ratePlanId);
        const planName = targets.find(t => t.ratePlanId === m.ratePlanId)?.label ?? 'Rate plan';
        const changed = original && !matchesListing(original, m);
        return <li className="rounded-lg border border-gray-200 px-3 py-2" key={m.ratePlanId}>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span>{matchedListing(account, m)?.name ?? matchedListing(savedAccount, m)?.name ?? 'Matched listing'}</span>
            <Link className="text-telivity-teal underline" to={planLink(m, scopeId)}>{planName}</Link>
            {changed && <span className="text-telivity-slate">Replacement to preview</span>}
            {original ? <>
              <button className="text-telivity-teal underline disabled:opacity-50" type="button"
                disabled={!!hasNewMatch || (!!changedMatch && changedMatch.ratePlanId !== m.ratePlanId)}
                onClick={() => setEditingRatePlan(editingRatePlan === m.ratePlanId ? null : m.ratePlanId)}>Change listing<span className="sr-only"> for {planName}</span></button>
              {changed && <button className="text-telivity-teal underline" type="button" onClick={() => {
                onChange({...draft,mappings:draft.mappings.map(row => row.ratePlanId === m.ratePlanId ? original : row)});
                setEditingRatePlan(null);
              }}>Undo change</button>}
            </> : <button className="text-telivity-teal underline" type="button"
              onClick={() => onChange({...draft,mappings:draft.mappings.filter(row => row.ratePlanId !== m.ratePlanId)})}>Remove match</button>}
          </div>
          {editingRatePlan === m.ratePlanId && <label className="mt-2 grid max-w-sm gap-1 text-sm">Replacement listing for {planName}
            <select className={field+' min-w-0'} value="" onChange={event => {
              const next = availableListings.find(row => row.listing.id === event.target.value)?.listing;
              if (!next) return;
              onChange({...draft,mappings:draft.mappings.map(row => row.ratePlanId === m.ratePlanId ? {...row,id:next.id,pms:next.pms} : row)});
              setEditingRatePlan(null);
            }}>
              <option value="">{availableListings.length ? 'Choose a replacement listing' : 'No other syncing listings are available'}</option>
              {availableListings.map(({listing,status}) => <option key={listing.id} value={listing.id}>{listing.name}{status && ' · ' + status}</option>)}
            </select>
          </label>}
        </li>;
      })}
    </ul>}
    {account && !changedMatch && <>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 w-full max-w-sm gap-1 text-sm">Listing for {name}
          <select className={field+' min-w-0'} value={listingValue} onChange={e => setListingId(e.target.value)}>
            <option value="">{listings.length ? 'Choose listing' : 'No listings in this account'}</option>
            {listings.map(({listing, status, available}) => <option key={listing.pms + '/' + listing.id} value={listing.id} disabled={!available}>
              {listing.name}{status && ' · ' + status}
            </option>)}
          </select>
        </label>
        <label className="grid min-w-0 w-full max-w-sm gap-1 text-sm">Rate plan for {name}
          <select className={field+' min-w-0'} value={pickedPlan?.ratePlanId ?? ''} disabled={!availablePlans.length} onChange={e => setPlanId(e.target.value)}>
            <option value="">{query.isLoading ? 'Loading rate plans…' : availablePlans.length ? 'Choose room and rate plan' : 'No rate plans available for a new match'}</option>
            {availablePlans.map(p => <option key={p.ratePlanId} value={p.ratePlanId}>{p.label}</option>)}
          </select>
        </label>
        <button className={secondary} disabled={!pickedListing || !pickedPlan} onClick={addMatch}>Add match</button>
      </div>
      {pickedListing && listings.find(row => row.listing === pickedListing)?.status && <p className="mt-2 text-sm text-telivity-slate">
        The same nightly prices and stay rules will be used at each property linked to this listing.
      </p>}
      {query.isSuccess && !availablePlans.length && <p className="mt-2 text-sm text-telivity-slate">
        A new match needs an available direct-booking rate plan at this property.
      </p>}
      {listings.some(({listing}) => listing.syncOn) && !availableListings.length && <p className="mt-2 text-sm text-telivity-slate">
        All syncing listings in this account are already matched at this property.
      </p>}
    </>}
  </fieldset>;
}
