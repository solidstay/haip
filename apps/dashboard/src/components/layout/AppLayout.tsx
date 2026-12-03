import { useState, useEffect, type ReactNode, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useDashboardFeatures } from '../../context/DashboardFeaturesContext';
import Sidebar from './Sidebar';
import Header from './Header';
import PageBreadcrumbs from './PageBreadcrumbs';
import { useAuth } from '../../context/AuthContext';
import { useProperty } from '../../context/PropertyContext';
import { useMyPermissions } from '../../hooks/useAdmin';

export default function AppLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { failed, reload } = useDashboardFeatures();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { authEnabled, setPermissions } = useAuth();
  const { propertyId, isPortfolioMode, properties } = useProperty();

  const permissionsPropertyId =
    isPortfolioMode ? (properties[0]?.id ?? null) : propertyId;

  const { data } = useMyPermissions(permissionsPropertyId, authEnabled);
  useEffect(() => {
    if (data?.permissions) setPermissions(data.permissions);
  }, [data, setPermissions]);

  const activeProperty = useMemo(
    () => (isPortfolioMode ? null : properties.find((p) => p.id === propertyId) ?? null),
    [isPortfolioMode, properties, propertyId],
  );

  useEffect(() => {
    const root = document.documentElement;
    if (activeProperty?.staffPrimaryColor) {
      root.style.setProperty('--staff-primary', activeProperty.staffPrimaryColor);
    } else {
      root.style.removeProperty('--staff-primary');
    }
    if (activeProperty?.staffAccentColor) {
      root.style.setProperty('--staff-accent', activeProperty.staffAccentColor);
    } else {
      root.style.removeProperty('--staff-accent');
    }
  }, [activeProperty?.staffPrimaryColor, activeProperty?.staffAccentColor]);

  return (
    <div className="min-h-screen bg-telivity-light-grey">
      <Sidebar mobileOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex min-h-screen flex-col lg:ml-60">
        <Header onMenuClick={() => setSidebarOpen(true)} />
        <main className="mx-auto flex w-full max-w-screen-2xl flex-1 flex-col p-3 sm:p-4 lg:p-6"><PageBreadcrumbs />{failed && <div role="alert" className="mb-4 rounded-lg border border-gray-300 bg-white p-4 text-sm"><p>{t('adminFeatures.loadFailed')}</p><button className="mt-2 min-h-[44px] underline" onClick={reload}>{t('adminFeatures.retry')}</button></div>}{children}</main>
      </div>
    </div>
  );
}
