import { Link, NavLink, useLocation } from 'react-router-dom';
import { Settings, ShieldCheck, Users, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { useProperty } from '../../context/PropertyContext';
import { useDashboardNavigation, withPropertyScope } from '../../lib/dashboard-navigation';

interface SidebarProps {
  mobileOpen: boolean;
  onClose: () => void;
}

export default function Sidebar({ mobileOpen, onClose }: SidebarProps) {
  const { hasRole, hasPermission } = useAuth();
  const { t } = useTranslation();
  const { propertyId, isPortfolioMode, properties } = useProperty();
  const { pathname } = useLocation();
  const scopedTo = (to: string) => withPropertyScope(to, propertyId);
  const settingsActive = pathname === '/settings' || pathname.startsWith('/settings/');
  const rolesVisible = hasRole('admin') || hasPermission('admin.roles.manage');

  const activeProperty = isPortfolioMode
    ? null
    : properties.find((p) => p.id === propertyId);

  const brandName = isPortfolioMode
    ? 'HAIP'
    : (activeProperty?.staffDisplayName || activeProperty?.name || 'HAIP');
  const brandLogo = !isPortfolioMode ? activeProperty?.staffLogoUrl : null;
  const tagline = isPortfolioMode
    ? t('header.allProperties', { defaultValue: 'All Properties' })
    : t('nav.tagline');

  const visibleSections = useDashboardNavigation();

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`
          w-60 bg-telivity-navy text-white flex flex-col h-screen fixed left-0 top-0 z-50
          transition-transform duration-200
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}
          lg:translate-x-0
        `}
        style={
          !isPortfolioMode && activeProperty?.staffPrimaryColor
            ? { backgroundColor: activeProperty.staffPrimaryColor }
            : undefined
        }
      >
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            {brandLogo ? (
              <img src={brandLogo} alt="" className="h-8 w-8 rounded object-cover flex-shrink-0 bg-white/10" />
            ) : null}
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-wide truncate">{brandName}</h1>
              <p className="text-xs text-white/60 mt-0.5 truncate">{tagline}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="lg:hidden p-1 rounded hover:bg-white/10 flex-shrink-0"
            aria-label={t('nav.closeMenu')}
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-3" role="navigation" aria-label={t('nav.mainNavigation')}>
          {visibleSections.map((section, sectionIdx) => (
            <div key={section.sectionKey ?? `section-${sectionIdx}`}>
              {section.sectionKey && (
                <p className="px-6 pt-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-white/40">
                  {t(section.sectionKey)}
                </p>
              )}
              {section.items.map(({ to, icon: Icon, labelKey }) => (
                <NavLink
                  key={to}
                  to={scopedTo(to)}
                  end={to === '/'}
                  onClick={onClose}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-6 py-2.5 text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-telivity-teal/15 text-telivity-teal border-r-3 border-telivity-teal'
                        : 'text-white/70 hover:text-white hover:bg-white/5'
                    }`
                  }
                >
                  <Icon size={18} aria-hidden="true" />
                  {t(labelKey)}
                </NavLink>
              ))}
            </div>
          ))}
          <div className="mt-1 border-t border-white/10 pt-2">
            <Link to={scopedTo('/settings')} onClick={onClose} aria-current={pathname === '/settings' ? 'page' : undefined}
              className={`flex min-h-[44px] items-center gap-3 px-6 py-2.5 text-sm font-medium transition-colors ${settingsActive ? 'bg-telivity-teal/15 text-telivity-teal border-r-3 border-telivity-teal' : 'text-white/70 hover:text-white hover:bg-white/5'}`}>
              <Settings size={18} aria-hidden="true" />{t('nav.settings')}
            </Link>
            {hasRole('admin') && <Link to="/admin/staff" onClick={onClose} className="flex min-h-[40px] items-center gap-2 px-6 pl-12 py-2 text-sm text-white/70 hover:bg-white/5 hover:text-white">
              <Users size={15} aria-hidden="true" />{t('settings.staffAccess')}
            </Link>}
            {rolesVisible && <Link to={scopedTo('/settings/roles')} onClick={onClose} aria-current={pathname === '/settings/roles' ? 'page' : undefined}
              className={`flex min-h-[40px] items-center gap-2 px-6 pl-12 py-2 text-sm ${pathname === '/settings/roles' ? 'font-semibold text-telivity-teal' : 'text-white/70 hover:bg-white/5 hover:text-white'}`}>
              <ShieldCheck size={15} aria-hidden="true" />{t('settings.tabs.roles')}
            </Link>}
          </div>
        </nav>

        <div className="px-6 py-4 border-t border-white/10 text-xs text-telivity-mid-grey">
          v0.1.0
        </div>
      </aside>
    </>
  );
}
