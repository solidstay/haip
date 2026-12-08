import {
  LayoutDashboard,
  ConciergeBell,
  CalendarDays,
  RefreshCw,
  Users,
  DoorOpen,
  Sparkles,
  Receipt,
  BadgeDollarSign,
  TrendingUp,
  Moon,
  BarChart3,
  Radio,
  Mail,
  MessageSquare,
  UsersRound,
  Briefcase,
  Banknote,
  Building2,
  Calculator,
  ReceiptText,
  ClipboardList,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDashboardFeatures } from '../context/DashboardFeaturesContext';
import { isBookingRequestsUiEnabled } from './bookingRequestsFeature';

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
      { to: '/calendar-sync', icon: RefreshCw, labelKey: 'ical.title', roles: ['admin', 'revenue_manager'] },
      { to: '/revenue', icon: TrendingUp, labelKey: 'nav.revenueManagement', permission: 'revenue.manage' },
      { to: '/night-audit', icon: Moon, labelKey: 'nav.nightAudit', permission: 'nightaudit.run' },
      { to: '/reports', icon: BarChart3, labelKey: 'nav.reports', permission: 'reports.view' },
      { to: '/channels', icon: Radio, labelKey: 'nav.channels', permission: 'channels.manage' },
      { to: '/communications', icon: Mail, labelKey: 'nav.communications', permission: 'communications.manage' },
      { to: '/reviews', icon: MessageSquare, labelKey: 'nav.reviews', permission: 'reviews.manage' },
    ],
  },
];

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

export function useDashboardNavigation() {
  const { hasRole, hasPermission } = useAuth();
  const { hasFeature, showLink } = useDashboardFeatures();
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => isItemVisible(item, hasPermission, hasRole) && showLink(item.to) && (item.to !== '/' || hasFeature('analytics'))),
  })).filter((section) => section.items.length > 0);
}

export function withPropertyScope(path: string, propertyId: string | null) {
  return propertyId
    ? `${path}${path.includes('?') ? '&' : '?'}propertyId=${encodeURIComponent(propertyId)}`
    : path;
}
