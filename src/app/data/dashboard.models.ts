import { AlertSeverity, AlertType, LatLng } from './dop.models';

/** The period of the dashboard (tender 2.5 E(4)). */
export type DashPeriod = 'today' | '7d' | '30d' | 'custom';
export interface KpiQuery {
  period: DashPeriod;
  from?: string;
  to?: string;
}

export interface FleetSummary {
  total: number;
  active: number;
  inactive: number;
  onTrip: number;
  offTrip: number;
  utilizationPct: number;
}

export interface DashSeriesPoint {
  label: string;
  value: number;
}

export interface DashDriver {
  name: string;
  score: number;
  speeding: number;
  harsh: number;
  idlingMin: number;
}

export interface DashDeviceRow {
  regNo: string;
  uptimePct: number;
  silentMin: number;
}

export interface DashMaintRow {
  regNo: string;
  what: string;
  due: string;
  overdueDays: number;
}

/** Everything the Overview draws. The server computes it; the browser only draws. */
export interface KpiSet {
  period: DashPeriod;
  periodLabel: string;
  fleet: FleetSummary;
  fleetUtilization: { pct: number; used: number; total: number };
  /** Share of the rated payload used on trips that have load data (India Post IT 2.0). */
  capacityUse: { pct: number; trips: number };
  onTime: { pct: number; trips: number; series: DashSeriesPoint[] };
  deviations: { count: number; pct: number; trips: number; byRoute: DashSeriesPoint[] };
  delay: { avgMin: number; series: DashSeriesPoint[] };
  stoppage: { count: number; totalMin: number; rows: { regNo: string; stops: number; totalMin: number }[] };
  alerts: { total: number; byType: DashSeriesPoint[]; bySeverity: Record<AlertSeverity, number> };
  deviceUptime: { avgPct: number; rows: DashDeviceRow[] };
  /** No fuel sensor on the ATL-440: always unavailable. */
  fuel: { available: false; reason: string };
  safety: { avgScore: number; drivers: DashDriver[] };
  maintenance: { due: number; overdue: number; rows: DashMaintRow[]; source: string };
}

// ---- heat-maps --------------------------------------------------------------------------------------

export type HeatColumns = 'day' | 'hour';
export interface DelayHeatQuery {
  columns: HeatColumns;
  days: number;
  from?: string;
  to?: string;
}
export interface DelayCell {
  trips: number;
  late: number;
  avgDelayMin: number;
}
export interface DelayHeatmap {
  columns: string[];
  rows: { routeId: string; routeName: string; cells: DelayCell[] }[];
  lateMin: number;
}

export type ViolationDim = 'zone' | 'vehicle' | 'route';
export const VIOLATION_TYPES = [
  'Over-speed',
  'Harsh driving',
  'Route deviation',
  'Long stoppage',
  'Night driving',
  'Continuous driving',
  'Tamper / power cut / SOS',
] as const;
export interface ViolationQuery {
  dim: ViolationDim;
  days: number;
  from?: string;
  to?: string;
}
export interface ViolationHeatmap {
  types: string[];
  /** Sorted by total, highest first. */
  rows: { key: string; counts: number[]; total: number }[];
}

// ---- zones ------------------------------------------------------------------------------------------

export type ZoneType = 'hub' | 'restricted' | 'toll' | 'checkpoint';
export interface ZoneInfo {
  id: string;
  name: string;
  type: ZoneType;
  shape: 'circle' | 'polygon';
  circle: string;
  centre: LatLng;
  radiusM: number | null;
  polygon: LatLng[] | null;
  insideNow: number;
}
export type ZoneEventKind = 'entered' | 'left' | 'delayed' | 'unauthorised';
export interface ZoneEvent {
  id: string;
  at: number;
  zoneId: string;
  zoneName: string;
  circle: string;
  regNo: string;
  kind: ZoneEventKind;
  severity: AlertSeverity | 'info';
  authorised: boolean;
  dwellMin: number | null;
  plannedDwellMin: number | null;
}
export interface SkippedCheckpoint {
  tripId: string;
  regNo: string;
  routeName: string;
  checkpoint: string;
  plannedAt: number;
}
export interface TouchpointRow {
  routeName: string;
  touchpoint: string;
  kind: 'toll' | 'checkpoint';
  plannedAt: number;
  actualAt: number | null;
  onRoute: boolean;
}
export interface ZoneMonitor {
  now: number;
  zones: ZoneInfo[];
  vehicles: { regNo: string; position: LatLng; status: string; heading?: number }[];
  events: ZoneEvent[];
  skipped: SkippedCheckpoint[];
  touchpoints: TouchpointRow[];
}

export type { AlertType };

// ---- the customised layout ---------------------------------------------------------------------------

export const WIDGET_IDS = [
  'fleetUtilization',
  'capacityUse',
  'onTime',
  'deviations',
  'delay',
  'stoppage',
  'alerts',
  'deviceUptime',
  'fuel',
  'safety',
  'maintenance',
] as const;
export type WidgetId = (typeof WIDGET_IDS)[number];
export interface WidgetLayout {
  id: WidgetId;
  hidden: boolean;
}
