import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useDashboardFeatures } from '../context/DashboardFeaturesContext';
import { useProperty } from '../context/PropertyContext';
import { withPropertyScope } from './dashboard-navigation';

type SettingsItem = { title: string; description: string; to: string };

export function useSettingsNavigation() {
  const { t } = useTranslation();
  const { hasRole, hasPermission } = useAuth();
  const { showLink } = useDashboardFeatures();
  const { propertyId } = useProperty();
  const scoped = (path: string) => withPropertyScope(path, propertyId ?? 'portfolio');
  const canManageRoles = hasRole('admin') || hasPermission('admin.roles.manage');
  const canManageUsers = hasRole('admin') || hasPermission('admin.users.manage');
  const canManageProperty = hasRole('admin') || hasPermission('settings.manage');

  const general = [
    hasRole('admin') && { title: t('settings.staffAccess'), description: t('settings.staffAccessDescription'), to: '/admin/staff' },
    canManageRoles && { title: t('settings.tabs.roles'), description: t('settings.rolesDescription'), to: scoped('/settings/roles') },
    hasRole('admin') && { title: t('adminFeatures.title'), description: t('settings.featureControlsDescription'), to: '/admin/features' },
  ].filter((item): item is SettingsItem => Boolean(item));
  const perProperty = [
    canManageProperty && { title: t('settings.propertyDetails'), description: t('settings.propertyDetailsDescription'), to: scoped('/properties') },
    canManageProperty && { title: t('settings.tabs.bookingEngine'), description: t('settings.bookingEngineDescription'), to: scoped('/settings/booking-engine') },
    canManageUsers && { title: t('settings.propertyUsers'), description: t('settings.propertyUsersDescription'), to: scoped('/settings/users') },
    canManageProperty && showLink('/settings/webhooks') && { title: t('settings.tabs.webhooks'), description: t('settings.webhooksDescription'), to: scoped('/settings/webhooks') },
    canManageProperty && showLink('/integrations') && { title: t('nav.integrations'), description: t('settings.integrationsDescription'), to: scoped('/integrations') },
    canManageProperty && showLink('/import') && { title: t('nav.import'), description: t('settings.importDescription'), to: scoped('/import') },
  ].filter((item): item is SettingsItem => Boolean(item));
  return { general, perProperty, canManageRoles, canManageUsers, canManageProperty, scoped };
}
