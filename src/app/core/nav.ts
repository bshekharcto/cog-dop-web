import {
  Activity,
  BellRing,
  ChartColumn,
  LayoutDashboard,
  LucideIconData,
  Map,
  Radio,
  Route,
  ScrollText,
  SlidersHorizontal,
  UserCheck,
  Users,
} from 'lucide-angular';

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIconData;
}

export interface NavGroup {
  title?: string;
  items: NavItem[];
}

/** One place for the menu. The route table in app.routes.ts uses the same paths. */
export const NAV: NavGroup[] = [
  {
    items: [
      { path: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { path: 'control-room', label: 'Control Room', icon: Map },
      { path: 'live-packets', label: 'Live packets', icon: Radio },
      { path: 'trips', label: 'Hub & Trips', icon: Route },
      { path: 'alerts', label: 'Alerts & Incidents', icon: BellRing },
      { path: 'devices', label: 'Device Health', icon: Activity },
      { path: 'reports', label: 'Reports', icon: ChartColumn },
    ],
  },
  {
    title: 'Settings',
    items: [
      { path: 'settings/access-control', label: 'Users & roles', icon: Users },
      { path: 'settings/alert-rules', label: 'Alert rules', icon: SlidersHorizontal },
      { path: 'settings/audit-log', label: 'Audit log', icon: ScrollText },
      { path: 'user-activity', label: 'User activity', icon: UserCheck },
    ],
  },
];

/** Title shown in the header for a path (first match). */
export const titleFor = (url: string): string => {
  const path = url.split('?')[0].replace(/^\//, '');
  if (path === 'help' || path.startsWith('help/')) return 'Help';
  if (path === 'settings/privacy' || path.startsWith('settings/privacy/')) return 'Privacy & consent';
  for (const g of NAV) for (const i of g.items) if (path === i.path || path.startsWith(i.path + '/')) return i.label;
  return 'India Post';
};
