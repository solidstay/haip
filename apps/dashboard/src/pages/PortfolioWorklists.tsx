import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { useProperty } from '../context/PropertyContext';
import { fetchPortfolioWindow } from '../lib/portfolio-window';
import { formatMoney } from '../lib/money';
import type { BookingRequestListItem } from '../components/booking-requests/types';

const PAGE_SIZE = 20;
type ScopedRow = { id: string; propertyId: string };
type ReservationRow = ScopedRow & { confirmationNumber: string | null; guestName?: string; guest?: { firstName: string; lastName: string }; arrivalDate: string; departureDate: string; status: string; totalAmount?: string; currencyCode?: string };
type TaskRow = ScopedRow & { roomNumber?: string; type: string; status: string; priority: number; autoInspected?: boolean; serviceDate: string };

function PortfolioControls({ selected, onSelect, status, onStatus, statuses, date, onDate }: {
  selected: string; onSelect: (id: string) => void; status: string; onStatus: (value: string) => void;
  statuses: string[]; date?: string; onDate?: (value: string) => void;
}) {
  const { properties } = useProperty();
  return <div className="mb-4 flex flex-wrap gap-3 rounded-xl border border-gray-200 bg-white p-4">
    <label className="text-sm font-medium text-telivity-navy">Property
      <select aria-label="Filter by property" value={selected} onChange={event => onSelect(event.target.value)} className="mt-1 block min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-sm">
        <option value="">All properties</option>
        {properties.map(property => <option key={property.id} value={property.id}>{property.name} ({property.code})</option>)}
      </select>
    </label>
    <label className="text-sm font-medium text-telivity-navy">Status
      <select aria-label="Filter by status" value={status} onChange={event => onStatus(event.target.value)} className="mt-1 block min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-sm">
        <option value="">All statuses</option>
        {statuses.map(value => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}
      </select>
    </label>
    {onDate && <label className="text-sm font-medium text-telivity-navy">Service date
      <input aria-label="Service date" type="date" value={date} onChange={event => onDate(event.target.value)} className="mt-1 block min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-sm" />
    </label>}
  </div>;
}

function PageControls({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.ceil(total / PAGE_SIZE);
  return <div className="mt-4 flex items-center justify-between gap-3 text-sm text-telivity-slate">
    <span role="status">{total} results · Page {page} of {Math.max(1, pages)}</span>
    <div className="flex gap-2">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="min-h-11 rounded-lg border border-gray-300 px-3 disabled:opacity-40">Previous</button>
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className="min-h-11 rounded-lg border border-gray-300 px-3 disabled:opacity-40">Next</button>
    </div>
  </div>;
}

function LoadState({ loading, error, empty, retry }: { loading: boolean; error: boolean; empty: boolean; retry: () => void }) {
  if (loading) return <p role="status" className="rounded-xl bg-white p-6 text-sm">Loading all accessible properties…</p>;
  if (error) return <div role="alert" className="rounded-xl border border-red-300 bg-white p-6 text-sm">The combined list could not load every property. No partial results are shown. <button type="button" onClick={retry} className="ml-2 min-h-11 font-medium text-telivity-teal underline">Retry</button></div>;
  if (empty) return <p className="rounded-xl bg-white p-6 text-sm">No matching results.</p>;
  return null;
}

function usePortfolioIds(selected: string): string[] {
  const { properties } = useProperty();
  return selected ? properties.filter(property => property.id === selected).map(property => property.id) : properties.map(property => property.id);
}

function PropertyName({ id }: { id: string }) {
  const { properties } = useProperty();
  const property = properties.find(item => item.id === id);
  return <span>{property ? `${property.name} (${property.code})` : id}</span>;
}

export function PortfolioReservations() {
  const [selected, setSelected] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const ids = usePortfolioIds(selected);
  const query = useQuery({
    queryKey: ['portfolio', 'reservations', ids, status, page],
    queryFn: () => fetchPortfolioWindow<ReservationRow>(ids, '/v1/reservations', status ? { status } : {}, page, PAGE_SIZE,
      (a, b) => a.arrivalDate.localeCompare(b.arrivalDate) || a.id.localeCompare(b.id)),
    enabled: ids.length > 0,
  });
  const rows = query.isError ? [] : query.data?.rows ?? [];
  return <section aria-labelledby="portfolio-reservations-title">
    <h1 id="portfolio-reservations-title" className="mb-2 text-2xl font-semibold text-telivity-navy">Reservations · All properties</h1>
    <p className="mb-5 text-sm text-telivity-slate">Select a property to manage a reservation or create a new one.</p>
    <PortfolioControls selected={selected} onSelect={value => { setSelected(value); setPage(1); }} status={status} onStatus={value => { setStatus(value); setPage(1); }} statuses={['pending', 'confirmed', 'assigned', 'checked_in', 'checked_out', 'cancelled', 'no_show']} />
    <LoadState loading={query.isPending && ids.length > 0} error={query.isError} empty={ids.length === 0 || (!query.isPending && !query.isError && !rows.length)} retry={() => { void query.refetch(); }} />
    {rows.length > 0 && <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white"><table className="w-full min-w-[760px] text-sm"><thead><tr className="border-b bg-gray-50 text-left"><th className="p-3">Confirmation</th><th className="p-3">Property</th><th className="p-3">Guest</th><th className="p-3">Arrival</th><th className="p-3">Departure</th><th className="p-3">Status</th><th className="p-3">Total</th></tr></thead><tbody>
      {rows.map(row => <tr key={`${row.propertyId}:${row.id}`} className="border-b last:border-0"><td className="p-3"><Link className="font-medium text-telivity-teal underline-offset-2 hover:underline" to={`/reservations?propertyId=${encodeURIComponent(row.propertyId)}&reservationId=${encodeURIComponent(row.id)}`}>{row.confirmationNumber || row.id.slice(0, 8)}</Link></td><td className="p-3"><PropertyName id={row.propertyId} /></td><td className="p-3">{row.guestName ?? (row.guest ? `${row.guest.firstName} ${row.guest.lastName}` : '—')}</td><td className="p-3">{row.arrivalDate}</td><td className="p-3">{row.departureDate}</td><td className="p-3">{row.status.replaceAll('_', ' ')}</td><td className="p-3">{row.totalAmount == null ? '—' : formatMoney(row.totalAmount, row.currencyCode ?? null)}</td></tr>)}
    </tbody></table></div>}
    <PageControls page={page} total={query.isError ? 0 : query.data?.total ?? 0} onPage={setPage} />
  </section>;
}

export function PortfolioBookingRequests() {
  const [selected, setSelected] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const ids = usePortfolioIds(selected);
  const query = useQuery({
    queryKey: ['portfolio', 'booking-requests', ids, status, page],
    queryFn: () => fetchPortfolioWindow<BookingRequestListItem>(ids, '/v1/booking-requests', { sortBy: 'createdAt', sortOrder: 'desc', ...(status ? { status } : {}) }, page, PAGE_SIZE,
      (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
    enabled: ids.length > 0,
  });
  const rows = query.isError ? [] : query.data?.rows ?? [];
  return <section aria-labelledby="portfolio-requests-title">
    <h1 id="portfolio-requests-title" className="mb-2 text-2xl font-semibold text-telivity-navy">Booking requests · All properties</h1>
    <p className="mb-5 text-sm text-telivity-slate">Open a request to review or act within its property.</p>
    <PortfolioControls selected={selected} onSelect={value => { setSelected(value); setPage(1); }} status={status} onStatus={value => { setStatus(value); setPage(1); }} statuses={['pending', 'accepted', 'denied']} />
    <LoadState loading={query.isPending && ids.length > 0} error={query.isError} empty={ids.length === 0 || (!query.isPending && !query.isError && !rows.length)} retry={() => { void query.refetch(); }} />
    {rows.length > 0 && <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white"><table className="w-full min-w-[760px] text-sm"><thead><tr className="border-b bg-gray-50 text-left"><th className="p-3">Guest</th><th className="p-3">Property</th><th className="p-3">Stay</th><th className="p-3">Status</th><th className="p-3">Submitted total</th></tr></thead><tbody>
      {rows.map(row => <tr key={`${row.propertyId}:${row.id}`} className="border-b last:border-0"><td className="p-3"><Link className="font-medium text-telivity-teal underline-offset-2 hover:underline" to={`/booking-requests/${encodeURIComponent(row.id)}?propertyId=${encodeURIComponent(row.propertyId)}`}>{row.guestFirstName} {row.guestLastName}</Link><span className="block text-xs text-telivity-slate">{row.guestEmail}</span></td><td className="p-3"><PropertyName id={row.propertyId} /></td><td className="p-3">{row.arrivalDate} → {row.departureDate}</td><td className="p-3">{row.status}</td><td className="p-3">{formatMoney(row.submittedTotal, row.currencyCode)}</td></tr>)}
    </tbody></table></div>}
    <PageControls page={page} total={query.isError ? 0 : query.data?.total ?? 0} onPage={setPage} />
  </section>;
}

export function PortfolioHousekeepingTasks() {
  const [selected, setSelected] = useState('');
  const [status, setStatus] = useState('');
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [page, setPage] = useState(1);
  const ids = usePortfolioIds(selected);
  const query = useQuery({
    queryKey: ['portfolio', 'housekeeping', ids, status, date, page],
    queryFn: () => fetchPortfolioWindow<TaskRow>(ids, '/v1/housekeeping/tasks', { ...(status ? { status } : {}), ...(date ? { serviceDate: date } : {}) }, page, PAGE_SIZE,
      (a, b) => b.priority - a.priority || a.serviceDate.localeCompare(b.serviceDate) || a.id.localeCompare(b.id)),
    enabled: ids.length > 0,
    refetchInterval: 12_000,
  });
  const rows = query.isError ? [] : query.data?.rows ?? [];
  return <section aria-labelledby="portfolio-housekeeping-title">
    <h1 id="portfolio-housekeeping-title" className="mb-2 text-2xl font-semibold text-telivity-navy">Housekeeping tasks · All properties</h1>
    <p className="mb-5 text-sm text-telivity-slate">Review tasks across properties. The service date filter uses the same calendar date for each property. Open a property to assign staff or update a task.</p>
    <PortfolioControls selected={selected} onSelect={value => { setSelected(value); setPage(1); }} status={status} onStatus={value => { setStatus(value); setPage(1); }} statuses={['pending', 'assigned', 'in_progress', 'completed', 'inspected', 'skipped']} date={date} onDate={value => { setDate(value); setPage(1); }} />
    <LoadState loading={query.isPending && ids.length > 0} error={query.isError} empty={ids.length === 0 || (!query.isPending && !query.isError && !rows.length)} retry={() => { void query.refetch(); }} />
    {rows.length > 0 && <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white"><table className="w-full min-w-[680px] text-sm"><thead><tr className="border-b bg-gray-50 text-left"><th className="p-3">Property</th><th className="p-3">Room</th><th className="p-3">Task</th><th className="p-3">Service date</th><th className="p-3">Priority</th><th className="p-3">Status</th></tr></thead><tbody>
      {rows.map(row => <tr key={`${row.propertyId}:${row.id}`} className="border-b last:border-0"><td className="p-3"><Link className="font-medium text-telivity-teal underline-offset-2 hover:underline" to={`/housekeeping?propertyId=${encodeURIComponent(row.propertyId)}&taskId=${encodeURIComponent(row.id)}`}><PropertyName id={row.propertyId} /></Link></td><td className="p-3">{row.roomNumber ?? '—'}</td><td className="p-3">{row.type.replaceAll('_', ' ')}</td><td className="p-3">{row.serviceDate.slice(0, 10)}</td><td className="p-3">{row.priority}</td><td className="p-3">{row.autoInspected ? 'Automatically passed' : row.status === 'completed' ? 'Awaiting inspection' : row.status.replaceAll('_', ' ')}</td></tr>)}
    </tbody></table></div>}
    <PageControls page={page} total={query.isError ? 0 : query.data?.total ?? 0} onPage={setPage} />
  </section>;
}
