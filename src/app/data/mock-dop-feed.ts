import { AuthService } from '../core/auth.service';
import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable, Subscription, defer, delay, filter, map, merge, of, shareReplay, skip, throwError, timer } from 'rxjs';
import { DopFeed } from './dop-feed';
import { MisTemplate } from './mis.models';
import { buildMisResult, loadMisTemplates, misProblem, storeMisTemplates } from './mock-mis';
import { buildHubBoard, hubNames } from './hub-board.logic';
import { lateMin, onTimeGraceMin } from './dop-format';
import { TICKET_TARGET_HOURS, deviceIssues, healthLevel, needsTicket, spanText, ticketTimers } from './dop-device-rules';
import { lastPacketFields } from './dop-device-fields';
import { REPORTS, ReportResult, reportById, shiftOf } from './report-defs';
import { dopSettings } from './dop-settings';
import { CITY, CONTRACTORS, CIRCLE_REGION, HUB_NAME, PAIRS, Sched, VEHICLE_BY_TONNES, driverNames } from './mock-fleet-data';
import { DopScopeService } from './dop-scope.service';
import { DelayHeatQuery, DelayHeatmap, KpiQuery, KpiSet, ViolationHeatmap, ViolationQuery, ZoneMonitor } from './dashboard.models';
import { buildDelayHeat, buildKpis, buildViolationHeat, buildZoneMonitor, periodFrom, startOfDay } from './mock-dashboard';
import { mockAudit, mockConsents, mockDataRequests, mockDelivery, mockPrivacy, mockRecordConsent, mockSaveDelivery, mockSavePrivacy } from './mock-settings';
import { mockAvailable, mockCreateShareRequest, mockShareAction, mockShareRequests, seedShareRequests } from './mock-available';
import { AuditList, AuditQuery, ConsentList, ConsentQuery, ConsentRecord, DataRequest, DeliveryRules, PrivacySettings } from './settings.models';
import { AvailableList, AvailableQuery, NewShareRequest, ShareActionKind, ShareRequest } from './available.models';
import { DopSettings, dopSettings as currentSettings, saveDopSettings } from './dop-settings';
import { incidentTimers, levelName } from './dop-incident-rules';
import {
  ALERT_LABEL,
  AlertList,
  AlertQuery,
  AlertSeverity,
  AlertType,
  ConnectionState,
  ContactList,
  ContactQuery,
  ContactRole,
  DeviceList,
  DeviceQuery,
  DopAlert,
  DopContact,
  DopDevice,
  DopIncident,
  DopRoute,
  DopSnapshot,
  DopStop,
  DopTicket,
  DopTrack,
  DopTrip,
  DopVehicle,
  EventSeverity,
  FleetState,
  HubBoardData,
  INCIDENT_LABEL,
  IncidentAction,
  IncidentActionKind,
  IncidentList,
  IncidentQuery,
  IncidentStatus,
  IncidentType,
  InstallRequest,
  LatLng,
  LogEntry,
  NewIncident,
  NewTicket,
  Page,
  PageQuery,
  ReportData,
  ReportQuery,
  RouteDetail,
  RouteSettingsChange,
  ShiftView,
  SlaSummary,
  TICKET_LABEL,
  TicketAction,
  TicketActionKind,
  TicketList,
  TicketQuery,
  TicketStatus,
  TicketType,
  TrackEvent,
  TrackPoint,
  TripFacts,
  TripList,
  TripQuery,
  TripStop,
  VehicleStatus,
} from './dop.models';

/**
 * Sample data for the DoP screens, until the real device feed exists.
 *
 * Everything is worked out from the clock: each vehicle follows a repeating timetable (trip out,
 * layover at the hub, trip back), so the hub board, the map and the alerts always agree with each
 * other. All names, numbers and routes are made up.
 */

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const AVG_KMPH = 52;
const DWELL_MIN = 10; // planned halt at an intermediate stop
const LAYOVER_MIN = 90; // planned wait at a hub between trips
/**
 * How the real data reaches the screen. The ATL-440 is set to send one packet every 12 s while the
 * ignition is on (WEBSTART: 10 s on, 20 s off, 60 s on battery, 5 s in panic) and the packet then
 * needs about 5 s through the network, Boson and the platform. So a position on screen is never
 * newer than about 5 s and never older than about 17 s (plus the poll of the screen).
 */
const PACKET_MS = 12_000;
const PACKET_OFF_MS = 20_000;
const PIPELINE_MS = 5_000;
/** The time of a vehicle's newest packet that has reached the platform by `now`. */
function latestPacket(vehicleIndex: number, now: number, intervalMs: number): number {
  const phase = (vehicleIndex * 1700) % intervalMs; // devices are not in step with each other
  const t = now - PIPELINE_MS;
  return t - ((((t - phase) % intervalMs) + intervalMs) % intervalMs);
}
const ACK_MS = 5 * MIN; // tender: alerts acknowledged within 5 minutes
const TICK_MS = 2000;
const PAST_WINDOW = 24 * HOUR;
const TRACK_STEP_MS = 20_000;
const FUTURE_WINDOW = 24 * HOUR;
const ALERT_KEEP = 24 * HOUR;
const ALERT_WINDOW = 20 * MIN;
const OFFLINE_WINDOW = 45 * MIN;
const OFFLINE_CHANCE = 0.0006; // chance that a device is silent in any 45-minute window (a short drop-out)
const LONG_OFFLINE_CHANCE = 0.004; // chance that a device has a long outage (1.5 to 3.5 days) in any 5-day period
const OFFLINE_EPOCH = 5 * DAY;

/** How a vehicle moves on one leg: when it halts, and how its speed varies across the leg. */
interface Leg {
  dep: number;
  arr: number;
  km: number;
  haltStart: number;
  haltEnd: number;
  buckets: number[];
}

/** Planned times of one schedule, in minutes after leaving the origin, stops in travel order. */
interface Plan {
  arr: number[];
  dep: number[];
  dur: number;
  /** Departure time of day, minutes after midnight. */
  startMin: number;
}

interface RouteSeed {
  id: string;
  name: string;
  color: string;
  circle: string;
  prefix: string;
  rto: number[];
  km: number;
  tonnes: number;
  vehicles: number;
  stops: [string, number, number][];
  fwd: Plan;
  rev: Plan;
  /** Days after which the same vehicle starts the forward schedule again (it runs forward, rests, runs back, rests). */
  cycleDays: number;
  /** Start of the reverse schedule, minutes after midnight of the cycle's first day. */
  revOffMin: number;
}

const hm = (t: string): number => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

/** A tender schedule as minutes after departure. Times run on past midnight into day 2 (or 3). */
function planOf(sc: Sched): Plan {
  const start = hm(sc.dep);
  let t = start;
  const adv = (x: number): number => {
    while (x < t) x += 1440;
    t = x;
    return x;
  };
  const arr = [0];
  const dep = [0];
  for (const [, a, d] of sc.via) {
    arr.push(adv(hm(a)) - start);
    dep.push(adv(hm(d)) - start);
  }
  const end = adv(hm(sc.arr)) - start;
  arr.push(end);
  dep.push(end);
  return { arr, dep, dur: end, startMin: start };
}

const ROUTE_COLORS = [
  '#FFE600', // High-vis Neon Yellow (clearly visible on satellite)
  '#00E5FF', // Electric Cyan
  '#FB923C', // Bright Amber Orange
  '#00E676', // High-Vis Neon Green
  '#F43F5E', // Vivid Coral
  '#38BDF8', // Vivid Sky Blue
  '#FBBF24', // Warm Gold
  '#E879F9', // Bright Fuchsia
  '#A3E635', // Lime Yellow
  '#22D3EE', // Bright Turquoise
];
const stopName = (c: string): string => HUB_NAME[c] ?? c;

const SEEDS: RouteSeed[] = PAIRS.map((p, i) => {
  const fwd = planOf(p.fwd);
  const rev = planOf(p.rev);
  // The vehicle rests LAYOVER_MIN at each end and then takes the next schedule (sample data: the vehicles run round the clock,
  // so the road and the hubs are never empty; the first vehicle of a route still leaves at the tender time).
  const revStart = fwd.startMin + fwd.dur + LAYOVER_MIN;
  const next = Math.ceil((revStart + rev.dur + LAYOVER_MIN) / 5) * 5;
  const cities = [p.fwd.from, ...p.fwd.via.map(x => x[0]), p.fwd.to];
  return {
    id: `S${p.fwd.no}`,
    name: `${p.fwd.from} - ${p.fwd.to} (${p.fwd.no}/${p.rev.no})`,
    color: ROUTE_COLORS[i % ROUTE_COLORS.length],
    circle: p.circle,
    prefix: p.state,
    rto: p.rto,
    km: p.km,
    tonnes: p.tonnes,
    vehicles: p.vehicles,
    stops: cities.map(c => [stopName(c), CITY[c][0], CITY[c][1]] as [string, number, number]),
    fwd,
    rev,
    cycleDays: (next - fwd.startMin) / 1440,
    revOffMin: revStart,
  };
});

const DEFAULT_RADIUS_M = 200;
const SETTINGS_KEY = 'dop.routeSettings';


interface SavedSettings {
  radii: Record<string, Record<string, number>>;
  drivers: Record<string, { name: string; phone: string | null }>;
}

// ---- incident register (demo) ----------------------------------------------

const INCIDENTS_KEY = 'dop.incidents';

interface ManualIncident {
  id: string;
  vehicleId: string;
  type: IncidentType;
  note: string;
  openedAt: number;
  by: string;
}

/** What people did to an incident, on top of what the demo history already says. */
interface IncidentState {
  status?: IncidentStatus;
  acknowledgedAt?: number;
  forcedLevel?: 1 | 2 | 3;
  resolvedAt?: number;
  resolution?: string;
  vendorTicket?: string;
  actions: IncidentAction[];
}

interface SavedIncidents {
  manual: ManualIncident[];
  state: Record<string, IncidentState>;
}

// ---- vendor tickets (demo) ----------------------------------------------------

const TICKETS_KEY = 'dop.tickets';

interface ManualTicket {
  id: string;
  code: string;
  vehicleId: string;
  type: TicketType;
  note: string;
  openedAt: number;
  by: string;
}

/** What people did to a ticket, on top of the demo history. */
interface TicketState {
  status?: TicketStatus;
  vendorRef?: string | null;
  resolvedAt?: number | null;
  resolution?: string | null;
  actions: TicketAction[];
}

interface SavedTickets {
  manual: ManualTicket[];
  state: Record<string, TicketState>;
}

interface IncidentSeed {
  id: string;
  code: string;
  vehicleId: string;
  type: IncidentType;
  severity: 'critical' | 'warning';
  source: 'alert' | 'deviation' | 'manual';
  detail: string;
  openedAt: number;
  by: string;
  /** Sample data: how long the incident stays unresolved. */
  holdMs?: number;
}

/** The five alerts the platform works out from zones, checkpoints and driving hours. They are made up in the sample data. */
const NEW_ALERT_KINDS: [AlertType, AlertSeverity][] = [
  ['ZONE_ENTRY_EXIT', 'critical'],
  ['ZONE_DELAY', 'warning'],
  ['SKIPPED_CHECKPOINT', 'critical'],
  ['NIGHT_DRIVING', 'warning'],
  ['CONTINUOUS_DRIVING', 'warning'],
];
const PLATFORM_ALERT_NOTE = {
  ZONE_ENTRY_EXIT: 'The vehicle entered or left a geofenced zone without authorisation.',
  ZONE_DELAY: 'The vehicle stayed in a geofenced zone longer than planned.',
  SKIPPED_CHECKPOINT: 'The vehicle did not stop at a planned checkpoint.',
  NIGHT_DRIVING: 'The vehicle was moving in the restricted night hours.',
  CONTINUOUS_DRIVING: 'The vehicle drove without a break for longer than the safe limit.',
};

/** Night driving happens at night and continuous driving needs time to build up: moves the sample alert to a fitting time. */
function fitAlertTime(type: AlertType, raisedAt: number): number {
  if (type !== 'NIGHT_DRIVING') return raisedAt;
  const s = dopSettings();
  const d = new Date(raisedAt);
  const len = ((s.nightEndHour - s.nightStartHour + 24) % 24) || 8;
  d.setHours((s.nightStartHour + Math.floor(((raisedAt / 60_000) % 997) / 997 * len)) % 24, 5 + (raisedAt % 50), 0, 0);
  return d.getTime();
}

const CALL_NOTES: Record<IncidentType, string[]> = {
  SOS: [
    'Driver reached: panic button pressed by mistake, he is safe.',
    'Driver reached: confirmed safe, stopped for a roadside police check.',
    'Local police informed. Driver is safe and moving again.',
  ],
  TAMPER: [
    'Driver reached: device cover was opened during a service visit, no damage.',
    'Technician sent to inspect the device.',
  ],
  POWER_CUT: [
    'Driver reached: battery cable was loose, reconnected.',
    'Vehicle is at the workshop, power will be restored.',
  ],
  DEVICE_FAULT: [
    'Driver reached: vehicle was in a no-signal area.',
    'Device restarted from the platform.',
  ],
  ROUTE_DEVIATION: [
    'Driver reached: diversion because of road work.',
    'Driver reached: took a bypass to avoid a traffic jam.',
  ],
  LONG_STOPPAGE: [
    'Driver reached: waiting for loading at the exchange office.',
    'Vehicle broke down, replacement vehicle being arranged.',
  ],
  ZONE_ENTRY_EXIT: [
    'Driver reached: entered the hub area for an approved loading.',
    'Driver reached: took a wrong exit, back on the route.',
  ],
  ZONE_DELAY: [
    'Driver reached: waiting for bags to be loaded at the hub.',
    'Hub in-charge confirmed a delay in the sorting.',
  ],
  SKIPPED_CHECKPOINT: [
    'Driver reached: the checkpoint office was closed, he went on.',
    'Driver reached: he missed the turn to the checkpoint.',
  ],
  NIGHT_DRIVING: [
    'Driver reached: this is the approved night run.',
    'Driver reached: running late, he was asked to halt for the night.',
  ],
  CONTINUOUS_DRIVING: [
    'Driver reached: he will stop for a rest at the next halt.',
    'Second driver took over the wheel.',
  ],
  OTHER: ['Driver contacted.'],
};

