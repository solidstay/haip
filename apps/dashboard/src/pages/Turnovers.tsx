import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useProperty } from '../context/PropertyContext';
import Modal from '../components/ui/Modal';
import InspectionSettings from './InspectionSettings';

interface Turnover {
  id: string;
  roomId: string;
  roomNumber: string;
  date: string;
  scheduledDeparture: string;
  nextArrival: string | null;
  readyBy: string | null;
  sameDay: boolean;
  status: string;
  assignedTo: string | null;
  assigneeName: string | null;
  vacantAt: string | null;
  reservationId: string | null;
  turnoverSource: string | null;
  autoInspected?: boolean;
}

type Unit = { id: string; number: string; isActive: boolean };
type Cleaner = { id: string; name: string };
const field = 'min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-telivity-navy';
const button = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-telivity-navy hover:bg-telivity-light-grey disabled:opacity-50';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-telivity-teal px-3 py-2 text-sm font-semibold text-white hover:bg-telivity-dark-teal disabled:opacity-50';
const label = (date: string) => new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(date));
const sources: Record<string, string> = { reservation: 'HAIP reservation', 'booking.com': 'Booking.com', airbnb: 'Airbnb', other: 'Other channel' };
const terminal: Record<string, string> = { in_progress: 'In progress', completed: 'Awaiting inspection', inspected: 'Complete', skipped: 'Skipped' };

function turnoverStatus(task: Turnover) {
  if (task.autoInspected) return 'Automatically passed';
  return terminal[task.status] ?? (task.vacantAt || !task.turnoverSource ? 'Ready to clean' : 'Waiting for departure');
}

const turnoverQuery = (propertyId: string, date: string) => ({
  queryKey: ['housekeeping', 'turnovers', propertyId, date],
  queryFn: async (): Promise<{ start: string; today: string; tasks: Turnover[] }> =>
    (await api.get('/v1/housekeeping/turnovers', { params: { propertyId, date: date || undefined }, skipErrorToast: true })).data,
  refetchInterval: 12_000,
});

