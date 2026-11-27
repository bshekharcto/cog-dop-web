import { WIDGET_IDS, WidgetId, WidgetLayout } from '../../../data/dashboard.models';

export interface WidgetMeta {
  title: string;
  /** What the tender asks this widget to show. */
  about: string;
  /** Screen opened from the title; null when there is no such screen. */
  link: string | null;
  /** Grid columns it takes on a wide screen (of 12). Written in full so Tailwind keeps the classes. */
  span: string;
}

export const WIDGETS: Record<WidgetId, WidgetMeta> = {
  fleetUtilization: { title: 'Fleet utilization rate', about: 'Vehicles in use against the whole fleet', link: null, span: 'lg:col-span-6' },
  capacityUse: { title: 'Vehicle utilization (capacity)', about: 'Mail carried against the rated payload', link: '/reports/capacity-use', span: 'lg:col-span-6' },
  fuel: { title: 'Fuel consumption', about: 'Total and average fuel per trip or vehicle', link: null, span: 'lg:col-span-6' },
  onTime: { title: 'On-time performance', about: 'Trips completed per the planned schedule', link: '/trips/list', span: 'lg:col-span-8' },
  alerts: { title: 'Alert frequency', about: 'Alerts by type and severity', link: '/alerts', span: 'lg:col-span-6' },
  delay: { title: 'Average delay per trip', about: 'Mean time behind the timetable', link: '/reports/delay-analysis', span: 'lg:col-span-6' },
  deviations: { title: 'Route deviation incidents', about: 'Trips that left the planned route', link: '/reports/route-deviation', span: 'lg:col-span-6' },
  stoppage: { title: 'Stoppage frequency and duration', about: 'Unplanned halts between stops', link: '/reports/stoppages', span: 'lg:col-span-6' },
  deviceUptime: { title: 'Device uptime', about: 'Share of time the devices reported data', link: '/devices', span: 'lg:col-span-6' },
  safety: { title: 'Driver behavior score', about: 'Safety score from speeding, harsh braking and idling', link: '/reports/safety-score', span: 'lg:col-span-6' },
  maintenance: { title: 'Maintenance due', about: 'Vehicles scheduled or overdue for maintenance', link: null, span: 'lg:col-span-12' },
};

export const LAYOUT_KEY = 'dop.dashboardLayout';

export function defaultLayout(): WidgetLayout[] {
  return WIDGET_IDS.map(id => ({ id, hidden: false }));
}

/** Reads the saved layout; anything unknown is dropped and new widgets are added at the end. */
export function loadLayout(): WidgetLayout[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? 'null') as WidgetLayout[] | null;
    if (!Array.isArray(raw)) return defaultLayout();
    const known = raw
      .filter(w => w && (WIDGET_IDS as readonly string[]).includes(w.id))
      .map(w => ({ id: w.id, hidden: !!w.hidden }));
    const seen = new Set(known.map(w => w.id));
    return [...known, ...WIDGET_IDS.filter(id => !seen.has(id)).map(id => ({ id, hidden: false }))];
  } catch {
    return defaultLayout();
  }
}

export function saveLayout(layout: WidgetLayout[] | null): void {
  try {
    if (layout) localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    else localStorage.removeItem(LAYOUT_KEY);
  } catch {
    /* private mode: the layout lasts until the page is reloaded */
  }
}
