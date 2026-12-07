import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../property/PropertyEditor';

export default function WebsiteVisibilityEditor({ propertyId, listing, shared }: {
  propertyId: string; listing: { id: string; showOnWebsite?: boolean }; shared: boolean;
}) {
  const client = useQueryClient();
  const { hasPermission } = useAuth();
  const visible = listing.showOnWebsite !== false;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  async function toggle() {
    setSaving(true); setError(''); setSaved('');
    try {
      await api.put(`/v1/rooms/types/${listing.id}/website-visibility`, {
        showOnWebsite: !visible, expectedShowOnWebsite: visible,
      }, { params: { propertyId } });
      await client.invalidateQueries({ queryKey: ['rooms'] });
      setSaved(visible ? 'Hidden from the website.' : 'Shown on the website.');
    } catch (e) { setError(errorMessage(e)); }
    finally { setSaving(false); }
  }
  return <div className="mb-6 rounded-xl bg-white p-4 shadow-sm sm:p-6" aria-busy={saving}>
    <h2 className="mb-2 text-lg font-semibold text-telivity-navy">Website visibility</h2>
    <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-3 font-medium text-telivity-navy">
      <input type="checkbox" role="switch" checked={visible} disabled={saving || !hasPermission('ops.manage')}
        onChange={toggle} aria-describedby="website-visibility-help"
        className="h-5 w-5 accent-telivity-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-telivity-teal" />
      Show on website
    </label>
    <p id="website-visibility-help" className="mt-2 text-sm text-telivity-slate">Turning this off hides the listing and stops new website bookings. Existing bookings, photos and calendar sync are kept. Changes save automatically.</p>
    {shared && <p className="mt-2 text-sm text-amber-900">This setting applies to all rooms sharing this listing.</p>}
    {!hasPermission('ops.manage') && <p className="mt-2 text-sm text-telivity-slate">You need room management permission to change this setting.</p>}
    <p role="status" className="mt-2 text-sm text-telivity-slate">{saving ? 'Saving visibility…' : saved || (visible ? 'Shown on website' : 'Hidden from website')}</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </div>;
}
