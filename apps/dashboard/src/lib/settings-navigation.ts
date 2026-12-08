import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useDashboardFeatures } from '../context/DashboardFeaturesContext';
import { useProperty } from '../context/PropertyContext';
import { usePricingAccess } from '../pages/PricingConnection';
import { withPropertyScope } from './dashboard-navigation';

type SettingsItem = { title: string; description: string; to: string };

export function useSettingsNavigation(enabled = true) {
  const { t } = useTranslation();
  const { hasRole, hasPermission } = useAuth();
  const { showLink } = useDashboardFeatures();
  const { propertyId } = useProperty();
  const pricing = usePricingAccess(enabled);
  const scoped = (path: string) => withPropertyScope(path, propertyId ?? 'portfolio');
  const canManageRoles = hasRole('admin') || hasPermission('admin.roles.manage');
  const canManageUsers = hasRole('admin') || hasPermission('admin.users.manage');
  const canManageProperty = hasRole('admin') || hasPermission('settings.manage');

  const general = [
    pricing.data?.available && {title: 'Integrations', description: 'Manage pricing connections across properties.', to: scoped('/settings/integrations')},
    hasRole('admin') && { title: t('settings.staffAccess'), description: t('settings.staffAccessDescription'), to: scoped('/admin/staff') },
    canManageRoles && { title: t('settings.tabs.roles'), description: t('settings.rolesDescription'), to: scoped('/settings/roles') },
    hasRole('admin') && { title: t('adminFeatures.title'), description: t('settings.featureControlsDescription'), to: scoped('/admin/features') },
  ].filter((item): item is SettingsItem => Boolean(item));
  const perProperty = [
    canManageProperty && { title: t('settings.tabs.bookingEngine'), description: t('settings.bookingEngineDescription'), to: scoped('/settings/booking-engine') },
    !hasRole('admin') && canManageUsers && { title: t('settings.propertyUsers'), description: t('settings.propertyUsersDescription'), to: scoped('/settings/users') },
    canManageProperty && showLink('/settings/webhooks') && { title: t('settings.tabs.webhooks'), description: t('settings.webhooksDescription'), to: scoped('/settings/webhooks') },
    canManageProperty && showLink('/integrations') && { title: pricing.data?.available ? 'Property integrations' : t('nav.integrations'), description: t('settings.integrationsDescription'), to: scoped('/integrations') },
    canManageProperty && showLink('/import') && { title: t('nav.import'), description: t('settings.importDescription'), to: scoped('/import') },
  ].filter((item): item is SettingsItem => Boolean(item));
  return { general, perProperty, canManageRoles, canManageUsers, canManageProperty, pricing, scoped };
}
