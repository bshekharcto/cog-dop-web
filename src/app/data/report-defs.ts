import { DOP_CHART_COLORS, DOP_STATUS_COLORS } from './dop-palette';
import { lateMin, onTimeGraceMin } from './dop-format';
import {
  ALERT_LABEL,
  DopAlert,
  DopTrip,
  INCIDENT_LABEL,
  ReportData,
} from './dop.models';
import { incidentTimers, levelName } from './dop-incident-rules';

/**
 * The standard DoP reports. Each one turns the data of a date range into KPI tiles, one chart and
 * one table. The same result feeds the screen, the CSV file and the PDF.
 */

export type ReportGroup = 'Control room' | 'Operations' | 'Devices and safety' | 'Management (MIS)';

export interface ReportKpi {
  label: string;
  value: string;
  tone?: 'good' | 'warn' | 'bad';
}

export interface ReportChart {
  type: 'column' | 'bar' | 'line' | 'pie';
  categories: string[];
  series: { name: string; data: number[]; color?: string }[];
  yTitle: string;
  stacked?: boolean;
}

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'right';
}

export type ReportCell = string | number;

export interface ReportResult {
  kpis: ReportKpi[];
  chart: ReportChart | null;
  columns: ReportColumn[];
  rows: Record<string, ReportCell>[];
  note?: string;
  /** The server cut the table at 500 rows. */
  truncated?: boolean;
}

export interface ReportDef {
  id: string;
  title: string;
  group: ReportGroup;
  /** One line: what this report answers. */
  about: string;
  /** Where the tender asks for it. */
  tender: string;
  build(d: ReportData, filter: ReportFilter): ReportResult;
}

export interface ReportFilter {
  /** Route id, or '' for all routes. */
  routeId: string;
  /** Registration number, or '' / missing for all vehicles. */
  regNo?: string;
  /** Hub / zone name (a stop of a route), or '' / missing for all zones. */
  zone?: string;
}

const MIN = 60_000;
const BLUE = DOP_CHART_COLORS[0];
const GREEN = DOP_STATUS_COLORS.good.solid;
const AMBER = DOP_STATUS_COLORS.warn.solid;
const RED = DOP_STATUS_COLORS.bad.solid;
const GREY = DOP_STATUS_COLORS.neutral.solid;
const VIOLET = DOP_CHART_COLORS[6];
const PINK = DOP_CHART_COLORS[3];
const SKY = DOP_CHART_COLORS[4];

// ---- helpers ----------------------------------------------------------------

