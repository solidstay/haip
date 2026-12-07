import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from './PropertyEditor';

export default function PropertyWebsiteVisibility({ propertyId }: { propertyId: string }) {
  const client = useQueryClient();
  const { hasPermission } = useAuth();
  const query = useQuery({ queryKey: ['properties', propertyId], queryFn: async () => {
    const response = await api.get(`/v1/properties/${propertyId}`);
    return response.data;
  } });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const property = query.data?.data ?? query.data;
  const visible = property?.showOnWebsite !== false;
  async function toggle() {
    setSaving(true); setError('');
    try {
      await api.put(`/v1/properties/${propertyId}/website-visibility`, { showOnWebsite: !visible, expectedShowOnWebsite: visible });
      await client.invalidateQueries({ queryKey: ['properties'] });
    } catch (e) { setError(errorMessage(e)); }
    finally { setSaving(false); }
  }
  return <section className="mb-6 rounded-xl bg-white p-4 shadow-sm sm:p-6" aria-busy={saving}>
    <h2 className="mb-2 text-lg font-semibold text-telivity-navy">Property website visibility</h2>
    {query.isLoading ? <p role="status">Loading visibility…</p> : query.isError ? <p role="alert">Could not load property visibility. Refresh to try again.</p> : <>
      <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-3 font-medium text-telivity-navy">
        <input type="checkbox" role="switch" checked={visible} onChange={toggle}
          disabled={saving || !hasPermission('settings.manage')} aria-describedby="property-visibility-help"
          className="h-5 w-5 accent-telivity-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" />
        Show property on website
      </label>
      <p id="property-visibility-help" className="mt-2 text-sm text-telivity-slate">Turning this off hides the whole property and stops new website bookings. Individual room settings are kept, so previously hidden rooms stay hidden when you show the property again. Existing bookings and calendar sync continue. Changes save automatically.</p>
      <p role="status" className="mt-2 text-sm text-telivity-slate">{saving ? 'Saving visibility…' : visible ? 'Property shown; only rooms set to show are listed.' : 'Property and all its rooms are hidden from the website.'}</p>
    </>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </section>;
}
