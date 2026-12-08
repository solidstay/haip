import { CancellationPolicies, RateTermsEditor } from '../components/property/BookingTermsEditor';
import { usePricingAccess } from './PricingConnection';
import { useState } from 'react';
import { Link, Routes, Route, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueries, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BadgeDollarSign, Plus, ChevronLeft, Pencil, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { moneyString, requirePropertyId, requireCurrency } from '../lib/api-helpers';
import { useAuth } from '../context/AuthContext';
import { useProperty } from '../context/PropertyContext';
import StatusBadge from '../components/ui/StatusBadge';
import Modal from '../components/ui/Modal';
import { useTranslation } from 'react-i18next';
import RatePlanCalendar, { stayRules } from '../components/rates/RatePlanCalendar';
import PricingSource, { type CalendarConnection, displayDay, roomPrice, sourceName, updateOverdue } from '../components/rates/PricingSource';

interface RatePlan extends CalendarConnection {
  losAdjustments?: unknown[];
  occupancyBands?: unknown[];
  guestCountAdjustments?: unknown[];
  id: string;
  name: string;
  code: string;
  type: string;
  roomTypeId?: string;
  roomTypeName?: string;
  baseAmount?: number;
  currency?: string;
  currencyCode?: string;
  parentRatePlanId?: string;
  derivedAdjustmentType?: string;
  derivedAdjustmentValue?: string | number;
  derivationRule?: { type: string; value: number };
  isActive?: boolean;
}

interface RateRestriction {
  importSource?: string | null;
  rateOverride?: string | null;
  id: string;
  startDate: string;
  endDate: string;
  minLos?: number | null;
  maxLos?: number | null;
  closedToArrival?: boolean;
  closedToDeparture?: boolean;
  isClosed?: boolean;
  dayOfWeekOverrides?: Record<string, number> | null;
}

interface RestrictionForm {
  startDate: string;
  endDate: string;
  minLos: string;
  maxLos: string;
  closedToArrival: boolean;
  closedToDeparture: boolean;
  isClosed: boolean;
  weekdayChanges: Record<string, string>;
}

const emptyRestrictionForm = (): RestrictionForm => ({
  startDate: '',
  endDate: '',
  minLos: '',
  maxLos: '',
  closedToArrival: false,
  closedToDeparture: false,
  isClosed: false,
  weekdayChanges: {},
});

function buildRestrictionBody(form: RestrictionForm) {
  const body: Record<string, unknown> = {
    startDate: form.startDate,
    endDate: form.endDate,
    closedToArrival: form.closedToArrival,
    closedToDeparture: form.closedToDeparture,
    isClosed: form.isClosed,
  };
  body.minLos = form.minLos === '' ? null : Number(form.minLos);
  body.maxLos = form.maxLos === '' ? null : Number(form.maxLos);
  const changes = Object.entries(form.weekdayChanges).filter(([, value]) => value.trim() !== '');
  body.dayOfWeekOverrides = changes.length ? Object.fromEntries(changes.map(([day, value]) => [day, Number(value)])) : null;
  return body;
}

function PortfolioRates() {
  const { properties, propertiesLoading, propertiesError } = useProperty();
  const [offset, setOffset] = useState(0);
  const visible = properties.slice(offset, offset + 10);
  const results = useQueries({ queries: visible.map(property => ({
    queryKey: ['rate-plans', property.id],
    queryFn: () => api.get('/v1/rate-plans', { params: { propertyId: property.id }, skipErrorToast: true }).then(r => r.data),
    refetchInterval: 60000,
  })) });
  return <section><h1 className="mb-4 text-2xl font-semibold">Rate plans</h1>
    {propertiesError ? <p role="alert">Properties could not load.</p> : propertiesLoading ? <p role="status">Loading properties…</p> :
    <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">{visible.map((property, i) => {
      const result = results[i];
      const plans: RatePlan[] = result.data?.data ?? result.data ?? [];
      return <section key={property.id} className="px-4 py-3"><h2 className="mb-1 text-sm font-semibold">
        <Link className="hover:underline" to={`/rate-plans?propertyId=${property.id}`}>{property.name}</Link></h2>
        {result.isError ? <p className="text-sm">Rate plans could not load. <button className="underline" onClick={()=>result.refetch()}>Retry</button></p> :
         result.isPending ? <p className="text-sm">Loading rates…</p> : !plans.length ? <p className="text-sm">No active rate plans.</p> :
         <ul>{plans.map(plan=><li key={plan.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-1 text-sm">
           <Link className="font-medium text-telivity-teal underline" to={`/rate-plans/${plan.id}?propertyId=portfolio&ratePropertyId=${property.id}`}>{plan.name}</Link>
           <span>{sourceName(plan)}{plan.importSource && (updateOverdue(plan) ? ' · Update overdue' : ' · Connected')}</span></li>)}</ul>}
      </section>;
    })}{!visible.length && <p className="p-3 text-sm">No properties to show.</p>}</div>}
    {properties.length>10 && <nav aria-label="Property pages" className="mt-3 flex items-center gap-3 text-sm">
      <button disabled={!offset} onClick={()=>setOffset(offset-10)}>Previous</button><span>{offset+1}–{Math.min(offset+10,properties.length)} of {properties.length}</span>
      <button disabled={offset+10>=properties.length} onClick={()=>setOffset(offset+10)}>Next</button></nav>}
  </section>;
}
// ---- Rate Plan List ----
function RatePlanList() {
  const { hasPermission } = useAuth();
  const { t } = useTranslation();
  const { propertyId, currencyCode } = useProperty();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState('bar');
  const [baseAmount, setBaseAmount] = useState('');
  const [roomTypeId, setRoomTypeId] = useState('');
  const [parentRatePlanId, setParentRatePlanId] = useState('');
  const [derivedAdjustmentType, setDerivedAdjustmentType] = useState('percentage');
  const [derivedAdjustmentValue, setDerivedAdjustmentValue] = useState('');

  const { data } = useQuery({
    queryKey: ['rate-plans', propertyId],
    refetchInterval: 60000,
    queryFn: () => api.get('/v1/rate-plans', { params: { propertyId } }).then((r) => r.data),
    enabled: !!propertyId,
  });

  const { data: typesData } = useQuery({
    queryKey: ['rooms', 'types', propertyId],
    queryFn: () => api.get('/v1/rooms/types', { params: { propertyId } }).then((r) => r.data),
    enabled: !!propertyId,
  });

  const plans: RatePlan[] = data?.data ?? data ?? [];
  const roomTypes = typesData?.data ?? typesData ?? [];

  const createMutation = useMutation({
    mutationFn: () => {
      requirePropertyId(propertyId);
      requireCurrency(currencyCode);
      const payload: Record<string, unknown> = {
        propertyId,
        name,
        code,
        type,
        baseAmount: moneyString(baseAmount || '0'),
        roomTypeId,
        currencyCode,
      };
      if (type === 'derived') {
        payload.parentRatePlanId = parentRatePlanId;
        payload.derivedAdjustmentType = derivedAdjustmentType;
        payload.derivedAdjustmentValue = derivedAdjustmentValue;
      }
      return api.post('/v1/rate-plans', payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rate-plans'] });
      setCreateOpen(false);
      setName('');
      setCode('');
      setType('bar');
      setBaseAmount('');
      setRoomTypeId('');
      setParentRatePlanId('');
      setDerivedAdjustmentType('percentage');
      setDerivedAdjustmentValue('');
    },
  });

  const derivedReady =
    type !== 'derived' || (!!parentRatePlanId && derivedAdjustmentValue !== '');

  if (!propertyId) return <div className="flex items-center justify-center h-64 text-telivity-mid-grey">{t('ratePlans.selectProperty')}</div>;

  return (
    <div>
      <div className="flex items-center gap-3 mb-6">
        <BadgeDollarSign size={24} className="text-telivity-teal" />
        <h1 className="text-2xl font-semibold text-telivity-navy">{t('ratePlans.title')}</h1>
        {hasPermission('rateplans.manage') && <button onClick={() => setCreateOpen(true)} className="ml-auto flex items-center gap-2 bg-telivity-teal text-white rounded-lg px-4 py-2 text-sm font-semibold">
          <Plus size={16} /> {t('ratePlans.new')}
        </button>}
      </div>

      <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="bg-telivity-teal/5 border-b border-gray-100">
              <th className="px-4 py-3 text-left text-xs font-semibold text-telivity-slate uppercase">{t('common.name')}</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-telivity-slate uppercase">Pricing source</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-telivity-slate uppercase">{t('ratePlans.roomType')}</th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-telivity-slate uppercase">{t('ratePlans.baseRate')}</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-telivity-slate uppercase">{t('common.status')}</th>
            </tr>
          </thead>
          <tbody>
            {plans.map((p, i) => (
              <tr key={p.id} className={`border-b border-gray-50 ${i % 2 === 1 ? 'bg-gray-50/50' : ''}`}>
                <td className="px-4 py-3 text-sm font-medium"><Link className="text-telivity-teal underline" to={`/rate-plans/${p.id}?propertyId=${propertyId}`}>{p.name}</Link></td>
                <td className="px-4 py-3 text-sm">{sourceName(p)}{updateOverdue(p) && <span className="block text-xs text-amber-900">Update overdue</span>}</td>
                <td className="px-4 py-3 text-sm">{p.roomTypeName ?? roomTypes.find((r: { id: string }) => r.id === p.roomTypeId)?.name ?? '—'}</td>
                <td className="px-4 py-3 text-sm text-right font-medium">{p.baseAmount != null ? roomPrice(p.baseAmount, p.currencyCode ?? currencyCode) : '—'}</td>
                <td className="px-4 py-3"><StatusBadge status={p.isActive !== false ? 'success' : 'completed'} label={p.isActive !== false ? t('common.active') : t('common.inactive')} /></td>
              </tr>
            ))}
            {plans.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-telivity-mid-grey">{t('ratePlans.empty')}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('ratePlans.new')} wide>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-xs font-medium text-telivity-mid-grey mb-1">{t('ratePlans.nameRequired')}</label><input type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-telivity-teal" /></div>
            <div><label className="block text-xs font-medium text-telivity-mid-grey mb-1">{t('ratePlans.codeRequired')}</label><input type="text" value={code} onChange={(e) => setCode(e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-telivity-teal" /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-telivity-mid-grey mb-1">{t('ratePlans.type')}</label>
              <select value={type} onChange={(e) => setType(e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-telivity-teal">
                <option value="bar">BAR</option><option value="derived">Derived</option><option value="negotiated">Negotiated</option><option value="package">Package</option>
              </select>
            </div>
            <div><label className="block text-xs font-medium text-telivity-mid-grey mb-1">{t('ratePlans.baseAmount')}</label><input type="number" step="0.01" value={baseAmount} onChange={(e) => setBaseAmount(e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-telivity-teal" /></div>
          </div>
          <div>
            <label className="block text-xs font-medium text-telivity-mid-grey mb-1">{t('ratePlans.roomType')}</label>
            <select value={roomTypeId} onChange={(e) => setRoomTypeId(e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-telivity-teal">
              <option value="">{t('ratePlans.select')}</option>
              {(roomTypes as { id: string; name: string }[]).map((rt) => <option key={rt.id} value={rt.id}>{rt.name}</option>)}
            </select>
          </div>
          {type === 'derived' && (
            <div className="space-y-3 border-t border-gray-100 pt-3">
              <div>
                <label className="block text-xs font-medium text-telivity-mid-grey mb-1">{t('ratePlans.parentRatePlan')}</label>
                <select value={parentRatePlanId} onChange={(e) => setParentRatePlanId(e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-telivity-teal">
                  <option value="">{t('ratePlans.select')}</option>
                  {plans.filter((p) => p.type !== 'derived').map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-telivity-mid-grey mb-1">{t('ratePlans.adjustmentType')}</label>
                  <select value={derivedAdjustmentType} onChange={(e) => setDerivedAdjustmentType(e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-telivity-teal">
                    <option value="percentage">{t('ratePlans.percentage')}</option>
                    <option value="fixed">{t('ratePlans.fixed')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-telivity-mid-grey mb-1">{t('ratePlans.adjustmentValue')}</label>
                  <input type="text" value={derivedAdjustmentValue} onChange={(e) => setDerivedAdjustmentValue(e.target.value)} placeholder="-10.00" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-telivity-teal" />
                </div>
              </div>
            </div>
          )}
          <button onClick={() => createMutation.mutate()} disabled={!name || !code || !roomTypeId || !derivedReady || createMutation.isPending} className="w-full bg-telivity-teal text-white rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">{t('ratePlans.create')}</button>
        </div>
      </Modal>
    </div>
  );
}

// ---- Restrictions panel ----
function RestrictionsPanel({ ratePlanId, propertyId, currency, provider }: { ratePlanId: string; propertyId: string; currency?: string | null; provider?: string }) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const canEdit = hasPermission('rateplans.manage');
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<RestrictionForm>(emptyRestrictionForm);
  const [formError, setFormError] = useState('');

  const { data, isLoading, isError } = useQuery({
    queryKey: ['rate-restrictions', ratePlanId, propertyId],
    queryFn: () =>
      api.get(`/v1/rate-plans/${ratePlanId}/restrictions`, { params: { propertyId } }).then((r) => r.data),
    enabled: !!ratePlanId && !!propertyId,
  });

  const restrictions: RateRestriction[] = (data?.data ?? data ?? []).filter((row: RateRestriction) => !row.importSource);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyRestrictionForm());
    setFormError('');
    setFormOpen(true);
  };

  const openEdit = (r: RateRestriction) => {
    setEditingId(r.id);
    setForm({
      startDate: r.startDate ?? '',
      endDate: r.endDate ?? '',
      minLos: r.minLos != null ? String(r.minLos) : '',
      maxLos: r.maxLos != null ? String(r.maxLos) : '',
      closedToArrival: !!r.closedToArrival,
      closedToDeparture: !!r.closedToDeparture,
      isClosed: !!r.isClosed,
      weekdayChanges: Object.fromEntries(Object.entries(r.dayOfWeekOverrides ?? {}).map(([day, value]) => [day, String(value)])),
    });
    setFormError('');
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      requirePropertyId(propertyId);
      const body = buildRestrictionBody(form);
      if (editingId) {
        return api.patch(
          `/v1/rate-plans/${ratePlanId}/restrictions/${editingId}`,
          body,
          { params: { propertyId }, skipErrorToast: true },
        );
      }
      return api.post(
        `/v1/rate-plans/${ratePlanId}/restrictions`,
        {
          propertyId,
          ...body,
        },
        { skipErrorToast: true },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rate-restrictions', ratePlanId] });
      queryClient.invalidateQueries({ queryKey: ['nightly-calendar', ratePlanId, propertyId] });
      setFormOpen(false);
      setFormError('');
    },
    onError: () => setFormError(provider ? `Check the dates. Rules for synced nights are managed in ${provider}.` : t('ratePlans.saveFailed')),

  });

  const deleteMutation = useMutation({
    mutationFn: (restrictionId: string) => {
      requirePropertyId(propertyId);
      return api.delete(`/v1/rate-plans/${ratePlanId}/restrictions/${restrictionId}`, {
        params: { propertyId },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rate-restrictions', ratePlanId] });
      queryClient.invalidateQueries({ queryKey: ['nightly-calendar', ratePlanId, propertyId] });
    },
  });

  return (
    <div className="bg-white rounded-xl shadow-sm p-6 mt-6">
      <div className="flex items-center gap-3 mb-4">
        <h2 className="text-sm font-semibold text-telivity-navy">Manual stay rules</h2>
        {canEdit && <button
          onClick={openCreate}
          className="ml-auto flex items-center gap-1.5 bg-telivity-teal text-white rounded-lg px-3 py-1.5 text-xs font-semibold"
        >
          <Plus size={14} /> {t('ratePlans.addRestriction')}
        </button>}
      </div>

      {provider && <p className="mb-3 text-sm text-telivity-slate">Change synced nights in {provider}. Add a manual rule here for other dates.</p>}
      {isLoading ? <p role="status">Loading stay rules…</p> : isError ? <p role="alert">Manual rules could not load.</p> : restrictions.length === 0 ? <p className="text-sm text-telivity-slate">No manual rules.</p> :
        <ul className="divide-y divide-gray-100">{restrictions.map(r => {
          const rules = stayRules([r]);
          const labels = [...(r.minLos ? ['Minimum '+rules.minimum] : []), ...rules.other];
          if (r.rateOverride != null) labels.push(roomPrice(r.rateOverride,currency)+' per night');
          for (const [weekday, amount] of Object.entries(r.dayOfWeekOverrides ?? {})) {
            labels.push(weekday+' '+(amount > 0 ? '+' : '')+roomPrice(amount,currency));
          }
          return <li key={r.id} className="flex items-center gap-2 py-2 text-sm"><div className="mr-auto">
            <p className="font-medium">{displayDay(r.startDate)}{r.endDate !== r.startDate && ' – '+displayDay(r.endDate)}</p>
            <p className="text-telivity-slate">{labels.join(' · ') || 'Standard stay rules'}</p></div>
            {canEdit && <><button onClick={() => openEdit(r)} aria-label={'Edit rule for '+displayDay(r.startDate)} className="rounded p-2"><Pencil size={15}/></button>
            <button onClick={() => { if (window.confirm(t('ratePlans.confirmDeleteRestriction'))) deleteMutation.mutate(r.id); }} aria-label={'Delete rule for '+displayDay(r.startDate)} className="rounded p-2 text-red-600"><Trash2 size={15}/></button></>}
          </li>;
        })}</ul>}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? t('ratePlans.editRestriction') : t('ratePlans.addRestriction')}
        wide
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-telivity-mid-grey mb-1" htmlFor="rule-startDate">{t('ratePlans.startDate')}</label>
              <input type="date" id="rule-startDate" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-telivity-mid-grey mb-1" htmlFor="rule-endDate">{t('ratePlans.endDate')}</label>
              <input type="date" id="rule-endDate" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-telivity-mid-grey mb-1" htmlFor="rule-minLos">{t('ratePlans.minLos')}</label>
              <input type="number" min={1} id="rule-minLos" value={form.minLos} onChange={(e) => setForm({ ...form, minLos: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-telivity-mid-grey mb-1" htmlFor="rule-maxLos">{t('ratePlans.maxLos')}</label>
              <input type="number" min={1} id="rule-maxLos" value={form.maxLos} onChange={(e) => setForm({ ...form, maxLos: e.target.value })} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={form.closedToArrival} onChange={(e) => setForm({ ...form, closedToArrival: e.target.checked })} />
              {t('ratePlans.cta')}
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={form.closedToDeparture} onChange={(e) => setForm({ ...form, closedToDeparture: e.target.checked })} />
              {t('ratePlans.ctd')}
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={form.isClosed} onChange={(e) => setForm({ ...form, isClosed: e.target.checked })} />
              {t('ratePlans.isClosed')}
            </label>
          </div>
          <div>
            <details><summary className="cursor-pointer text-sm font-medium">Weekday price adjustments</summary>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">{['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].map(day =>
                <label key={day} className="text-xs capitalize">{day}{currency && ' ('+currency+')'}
                  <input type="number" step="0.01" value={form.weekdayChanges[day] ?? ''} onChange={e => setForm({ ...form, weekdayChanges: { ...form.weekdayChanges, [day]: e.target.value } })} className="mt-1 w-full rounded border border-gray-300 p-2" />
                </label>)}</div>
            </details>
          </div>
          {formError && <p className="text-sm text-red-600">{formError}</p>}
          <button
            onClick={() => saveMutation.mutate()}
            disabled={!form.startDate || !form.endDate || saveMutation.isPending}
            className="w-full bg-telivity-teal text-white rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            {editingId ? t('common.save') : t('ratePlans.createRestriction')}
          </button>
        </div>
      </Modal>
    </div>
  );
}

// ---- Rate Plan Detail ----
function RatePlanDetail() {
  const pricing = usePricingAccess();
  const { t } = useTranslation();
  const { propertyId: selectedId, isPortfolioMode, properties, currencyCode } = useProperty();
  const [params] = useSearchParams();
  const propertyId = isPortfolioMode ? (properties.find(p => p.id === params.get('ratePropertyId'))?.id ?? null) : selectedId;
  const propertyName = properties.find(p => p.id === propertyId)?.name;
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [testDate, setTestDate] = useState('');
  const [testNights, setTestNights] = useState('7');
  const [effectiveRate, setEffectiveRate] = useState<number | null>(null);

  const { data, isError } = useQuery({
    queryKey: ['rate-plans', id, propertyId],
    refetchInterval: 60000,
    queryFn: () => api.get(`/v1/rate-plans/${id}`, { params: { propertyId } }).then((r) => r.data),
    enabled: !!id && !!propertyId,
  });

  const plan: RatePlan | null = data?.data ?? data ?? null;

  const testMutation = useMutation({
    mutationFn: () => {
      requirePropertyId(propertyId);
      setEffectiveRate(null);
      return api.get(`/v1/rate-plans/${id}/effective-rate`, {
        params: {
          propertyId,
          checkIn: testDate || undefined,
          nights: Number(testNights) || 1,
          stayDate: testDate || undefined,
        },
      });
    },
    onSuccess: (res) => {
      const payload = res.data?.data ?? res.data;
      setEffectiveRate(payload?.effectiveRate ?? null);
    },
  });

  if (!propertyId) {
    return <div className="flex items-center justify-center h-64 text-telivity-mid-grey">{t('ratePlans.selectProperty')}</div>;
  }

  if (isError) return <p role="alert">This rate plan could not be opened for the selected property.</p>;
  if (!plan) return <div className="flex items-center justify-center h-64 text-telivity-mid-grey">{t('common.loading')}</div>;

  return (
    <div>
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => navigate('/rate-plans?propertyId='+selectedId)} aria-label="Back to rate plans" className="p-1.5 rounded hover:bg-telivity-light-grey"><ChevronLeft size={20} /></button>
        <BadgeDollarSign size={24} className="text-telivity-teal" />
        <div><h1 className="text-2xl font-semibold text-telivity-navy">{plan.name}</h1>{propertyName && <p className="text-sm text-telivity-slate">{propertyName}</p>}</div>

      </div>

      <PricingSource plan={plan}/>
      {pricing.data?.available && pricing.data.provider === plan.importStatus?.providerName && <Link className="mb-4 inline-block text-sm font-medium text-telivity-teal underline" to={'/settings/integrations/pricing?propertyId=' + (selectedId ?? 'portfolio')}>Manage pricing connection</Link>}
      {id && <RatePlanCalendar key={id} ratePlanId={id} propertyId={propertyId} connected={!!plan.importSource} variable={!!(plan.losAdjustments?.length || plan.occupancyBands?.length || plan.guestCountAdjustments?.length)}/>}
      <details className="mt-4 rounded-lg border border-gray-200 bg-white p-3"><summary className="cursor-pointer font-semibold">Plan settings and manual rules</summary>
      <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl shadow-sm p-6 space-y-3">
          <h2 className="text-sm font-semibold text-telivity-navy">{t('ratePlans.details')}</h2>
          <div className="grid grid-cols-2 gap-3">
            <div><p className="text-xs text-telivity-mid-grey">{t('ratePlans.code')}</p><p className="text-sm font-medium">{plan.code}</p></div>
            <div><p className="text-xs text-telivity-mid-grey">{t('ratePlans.baseAmount')}</p><p className="text-sm font-medium">{plan.baseAmount != null ? roomPrice(plan.baseAmount, plan.currencyCode ?? currencyCode) : '—'}</p></div>
            <div><p className="text-xs text-telivity-mid-grey">{t('ratePlans.roomType')}</p><p className="text-sm font-medium">{plan.roomTypeName ?? '—'}</p></div>
            <div><p className="text-xs text-telivity-mid-grey">{t('ratePlans.currency')}</p><p className="text-sm font-medium">{plan.currency ?? plan.currencyCode ?? '—'}</p></div>
            {plan.type === 'derived' && (
              <>
                <div><p className="text-xs text-telivity-mid-grey">{t('ratePlans.parentRatePlan')}</p><p className="text-sm font-medium font-mono">{plan.parentRatePlanId ?? '—'}</p></div>
                <div>
                  <p className="text-xs text-telivity-mid-grey">{t('ratePlans.adjustment')}</p>
                  <p className="text-sm font-medium">
                    {plan.derivedAdjustmentType ?? plan.derivationRule?.type ?? '—'}
                    {' '}
                    {plan.derivedAdjustmentValue ?? plan.derivationRule?.value ?? ''}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm p-6">
          <h2 className="text-sm font-semibold text-telivity-navy mb-3">{t('ratePlans.calculator')}</h2>
          <div className="flex gap-2 flex-wrap">
            <input type="date" value={testDate} aria-label="Stay date" onChange={(e) => { setTestDate(e.target.value); setEffectiveRate(null); }} className="flex-1 min-w-[140px] border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-telivity-teal" />
            <input type="number" min={1} value={testNights} aria-label="Stay length in nights" onChange={(e) => { setTestNights(e.target.value); setEffectiveRate(null); }} placeholder="Nights" className="w-24 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-telivity-teal" />
            <button onClick={() => testMutation.mutate()} disabled={!testDate || !propertyId || testMutation.isPending} className="bg-telivity-teal text-white rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">{t('ratePlans.calculate')}</button>
          </div>
          {testMutation.isError && <p role="alert" className="text-sm text-red-700">The room price could not be calculated.</p>}
          {effectiveRate != null && (
            <div className="mt-4 bg-telivity-light-grey rounded-lg p-4 text-center">
              <p className="text-xs text-telivity-mid-grey">{t('ratePlans.effectiveRateFor', { date: testDate || '—' })}</p>
              <p className="text-2xl font-semibold text-telivity-navy">{roomPrice(effectiveRate, plan.currencyCode ?? currencyCode)}</p>
            </div>
          )}
        </div>
      </div>

      <RateTermsEditor row={plan} propertyId={propertyId} />
      {id && <RestrictionsPanel ratePlanId={id} propertyId={propertyId} currency={plan.currencyCode ?? currencyCode} provider={plan.importSource ? sourceName(plan) : undefined}/>}
      </details>
    </div>
  );
}

export default function RatePlans() {
  const { isPortfolioMode } = useProperty();

  return (
    <Routes>
      <Route index element={isPortfolioMode ? <PortfolioRates/> : <RatePlanList />} />
      <Route path="policies" element={<CancellationPolicies />} />
      <Route path=":id" element={<RatePlanDetail />} />
    </Routes>
  );
}
