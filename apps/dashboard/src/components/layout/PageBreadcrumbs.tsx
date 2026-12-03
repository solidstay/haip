import { Link, useLocation } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useProperty } from '../../context/PropertyContext';

const sections: Record<string, string> = {
  properties: 'Properties', 'front-desk': 'Front desk', 'booking-requests': 'Booking requests',
  reservations: 'Reservations', guests: 'Guests', rooms: 'Rooms', housekeeping: 'Housekeeping',
  folios: 'Folios & billing', groups: 'Groups', commercial: 'Commercial', cashier: 'Cashier',
  'house-accounts': 'House accounts', accounting: 'Accounting', tax: 'Tax',
  'rate-plans': 'Rate plans', revenue: 'Revenue management', 'night-audit': 'Night audit',
  reports: 'Reports', channels: 'Channels', integrations: 'Integrations',
  communications: 'Communications', reviews: 'Reviews', settings: 'Property settings', import: 'Data import',
};

const details: Record<string, string> = {
  new: 'Add property', calendar: 'Calendar', users: 'Property users', roles: 'Property roles',
  'booking-engine': 'Booking engine', webhooks: 'Webhooks', ical: 'iCal calendars',
};

export default function PageBreadcrumbs() {
  const { pathname } = useLocation();
  const { propertyId, isPortfolioMode, properties } = useProperty();
  const segments = pathname.split('/').filter(Boolean);
  if (!segments.length) return null;

  const scope = propertyId ?? 'portfolio';
  const active = properties.find(property => property.id === propertyId);
  const section = segments[0];
  const sectionLabel = sections[section] ?? 'Workspace';
  const sectionHref = `/${section}?propertyId=${encodeURIComponent(scope)}`;
  const last = segments.at(-1)!;
  const property = section === 'properties' && segments.length === 2
    ? properties.find(item => item.id === last) : null;
  const leafLabel = property?.name ?? details[last] ?? (segments.length > 1 ? 'Details' : sectionLabel);

  return (
    <nav aria-label="Breadcrumb" className="mb-3 text-xs text-telivity-slate sm:text-sm">
      <ol className="flex flex-wrap items-center gap-1.5">
        <li><Link to="/properties?propertyId=portfolio" className="hover:text-telivity-teal hover:underline">All properties</Link></li>
        <li aria-hidden="true"><ChevronRight size={14} /></li>
        {!isPortfolioMode && active && <>
          <li><Link to={`/properties/${encodeURIComponent(active.id)}?propertyId=${encodeURIComponent(active.id)}`} className="hover:text-telivity-teal hover:underline">{active.name}</Link></li>
          <li aria-hidden="true"><ChevronRight size={14} /></li>
        </>}
        {segments.length > 1 ? <>
          <li><Link to={sectionHref} className="hover:text-telivity-teal hover:underline">{sectionLabel}</Link></li>
          <li aria-hidden="true"><ChevronRight size={14} /></li>
          <li aria-current="page" className="font-medium text-telivity-navy">{leafLabel}</li>
        </> : <li aria-current="page" className="font-medium text-telivity-navy">{sectionLabel}</li>}
      </ol>
    </nav>
  );
}
