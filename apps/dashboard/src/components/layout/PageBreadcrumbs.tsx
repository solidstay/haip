import { Link, useLocation } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useProperty } from '../../context/PropertyContext';
import { editorPageWidth } from './pageWidth';

type Crumb = { label: string; href?: string };

/** Show only routes whose parent page actually opens the current page. */
export default function PageBreadcrumbs() {
  const { pathname } = useLocation();
  const { propertyId, properties } = useProperty();
  const parts = pathname.split('/').filter(Boolean);
  const scope = propertyId ?? 'portfolio';
  const scoped = (path: string) => `${path}?propertyId=${encodeURIComponent(scope)}`;
  let trail: Crumb[] | null = null;

  if (pathname === '/channels/ical') return null;

  if (parts[0] === 'properties' && parts.length === 2) {
    const property = properties.find(item => item.id === parts[1]);
    if (parts[1] === 'new' || property) {
      trail = [
        { label: 'Properties', href: scoped('/properties') },
        { label: property?.name ?? 'Add property' },
      ];
    }
  } else if (parts[0] === 'settings' && parts[1] === 'integrations') {
    trail = [{label:'Settings', href:scoped('/settings')}, {label:'Integrations', ...(parts[2] ? {href:scoped('/settings/integrations')} : {})}];
    if (parts[2] === 'pricing') trail.push({label:'Pricing connection'});
  } else if (parts[0] === 'settings' && parts.length === 2 && ['roles', 'users', 'booking-engine'].includes(parts[1])) {
    const labels: Record<string, string> = { roles: 'Roles', users: 'Property users', 'booking-engine': 'Booking engine' };
    trail = [
      { label: 'Settings', href: scoped('/settings') },
      { label: labels[parts[1]] },
    ];
  } else if (parts[0] === 'rooms' && parts[1] === 'types' && parts.length === 3) {
    trail = [
      { label: 'Room types', href: scoped('/rooms/types') },
      { label: 'Room type details' },
    ];
  } else if (parts.length === 2) {
    const section = parts[0];
    const leaf = parts[1];
    const labels: Record<string, [string, string]> = {
      'booking-requests': ['Booking requests', 'Booking request'],
      guests: ['Guests', 'Guest details'],
      rooms: ['Rooms', 'Room details'],
      'rate-plans': ['Rate plans', 'Rate plan details'],
      channels: ['Channels', leaf === 'rate-parity' ? 'Rate parity' : 'Channel details'],
      reservations: ['Reservations', leaf === 'calendar' ? 'Calendar' : leaf === 'unassigned' ? 'Unassigned bookings' : 'Reservation details'],
    };
    if (section === 'rooms' && leaf === 'types') return null;
    if (section === 'rate-plans' && leaf === 'policies') return null;
    if (labels[section]) {
      trail = [
        { label: labels[section][0], href: scoped(`/${section}`) },
        { label: labels[section][1] },
      ];
    }
  }

  if (!trail) return null;
  const alignWithEditor = (parts.length === 2 && ['properties', 'rooms'].includes(parts[0]))
    || (parts[0] === 'rooms' && parts[1] === 'types' && parts.length === 3);
  return (
    <nav aria-label="Breadcrumb" className={`mb-3 text-xs text-telivity-slate sm:text-sm ${alignWithEditor ? editorPageWidth : ''}`}>
      <ol className="flex flex-wrap items-center gap-1.5">
        {trail.map((crumb, index) => <li key={`${crumb.label}-${index}`} className="flex items-center gap-1.5">
          {index > 0 && <ChevronRight size={14} aria-hidden="true" />}
          {crumb.href ? <Link to={crumb.href} className="hover:text-telivity-teal hover:underline">{crumb.label}</Link>
            : <span aria-current="page" className="font-medium text-telivity-navy">{crumb.label}</span>}
        </li>)}
      </ol>
    </nav>
  );
}