const RESOLUTIONS: Record<IncidentType, string[]> = {
  SOS: ['Closed: false alarm.', 'Closed: driver safe, no help needed.'],
  TAMPER: ['Closed: cover refitted, device checked.', 'Closed: no damage found.'],
  POWER_CUT: ['Closed: power restored.', 'Closed: cable fixed by the technician.'],
  DEVICE_FAULT: ['Closed: device back online.', 'Closed: device restarted, data resumed.'],
  ROUTE_DEVIATION: ['Closed: approved diversion.', 'Closed: back on the planned route.'],
  LONG_STOPPAGE: ['Closed: vehicle moving again.', 'Closed: replacement vehicle took over.'],
  ZONE_ENTRY_EXIT: ['Closed: entry was approved.', 'Closed: vehicle back on the planned route.'],
  ZONE_DELAY: ['Closed: vehicle left the zone.', 'Closed: delay explained by the hub.'],
  SKIPPED_CHECKPOINT: ['Closed: checkpoint covered on the way back.', 'Closed: reason noted.'],
  NIGHT_DRIVING: ['Closed: approved night run.', 'Closed: driver halted for the night.'],
  CONTINUOUS_DRIVING: ['Closed: driver took a rest break.', 'Closed: second driver took over.'],
  OTHER: ['Closed.'],
};

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Stable pseudo-random number in [0, 1) from two integers. */
function rnd(a: number, b: number): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function km(a: LatLng, b: LatLng): number {
  const R = 6371;
  const rad = (d: number): number => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function bearing(a: LatLng, b: LatLng): number {
  const rad = (d: number): number => (d * Math.PI) / 180;
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

interface RouteModel {
  route: DopRoute;
  /** Distance of each segment i -> i+1, km. */
  segKm: number[];
  /** Tender timetable of the two directions (forward, then back). */
  plan: [Plan, Plan];
  cycleMs: number;
  fwdOff: number;
  revOff: number;
  seed: RouteSeed;
}

interface VehicleModel {
  index: number;
  id: string;
  regNo: string;
  route: RouteModel;
  /** Start of leg 0, epoch ms (can be in the past or future). */
  phase: number;
  /** Extra vehicles on a schedule leave a few minutes after the first one. */
  shiftMs: number;
  /** 1 = runs every cycle; more = a spare that runs only now and then. */
  gap: number;
  legDur: number;
  driverName: string;
  driverPhone: string | null;
  driverLicence: string;
  ownership: 'hired' | 'departmental';
  contractor: string;
  vehicleType: string;
  deviceImei: string;
  batteryV: number;
  capacityKg: number;
  /** Coverage role in its circle (sample data): which vehicles carry a long outage, a weak battery or a ticket history. */
  role: '' | 'offA' | 'offB' | 'warn' | 'tkRes' | 'tkOpen';
  circle: string;
}

interface ModelState {
  position: LatLng;
  heading: number;
  speedKmph: number;
  status: VehicleStatus;
  nextStop: string;
  etaMin: number | null;
}

@Injectable({ providedIn: 'root' })
export class MockDopFeed extends DopFeed implements OnDestroy {
  private routeModels: RouteModel[] = SEEDS.map(s => this.buildRoute(s));
  private vehicles: VehicleModel[] = this.buildFleet();
  /** Vehicles of each circle, in fleet order (the sample data uses it to give every circle a steady supply of alerts, incidents and log entries). */
  private circleFleet: Map<string, VehicleModel[]> = this.groupByCircle();
  private circleNames: string[] = [...this.circleFleet.keys()].sort();
  private seededSchedules = this.seedSchedules();
  private acked = new Map<string, number>();
  /** Settings changed on the routes screen. Demo: kept in this browser only. */
  private saved: SavedSettings = this.loadSettings();
  /** Incidents logged by hand and what was done on them. Demo: kept in this browser only. */
  private inc: SavedIncidents = this.loadIncidents();
  /** Vendor tickets raised by hand and what was done on them. Demo: kept in this browser only. */
  private tk: SavedTickets = this.loadTickets();
  /** Which circle the screens show. Demo: the sample data is filtered here; the real feed filters on the server. */
  private scope = inject(DopScopeService);
  private circlesInit = (this.scope.circles = [...new Set(SEEDS.map(x => x.circle))].sort());
  private scopeSub: Subscription = this.scope.circle$.pipe(skip(1)).subscribe(() => {
    this.stale(); // the cached fleet belongs to the old circle: rebuild it now, not after up to 3 s
    this.emit();
  });
  /** Demo only: a new alert every minute or so, so the pop-up notifications can be seen. */
  private demoAlerts: Omit<DopAlert, 'acknowledgedAt'>[] = [];
  private nextDemoAt = Date.now() + 35_000;
  private timer: ReturnType<typeof setInterval> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;

  private snapshotSubject = new BehaviorSubject<DopSnapshot>(
    this.buildSnapshot(Date.now())
  );
  private connectionSubject = new BehaviorSubject<ConnectionState>('connecting');

  readonly isSample: boolean = true;
  readonly snapshot$: Observable<DopSnapshot> =
    this.snapshotSubject.asObservable();
  readonly connection$: Observable<ConnectionState> =
    this.connectionSubject.asObservable();

  connect(): void {
    if (this.timer) return;
    this.connectionSubject.next('connecting');
    this.connectTimer = setTimeout(
      () => this.connectionSubject.next('live'),
      600
    );
    this.timer = setInterval(() => this.emit(), TICK_MS);
    this.emit();
  }

  disconnect(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.timer = null;
    this.connectTimer = null;
  }

  private doAcknowledge(alertId: string): void {
    if (!this.acked.has(alertId)) this.acked.set(alertId, Date.now());
    this.emit();
  }

  private doSaveRouteSettings(change: RouteSettingsChange): void {
    this.saved.radii[change.routeId] = { ...change.stopRadii };
    for (const d of change.drivers) {
      this.saved.drivers[d.vehicleId] = { name: d.name, phone: d.phone };
    }
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.saved));
    } catch {
      /* private mode: the change lasts until the page is reloaded */
    }
    this.emit();
  }

  private loadSettings(): SavedSettings {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) return { radii: {}, drivers: {}, ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return { radii: {}, drivers: {} };
  }

  /** The route with any saved geofence sizes applied. */
  private routeWithSettings(route: DopRoute): DopRoute {
    const radii = this.saved.radii[route.id];
    if (!radii) return route;
    return {
      ...route,
      stops: route.stops.map(s => ({ ...s, radiusM: radii[s.name] ?? s.radiusM })),
    };
  }

  // ---- incident register --------------------------------------------------

  private doLogIncident(input: NewIncident, by: string): string {
    const id = `INC-M-${Date.now()}`;
    this.inc.manual.push({
      id,
      vehicleId: input.vehicleId,
      type: input.type,
      note: input.note,
      openedAt: Date.now(),
      by,
    });
    this.persistIncidents();
    this.emit();
    return id;
  }

  private doIncidentAction(
    incidentId: string,
    kind: Exclude<IncidentActionKind, 'opened'>,
    text: string,
    by: string
  ): void {
    const now = Date.now();
    const cur = this.snapshotSubject.value.incidents.find(i => i.id === incidentId);
    if (!cur || cur.status === 'resolved') return;
    const st: IncidentState = this.inc.state[incidentId] ?? { actions: [] };
    const push = (k: IncidentActionKind, t: string): void => {
      st.actions.push({ at: now, by, kind: k, text: t });
    };
    // any action means somebody has taken it up
    const takeUp = (): void => {
      if (cur.acknowledgedAt === null && st.acknowledgedAt === undefined) {
        st.acknowledgedAt = now;
        push('acknowledge', 'Acknowledged');
      }
      if (cur.status === 'open' && st.status === undefined) st.status = 'in-progress';
    };

    switch (kind) {
      case 'acknowledge':
        takeUp();
        break;
      case 'call':
      case 'note':
        takeUp();
        push(kind, text);
        break;
      case 'escalate': {
        takeUp();
        const next = Math.min(3, incidentTimers(cur, now).level + 1) as 1 | 2 | 3;
        st.forcedLevel = next;
        push('escalate', `Escalated to ${levelName(cur.type, next)}${text ? `: ${text}` : ''}`);
        break;
      }
      case 'vendor': {
        takeUp();
        st.vendorTicket = `PMU-${1000 + (now % 9000)}`;
        push('vendor', `Vendor PMU ticket ${st.vendorTicket} raised${text ? `: ${text}` : ''}`);
        break;
      }
      case 'resolve':
        takeUp();
        st.status = 'resolved';
        st.resolvedAt = now;
        st.resolution = text;
        push('resolve', text);
        break;
    }
    this.inc.state[incidentId] = st;
    this.persistIncidents();
    this.emit();
  }

  // ---- device health and vendor tickets (demo) ---------------------------

  /** A device that lost its GPS fix for a while (under 1 % of devices in any half hour). */
  private gpsLost(v: VehicleModel, now: number): boolean {
    return rnd(v.index, Math.floor(now / (30 * MIN)) * 3 + 5) < 0.008;
  }

  /** Mobile network signal as the device reports it (0 to 31): steady per vehicle, a few weak spots. */
  private gsmSignal(v: VehicleModel, now: number): number {
    const weak = rnd(v.index, 22) < 0.012;
    const base = weak ? 3 + rnd(v.index, 23) * 5 : 13 + rnd(v.index, 21) * 13;
    const wiggle = (rnd(v.index, Math.floor(now / HOUR) + 40) - 0.5) * 4;
    return Math.max(weak ? 0 : 11, Math.min(28, Math.round(base + wiggle)));
  }

  private doRaiseTicket(input: NewTicket, by: string): string {
    const n = this.tk.manual.length + 1;
    const id = `VT-M-${Date.now()}`;
    this.tk.manual.push({
      id,
      code: `VT-${2000 + n}`,
      vehicleId: input.vehicleId,
      type: input.type,
      note: input.note,
      openedAt: Date.now(),
      by,
    });
    this.persistTickets();
    this.emit();
    return id;
  }

  private doTicketAction(
    ticketId: string,
    kind: Exclude<TicketActionKind, 'opened'>,
    text: string,
    by: string
  ): void {
    const now = Date.now();
    const cur = this.snapshotSubject.value.tickets.find(t => t.id === ticketId);
    if (!cur) return;
    if (cur.status === 'resolved' && kind !== 'reopen') return;
    const st: TicketState = this.tk.state[ticketId] ?? { actions: [] };
    const push = (k: TicketActionKind, t: string): void => {
      st.actions.push({ at: now, by, kind: k, text: t });
    };
    switch (kind) {
      case 'note':
        push('note', text);
        break;
      case 'vendor-ref':
        st.vendorRef = text;
        st.status = 'with-vendor';
        push('vendor-ref', `Vendor ticket number ${text}`);
        break;
      case 'resolve':
        st.status = 'resolved';
        st.resolvedAt = now;
        st.resolution = text;
        push('resolve', text);
        break;
      case 'reopen':
        st.status = cur.vendorRef || st.vendorRef ? 'with-vendor' : 'open';
        st.resolvedAt = null;
        st.resolution = null;
        push('reopen', text || 'Reopened');
        break;
    }
    this.tk.state[ticketId] = st;
    this.persistTickets();
    this.emit();
  }

  private loadTickets(): SavedTickets {
    try {
      const raw = localStorage.getItem(TICKETS_KEY);
      if (raw) return { manual: [], state: {}, ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return { manual: [], state: {} };
  }

  private persistTickets(): void {
    try {
      localStorage.setItem(TICKETS_KEY, JSON.stringify(this.tk));
    } catch {
      /* private mode: the change lasts until the page is reloaded */
    }
  }

  /**
   * Vendor tickets: some devices have a believable history (older ones mostly fixed), plus the
   * tickets people raised on the screen and everything they did on any ticket.
   */
  private buildTickets(now: number): DopTicket[] {
    const types: TicketType[] = ['OFFLINE', 'POWER_CUT', 'GPS', 'BATTERY', 'SIGNAL', 'TAMPER', 'OFFLINE'];
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const noon = dayStart.getTime() + 12 * HOUR;
    const anchor = noon > now ? noon - DAY : noon; // stable history that is never in the future
    const out: DopTicket[] = [];

    const make = (
      id: string,
      code: string,
      v: VehicleModel,
      type: TicketType,
      detail: string,
      openedAt: number,
      openedBy: string,
      seedActions: TicketAction[],
      seedStatus: TicketStatus,
      seedRef: string | null,
      seedResolvedAt: number | null,
      seedResolution: string | null
    ): void => {
      const st = this.tk.state[id];
      const status = st?.status ?? seedStatus;
      const resolvedAt = st && 'resolvedAt' in st ? (st.resolvedAt ?? null) : seedResolvedAt;
      const resolution = st && 'resolution' in st ? (st.resolution ?? null) : seedResolution;
      out.push({
        id,
        code,
        vehicleId: v.id,
        regNo: v.regNo,
        routeName: v.route.route.name,
        deviceImei: v.deviceImei,
        type,
        detail,
        openedAt,
        openedBy,
        status,
        vendorRef: st?.vendorRef ?? seedRef,
        resolvedAt: status === 'resolved' ? resolvedAt : null,
        resolution: status === 'resolved' ? resolution : null,
        actions: [...seedActions, ...(st?.actions ?? [])].sort((a, b) => a.at - b.at),
      });
    };

    this.vehicles.forEach(v => {
      if (v.role === 'warn') return; // keeps a device that needs a ticket in every circle
      const forced = v.role === 'offA' || v.role === 'offB' || v.role === 'tkRes' || v.role === 'tkOpen';
      if (!forced && rnd(v.index, 4001) >= 0.22) return;
      const ageH = forced ? (v.role === 'tkRes' ? 30 + Math.floor(rnd(v.index, 4002) * 100) : 3 + Math.floor(rnd(v.index, 4002) * 30)) : 1 + Math.floor(Math.pow(rnd(v.index, 4002), 2.3) * 150);
      const openedAt = anchor - ageH * HOUR;
      if (openedAt > now - 20 * MIN) return;
      const type: TicketType = v.role === 'offA' ? 'OFFLINE' : v.role === 'offB' ? 'SIGNAL' : v.role === 'tkOpen' ? 'GPS' : types[Math.floor(rnd(v.index, 4003) * types.length)];
      const target = TICKET_TARGET_HOURS[type];
      const slow = !forced && rnd(v.index, 4007) < 0.09; // about one fix in eleven overshoots the target
      const fixH = slow ? target * (1.1 + rnd(v.index, 4008) * 0.6) : target * (0.15 + rnd(v.index, 4006) * 0.8);
      const solved = v.role === 'tkRes' ? true : v.role === 'offA' || v.role === 'offB' || v.role === 'tkOpen' ? false : now - openedAt > fixH * HOUR && rnd(v.index, 4004) > 0.1;
      const withVendor = solved || v.role === 'offA' || v.role === 'tkOpen' || (v.role !== 'offB' && rnd(v.index, 4005) < 0.55);
      const ref = withVendor ? `PMU-${4000 + v.index * 7}` : null;
      const resolvedAt = solved ? openedAt + fixH * HOUR : null;
      const actions: TicketAction[] = [
        { at: openedAt, by: 'Control room', kind: 'opened', text: `${TICKET_LABEL[type]} on ${v.regNo}` },
      ];
      if (ref) {
        actions.push({ at: openedAt + 25 * MIN, by: 'Control room', kind: 'vendor-ref', text: `Vendor ticket number ${ref}` });
      }
      if (resolvedAt) {
        actions.push({ at: resolvedAt, by: 'Vendor PMU', kind: 'resolve', text: 'Visited the vehicle and fixed the device. Confirmed data on the platform.' });
      }
      make(
        `VT-S-${v.id}`,
        `VT-${1000 + v.index}`,
        v,
        type,
        `${TICKET_LABEL[type]} reported for device ${v.deviceImei}`,
        openedAt,
        'Control room',
        actions,
        solved ? 'resolved' : withVendor ? 'with-vendor' : 'open',
        ref,
        resolvedAt,
        solved ? 'Visited the vehicle and fixed the device. Confirmed data on the platform.' : null
      );
    });

    this.tk.manual.forEach(m => {
      const v = this.vehicles.find(x => x.id === m.vehicleId);
      if (!v) return;
      make(
        m.id,
        m.code,
        v,
        m.type,
        m.note,
        m.openedAt,
        m.by,
        [{ at: m.openedAt, by: m.by, kind: 'opened', text: m.note }],
        'open',
        null,
        null,
        null
      );
    });
    return out.sort((a, b) => b.openedAt - a.openedAt);
  }

  private loadIncidents(): SavedIncidents {
    try {
      const raw = localStorage.getItem(INCIDENTS_KEY);
      if (raw) return { manual: [], state: {}, ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return { manual: [], state: {} };
  }

  private persistIncidents(): void {
    try {
      localStorage.setItem(INCIDENTS_KEY, JSON.stringify(this.inc));
    } catch {
      /* private mode: the change lasts until the page is reloaded */
    }
  }

  /**
   * The register: critical device alerts and route deviations are logged automatically, and
   * people can log more by hand. Older ones come with a believable history for the demo.
   */
  private buildIncidents(
    alerts: DopAlert[],
    trips: DopTrip[],
    vehicles: DopVehicle[],
    now: number,
    range: [number, number]
  ): DopIncident[] {
    const byId = new Map(vehicles.map(v => [v.id, v] as const));
    const seeds: IncidentSeed[] = [];

    const fromAlert: Partial<Record<DopAlert['type'], IncidentType>> = {
      SOS: 'SOS',
      TAMPER: 'TAMPER',
      POWER_CUT: 'POWER_CUT',
      OFFLINE: 'DEVICE_FAULT',
      STOPPAGE: 'LONG_STOPPAGE',
      ZONE_ENTRY_EXIT: 'ZONE_ENTRY_EXIT',
      ZONE_DELAY: 'ZONE_DELAY',
      SKIPPED_CHECKPOINT: 'SKIPPED_CHECKPOINT',
      NIGHT_DRIVING: 'NIGHT_DRIVING',
      CONTINUOUS_DRIVING: 'CONTINUOUS_DRIVING',
    };
    for (const a of alerts) {
      const type = fromAlert[a.type];
      if (!type) continue;
      // Not every silent device or platform alert needs an incident: the operator logs the ones that last or matter.
      const share = a.type === 'OFFLINE' ? 30 : a.severity === 'critical' && !(a.type in PLATFORM_ALERT_NOTE) ? 100 : 15;
      if (hashStr(a.id + ':inc') % 100 >= share) continue;
      seeds.push({
        id: `INC-${a.id}`,
        code: `INC-${10000 + (hashStr(a.id) % 90000)}`,
        vehicleId: a.vehicleId,
        type,
        severity: a.severity === 'critical' ? 'critical' : 'warning',
        source: 'alert',
        detail:
          type === 'DEVICE_FAULT'
            ? 'The tracking device has not reported for more than 15 minutes.'
            : type === 'LONG_STOPPAGE'
              ? 'The vehicle has been halted away from a stop for longer than allowed.'
              : type in PLATFORM_ALERT_NOTE
              ? PLATFORM_ALERT_NOTE[type as keyof typeof PLATFORM_ALERT_NOTE]
              : 'Raised by the vehicle device and logged automatically.',
        openedAt: a.raisedAt,
        by: 'System',
      });
    }

    for (const t of trips) {
      if (t.deviationKm === null || t.deviationKm < dopSettings().deviationKm) continue;
      const cut = t.id.lastIndexOf('-L');
      const v = this.vehicles.find(x => x.id === t.vehicleId);
      const k = Number(t.id.slice(cut + 2));
      const dev = v ? this.deviationFor(v, k, t.stops.length) : null;
      if (!dev) continue;
      const dep = t.stops[dev.seg].expectedDeparture as number;
      const arr = t.stops[dev.seg + 1].expectedArrival as number;
      seeds.push({
        id: `INC-DEV-${t.id}`,
        code: `INC-${10000 + (hashStr(t.id) % 90000)}`,
        vehicleId: t.vehicleId,
        type: 'ROUTE_DEVIATION',
        severity: t.deviationKm >= 5 ? 'critical' : 'warning',
        source: 'deviation',
        detail: `Went up to ${t.deviationKm} km away from the planned route (${t.routeName}).`,
        openedAt: dep + dev.s * (arr - dep),
        by: 'System',
      });
    }

    seeds.push(...this.coverIncidents(range[0], range[1], now));

    this.inc.manual.forEach((m, i) =>
      seeds.push({
        id: m.id,
        code: `INC-M${String(i + 1).padStart(3, '0')}`,
        vehicleId: m.vehicleId,
        type: m.type,
        severity: m.type === 'OTHER' || m.type === 'LONG_STOPPAGE' ? 'warning' : 'critical',
        source: 'manual',
        detail: m.note,
        openedAt: m.openedAt,
        by: m.by,
      })
    );

    const out: DopIncident[] = [];
    for (const s of seeds) {
      const v = byId.get(s.vehicleId);
      if (!v || s.openedAt > now) continue;
      out.push(this.composeIncident(s, v, now));
    }
    return out.sort((a, b) => b.openedAt - a.openedAt);
  }

  private composeIncident(s: IncidentSeed, v: DopVehicle, now: number): DopIncident {
    const st = this.inc.state[s.id];
    const h = hashStr(s.id);
    const actions: IncidentAction[] = [
      {
        at: s.openedAt,
        by: s.by,
        kind: 'opened',
        text: s.source === 'manual' ? `Logged: ${s.detail}` : s.detail,
      },
    ];

    // demo history for incidents that are not new
    let status: IncidentStatus = 'open';
    let acknowledgedAt: number | null = null;
    let resolvedAt: number | null = null;
    let resolution: string | null = null;
    if (s.holdMs !== undefined && s.source !== 'manual') {
      const ackAt = s.openedAt + (1 + Math.floor(rnd(h, 12) * 4)) * MIN;
      if (now >= ackAt) {
        acknowledgedAt = ackAt;
        status = 'in-progress';
        actions.push({ at: ackAt, by: 'Operator', kind: 'acknowledge', text: 'Acknowledged' });
        const callAt = ackAt + 3 * MIN;
        if (callAt <= now) actions.push({ at: callAt, by: 'Operator', kind: 'call', text: CALL_NOTES[s.type][h % CALL_NOTES[s.type].length] });
      }
      if (now >= s.openedAt + s.holdMs && acknowledgedAt !== null) {
        resolvedAt = s.openedAt + s.holdMs;
        status = 'resolved';
        resolution = RESOLUTIONS[s.type][h % RESOLUTIONS[s.type].length];
        actions.push({ at: resolvedAt, by: 'Floor manager', kind: 'resolve', text: resolution });
      }
    } else if (s.source !== 'manual' && now - s.openedAt > 40 * MIN) {
      const r = rnd(h, 11);
      const ackAt = s.openedAt + (1 + Math.floor(rnd(h, 12) * 4)) * MIN;
      const resAt = s.openedAt + (12 + Math.floor(rnd(h, 13) * 170)) * MIN;
      const calls = CALL_NOTES[s.type];
      const ress = RESOLUTIONS[s.type];
      // Most incidents get solved. A few older ones stay stuck, and almost none go unnoticed.
      const age = now - s.openedAt;
      const solvedShare = age > 8 * HOUR ? 1 : age > 3 * HOUR ? 0.95 : 0.75;
      // a few route deviations are never closed (the driver was not reached): they breach the solving time
      const unsolved = s.source === 'deviation' && rnd(h, 14) < 0.08;
      if (r < 0.985) {
        acknowledgedAt = ackAt;
        status = 'in-progress';
        actions.push({ at: ackAt, by: 'Operator', kind: 'acknowledge', text: 'Acknowledged' });
        const callAt = ackAt + 3 * MIN;
        if (callAt <= now) {
          actions.push({ at: callAt, by: 'Operator', kind: 'call', text: calls[h % calls.length] });
        }
        if (!unsolved && r < solvedShare && resAt <= now) {
          status = 'resolved';
          resolvedAt = resAt;
          resolution = ress[h % ress.length];
          actions.push({ at: resAt, by: 'Floor manager', kind: 'resolve', text: resolution });
        }
      }
    }

    // what people did in this session overrides the demo history
    if (st) {
      if (st.acknowledgedAt !== undefined) acknowledgedAt = st.acknowledgedAt;
      if (st.status) status = st.status;
      if (st.resolvedAt !== undefined) resolvedAt = st.resolvedAt;
      if (st.resolution !== undefined) resolution = st.resolution;
      actions.push(...st.actions);
    }
    actions.sort((a, b) => a.at - b.at);

    return {
      id: s.id,
      code: s.code,
      vehicleId: v.id,
      regNo: v.regNo,
      routeName: v.routeName,
      driverName: v.driverName,
      driverPhone: v.driverPhone,
      type: s.type,
      severity: s.severity,
      source: s.source,
      detail: s.detail,
      openedAt: s.openedAt,
      acknowledgedAt,
      status,
      forcedLevel: st?.forcedLevel ?? null,
      resolvedAt,
      resolution,
      vendorTicket: st?.vendorTicket ?? null,
      actions,
    };
  }

  ngOnDestroy(): void {
    this.scopeSub.unsubscribe();
    this.disconnect();
  }

  private emit(): void {
    const now = Date.now();
    if (now >= this.nextDemoAt) {
      this.addDemoAlert(now);
      this.nextDemoAt = now + this.demoGapMs();
    }
    this.snapshotSubject.next(this.buildSnapshot(now));
  }

  /** About a minute between demo alerts; for testing, localStorage 'dop.demoAlertEverySec' overrides it. */
  private demoGapMs(): number {
    try {
      const sec = Number(localStorage.getItem('dop.demoAlertEverySec'));
      if (sec > 0) return sec * 1000;
    } catch {
      /* ignore */
    }
    return 150_000 + Math.floor(Math.random() * 150_000);
  }

  private isNightHour(h: number): boolean {
    const s = dopSettings();
    return s.nightStartHour <= s.nightEndHour ? h >= s.nightStartHour && h < s.nightEndHour : h >= s.nightStartHour || h < s.nightEndHour;
  }

  private addDemoAlert(now: number): void {
    const v = this.vehicles[Math.floor(Math.random() * this.vehicles.length)];
    const kinds: [AlertType, AlertSeverity][] = [
      ['OVER_SPEED', 'warning'],
      ['OVER_SPEED', 'warning'],
      ['OVER_SPEED', 'warning'],
      ['OVER_SPEED', 'warning'],
      ['POWER_CUT', 'critical'],
      ['LATE_TRIP', 'warning'],
      ['HARSH_BRAKING', 'warning'],
      ['HARSH_ACCEL', 'warning'],
      ['RASH_TURN', 'warning'],
      // the platform-made alerts; night driving only while it is night
      ...NEW_ALERT_KINDS.filter(([t]) => t !== 'NIGHT_DRIVING' || this.isNightHour(new Date(now).getHours())),
    ];
    const [type, severity] = kinds[Math.floor(Math.random() * kinds.length)];
    this.demoAlerts.push({
      id: `DEMO-${now}`,
      vehicleId: v.id,
      regNo: v.regNo,
      type,
      severity,
      raisedAt: now - PIPELINE_MS, // the device sent it a moment ago
      ackDeadline: now - PIPELINE_MS + ACK_MS,
    });
    // keep the list short
    this.demoAlerts = this.demoAlerts.slice(-30);
  }

  // ---- coverage: sample data that is always there, whatever the time of day ----------------------------

  private groupByCircle(): Map<string, VehicleModel[]> {
    const m = new Map<string, VehicleModel[]>();
    for (const v of this.vehicles) m.set(v.circle, [...(m.get(v.circle) ?? []), v]);
    return m;
  }

  /** Three sample report schedules, so the Scheduled Reports screen is never empty (only when the browser has none). */
  private seedSchedules(): boolean {
    try {
      const key = 'dop.reportSchedules';
      const raw = localStorage.getItem(key);
      const cur = raw ? JSON.parse(raw) : [];
      if (Array.isArray(cur) && cur.length > 0) return false;
      const now = Date.now();
      localStorage.setItem(
        key,
        JSON.stringify([
          { id: 'S-sample1', reportId: 'punctuality', routeId: '', frequency: 'daily', time: '07:00', recipients: 'mms.control@example.in, parcel.directorate@example.in', createdAt: now - 12 * DAY },
          { id: 'S-sample2', reportId: 'sla-compliance', routeId: '', frequency: 'weekly', time: '09:30', recipients: 'circle.office@example.in', createdAt: now - 20 * DAY },
          { id: 'S-sample3', reportId: 'mis-summary', routeId: '', frequency: 'monthly', time: '08:00', recipients: 'director.mailops@example.in, finance.cell@example.in', createdAt: now - 45 * DAY },
        ])
      );
      return true;
    } catch {
      return false;
    }
  }

  /** Size of the circle, 1 to 4.7 times a 12-vehicle circle: the sample alert volume follows it. */
  private circleScale(c: string): number {
    return Math.min(4.7, Math.max(1, (this.circleFleet.get(c)?.length ?? 12) / 12));
  }

  /**
   * Sample alerts that keep every circle supplied at any time of day: a steady stream per circle and type
   * (evenly spaced, so any 24 hours hold about the same number), plus a few alerts per circle that
   * nobody has picked up yet. The same alerts every time for the same clock time.
   */
  private coverAlerts(from: number, to: number, now: number): DopAlert[] {
    const out: DopAlert[] = [];
    const kinds: [AlertType, AlertSeverity, number, boolean][] = [
      ['OVER_SPEED', 'warning', 9, true],
      ['HARSH_BRAKING', 'warning', 3, true],
      ['HARSH_ACCEL', 'warning', 2, true],
      ['RASH_TURN', 'warning', 2, true],
      ['ZONE_ENTRY_EXIT', 'critical', 2, true],
      ['ZONE_DELAY', 'warning', 3, true],
      ['SKIPPED_CHECKPOINT', 'critical', 3, true],
      ['NIGHT_DRIVING', 'warning', 2, true],
      ['CONTINUOUS_DRIVING', 'warning', 2, true],
      ['SOS', 'critical', 0.8, false],
      ['POWER_CUT', 'critical', 1, true],
      ['TAMPER', 'critical', 0.75, true],
      ['OFFLINE', 'warning', 1, true],
      ['DEVIATION', 'critical', 1.2, true],
      ['STOPPAGE', 'warning', 1.5, true],
    ];
    const end = Math.min(to, now);
    this.circleNames.forEach((c, ci) => {
      const fleet = this.circleFleet.get(c) as VehicleModel[];
      const scale = this.circleScale(c);
      kinds.forEach(([type, severity, perDay, scaled], ki) => {
        const step = DAY / (perDay * (scaled ? scale : 1));
        const key = ci * 100 + ki;
        for (let j = Math.floor(from / step) - 1; j <= Math.floor(end / step) + 1; j++) {
          const t = fitAlertTime(type, Math.floor((j + 0.1 + 0.8 * rnd(key, j)) * step));
          if (t < from || t > end) continue;
          const v = fleet[Math.floor(rnd(key + 7, j) * fleet.length)];
          const sev: AlertSeverity = type === 'DEVIATION' && rnd(key + 9, j) < 0.5 ? 'warning' : severity;
          out.push(this.makeAlert(`${v.id}-${type}-C${key}-${j}`, v, type, sev, t));
        }
      });
      // Alerts nobody has picked up yet: 4 or 5 per circle, spread over the last 24 hours.
      const pool: [AlertType, AlertSeverity][] = [['POWER_CUT', 'critical'], ['OVER_SPEED', 'warning'], ['SKIPPED_CHECKPOINT', 'critical'], ['STOPPAGE', 'warning'], ['ZONE_ENTRY_EXIT', 'critical'], ['CONTINUOUS_DRIVING', 'warning'], ['HARSH_BRAKING', 'warning']];
      const step = DAY / 4.5;
      const low = Math.max(from, now - ALERT_KEEP);
      for (let j = Math.floor(low / step) - 1; j <= Math.floor(end / step) + 1; j++) {
        const t = Math.floor((j + 0.15 + 0.7 * rnd(ci + 900, j)) * step);
        if (t < low || t > end) continue;
        const v = fleet[Math.floor(rnd(ci + 950, j) * fleet.length)];
        const [type, severity] = pool[(ci + j) % pool.length];
        const id = `${v.id}-${type}-P${ci}-${j}`;
        out.push({ id, vehicleId: v.id, regNo: v.regNo, type, severity, raisedAt: t, ackDeadline: t + ACK_MS, acknowledgedAt: this.acked.get(id) ?? null });
      }
    });
    return out;
  }

  /** Sample incidents that keep every circle supplied: some stay open for many hours (so each circle always has active, escalated ones), some are closed within the hour. */
  private coverIncidents(from: number, to: number, now: number): IncidentSeed[] {
    const out: IncidentSeed[] = [];
    const end = Math.min(to, now);
    this.circleNames.forEach((c, ci) => {
      const fleet = this.circleFleet.get(c) as VehicleModel[];
      // breaches of the solving time (route deviation, long stoppage) in every second circle
      const holdTypes: IncidentType[] =
        ci % 2 === 0
          ? ['ROUTE_DEVIATION', 'OTHER', 'LONG_STOPPAGE', 'DEVICE_FAULT', 'ZONE_DELAY', 'SKIPPED_CHECKPOINT', 'NIGHT_DRIVING', 'CONTINUOUS_DRIVING']
          : ['ZONE_ENTRY_EXIT', 'OTHER', 'ZONE_DELAY', 'DEVICE_FAULT', 'SKIPPED_CHECKPOINT', 'CONTINUOUS_DRIVING', 'NIGHT_DRIVING', 'OTHER'];
      const quick: IncidentType[] = ['ROUTE_DEVIATION', 'LONG_STOPPAGE', 'OTHER', 'ZONE_ENTRY_EXIT', 'DEVICE_FAULT', 'SKIPPED_CHECKPOINT'];
      // spacing, hold from and to (minutes), types, stream number
      const streams: [number, number, number, IncidentType[], number][] = [
        [3 * HOUR, 12 * 60, 16 * 60, holdTypes, 1],
        [4 * HOUR, 20, 120, quick, 2],
      ];
      for (const [step, h0, h1, types, sid] of streams) {
        for (let j = Math.floor(from / step) - 1; j <= Math.floor(end / step) + 1; j++) {
          const t = Math.floor((j + 0.1 + 0.6 * rnd(ci * 10 + sid, j)) * step);
          if (t < from || t > end) continue;
          const type = types[(j + ci + 1000) % types.length];
          const v = fleet[Math.floor(rnd(ci * 10 + sid + 5, j) * fleet.length)];
          const id = `INC-COV-${ci}-${sid}-${j}`;
          out.push({
            id,
            code: `INC-${10000 + (hashStr(id) % 90000)}`,
            vehicleId: v.id,
            type,
            severity: ['ROUTE_DEVIATION', 'ZONE_ENTRY_EXIT', 'SKIPPED_CHECKPOINT', 'DEVICE_FAULT'].includes(type) ? 'critical' : 'warning',
            source: 'alert',
            detail:
              type === 'OTHER'
                ? 'Reported by the driver on the phone: vehicle problem on the road.'
                : type === 'LONG_STOPPAGE'
                  ? 'The vehicle has been halted away from a stop for longer than allowed.'
                  : type === 'DEVICE_FAULT'
                    ? 'The tracking device has not reported for more than 15 minutes.'
                    : type === 'ROUTE_DEVIATION'
                      ? 'The vehicle is more than the allowed distance away from the planned route.'
                      : type in PLATFORM_ALERT_NOTE
                        ? PLATFORM_ALERT_NOTE[type as keyof typeof PLATFORM_ALERT_NOTE]
                        : 'Raised by the vehicle device and logged automatically.',
            openedAt: t,
            by: 'System',
            holdMs: (h0 + Math.floor(rnd(ci * 10 + sid + 6, j) * (h1 - h0))) * MIN,
          });
        }
      }
    });
    return out;
  }

  /**
   * Sample data, live screens only: in every circle an alert has just come in (raised less than 5 minutes ago and not yet
   * acknowledged, so it is still inside its deadline) at any moment. Each is acknowledged within the 5 minutes and drops off after 10.
   */
  private freshAlerts(now: number): DopAlert[] {
    const out: DopAlert[] = [];
    const STEP = 150_000;
    const kinds: [AlertType, AlertSeverity][] = [['OVER_SPEED', 'warning'], ['HARSH_BRAKING', 'warning'], ['ZONE_DELAY', 'warning'], ['RASH_TURN', 'warning'], ['CONTINUOUS_DRIVING', 'warning'], ['HARSH_ACCEL', 'warning']];
    this.circleNames.forEach((c, ci) => {
      const fleet = this.circleFleet.get(c) as VehicleModel[];
      for (let j = Math.floor((now - 10 * MIN) / STEP); j <= Math.floor(now / STEP); j++) {
        const t = j * STEP + Math.floor(rnd(ci + 700, j) * 70_000);
        if (t > now || t < now - 10 * MIN) continue;
        const v = fleet[Math.floor(rnd(ci + 710, j) * fleet.length)];
        const [type, severity] = kinds[(j + ci) % kinds.length];
        const id = `${v.id}-${type}-F${ci}-${j}`;
        const ackAt = t + Math.round((4.4 + rnd(ci + 720, j) * 0.5) * MIN);
        out.push({ id, vehicleId: v.id, regNo: v.regNo, type, severity, raisedAt: t, ackDeadline: t + ACK_MS, acknowledgedAt: this.acked.get(id) ?? (ackAt <= now ? ackAt : null) });
      }
    });
    return out;
  }

  /** Makes sure every status shows in every circle: when none is running, idle or halted, one vehicle that is not alone in its status is shown in it. */
  private guaranteeStatuses(vehicles: DopVehicle[], now: number): void {
    const byC = new Map<string, DopVehicle[]>();
    vehicles.forEach(v => byC.set(v.circle, [...(byC.get(v.circle) ?? []), v]));
    for (const [c, vs] of byC) {
      for (const st of ['running', 'idle', 'halted'] as const) {
        if (vs.some(v => v.status === st)) continue;
        const live = vs.filter(v => v.status !== 'offline');
        const roomy = live.filter(v => vs.filter(x => x.status === v.status).length >= 2);
        const pool = roomy.length ? roomy : live;
        if (!pool.length) continue;
        const v = pool[hashStr(c + st + Math.floor(now / (20 * MIN))) % pool.length];
        v.status = st;
        v.speedKmph = st === 'running' ? 34 + (hashStr(v.id + st) % 28) : 0;
        v.ignition = st !== 'halted';
      }
    }
  }

  // ---- fleet set-up -------------------------------------------------------

  private buildRoute(seed: RouteSeed): RouteModel {
    const stops: DopStop[] = seed.stops.map(([name, lat, lng]) => ({
      name,
      lat,
      lng,
      radiusM: DEFAULT_RADIUS_M,
    }));
    // Road length of each segment: the tender's total distance shared out by the straight-line lengths.
    const raw: number[] = [];
    for (let i = 0; i < stops.length - 1; i++) raw.push(km(stops[i], stops[i + 1]));
    const rawSum = raw.reduce((a, b) => a + b, 0) || 1;
    const segKm = raw.map(d => (d / rawSum) * seed.km);
    const dwellTotal = seed.fwd.dep.reduce((a, d, j) => a + (j > 0 && j < seed.fwd.dep.length - 1 ? d - seed.fwd.arr[j] : 0), 0);
    return {
      route: {
        id: seed.id,
        name: seed.name,
        color: seed.color,
        circle: seed.circle,
        kind: 'AIRTN',
        distanceKm: seed.km,
        avgSpeedKmph: Math.round(seed.km / (seed.fwd.dur / 60)),
        haltMin: Math.round(dwellTotal / Math.max(1, stops.length - 2)),
        stops,
      },
      segKm,
      plan: [seed.fwd, seed.rev],
      cycleMs: seed.cycleDays * 86_400_000,
      fwdOff: seed.fwd.startMin * MIN,
      revOff: seed.revOffMin * MIN,
      seed,
    };
  }

  private buildFleet(): VehicleModel[] {
    const phoneOf = (n: number): string => {
      const s = `${['98', '99', '97', '94', '90', '88', '70', '63', '79', '81'][Math.floor(rnd(n, 806) * 10)]}${String(100000 + Math.floor(rnd(n, 807) * 899999)).slice(0, 6)}${String(1000 + Math.floor(rnd(n, 809) * 8999))}`;
      return `+91 ${s.slice(0, 5)} ${s.slice(5, 10)}`;
    };
    const list: VehicleModel[] = [];
    let n = 1;
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const usedNames = new Set<string>();
    const usedRegs = new Set<string>();
    const circleSize = new Map<string, number>();
    this.routeModels.forEach(m => circleSize.set(m.seed.circle, (circleSize.get(m.seed.circle) ?? 0) + m.seed.vehicles));
    const circlePos = new Map<string, number>();
    for (const model of this.routeModels) {
      const seed = model.seed;
      const region = CIRCLE_REGION[seed.circle] ?? 'north';
      const names = driverNames(region);
      const contractors = CONTRACTORS[seed.circle] ?? ['Bharat Roadlines Pvt Ltd'];
      const legDur = Math.max(seed.fwd.dur, seed.rev.dur);
      const days = seed.cycleDays;
      for (let k = 0; k < seed.vehicles; k++) {
        const departmental = rnd(n, 501) < 0.3;
        // about one vehicle in ten is a spare that runs only now and then
        const spare = rnd(n, 502) < 0.05 && seed.vehicles >= 14;
        const gap = spare ? 6 : 1;
        // The vehicles of a route are spread evenly over its whole cycle (the first one leaves at the tender time),
        // so some vehicle is always on the road and every hub always has movements.
        const offMin = k === 0 ? 0 : Math.round((k * days * 1440) / seed.vehicles + (rnd(n, 503) - 0.5) * 20);
        const shiftMin = 0;
        const cn = circleSize.get(seed.circle) ?? 12;
        const cp = circlePos.get(seed.circle) ?? 0;
        circlePos.set(seed.circle, cp + 1);
        const step = Math.max(1, Math.floor(cn / 7));
        const roleAt = [0, 1, 2, 3, 4, 5, 6].find(j => (1 + j * step) % cn === cp);
        const role = (['offA', 'offB', 'warn', 'tkRes', 'tkRes', 'tkRes', 'tkOpen'] as const)[roleAt ?? 9] ?? '';
        let name = '';
        for (let tries = 0; tries < 40; tries++) {
          const f = names.first[Math.floor(rnd(n, 510 + tries) * names.first.length)];
          const l = names.last[Math.floor(rnd(n, 560 + tries) * names.last.length)];
          name = `${f} ${l}`;
          if (f === l) continue;
          if (!usedNames.has(name) && f !== l) break;
        }
        usedNames.add(name);
        let reg = '';
        for (let tries = 0; tries < 40; tries++) {
          const rto = seed.rto[Math.floor(rnd(n, 600 + tries) * seed.rto.length)];
          const letters = String.fromCharCode(65 + Math.floor(rnd(n, 650 + tries) * 26), 65 + Math.floor(rnd(n, 700 + tries) * 26));
          reg = `${seed.prefix}${String(rto).padStart(2, '0')} ${letters} ${String(1000 + Math.floor(rnd(n, 750 + tries) * 8999))}`;
          if (!usedRegs.has(reg)) break;
        }
        usedRegs.add(reg);
        const batteryDegraded = rnd(n, 9) < 0.01 || role === 'warn';
        const lic = `${seed.prefix}${String(seed.rto[Math.floor(rnd(n, 801) * seed.rto.length)]).padStart(2, '0')}${2004 + Math.floor(rnd(n, 802) * 18)}${String(1000000 + Math.floor(rnd(n, 803) * 8999999))}`;
        list.push({
          index: n,
          id: `V${String(n).padStart(3, '0')}`,
          regNo: reg,
          route: model,
          phase: dayStart.getTime() + (spare ? Math.floor(rnd(n, 504) * days * gap) * 86_400_000 : offMin * MIN),
          shiftMs: shiftMin * MIN,
          gap,
          legDur: legDur * MIN,
          driverName: name,
          driverPhone: rnd(n, 805) < 0.05 ? null : phoneOf(n),
          driverLicence: lic,
          ownership: departmental ? 'departmental' : 'hired',
          contractor: departmental ? `${seed.circle} Circle (departmental)` : contractors[Math.floor(rnd(n, 808) * contractors.length)],
          vehicleType: VEHICLE_BY_TONNES(seed.tonnes),
          capacityKg: seed.tonnes * 1000,
          deviceImei: `86391708${String(1000000 + ((n * 7919 + 1234567) % 8999999))}`,
          role,
          circle: seed.circle,
          batteryV: role === 'warn' ? 3.22 : batteryDegraded
            ? Math.round((3.3 + rnd(n, 11) * 0.2) * 100) / 100
            : Math.round((3.65 + rnd(n, 7) * 0.53) * 100) / 100,
        });
        n++;
      }
    }
    return list;
  }

  /** When leg k of a vehicle starts: legs alternate forward and back, a few days apart. */
  private legStart(v: VehicleModel, k: number): number {
    const c = Math.floor(k / 2);
    const back = ((k % 2) + 2) % 2 === 1;
    return v.phase + v.shiftMs + c * v.route.cycleMs * v.gap + (back ? v.route.revOff : v.route.fwdOff);
  }

  /** The newest leg that has started by time t. */
  private legAt(v: VehicleModel, t: number): number {
    let k = 2 * Math.floor((t - v.phase - v.shiftMs) / (v.route.cycleMs * v.gap));
    while (this.legStart(v, k + 1) <= t) k++;
    while (this.legStart(v, k) > t) k--;
    return k;
  }

  // ---- trips --------------------------------------------------------------

  private legDelay(v: VehicleModel, k: number): number {
    // About 84 % of trips arrive within the grace, 10 % are 6 to 29 min late, 6 % are 30 to 60 min late.
    // A few vehicles are late more often than the rest.
    const poor = rnd(v.index, 77) < 0.12;
    const r0 = rnd(v.index, k + 1000);
    const r = poor ? Math.pow(r0, 0.6) : Math.pow(r0, 1.04);
    if (r < 0.84) return Math.round(-2 + (r / 0.84) * 7);
    if (r < 0.935) return 6 + Math.round(Math.pow((r - 0.84) / 0.095, 1.3) * 23);
    return 30 + Math.round(((r - 0.935) / 0.065) * 30);
  }

  private buildTrip(v: VehicleModel, k: number, now: number): DopTrip {
    const stops = v.route.route.stops;
    const m = stops.length;
    const forward = ((k % 2) + 2) % 2 === 0;
    const order = stops.map((_, i) => i);
    if (!forward) order.reverse();

    const start = this.legStart(v, k);
    const plan = v.route.plan[forward ? 0 : 1];
    const d = this.legDelay(v, k);

    // Timetable
    const schedArr: (number | null)[] = [];
    const schedDep: (number | null)[] = [];
    for (let j = 0; j < m; j++) {
      schedArr.push(j === 0 ? null : start + plan.arr[j] * MIN);
      schedDep.push(j === m - 1 ? null : start + plan.dep[j] * MIN);
    }

    // A trip that has not left yet shows its timetable; one under way carries its delay.
    const leftOrigin = now >= (schedDep[0] as number);
    const tripStops: TripStop[] = order.map((idx, j) => {
      const delayMs = leftOrigin ? Math.round((d * j) / (m - 1)) * MIN : 0;
      const expArr = schedArr[j] === null ? null : (schedArr[j] as number) + delayMs;
      const expDep = schedDep[j] === null ? null : (schedDep[j] as number) + delayMs;
      return {
        name: stops[idx].name,
        scheduledArrival: schedArr[j],
        scheduledDeparture: schedDep[j],
        arrivedAt: expArr !== null && expArr <= now ? expArr : null,
        departedAt: expDep !== null && expDep <= now ? expDep : null,
        expectedArrival: expArr,
        expectedDeparture: expDep,
      };
    });

    const last = tripStops[m - 1];
    const state = !leftOrigin
      ? 'scheduled'
      : last.arrivedAt !== null
        ? 'completed'
        : 'running';

    let delayMin = 0;
    if (state !== 'scheduled') {
      const reached = tripStops.filter(s => s.arrivedAt !== null);
      const lastReached = reached[reached.length - 1];
      if (lastReached && lastReached.scheduledArrival !== null) {
        delayMin = Math.round(
          ((lastReached.arrivedAt as number) - lastReached.scheduledArrival) / MIN
        );
      } else {
        // not at the first stop yet: the delay builds up along the road
        const t0 = schedDep[0] as number;
        const total = ((schedArr[m - 1] as number) - t0) || 1;
        delayMin = Math.round((d * Math.min(1, (now - t0) / total)));
      }
    }

    // A detour: counted once the vehicle has reached the part of the route where it happens.
    const dev = this.deviationFor(v, k, m);
    let deviationKm: number | null = null;
    if (dev && state !== 'scheduled') {
      const depSeg = tripStops[dev.seg].expectedDeparture as number;
      const arrSeg = tripStops[dev.seg + 1].expectedArrival as number;
      if (now >= depSeg + dev.s * (arrSeg - depSeg)) deviationKm = dev.maxKm;
    }

    return {
      id: `${v.id}-L${k}`,
      vehicleId: v.id,
      regNo: v.regNo,
      routeId: v.route.route.id,
      routeName: v.route.route.name,
      from: tripStops[0].name,
      to: tripStops[m - 1].name,
      state,
      delayMin,
      distanceKm: Math.round(v.route.segKm.reduce((a, b) => a + b, 0)),
      deviationKm,
      capacityKg: v.capacityKg,
      loadKg: state === 'scheduled' ? null : this.loadOf(v, `${v.id}-L${k}`),
      stops: tripStops,
    };
  }

  /** Bag weight from IT 2.0 (sample): 10 to 96 % of capacity (average about 60 %, one trip in eight under 30 %); one trip in ten not received yet. */
  private loadOf(v: VehicleModel, tripId: string): number | null {
    const h = hashStr(tripId + ':load');
    if (h % 10 === 0) return null;
    const u = ((h >>> 4) % 1000) / 1000;
    return Math.round((v.capacityKg * (0.1 + 0.86 * Math.pow(u, 0.7))) / 5) * 5;
  }

  /** Harsh braking, harsh acceleration and rash turns the device reports on one trip (sample). */
  private harshOf(trip: DopTrip, now: number): { kind: 'HARSH_BRAKING' | 'HARSH_ACCEL' | 'RASH_TURN'; t: number }[] {
    const first = trip.stops[0];
    const last = trip.stops[trip.stops.length - 1];
    const start = first.departedAt ?? first.scheduledDeparture ?? 0;
    const end = last.arrivedAt ?? last.expectedArrival ?? last.scheduledArrival ?? start;
    const h = hashStr(trip.id + ':harsh');
    // A few drivers are far harder on the vehicle (about 8 %), a quarter are very smooth; the fleet total stays about the same.
    const dh = hashStr(trip.vehicleId + ':drv') % 100;
    const driverFactor = dh < 8 ? 5 : dh < 33 ? 0.1 : 0.9;
    const n = Math.min(8, Math.round((h % 5) * driverFactor * 0.42));
    const kinds = ['HARSH_BRAKING', 'HARSH_ACCEL', 'RASH_TURN', 'HARSH_BRAKING'] as const;
    const out: { kind: (typeof kinds)[number]; t: number }[] = [];
    for (let i = 0; i < n; i++) {
      const f = ((hashStr(trip.id + ':h' + i) % 1000) + 1) / 1002;
      const t = Math.round(start + f * (end - start));
      if (t <= now) out.push({ kind: kinds[(h + i) % kinds.length], t });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  private devLegs?: Map<string, Set<string>>;
  /**
   * Sample data: each circle has about two trips in a day that go off the planned route (the leg that starts
   * first in each 12-hour block), so the route deviation screens always have something to show.
   */
  private coverDeviation(v: VehicleModel, k: number): boolean {
    const BLOCK = 12 * HOUR;
    const tz = new Date().getTimezoneOffset() * MIN;
    const block = Math.floor((this.legStart(v, k) - tz) / BLOCK);
    const key = v.circle + '|' + block;
    const legs = (this.devLegs ??= new Map<string, Set<string>>());
    let hit = legs.get(key);
    if (!hit) {
      let best: { id: string; h: number } | null = null;
      for (const x of this.circleFleet.get(v.circle) ?? []) {
        const k0 = this.legAt(x, (block + 1) * BLOCK + tz);
        for (const kk of [k0, k0 - 1]) {
          const st = this.legStart(x, kk);
          if (st < block * BLOCK + tz || st >= (block + 1) * BLOCK + tz) continue;
          if (!best || st < best.h) best = { id: x.id + ':' + kk, h: st };
        }
      }
      hit = new Set(best ? [best.id] : []);
      legs.set(key, hit);
    }
    return hit.has(v.id + ':' + k);
  }

  /** About one trip in a hundred goes off the planned route somewhere. Same answer every time. */
  private deviationFor(
    v: VehicleModel,
    k: number,
    m: number
  ): { seg: number; s: number; e: number; maxKm: number } | null {
    const cover = this.coverDeviation(v, k);
    if (!cover && rnd(v.index, k + 5000) >= 0.015) return null;
    const seg = cover ? 0 : Math.min(m - 2, Math.floor(rnd(v.index, k + 5100) * (m - 1)));
    const s = cover ? 0.06 + rnd(v.index, k + 5200) * 0.06 : 0.2 + rnd(v.index, k + 5200) * 0.35;
    const e = Math.min(0.95, s + 0.2 + rnd(v.index, k + 5300) * 0.25);
    const maxKm = Math.round((2 + rnd(v.index, k + 5400) * 10) * 10) / 10;
    return { seg, s, e, maxKm };
  }

  // ---- replay track -------------------------------------------------------

  trackFor(tripId: string): Observable<DopTrack | null> {
    // A short delay, as a real request would have.
    return of(this.buildTrack(tripId, Date.now())).pipe(delay(250));
  }

  /**
   * How a vehicle moves on each leg of a trip: when it halts for a while and how its speed varies.
   * The replay track and the report figures both come from this, so they always agree.
   */
  private legModel(
    v: VehicleModel,
    k: number,
    ts: TripStop[],
    coords: DopStop[]
  ): Leg[] {
    const legs: Leg[] = [];
    const m = ts.length;
    const fwd = ((k % 2) + 2) % 2 === 0;
    const limit = dopSettings().speedLimitKmph;
    // About a third of the trips have a few over-speed runs; a few drivers do it far more often.
    const sh = hashStr(v.id + ':spd') % 100;
    const kind = sh < 7 ? 2 : sh < 37 ? 0 : 1; // 7 % weak drivers, 30 % careful, the rest normal
    const speeder = rnd(v.index, k * 17 + 9000) < [0.1, 0.27, 0.9][kind];
    const runs = speeder ? [1 + Math.floor(rnd(v.index, k * 17 + 9001) * 2), 1 + Math.floor(rnd(v.index, k * 17 + 9001) * 3), 2 + Math.floor(rnd(v.index, k * 17 + 9001) * 5)][kind] : 0;
    const runLegs: number[] = [];
    for (let r = 0; r < runs; r++) runLegs.push(Math.min(m - 2, Math.floor(rnd(v.index, k * 17 + 9010 + r) * (m - 1))));
    for (let i = 0; i < m - 1; i++) {
      const dep = ts[i].expectedDeparture as number;
      const arr = ts[i + 1].expectedArrival as number;
      const dur = arr - dep;
      const legKm = v.route.segKm[fwd ? i : m - 2 - i];
      let haltStart = 0;
      let haltEnd = 0;
      // 1 to 3 unplanned halts on a long trip: more on long legs
      const pHalt = dur > 6 * HOUR ? 0.7 : dur > 3 * HOUR ? 0.5 : 0.28;
      if (rnd(v.index, k * 31 + i + 7000) < pHalt) {
        const long = rnd(v.index, k * 31 + i + 7300) < 0.17;
        const haltDur = long
          ? Math.min(0.3 * dur, (22 + Math.floor(rnd(v.index, k * 31 + i + 7400) * 18)) * MIN)
          : Math.min(0.15 * dur, (5 + Math.floor(rnd(v.index, k * 31 + i + 7100) * 14)) * MIN);
        haltStart = dep + (0.2 + rnd(v.index, k * 31 + i + 7200) * 0.5) * dur;
        haltEnd = haltStart + haltDur;
      }
      const count = Math.max(6, Math.round(dur / (8 * MIN)));
      const raw: number[] = [];
      for (let j = 0; j < count; j++) raw.push(0.78 + rnd(v.index, k * 97 + i * 13 + j + 8000) * 0.4);
      // over-speed runs: one bucket at 82 to 105 km/h (the limit plus 2 to 25)
      const mine = runLegs.filter(x => x === i).length;
      if (mine > 0 && legKm > 0) {
        const moving = Math.max(1, dur - (haltEnd - haltStart));
        const base = legKm / (moving / HOUR);
        const picks: { j: number; q: number }[] = [];
        for (let r = 0; r < mine; r++) {
          const j = Math.floor(rnd(v.index, k * 97 + i * 13 + r + 9100) * count);
          const top = limit + 2 + Math.floor(rnd(v.index, k * 97 + i * 13 + r + 9200) * 24);
          if (!picks.some(p => p.j === j)) picks.push({ j, q: top / base });
        }
        const sumQ = picks.reduce((a, p) => a + p.q, 0);
        if (sumQ < count * 0.5) {
          const others = raw.reduce((a, x, j) => a + (picks.some(p => p.j === j) ? 0 : x), 0);
          const mean = others / (count - sumQ);
          picks.forEach(p => (raw[p.j] = p.q * mean));
        }
      }
      const mean = raw.reduce((a, b) => a + b, 0) / count;
      legs.push({
        dep,
        arr,
        km: legKm,
        haltStart,
        haltEnd,
        buckets: raw.map(x => x / mean),
      });
    }
    void coords;
    return legs;
  }

  // ---- report data --------------------------------------------------------

  /** Everything the reports need for a date range: trips, their movement facts, alerts, incidents. */
  reportData(from: number, to: number): Observable<ReportData> {
    // A tiny delay so the screen can show its "preparing" state, as a real request would.
    return of(null).pipe(
      delay(60),
      map(() => this.buildReportData(from, to, Date.now()))
    );
  }

  private buildReportData(from: number, to: number, now: number): ReportData {
    const end = Math.min(to, now);
    const trips: DopTrip[] = [];
    const facts: Record<string, TripFacts> = {};
    const alerts: DopAlert[] = [];
    const offlineMin: Record<string, number> = {};
    const vehicles = this.snapshotSubject.value.vehicles;

    for (const v of this.vehicles) {
      const kFrom = this.legAt(v, from - v.legDur) - 1;
      const kTo = this.legAt(v, end) + 1;
      for (let k = kFrom; k <= kTo; k++) {
        const trip = this.buildTrip(v, k, now);
        const dep = trip.stops[0].expectedDeparture as number;
        if (trip.state === 'scheduled' || dep < from || dep >= end) continue;
        trips.push(trip);
        facts[trip.id] = this.tripFacts(v, k, trip, now);
        alerts.push(...this.tripAlerts(v, trip, now));
      }
      alerts.push(...this.alertsInRange(v, from, end));
      offlineMin[v.id] = this.offlineMinutes(v, from, end);
    }
    alerts.push(...this.coverAlerts(from, end, now));
    alerts.sort((a, b) => b.raisedAt - a.raisedAt);
    const incidents = this.buildIncidents(alerts, trips, vehicles, now, [from, end]).filter(
      i => i.openedAt >= from && i.openedAt < end
    );
    return this.scopedReport({
      from,
      to,
      now,
      routes: this.routeModels.map(r => this.routeWithSettings(r.route)),
      vehicles,
      trips,
      facts,
      alerts,
      incidents,
      offlineMin,
    });
  }

  /** Keeps only the chosen circle in the report data. */
  private scopedReport(d: ReportData): ReportData {
    const c = this.scope.circle;
    if (c === 'all') return d;
    const routes = d.routes.filter(r => r.circle === c);
    const rid = new Set(routes.map(r => r.id));
    const vehicles = d.vehicles.filter(v => rid.has(v.routeId));
    const vid = new Set(vehicles.map(v => v.id));
    const trips = d.trips.filter(t => rid.has(t.routeId));
    const facts: Record<string, TripFacts> = {};
    trips.forEach(t => (facts[t.id] = d.facts[t.id]));
    return {
      ...d,
      routes,
      vehicles,
      trips,
      facts,
      alerts: d.alerts.filter(a => vid.has(a.vehicleId)),
      incidents: d.incidents.filter(i => vid.has(i.vehicleId)),
      offlineMin: Object.fromEntries(Object.entries(d.offlineMin).filter(([id]) => vid.has(id))),
    };
  }

  /** Movement figures of one trip, from the same leg model the replay uses (finished legs only). */
  private tripFacts(v: VehicleModel, k: number, trip: DopTrip, now: number): TripFacts {
    const all = v.route.route.stops;
    const order = all.map((_, i) => i);
    if (((k % 2) + 2) % 2 !== 0) order.reverse();
    const coords: DopStop[] = order.map(i => all[i]);
    const legs = this.legModel(v, k, trip.stops, coords);

    let movingMs = 0;
    let standingMs = 0;
    let distanceKm = 0;
    let overspeedMs = 0;
    let overspeedCount = 0;
    let maxSpeed = 0;
    const halts: TripFacts['halts'] = [];
    const harsh = this.harshOf(trip, now);

    for (let j = 1; j < trip.stops.length - 1; j++) {
      const s = trip.stops[j];
      if (s.arrivedAt !== null && s.departedAt !== null) standingMs += s.departedAt - s.arrivedAt;
    }
    legs.forEach((l, i) => {
      if (l.dep >= now) return; // not started yet
      // a leg that is still under way counts for the part already driven (so a trip that has just left shows its first figures)
      const end = Math.min(l.arr, now);
      const dur = l.arr - l.dep;
      const haltLen = l.haltEnd - l.haltStart;
      const haltDone = haltLen > 0 ? Math.max(0, Math.min(l.haltEnd, end) - l.haltStart) : 0;
      const movingFull = dur - haltLen;
      const moving = end - l.dep - haltDone;
      const base = l.km / (movingFull / HOUR);
      distanceKm += l.km * Math.max(0, moving / movingFull);
      movingMs += moving;
      standingMs += haltDone;
      if (haltDone > 0) {
        halts.push({ start: l.haltStart, end: Math.min(l.haltEnd, end), from: coords[i].name, to: coords[i + 1].name });
      }
      let run = false;
      const done = end >= l.arr ? l.buckets.length : Math.floor(((end - l.dep) / dur) * l.buckets.length);
      for (const b of l.buckets.slice(0, done)) {
        const speed = base * b;
        maxSpeed = Math.max(maxSpeed, speed);
        if (speed > dopSettings().speedLimitKmph) {
          overspeedMs += movingFull / l.buckets.length;
          if (!run) overspeedCount++;
          run = true;
        } else {
          run = false;
        }
      }
    });

    return {
      tripId: trip.id,
      distanceKm: Math.round(distanceKm),
      movingMin: Math.round(movingMs / MIN),
      standingMin: Math.round(standingMs / MIN),
      halts,
      overspeedMin: Math.round(overspeedMs / MIN),
      overspeedCount,
      maxSpeedKmph: Math.round(maxSpeed),
      harshBraking: harsh.filter(x => x.kind === 'HARSH_BRAKING').length,
      harshAccel: harsh.filter(x => x.kind === 'HARSH_ACCEL').length,
      rashTurn: harsh.filter(x => x.kind === 'RASH_TURN').length,
    };
  }

  /** Minutes a device was silent in a date range (offline windows are 45 minutes long). */
  private offlineMinutes(v: VehicleModel, from: number, to: number): number {
    let total = 0;
    for (const [a, b] of this.offlineSpans(v, from, to)) {
      const s = Math.max(from, a);
      const e = Math.min(to, b);
      if (e > s) total += (e - s) / MIN;
    }
    return Math.round(total);
  }

  /** Device alarms and device-offline alerts in a date range. Same ids as the live alerts. */
  private alertsInRange(v: VehicleModel, from: number, to: number): DopAlert[] {
    const out: DopAlert[] = [];
    const now = Date.now();
    for (let w = Math.floor(from / ALERT_WINDOW); w <= Math.floor(to / ALERT_WINDOW); w++) {
      const alarm = this.alarmAt(v, w);
      if (!alarm) continue;
      const [type, severity] = alarm;
      const raisedAt = fitAlertTime(type, w * ALERT_WINDOW + Math.floor(rnd(v.index, w) * ALERT_WINDOW));
      if (raisedAt > now || raisedAt < from || raisedAt > to) continue;
      out.push(this.makeAlert(`${v.id}-${type}-${w}`, v, type, severity, raisedAt));
    }
    for (const [start] of this.offlineSpans(v, from, to)) {
      const raisedAt = start + dopSettings().offlineMin * MIN;
      if (now - start <= dopSettings().offlineMin * MIN || raisedAt < from || raisedAt > to) continue;
      out.push(this.makeAlert(`${v.id}-OFFLINE-${start}`, v, 'OFFLINE', 'warning', raisedAt));
    }
    return out;
  }

  private buildTrack(tripId: string, now: number): DopTrack | null {
    const cut = tripId.lastIndexOf('-L');
    if (cut < 0) return null;
    const v = this.vehicles.find(x => x.id === tripId.slice(0, cut));
    const k = Number(tripId.slice(cut + 2));
    if (!v || !Number.isFinite(k)) return null;

    const trip = this.buildTrip(v, k, now);
    if (trip.state === 'scheduled') return null;

    // Stops in travel order.
    const all = v.route.route.stops;
    const order = all.map((_, i) => i);
    if (((k % 2) + 2) % 2 !== 0) order.reverse();
    const coords: DopStop[] = order.map(i => all[i]);
    const ts = trip.stops;
    const m = ts.length;
    const startT = ts[0].expectedDeparture as number;
    const endT = Math.min(now, ts[m - 1].expectedArrival as number);
    const dev = this.deviationFor(v, k, m);

    // How the vehicle moves on each leg: when it halts, and how its speed varies.
    const legs = this.legModel(v, k, ts, coords);

    const points: TrackPoint[] = [];
    const offKm: number[] = [];
    const sample = (t: number): void => {
      // at a stop (dwelling)?
      for (let i = 1; i < m; i++) {
        const a = ts[i].expectedArrival as number;
        const d = (ts[i].expectedDeparture ?? a) as number;
        if (t >= a && (t < d || i === m - 1)) {
          const nxt = coords[Math.min(i + 1, m - 1)];
          points.push({
            t,
            lat: coords[i].lat,
            lng: coords[i].lng,
            speedKmph: 0,
            heading: bearing(coords[i], nxt === coords[i] ? coords[i - 1] : nxt),
          });
          offKm.push(0);
          return;
        }
      }
      let i = legs.findIndex(l => t >= l.dep && t < l.arr);
      if (i < 0) i = t < legs[0].dep ? 0 : legs.length - 1;
      const l = legs[i];
      const dur = l.arr - l.dep;
      const haltLen = l.haltEnd - l.haltStart;
      const moving = dur - haltLen;
      let tau: number;
      let halted = false;
      if (haltLen > 0 && t >= l.haltStart) {
        halted = t < l.haltEnd;
        tau = t >= l.haltEnd ? t - l.dep - haltLen : l.haltStart - l.dep;
      } else {
        tau = t - l.dep;
      }
      const u = Math.min(1, Math.max(0, tau / moving));
      const n = l.buckets.length;
      const bi = Math.min(n - 1, Math.floor(u * n));
      let p = 0;
      for (let j = 0; j < bi; j++) p += l.buckets[j] / n;
      p += (l.buckets[bi] * (u * n - bi)) / n;

      const a = coords[i];
      const b = coords[i + 1];
      const heading = bearing(a, b);
      let lat = a.lat + (b.lat - a.lat) * p;
      let lng = a.lng + (b.lng - a.lng) * p;
      let off = 0;
      if (dev && dev.seg === i && p > dev.s && p < dev.e) {
        off = dev.maxKm * Math.sin((Math.PI * (p - dev.s)) / (dev.e - dev.s));
        const perp = ((heading + 90) * Math.PI) / 180;
        lat += (off * Math.cos(perp)) / 111;
        lng += (off * Math.sin(perp)) / (111 * Math.cos((lat * Math.PI) / 180));
      }
      const base = l.km / (moving / HOUR);
      points.push({
        t,
        lat,
        lng,
        speedKmph: halted ? 0 : Math.round(base * l.buckets[bi]),
        heading,
      });
      offKm.push(off);
    };

    for (let t = startT; t < endT; t += TRACK_STEP_MS) sample(t);
    sample(endT);

    // ---- events ---------------------------------------------------------
    const events: TrackEvent[] = [];
    let n = 0;
    const push = (e: Omit<TrackEvent, 'id'>): void => {
      events.push({ ...e, id: `${tripId}-E${n++}` });
    };

    for (let j = 0; j < m; j++) {
      const s = ts[j];
      const first = j === 0;
      const last = j === m - 1;
      const start = (first ? s.expectedDeparture : s.expectedArrival) as number;
      if (start > endT) continue;
      const finish = Math.min(endT, (last ? s.expectedArrival : s.expectedDeparture) as number);
      const plan = (first ? s.scheduledDeparture : s.scheduledArrival) as number;
      const late = Math.round((start - plan) / MIN);
      const status = Math.abs(late) <= 5 ? 'on time' : late > 0 ? `${late} min late` : `${-late} min early`;
      push({
        type: 'stop',
        start,
        end: finish,
        lat: coords[j].lat,
        lng: coords[j].lng,
        title: first ? `Left ${s.name}` : last ? `Reached ${s.name}` : `Stop: ${s.name}`,
        detail: first || last ? status : `${Math.round((finish - start) / MIN)} min halt, ${status}`,
        severity: 'info',
      });
    }

    legs.forEach((l, i) => {
      if (l.haltEnd > l.haltStart && l.haltStart <= endT) {
        const mins = Math.round((Math.min(endT, l.haltEnd) - l.haltStart) / MIN);
        const at = points.find(pt => pt.t >= l.haltStart) ?? points[0];
        push({
          type: 'halt',
          start: l.haltStart,
          end: Math.min(endT, l.haltEnd),
          lat: at.lat,
          lng: at.lng,
          title: 'Unscheduled halt',
          detail: `${mins} min between ${coords[i].name} and ${coords[i + 1].name}`,
          severity: mins >= 15 ? 'warning' : 'info',
        });
      }
    });

    // over-speed: every stretch above the limit
    let run: TrackPoint[] = [];
    const flush = (): void => {
      if (run.length === 0) return;
      const top = run.reduce((a, b) => (b.speedKmph > a.speedKmph ? b : a));
      push({
        type: 'overspeed',
        start: run[0].t,
        end: run[run.length - 1].t + TRACK_STEP_MS,
        lat: top.lat,
        lng: top.lng,
        title: 'Over-speed',
        detail: `Up to ${top.speedKmph} km/h for ${Math.max(1, Math.round((run.length * TRACK_STEP_MS) / MIN))} min (limit ${dopSettings().speedLimitKmph})`,
        severity: top.speedKmph >= 90 ? 'critical' : 'warning',
      });
      run = [];
    };
    for (const pt of points) {
      if (pt.speedKmph > dopSettings().speedLimitKmph) run.push(pt);
      else flush();
    }
    flush();

    // harsh driving the device reported (accelerometer)
    for (const x of this.harshOf(trip, now)) {
      if (points.length === 0 || x.t > points[points.length - 1].t) continue;
      const at = points.reduce((a, b) => (Math.abs(b.t - x.t) < Math.abs(a.t - x.t) ? b : a));
      push({
        type: 'harsh',
        start: x.t,
        end: x.t,
        lat: at.lat,
        lng: at.lng,
        title: ALERT_LABEL[x.kind],
        detail: `Sent by the device at ${at.speedKmph} km/h`,
        severity: 'warning',
      });
    }

    // detour
    const off = offKm.map((x, i) => (x > 0.05 ? i : -1)).filter(i => i >= 0);
    if (off.length > 0) {
      const maxKm = Math.max(...off.map(i => offKm[i]));
      const at = points[off[Math.floor(off.length / 2)]];
      push({
        type: 'deviation',
        start: points[off[0]].t,
        end: points[off[off.length - 1]].t,
        lat: at.lat,
        lng: at.lng,
        title: 'Off the planned route',
        detail: `Up to ${maxKm.toFixed(1)} km away from the route for ${Math.max(1, Math.round((off.length * TRACK_STEP_MS) / MIN))} min`,
        severity: (maxKm >= 5 ? 'critical' : maxKm >= 2 ? 'warning' : 'info') as EventSeverity,
      });
    }

    events.sort((a, b) => a.start - b.start);

    // ---- totals ---------------------------------------------------------
    let covered = 0;
    let haltedMs = 0;
    let movingMs = 0;
    let maxSpeed = 0;
    for (const pt of points.slice(0, -1)) {
      covered += (pt.speedKmph * TRACK_STEP_MS) / HOUR;
      if (pt.speedKmph === 0) haltedMs += TRACK_STEP_MS;
      else movingMs += TRACK_STEP_MS;
      maxSpeed = Math.max(maxSpeed, pt.speedKmph);
    }
    return {
      tripId,
      points,
      events,
      plannedPath: coords.map(c => ({ lat: c.lat, lng: c.lng })),
      distanceKm: Math.round(covered),
      maxSpeedKmph: maxSpeed,
      avgSpeedKmph: movingMs > 0 ? Math.round(covered / (movingMs / HOUR)) : 0,
      movingMin: Math.round(movingMs / MIN),
      haltMin: Math.round(haltedMs / MIN),
    };
  }

  private tripsInWindow(v: VehicleModel, now: number): DopTrip[] {
    const from = this.legAt(v, now - PAST_WINDOW - v.legDur);
    const to = this.legAt(v, now + FUTURE_WINDOW) + 1;
    const out: DopTrip[] = [];
    for (let k = from; k <= to; k++) out.push(this.buildTrip(v, k, now));
    return out;
  }

  /** The trip the vehicle is on now, or about to start if it is waiting at a hub. */
  private currentTrip(v: VehicleModel, now: number): DopTrip {
    const k = this.legAt(v, now);
    const trip = this.buildTrip(v, k, now);
    return trip.state === 'completed' ? this.buildTrip(v, k + 1, now) : trip;
  }

  // ---- where a vehicle is -------------------------------------------------

  private stateAt(v: VehicleModel, trip: DopTrip, now: number): ModelState {
    const stops = v.route.route.stops;
    const byName = (name: string): DopStop =>
      stops.find(s => s.name === name) as DopStop;
    const at = (name: string): LatLng => ({
      lat: byName(name).lat,
      lng: byName(name).lng,
    });

    if (trip.state === 'scheduled') {
      // Waiting at the origin; the engine is on shortly before it leaves.
      const leaves = trip.stops[0].expectedDeparture ?? trip.stops[0].scheduledDeparture ?? 0;
      return {
        position: at(trip.from),
        heading: bearing(at(trip.stops[0].name), at(trip.stops[1].name)),
        speedKmph: 0,
        status: leaves - now < 30 * MIN ? 'idle' : 'halted',
        nextStop: trip.stops[1].name,
        etaMin: null,
      };
    }

    const ts = trip.stops;
    const j = ts.findIndex(s => s.arrivedAt !== null && s.departedAt === null);
    if (j >= 0) {
      const next = ts[Math.min(j + 1, ts.length - 1)];
      const sinceArrival = now - (ts[j].arrivedAt as number);
      const untilLeaves = ((ts[j].expectedDeparture ?? now) as number) - now;
      const dwell = ((ts[j].expectedDeparture ?? now) as number) - (ts[j].arrivedAt as number);
      // Loading and unloading: the engine is on for the first and the last minutes of the halt.
      const first = dwell >= 45 * MIN ? 25 * MIN : 10 * MIN;
      const last = dwell >= 45 * MIN ? 15 * MIN : 6 * MIN;
      return {
        position: at(ts[j].name),
        heading: bearing(at(ts[j].name), at(next.name)),
        speedKmph: 0,
        status: sinceArrival < first || untilLeaves < last ? 'idle' : 'halted',
        nextStop: next.name,
        etaMin:
          next.expectedArrival !== null
            ? Math.max(0, Math.ceil((next.expectedArrival - now) / MIN))
            : null,
      };
    }

    // Between two stops: find the last one it left.
    let leg = 0;
    for (let i = 0; i < ts.length - 1; i++) {
      if (ts[i].departedAt !== null) leg = i;
    }
    const a = ts[leg];
    const b = ts[leg + 1];
    const arrive = b.expectedArrival as number;
    const k = Number(trip.id.slice(trip.id.lastIndexOf('-L') + 2));
    const l = this.legModel(v, k, ts, [])[leg];
    const haltLen = l.haltEnd - l.haltStart;
    const moving = Math.max(1, l.arr - l.dep - haltLen);
    const inHalt = haltLen > 0 && now >= l.haltStart && now < l.haltEnd;
    const tau = haltLen > 0 && now >= l.haltStart ? (now >= l.haltEnd ? now - l.dep - haltLen : l.haltStart - l.dep) : now - l.dep;
    const u = Math.min(1, Math.max(0, tau / moving));
    const n = l.buckets.length;
    const bi = Math.min(n - 1, Math.floor(u * n));
    let p = 0;
    for (let q = 0; q < bi; q++) p += l.buckets[q] / n;
    p += (l.buckets[bi] * (u * n - bi)) / n;
    const pa = at(a.name);
    const pb = at(b.name);
    const heading = bearing(pa, pb);
    let lat = pa.lat + (pb.lat - pa.lat) * p;
    let lng = pa.lng + (pb.lng - pa.lng) * p;
    const dev = this.deviationFor(v, k, ts.length);
    if (dev && dev.seg === leg && p > dev.s && p < dev.e) {
      const off = dev.maxKm * Math.sin((Math.PI * (p - dev.s)) / (dev.e - dev.s));
      const perp = ((heading + 90) * Math.PI) / 180;
      lat += (off * Math.cos(perp)) / 111;
      lng += (off * Math.sin(perp)) / (111 * Math.cos((lat * Math.PI) / 180));
    }
    const base = l.km / (moving / HOUR);
    const noise = (rnd(v.index, Math.floor(now / 12_000)) - 0.5) * 6;
    // A halt between stops: the engine is off for about two in five of them, on (waiting, queue) for the rest.
    const engineOn = hashStr(`${trip.id}:${leg}:eng`) % 5 >= 2;
    return {
      position: { lat, lng },
      heading,
      speedKmph: inHalt ? 0 : Math.max(6, Math.round(base * l.buckets[bi] + noise)),
      status: inHalt ? (engineOn ? 'idle' : 'halted') : 'running',
      nextStop: b.name,
      etaMin: Math.max(0, Math.ceil((arrive - now) / MIN)),
    };
  }

  // ---- snapshot -----------------------------------------------------------

  /** When a device is silent: short drop-outs and the odd long outage (a dead device waiting for the vendor). */
  private offlineSpans(v: VehicleModel, from: number, to: number): [number, number][] {
    const out: [number, number][] = [];
    for (let w = Math.floor(from / OFFLINE_WINDOW); w <= Math.floor(to / OFFLINE_WINDOW); w++) {
      if (rnd(v.index, w * 7 + 3) < OFFLINE_CHANCE) out.push([w * OFFLINE_WINDOW, (w + 1) * OFFLINE_WINDOW]);
    }
    for (let e = Math.floor((from - 4 * DAY) / OFFLINE_EPOCH); e <= Math.floor(to / OFFLINE_EPOCH); e++) {
      if (rnd(v.index, e * 11 + 9) >= LONG_OFFLINE_CHANCE) continue;
      const s = e * OFFLINE_EPOCH + rnd(v.index, e * 11 + 10) * 2 * DAY;
      const end = s + (36 + rnd(v.index, e * 11 + 12) * 48) * HOUR;
      if (end > from && s < to) out.push([Math.floor(s), Math.floor(end)]);
    }
    // Two vehicles per circle take turns having a long outage, so every circle always has a silent device (a dead device waiting for the vendor).
    const pin = this.circleNames.indexOf(v.circle);
    if ((v.role === 'offA' || v.role === 'offB') && pin >= 0) {
      const P = 4 * DAY;
      const off = ((pin * 29) % 96) * HOUR;
      for (let e = Math.floor((from - 5 * DAY) / P); e <= Math.floor(to / P); e++) {
        const s0 = e * P + off + (v.role === 'offB' ? 48 * HOUR : 0);
        const e0 = s0 + 48 * HOUR;
        if (e0 > from && s0 < to) out.push([s0, e0]);
      }
    }
    return out;
  }

  private offlineSince(v: VehicleModel, now: number): number | null {
    const hit = this.offlineSpans(v, now, now).find(([s, e]) => s <= now && now < e);
    return hit ? hit[0] : null;
  }

  /** Alarm the device sends in one 20-minute window, if any. About 55 a day over a fleet of 300. */
  private alarmAt(v: VehicleModel, w: number): [AlertType, AlertSeverity] | null {
    const n = this.vehicles.length || 1;
    const per = (rate: number): number => rate / (72 * n);
    const table: [AlertType, AlertSeverity, number][] = [
      ['SOS', 'critical', per(0.35)],
      ['POWER_CUT', 'critical', per(0.55)],
      ['TAMPER', 'critical', per(0.3)],
      ['OVER_SPEED', 'warning', per(30)],
      ['HARSH_BRAKING', 'warning', per(6)],
      ['HARSH_ACCEL', 'warning', per(4)],
      ['RASH_TURN', 'warning', per(4)],
      ['ZONE_ENTRY_EXIT', 'warning', per(1.2)],
      ['ZONE_DELAY', 'warning', per(3)],
      ['SKIPPED_CHECKPOINT', 'warning', per(1.5)],
      ['NIGHT_DRIVING', 'warning', per(3)],
      ['CONTINUOUS_DRIVING', 'warning', per(2)],
    ];
    let x = rnd(v.index, w * 13 + 1);
    for (const [type, severity, p] of table) {
      if (x < p) return [type, severity];
      x -= p;
    }
    return null;
  }

  private buildSnapshot(now: number): DopSnapshot {
    const trips: DopTrip[] = [];
    const vehicles: DopVehicle[] = [];
    const alerts: DopAlert[] = [];

    for (const v of this.vehicles) {
      const own = this.tripsInWindow(v, now);
      trips.push(...own);

      const cur = this.currentTrip(v, now);
      const offlineSince = this.offlineSince(v, now);
      // The screen shows the newest packet that has arrived, not the moving truth of this second.
      // Ignition on: a packet every 12 s; ignition off (halted): every 20 s.
      let lastPacket = latestPacket(v.index, now, PACKET_MS);
      if (offlineSince === null && this.stateAt(v, this.currentTrip(v, lastPacket), lastPacket).status === 'halted') {
        lastPacket = latestPacket(v.index, now, PACKET_OFF_MS);
      }
      const lastUpdate = offlineSince ?? lastPacket;
      // A silent device shows where it was when it last reported.
      const live = this.stateAt(
        v,
        offlineSince !== null || lastUpdate !== now ? this.currentTrip(v, lastUpdate) : cur,
        lastUpdate
      );

      const vehicleAlerts = this.alertsFor(v, cur, now, offlineSince);
      alerts.push(...vehicleAlerts);
      const powerCut = vehicleAlerts.some(
        a => a.type === 'POWER_CUT' && a.acknowledgedAt === null
      );
      const gpsFix = offlineSince === null && !this.gpsLost(v, now);

      vehicles.push({
        id: v.id,
        regNo: v.regNo,
        routeId: v.route.route.id,
        routeName: v.route.route.name,
        circle: v.route.route.circle,
        position: live.position,
        heading: live.heading,
        speedKmph: offlineSince !== null ? 0 : live.speedKmph,
        status: offlineSince !== null ? 'offline' : live.status,
        lastUpdate,
        tripId: cur.id,
        nextStop: live.nextStop,
        etaMin: offlineSince !== null ? null : live.etaMin,
        delayMin: cur.delayMin,
        driverName: this.saved.drivers[v.id]?.name ?? v.driverName,
        driverPhone: this.saved.drivers[v.id]
          ? this.saved.drivers[v.id].phone
          : v.driverPhone,
        driverLicence: v.driverLicence,
        ownership: v.ownership,
        contractor: v.contractor,
        vehicleType: v.vehicleType,
        deviceImei: v.deviceImei,
        internalBatteryV: v.batteryV,
        mainBatteryV: powerCut ? 0 : Math.round((11.8 + rnd(v.index, 13) * 0.8) * 10) / 10,
        gpsFix: gpsFix,
        powerConnected: !powerCut,
        satellites: gpsFix ? 8 + Math.floor(rnd(v.index, Math.floor(now / (10 * MIN)) + 60) * 19) : 0,
        gsmSignal: this.gsmSignal(v, now),
        firmware: rnd(v.index, 31) < 0.015 ? 'V3.0.4' : 'V3.1.1',
        ignition: offlineSince === null && (live.status === 'running' || live.status === 'idle'),
        altitudeM: Math.round(20 + rnd(v.index, 71) * 180),
        operator: ['VODAFONE', 'AIRTEL', 'BSNL'][Math.floor(rnd(v.index, 72) * 3)],
        hdop: gpsFix ? Math.round((0.5 + rnd(v.index, Math.floor(now / (10 * MIN)) + 73) * 1.3) * 10) / 10 : 0,
        capacityKg: v.capacityKg,
        loadKg: cur.state === 'scheduled' ? null : this.loadOf(v, cur.id),
      });
    }

    this.guaranteeStatuses(vehicles, now);
    alerts.push(...this.coverAlerts(now - ALERT_KEEP, now, now));
    alerts.push(...this.freshAlerts(now));
    for (const d of this.demoAlerts) {
      const delayMs = (90 + (hashStr(d.id) % 180)) * 1000;
      alerts.push({ ...d, acknowledgedAt: this.acked.get(d.id) ?? (d.raisedAt + delayMs <= now ? d.raisedAt + delayMs : null) });
    }
    alerts.sort((a, b) => b.raisedAt - a.raisedAt);
    return this.scoped({
      now,
      routes: this.routeModels.map(r => this.routeWithSettings(r.route)),
      vehicles,
      trips,
      alerts,
      incidents: this.buildIncidents(alerts, trips, vehicles, now, [now - 7 * DAY, now]),
      tickets: this.buildTickets(now),
    });
  }

  /** Keeps only the chosen circle (all circles when none is chosen). */
  private scoped(snap: DopSnapshot): DopSnapshot {
    const c = this.scope.circle;
    if (c === 'all') return snap;
    const routes = snap.routes.filter(r => r.circle === c);
    const rid = new Set(routes.map(r => r.id));
    const vehicles = snap.vehicles.filter(v => rid.has(v.routeId));
    const vid = new Set(vehicles.map(v => v.id));
    return {
      ...snap,
      routes,
      vehicles,
      trips: snap.trips.filter(t => rid.has(t.routeId)),
      alerts: snap.alerts.filter(a => vid.has(a.vehicleId)),
      incidents: snap.incidents.filter(i => vid.has(i.vehicleId)),
      tickets: snap.tickets.filter(t => vid.has(t.vehicleId)),
    };
  }

  private makeAlert(
    id: string,
    v: VehicleModel,
    type: AlertType,
    severity: AlertSeverity,
    raisedAt: number
  ): DopAlert {
    // Demo only: an alert that is more than 25 minutes old was dealt with by an operator
    // (a few stay open so the "overdue" look can be seen). Real alerts stay open until acknowledged.
    const now = Date.now();
    // About 96 % are acknowledged within 5 minutes; a few recent ones are still waiting for someone.
    const delayMs = Math.round((0.5 + rnd(v.index, raisedAt % 977) * 4.2 + (rnd(v.index, raisedAt % 331) < 0.035 ? 4 : 0)) * MIN);
    const stuck = raisedAt > now - 8 * HOUR && rnd(v.index, Math.floor(raisedAt / MIN) + 7) < 0.06;
    const autoAck = !stuck && raisedAt + delayMs <= now ? raisedAt + delayMs : null;
    return {
      id,
      vehicleId: v.id,
      regNo: v.regNo,
      type,
      severity,
      raisedAt,
      ackDeadline: raisedAt + ACK_MS,
      acknowledgedAt: this.acked.get(id) ?? autoAck,
    };
  }

  /**
   * Alerts the platform works out from a trip (the device does not send these): far from the
   * planned route, and stopped too long away from a stop. The limits are on the Alert Rules screen.
   */
  private tripAlerts(v: VehicleModel, cur: DopTrip, now: number): DopAlert[] {
    const out: DopAlert[] = [];
    // Platform-made alerts for the current trip (the device does not send these):
    // far from the planned route, and stopped too long away from a stop.
    const kTrip = Number(cur.id.slice(cur.id.lastIndexOf('-L') + 2));
    if (cur.deviationKm !== null && cur.deviationKm >= dopSettings().deviationKm) {
      const dev = this.deviationFor(v, kTrip, cur.stops.length);
      if (dev) {
        const dep = cur.stops[dev.seg].expectedDeparture as number;
        const arr = cur.stops[dev.seg + 1].expectedArrival as number;
        const at = dep + dev.s * (arr - dep);
        if (at <= now) {
          out.push(
            this.makeAlert(
              `${cur.id}-DEVIATION`,
              v,
              'DEVIATION',
              cur.deviationKm >= 5 ? 'critical' : 'warning',
              at
            )
          );
        }
      }
    }
    if (cur.state !== 'scheduled' && !Number.isNaN(kTrip)) {
      const all = v.route.route.stops;
      const order = all.map((_, i) => i);
      if (((kTrip % 2) + 2) % 2 !== 0) order.reverse();
      const coords: DopStop[] = order.map(i => all[i]);
      const need = dopSettings().stoppageMin * MIN;
      this.legModel(v, kTrip, cur.stops, coords).forEach((l, i) => {
        if (l.haltEnd - l.haltStart >= need && now >= l.haltStart + need) {
          // Most long halts are at a known rest point and raise no alert.
          if (rnd(v.index, kTrip * 31 + i + 7600) < 0.2) {
            out.push(this.makeAlert(`${cur.id}-STOP-${i}`, v, 'STOPPAGE', 'warning', l.haltStart + need));
          }
        }
      });
    }

    return out;
  }

  private alertsFor(
    v: VehicleModel,
    cur: DopTrip,
    now: number,
    offlineSince: number | null
  ): DopAlert[] {
    const out: DopAlert[] = [];
    // Device alarms: a few per day across the fleet.
    const w1 = Math.floor(now / ALERT_WINDOW);
    for (let w = w1; w > w1 - ALERT_KEEP / ALERT_WINDOW; w--) {
      const alarm = this.alarmAt(v, w);
      if (!alarm) continue;
      const [type, severity] = alarm;
      const raisedAt = fitAlertTime(type, w * ALERT_WINDOW + Math.floor(rnd(v.index, w) * ALERT_WINDOW));
      if (raisedAt > now) continue;
      out.push(this.makeAlert(`${v.id}-${type}-${w}`, v, type, severity, raisedAt));
    }

    // Device silent for more than 15 minutes (tender: offline longer than 15 min is an incident).
    if (offlineSince !== null && now - offlineSince > dopSettings().offlineMin * MIN) {
      out.push(
        this.makeAlert(
          `${v.id}-OFFLINE-${offlineSince}`,
          v,
          'OFFLINE',
          'warning',
          offlineSince + dopSettings().offlineMin * MIN
        )
      );
    }

    out.push(...this.tripAlerts(v, cur, now));

    // Running 30+ minutes behind the timetable.
    if (cur.state === 'running') {
      const late = cur.stops.find(
        s =>
          s.arrivedAt !== null &&
          s.scheduledArrival !== null &&
          s.arrivedAt - s.scheduledArrival >= 30 * MIN
      );
      if (late) {
        out.push(
          this.makeAlert(`${cur.id}-LATE`, v, 'LATE_TRIP', 'warning', late.arrivedAt as number)
        );
      }
    }
    return out;
  }

  // ===========================================================================================
  // The bounded, backend-shaped contract (see dop-feed.ts). Everything below answers like the
  // real backend will: one page and a few counts, aggregates from a cache, a little delay.
  // The made-up world itself (buildSnapshot and friends) stands in for MySQL + DynamoDB + Cortex.
  // ===========================================================================================

  readonly pollSeconds = 15; // the device sends a packet every 10-20 s (measured), so the map refreshes every 15 s
  private clockSkew = 0;
  private readonly auth = inject(AuthService);
  /** Who acknowledges and logs in the sample feed: the signed-in person. */
  private get operator(): string {
    return this.auth.user()?.userName || 'Control room';
  }
  private worldAt = 0;
  private worldSnap: DopSnapshot | null = null;
  private cache = new Map<string, { at: number; value: unknown }>();
  private logEntries: LogEntry[] = this.loadJson<LogEntry[]>('dop.shiftLog', []);
  private installList: InstallRequest[] = this.loadJson<InstallRequest[]>('dop.installRequests.v2', this.sampleInstalls());

  now(): number {
    return Date.now() + this.clockSkew;
  }

  /** The made-up world, rebuilt at most every few seconds. The real backend never builds this. */
  private world(): DopSnapshot {
    const t = Date.now();
    if (t >= this.nextDemoAt) {
      this.addDemoAlert(t);
      this.nextDemoAt = t + this.demoGapMs();
      this.worldSnap = null;
    }
    if (!this.worldSnap || t - this.worldAt > 3000) {
      this.worldSnap = this.buildSnapshot(t);
      this.worldAt = t;
    }
    return this.worldSnap;
  }

  private stale(): void {
    this.worldSnap = null;
  }

  /** Answers after a short, uneven delay, like a real request. The value is worked out on subscribe. */
  private reply<T>(work: () => T, ms = 180): Observable<T> {
    return defer(() => of(work())).pipe(delay(ms + Math.round(Math.random() * 160)));
  }

  /** A slow aggregate that the real server keeps in a cache. */
  private cached<T>(key: string, ttlMs: number, work: () => T): T {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
    const value = work();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  private slice<T>(rows: T[], q: PageQuery): Page<T> {
    const size = Math.max(1, Math.min(100, q.size));
    const page = Math.max(0, q.page);
    return { rows: rows.slice(page * size, page * size + size), total: rows.length, page, size };
  }

  private matches(text: string[], q: string): boolean {
    const w = q.trim().toLowerCase();
    return !w || text.join(' ').toLowerCase().includes(w);
  }

  private loadJson<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw) as T;
    } catch {
      /* use the fallback */
    }
    return fallback;
  }

  private saveJson(key: string, v: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* the change lasts until the page is reloaded */
    }
  }

  // ---- live -----------------------------------------------------------------------------------------

  readonly fleet$: Observable<FleetState> = // also refreshes the moment another circle is chosen, so the map does not wait for the next poll
  merge(timer(0, this.pollSeconds * 1000), this.scope.circle$.pipe(skip(1))).pipe(
    filter(() => !document.hidden),
    map(() => this.fleetNow()),
    delay(200),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  protected fleetNow(): FleetState {
    const snap = this.world();
    const onRoad = snap.vehicles;
    const counts = { running: 0, idle: 0, halted: 0, offline: 0 } as Record<VehicleStatus, number>;
    onRoad.forEach(v => counts[v.status]++);
    const open = snap.alerts.filter(a => a.acknowledgedAt === null && a.type !== 'LATE_TRIP');
    return {
      serverTime: Date.now(),
      receivedAt: Date.now(),
      vehicles: onRoad,
      counts,
      alerts: {
        open: open.length,
        critical: open.filter(a => a.severity === 'critical').length,
        unacknowledged: open.slice(0, 8).map(a => this.joinAlert(a, snap)),
      },
    };
  }

  private joinAlert(a: DopAlert, snap: DopSnapshot): DopAlert {
    const v = snap.vehicles.find(x => x.id === a.vehicleId);
    return v ? { ...a, routeName: v.routeName, driverName: v.driverName, driverPhone: v.driverPhone } : a;
  }

  // ---- reference data ----------------------------------------------------------------------------------

  routes(): Observable<DopRoute[]> {
    return this.reply(() => this.world().routes);
  }

  routeDetail(routeId: string): Observable<RouteDetail> {
    return this.reply(() => {
      const snap = this.world();
      const route = snap.routes.find(r => r.id === routeId) as DopRoute;
      const vehicles = snap.vehicles.filter(v => v.routeId === routeId);
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      const schedule = snap.trips
        .filter(t => t.routeId === routeId && (t.stops[0].scheduledDeparture ?? 0) >= day.getTime() && (t.stops[0].scheduledDeparture ?? 0) < day.getTime() + 86_400_000)
        .sort((a, b) => (a.stops[0].scheduledDeparture ?? 0) - (b.stops[0].scheduledDeparture ?? 0))
        .slice(0, 24)
        .map(t => ({
          direction: `${t.from} to ${t.to}`,
          vehicleRegNo: t.regNo,
          stops: t.stops.map(x => ({ name: x.name, at: (x.scheduledArrival ?? x.scheduledDeparture ?? 0) as number })),
        }));
      return { route, vehicles, schedule };
    }, 300);
  }

  saveRouteSettings(change: RouteSettingsChange): Observable<void> {
    return this.reply(() => {
      this.doSaveRouteSettings(change);
      this.stale();
    }, 250);
  }

  // ---- alerts ----------------------------------------------------------------------------------------------

  alerts(q: AlertQuery): Observable<AlertList> {
    return this.reply(() => {
      const snap = this.world();
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      const all = snap.alerts.filter(a => a.type !== 'LATE_TRIP' || q.type === 'LATE_TRIP');
      const fromMs = q.from ? new Date(`${q.from}T00:00:00`).getTime() : null;
      const toMs = q.to ? new Date(`${q.to}T23:59:59.999`).getTime() : null;
      const open = all.filter(a => a.acknowledgedAt === null);
      const rows = all
        .map(a => this.joinAlert(a, snap))
        .filter(
          a =>
            (q.status === 'all' || (q.status === 'open' ? a.acknowledgedAt === null : a.acknowledgedAt !== null)) &&
            (q.severity === 'all' || a.severity === q.severity) &&
            (q.type === 'all' || a.type === q.type) &&
            (fromMs === null || a.raisedAt >= fromMs) &&
            (toMs === null || a.raisedAt <= toMs) &&
            this.matches([a.regNo, a.driverName ?? '', a.routeName ?? ''], q.q)
        )
        .sort((x, y) => (x.acknowledgedAt === null ? 0 : 1) - (y.acknowledgedAt === null ? 0 : 1) || y.raisedAt - x.raisedAt);
      return {
        ...this.slice(rows, q),
        counts: {
          open: open.length,
          critical: open.filter(a => a.severity === 'critical').length,
          ackLate: open.filter(a => Date.now() > a.ackDeadline).length,
          acknowledgedToday: all.filter(a => a.acknowledgedAt !== null && a.acknowledgedAt >= day.getTime()).length,
        },
      };
    });
  }

  acknowledge(alertId: string): Observable<void> {
    return this.reply(() => {
      this.doAcknowledge(alertId);
      this.stale();
    }, 150);
  }

  // ---- trips ------------------------------------------------------------------------------------------------------

  trips(q: TripQuery): Observable<TripList> {
    return this.reply(() => {
      const snap = this.world();
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      const lastAt = (t: DopTrip): number => (t.stops[t.stops.length - 1].arrivedAt ?? 0) as number;
      const doneToday = snap.trips.filter(t => t.state === 'completed' && lastAt(t) >= day.getTime());
      const running = snap.trips.filter(t => t.state === 'running');
      const counts = {
        ongoing: running.length,
        completedToday: doneToday.length,
        completed: snap.trips.filter(t => t.state === 'completed').length,
        scheduled: snap.trips.filter(t => t.state === 'scheduled').length,
        late: running.filter(t => t.delayMin >= lateMin()).length,
        deviating: running.filter(t => t.deviationKm !== null).length,
        onTimePct: doneToday.length ? Math.round((doneToday.filter(t => t.delayMin <= onTimeGraceMin()).length / doneToday.length) * 100) : null,
      };
      const order = (t: DopTrip): number => (t.state === 'running' ? 0 : t.state === 'scheduled' ? 1 : 2);
      const fromMs = q.from ? new Date(`${q.from}T00:00:00`).getTime() : null;
      const toMs = q.to ? new Date(`${q.to}T23:59:59.999`).getTime() : null;
      const rows = snap.trips
        .filter(t => {
          if (q.state !== 'all' && t.state !== q.state) return false;
          if (q.routeId && t.routeId !== q.routeId) return false;
          if (!this.matches([t.regNo, t.routeName, t.from, t.to], q.q)) return false;
          if (fromMs !== null || toMs !== null) {
            const tripTime = t.stops[0]?.expectedDeparture ?? lastAt(t);
            if (fromMs !== null && tripTime < fromMs) return false;
            if (toMs !== null && tripTime > toMs) return false;
          }
          return true;
        })
        .sort((a, b) => order(a) - order(b) || (a.state === 'completed' ? lastAt(b) - lastAt(a) : (a.stops[0].expectedDeparture ?? 0) - (b.stops[0].expectedDeparture ?? 0)))
        .map(t => ({ ...t, driverName: snap.vehicles.find(v => v.id === t.vehicleId)?.driverName }));
      return { ...this.slice(rows, q), counts };
    });
  }

  trip(tripId: string): Observable<DopTrip | null> {
    return this.reply(() => this.world().trips.find(t => t.id === tripId) ?? null, 150);
  }

  track(tripId: string): Observable<DopTrack | null> {
    return this.reply(() => {
      const t = this.buildTrack(tripId, Date.now());
      if (!t || t.points.length <= 600) return t;
      const step = Math.ceil(t.points.length / 600);
      return { ...t, points: t.points.filter((_, i) => i % step === 0 || i === t.points.length - 1) };
    }, 300);
  }

  hubBoard(hub: string): Observable<HubBoardData> {
    return this.reply(() => {
      const snap = this.world();
      const hubs = hubNames(snap.trips);
      const chosen = hubs.includes(hub) ? hub : (hubs[0] ?? '');
      const b = buildHubBoard(snap.trips, snap.vehicles, chosen, Date.now());
      return { hubs, hub: chosen, arrivals: b.arrivals.slice(0, 40), departures: b.departures.slice(0, 40), counts: b.counts };
    }, 250);
  }

  // ---- incidents, SLA, shift log -----------------------------------------------------------------------------------------

  incidents(q: IncidentQuery): Observable<IncidentList> {
    return this.reply(() => {
      const snap = this.world();
      const now = Date.now();
      const day = new Date(now);
      day.setHours(0, 0, 0, 0);
      const all = snap.incidents.map(i => ({ i, t: incidentTimers(i, now) }));
      const active = all.filter(r => !r.t.closed);
      const doneToday = all.filter(r => r.t.closed && (r.i.resolvedAt as number) >= day.getTime());
      const counts = {
        active: active.length,
        resolved: all.length - active.length,
        escalated: active.filter(r => r.t.level >= 2).length,
        ackLate: active.filter(r => r.t.ackLeftMs !== null && r.t.ackLeftMs < 0).length,
        pastDeadline: active.filter(r => r.t.pastResolveDeadline).length,
        resolvedToday: doneToday.length,
        avgResolveMin: doneToday.length ? Math.round(doneToday.reduce((a, r) => a + ((r.i.resolvedAt as number) - r.i.openedAt), 0) / doneToday.length / 60_000) : null,
      };
      const rows = all
        .filter(
          r =>
            (q.tab === 'all' || (q.tab === 'active' ? !r.t.closed : r.t.closed)) &&
            (!q.escalatedOnly || (!r.t.closed && r.t.level >= 2)) &&
            (q.type === 'all' || r.i.type === q.type) &&
            this.matches([r.i.code, r.i.regNo, r.i.routeName, r.i.driverName], q.q)
        )
        .sort((a, b) => (a.t.closed !== b.t.closed ? (a.t.closed ? 1 : -1) : !a.t.closed ? b.t.level - a.t.level || a.i.openedAt - b.i.openedAt : (b.i.resolvedAt as number) - (a.i.resolvedAt as number)))
        .map(r => r.i);
      return { ...this.slice(rows, q), counts };
    });
  }

  logIncident(input: NewIncident): Observable<DopIncident> {
    return this.reply(() => {
      const id = this.doLogIncident(input, this.operator);
      this.stale();
      return this.world().incidents.find(i => i.id === id) as DopIncident;
    }, 250);
  }

  incidentAction(incidentId: string, kind: Exclude<IncidentActionKind, 'opened'>, text: string): Observable<DopIncident> {
    return this.reply(() => {
      this.doIncidentAction(incidentId, kind, text, this.operator);
      this.stale();
      return this.world().incidents.find(i => i.id === incidentId) as DopIncident;
    }, 250);
  }

  sla(): Observable<SlaSummary> {
    return this.reply(() => this.cached('sla', 60_000, () => this.buildSla()), 500);
  }

  private buildSla(): SlaSummary {
    const now = Date.now();
    const DAY = 86_400_000;
    const sod = (t: number): number => {
      const d = new Date(t);
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    };
    const today = sod(now);
    const hist = this.buildReportData(today - 27 * DAY, now, now);
    const live = this.world();
    const inc = new Map<string, DopIncident>();
    hist.incidents.forEach(i => inc.set(i.id, i));
    live.incidents.forEach(i => inc.set(i.id, i));
    const needsAck = (a: DopAlert): boolean => a.type !== 'LATE_TRIP';
    const inTime = (a: DopAlert): boolean => a.acknowledgedAt !== null && a.acknowledgedAt <= a.ackDeadline;
    const pct = (p: number, w: number): number | null => (w === 0 ? null : Math.round((p / w) * 1000) / 10);
    const monthStart = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime();
    const alertsToday = live.alerts.filter(a => needsAck(a) && a.raisedAt >= today);
    const monthInc = [...inc.values()].filter(i => i.openedAt >= monthStart).map(i => ({ i, t: incidentTimers(i, now) }));
    const breaches = monthInc.filter(r => r.t.kpiBreach);
    const byType = new Map<string, { incidents: number; late: number; breaches: number }>();
    for (const r of monthInc) {
      const k = INCIDENT_LABEL[r.i.type];
      const row = byType.get(k) ?? { incidents: 0, late: 0, breaches: 0 };
      row.incidents++;
      if (r.t.kpiBreach) row.breaches++;
      if (r.i.acknowledgedAt === null || r.i.acknowledgedAt - r.i.openedAt > 5 * 60_000) row.late++;
      byType.set(k, row);
    }
    const monday = today - ((new Date(now).getDay() + 6) % 7) * DAY;
    const weeks = [0, 1, 2, 3].map(w => {
      const from = monday - w * 7 * DAY;
      const to = from + 7 * DAY;
      const al = hist.alerts.filter(a => needsAck(a) && a.raisedAt >= from && a.raisedAt < to);
      const ic = [...inc.values()].filter(i => i.openedAt >= from && i.openedAt < to);
      const br = ic.filter(i => incidentTimers(i, now).kpiBreach).length;
      return { label: w === 0 ? 'This week' : w === 1 ? 'Last week' : `${w} weeks ago`, alerts: al.length, ackPct: pct(al.filter(inTime).length, al.length), incidents: ic.length, inTimePct: pct(ic.length - br, ic.length), breaches: br };
    });
    const atRisk: SlaSummary['atRisk'] = [];
    live.alerts.filter(a => needsAck(a) && a.acknowledgedAt === null && a.ackDeadline - now < 120_000).forEach(a =>
      atRisk.push({ kind: 'alert', ref: a.id.slice(-8), regNo: a.regNo, what: ALERT_LABEL[a.type], msLeft: a.ackDeadline - now })
    );
    live.incidents.forEach(i => {
      const t = incidentTimers(i, now);
      if (!t.closed && (t.pastResolveDeadline || t.usedPct >= 75 || t.kpiBreach)) {
        atRisk.push({ kind: 'incident', ref: i.code, regNo: i.regNo, what: INCIDENT_LABEL[i.type], msLeft: t.resolveLeftMs });
      }
    });
    atRisk.sort((a, b) => a.msLeft - b.msLeft);
    const tix = live.tickets.filter(t => t.status !== 'resolved');
    return {
      today: { alerts: alertsToday.length, acknowledgedInTime: alertsToday.filter(inTime).length },
      month: { incidents: monthInc.length, breaches: breaches.length, penaltyPct: breaches.length },
      atRisk: atRisk.slice(0, 12),
      byType: [...byType.entries()].map(([type, v]) => ({ type, ...v })).sort((a, b) => b.breaches - a.breaches || b.incidents - a.incidents),
      weeks,
      breaches: breaches.sort((a, b) => b.i.openedAt - a.i.openedAt).slice(0, 15).map(r => ({ code: r.i.code, regNo: r.i.regNo, type: INCIDENT_LABEL[r.i.type], openedAt: r.i.openedAt, tookMs: r.i.resolvedAt === null ? null : r.i.resolvedAt - r.i.openedAt })),
      vendorTicketsPastTarget: tix.filter(t => ticketTimers(t, now).overdue).length,
      vendorTicketsOpen: tix.length,
    };
  }

  shiftLog(range: 'shift' | 'today' | '7d'): Observable<ShiftView> {
    return this.reply(() => {
      const now = Date.now();
      const sod = new Date(now);
      sod.setHours(0, 0, 0, 0);
      const from = range === 'today' ? sod.getTime() : range === '7d' ? sod.getTime() - 6 * 86_400_000 : now - 8 * 3_600_000;
      const snap = this.world();
      const open = snap.incidents.map(i => ({ i, t: incidentTimers(i, now) })).filter(r => !r.t.closed);
      return {
        shift: shiftOf(now),
        entries: [...this.logEntries, ...this.sampleLog(from, now)].filter(e => e.at >= from).sort((a, b) => b.at - a.at).slice(0, 200),
        handover: {
          incidents: open.length,
          escalated: open.filter(r => r.t.level >= 2).length,
          alerts: snap.alerts.filter(a => a.acknowledgedAt === null && a.type !== 'LATE_TRIP').length,
          tickets: snap.tickets.filter(t => t.status !== 'resolved').length,
          devices: snap.vehicles.filter(v => healthLevel(deviceIssues(v, now)) === 'critical').length,
          urgent: open.sort((a, b) => b.t.level - a.t.level || a.i.openedAt - b.i.openedAt).slice(0, 5).map(r => `${r.i.code} ${INCIDENT_LABEL[r.i.type]} ${r.i.regNo} (level ${r.t.level})`),
        },
      };
    });
  }

  /** Sample control-room log: about three entries per circle per hour, and a handover at each shift change. */
  private sampleLog(from: number, now: number): LogEntry[] {
    const out: LogEntry[] = [];
    const only = this.scope.circle;
    const ops = ['Operator A. Khan', 'Operator S. Iyer', 'Operator P. Das', 'Floor manager R. Sharma'];
    const lines: [LogEntry['kind'], (r: string, d: string) => string][] = [
      ['call', (r, d) => `Called the driver of ${r} (${d}): reached, reason noted.`],
      ['note', (r) => `${r} checked on the map, back on the planned route.`],
      ['issue', (r) => `${r}: device reported late, vendor help desk informed.`],
      ['call', (r, d) => `Driver ${d} of ${r} asked to take a rest break at the next halt.`],
      ['note', (r) => `${r} loading finished at the hub, departure confirmed.`],
      ['issue', (r) => `${r}: halt longer than planned at a checkpoint, driver called.`],
    ];
    this.circleNames.forEach((c, ci) => {
      if (only !== 'all' && only !== c) return;
      const fleet = this.circleFleet.get(c) as VehicleModel[];
      // three entries per circle per hour
      for (let q = Math.floor(from / (20 * MIN)) - 1; q <= Math.floor(now / (20 * MIN)); q++) {
        const at = Math.floor((q + 0.1 + 0.8 * rnd(ci + 3000, q)) * 20 * MIN);
        if (at < from || at > now) continue;
        const v = fleet[Math.floor(rnd(ci + 3100, q) * fleet.length)];
        const [kind, text] = lines[Math.floor(rnd(ci + 3200, q) * lines.length)];
        out.push({ id: `LS-${ci}-${q}`, at, by: ops[Math.floor(rnd(ci + 3300, q) * ops.length)], kind, regNo: v.regNo, text: text(v.regNo, v.driverName) });
      }
    });
    if (only === 'all') {
      for (let h = Math.floor(from / HOUR) - 1; h <= Math.floor(now / HOUR); h++) {
        const at = h * HOUR + 5 * MIN;
        const hour = new Date(at).getHours();
        if (at < from || at > now || ![6, 14, 22].includes(hour)) continue;
        out.push({ id: `LS-H-${h}`, at, by: 'Floor manager R. Sharma', kind: 'handover', regNo: '', text: `Handover to the ${shiftOf(at)} shift. All open incidents and alerts were gone through.` });
      }
    }
    return out;
  }

  private pushLog(kind: LogEntry['kind'], regNo: string, text: string): LogEntry {
    const e: LogEntry = { id: 'L' + Date.now().toString(36), at: Date.now(), by: this.operator, kind, regNo, text };
    this.logEntries = [e, ...this.logEntries].slice(0, 1000);
    this.saveJson('dop.shiftLog', this.logEntries);
    return e;
  }

  addLogEntry(kind: Exclude<LogEntry['kind'], 'handover'>, regNo: string, text: string): Observable<LogEntry> {
    return this.reply(() => this.pushLog(kind, regNo, text), 150);
  }

  handOver(note: string): Observable<LogEntry> {
    return this.reply(() => {
      const snap = this.world();
      const now = Date.now();
      const open = snap.incidents.filter(i => !incidentTimers(i, now).closed);
      const parts = [
        `Handover from the ${shiftOf(now)} shift.`,
        `Open incidents: ${open.length}.`,
        `Open alerts: ${snap.alerts.filter(a => a.acknowledgedAt === null && a.type !== 'LATE_TRIP').length}.`,
        `Open vendor tickets: ${snap.tickets.filter(t => t.status !== 'resolved').length}.`,
      ];
      if (note.trim()) parts.push('Note: ' + note.trim());
      return this.pushLog('handover', '', parts.join(' '));
    }, 200);
  }

  // ---- devices, tickets, installations -------------------------------------------------------------------------------------------

  devices(q: DeviceQuery): Observable<DeviceList> {
    return this.reply(() => {
      const snap = this.world();
      const now = Date.now();
      const openBy = new Map<string, DopTicket>();
      snap.tickets.forEach(t => {
        if (t.status !== 'resolved' && !openBy.has(t.vehicleId)) openBy.set(t.vehicleId, t);
      });
      const all: DopDevice[] = snap.vehicles.map(v => {
        const issues = deviceIssues(v, now);
        const tk = openBy.get(v.id);
        return {
          vehicleId: v.id,
          regNo: v.regNo,
          routeName: v.routeName,
          circle: v.circle,
          imei: v.deviceImei,
          lastPacketAt: v.lastUpdate,
          level: healthLevel(issues),
          issues,
          gpsFix: v.gpsFix,
          satellites: v.satellites,
          powerConnected: v.powerConnected,
          mainVoltage: v.mainBatteryV,
          internalBatteryV: v.internalBatteryV,
          gsmSignal: v.gsmSignal,
          firmware: v.firmware,
          ignition: v.ignition,
          ticketId: tk?.id,
          ticketCode: tk?.code,
          canRaiseTicket: needsTicket(issues) && !tk,
        };
      });
      const rank = { critical: 0, warning: 1, ok: 2 };
      const rows = all
        .filter(d => (q.level === 'all' || (q.level === 'no-ticket' ? d.canRaiseTicket : d.level === q.level)) && (!q.routeId || snap.vehicles.find(v => v.id === d.vehicleId)?.routeId === q.routeId) && this.matches([d.regNo, d.imei, d.routeName, d.circle], q.q))
        .sort((a, b) => rank[a.level] - rank[b.level] || a.regNo.localeCompare(b.regNo));
      return {
        ...this.slice(rows, q),
        counts: { total: all.length, ok: all.filter(d => d.level === 'ok').length, warning: all.filter(d => d.level === 'warning').length, critical: all.filter(d => d.level === 'critical').length, noTicket: all.filter(d => d.canRaiseTicket).length },
      };
    });
  }

  devicePacket(vehicleId: string): Observable<{ field: string; value: string; meaning: string }[]> {
    return this.reply(() => {
      const v = this.world().vehicles.find(x => x.id === vehicleId);
      return v ? lastPacketFields(v) : [];
    }, 300);
  }

  tickets(q: TicketQuery): Observable<TicketList> {
    return this.reply(() => {
      const snap = this.world();
      const now = Date.now();
      const sod = new Date(now);
      sod.setHours(0, 0, 0, 0);
      const all = snap.tickets.map(t => ({ t, k: ticketTimers(t, now) }));
      const open = all.filter(r => !r.k.closed);
      const closed = all.filter(r => r.k.closed);
      const doneToday = closed.filter(r => (r.t.resolvedAt as number) >= sod.getTime());
      const rows = all
        .filter(r => (q.tab === 'all' || (q.tab === 'open' ? !r.k.closed : r.k.closed)) && (q.type === 'all' || r.t.type === q.type) && this.matches([r.t.code, r.t.regNo, r.t.routeName, r.t.vendorRef ?? '', r.t.deviceImei], q.q))
        .sort((a, b) => (a.k.closed !== b.k.closed ? (a.k.closed ? 1 : -1) : !a.k.closed ? (a.k.leftMs as number) - (b.k.leftMs as number) : (b.t.resolvedAt as number) - (a.t.resolvedAt as number)))
        .map(r => r.t);
      return {
        ...this.slice(rows, q),
        counts: {
          open: open.length,
          waiting: open.filter(r => r.t.status === 'open').length,
          withVendor: open.filter(r => r.t.status === 'with-vendor').length,
          overdue: open.filter(r => r.k.overdue).length,
          resolvedToday: doneToday.length,
          avgFixMs: closed.length ? closed.reduce((a, r) => a + r.k.ageMs, 0) / closed.length : null,
          withinTargetPct: closed.length ? Math.round((closed.filter(r => !r.k.lateClose).length / closed.length) * 100) : null,
        },
      };
    });
  }

  raiseTicket(input: NewTicket): Observable<DopTicket> {
    return this.reply(() => {
      const id = this.doRaiseTicket(input, this.operator);
      this.stale();
      return this.world().tickets.find(t => t.id === id) as DopTicket;
    }, 250);
  }

  ticketAction(ticketId: string, kind: Exclude<TicketActionKind, 'opened'>, text: string): Observable<DopTicket> {
    return this.reply(() => {
      this.doTicketAction(ticketId, kind, text, this.operator);
      this.stale();
      return this.world().tickets.find(t => t.id === ticketId) as DopTicket;
    }, 250);
  }

  private sampleInstalls(): InstallRequest[] {
    const now = Date.now();
    const out: InstallRequest[] = [];
    const statuses: InstallRequest['status'][] = ['requested', 'scheduled', 'installed', 'verified'];
    const notes = ['New hired vehicle on the route', 'Device replaced after a fault', 'Spare vehicle added to the route', 'Vehicle returned from workshop'];
    this.circleNames.forEach((c, ci) => {
      const seed = SEEDS.find(x => x.circle === c) as RouteSeed;
      statuses.forEach((status, k) => {
        const age = [1, 3, 5, 9][k] + (ci % 3);
        const regNo = `${seed.prefix}${String(seed.rto[(ci + k) % seed.rto.length]).padStart(2, '0')} ${String.fromCharCode(65 + ((ci * 3 + k) % 26))}${String.fromCharCode(70 + ((ci + k * 5) % 20))} ${4100 + ci * 137 + k * 51}`;
        const sched = status === 'requested' ? null : new Date(now + (status === 'scheduled' ? 1 + (ci % 3) : -(k - 1)) * DAY).toISOString().slice(0, 10);
        const t0 = now - age * DAY;
        const history: InstallRequest['history'] = [{ at: t0, by: 'Circle office', text: `Installation requested: ${notes[(ci + k) % notes.length]}` }];
        if (status !== 'requested') history.push({ at: t0 + 3 * HOUR, by: 'Control room', text: `Visit scheduled for ${sched}` });
        if (status === 'installed' || status === 'verified') history.push({ at: t0 + DAY, by: 'Vendor PMU', text: 'Device installed: fitted and powered on' });
        if (status === 'verified') history.push({ at: t0 + DAY + 2 * HOUR, by: 'Control room', text: 'Verified, data is arriving: positions seen on the map' });
        out.push({ id: `IR-S${ci}-${k}`, code: `IR-${900 + ci * 4 + k}`, regNo, circle: c, contact: '', requestedBy: 'Circle office', requestedAt: t0, status, scheduledFor: sched, history });
      });
    });
    return out.sort((a, b) => b.requestedAt - a.requestedAt);
  }

  contacts(q: ContactQuery): Observable<ContactList> {
    return this.reply(() => {
      const all = this.cached('contacts:' + this.scope.circle, 60_000, () => this.buildContacts(this.world()));
      const count = (role: ContactRole): number => all.filter(c => c.role === role).length;
      const rows = all.filter(c => (q.role === 'all' || c.role === q.role) && this.matches([c.name, c.phone ?? '', c.detail, c.circle], q.q));
      return {
        ...this.slice(rows, q),
        counts: { all: all.length, driver: count('driver'), contractor: count('contractor'), mms: count('mms'), circle: count('circle'), vendor: count('vendor') },
      };
    });
  }

  /** Sample directory. Really: drivers and contractors from the route master, officers from India Post. */
  private buildContacts(snap: DopSnapshot): DopContact[] {
    const phone = (seed: string): string => {
      let h = 7;
      for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 100_000;
      return '+91 90000 ' + String(h).padStart(5, '0');
    };
    const out: DopContact[] = [];
    const circles = [...new Set(snap.vehicles.map(v => v.circle))].sort();
    const officers = ['R. K. Sharma', 'Anita Deshmukh', 'S. Venkatesh', 'Priya Nair', 'Arvind Gupta', 'Meena Iyer', 'Harish Rao', 'Kavita Joshi'];
    circles.forEach((c, i) => {
      out.push({ id: 'cir-' + c, role: 'circle', name: officers[i % officers.length], phone: phone('cir' + c), circle: c, detail: 'Circle office, mail operations' });
      out.push({ id: 'mms-' + c, role: 'mms', name: officers[(i + 3) % officers.length], phone: phone('mms' + c), circle: c, detail: 'Mail Motor Service in-charge' });
    });
    const byContractor = new Map<string, DopVehicle[]>();
    snap.vehicles.forEach(v => {
      if (v.contractor) byContractor.set(v.contractor, [...(byContractor.get(v.contractor) ?? []), v]);
    });
    byContractor.forEach((vs, name) =>
      out.push({ id: 'con-' + name, role: 'contractor', name, phone: phone('con' + name), circle: vs[0].circle, detail: vs.length + (vs.length === 1 ? ' vehicle' : ' vehicles') })
    );
    snap.vehicles.forEach(v => {
      if (v.driverName) out.push({ id: 'drv-' + v.id, role: 'driver', name: v.driverName, phone: v.driverPhone, circle: v.circle, detail: v.regNo + ' · ' + v.routeName });
    });
    out.push({ id: 'vendor', role: 'vendor', name: 'Device vendor help desk', phone: phone('vendor'), circle: 'All circles', detail: 'Open 24 hours, for device faults and tickets' });
    return out;
  }

  installs(): Observable<InstallRequest[]> {
    return this.reply(() => this.installList.filter(r => this.scope.circle === 'all' || r.circle === this.scope.circle).slice(0, 100));
  }

  requestInstall(input: { regNo: string; circle: string; contact: string; note: string }): Observable<InstallRequest> {
    return this.reply(() => {
      const now = Date.now();
      const r: InstallRequest = {
        id: `IR-${now}`, code: `IR-${1000 + this.installList.length + 1}`, regNo: input.regNo.trim().toUpperCase(), circle: input.circle, contact: input.contact.trim(),
        requestedBy: this.operator, requestedAt: now, status: 'requested', scheduledFor: null,
        history: [{ at: now, by: this.operator, text: 'Installation requested' + (input.note.trim() ? `: ${input.note.trim()}` : '') }],
      };
      this.installList = [r, ...this.installList];
      this.saveJson('dop.installRequests.v2', this.installList);
      return r;
    }, 250);
  }

  installAction(id: string, kind: 'schedule' | 'installed' | 'verified' | 'note', text: string, date?: string): Observable<InstallRequest> {
    return this.reply(() => {
      const now = Date.now();
      let out = this.installList[0];
      this.installList = this.installList.map(r => {
        if (r.id !== id) return r;
        const h = [...r.history];
        let status = r.status;
        let scheduledFor = r.scheduledFor;
        if (kind === 'schedule') { status = 'scheduled'; scheduledFor = date ?? null; h.push({ at: now, by: this.operator, text: `Visit scheduled for ${date}${text ? `: ${text}` : ''}` }); }
        else if (kind === 'installed') { status = 'installed'; h.push({ at: now, by: this.operator, text: `Device installed: ${text}` }); }
        else if (kind === 'verified') { status = 'verified'; h.push({ at: now, by: this.operator, text: `Verified, data is arriving: ${text}` }); }
        else h.push({ at: now, by: this.operator, text });
        out = { ...r, status, scheduledFor, history: h };
        return out;
      });
      this.saveJson('dop.installRequests.v2', this.installList);
      return out;
    }, 250);
  }

  // ---- reports and settings ---------------------------------------------------------------------------------------------------------------

  report(reportId: string, q: ReportQuery): Observable<ReportResult> {
    const def = reportById(reportId) ?? REPORTS[0];
    return defer(() =>
      of(
        this.cached(`report:${reportId}:${q.from}:${q.to}:${q.routeId}:${q.regNo ?? ''}:${q.zone ?? ''}:${this.scope.circle}`, 120_000, () => {
          const to = Math.min(q.to, q.from + 31 * 86_400_000);
          const res = def.build(this.buildReportData(q.from, to, Date.now()), { routeId: q.routeId, regNo: q.regNo, zone: q.zone });
          const truncated = res.rows.length > 500;
          return { ...res, rows: res.rows.slice(0, 500), truncated };
        })
      )
    ).pipe(delay(450 + Math.round(Math.random() * 500)));
  }

  alertRules(): Observable<DopSettings> {
    return this.reply(() => currentSettings(), 120);
  }

  saveAlertRules(rules: DopSettings): Observable<DopSettings> {
    return this.reply(() => {
      const saved = saveDopSettings(rules);
      this.stale();
      this.cache.clear();
      return saved;
    }, 200);
  }

  // ---- dashboard, heat-maps, zones: the numbers are built in dashboard/mock-dashboard.ts from the report data ----
  kpis(q: KpiQuery): Observable<KpiSet> {
    const fromTime = q.from ? new Date(`${q.from}T00:00:00`).getTime() : periodFrom(q.period, Date.now());
    const toTime = q.to ? new Date(`${q.to}T23:59:59`).getTime() : Date.now();
    return this.reply(() => this.cached(`dash:kpi:${q.period}:${q.from ?? ''}:${q.to ?? ''}:${this.scope.circle}`, 60_000, () => buildKpis(this.buildReportData(fromTime, toTime, Date.now()), q.period, Date.now(), q.from, q.to)), 350);
  }
  delayHeatmap(q: DelayHeatQuery): Observable<DelayHeatmap> {
    return this.reply(() => this.cached(`dash:delay:${q.columns}:${q.days}:${this.scope.circle}`, 60_000, () => buildDelayHeat(this.buildReportData(startOfDay(Date.now()) - (q.days - 1) * 86_400_000, Date.now(), Date.now()), q, Date.now())), 350);
  }
  violationHeatmap(q: ViolationQuery): Observable<ViolationHeatmap> {
    return this.reply(() => this.cached(`dash:viol:${q.dim}:${q.days}:${this.scope.circle}`, 60_000, () => buildViolationHeat(this.buildReportData(startOfDay(Date.now()) - (q.days - 1) * 86_400_000, Date.now(), Date.now()), q)), 350);
  }
  zoneMonitor(): Observable<ZoneMonitor> {
    return this.reply(() => this.cached(`dash:zones:${this.scope.circle}`, 20_000, () => buildZoneMonitor(this.buildReportData(startOfDay(Date.now()) - 86_400_000, Date.now(), Date.now()), Date.now())), 350);
  }

  // ---- MIS Builder: templates are kept in this browser (dop.misTemplates) ---------------------------------

  private misList: MisTemplate[] | null = null;
  private mis(): MisTemplate[] {
    return (this.misList ??= loadMisTemplates());
  }

  misTemplates(): Observable<MisTemplate[]> {
    return this.reply(() => [...this.mis()].sort((a, b) => b.updatedAt - a.updatedAt), 150);
  }

  saveMisTemplate(t: MisTemplate): Observable<MisTemplate> {
    return defer(() => {
      const problem = misProblem(t);
      if (problem) return throwError(() => new Error(problem));
      const saved: MisTemplate = { ...t, name: t.name.trim(), description: t.description.trim(), id: t.id || `mis-${Date.now()}`, createdBy: t.createdBy || this.operator, updatedAt: Date.now() };
      this.misList = [...this.mis().filter(x => x.id !== saved.id), saved];
      storeMisTemplates(this.misList);
      return of(saved);
    }).pipe(delay(200));
  }

  deleteMisTemplate(id: string): Observable<void> {
    return this.reply(() => {
      this.misList = this.mis().filter(x => x.id !== id);
      storeMisTemplates(this.misList);
    }, 150);
  }

  runMisTemplate(t: MisTemplate | string, q: ReportQuery): Observable<ReportResult> {
    return defer(() => {
      const tpl = typeof t === 'string' ? this.mis().find(x => x.id === t) : t;
      if (!tpl) return throwError(() => new Error('This template no longer exists.'));
      const to = Math.min(q.to, q.from + 31 * 86_400_000);
      const data = this.cached(`mis:${q.from}:${to}:${this.scope.circle}`, 120_000, () => this.buildReportData(q.from, to, Date.now()));
      const { total, ...res } = buildMisResult(tpl, data, q);
      return of({ ...res, note: res.truncated ? `Only the first 500 of ${total} rows are shown. ${res.note ?? ''}` : res.note } as ReportResult);
    }).pipe(delay(350 + Math.round(Math.random() * 400)));
  }

  // ---- audit log, privacy and consent, alert delivery, available vehicles (work area C) ----------------------------

  auditLog(q: AuditQuery): Observable<AuditList> {
    return this.reply(() => mockAudit(q), 220);
  }
  privacySettings(): Observable<PrivacySettings> {
    return this.reply(() => mockPrivacy(), 120);
  }
  savePrivacySettings(s: PrivacySettings): Observable<PrivacySettings> {
    return this.reply(() => mockSavePrivacy(s), 200);
  }
  consents(q: ConsentQuery): Observable<ConsentList> {
    return this.reply(() => mockConsents(q), 150);
  }
  recordConsent(id: string, status: 'given' | 'withdrawn'): Observable<ConsentRecord> {
    return this.reply(() => mockRecordConsent(id, status), 200);
  }
  dataRequests(): Observable<DataRequest[]> {
    return this.reply(() => mockDataRequests(), 120);
  }
  deliveryRules(): Observable<DeliveryRules> {
    return this.reply(() => mockDelivery(), 120);
  }
  saveDeliveryRules(r: DeliveryRules): Observable<DeliveryRules> {
    return this.reply(() => mockSaveDelivery(r), 200);
  }
  availableVehicles(q: AvailableQuery): Observable<AvailableList> {
    return this.reply(() => mockAvailable(this.world().trips, this.world().vehicles, q, this.now()), 200);
  }
  shareRequests(): Observable<ShareRequest[]> {
    return this.reply(() => (seedShareRequests(this.world().vehicles, this.now()), mockShareRequests()), 150);
  }
  createShareRequest(input: NewShareRequest): Observable<ShareRequest> {
    return this.reply(() => (seedShareRequests(this.world().vehicles, this.now()), mockCreateShareRequest(input, this.world().trips, this.world().vehicles, this.now(), this.operator)), 250);
  }
  shareRequestAction(id: string, kind: ShareActionKind, text: string): Observable<ShareRequest> {
    return this.reply(() => (seedShareRequests(this.world().vehicles, this.now()), mockShareAction(id, kind, text, this.now(), this.operator)), 250);
  }
}
