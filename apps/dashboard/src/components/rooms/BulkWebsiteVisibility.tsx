import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../property/PropertyEditor';

type Listing = { id: string; showOnWebsite?: boolean };
export default function BulkWebsiteVisibility({ propertyId, listings }: { propertyId: string; listings: Listing[] }) {
  const client = useQueryClient();
  const { hasPermission } = useAuth();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const shown = listings.filter(row => row.showOnWebsite !== false).length;
  async function save(showOnWebsite: boolean) {
    setSaving(true); setError(''); setSaved('');
    try {
      await api.put('/v1/rooms/types/website-visibility', { showOnWebsite,
        expectedListings: listings.map(row => ({ id: row.id, showOnWebsite: row.showOnWebsite !== false })),
      }, { params: { propertyId } });
      await client.invalidateQueries({ queryKey: ['rooms'] });
      setSaved(showOnWebsite ? 'All room listings set to show.' : 'All room listings hidden.');
    } catch (e) { setError(errorMessage(e)); }
    finally { setSaving(false); }
  }
  return <section className="mb-6 rounded-xl bg-white p-4 shadow-sm sm:p-6" aria-busy={saving}>
    <h2 className="mb-2 text-lg font-semibold text-telivity-navy">Room website visibility</h2>
    <p className="mb-3 text-sm text-telivity-slate">{shown} of {listings.length} room listings set to show. These actions change every room listing in this property. Show all includes rooms previously hidden individually; the property must also be shown on the website.</p>
    <div className="flex flex-wrap gap-2">
      <button onClick={() => save(false)} disabled={saving || !shown || !hasPermission('ops.manage')} className="min-h-[44px] rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium disabled:opacity-50">Hide all rooms</button>
      <button onClick={() => save(true)} disabled={saving || shown === listings.length || !hasPermission('ops.manage')} className="min-h-[44px] rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium disabled:opacity-50">Show all rooms</button>
    </div>
    <p role="status" className="mt-2 text-sm text-telivity-slate">{saving ? 'Saving room visibility…' : saved}</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </section>;
}
