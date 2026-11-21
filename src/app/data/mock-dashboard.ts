import { dopSettings } from './dop-settings';
import { ALERT_LABEL, AlertSeverity, DopTrip, LatLng, ReportData } from './dop.models';
import {
  DashDriver,
  DashPeriod,
  DelayCell,
  DelayHeatmap,
  DelayHeatQuery,
  KpiSet,
  SkippedCheckpoint,
  TouchpointRow,
  VIOLATION_TYPES,
  ViolationHeatmap,
  ViolationQuery,
  ZoneEvent,
  ZoneInfo,
  ZoneMonitor,
} from './dashboard.models';

/**
 * Sample numbers of the dashboard, worked out from the same report data the reports use, so the
 * figures agree with them (for example on-time % equals the Punctuality report). The real server
 * computes the same aggregates from daily roll-ups. Pure functions: no feed, no browser.
 */

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

export function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** First instant of the period. */
export function periodFrom(period: DashPeriod, now: number, customFrom?: string): number {
  if (period === 'custom' && customFrom) {
    const t = new Date(`${customFrom}T00:00:00`).getTime();
    if (!isNaN(t)) return t;
  }
  const days = period === 'today' ? 0 : period === '7d' ? 6 : 29;
  return startOfDay(now) - days * DAY;
}

