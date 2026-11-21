import { ALERT_LABEL, INCIDENT_LABEL, ReportData, ReportQuery, STATUS_LABEL } from './dop.models';
import { ReportCell, ReportColumn, ReportResult, dateTimeText, dayText } from './report-defs';
import {
  MIS_MEASURE_LABEL,
  MisMeasure,
  MisTemplate,
  emptyMisFilters,
  misErrors,
  misSource,
} from './mis.models';

/**
 * The sample implementation of the MIS Builder: it turns a template into the same ReportResult the
 * ready-made reports use, from the same sample data. The real server does this from the daily
 * roll-ups. A template is stored in this browser only (localStorage key dop.misTemplates).
 */

const MIN = 60_000;
type Row = Record<string, ReportCell>;
/** A row plus the hidden values used for the filters and the order. */
interface Raw extends Row {
  _t: number;
  _routeId: string;
  _typeCode: string;
  _sevCode: string;
}

function day(t: number): string {
  return dayText(t);
}

function raw(base: Row, t: number, routeId: string, typeCode = '', sevCode = ''): Raw {
  return { ...base, _t: t, _routeId: routeId, _typeCode: typeCode, _sevCode: sevCode };
}

/** Every row of one source for the period, before the filters. */
function sourceRows(source: MisTemplate['source'], d: ReportData): Raw[] {
  const vehicle = new Map(d.vehicles.map(v => [v.id, v] as const));
  const driverOf = (id: string): string => vehicle.get(id)?.driverName || 'Not on file';
  const routeIdOf = (id: string): string => vehicle.get(id)?.routeId ?? '';
  const routeNameOf = (id: string): string => vehicle.get(id)?.routeName ?? 'Route not on file';

  if (source === 'trips') {
    return d.trips.map(t => {
      const x = d.facts[t.id];
      const start = (t.stops[0]?.expectedDeparture as number) ?? 0;
      return raw(
        {
          day: day(start),
          route: t.routeName,
          regNo: t.regNo,
          driver: t.driverName || driverOf(t.vehicleId),
          from: t.from,
          to: t.to,
          state: t.state.replace(/^./, c => c.toUpperCase()),
          delay: t.delayMin,
          plannedKm: Math.round(t.distanceKm),
          km: Math.round(x?.distanceKm ?? 0),
          deviationKm: t.deviationKm ?? 0,
          maxSpeed: Math.round(x?.maxSpeedKmph ?? 0),
          minutes: Math.round((x?.movingMin ?? 0) + (x?.standingMin ?? 0)),
        },
        start,
        t.routeId
      );
    });
  }
  if (source === 'alerts') {
    return d.alerts.map(a =>
      raw(
        {
          day: day(a.raisedAt),
          raised: dateTimeText(a.raisedAt),
          regNo: a.regNo,
          route: routeNameOf(a.vehicleId),
          driver: driverOf(a.vehicleId),
          type: ALERT_LABEL[a.type],
          severity: a.severity === 'critical' ? 'Critical' : 'Warning',
          acked: a.acknowledgedAt === null ? 'No' : 'Yes',
          ackMin: a.acknowledgedAt === null ? 0 : Math.round(((a.acknowledgedAt - a.raisedAt) / MIN) * 10) / 10,
        },
        a.raisedAt,
        routeIdOf(a.vehicleId),
        a.type,
        a.severity
      )
    );
  }
  if (source === 'incidents') {
    return d.incidents.map(i =>
      raw(
        {
          day: day(i.openedAt),
          code: i.code,
          regNo: i.regNo,
          route: i.routeName || routeNameOf(i.vehicleId),
          driver: i.driverName || driverOf(i.vehicleId),
          type: INCIDENT_LABEL[i.type],
          severity: i.severity === 'critical' ? 'Critical' : 'Warning',
          status: i.status === 'in-progress' ? 'In progress' : i.status === 'open' ? 'Open' : 'Resolved',
          opened: dateTimeText(i.openedAt),
          minutes: i.resolvedAt === null ? 0 : Math.round((i.resolvedAt - i.openedAt) / MIN),
        },
        i.openedAt,
        routeIdOf(i.vehicleId),
        i.type,
        i.severity
      )
    );
  }
  if (source === 'halts') {
    const out: Raw[] = [];
    for (const t of d.trips) {
      for (const h of d.facts[t.id]?.halts ?? []) {
        out.push(
          raw(
            {
              day: day(h.start),
              regNo: t.regNo,
              route: t.routeName,
              driver: t.driverName || driverOf(t.vehicleId),
              from: h.from,
              to: h.to,
              start: dateTimeText(h.start),
              minutes: Math.round((h.end - h.start) / MIN),
            },
            h.start,
            t.routeId
          )
        );
      }
    }
    return out;
  }
  return d.vehicles.map(v =>
    raw(
      {
        regNo: v.regNo,
        route: v.routeName,
        circle: v.circle,
        driver: v.driverName || 'Not on file',
        ownership: v.ownership === 'hired' ? 'Hired' : 'Departmental',
        contractor: v.contractor || 'Not on file',
        vehicleType: v.vehicleType,
        imei: v.deviceImei,
        status: STATUS_LABEL[v.status],
        mainBatteryV: Math.round(v.mainBatteryV * 10) / 10,
        internalBatteryV: Math.round(v.internalBatteryV * 10) / 10,
      },
      0,
      v.routeId
    )
  );
}