function PropertyTurnovers({ propertyId }: { propertyId: string }) {
  const client = useQueryClient();
  const [date, setDate] = useState('');
  const [form, setForm] = useState<{ task?: Turnover; roomId: string; serviceDate: string; source: string; readyBy: string }>();
  const [release, setRelease] = useState<Turnover>();
  const [assigned, setAssigned] = useState<Record<string, string>>({});
  const params = { propertyId };
  const planner = useQuery(turnoverQuery(propertyId, date));
  const units = useQuery({
    queryKey: ['rooms', 'turnover-units', propertyId],
    queryFn: async (): Promise<Unit[]> => (await api.get('/v1/rooms', { params })).data,
    enabled: !!form,
  });
  const roster = useQuery({
    queryKey: ['housekeeping', 'cleaners', propertyId],
    queryFn: async (): Promise<Cleaner[]> => (await api.get('/v1/housekeeping/cleaners', { params, skipErrorToast: true })).data,
    retry: false,
  });
  const action = useMutation({
    mutationFn: async (change: { type: 'schedule' | 'vacant' | 'assign' | 'unassign' | 'sync'; id?: string; worker?: string }) => {
      const config = { params, skipErrorToast: true };
      switch (change.type) {
        case 'schedule': {
          if (!form) return;
          const values = { serviceDate: form.serviceDate, readyBy: form.readyBy || undefined };
          if (form.task) return api.patch('/v1/housekeeping/turnovers/' + form.task.id, values, config);
          return api.post('/v1/housekeeping/turnovers', { ...values, roomId: form.roomId, source: form.source }, config);
        }
        case 'vacant': return api.patch('/v1/housekeeping/turnovers/' + change.id + '/vacant', {}, config);
        case 'assign': return api.patch('/v1/housekeeping/tasks/' + change.id + '/assign', { assignedTo: change.worker }, config);
        case 'unassign': return api.patch('/v1/housekeeping/tasks/' + change.id + '/unassign', {}, config);
        case 'sync': return api.post('/v1/housekeeping/turnovers/sync', {}, config);
      }
    },
    onSuccess: async () => {
      setForm(undefined);
      setRelease(undefined);
      await client.invalidateQueries({ queryKey: ['housekeeping'] });
    },
  });
  const err = action.error as { response?: { data?: { message?: string } } } | null;
  const error = err && (typeof err.response?.data?.message === 'string' ? err.response.data.message : 'The update could not be saved.');
  const canManage = roster.isSuccess;
  const tasks = planner.data?.tasks ?? [];
  const sorted = [...tasks].sort((a, b) => a.date.localeCompare(b.date) ||
    Number(b.sameDay) - Number(a.sameDay) || (a.readyBy ?? '99:99').localeCompare(b.readyBy ?? '99:99'));
  function save(event: FormEvent) {
    event.preventDefault();
    action.mutate({ type: 'schedule' });
  }

  return <section className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-sm font-medium text-telivity-navy">Week starting
        <input type="date" className={field + ' mt-1 block'} value={date || planner.data?.start || ''}
          onChange={event => setDate(event.target.value)} />
      </label>
      <InspectionSettings propertyId={propertyId} />
      {canManage && <>
        <button className={button} disabled={action.isPending}
          onClick={() => action.mutate({ type: 'sync' })}>Sync reservations</button>
        <button className={primary} onClick={() => {
          action.reset();
          setForm({ roomId: '', serviceDate: date || planner.data?.start || '', source: 'booking.com', readyBy: '' });
        }}>Schedule clean</button>
      </>}
    </div>
    {!form && !release && error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {planner.isPending && <p role="status">Loading turnovers…</p>}
    {planner.isError && <p role="alert">Turnovers could not be loaded. <button className={button} onClick={() => void planner.refetch()}>Retry</button></p>}
    {planner.isSuccess && !sorted.length && <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm">No turnovers scheduled for this week.</p>}
    <ul className="space-y-3">
      {sorted.map(task => {
        const status = turnoverStatus(task);
        const pending = ['pending', 'assigned'].includes(task.status);
        return <li key={task.id} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold text-telivity-navy">{task.roomNumber}</h2>
            <span className="rounded-lg bg-telivity-teal/10 px-2.5 py-1 text-xs font-semibold text-telivity-dark-teal">{status}</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-telivity-slate">
            <span>{label(task.scheduledDeparture)} departure</span>
            {task.date !== task.scheduledDeparture && <span>Clean {label(task.date)}</span>}
            {task.nextArrival && <span>Next arrival {label(task.nextArrival)}</span>}
            {task.readyBy && <strong className="text-telivity-navy">Ready by {task.readyBy}</strong>}
            <span>{sources[task.turnoverSource ?? ''] ?? 'Room status'}</span>
            <span>{task.assigneeName ?? 'Unassigned'}</span>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Link className={button} to={'/housekeeping?' + new URLSearchParams({ propertyId, taskId: task.id })}>Open task</Link>
            {canManage && pending && !task.vacantAt && task.turnoverSource && <>
              <button className={button} onClick={() => {
                action.reset();
                setForm({ task, roomId: task.roomId, serviceDate: task.date, source: task.turnoverSource ?? 'other', readyBy: task.readyBy ?? '' });
              }}>Edit schedule</button>
              {!task.reservationId && task.date <= (planner.data?.today ?? '') && <button className={primary} onClick={() => {
                action.reset();
                setRelease(task);
              }}>Confirm vacant</button>}
            </>}
            {canManage && task.status === 'pending' && roster.data.length > 0 && <>
              <select aria-label={'Cleaner for ' + task.roomNumber} className={field + ' max-w-56'}
                value={assigned[task.id] ?? ''} onChange={event => setAssigned({ ...assigned, [task.id]: event.target.value })}>
                <option value="">Select cleaner</option>
                {roster.data.map(worker => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
              </select>
              <button className={button} disabled={action.isPending || !assigned[task.id]}
                onClick={() => action.mutate({ type: 'assign', id: task.id, worker: assigned[task.id] })}>Assign</button>
            </>}
            {canManage && task.status === 'assigned' && <button className={button} disabled={action.isPending}
              onClick={() => action.mutate({ type: 'unassign', id: task.id })}>Unassign</button>}
          </div>
        </li>;
      })}
    </ul>

    {form && <Modal open onClose={() => setForm(undefined)} title={form.task ? 'Edit turnover' : 'Schedule clean'}>
      <form className="space-y-3" onSubmit={save}>
        {form.task ? <p className="text-sm">{form.task.roomNumber}</p> : <>
          <label className="block text-sm font-medium">Unit
            <select className={field + ' mt-1'} required value={form.roomId} onChange={event => setForm({ ...form, roomId: event.target.value })}>
              <option value="">{units.isPending ? 'Loading units…' : 'Choose unit'}</option>
              {units.data?.filter(unit => unit.isActive).map(unit => <option key={unit.id} value={unit.id}>{unit.number}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">Booking channel
            <select className={field + ' mt-1'} value={form.source} onChange={event => setForm({ ...form, source: event.target.value })}>
              <option value="booking.com">Booking.com</option><option value="airbnb">Airbnb</option><option value="other">Other channel</option>
            </select>
          </label>
        </>}
        <label className="block text-sm font-medium">Departure date
          <input type="date" required className={field + ' mt-1'} value={form.serviceDate} disabled={!!form.task?.reservationId}
            onChange={event => setForm({ ...form, serviceDate: event.target.value })} />
        </label>
        <label className="block text-sm font-medium">Ready by (optional)
          <input type="time" className={field + ' mt-1'} value={form.readyBy} onChange={event => setForm({ ...form, readyBy: event.target.value })} />
        </label>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        <button type="submit" className={primary} disabled={action.isPending || !form.roomId || !form.serviceDate}>{form.task ? 'Save schedule' : 'Schedule clean'}</button>
      </form>
    </Modal>}
    {release && <Modal open onClose={() => setRelease(undefined)} title="Confirm vacancy">
      <p className="mb-4 text-sm">Confirm the guest has left {release.roomNumber} and the unit is free to clean.</p>
      {error && <p className="mb-3 text-sm text-red-700" role="alert">{error}</p>}
      <button className={primary} disabled={action.isPending} onClick={() => action.mutate({ type: 'vacant', id: release.id })}>Guest has left</button>
    </Modal>}
  </section>;
}

function PortfolioTurnovers({ properties }: { properties: { id: string; name: string }[] }) {
  const [date, setDate] = useState('');
  const queries = useQueries({ queries: properties.map(property => turnoverQuery(property.id, date)) });
  const failed = properties.filter((_property, index) => queries[index]?.isError);
  const rows = properties.flatMap((property, index) =>
    (queries[index]?.isError ? [] : queries[index]?.data?.tasks ?? []).map(task => ({ ...task, property })))
    .sort((a, b) => a.date.localeCompare(b.date) || Number(b.sameDay) - Number(a.sameDay) ||
      (a.readyBy ?? '99:99').localeCompare(b.readyBy ?? '99:99') || a.property.name.localeCompare(b.property.name));
  const pending = queries.some(query => query.isPending);
  const sampleStart = queries.find(query => query.data)?.data?.start;
  return <section className="space-y-4" aria-label="All property turnovers">
    <label className="block max-w-sm text-sm font-medium">Week starting
      <input type="date" className={field + ' mt-1'} value={date || sampleStart || ''} onChange={event => setDate(event.target.value)} />
    </label>
    {pending && <p role="status">Loading property turnovers…</p>}
    {failed.length > 0 && <div role="alert" className="rounded-lg border border-red-200 bg-white p-3 text-sm">
      Could not load {failed.map(property => property.name).join(', ')}.
      <button className={secondaryRetry} onClick={() => queries.filter(query => query.isError).forEach(query => void query.refetch())}>Retry</button>
    </div>}
    {!pending && !failed.length && !rows.length && <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm">No turnovers scheduled for this week.</p>}
    <ul className="space-y-2.5">
      {rows.map(task => <li key={task.id} className="space-y-1.5 rounded-xl border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="break-words text-sm text-telivity-slate">{task.property.name}</p>
            <h2 className="break-words text-lg font-semibold text-telivity-navy">{task.roomNumber}</h2>
          </div>
          <span className="rounded-lg bg-telivity-teal/10 px-2.5 py-1 text-xs font-semibold text-telivity-dark-teal">{turnoverStatus(task)}</span>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-telivity-slate">
          <span>{label(task.scheduledDeparture)} departure</span>
          {task.date !== task.scheduledDeparture && <span>Clean {label(task.date)}</span>}
          {task.nextArrival && <span>Next arrival {label(task.nextArrival)}</span>}
          {task.readyBy && <strong className="text-telivity-navy">Ready by {task.readyBy}</strong>}
          <span>{sources[task.turnoverSource ?? ''] ?? 'Room status'}</span>
          <span>{task.assigneeName ?? 'Unassigned'}</span>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <Link className={button} to={'/housekeeping?' + new URLSearchParams({ propertyId: task.property.id, taskId: task.id })}>Open task</Link>
          <Link className={button} to={'/housekeeping?' + new URLSearchParams({ propertyId: task.property.id, tab: 'turnovers' })}>Manage property</Link>
        </div>
      </li>)}
    </ul>
  </section>;
}

const secondaryRetry = 'ml-2 min-h-11 font-medium text-telivity-teal underline';

export default function Turnovers() {
  const { propertyId, properties, isPortfolioMode, propertiesLoading, propertiesError } = useProperty();
  const [selected, setSelected] = useState('');
  const active = isPortfolioMode ? selected : propertyId;
  return <div className="space-y-4">
    {isPortfolioMode && <label className="block max-w-sm text-sm font-medium">Property
      <select className={field + ' mt-1'} value={active ?? ''} onChange={event => setSelected(event.target.value)}>
        <option value="">All properties</option>
        {properties.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
      </select>
    </label>}
    {propertiesLoading ? <p role="status">Loading properties…</p> : propertiesError ? <p role="alert">Properties could not be loaded.</p>
      : active ? <PropertyTurnovers key={active} propertyId={active} />
        : <PortfolioTurnovers properties={properties} />}
  </div>;
}