export function periodLabel(period: DashPeriod, customFrom?: string, customTo?: string): string {
  if (period === 'custom' && customFrom && customTo) {
    const f = new Date(`${customFrom}T00:00:00`);
    const t = new Date(`${customTo}T00:00:00`);
    const fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return customFrom === customTo ? fmt(f) : `${fmt(f)} – ${fmt(t)}`;
  }
  return period === 'today' ? 'Today' : period === '7d' ? 'Last 7 days' : 'Last 30 days';
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
/** Stable pseudo-random number in [0, 1) from text. */
function r01(s: string): number {
  let h = hash(s);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const pct = (a: number, b: number): number => (b === 0 ? 0 : Math.round((a / b) * 1000) / 10);
const avg = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const dep = (t: DopTrip): number => (t.stops[0].expectedDeparture ?? t.stops[0].scheduledDeparture ?? 0) as number;
const dayLabel = (t: number): string => {
  const d = new Date(t);
  return `${String(d.getDate()).padStart(2, '0')} ${d.toLocaleString('en-GB', { month: 'short' })}`;
};

/** Trips split in time buckets: 3-hour buckets for today, days otherwise. */
function buckets(trips: DopTrip[], from: number, now: number, period: DashPeriod): { label: string; trips: DopTrip[] }[] {
  const step = period === 'today' ? 3 * HOUR : DAY;
  const out: { label: string; trips: DopTrip[] }[] = [];
  for (let t = from; t <= now; t += step) {
    const label = period === 'today' ? `${String(new Date(t).getHours()).padStart(2, '0')}:00` : dayLabel(t);
    out.push({ label, trips: [] });
  }
  for (const trip of trips) {
    const i = Math.floor((dep(trip) - from) / step);
    if (out[i]) out[i].trips.push(trip);
  }
  return out;
}

export function buildKpis(d: ReportData, period: DashPeriod, now: number, customFrom?: string, customTo?: string): KpiSet {
  const s = dopSettings();
  const trips = d.trips;
  const from = periodFrom(period, now, customFrom);
  const minutes = Math.max(1, (Math.min(d.to, now) - from) / MIN);

  // fleet summary (tender 2.5 A.1(2))
  const total = d.vehicles.length;
  const active = d.vehicles.filter(v => v.status !== 'offline').length;
  const onTripIds = new Set(trips.filter(t => t.state === 'running').map(t => t.vehicleId));
  const usedIds = new Set(trips.map(t => t.vehicleId));

  const onTime = trips.filter(t => t.delayMin <= s.onTimeGraceMin).length;
  const withLoad = trips.filter(t => t.loadKg != null && t.capacityKg);
  const dev = trips.filter(t => t.deviationKm !== null);

  const routeDev = new Map<string, number>();
  dev.forEach(t => routeDev.set(t.routeName, (routeDev.get(t.routeName) ?? 0) + 1));

  const b = buckets(trips, from, now, period);
  const onTimeSeries = b.map(x => ({
    label: x.label,
    value: x.trips.length ? pct(x.trips.filter(t => t.delayMin <= s.onTimeGraceMin).length, x.trips.length) : 0,
  }));
  const delaySeries = b.map(x => ({ label: x.label, value: Math.round(avg(x.trips.map(t => Math.max(0, t.delayMin)))) }));

  // stoppages: unplanned halts between stops
  const stopByVeh = new Map<string, { stops: number; totalMin: number }>();
  let stopCount = 0;
  let stopMin = 0;
  const regOf = new Map(d.vehicles.map(v => [v.id, v.regNo] as const));
  for (const t of trips) {
    const f = d.facts[t.id];
    if (!f) continue;
    const row = stopByVeh.get(t.vehicleId) ?? { stops: 0, totalMin: 0 };
    for (const h of f.halts) {
      const m = (h.end - h.start) / MIN;
      row.stops++;
      row.totalMin += m;
      stopCount++;
      stopMin += m;
    }
    stopByVeh.set(t.vehicleId, row);
  }

  // alerts
  const byType = new Map<string, number>();
  const bySeverity: Record<AlertSeverity, number> = { critical: 0, warning: 0 };
  d.alerts.forEach(a => {
    byType.set(ALERT_LABEL[a.type], (byType.get(ALERT_LABEL[a.type]) ?? 0) + 1);
    bySeverity[a.severity]++;
  });

  // device uptime
  const uptime = d.vehicles
    .map(v => ({
      regNo: v.regNo,
      silentMin: Math.round(d.offlineMin[v.id] ?? 0),
      uptimePct: Math.max(0, Math.round((100 - ((d.offlineMin[v.id] ?? 0) / minutes) * 100) * 10) / 10),
    }))
    .sort((a, c) => a.uptimePct - c.uptimePct);

  // driver safety score (same weights as the Driver Safety Score report)
  const drivers = new Map<string, { km: number; speed: number; harsh: number; idle: number }>();
  const driverOf = new Map(d.vehicles.map(v => [v.id, v.driverName] as const));
  for (const t of trips) {
    const f = d.facts[t.id];
    if (!f) continue;
    const name = driverOf.get(t.vehicleId) ?? t.driverName ?? 'Unknown';
    const x = drivers.get(name) ?? { km: 0, speed: 0, harsh: 0, idle: 0 };
    x.km += f.distanceKm;
    x.speed += f.overspeedCount;
    x.harsh += f.harshBraking + f.harshAccel + f.rashTurn;
    x.idle += f.halts.reduce((n, h) => n + (h.end - h.start) / MIN, 0);
    drivers.set(name, x);
  }
  const scored: DashDriver[] = [...drivers.entries()]
    .filter(([, x]) => x.km >= 20)
    .map(([name, x]) => ({
      name,
      score: Math.max(0, Math.round((100 - ((x.speed * 2 + x.harsh * 2 + x.idle * 0.1) / x.km) * 100) * 10) / 10),
      speeding: x.speed,
      harsh: x.harsh,
      idlingMin: Math.round(x.idle),
    }))
    .sort((a, c) => a.score - c.score);

  // maintenance (sample: India Post maintenance records are not connected yet)
  const maint = d.vehicles
    .filter(v => r01('m' + v.id) < 0.22)
    .map(v => {
      const days = Math.round(r01('d' + v.id) * 24) - 8;
      return {
        regNo: v.regNo,
        what: r01('w' + v.id) < 0.5 ? 'Periodic service' : 'Tyre and brake check',
        due: days < 0 ? `${-days} days ago` : days === 0 ? 'Today' : `in ${days} days`,
        overdueDays: days < 0 ? -days : 0,
        sort: days,
      };
    })
    .sort((a, c) => a.sort - c.sort);

  return {
    period,
    periodLabel: periodLabel(period, customFrom, customTo),
    fleet: {
      total,
      active,
      inactive: total - active,
      onTrip: onTripIds.size,
      offTrip: total - onTripIds.size,
      utilizationPct: pct(usedIds.size, total),
    },
    fleetUtilization: { pct: pct(usedIds.size, total), used: usedIds.size, total },
    capacityUse: {
      pct: Math.round(avg(withLoad.map(t => ((t.loadKg as number) / (t.capacityKg as number)) * 100)) * 10) / 10,
      trips: withLoad.length,
    },
    onTime: { pct: pct(onTime, trips.length), trips: trips.length, series: onTimeSeries },
    deviations: {
      count: dev.length,
      pct: pct(dev.length, trips.length),
      trips: trips.length,
      byRoute: [...routeDev.entries()]
        .sort((a, c) => c[1] - a[1])
        .slice(0, 8)
        .map(([label, value]) => ({ label, value })),
    },
    delay: { avgMin: Math.round(avg(trips.map(t => Math.max(0, t.delayMin)))), series: delaySeries },
    stoppage: {
      count: stopCount,
      totalMin: Math.round(stopMin),
      rows: [...stopByVeh.entries()]
        .map(([id, x]) => ({ regNo: regOf.get(id) ?? id, stops: x.stops, totalMin: Math.round(x.totalMin) }))
        .sort((a, c) => c.totalMin - a.totalMin)
        .slice(0, 6),
    },
    alerts: {
      total: d.alerts.length,
      byType: [...byType.entries()].sort((a, c) => c[1] - a[1]).map(([label, value]) => ({ label, value })),
      bySeverity,
    },
    deviceUptime: { avgPct: Math.round(avg(uptime.map(u => u.uptimePct)) * 10) / 10, rows: uptime.slice(0, 6) },
    fuel: { available: false, reason: 'Not available: needs a fuel sensor (optional hardware, not fitted).' },
    safety: { avgScore: Math.round(avg(scored.map(x => x.score)) * 10) / 10, drivers: scored.slice(0, 5) },
    maintenance: {
      due: maint.filter(m => m.overdueDays === 0).length,
      overdue: maint.filter(m => m.overdueDays > 0).length,
      rows: maint.slice(0, 6).map(({ regNo, what, due, overdueDays }) => ({ regNo, what, due, overdueDays })),
      source: 'Source: India Post maintenance records (not connected yet)',
    },
  };
}

// ---- heat-maps ---------------------------------------------------------------------------------------

export function buildDelayHeat(d: ReportData, q: DelayHeatQuery, now: number): DelayHeatmap {
  const s = dopSettings();
  const today = startOfDay(now);
  const cols = q.columns === 'day' ? q.days : 24;
  const columns =
    q.columns === 'day'
      ? Array.from({ length: q.days }, (_, i) => dayLabel(today - (q.days - 1 - i) * DAY))
      : Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const rows = d.routes.map(r => ({
    routeId: r.id,
    routeName: r.name,
    cells: Array.from({ length: cols }, () => ({ trips: 0, late: 0, avgDelayMin: 0 }) as DelayCell),
  }));
  const byId = new Map(rows.map(r => [r.routeId, r]));
  for (const t of d.trips) {
    const row = byId.get(t.routeId);
    if (!row) continue;
    const when = dep(t);
    const i = q.columns === 'day' ? q.days - 1 - Math.round((today - startOfDay(when)) / DAY) : new Date(when).getHours();
    const c = row.cells[i];
    if (!c) continue;
    c.trips++;
    if (t.delayMin > s.onTimeGraceMin) c.late++;
    c.avgDelayMin += Math.max(0, t.delayMin);
  }
  rows.forEach(r => r.cells.forEach(c => (c.avgDelayMin = c.trips ? Math.round(c.avgDelayMin / c.trips) : 0)));
  return { columns, rows, lateMin: s.onTimeGraceMin };
}

export function buildViolationHeat(d: ReportData, q: ViolationQuery): ViolationHeatmap {
  const s = dopSettings();
  const table = new Map<string, number[]>();
  const add = (key: string, type: number, n = 1): void => {
    if (n <= 0) return;
    const row = table.get(key) ?? VIOLATION_TYPES.map(() => 0);
    row[type] += n;
    table.set(key, row);
  };
  const veh = new Map(d.vehicles.map(v => [v.id, v] as const));
  // zone = the hub the trip starts from (assumption: violations are counted at the trip's origin hub)
  const keyOf = (t: DopTrip): string => (q.dim === 'zone' ? `${t.from} (hub)` : q.dim === 'vehicle' ? t.regNo : t.routeName);
  const cutoff = startOfDay(d.now) - (q.days - 1) * DAY;
  for (const t of d.trips) {
    if (dep(t) < cutoff) continue;
    const f = d.facts[t.id];
    const k = keyOf(t);
    if (f) {
      add(k, 0, f.overspeedCount);
      add(k, 1, f.harshBraking + f.harshAccel + f.rashTurn);
      add(k, 3, f.halts.filter(h => (h.end - h.start) / MIN >= s.stoppageMin).length);
      if (f.movingMin >= s.maxContinuousDrivingMin) add(k, 5);
    }
    if (t.deviationKm !== null) add(k, 2);
    const h = new Date(dep(t)).getHours();
    const night =
      s.nightStartHour > s.nightEndHour ? h >= s.nightStartHour || h < s.nightEndHour : h >= s.nightStartHour && h < s.nightEndHour;
    if (night) add(k, 4);
  }
  for (const a of d.alerts) {
    if (!['SOS', 'POWER_CUT', 'TAMPER'].includes(a.type) || a.raisedAt < cutoff) continue;
    const v = veh.get(a.vehicleId);
    if (!v) continue;
    add(q.dim === 'zone' ? `${v.routeName.split(' - ')[0]} (hub)` : q.dim === 'vehicle' ? v.regNo : v.routeName, 6);
  }
  const rows = [...table.entries()]
    .map(([key, counts]) => ({ key, counts, total: counts.reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total);
  return { types: [...VIOLATION_TYPES], rows };
}

// ---- zones -------------------------------------------------------------------------------------------

function distM(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const rad = (x: number): number => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function inPolygon(p: LatLng, poly: LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
}

const mix = (a: LatLng, b: LatLng, f: number): LatLng => ({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f });

export function buildZoneMonitor(d: ReportData, now: number): ZoneMonitor {
  const zones: Omit<ZoneInfo, 'insideNow'>[] = [];
  const seen = new Set<string>();
  const stopZone = new Map<string, string>();
  const tolls: { routeName: string; name: string; seg: number; frac: number }[] = [];

  for (const r of d.routes) {
    r.stops.forEach((st, i) => {
      stopZone.set(`${r.id}|${st.name}`, `stop:${st.name}`);
      if (seen.has(st.name)) return;
      seen.add(st.name);
      const hub = i === 0 || i === r.stops.length - 1;
      zones.push({
        id: `stop:${st.name}`,
        name: st.name,
        type: hub ? 'hub' : 'checkpoint',
        shape: 'circle',
        circle: r.circle,
        centre: { lat: st.lat, lng: st.lng },
        radiusM: Math.max(st.radiusM, hub ? 400 : 250),
        polygon: null,
      });
    });
    if (r.stops.length >= 2) {
      const seg = Math.floor((r.stops.length - 1) / 2);
      const name = `${r.name.split(' - ')[0]} Toll Plaza (${r.id})`;
      zones.push({
        id: `toll:${r.id}`,
        name,
        type: 'toll',
        shape: 'circle',
        circle: r.circle,
        centre: mix(r.stops[seg], r.stops[seg + 1], 0.45),
        radiusM: 300,
        polygon: null,
      });
      tolls.push({ routeName: r.name, name, seg, frac: 0.45 });
    }
  }
  // restricted areas: sample polygons beside the first hubs (engineers draw the real ones in the Map module)
  d.routes.slice(0, 3).forEach((r, i) => {
    const o = r.stops[0];
    const c = { lat: o.lat + 0.035, lng: o.lng + 0.03 };
    const w = 0.012;
    zones.push({
      id: `restricted:${i}`,
      name: `Restricted area ${i + 1} (sample)`,
      type: 'restricted',
      shape: 'polygon',
      circle: r.circle,
      centre: c,
      radiusM: null,
      polygon: [
        { lat: c.lat - w, lng: c.lng - w },
        { lat: c.lat + w, lng: c.lng - w * 0.7 },
        { lat: c.lat + w * 0.8, lng: c.lng + w },
        { lat: c.lat - w, lng: c.lng + w * 0.9 },
      ],
    });
  });

  const withInside: ZoneInfo[] = zones.map(z => ({
    ...z,
    insideNow: d.vehicles.filter(v => (z.polygon ? inPolygon(v.position, z.polygon) : distM(v.position, z.centre) <= (z.radiusM ?? 0))).length,
  }));
  const zoneById = new Map(withInside.map(z => [z.id, z]));

  // events of the last 24 hours, from the real stop arrivals and departures of the trips
  const events: ZoneEvent[] = [];
  const since = now - DAY;
  const skipped: SkippedCheckpoint[] = [];
  for (const t of d.trips) {
    t.stops.forEach((st, i) => {
      const z = zoneById.get(stopZone.get(`${t.routeId}|${st.name}`) ?? '');
      if (!z) return;
      const middle = i > 0 && i < t.stops.length - 1;
      if (middle && st.scheduledArrival && st.scheduledArrival >= since && st.scheduledArrival < now && r01('skip' + t.id + st.name) < 0.12) {
        skipped.push({ tripId: t.id, regNo: t.regNo, routeName: t.routeName, checkpoint: st.name, plannedAt: st.scheduledArrival });
        return;
      }
      if (st.arrivedAt && st.arrivedAt >= since) {
        events.push({ id: `${t.id}:${i}:in`, at: st.arrivedAt, zoneId: z.id, zoneName: z.name, circle: z.circle, regNo: t.regNo, kind: 'entered', severity: 'info', authorised: true, dwellMin: null, plannedDwellMin: null });
      }
      if (st.departedAt && st.departedAt >= since && st.arrivedAt) {
        const dwell = Math.round((st.departedAt - st.arrivedAt) / MIN);
        const planned = st.scheduledArrival && st.scheduledDeparture ? Math.round((st.scheduledDeparture - st.scheduledArrival) / MIN) : null;
        const delayed = planned !== null && dwell > planned + 10;
        events.push({ id: `${t.id}:${i}:out`, at: st.departedAt, zoneId: z.id, zoneName: z.name, circle: z.circle, regNo: t.regNo, kind: delayed ? 'delayed' : 'left', severity: delayed ? 'warning' : 'info', authorised: true, dwellMin: dwell, plannedDwellMin: planned });
      }
    });
  }
  // sample data: a circle never shows an empty list of skipped checkpoints
  if (skipped.length === 0) {
    const t = d.trips.find(x => x.stops.some((st, i) => i > 0 && i < x.stops.length - 1 && st.scheduledArrival && st.scheduledArrival >= since && st.scheduledArrival < now));
    const i = t ? t.stops.findIndex((st, k) => k > 0 && k < t.stops.length - 1 && st.scheduledArrival && st.scheduledArrival >= since && st.scheduledArrival < now) : -1;
    if (t && i > 0) skipped.push({ tripId: t.id, regNo: t.regNo, routeName: t.routeName, checkpoint: t.stops[i].name, plannedAt: t.stops[i].scheduledArrival as number });
  }
  // unauthorised entries into restricted areas (sample)
  const restricted = withInside.filter(z => z.type === 'restricted');
  if (restricted.length && d.vehicles.length) {
    for (let k = 0; k < 5; k++) {
      const z = restricted[k % restricted.length];
      const v = d.vehicles[hash('u' + k) % d.vehicles.length];
      events.push({ id: `unauth:${k}`, at: now - (k * 3 + 1) * 37 * MIN, zoneId: z.id, zoneName: z.name, circle: z.circle, regNo: v.regNo, kind: 'unauthorised', severity: k % 2 === 0 ? 'critical' : 'warning', authorised: false, dwellMin: null, plannedDwellMin: null });
    }
  }
  events.sort((a, b) => b.at - a.at);

  // touchpoint adherence: the toll plaza and first checkpoints of each route, from the latest trip on it
  const touchpoints: TouchpointRow[] = [];
  for (const r of d.routes) {
    const trip = d.trips.filter(t => t.routeId === r.id && t.state !== 'scheduled').sort((a, b) => dep(b) - dep(a))[0];
    if (!trip) continue;
    const toll = tolls.find(x => x.routeName === r.name);
    const pass = (seg: number, frac: number): number | null => {
      const a = trip.stops[seg]?.scheduledDeparture;
      const b = trip.stops[seg + 1]?.scheduledArrival;
      return a && b ? Math.round(a + (b - a) * frac) : null;
    };
    const mk = (name: string, kind: 'toll' | 'checkpoint', planned: number | null, seg: number): void => {
      if (planned === null) return;
      const next = trip.stops[seg + 1];
      const reached = trip.state === 'completed' || next?.arrivedAt != null;
      touchpoints.push({
        routeName: r.name,
        touchpoint: name,
        kind,
        plannedAt: planned,
        actualAt: reached ? planned + Math.round(Math.max(0, trip.delayMin) * MIN * 0.8) + Math.round((r01('tp' + trip.id + name) - 0.5) * 4 * MIN) : null,
        onRoute: trip.deviationKm === null || r01('on' + trip.id + name) > 0.5,
      });
    };
    if (toll) mk(toll.name, 'toll', pass(toll.seg, toll.frac), toll.seg);
    r.stops.slice(1, -1).slice(0, 2).forEach((st, i) => mk(st.name, 'checkpoint', trip.stops[i + 1]?.scheduledArrival ?? null, i));
  }

  return {
    now,
    zones: withInside,
    vehicles: d.vehicles.map(v => ({ regNo: v.regNo, position: v.position, status: v.status })),
    events: events.slice(0, 150),
    skipped: skipped.sort((a, b) => b.plannedAt - a.plannedAt).slice(0, 15),
    touchpoints,
  };
}
