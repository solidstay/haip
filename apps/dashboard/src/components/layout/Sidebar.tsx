import { useDashboardFeatures } from '../../context/DashboardFeaturesContext';
import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ConciergeBell,
  CalendarDays,
  Users,
  DoorOpen,
  Sparkles,
  Receipt,
  BadgeDollarSign,
  TrendingUp,
  Moon,
  BarChart3,
  Radio,
  Plug,
  Mail,
  MessageSquare,
  Settings,
  ShieldCheck,
  Upload,
  UsersRound,
  Briefcase,
  Banknote,
  Building2,
  Calculator,
  ReceiptText,
  ClipboardList,
  ChevronDown,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { useProperty } from '../../context/PropertyContext';
import { isBookingRequestsUiEnabled } from '../../lib/bookingRequestsFeature';

type NavItem = {
  to: string;
  icon: typeof LayoutDashboard;
  labelKey: string;
  permission?: string;
  roles?: string[];
};

type NavSection = {
  sectionKey?: string;
  items: NavItem[];
};

const NAV_SECTIONS: NavSection[] = [
  {
    items: [
      { to: '/properties', icon: Building2, labelKey: 'propertyHub.title' },
      { to: '/', icon: LayoutDashboard, labelKey: 'nav.dashboard', permission: 'dashboard.view' },
      { to: '/front-desk', icon: ConciergeBell, labelKey: 'nav.frontDesk', permission: 'frontdesk.access' },
      { to: '/booking-requests', icon: ClipboardList, labelKey: 'nav.bookingRequests', permission: 'reservations.read' },
      { to: '/reservations', icon: CalendarDays, labelKey: 'nav.reservations', permission: 'reservations.read' },
      { to: '/guests', icon: Users, labelKey: 'nav.guests', permission: 'guests.read' },
      { to: '/rooms', icon: DoorOpen, labelKey: 'nav.rooms', permission: 'rooms.read' },
      { to: '/housekeeping', icon: Sparkles, labelKey: 'nav.housekeeping', permission: 'housekeeping.read' },
      { to: '/folios', icon: Receipt, labelKey: 'nav.foliosBilling', permission: 'folios.read' },
    ],
  },
  {
    sectionKey: 'nav.backOffice',
    items: [
      { to: '/groups', icon: UsersRound, labelKey: 'nav.groups', permission: 'groups.read' },
      { to: '/commercial', icon: Briefcase, labelKey: 'nav.commercial', permission: 'commercial.read' },
      { to: '/cashier', icon: Banknote, labelKey: 'nav.cashier', permission: 'cashier.access' },
      { to: '/house-accounts', icon: Building2, labelKey: 'nav.houseAccounts', permission: 'houseaccounts.read' },
      { to: '/accounting', icon: Calculator, labelKey: 'nav.accounting', permission: 'accounting.view' },
      { to: '/tax', icon: ReceiptText, labelKey: 'nav.tax', permission: 'tax.manage' },
    ],
  },
  {
    items: [
      { to: '/rate-plans', icon: BadgeDollarSign, labelKey: 'nav.ratePlans', permission: 'rateplans.read' },
      { to: '/revenue', icon: TrendingUp, labelKey: 'nav.revenueManagement', permission: 'revenue.manage' },
      { to: '/night-audit', icon: Moon, labelKey: 'nav.nightAudit', permission: 'nightaudit.run' },
      { to: '/reports', icon: BarChart3, labelKey: 'nav.reports', permission: 'reports.view' },
      { to: '/channels', icon: Radio, labelKey: 'nav.channels', permission: 'channels.manage' },
      { to: '/communications', icon: Mail, labelKey: 'nav.communications', permission: 'communications.manage' },
      { to: '/reviews', icon: MessageSquare, labelKey: 'nav.reviews', permission: 'reviews.manage' },
    ],
  },
];

const SETTINGS_ITEM: NavItem = { to: '/settings', icon: Settings, labelKey: 'nav.propertySettings', permission: 'settings.manage' };
const SETTINGS_CHILDREN: NavItem[] = [
  { to: '/settings/users', icon: Users, labelKey: 'settings.propertyUsers', permission: 'admin.users.manage' },
  { to: '/settings/roles', icon: ShieldCheck, labelKey: 'settings.propertyRoles', permission: 'admin.users.manage' },
  { to: '/settings/booking-engine', icon: Settings, labelKey: 'settings.tabs.bookingEngine', permission: 'settings.manage' },
  { to: '/settings/webhooks', icon: Plug, labelKey: 'settings.tabs.webhooks', permission: 'settings.manage' },
  { to: '/integrations', icon: Plug, labelKey: 'nav.integrations', permission: 'settings.manage' },
  { to: '/import', icon: Upload, labelKey: 'nav.import', permission: 'settings.manage' },
];

