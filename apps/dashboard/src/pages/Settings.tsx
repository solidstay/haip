import PricingConnection, { usePricingAccess } from './PricingConnection';
import { Link, useLocation, useSearchParams, Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Settings as SettingsIcon } from 'lucide-react';
import { api } from '../lib/api';
import { useProperty } from '../context/PropertyContext';
import { useAuth } from '../context/AuthContext';
import { useDashboardFeatures } from '../context/DashboardFeaturesContext';
import UserSettings from '../components/admin/UserSettings';
import RolesSettings from '../components/admin/RolesSettings';
import BookingEngineSettings from '../components/admin/BookingEngineSettings';
import { useTranslation } from 'react-i18next';

type Section = 'users' | 'roles' | 'webhooks' | 'booking-engine';
const SECTIONS: Section[] = ['users', 'roles', 'webhooks', 'booking-engine'];

export default function Settings() {
  const { t } = useTranslation();
  const { propertyId, properties, propertiesLoading, propertiesError } = useProperty();
  const { hasRole, hasPermission } = useAuth();
  const { showLink } = useDashboardFeatures();
  const pricing = usePricingAccess();
  const { pathname } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const pathSection = pathname.split('/')[2];
  const legacySection = searchParams.get('tab');
  const scope = propertyId ?? 'portfolio';
  const scoped = (path: string) => `${path}?propertyId=${encodeURIComponent(scope)}`;
  const canManageRoles = hasRole('admin') || hasPermission('admin.roles.manage');
  const canManageUsers = hasRole('admin') || hasPermission('admin.users.manage');
  const canManageProperty = hasRole('admin') || hasPermission('settings.manage');

  if (pathSection === 'integrations') {
    if (pricing.isPending && hasRole('admin')) return <p role="status">Loading integrations…</p>;
    if (!pricing.data?.available) return <p role="alert">Pricing settings are unavailable for this account.</p>;
    if (pathname === '/settings/integrations/pricing') return <PricingConnection />;
    return <section><h1 className="mb-5 text-2xl font-semibold text-telivity-navy">Integrations</h1>
      <SettingsGroup title="Pricing" items={[{title: pricing.data.provider || 'Pricing account', description: 'Manage listing matches and automatic price checks.', to: scoped('/settings/integrations/pricing')}]} />
    </section>;
  }
  if (!pathSection && legacySection === 'property') return <Navigate to={scoped('/properties')} replace />;
  if (!pathSection && SECTIONS.includes(legacySection as Section)) return <Navigate to={scoped(`/settings/${legacySection}`)} replace />;
  if (!pathSection) {
    const general = [
      pricing.data?.available && {title: 'Integrations', description: 'Manage pricing connections across properties.', to: scoped('/settings/integrations')},
      hasRole('admin') && { title: t('settings.staffAccess'), description: t('settings.staffAccessDescription'), to: '/admin/staff' },
      canManageRoles && { title: t('settings.tabs.roles'), description: t('settings.rolesDescription'), to: scoped('/settings/roles') },
      hasRole('admin') && { title: t('adminFeatures.title'), description: t('settings.featureControlsDescription'), to: '/admin/features' },
    ].filter(Boolean) as { title: string; description: string; to: string }[];
    const perProperty = [
      canManageProperty && { title: t('settings.propertyDetails'), description: t('settings.propertyDetailsDescription'), to: scoped('/properties') },
      canManageProperty && { title: t('settings.tabs.bookingEngine'), description: t('settings.bookingEngineDescription'), to: scoped('/settings/booking-engine') },
      canManageUsers && { title: t('settings.propertyUsers'), description: t('settings.propertyUsersDescription'), to: scoped('/settings/users') },
      canManageProperty && showLink('/settings/webhooks') && { title: t('settings.tabs.webhooks'), description: t('settings.webhooksDescription'), to: scoped('/settings/webhooks') },
      canManageProperty && showLink('/integrations') && { title: pricing.data?.available ? 'Property integrations' : t('nav.integrations'), description: t('settings.integrationsDescription'), to: scoped('/integrations') },
      canManageProperty && showLink('/import') && { title: t('nav.import'), description: t('settings.importDescription'), to: scoped('/import') },
    ].filter(Boolean) as { title: string; description: string; to: string }[];
    return <section>
      <div className="mb-6 flex items-start gap-3"><SettingsIcon size={24} className="mt-0.5 text-telivity-teal" aria-hidden="true" /><div><h1 className="text-2xl font-semibold text-telivity-navy">{t('settings.title')}</h1><p className="mt-1 text-sm text-telivity-slate">{t('settings.homeIntro')}</p></div></div>
      {general.length > 0 && <SettingsGroup title={t('settings.generalSettings')} items={general} />}
      {perProperty.length > 0 && <SettingsGroup title={t('settings.propertySetup')} items={perProperty} />}
      {!general.length && !perProperty.length && <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-telivity-slate">{t('settings.noAccess')}</p>}
    </section>;
  }
  if (!SECTIONS.includes(pathSection as Section)) return <Navigate to={scoped('/settings')} replace />;
  const section = pathSection as Section;
  const allowed = section === 'roles' ? canManageRoles : section === 'users' ? canManageUsers : canManageProperty;
  if (!allowed) return <p role="alert" className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-telivity-slate">{t('settings.noAccess')}</p>;
  const requestedId = searchParams.get('managePropertyId');
  const selectedProperty = properties.find(property => property.id === requestedId)
    ?? properties.find(property => property.id === propertyId);
  const managedPropertyId = selectedProperty?.id ?? null;
  const propertyName = selectedProperty?.name ?? t('settings.selectedProperty');
  const sectionName = section === 'users' ? t('settings.propertyUsers')
    : section === 'roles' ? t('settings.tabs.roles')
      : t(`settings.tabs.${section === 'booking-engine' ? 'bookingEngine' : section}`);
  return <section>
    <div className="mb-2 flex items-center gap-3">
      <SettingsIcon size={24} className="text-telivity-teal" aria-hidden="true" />
      <h1 className="text-2xl font-semibold text-telivity-navy">{sectionName}</h1>
    </div>
    <p className="mb-6 text-sm leading-6 text-telivity-slate">
      {!managedPropertyId ? t('settings.choosePropertyPrompt')
        : section === 'users' ? t('settings.usersScope', { property: propertyName })
          : section === 'roles' ? t('settings.rolesScope', { property: propertyName })
            : t('settings.propertyScope', { property: propertyName })}
      {hasRole('admin') && (section === 'users' || section === 'roles') && <>{' '}<Link to="/admin/staff" className="font-medium text-telivity-teal underline-offset-2 hover:underline">{t('settings.manageStaffAccess')}</Link></>}
    </p>
    {propertiesLoading ? <p role="status" className="text-sm text-telivity-slate">{t('propertyScope.loading')}</p>
      : propertiesError ? <p role="alert" className="text-sm text-telivity-slate">{t('propertyScope.loadFailed')}</p>
        : <><div className="mb-6 max-w-sm">
          <label htmlFor="manage-property" className="mb-1.5 block text-sm font-medium text-telivity-navy">{t('settings.propertyToManage')}</label>
          <select id="manage-property" className="min-h-[44px] w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-telivity-navy focus:outline-none focus:ring-2 focus:ring-telivity-teal/40"
            value={managedPropertyId ?? ''} onChange={event => {
              if (!window.dispatchEvent(new CustomEvent('haip:before-property-change', { cancelable: true, detail: { propertyId: event.target.value } }))) {
                event.currentTarget.value = managedPropertyId ?? '';
                return;
              }
              const next = new URLSearchParams(searchParams);
              if (event.target.value) next.set('managePropertyId', event.target.value); else next.delete('managePropertyId');
              setSearchParams(next);
            }}>
            <option value="">{t('settings.selectProperty')}</option>
            {properties.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
          </select>
        </div>
        {managedPropertyId ? <>
          {section === 'users' && <UserSettings key={managedPropertyId} propertyId={managedPropertyId} />}
          {section === 'roles' && <RolesSettings key={managedPropertyId} propertyId={managedPropertyId} />}
          {section === 'webhooks' && <WebhookSettings propertyId={managedPropertyId} />}
          {section === 'booking-engine' && <BookingEngineSettings key={managedPropertyId} propertyId={managedPropertyId} />}
        </> : <p role="status" className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-telivity-slate">{t('settings.noPropertySelected')}</p>}</>}
  </section>;
}

function SettingsGroup({ title, items }: { title: string; items: { title: string; description: string; to: string }[] }) {
  return <section className="mb-7" aria-label={title}>
    <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-telivity-slate">{title}</h2>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {items.map(item => <Link key={item.to} to={item.to} className="group flex min-h-[104px] items-start justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4 transition-colors hover:border-telivity-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-telivity-teal">
        <span><span className="block text-sm font-semibold text-telivity-navy">{item.title}</span><span className="mt-1 block text-sm leading-5 text-telivity-slate">{item.description}</span></span>
        <ArrowUpRight size={17} className="shrink-0 text-telivity-slate group-hover:text-telivity-teal" aria-hidden="true" />
      </Link>)}
    </div>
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

