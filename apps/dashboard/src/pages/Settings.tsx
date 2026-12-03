import { Link, useLocation, useSearchParams, Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Settings as SettingsIcon } from 'lucide-react';
import { api } from '../lib/api';
import { useProperty } from '../context/PropertyContext';
import { useAuth } from '../context/AuthContext';
import UserSettings from '../components/admin/UserSettings';
import RolesSettings from '../components/admin/RolesSettings';
import BookingEngineSettings from '../components/admin/BookingEngineSettings';
import { useTranslation } from 'react-i18next';

type Section = 'users' | 'roles' | 'webhooks' | 'booking-engine';
const SECTIONS: Section[] = ['users', 'roles', 'webhooks', 'booking-engine'];

export default function Settings() {
  const { t } = useTranslation();
  const { propertyId, properties } = useProperty();
  const { hasRole } = useAuth();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const pathSection = pathname.split('/')[2];
  const legacySection = searchParams.get('tab');
  const section = SECTIONS.includes(pathSection as Section) ? pathSection as Section
    : SECTIONS.includes(legacySection as Section) ? legacySection as Section
      : 'booking-engine';
  if (!propertyId || propertyId === 'portfolio') {
    return <p className="p-6 text-sm text-telivity-slate">{t('settings.selectProperty')}</p>;
  }
  if (!pathSection && legacySection === 'property') return <Navigate to={`/properties/${encodeURIComponent(propertyId)}?propertyId=${encodeURIComponent(propertyId)}`} replace />;
  if (!pathSection) return <Navigate to={`/settings/${section}?propertyId=${encodeURIComponent(propertyId)}`} replace />;
  if (!SECTIONS.includes(pathSection as Section)) return <Navigate to={`/settings/booking-engine?propertyId=${encodeURIComponent(propertyId)}`} replace />;
  const propertyName = properties.find(property => property.id === propertyId)?.name ?? t('settings.selectedProperty');
  const sectionName = section === 'users' ? t('settings.propertyUsers')
    : section === 'roles' ? t('settings.propertyRoles')
      : t(`settings.tabs.${section === 'booking-engine' ? 'bookingEngine' : section}`);
  return <section>
    <nav aria-label="Breadcrumb" className="mb-4 text-sm text-telivity-slate">
      <ol className="flex flex-wrap items-center gap-2">
        <li><Link to="/properties?propertyId=portfolio" className="hover:underline">{t('header.allProperties', { defaultValue: 'All Properties' })}</Link></li>
        <li aria-hidden="true">/</li>
        <li><Link to={`/properties/${encodeURIComponent(propertyId)}?propertyId=portfolio`} className="hover:underline">{propertyName}</Link></li>
        <li aria-hidden="true">/</li>
        <li aria-current="page" className="font-medium text-telivity-navy">{sectionName}</li>
      </ol>
    </nav>
    <div className="mb-2 flex items-center gap-3">
      <SettingsIcon size={24} className="text-telivity-teal" aria-hidden="true" />
      <h1 className="text-2xl font-semibold text-telivity-navy">{sectionName}</h1>
    </div>
    <p className="mb-6 text-sm leading-6 text-telivity-slate">
      {section === 'users' ? t('settings.usersScope', { property: propertyName })
        : section === 'roles' ? t('settings.rolesScope', { property: propertyName })
          : t('settings.propertyScope', { property: propertyName })}
      {hasRole('admin') && (section === 'users' || section === 'roles') && <>{' '}<Link to="/admin/staff" className="font-medium text-telivity-teal underline-offset-2 hover:underline">{t('settings.manageStaffAccess')}</Link></>}
    </p>
    {section === 'users' && <UserSettings propertyId={propertyId} />}
    {section === 'roles' && <RolesSettings propertyId={propertyId} />}
    {section === 'webhooks' && <WebhookSettings propertyId={propertyId} />}
    {section === 'booking-engine' && <BookingEngineSettings propertyId={propertyId} />}
  </section>;
}

function WebhookSettings({ propertyId }: { propertyId: string }) {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ['connect', 'subscriptions', propertyId],
    queryFn: () => api.get('/v1/connect/subscriptions', { params: { propertyId } }).then((r) => r.data),
    enabled: !!propertyId,
  });

  const subs = data?.data ?? data ?? [];

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden">
      <div className="px-5 py-3 border-b border-gray-100">
        <h2 className="text-sm font-semibold text-telivity-navy">{t('settings.agentWebhookSubscriptions')}</h2>
      </div>
      <table className="w-full">
        <thead>
          <tr className="bg-telivity-teal/5 border-b border-gray-100">
            <th className="px-4 py-3 text-left text-xs font-semibold text-telivity-slate uppercase">{t('settings.subscriber')}</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-telivity-slate uppercase">{t('settings.callbackUrl')}</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-telivity-slate uppercase">{t('settings.events')}</th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-telivity-slate uppercase">{t('settings.active')}</th>
            <th className="px-4 py-3 text-right text-xs font-semibold text-telivity-slate uppercase">{t('settings.failures')}</th>
          </tr>
        </thead>
        <tbody>
          {(subs as { id: string; subscriberId: string; subscriberName?: string; callbackUrl: string; events: string[]; isActive: boolean; failureCount: number }[]).map((s, i) => (
            <tr key={s.id} className={`border-b border-gray-50 ${i % 2 === 1 ? 'bg-gray-50/50' : ''}`}>
              <td className="px-4 py-3 text-sm font-medium text-telivity-navy">{s.subscriberName ?? s.subscriberId}</td>
              <td className="px-4 py-3 text-sm text-telivity-slate truncate max-w-[200px]">{s.callbackUrl}</td>
              <td className="px-4 py-3 text-sm text-telivity-slate">{s.events.join(', ')}</td>
              <td className="px-4 py-3">{s.isActive ? <span className="w-2 h-2 bg-telivity-dark-teal rounded-full inline-block" /> : <span className="w-2 h-2 bg-telivity-mid-grey rounded-full inline-block" />}</td>
              <td className="px-4 py-3 text-sm text-right">{s.failureCount}</td>
            </tr>
          ))}
          {subs.length === 0 && (
            <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-telivity-mid-grey">{t('settings.noWebhookSubscriptions')}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