interface SidebarProps {
  mobileOpen: boolean;
  onClose: () => void;
}

function isItemVisible(
  item: NavItem,
  hasPermission: (key: string) => boolean,
  hasRole: (...roles: string[]) => boolean,
) {
  if (item.to === '/booking-requests' && !isBookingRequestsUiEnabled()) return false;
  if (item.permission) return hasPermission(item.permission);
  if (item.roles) return hasRole(...item.roles);
  return true;
}

export default function Sidebar({ mobileOpen, onClose }: SidebarProps) {
  const { hasRole, hasPermission } = useAuth();
  const { hasFeature, showLink } = useDashboardFeatures();
  const { t } = useTranslation();
  const { propertyId, isPortfolioMode, properties } = useProperty();
  const { pathname } = useLocation();
  const isSettingsGroupActive = pathname === '/settings' || pathname.startsWith('/settings/') || pathname === '/integrations' || pathname === '/import';
  const [settingsExpanded, setSettingsExpanded] = useState(isSettingsGroupActive);

  useEffect(() => {
    if (isSettingsGroupActive) setSettingsExpanded(true);
  }, [isSettingsGroupActive]);

  const scopedTo = (to: string) => propertyId
    ? `${to}${to.includes('?') ? '&' : '?'}propertyId=${encodeURIComponent(propertyId)}`
    : to;
  const settingsVisible = !isPortfolioMode && isItemVisible(SETTINGS_ITEM, hasPermission, hasRole) && showLink(SETTINGS_ITEM.to);
  const settingsChildren = isPortfolioMode ? [] : SETTINGS_CHILDREN.filter((item) => isItemVisible(item, hasPermission, hasRole) && showLink(item.to));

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

  const visibleSections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => isItemVisible(item, hasPermission, hasRole) && showLink(item.to) && (item.to !== '/' || hasFeature('analytics'))),
  })).filter((section) => section.items.length > 0);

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
          {(settingsVisible || settingsChildren.length > 0) && (
            <div className="mt-1">
              <div className={`flex items-center ${isSettingsGroupActive ? 'bg-telivity-teal/15 text-telivity-teal border-r-3 border-telivity-teal' : 'text-white/70 hover:text-white hover:bg-white/5'}`}>
                {settingsVisible ? (
                  <Link
                    to={scopedTo(SETTINGS_ITEM.to)}
                    onClick={() => { setSettingsExpanded(true); onClose(); }}
                    aria-current={pathname === '/settings' ? 'page' : undefined}
                    className="flex flex-1 items-center gap-3 px-6 py-2.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white"
                  >
                    <Settings size={18} aria-hidden="true" />
                    {t(SETTINGS_ITEM.labelKey)}
                  </Link>
                ) : (
                  <span className="flex flex-1 items-center gap-3 px-6 py-2.5 text-sm font-medium">
                    <Settings size={18} aria-hidden="true" />
                    {t(SETTINGS_ITEM.labelKey)}
                  </span>
                )}
                {settingsChildren.length > 0 && (
                  <button
                    type="button"
                    aria-label={t(SETTINGS_ITEM.labelKey)}
                    aria-expanded={settingsExpanded}
                    aria-controls="settings-subnav"
                    onClick={() => setSettingsExpanded((expanded) => !expanded)}
                    className="mr-3 rounded p-2 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${settingsExpanded ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </div>
              {settingsChildren.length > 0 && (
                <ul id="settings-subnav" hidden={!settingsExpanded} className="ml-9 border-l border-white/20 py-1">
                  {settingsChildren.map(({ to, icon: Icon, labelKey }) => {
                    const active = pathname === to || pathname.startsWith(`${to}/`);
                    return (
                      <li key={to}>
                        <Link
                          to={scopedTo(to)}
                          onClick={onClose}
                          aria-current={active ? 'page' : undefined}
                          className={`flex items-center gap-2 px-4 py-2 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white ${active ? 'font-semibold text-telivity-teal' : 'text-white/70 hover:bg-white/5 hover:text-white'}`}
                        >
                          <Icon size={15} aria-hidden="true" />
                          {t(labelKey)}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </nav>

        <div className="px-6 py-4 border-t border-white/10 text-xs text-telivity-mid-grey">
          v0.1.0
        </div>
      </aside>
    </>
  );
}
