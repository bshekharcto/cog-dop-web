import { ALERT_LABEL, INCIDENT_LABEL } from './dop.models';

/**
 * MIS Builder (tender 2.5 D(5), 2.4 B): a custom report template an administrator makes without
 * code. A template says: which data, which columns, which filters, how to group and measure, and
 * which chart. Only fields the system really has are offered (no load, fuel or driver-behaviour
 * data the device does not send).
 */

export type MisSource = 'trips' | 'alerts' | 'incidents' | 'halts' | 'vehicles';
export type MisChartType = 'bar' | 'line' | 'pie' | 'table';
export type MisMeasure = 'count' | 'totalKm' | 'avgDelay' | 'totalMinutes';

export interface MisFilters {
  /** Length of the period the template looks at, in days, ending today. */
  periodDays: 7 | 14 | 30;
  routeId: string;
  regNo: string;
  zone: string;
  /** Alert type or incident type code; '' = all. */
  type: string;
  /** 'critical' | 'warning'; '' = all. */
  severity: string;
}

export interface MisTemplate {
  id: string;
  name: string;
  description: string;
  source: MisSource;
  /** Field keys to show, in order (used when the rows are not grouped). */
  columns: string[];
  filters: MisFilters;
  /** Field key to group by; '' = show the rows one by one. */
  groupBy: string;
  measure: MisMeasure;
  chart: MisChartType;
  createdBy: string;
  updatedAt: number;
}

export interface MisFieldDef {
  key: string;
  label: string;
  numeric?: boolean;
  /** Can be used to group the rows. */
  group?: boolean;
}

export interface MisSourceDef {
  id: MisSource;
  label: string;
  about: string;
  fields: MisFieldDef[];
  /** The measures this source supports, and the field each one adds up. */
  measures: Partial<Record<MisMeasure, string>>;
  hasType: boolean;
  hasSeverity: boolean;
}

const f = (key: string, label: string, o: Partial<MisFieldDef> = {}): MisFieldDef => ({ key, label, ...o });

export const MIS_SOURCES: MisSourceDef[] = [
  {
    id: 'trips',
    label: 'Trips',
    about: 'Every trip that started in the period: route, vehicle, delay, kilometres.',
    fields: [
      f('day', 'Day', { group: true }),
      f('route', 'Route', { group: true }),
      f('regNo', 'Vehicle', { group: true }),
      f('driver', 'Driver', { group: true }),
      f('from', 'From'),
      f('to', 'To'),
      f('state', 'Trip state', { group: true }),
      f('delay', 'Delay (min)', { numeric: true }),
      f('plannedKm', 'Planned km', { numeric: true }),
      f('km', 'Km driven', { numeric: true }),
      f('deviationKm', 'Furthest off route (km)', { numeric: true }),
      f('maxSpeed', 'Top speed (km/h)', { numeric: true }),
      f('minutes', 'Minutes on the road', { numeric: true }),
    ],
    measures: { count: '', totalKm: 'km', avgDelay: 'delay', totalMinutes: 'minutes' },
    hasType: false,
    hasSeverity: false,
  },
  {
    id: 'alerts',
    label: 'Alerts',
    about: 'Every alert raised in the period and how fast it was acknowledged.',
    fields: [
      f('day', 'Day', { group: true }),
      f('raised', 'Raised at'),
      f('regNo', 'Vehicle', { group: true }),
      f('route', 'Route', { group: true }),
      f('driver', 'Driver', { group: true }),
      f('type', 'Alert type', { group: true }),
      f('severity', 'Severity', { group: true }),
      f('acked', 'Acknowledged', { group: true }),
      f('ackMin', 'Minutes to acknowledge', { numeric: true }),
    ],
    measures: { count: '', totalMinutes: 'ackMin' },
    hasType: true,
    hasSeverity: true,
  },
  {
    id: 'incidents',
    label: 'Incidents',
    about: 'The incident register for the period.',
    fields: [
      f('day', 'Day', { group: true }),
      f('code', 'Incident'),
      f('regNo', 'Vehicle', { group: true }),
      f('route', 'Route', { group: true }),
      f('driver', 'Driver', { group: true }),
      f('type', 'Incident type', { group: true }),
      f('severity', 'Severity', { group: true }),
      f('status', 'Status', { group: true }),
      f('opened', 'Opened at'),
      f('minutes', 'Minutes open to resolved', { numeric: true }),
    ],
    measures: { count: '', totalMinutes: 'minutes' },
    hasType: true,
    hasSeverity: true,
  },
  {
    id: 'halts',
    label: 'Halts and stoppages',
    about: 'Stops between two hubs that were not planned.',
    fields: [
      f('day', 'Day', { group: true }),
      f('regNo', 'Vehicle', { group: true }),
      f('route', 'Route', { group: true }),
      f('driver', 'Driver', { group: true }),
      f('from', 'Between'),
      f('to', 'And'),
      f('start', 'Started at'),
      f('minutes', 'Minutes halted', { numeric: true }),
    ],
    measures: { count: '', totalMinutes: 'minutes' },
    hasType: false,
    hasSeverity: false,
  },
  {
    id: 'vehicles',
    label: 'Vehicles and devices',
    about: 'The fleet today: route, driver, contractor and the state of each tracking device.',
    fields: [
      f('regNo', 'Vehicle', { group: true }),
      f('route', 'Route', { group: true }),
      f('circle', 'Circle', { group: true }),
      f('driver', 'Driver', { group: true }),
      f('ownership', 'Ownership', { group: true }),
      f('contractor', 'Contractor', { group: true }),
      f('vehicleType', 'Vehicle type', { group: true }),
      f('imei', 'Device IMEI'),
      f('status', 'Status now', { group: true }),
      f('mainBatteryV', 'Vehicle battery (V)', { numeric: true }),
      f('internalBatteryV', 'Device battery (V)', { numeric: true }),
    ],
    measures: { count: '' },
    hasType: false,
    hasSeverity: false,
  },
];