function sum(rows: Row[], key: string): number {
  return rows.reduce((a, r) => a + (Number(r[key]) || 0), 0);
}

function measureOf(t: MisTemplate, rows: Row[]): number {
  if (t.measure === 'count') return rows.length;
  const key = misSource(t.source).measures[t.measure] ?? '';
  const total = sum(rows, key);
  return t.measure === 'avgDelay' ? (rows.length ? Math.round((total / rows.length) * 10) / 10 : 0) : Math.round(total * 10) / 10;
}

function num(n: number): string {
  return n.toLocaleString('en-IN');
}

export interface MisRun extends ReportResult {
  /** Rows before the 500 cut, for the "truncated" note. */
  total: number;
}

/** Runs a template on the data of a period. The filters of the template win over the screen's filters. */
export function buildMisResult(t: MisTemplate, d: ReportData, q: Pick<ReportQuery, 'routeId' | 'regNo' | 'zone'>): MisRun {
  const src = misSource(t.source);
  const f = { ...emptyMisFilters(), ...t.filters };
  const routeId = f.routeId || q.routeId || '';
  const regNo = f.regNo || q.regNo || '';
  const zone = f.zone || q.zone || '';
  const zoneRoutes = zone ? new Set(d.routes.filter(r => r.stops.some(s => s.name === zone)).map(r => r.id)) : null;

  const rows = sourceRows(t.source, d).filter(
    r =>
      (!routeId || r._routeId === routeId) &&
      (!zoneRoutes || zoneRoutes.has(r._routeId)) &&
      (!regNo || r['regNo'] === regNo) &&
      (!f.type || !src.hasType || r._typeCode === f.type) &&
      (!f.severity || !src.hasSeverity || r._sevCode === f.severity)
  );

  const grouped = !!t.groupBy && src.fields.some(x => x.key === t.groupBy && x.group);
  const measureLabel = MIS_MEASURE_LABEL[t.measure];
  const kpis: ReportResult['kpis'] = [{ label: 'Rows', value: num(rows.length) }];
  const sample = 'Sample data: the real device feed is not connected yet.';

  if (!grouped) {
    const cols = t.columns.map(k => src.fields.find(x => x.key === k)).filter((x): x is NonNullable<typeof x> => !!x);
    const columns: ReportColumn[] = cols.map(c => ({ key: c.key, label: c.label, align: c.numeric ? 'right' : undefined }));
    const sorted = [...rows].sort((a, b) => b._t - a._t);
    kpis.push({ label: 'Vehicles', value: num(new Set(rows.map(r => r['regNo'])).size) });
    if (t.measure !== 'count') kpis.push({ label: measureLabel, value: num(measureOf(t, rows)) });
    return {
      kpis,
      chart: null,
      columns,
      rows: sorted.slice(0, 500).map(r => Object.fromEntries(cols.map(c => [c.key, r[c.key]]))),
      total: sorted.length,
      truncated: sorted.length > 500,
      note: sample,
    };
  }

  const field = src.fields.find(x => x.key === t.groupBy);
  const groups = new Map<string, Raw[]>();
  for (const r of rows) {
    const k = String(r[t.groupBy] ?? '–');
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  const list = [...groups.entries()].map(([name, rs]) => ({ name, n: rs.length, value: measureOf(t, rs), first: Math.min(...rs.map(r => r._t)) }));
  if (t.groupBy === 'day') list.sort((a, b) => a.first - b.first);
  else list.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

  const columns: ReportColumn[] = [{ key: 'group', label: field?.label ?? 'Group' }, { key: 'rows', label: 'Rows', align: 'right' }];
  if (t.measure !== 'count') columns.push({ key: 'value', label: measureLabel, align: 'right' });
  const tableRows: Row[] = list.map(g => ({ group: g.name, rows: g.n, ...(t.measure !== 'count' ? { value: g.value } : {}) }));

  kpis.push({ label: 'Groups', value: num(list.length) });
  if (t.measure !== 'count') kpis.push({ label: measureLabel, value: num(measureOf(t, rows)) });
  if (list[0] && t.groupBy !== 'day') kpis.push({ label: 'Highest', value: `${list[0].name} (${num(list[0].value)})` });

  const shown = t.chart === 'pie' || t.groupBy !== 'day' ? list.slice(0, 15) : list;
  return {
    kpis,
    chart:
      t.chart === 'table'
        ? null
        : {
            type: t.chart === 'bar' ? 'column' : t.chart,
            categories: shown.map(g => g.name),
            yTitle: measureLabel,
            series: [{ name: measureLabel, data: shown.map(g => g.value), color: '#1f60c0' }],
          },
    columns,
    rows: tableRows.slice(0, 500),
    total: tableRows.length,
    truncated: tableRows.length > 500,
    note: (t.chart !== 'table' && list.length > shown.length ? `The chart shows the first ${shown.length} groups. ` : '') + sample,
  };
}

// ---- templates kept in the browser ------------------------------------------------------------------------

export const MIS_KEY = 'dop.misTemplates';

function example(id: string, name: string, description: string, p: Partial<MisTemplate>): MisTemplate {
  return {
    id,
    name,
    description,
    source: 'trips',
    columns: [],
    filters: emptyMisFilters(),
    groupBy: '',
    measure: 'count',
    chart: 'table',
    createdBy: 'Control room (example)',
    updatedAt: new Date('2026-11-01T09:00:00').getTime(),
    ...p,
  };
}

export function exampleTemplates(): MisTemplate[] {
  return [
    example('mis-ex-weekly-route', 'Weekly route summary', 'Kilometres driven on each route in the last 7 days.', {
      source: 'trips',
      columns: ['day', 'route', 'regNo', 'km', 'delay'],
      groupBy: 'route',
      measure: 'totalKm',
      chart: 'bar',
    }),
    example('mis-ex-alerts-vehicle', 'Vehicles with most alerts', 'How many alerts each vehicle raised in the last 14 days.', {
      source: 'alerts',
      columns: ['raised', 'regNo', 'type', 'severity'],
      filters: { ...emptyMisFilters(), periodDays: 14 },
      groupBy: 'regNo',
      measure: 'count',
      chart: 'bar',
    }),
  ];
}

export function loadMisTemplates(): MisTemplate[] {
  try {
    const raw = localStorage.getItem(MIS_KEY);
    if (raw) {
      const list = JSON.parse(raw) as MisTemplate[];
      if (Array.isArray(list)) return list;
    }
  } catch {
    /* use the examples */
  }
  return exampleTemplates();
}

export function storeMisTemplates(list: MisTemplate[]): void {
  try {
    localStorage.setItem(MIS_KEY, JSON.stringify(list));
  } catch {
    /* the change lasts until the page is reloaded */
  }
}

/** Why a template cannot be saved, as one line; '' when it can. */
export function misProblem(t: MisTemplate): string {
  return Object.values(misErrors(t))[0] ?? '';
}

export type { MisMeasure };