export function pad(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

export function dateTimeText(t: number): string {
  const d = new Date(t);
  const m = d.toLocaleString('en-GB', { month: 'short' });
  return `${pad(d.getDate())} ${m} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function dayText(t: number): string {
  const d = new Date(t);
  return `${pad(d.getDate())} ${d.toLocaleString('en-GB', { month: 'short' })}`;
}

function dayKey(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** All day starts from the start day to the end day, for chart axes. */
function daysIn(from: number, to: number): number[] {
  const out: number[] = [];
  const end = dayKey(to - 1);
  for (let t = dayKey(from); t <= end && out.length < 62; ) {
    out.push(t);
    const n = new Date(t);
    n.setDate(n.getDate() + 1);
    t = n.getTime();
  }
  return out;
}

export type Shift = 'Morning (06-14)' | 'Afternoon (14-22)' | 'Night (22-06)';
const SHIFTS: Shift[] = ['Morning (06-14)', 'Afternoon (14-22)', 'Night (22-06)'];

export function shiftOf(t: number): Shift {
  const h = new Date(t).getHours();
  return h >= 6 && h < 14 ? SHIFTS[0] : h >= 14 && h < 22 ? SHIFTS[1] : SHIFTS[2];
}

function pct(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10;
}

function pctText(part: number, whole: number): string {
  return whole === 0 ? '–' : `${pct(part, whole)}%`;
}

function durText(min: number): string {
  if (min < 60) return `${Math.round(min)} min`;
  return `${Math.floor(min / 60)} h ${Math.round(min % 60)} min`;
}

/** Every hub / zone name of the routes' stops, sorted (for the zone select). */
export function zoneNames(routes: { stops: { name: string }[] }[]): string[] {
  return [...new Set(routes.flatMap(r => r.stops.map(s => s.name)))].sort((a, b) => a.localeCompare(b));
}

/** A line for the exported file header: the filters that are on, or '' when none. */
export function filterText(f: { routeName?: string; regNo?: string; zone?: string }): string {
  return [f.routeName, f.regNo && 'Vehicle ' + f.regNo, f.zone && 'Zone ' + f.zone].filter(Boolean).join(', ');
}

/**
 * Applies the route, vehicle and zone filters. A zone is a stop name: it keeps the routes that
 * pass through that stop (and so their vehicles, trips, alerts and incidents). A filter that is
 * empty keeps everything.
 */
function inRoutes(d: ReportData, f: ReportFilter) {
  const zoneRoutes = f.zone ? new Set(d.routes.filter(r => r.stops.some(s => s.name === f.zone)).map(r => r.id)) : null;
  const routeOk = (routeId: string): boolean => (!f.routeId || routeId === f.routeId) && (!zoneRoutes || zoneRoutes.has(routeId));
  const vehicles = d.vehicles.filter(v => routeOk(v.routeId) && (!f.regNo || v.regNo === f.regNo));
  const ids = new Set(vehicles.map(v => v.id));
  const ok = (vehicleId: string): boolean => ids.has(vehicleId);
  const routeIds = new Set(vehicles.map(v => v.routeId));
  return {
    ok,
    routes: d.routes.filter(r => routeOk(r.id) && (!f.regNo || routeIds.has(r.id))),
    trips: d.trips.filter(t => routeOk(t.routeId) && (!f.regNo || t.regNo === f.regNo)),
    alerts: d.alerts.filter(a => ok(a.vehicleId)),
    incidents: d.incidents.filter(i => ok(i.vehicleId)),
    vehicles,
  };
}

/** Delay at arrival: minutes behind the timetable at the last stop reached; null if unknown. */
function onTime(t: DopTrip): boolean {
  return t.delayMin <= onTimeGraceMin();
}

/** Minutes from alert to acknowledgement; null if not acknowledged. */
function ackMin(a: DopAlert): number | null {
  return a.acknowledgedAt === null ? null : (a.acknowledgedAt - a.raisedAt) / MIN;
}

function ackedInTime(a: DopAlert): boolean {
  return a.acknowledgedAt !== null && a.acknowledgedAt <= a.ackDeadline;
}

/** Alerts that need an operator: everything except "late trip", which is a timetable matter. */
function deviceAlerts(alerts: DopAlert[]): DopAlert[] {
  return alerts.filter(a => a.type !== 'LATE_TRIP');
}

function avg(xs: number[]): number {
  return xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
}

function groupBy<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    const a = m.get(k);
    if (a) a.push(x);
    else m.set(k, [x]);
  }
  return m;
}

// ---- the reports ------------------------------------------------------------

const shiftSummary: ReportDef = {
  id: 'shift-summary',
  title: 'Shift Summary',
  group: 'Control room',
  about: 'What happened in each shift: trips, alerts, incidents, and how fast alerts were acknowledged.',
  tender: '2.4 B: control room reports',
  build(d, f) {
    const s = inRoutes(d, f);
    const alerts = deviceAlerts(s.alerts);
    const rows = SHIFTS.map(sh => {
      const trips = s.trips.filter(t => shiftOf(t.stops[0].expectedDeparture as number) === sh);
      const al = alerts.filter(a => shiftOf(a.raisedAt) === sh);
      const inc = s.incidents.filter(i => shiftOf(i.openedAt) === sh);
      const acked = al.filter(ackedInTime).length;
      return {
        shift: sh,
        trips: trips.length,
        onTime: pctText(trips.filter(onTime).length, trips.length),
        alerts: al.length,
        ackedInTime: pctText(acked, al.length),
        critical: al.filter(a => a.severity === 'critical').length,
        incidents: inc.length,
      };
    });
    const ackAll = alerts.filter(ackedInTime).length;
    return {
      kpis: [
        { label: 'Trips started', value: String(s.trips.length) },
        { label: 'Alerts raised', value: String(alerts.length) },
        {
          label: 'Acknowledged within 5 min',
          value: pctText(ackAll, alerts.length),
          tone: alerts.length === 0 || pct(ackAll, alerts.length) >= 95 ? 'good' : 'bad',
        },
        { label: 'Incidents opened', value: String(s.incidents.length) },
      ],
      chart: {
        type: 'column',
        categories: SHIFTS,
        yTitle: 'Count',
        series: [
          { name: 'Trips', data: rows.map(r => r.trips), color: BLUE },
          { name: 'Alerts', data: rows.map(r => r.alerts), color: AMBER },
          { name: 'Incidents', data: rows.map(r => r.incidents), color: RED },
        ],
      },
      columns: [
        { key: 'shift', label: 'Shift' },
        { key: 'trips', label: 'Trips', align: 'right' },
        { key: 'onTime', label: 'On time', align: 'right' },
        { key: 'alerts', label: 'Alerts', align: 'right' },
        { key: 'critical', label: 'Critical', align: 'right' },
        { key: 'ackedInTime', label: 'Acknowledged in 5 min', align: 'right' },
        { key: 'incidents', label: 'Incidents', align: 'right' },
      ],
      rows,
      note: 'Shift times (06-14, 14-22, 22-06) are assumed; confirm with the control room.',
    };
  },
};

const dailyFleet: ReportDef = {
  id: 'daily-fleet',
  title: 'Daily Fleet Performance',
  group: 'Control room',
  about: 'One line per day: trips, punctuality, kilometres, alerts. Ready before 09:00 for the previous day.',
  tender: '2.4 B and 9.2.1 D: daily report by 09:00',
  build(d, f) {
    const s = inRoutes(d, f);
    const days = daysIn(d.from, d.to);
    const alerts = deviceAlerts(s.alerts);
    const rows = days.map(day => {
      const trips = s.trips.filter(t => dayKey(t.stops[0].expectedDeparture as number) === day);
      const km = trips.reduce((a, t) => a + (d.facts[t.id]?.distanceKm ?? 0), 0);
      const al = alerts.filter(a => dayKey(a.raisedAt) === day);
      return {
        day: dayText(day),
        trips: trips.length,
        onTimePct: pct(trips.filter(onTime).length, trips.length),
        km,
        alerts: al.length,
        incidents: s.incidents.filter(i => dayKey(i.openedAt) === day).length,
      };
    });
    const trips = s.trips.length;
    const onT = s.trips.filter(onTime).length;
    return {
      kpis: [
        { label: 'Trips', value: String(trips) },
        {
          label: 'On-time trips',
          value: pctText(onT, trips),
          tone: trips === 0 || pct(onT, trips) >= 90 ? 'good' : 'warn',
        },
        { label: 'Distance driven', value: `${rows.reduce((a, r) => a + r.km, 0).toLocaleString('en-IN')} km` },
        { label: 'Alerts', value: String(alerts.length) },
      ],
      chart: {
        type: 'column',
        categories: rows.map(r => r.day),
        yTitle: 'Trips',
        series: [{ name: 'Trips', data: rows.map(r => r.trips), color: BLUE }],
      },
      columns: [
        { key: 'day', label: 'Day' },
        { key: 'trips', label: 'Trips', align: 'right' },
        { key: 'onTimePct', label: 'On time %', align: 'right' },
        { key: 'km', label: 'Distance (km)', align: 'right' },
        { key: 'alerts', label: 'Alerts', align: 'right' },
        { key: 'incidents', label: 'Incidents', align: 'right' },
      ],
      rows,
      note: 'On time means within ' + onTimeGraceMin() + ' min of the timetable (assumed; confirm with India Post).',
    };
  },
};

const repeatAlerts: ReportDef = {
  id: 'repeat-alerts',
  title: 'Vehicles with More Than 2 Alerts in a Shift',
  group: 'Control room',
  about: 'Vehicles that raised more than two alerts inside one shift. These need a closer look.',
  tender: '2.4 B: vehicles with more than 2 alerts per shift',
  build(d, f) {
    const s = inRoutes(d, f);
    const alerts = deviceAlerts(s.alerts);
    const groups = groupBy(alerts, a => `${a.vehicleId}|${dayKey(a.raisedAt)}|${shiftOf(a.raisedAt)}`);
    const rows = [...groups.values()]
      .filter(g => g.length > 2)
      .map(g => {
        const types = new Map<string, number>();
        g.forEach(a => types.set(ALERT_LABEL[a.type], (types.get(ALERT_LABEL[a.type]) ?? 0) + 1));
        return {
          regNo: g[0].regNo,
          day: dayText(g[0].raisedAt),
          shift: shiftOf(g[0].raisedAt),
          count: g.length,
          what: [...types.entries()].map(([k, n]) => `${k} ×${n}`).join(', '),
        };
      })
      .sort((a, b) => b.count - a.count);
    const byVehicle = groupBy(alerts, a => a.regNo);
    const top = [...byVehicle.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 10);
    return {
      kpis: [
        { label: 'Vehicle-shifts over the limit', value: String(rows.length), tone: rows.length ? 'warn' : 'good' },
        { label: 'Alerts in the period', value: String(alerts.length) },
        { label: 'Vehicles with any alert', value: String(byVehicle.size) },
      ],
      chart: {
        type: 'bar',
        categories: top.map(t => t[0]),
        yTitle: 'Alerts',
        series: [{ name: 'Alerts', data: top.map(t => t[1].length), color: AMBER }],
      },
      columns: [
        { key: 'regNo', label: 'Vehicle' },
        { key: 'day', label: 'Day' },
        { key: 'shift', label: 'Shift' },
        { key: 'count', label: 'Alerts', align: 'right' },
        { key: 'what', label: 'What' },
      ],
      rows,
      note: rows.length === 0 ? 'No vehicle raised more than two alerts in one shift in this period.' : undefined,
    };
  },
};

const slaCompliance: ReportDef = {
  id: 'sla-compliance',
  title: 'SLA Compliance',
  group: 'Control room',
  about: 'Alerts acknowledged in 5 minutes, incidents solved in time, and the penalty the breaches would cost.',
  tender: '2.5 D and 9.3 D: weekly SLA compliance; 1% of monthly fee per breach',
  build(d, f) {
    const s = inRoutes(d, f);
    const alerts = deviceAlerts(s.alerts);
    const ackOk = alerts.filter(ackedInTime).length;
    const rows = s.incidents.map(i => ({ i, t: incidentTimers(i, d.now) }));
    const breaches = rows.filter(r => r.t.kpiBreach).length;
    const rowsOut = [...groupBy(rows, r => i2label(r.i.type)).entries()].map(([type, rs]) => ({
      type,
      incidents: rs.length,
      ackLate: rs.filter(r => r.i.acknowledgedAt === null || r.i.acknowledgedAt - r.i.openedAt > 5 * MIN).length,
      breached: rs.filter(r => r.t.kpiBreach).length,
      escalated: rs.filter(r => r.t.level > 0).length,
      met: pctText(rs.length - rs.filter(r => r.t.kpiBreach).length, rs.length),
    }));
    const alertPct = pct(ackOk, alerts.length);
    return {
      kpis: [
        {
          label: 'Alerts acknowledged in 5 min',
          value: pctText(ackOk, alerts.length),
          tone: alerts.length === 0 || alertPct >= 95 ? 'good' : 'bad',
        },
        {
          label: 'Incidents solved in time',
          value: pctText(rows.length - breaches, rows.length),
          tone: breaches === 0 ? 'good' : 'bad',
        },
        { label: 'SLA breaches', value: String(breaches), tone: breaches ? 'bad' : 'good' },
        { label: 'Penalty at 1% each', value: `${breaches}% of the monthly fee`, tone: breaches ? 'bad' : 'good' },
      ],
      chart: {
        type: 'column',
        categories: rowsOut.map(r => r.type),
        yTitle: 'Incidents',
        stacked: true,
        series: [
          { name: 'Within target', data: rowsOut.map(r => r.incidents - r.breached), color: GREEN },
          { name: 'Breached', data: rowsOut.map(r => r.breached), color: RED },
        ],
      },
      columns: [
        { key: 'type', label: 'Incident type' },
        { key: 'incidents', label: 'Incidents', align: 'right' },
        { key: 'ackLate', label: 'Not acknowledged in 5 min', align: 'right' },
        { key: 'escalated', label: 'Escalated', align: 'right' },
        { key: 'breached', label: 'Breached target', align: 'right' },
        { key: 'met', label: 'Met target', align: 'right' },
      ],
      rows: rowsOut,
      note: 'Targets follow the escalation matrix of the tender (section 9.4).',
    };
  },
};

function i2label(t: keyof typeof INCIDENT_LABEL): string {
  return INCIDENT_LABEL[t];
}

const incidentLog: ReportDef = {
  id: 'incident-log',
  title: 'Incident and Escalation Log',
  group: 'Control room',
  about: 'Every incident with its level, acknowledgement time, solving time and vendor ticket.',
  tender: '9.4: escalation matrix',
  build(d, f) {
    const s = inRoutes(d, f);
    const list = s.incidents
      .map(i => ({ i, t: incidentTimers(i, d.now) }))
      .sort((a, b) => b.i.openedAt - a.i.openedAt);
    const byType = [...groupBy(list, r => i2label(r.i.type)).entries()];
    const rows = list.map(({ i, t }) => ({
      code: i.code,
      opened: dateTimeText(i.openedAt),
      regNo: i.regNo,
      type: i2label(i.type),
      level: levelName(i.type, t.level),
      acked: i.acknowledgedAt === null ? 'Not yet' : durText((i.acknowledgedAt - i.openedAt) / MIN),
      solved: i.resolvedAt === null ? 'Open' : durText((i.resolvedAt - i.openedAt) / MIN),
      ticket: i.vendorTicket ?? '',
      sla: t.kpiBreach ? 'Breached' : 'Met',
    }));
    const done = list.filter(r => r.i.resolvedAt !== null);
    return {
      kpis: [
        { label: 'Incidents', value: String(list.length) },
        { label: 'Still open', value: String(list.length - done.length), tone: list.length - done.length ? 'warn' : 'good' },
        { label: 'Escalated', value: String(list.filter(r => r.t.level > 0).length) },
        {
          label: 'Average time to solve',
          value: done.length ? durText(avg(done.map(r => ((r.i.resolvedAt as number) - r.i.openedAt) / MIN))) : '–',
        },
      ],
      chart: {
        type: 'pie',
        categories: byType.map(b => b[0]),
        yTitle: 'Incidents',
        series: [{ name: 'Incidents', data: byType.map(b => b[1].length) }],
      },
      columns: [
        { key: 'code', label: 'Code' },
        { key: 'opened', label: 'Opened' },
        { key: 'regNo', label: 'Vehicle' },
        { key: 'type', label: 'Type' },
        { key: 'level', label: 'Reached' },
        { key: 'acked', label: 'Acknowledged after' },
        { key: 'solved', label: 'Solved after' },
        { key: 'ticket', label: 'Vendor ticket' },
        { key: 'sla', label: 'Target' },
      ],
      rows,
    };
  },
};

const punctuality: ReportDef = {
  id: 'punctuality',
  title: 'Trip Punctuality by Route',
  group: 'Operations',
  about: 'For each route: trips, how many ran on time, late or very late, and the average delay.',
  tender: '2.4 B: operational analytics',
  build(d, f) {
    const s = inRoutes(d, f);
    const rows = [...groupBy(s.trips, t => t.routeName).entries()]
      .map(([route, ts]) => ({
        route,
        trips: ts.length,
        onTime: ts.filter(onTime).length,
        late: ts.filter(t => t.delayMin > onTimeGraceMin() && t.delayMin < lateMin()).length,
        veryLate: ts.filter(t => t.delayMin >= 30).length,
        avgDelay: Math.round(avg(ts.map(t => Math.max(0, t.delayMin)))),
        onTimePct: pct(ts.filter(onTime).length, ts.length),
      }))
      .sort((a, b) => a.onTimePct - b.onTimePct);
    const onT = s.trips.filter(onTime).length;
    return {
      kpis: [
        { label: 'Trips', value: String(s.trips.length) },
        {
          label: 'On time (within 5 min)',
          value: pctText(onT, s.trips.length),
          tone: s.trips.length === 0 || pct(onT, s.trips.length) >= 90 ? 'good' : 'warn',
        },
        { label: 'Very late (30 min or more)', value: String(s.trips.filter(t => t.delayMin >= 30).length) },
        { label: 'Average delay', value: `${Math.round(avg(s.trips.map(t => Math.max(0, t.delayMin))))} min` },
      ],
      chart: {
        type: 'bar',
        categories: rows.map(r => r.route),
        yTitle: 'Trips',
        stacked: true,
        series: [
          { name: 'On time', data: rows.map(r => r.onTime), color: GREEN },
          { name: 'Late', data: rows.map(r => r.late), color: AMBER },
          { name: 'Very late', data: rows.map(r => r.veryLate), color: RED },
        ],
      },
      columns: [
        { key: 'route', label: 'Route' },
        { key: 'trips', label: 'Trips', align: 'right' },
        { key: 'onTime', label: 'On time', align: 'right' },
        { key: 'late', label: 'Late', align: 'right' },
        { key: 'veryLate', label: 'Very late', align: 'right' },
        { key: 'avgDelay', label: 'Average delay (min)', align: 'right' },
        { key: 'onTimePct', label: 'On time %', align: 'right' },
      ],
      rows,
      note: 'On time means within ' + onTimeGraceMin() + ' min of the timetable (assumed; confirm with India Post).',
    };
  },
};

const utilisation: ReportDef = {
  id: 'utilisation',
  title: 'Vehicle Utilisation',
  group: 'Operations',
  about: 'Distance, trips, moving and standing time of every vehicle. Shows idle vehicles.',
  tender: '2.4 B: MIS and operational analytics',
  build(d, f) {
    const s = inRoutes(d, f);
    const rows = s.vehicles
      .map(v => {
        const ts = s.trips.filter(t => t.vehicleId === v.id);
        const facts = ts.map(t => d.facts[t.id]).filter(Boolean);
        const moving = facts.reduce((a, x) => a + x.movingMin, 0);
        const standing = facts.reduce((a, x) => a + x.standingMin, 0);
        return {
          regNo: v.regNo,
          route: v.routeName,
          trips: ts.length,
          km: facts.reduce((a, x) => a + x.distanceKm, 0),
          moving: durText(moving),
          standing: durText(standing),
          movingPct: pct(moving, moving + standing),
        };
      })
      .sort((a, b) => b.km - a.km);
    const totalKm = rows.reduce((a, r) => a + r.km, 0);
    const days = Math.max(1, daysIn(d.from, d.to).length);
    const top = rows.slice(0, 12);
    return {
      kpis: [
        { label: 'Distance driven', value: `${totalKm.toLocaleString('en-IN')} km` },
        { label: 'Per vehicle per day', value: `${rows.length ? Math.round(totalKm / rows.length / days) : 0} km` },
        { label: 'Vehicles with no trip', value: String(rows.filter(r => r.trips === 0).length), tone: rows.some(r => r.trips === 0) ? 'warn' : 'good' },
        { label: 'Vehicles in the report', value: String(rows.length) },
      ],
      chart: {
        type: 'bar',
        categories: top.map(r => r.regNo),
        yTitle: 'Kilometres',
        series: [{ name: 'Distance (km)', data: top.map(r => r.km), color: BLUE }],
      },
      columns: [
        { key: 'regNo', label: 'Vehicle' },
        { key: 'route', label: 'Route' },
        { key: 'trips', label: 'Trips', align: 'right' },
        { key: 'km', label: 'Distance (km)', align: 'right' },
        { key: 'moving', label: 'Moving', align: 'right' },
        { key: 'standing', label: 'Standing', align: 'right' },
        { key: 'movingPct', label: 'Moving %', align: 'right' },
      ],
      rows,
      note: 'The chart shows the 12 vehicles with the most kilometres.',
    };
  },
};

const driverReport: ReportDef = {
  id: 'drivers',
  title: 'Driver Performance',
  group: 'Operations',
  about: 'Per driver: trips, punctuality, over-speed and alerts. Helps with feedback and training.',
  tender: '2.4 B: MIS reports',
  build(d, f) {
    const s = inRoutes(d, f);
    const alerts = deviceAlerts(s.alerts);
    const rows = s.vehicles
      .map(v => {
        const ts = s.trips.filter(t => t.vehicleId === v.id);
        const facts = ts.map(t => d.facts[t.id]).filter(Boolean);
        return {
          driver: v.driverName,
          regNo: v.regNo,
          trips: ts.length,
          onTimePct: pct(ts.filter(onTime).length, ts.length),
          overspeedMin: facts.reduce((a, x) => a + x.overspeedMin, 0),
          maxSpeed: Math.max(0, ...facts.map(x => x.maxSpeedKmph)),
          alerts: alerts.filter(a => a.vehicleId === v.id).length,
        };
      })
      .filter(r => r.trips > 0)
      .sort((a, b) => b.overspeedMin - a.overspeedMin);
    const top = rows.slice(0, 10);
    return {
      kpis: [
        { label: 'Drivers with trips', value: String(rows.length) },
        { label: 'Over-speed minutes', value: String(rows.reduce((a, r) => a + r.overspeedMin, 0)) },
        { label: 'Highest speed seen', value: `${Math.max(0, ...rows.map(r => r.maxSpeed))} km/h` },
        { label: 'Drivers with an alert', value: String(rows.filter(r => r.alerts > 0).length) },
      ],
      chart: {
        type: 'bar',
        categories: top.map(r => r.driver),
        yTitle: 'Over-speed minutes',
        series: [{ name: 'Over-speed (min)', data: top.map(r => r.overspeedMin), color: AMBER }],
      },
      columns: [
        { key: 'driver', label: 'Driver' },
        { key: 'regNo', label: 'Vehicle' },
        { key: 'trips', label: 'Trips', align: 'right' },
        { key: 'onTimePct', label: 'On time %', align: 'right' },
        { key: 'overspeedMin', label: 'Over-speed (min)', align: 'right' },
        { key: 'maxSpeed', label: 'Top speed (km/h)', align: 'right' },
        { key: 'alerts', label: 'Alerts', align: 'right' },
      ],
      rows,
      note: 'Over-speed means above 80 km/h. ASSUMPTION: the limit is not in the tender; the device raises its own over-speed alert at the limit set in its configuration.',
    };
  },
};

const stoppages: ReportDef = {
  id: 'stoppages',
  title: 'Halts and Stoppages',
  group: 'Operations',
  about: 'Unplanned halts between stops, with where and how long. Long halts raise an incident.',
  tender: '9.4: prolonged stoppage',
  build(d, f) {
    const s = inRoutes(d, f);
    const rows: Record<string, ReportCell>[] = [];
    let longHalts = 0;
    const byRoute = new Map<string, number>();
    for (const t of s.trips) {
      for (const h of d.facts[t.id]?.halts ?? []) {
        const min = (h.end - h.start) / MIN;
        if (min >= 20) longHalts++;
        byRoute.set(t.routeName, (byRoute.get(t.routeName) ?? 0) + 1);
        rows.push({
          when: dateTimeText(h.start),
          regNo: t.regNo,
          route: t.routeName,
          between: `${h.from} to ${h.to}`,
          minutes: Math.round(min),
        });
      }
    }
    rows.sort((a, b) => (b['minutes'] as number) - (a['minutes'] as number));
    const cats = [...byRoute.entries()].sort((a, b) => b[1] - a[1]);
    return {
      kpis: [
        { label: 'Unplanned halts', value: String(rows.length) },
        { label: 'Halts of 20 min or more', value: String(longHalts), tone: longHalts ? 'warn' : 'good' },
        {
          label: 'Longest halt',
          value: rows.length ? `${rows[0]['minutes']} min` : '–',
        },
        { label: 'Average halt', value: rows.length ? `${Math.round(avg(rows.map(r => r['minutes'] as number)))} min` : '–' },
      ],
      chart: {
        type: 'bar',
        categories: cats.map(c => c[0]),
        yTitle: 'Halts',
        series: [{ name: 'Halts', data: cats.map(c => c[1]), color: AMBER }],
      },
      columns: [
        { key: 'when', label: 'Started' },
        { key: 'regNo', label: 'Vehicle' },
        { key: 'route', label: 'Route' },
        { key: 'between', label: 'Between' },
        { key: 'minutes', label: 'Minutes', align: 'right' },
      ],
      rows,
    };
  },
};

const alertSummary: ReportDef = {
  id: 'alert-summary',
  title: 'Alert Summary',
  group: 'Devices and safety',
  about: 'Alerts by type per day, and how fast operators acknowledged each type.',
  tender: '2.4 B and 9.3 D: alert and response reports',
  build(d, f) {
    const s = inRoutes(d, f);
    const alerts = deviceAlerts(s.alerts);
    const types = [...new Set(alerts.map(a => a.type))];
    const rows = types.map(ty => {
      const as = alerts.filter(a => a.type === ty);
      const mins = as.map(ackMin).filter((m): m is number => m !== null);
      return {
        type: ALERT_LABEL[ty],
        count: as.length,
        inTime: pctText(as.filter(ackedInTime).length, as.length),
        avgAck: mins.length ? `${avg(mins).toFixed(1)} min` : '–',
        open: as.filter(a => a.acknowledgedAt === null).length,
      };
    });
    const days = daysIn(d.from, d.to);
    const mins = alerts.map(ackMin).filter((m): m is number => m !== null);
    return {
      kpis: [
        { label: 'Alerts', value: String(alerts.length) },
        { label: 'Critical', value: String(alerts.filter(a => a.severity === 'critical').length) },
        { label: 'Average time to acknowledge', value: mins.length ? `${avg(mins).toFixed(1)} min` : '–' },
        { label: 'Still unacknowledged', value: String(alerts.filter(a => a.acknowledgedAt === null).length) },
      ],
      chart: {
        type: 'column',
        categories: days.map(dayText),
        yTitle: 'Alerts',
        stacked: true,
        series: types.map((ty, i) => ({
          name: ALERT_LABEL[ty],
          data: days.map(day => alerts.filter(a => a.type === ty && dayKey(a.raisedAt) === day).length),
          color: [RED, AMBER, BLUE, GREEN, GREY, VIOLET, PINK, SKY][i % 8],
        })),
      },
      columns: [
        { key: 'type', label: 'Alert' },
        { key: 'count', label: 'Count', align: 'right' },
        { key: 'inTime', label: 'Acknowledged in 5 min', align: 'right' },
        { key: 'avgAck', label: 'Average time', align: 'right' },
        { key: 'open', label: 'Unacknowledged', align: 'right' },
      ],
      rows,
    };
  },
};

const deviceHealth: ReportDef = {
  id: 'device-health',
  title: 'Device Uptime',
  group: 'Devices and safety',
  about: 'How long each device was silent. Devices silent for more than 15 minutes raise a vendor ticket.',
  tender: '9.4: device offline; vendor ticket target 8 h',
  build(d, f) {
    const s = inRoutes(d, f);
    const total = Math.max(1, Math.min(d.to, d.now) - d.from) / MIN;
    const offAlerts = s.alerts.filter(a => a.type === 'OFFLINE');
    const rows = s.vehicles
      .map(v => {
        const off = d.offlineMin[v.id] ?? 0;
        return {
          regNo: v.regNo,
          route: v.routeName,
          imei: v.deviceImei,
          offlineMin: off,
          events: offAlerts.filter(a => a.vehicleId === v.id).length,
          uptime: Math.round((1 - off / total) * 1000) / 10,
        };
      })
      .sort((a, b) => b.offlineMin - a.offlineMin);
    const fleetUptime = rows.length ? avg(rows.map(r => r.uptime)) : 100;
    const top = rows.slice(0, 12);
    return {
      kpis: [
        {
          label: 'Fleet uptime',
          value: `${fleetUptime.toFixed(1)}%`,
          tone: fleetUptime >= 98 ? 'good' : 'warn',
        },
        { label: 'Offline alerts (15 min or more)', value: String(offAlerts.length) },
        { label: 'Devices silent at some point', value: String(rows.filter(r => r.offlineMin > 0).length) },
        { label: 'Total silent time', value: durText(rows.reduce((a, r) => a + r.offlineMin, 0)) },
      ],
      chart: {
        type: 'bar',
        categories: top.map(r => r.regNo),
        yTitle: 'Minutes offline',
        series: [{ name: 'Offline (min)', data: top.map(r => r.offlineMin), color: GREY }],
      },
      columns: [
        { key: 'regNo', label: 'Vehicle' },
        { key: 'route', label: 'Route' },
        { key: 'imei', label: 'Device IMEI' },
        { key: 'offlineMin', label: 'Offline (min)', align: 'right' },
        { key: 'events', label: 'Offline alerts', align: 'right' },
        { key: 'uptime', label: 'Uptime %', align: 'right' },
      ],
      rows,
      note: 'The chart shows the 12 devices that were silent the longest.',
    };
  },
};

const overspeed: ReportDef = {
  id: 'overspeed',
  title: 'Over-speed Report',
  group: 'Devices and safety',
  about: 'Vehicles that crossed 80 km/h: how often, for how long, and the top speed. Reviewed monthly.',
  tender: '9.4: over-speeding (monthly review)',
  build(d, f) {
    const s = inRoutes(d, f);
    const rows = s.vehicles
      .map(v => {
        const facts = s.trips.filter(t => t.vehicleId === v.id).map(t => d.facts[t.id]).filter(Boolean);
        return {
          regNo: v.regNo,
          driver: v.driverName,
          route: v.routeName,
          runs: facts.reduce((a, x) => a + x.overspeedCount, 0),
          minutes: facts.reduce((a, x) => a + x.overspeedMin, 0),
          top: Math.max(0, ...facts.map(x => x.maxSpeedKmph)),
        };
      })
      .filter(r => r.runs > 0)
      .sort((a, b) => b.minutes - a.minutes);
    const days = daysIn(d.from, d.to);
    const perDay = days.map(day =>
      s.trips
        .filter(t => dayKey(t.stops[0].expectedDeparture as number) === day)
        .reduce((a, t) => a + (d.facts[t.id]?.overspeedMin ?? 0), 0)
    );
    return {
      kpis: [
        { label: 'Vehicles that over-sped', value: String(rows.length), tone: rows.length ? 'warn' : 'good' },
        { label: 'Over-speed runs', value: String(rows.reduce((a, r) => a + r.runs, 0)) },
        { label: 'Total minutes above 80 km/h', value: String(rows.reduce((a, r) => a + r.minutes, 0)) },
        { label: 'Top speed', value: `${Math.max(0, ...rows.map(r => r.top))} km/h` },
      ],
      chart: {
        type: 'line',
        categories: days.map(dayText),
        yTitle: 'Minutes above 80 km/h',
        series: [{ name: 'Over-speed (min)', data: perDay, color: AMBER }],
      },
      columns: [
        { key: 'regNo', label: 'Vehicle' },
        { key: 'driver', label: 'Driver' },
        { key: 'route', label: 'Route' },
        { key: 'runs', label: 'Runs', align: 'right' },
        { key: 'minutes', label: 'Minutes', align: 'right' },
        { key: 'top', label: 'Top speed (km/h)', align: 'right' },
      ],
      rows,
    };
  },
};

const misSummary: ReportDef = {
  id: 'mis-summary',
  title: 'Monthly MIS Summary',
  group: 'Management (MIS)',
  about: 'One table per route for the management: trips, punctuality, distance, alerts, incidents, SLA breaches.',
  tender: '2.4 B: MIS reports; 9.2.1 F',
  build(d, f) {
    const s = inRoutes(d, f);
    const alerts = deviceAlerts(s.alerts);
    const breached = new Set(
      s.incidents.filter(i => incidentTimers(i, d.now).kpiBreach).map(i => i.id)
    );
    const rows = s.routes
      .map(r => {
        const ts = s.trips.filter(t => t.routeId === r.id);
        const ids = new Set(d.vehicles.filter(v => v.routeId === r.id).map(v => v.id));
        const inc = s.incidents.filter(i => ids.has(i.vehicleId));
        return {
          route: r.name,
          circle: r.circle,
          trips: ts.length,
          onTimePct: pct(ts.filter(onTime).length, ts.length),
          km: ts.reduce((a, t) => a + (d.facts[t.id]?.distanceKm ?? 0), 0),
          alerts: alerts.filter(a => ids.has(a.vehicleId)).length,
          incidents: inc.length,
          breaches: inc.filter(i => breached.has(i.id)).length,
        };
      });
    return {
      kpis: [
        { label: 'Routes', value: String(rows.length) },
        { label: 'Trips', value: String(rows.reduce((a, r) => a + r.trips, 0)) },
        { label: 'Distance driven', value: `${rows.reduce((a, r) => a + r.km, 0).toLocaleString('en-IN')} km` },
        { label: 'SLA breaches', value: String(rows.reduce((a, r) => a + r.breaches, 0)), tone: rows.some(r => r.breaches) ? 'bad' : 'good' },
      ],
      chart: {
        type: 'column',
        categories: rows.map(r => r.route),
        yTitle: 'Kilometres',
        series: [{ name: 'Distance (km)', data: rows.map(r => r.km), color: BLUE }],
      },
      columns: [
        { key: 'route', label: 'Route' },
        { key: 'circle', label: 'Circle' },
        { key: 'trips', label: 'Trips', align: 'right' },
        { key: 'onTimePct', label: 'On time %', align: 'right' },
        { key: 'km', label: 'Distance (km)', align: 'right' },
        { key: 'alerts', label: 'Alerts', align: 'right' },
        { key: 'incidents', label: 'Incidents', align: 'right' },
        { key: 'breaches', label: 'SLA breaches', align: 'right' },
      ],
      rows,
      note: 'Pick "Last 30 days" for the monthly figures.',
    };
  },
};

const fleetTrends: ReportDef = {
  id: 'fleet-trends',
  title: 'Fleet Trends',
  group: 'Management (MIS)',
  about: 'Day by day: how punctuality and the control room response change over the period.',
  tender: '2.4 B: operational analytics',
  build(d, f) {
    const s = inRoutes(d, f);
    const alerts = deviceAlerts(s.alerts);
    const days = daysIn(d.from, d.to);
    const rows = days.map(day => {
      const trips = s.trips.filter(t => dayKey(t.stops[0].expectedDeparture as number) === day);
      const al = alerts.filter(a => dayKey(a.raisedAt) === day);
      return {
        day: dayText(day),
        trips: trips.length,
        onTimePct: pct(trips.filter(onTime).length, trips.length),
        alerts: al.length,
        ackPct: al.length ? pct(al.filter(ackedInTime).length, al.length) : 0,
        incidents: s.incidents.filter(i => dayKey(i.openedAt) === day).length,
        km: trips.reduce((a, t) => a + (d.facts[t.id]?.distanceKm ?? 0), 0),
      };
    });
    const worked = rows.filter(r => r.trips > 0);
    const avgOn = worked.length ? Math.round(avg(worked.map(r => r.onTimePct)) * 10) / 10 : 0;
    const withAlerts = rows.filter(r => r.alerts > 0);
    const avgAck = withAlerts.length ? Math.round(avg(withAlerts.map(r => r.ackPct)) * 10) / 10 : 0;
    return {
      kpis: [
        { label: 'Average on-time trips', value: worked.length ? avgOn + '%' : '–' },
        { label: 'Average acknowledged in 5 min', value: withAlerts.length ? avgAck + '%' : '–' },
        { label: 'Alerts in the period', value: String(alerts.length) },
        { label: 'Distance driven', value: rows.reduce((a, r) => a + r.km, 0).toLocaleString('en-IN') + ' km' },
      ],
      chart: {
        type: 'line',
        categories: rows.map(r => r.day),
        yTitle: 'Per cent',
        series: [
          { name: 'On-time trips %', data: rows.map(r => r.onTimePct), color: BLUE },
          { name: 'Alerts acknowledged in 5 min %', data: rows.map(r => r.ackPct), color: GREEN },
        ],
      },
      columns: [
        { key: 'day', label: 'Day' },
        { key: 'trips', label: 'Trips', align: 'right' },
        { key: 'onTimePct', label: 'On time %', align: 'right' },
        { key: 'alerts', label: 'Alerts', align: 'right' },
        { key: 'ackPct', label: 'Acknowledged in 5 min %', align: 'right' },
        { key: 'incidents', label: 'Incidents', align: 'right' },
        { key: 'km', label: 'Distance (km)', align: 'right' },
      ],
      rows,
      note: 'Pick "Last 30 days" to see the trend over a month.',
    };
  },
};

/** When a trip left its first stop (real time if known, else the timetable). */
function tripStart(t: DopTrip): number {
  return t.stops[0]?.departedAt ?? t.stops[0]?.scheduledDeparture ?? 0;
}

const routeDeviation: ReportDef = {
  id: 'route-deviation',
  title: 'Route Deviation',
  group: 'Operations',
  about: 'Trips that left the planned route: how many, what share, how far, on which route.',
  tender: '2.5 A.4 and 2.5 B: route deviation incidents, number and % of trips',
  build(d, f) {
    const s = inRoutes(d, f);
    const off = s.trips.filter(t => t.deviationKm !== null);
    const byRoute = [...groupBy(s.trips, t => t.routeName).entries()]
      .map(([route, ts]) => ({ route, trips: ts.length, off: ts.filter(t => t.deviationKm !== null).length }))
      .filter(r => r.off > 0)
      .sort((a, b) => b.off - a.off);
    const rows = off
      .map(t => ({
        when: dateTimeText(tripStart(t)),
        regNo: t.regNo,
        route: t.routeName,
        driver: t.driverName ?? '–',
        km: Math.round((t.deviationKm ?? 0) * 10) / 10,
        delay: Math.round(Math.max(0, t.delayMin)),
      }))
      .sort((a, b) => b.km - a.km);
    const vehicles = new Set(off.map(t => t.vehicleId)).size;
    return {
      kpis: [
        { label: 'Trips off route', value: String(off.length), tone: off.length ? 'warn' : 'good' },
        { label: 'Share of all trips', value: pctText(off.length, s.trips.length) },
        { label: 'Vehicles involved', value: `${vehicles} of ${s.vehicles.length}` },
        { label: 'Furthest off route', value: rows.length ? `${rows[0].km} km` : '–' },
      ],
      chart: {
        type: 'bar',
        categories: byRoute.map(r => r.route),
        yTitle: 'Trips',
        stacked: true,
        series: [
          { name: 'Off route', data: byRoute.map(r => r.off), color: AMBER },
          { name: 'On route', data: byRoute.map(r => r.trips - r.off), color: GREY },
        ],
      },
      columns: [
        { key: 'when', label: 'Trip started' },
        { key: 'regNo', label: 'Vehicle' },
        { key: 'route', label: 'Route' },
        { key: 'driver', label: 'Driver' },
        { key: 'km', label: 'Furthest off route (km)', align: 'right' },
        { key: 'delay', label: 'Delay at arrival (min)', align: 'right' },
      ],
      rows,
      note: 'A trip counts as off route when the vehicle is further from the planned road than the limit in Alert Rules. Open the trip in Trips to replay it.',
    };
  },
};

const delayAnalysis: ReportDef = {
  id: 'delay-analysis',
  title: 'Delay Analysis',
  group: 'Operations',
  about: 'Where and when trips run late: delayed routes in order, and the hours of the day with most delay.',
  tender: '2.5 A.5: delays in order, delayed routes, trend; 9.2.1 F: repeated delay locations',
  build(d, f) {
    const s = inRoutes(d, f);
    const late = s.trips.filter(t => !onTime(t));
    // the hour-of-day picture: at which departure hours do trips run late
    const hours = Array.from({ length: 24 }, (_, h) => h);
    const lateAt = hours.map(() => 0);
    const veryLateAt = hours.map(() => 0);
    for (const t of late) {
      const h = new Date(tripStart(t)).getHours();
      if (t.delayMin >= lateMin()) veryLateAt[h]++;
      else lateAt[h]++;
    }
    const rows = [...groupBy(s.trips, t => t.routeName).entries()]
      .map(([route, ts]) => {
        const l = ts.filter(t => !onTime(t));
        // the stop where trips of this route most often arrive behind the timetable
        const stops = new Map<string, number>();
        for (const t of l) {
          for (const st of t.stops) {
            if (st.arrivedAt !== null && st.scheduledArrival !== null && st.arrivedAt - st.scheduledArrival > onTimeGraceMin() * MIN) {
              stops.set(st.name, (stops.get(st.name) ?? 0) + 1);
            }
          }
        }
        const worst = [...stops.entries()].sort((a, b) => b[1] - a[1])[0];
        return {
          route,
          trips: ts.length,
          late: l.length,
          latePct: pct(l.length, ts.length),
          avgDelay: Math.round(avg(l.map(t => t.delayMin))),
          maxDelay: Math.round(Math.max(0, ...ts.map(t => t.delayMin))),
          early: ts.filter(t => t.delayMin < -onTimeGraceMin()).length,
          worstStop: worst ? `${worst[0]} (${worst[1]})` : '–',
        };
      })
      .sort((a, b) => b.latePct - a.latePct);
    return {
      kpis: [
        { label: 'Late trips', value: String(late.length), tone: late.length ? 'warn' : 'good' },
        { label: 'Share of all trips', value: pctText(late.length, s.trips.length) },
        { label: 'Average delay of a late trip', value: late.length ? durText(avg(late.map(t => t.delayMin))) : '–' },
        { label: 'Early arrivals', value: String(s.trips.filter(t => t.delayMin < -onTimeGraceMin()).length) },
      ],
      chart: {
        type: 'column',
        categories: hours.map(h => pad(h) + ':00'),
        yTitle: 'Late trips, by hour of departure',
        stacked: true,
        series: [
          { name: 'Late', data: lateAt, color: AMBER },
          { name: `Very late (${lateMin()} min or more)`, data: veryLateAt, color: RED },
        ],
      },
      columns: [
        { key: 'route', label: 'Route' },
        { key: 'trips', label: 'Trips', align: 'right' },
        { key: 'late', label: 'Late', align: 'right' },
        { key: 'latePct', label: 'Late %', align: 'right' },
        { key: 'avgDelay', label: 'Average delay (min)', align: 'right' },
        { key: 'maxDelay', label: 'Longest delay (min)', align: 'right' },
        { key: 'early', label: 'Early', align: 'right' },
        { key: 'worstStop', label: 'Stop most often late (times)' },
      ],
      rows,
      note: 'Late means more than ' + onTimeGraceMin() + ' min behind the India Post timetable. The day-by-day trend is in Fleet Trends.',
    };
  },
};

const violations: ReportDef = {
  id: 'violations',
  title: 'Violation Summary',
  group: 'Devices and safety',
  about: 'Over-speed, route deviation, long stoppage, night driving, continuous driving and device alerts per day, against the average of the 7 days before.',
  tender: '2.5 A.8: daily violation summary against the previous 7-day average',
  build(d, f) {
    const s = inRoutes(d, f);
    // days still to come have nothing to count; today is counted so far, without a comparison
    const days = daysIn(d.from, Math.min(d.to, d.now + 1));
    const today = dayKey(d.now);
    type Kind = 'speed' | 'harsh' | 'off' | 'halt' | 'device' | 'night' | 'cont';
    const blank = (): Record<Kind, number> => ({ speed: 0, harsh: 0, off: 0, halt: 0, device: 0, night: 0, cont: 0 });
    const perDay = new Map(days.map(k => [k, blank()]));
    const perVehicle = new Map<string, number>();
    const add = (t: number, kind: Kind, regNo: string, n = 1): void => {
      const day = perDay.get(dayKey(t));
      if (!day || n === 0) return;
      day[kind] += n;
      perVehicle.set(regNo, (perVehicle.get(regNo) ?? 0) + n);
    };
    for (const t of s.trips) {
      const facts = d.facts[t.id];
      add(tripStart(t), 'speed', t.regNo, facts?.overspeedCount ?? 0);
      add(tripStart(t), 'harsh', t.regNo, (facts?.harshBraking ?? 0) + (facts?.harshAccel ?? 0) + (facts?.rashTurn ?? 0));
      if (t.deviationKm !== null) add(tripStart(t), 'off', t.regNo);
      for (const h of facts?.halts ?? []) if ((h.end - h.start) / MIN >= 20) add(h.start, 'halt', t.regNo);
    }
    for (const a of s.alerts) {
      if (a.type === 'TAMPER' || a.type === 'POWER_CUT' || a.type === 'SOS') add(a.raisedAt, 'device', a.regNo);
      if (a.type === 'NIGHT_DRIVING') add(a.raisedAt, 'night', a.regNo);
      if (a.type === 'CONTINUOUS_DRIVING') add(a.raisedAt, 'cont', a.regNo);
    }
    const totals = days.map(k => {
      const v = perDay.get(k) ?? blank();
      return v.speed + v.harsh + v.off + v.halt + v.device + v.night + v.cont;
    });
    const rows = days
      .map((k, i) => {
        const v = perDay.get(k) ?? blank();
        const before = totals.slice(Math.max(0, i - 7), i);
        const base = before.length ? Math.round(avg(before) * 10) / 10 : null;
        return {
          day: k === today ? dayText(k) + ' (so far)' : dayText(k),
          speed: v.speed,
          harsh: v.harsh,
          off: v.off,
          halt: v.halt,
          device: v.device,
          night: v.night,
          cont: v.cont,
          total: totals[i],
          base: base === null ? '–' : base,
          change: k === today || base === null || base === 0 ? '–' : `${totals[i] >= base ? '+' : ''}${Math.round(((totals[i] - base) / base) * 100)}%`,
        };
      })
      .reverse();
    const all = totals.reduce((a, b) => a + b, 0);
    const worst = [...perVehicle.entries()].sort((a, b) => b[1] - a[1])[0];
    const sum = (key: Kind): number => days.reduce((n, k) => n + (perDay.get(k)?.[key] ?? 0), 0);
    return {
      kpis: [
        { label: 'Violations', value: String(all), tone: all ? 'warn' : 'good' },
        { label: 'Average per day', value: days.length ? String(Math.round((all / days.length) * 10) / 10) : '–' },
        { label: 'Over-speed runs', value: String(sum('speed')) },
        { label: 'Harsh driving events', value: String(sum('harsh')) },
        { label: 'Night driving', value: String(sum('night')) },
        { label: 'Continuous driving', value: String(sum('cont')) },
        { label: 'Vehicle with most', value: worst ? `${worst[0]} (${worst[1]})` : '–' },
      ],
      chart: {
        type: 'column',
        categories: days.map(dayText),
        yTitle: 'Violations',
        stacked: true,
        series: [
          { name: 'Over-speed', data: days.map(k => perDay.get(k)?.speed ?? 0), color: AMBER },
          { name: 'Harsh braking, acceleration, rash turn', data: days.map(k => perDay.get(k)?.harsh ?? 0), color: VIOLET },
          { name: 'Route deviation', data: days.map(k => perDay.get(k)?.off ?? 0), color: BLUE },
          { name: 'Stoppage of 20 min or more', data: days.map(k => perDay.get(k)?.halt ?? 0), color: GREY },
          { name: 'Tamper, power cut, SOS', data: days.map(k => perDay.get(k)?.device ?? 0), color: RED },
          { name: 'Night driving', data: days.map(k => perDay.get(k)?.night ?? 0), color: SKY },
          { name: 'Continuous driving', data: days.map(k => perDay.get(k)?.cont ?? 0), color: GREEN },
        ],
      },
      columns: [
        { key: 'day', label: 'Day' },
        { key: 'speed', label: 'Over-speed', align: 'right' },
        { key: 'harsh', label: 'Harsh driving', align: 'right' },
        { key: 'off', label: 'Route deviation', align: 'right' },
        { key: 'halt', label: 'Long stoppage', align: 'right' },
        { key: 'device', label: 'Tamper, power cut, SOS', align: 'right' },
        { key: 'night', label: 'Night driving', align: 'right' },
        { key: 'cont', label: 'Continuous driving', align: 'right' },
        { key: 'total', label: 'Total', align: 'right' },
        { key: 'base', label: 'Average of 7 days before', align: 'right' },
        { key: 'change', label: 'Change', align: 'right' },
      ],
      rows,
      note: 'Harsh braking, harsh acceleration and rash turns are sent by the device accelerometer. Over-speed, route deviation, long stoppage, night driving and continuous driving are worked out by the platform (the night hours and the safe driving time are set on the Alert Rules screen). Pick "Last 30 days" for a full comparison.',
    };
  },
};

const safetyScore: ReportDef = {
  id: 'safety-score',
  title: 'Driver Safety Score',
  group: 'Devices and safety',
  about: 'A score out of 100 for each driver: 100 minus penalty points per 100 km. Lowest scores come first.',
  tender: '2.5 A.8 (5) and 2.5 B: driver and vehicle safety scores',
  build(d, f) {
    const s = inRoutes(d, f);
    const driverOf = new Map(d.vehicles.map(v => [v.id, v.driverName] as const));
    const rows = [...groupBy(s.trips, t => driverOf.get(t.vehicleId) ?? t.driverName ?? 'Unknown')]
      .map(([driver, ts]) => {
        let km = 0;
        let speed = 0;
        let brake = 0;
        let accel = 0;
        let turn = 0;
        let idleMin = 0;
        for (const t of ts) {
          const x = d.facts[t.id];
          if (!x) continue;
          km += x.distanceKm;
          speed += x.overspeedCount;
          brake += x.harshBraking;
          accel += x.harshAccel;
          turn += x.rashTurn;
          idleMin += x.halts.reduce((n, h) => n + (h.end - h.start) / MIN, 0);
        }
        // weights from the Integration Requirements: 2 per over-speed, 2 per harsh braking, 2 per harsh acceleration, 0.1 per idle minute (rash turn counted like harsh braking)
        const penalty = speed * 2 + brake * 2 + accel * 2 + turn * 2 + idleMin * 0.1;
        const score = km < 20 ? null : Math.max(0, Math.round((100 - (penalty / km) * 100) * 10) / 10);
        return { driver, trips: ts.length, km, speed, brake, accel, turn, idle: Math.round(idleMin), score };
      })
      .sort((a, b) => (a.score ?? 101) - (b.score ?? 101));
    const scored = rows.filter(r => r.score !== null);
    const mean = scored.length ? avg(scored.map(r => r.score as number)) : 0;
    return {
      kpis: [
        { label: 'Drivers', value: String(rows.length) },
        { label: 'Fleet average score', value: scored.length ? String(Math.round(mean * 10) / 10) : '–', tone: !scored.length || mean >= 70 ? 'good' : 'warn' },
        { label: 'Below 50', value: String(scored.filter(r => (r.score as number) < 50).length), tone: scored.some(r => (r.score as number) < 50) ? 'bad' : 'good' },
        { label: 'Harsh events', value: String(rows.reduce((n, r) => n + r.brake + r.accel + r.turn, 0)) },
      ],
      chart: {
        type: 'bar',
        categories: scored.slice(0, 10).map(r => r.driver),
        yTitle: 'Score (lowest ten)',
        series: [{ name: 'Score', data: scored.slice(0, 10).map(r => r.score as number), color: BLUE }],
      },
      columns: [
        { key: 'driver', label: 'Driver' },
        { key: 'trips', label: 'Trips', align: 'right' },
        { key: 'km', label: 'Distance (km)', align: 'right' },
        { key: 'speed', label: 'Over-speed runs', align: 'right' },
        { key: 'brake', label: 'Harsh braking', align: 'right' },
        { key: 'accel', label: 'Harsh acceleration', align: 'right' },
        { key: 'turn', label: 'Rash turns', align: 'right' },
        { key: 'idle', label: 'Halt minutes', align: 'right' },
        { key: 'score', label: 'Score', align: 'right' },
      ],
      rows: rows.map(r => ({ ...r, score: r.score ?? '–' })),
      note: 'Penalties: 2 for each over-speed run, harsh braking, harsh acceleration or rash turn, and 0.1 for each halt minute, per 100 km. Weights are a proposal and are tuned with India Post after 30 days of data. Under 20 km there is no score. Harsh events come from the device accelerometer.',
    };
  },
};

const capacityUse: ReportDef = {
  id: 'capacity-use',
  title: 'Vehicle Capacity Use',
  group: 'Operations',
  about: 'Mail weight carried against what the vehicle can carry, and how many trips ran under-used.',
  tender: '2.5 A.3 and 2.5 B: utilisation, % of capacity used, empty movements',
  build(d, f) {
    const s = inRoutes(d, f);
    const known = s.trips.filter(t => t.loadKg != null && t.capacityKg);
    const useOf = (t: DopTrip): number => ((t.loadKg as number) / (t.capacityKg as number)) * 100;
    const UNDER = 30;
    const rows = [...groupBy(known, t => t.routeName)]
      .map(([route, ts]) => ({
        route,
        trips: ts.length,
        kg: Math.round(ts.reduce((n, t) => n + (t.loadKg as number), 0)),
        use: Math.round(avg(ts.map(useOf))),
        under: ts.filter(t => useOf(t) < UNDER).length,
        full: ts.filter(t => useOf(t) >= 90).length,
      }))
      .sort((a, b) => a.use - b.use);
    const under = known.filter(t => useOf(t) < UNDER).length;
    return {
      kpis: [
        { label: 'Trips with load data', value: `${known.length} of ${s.trips.length}`, tone: known.length < s.trips.length ? 'warn' : 'good' },
        { label: 'Average capacity use', value: known.length ? `${Math.round(avg(known.map(useOf)))}%` : '–' },
        { label: `Under-used (below ${UNDER}%)`, value: pctText(under, known.length), tone: under ? 'warn' : 'good' },
        { label: 'Mail carried', value: `${Math.round(known.reduce((n, t) => n + (t.loadKg as number), 0) / 1000)} t` },
      ],
      chart: {
        type: 'bar',
        categories: rows.map(r => r.route),
        yTitle: 'Capacity used, %',
        series: [{ name: 'Average capacity use %', data: rows.map(r => r.use), color: BLUE }],
      },
      columns: [
        { key: 'route', label: 'Route' },
        { key: 'trips', label: 'Trips', align: 'right' },
        { key: 'kg', label: 'Mail carried (kg)', align: 'right' },
        { key: 'use', label: 'Capacity used %', align: 'right' },
        { key: 'under', label: `Under ${UNDER}%`, align: 'right' },
        { key: 'full', label: '90% or more', align: 'right' },
      ],
      rows,
      note: 'Bag weight comes from India Post IT 2.0, not from the device. Trips where IT 2.0 has not sent the weight are left out. Vehicle capacity is from the India Post vehicle master.',
    };
  },
};

export const REPORTS: ReportDef[] = [
  shiftSummary,
  dailyFleet,
  repeatAlerts,
  slaCompliance,
  incidentLog,
  punctuality,
  delayAnalysis,
  routeDeviation,
  utilisation,
  capacityUse,
  driverReport,
  stoppages,
  alertSummary,
  deviceHealth,
  overspeed,
  violations,
  safetyScore,
  misSummary,
  fleetTrends,
];

export const REPORT_GROUPS: ReportGroup[] = [
  'Control room',
  'Operations',
  'Devices and safety',
  'Management (MIS)',
];

export function reportById(id: string): ReportDef | undefined {
  return REPORTS.find(r => r.id === id);
}
