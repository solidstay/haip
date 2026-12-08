import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { useProperty } from '../../context/PropertyContext';
import { websiteApiUrl } from '../../lib/website';
import AppLayout from './AppLayout';

export default function AdminLayout({ children }: { children: ReactNode }) {
  const { hasRole } = useAuth();
  const { propertyId } = useProperty();
  const { pathname } = useLocation();
  const { t } = useTranslation();
  if (!hasRole('admin')) return <Navigate to="/properties" replace />;
  const scope = '?propertyId=' + encodeURIComponent(propertyId ?? 'portfolio');
  const linkStyle = 'inline-flex min-h-11 items-center text-sm font-medium text-telivity-teal underline underline-offset-2';
  return <AppLayout><div className="w-full max-w-5xl">
    {children}
    {pathname === '/admin/staff' && <div className="mt-6 border-t border-gray-200 pt-2">
      <Link to={'/settings/users' + scope} className={linkStyle}>{t('settings.propertyUsers')}</Link>
      <p className="text-sm text-telivity-slate">{t('settings.propertyUsersDescription')}</p>
    </div>}
    {pathname === '/admin/features' && websiteApiUrl() && <nav aria-label={t('websitePages.title', { defaultValue: 'Website pages' })} className="mt-6 flex flex-wrap gap-x-6 border-t border-gray-200 pt-2">
      <Link to={'/admin/website/pages' + scope} className={linkStyle}>{t('websitePages.title', { defaultValue: 'Website pages' })}</Link>
      <Link to={'/admin/website/legal' + scope} className={linkStyle}>{t('legalNotices.title', { defaultValue: 'Legal notices' })}</Link>
    </nav>}
  </div></AppLayout>;
}
