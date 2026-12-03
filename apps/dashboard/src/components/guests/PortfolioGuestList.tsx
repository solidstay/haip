import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { Search, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { useProperty } from '../../context/PropertyContext';
import type { Guest } from '../../types/guest';

const PAGE_SIZE = 100;
type GuestPage = { data: Guest[]; total: number };

export default function PortfolioGuestList() {
  const { properties, propertiesLoading } = useProperty();
  const [search, setSearch] = useState('');
  const [pages, setPages] = useState(1);
  const requests = useMemo(() => properties.flatMap(property =>
    Array.from({ length: pages }, (_, index) => ({ property, page: index + 1 })),
  ), [properties, pages]);
  const results = useQueries({ queries: requests.map(({ property, page }) => ({
    queryKey: ['portfolio-guests', property.id, search.trim(), page],
    queryFn: async (): Promise<GuestPage> => {
      const response = await api.get('/v1/guests', { params: {
        propertyId: property.id, page, limit: PAGE_SIZE, ...(search.trim() ? { search: search.trim() } : {}),
      } });
      return response.data;
    },
  })) });
  const loading = propertiesLoading || results.some(result => result.isPending);
  const failed = results.some(result => result.isError);
  const guests = new Map<string, { guest: Guest; propertyIds: string[] }>();
  results.forEach((result, index) => {
    for (const guest of result.data?.data ?? []) {
      const existing = guests.get(guest.id);
      if (existing) {
        if (!existing.propertyIds.includes(requests[index].property.id)) existing.propertyIds.push(requests[index].property.id);
      } else guests.set(guest.id, { guest, propertyIds: [requests[index].property.id] });
    }
  });
  const rows = [...guests.values()].sort((a, b) =>
    `${a.guest.lastName} ${a.guest.firstName}`.localeCompare(`${b.guest.lastName} ${b.guest.firstName}`),
  );
  const more = properties.some((property, index) => (results[index * pages]?.data?.total ?? 0) > pages * PAGE_SIZE);
  const detailUrl = (guestId: string, guestPropertyId: string) =>
    `/guests/${encodeURIComponent(guestId)}?propertyId=portfolio&guestPropertyId=${encodeURIComponent(guestPropertyId)}`;

  return <section aria-labelledby="portfolio-guests-title">
    <div className="mb-5 flex items-center gap-3">
      <Users size={24} className="text-telivity-teal" aria-hidden="true" />
      <div>
        <h1 id="portfolio-guests-title" className="text-2xl font-semibold text-telivity-navy">Guests · All properties</h1>
        <p className="mt-1 text-sm text-telivity-slate">Guests with stays at properties you can access. Select a property to view its stay history.</p>
      </div>
    </div>
    <div className="mb-4 rounded-xl border border-gray-200 bg-white p-3">
      <label htmlFor="portfolio-guest-search" className="mb-1 block text-sm font-medium text-telivity-navy">Search guests</label>
      <div className="relative max-w-md">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-telivity-slate" aria-hidden="true" />
        <input id="portfolio-guest-search" type="search" value={search} onChange={event => { setSearch(event.target.value); setPages(1); }}
          placeholder="Name, email or phone" className="min-h-10 w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm focus:border-telivity-teal focus:outline-none focus:ring-2 focus:ring-telivity-teal/30" />
      </div>
    </div>
    {failed && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm">Could not load guests from every property. Please try again.</p>}
    {loading && <p role="status" className="mb-4 text-sm text-telivity-slate">Loading guests across properties…</p>}
    {!loading && !failed && <>
      <p role="status" className="mb-2 text-sm text-telivity-slate">{rows.length} {more ? 'guests loaded' : 'guests'} across {properties.length} properties</p>
      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="min-w-[640px] w-full text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-telivity-slate">
            <tr><th scope="col" className="px-4 py-3">Guest</th><th scope="col" className="px-4 py-3">Email</th><th scope="col" className="px-4 py-3">Phone</th><th scope="col" className="px-4 py-3">Properties</th></tr>
          </thead>
          <tbody>
            {rows.map(({ guest, propertyIds }) => <tr key={guest.id} className="border-b border-gray-100 last:border-0">
              <td className="px-4 py-3 font-medium text-telivity-navy"><Link className="text-telivity-teal hover:underline" to={detailUrl(guest.id, propertyIds[0])}>{guest.firstName} {guest.lastName}</Link></td>
              <td className="px-4 py-3 text-telivity-slate">{guest.email || '—'}</td>
              <td className="px-4 py-3 text-telivity-slate">{guest.phone || '—'}</td>
              <td className="px-4 py-3"><div className="flex flex-wrap gap-1">{propertyIds.map(id => <Link key={id} to={detailUrl(guest.id, id)} className="rounded-md bg-telivity-light-grey px-2 py-1 text-xs text-telivity-navy hover:underline">{properties.find(property => property.id === id)?.name ?? 'Property'}</Link>)}</div></td>
            </tr>)}
            {!rows.length && <tr><td colSpan={4} className="px-4 py-8 text-center text-telivity-slate">No guests found.</td></tr>}
          </tbody>
        </table>
      </div>
      {more && <button type="button" onClick={() => setPages(value => value + 1)} className="mt-4 min-h-10 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-telivity-navy hover:bg-telivity-light-grey">Load more guests</button>}
    </>}
  </section>;
}