export const MIS_MEASURE_LABEL: Record<MisMeasure, string> = {
  count: 'Number of rows',
  totalKm: 'Total km',
  avgDelay: 'Average delay (min)',
  totalMinutes: 'Total minutes',
};

export const MIS_CHART_LABEL: Record<MisChartType, string> = {
  bar: 'Bar chart',
  line: 'Line chart',
  pie: 'Pie chart',
  table: 'Table only',
};

export function misSource(id: MisSource): MisSourceDef {
  return MIS_SOURCES.find(s => s.id === id) ?? MIS_SOURCES[0];
}

export function misTypeOptions(id: MisSource): { value: string; label: string }[] {
  const labels: Record<string, string> = id === 'alerts' ? ALERT_LABEL : id === 'incidents' ? INCIDENT_LABEL : {};
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

export function emptyMisFilters(): MisFilters {
  return { periodDays: 7, routeId: '', regNo: '', zone: '', type: '', severity: '' };
}

export function newMisTemplate(): MisTemplate {
  const s = MIS_SOURCES[0];
  return {
    id: '',
    name: '',
    description: '',
    source: s.id,
    columns: s.fields.slice(0, 6).map(x => x.key),
    filters: emptyMisFilters(),
    groupBy: '',
    measure: 'count',
    chart: 'table',
    createdBy: '',
    updatedAt: 0,
  };
}

export type MisErrors = Partial<Record<'name' | 'columns' | 'group' | 'chart' | 'measure', string>>;

/** What is wrong with a template: empty when it can be saved. */
export function misErrors(t: MisTemplate): MisErrors {
  const e: MisErrors = {};
  const s = misSource(t.source);
  if (!t.name.trim()) e.name = 'Give the template a name.';
  else if (t.name.trim().length > 60) e.name = 'The name can have at most 60 letters.';
  if (t.columns.length === 0) e.columns = 'Tick at least one column.';
  if (t.groupBy && !s.fields.some(x => x.key === t.groupBy && x.group)) e.group = 'This source cannot be grouped like that. Pick another group.';
  if (t.measure !== 'count' && !(t.measure in s.measures)) e.measure = 'This source cannot give that measure. Pick another one.';
  if (t.chart !== 'table' && !t.groupBy) e.chart = 'A chart needs the rows to be grouped. Pick a "Group by", or choose "Table only".';
  return e;
}
