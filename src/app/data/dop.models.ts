/** Types shared by the DoP (Department of Posts) screens. Independent of every other module. */

export type VehicleStatus = 'running' | 'idle' | 'halted' | 'offline';
export type AlertSeverity = 'critical' | 'warning';
export type AlertType =
  | 'SOS'
  | 'POWER_CUT'
  | 'TAMPER'
  | 'OVER_SPEED'
  | 'OFFLINE'
  | 'LATE_TRIP'
  | 'STOPPAGE'
  | 'DEVIATION'
  | 'HARSH_BRAKING'
  | 'HARSH_ACCEL'
  | 'RASH_TURN'
  | 'ZONE_ENTRY_EXIT'
  | 'ZONE_DELAY'
  | 'SKIPPED_CHECKPOINT'
  | 'NIGHT_DRIVING'
  | 'CONTINUOUS_DRIVING';
export type Ownership = 'hired' | 'departmental';
export type ConnectionState = 'connecting' | 'live' | 'reconnecting';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface DopStop extends LatLng {
  geofenceId?: string | null;
  name: string;
  /**
   * Geofence radius around the stop, metres. A trip starts automatically when the vehicle
   * leaves it. The tender default is 200 m, configurable.
   */
  radiusM: number;
  plannedArrival?: string | null;
  plannedDeparture?: string | null;
  day?: number;
  circle?: string;
}

/** AIRTN = All India RTN (inter-state, fixed daily schedule). MMS = Mail Motor Service (intra-state). */
export type RouteKind = 'AIRTN' | 'MMS';

export interface DopRoute {
  id: string;
  name: string;
  color: string;
  circle: string;
  kind: RouteKind;
  /** Planned road distance of one trip, km. */
  distanceKm: number;
  /** Planned average speed used for the timetable, km/h. The server sends null when not set. */
  avgSpeedKmph: number;
  /** Planned halt at each intermediate stop, minutes. The server sends null when not set. */
  haltMin: number;
  /** The stops, in order. Each one is a geofence (name, centre, radius) in the `geofence` table. */
  stops: DopStop[];
  /**
   * The road the vehicle drives, in order, from the `road` table (road > road_part > road_part_coordinate).
   * When it is missing the map joins the stops with straight lines.
   */
  path?: LatLng[];
}

/** What the routes screen can change: geofence sizes and the driver details of vehicles. */
export interface RouteSettingsChange {
  routeId: string;
  /** Geofence radius in metres per stop name. */
  stopRadii: Record<string, number>;
  drivers: { vehicleId: string; name: string; phone: string | null }[];
}

/** One stop on one trip, with the timetable and what has really happened so far. */
export interface TripStop {
  name: string;
  /** Epoch ms the timetable says the vehicle arrives. null at the origin. */
  scheduledArrival: number | null;
  /** Epoch ms the timetable says it leaves. null at the destination. */
  scheduledDeparture: number | null;
  /** Epoch ms of the real arrival / departure; null until it has happened. */
  arrivedAt: number | null;
  departedAt: number | null;
  /** Best estimate of the arrival / departure that has not happened yet. */
  expectedArrival: number | null;
  expectedDeparture: number | null;
}

export type TripState = 'scheduled' | 'running' | 'completed';

export interface DopTrip {
  id: string;
  vehicleId: string;
  regNo: string;
  routeId: string;
  routeName: string;
  from: string;
  to: string;
  state: TripState;
  /** Minutes behind (+) or ahead (-) of the timetable at the last stop reached. */
  delayMin: number;
  /** Planned distance of the whole trip, km. The server sends null when the route has none. */
  distanceKm: number;
  /** Furthest the vehicle went off the planned route, km; null if it stayed on route. */
  deviationKm: number | null;
  /** Mail carried, kg: bag weight from India Post IT 2.0 at departure. null until IT 2.0 sends it. */
  loadKg?: number | null;
  /** India Post IT 2.0 TMS trip reference. */
  it2TripRef?: string | null;
  /** Server flag: running and more than 30 min past its ETA, so never closed. */
  unclosedOverdue?: boolean;
  /** Rated payload of the vehicle, kg (India Post vehicle master). */
  capacityKg?: number;
  driverName?: string;
  stops: TripStop[];
}

/** One position of a vehicle during a trip (for the replay). */
export interface TrackPoint {
  /** Epoch ms. */
  t: number;
  lat: number;
  lng: number;
  speedKmph: number;
  /** Degrees clockwise from north. */
  heading: number;
}

export type TrackEventType = 'stop' | 'halt' | 'overspeed' | 'harsh' | 'deviation' | 'alert';
export type EventSeverity = 'info' | 'warning' | 'critical';

/** Something worth looking at during a replay: a stop, a halt, over-speeding, a detour, an alert. */
export interface TrackEvent {
  id: string;
  type: TrackEventType;
  /** Epoch ms; end equals start for something instant. */
  start: number;
  end: number;
  /** null when the position is unknown: list the event, never plot it. */
  lat: number | null;
  lng: number | null;
  title: string;
  detail: string;
  severity: EventSeverity;
}

export interface DopTrack {
  tripId: string;
  /** The vehicle has no device, or sent no positions for this trip. */
  noTelemetry?: boolean;
  points: TrackPoint[];
  events: TrackEvent[];
  /** The planned route in travel order. */
  plannedPath: LatLng[];
  distanceKm: number;
  maxSpeedKmph: number;
  avgSpeedKmph: number;
  movingMin: number;
  haltMin: number;
}

export const EVENT_LABEL: Record<TrackEventType, string> = {
  stop: 'Stops',
  halt: 'Halts',
  overspeed: 'Over-speed',
  harsh: 'Harsh driving',
  deviation: 'Route deviation',
  alert: 'Alerts',
};

export interface DopVehicle {
  id: string;
  regNo: string;
  routeId: string;
  routeName: string;
  circle: string;
  /** null when the device never sent a real GPS fix (no device yet): do not plot it. */
  position: LatLng | null;
  /** Degrees clockwise from north. */
  heading: number;
  speedKmph: number;
  status: VehicleStatus;
  /** Epoch ms of the last packet from the device. */
  lastUpdate: number;
  tripId: string;
  nextStop: string;
  etaMin: number | null;
  delayMin: number;
  driverName: string;
  driverPhone: string | null;
  driverLicence: string;
  ownership: Ownership;
  contractor: string;
  vehicleType: string;
  deviceImei: string;
  /** Device internal (backup) battery, volts. The packet sends volts, not a percentage. */
  internalBatteryV: number;
  /** Vehicle battery voltage the device sees, volts (0 when the vehicle power is cut). */
  mainBatteryV: number;
  gpsFix: boolean;
  powerConnected: boolean;
  /** Satellites in view (0 when there is no GPS fix). */
  satellites: number;
  /** Mobile network signal as the device reports it, 0 to 31. */
  gsmSignal: number;
  /** Firmware version the device reports. */
  firmware: string;
  /** Ignition on (device field Vehicle_Status = A). */
  ignition: boolean;
  /** Metres above sea level (Altitude). */
  altitudeM: number | null;
  /** Mobile operator the device is on (Network_Operator_Name). */
  operator: string;
  /** Horizontal dilution of precision, lower is better (HDOP). */
  hdop: number | null;
  /** Rated payload, kg (India Post vehicle master). */
  capacityKg: number | null;
  /** Bag weight on the current trip from India Post IT 2.0, kg; null when not received. */
  loadKg: number | null;
  /** Documented reason when offline > 15 min for the current offline episode (TR-54). */
  offlineReason?: OfflineReason | null;
}

export interface OfflineReason {
  category: string;
  text: string;
  by: string;
  at: number;
}

export const OFFLINE_REASON_CATEGORIES = [
  'Network shadow / weak GSM',
  'Power cut / battery disconnected',
  'Vehicle in workshop / maintenance',
  'Driver unreachable',
  'Device fault / hardware issue',
  'Scheduled parking / off-duty',
  'Other',
] as const;

export interface DopAlert {
  id: string;
  vehicleId: string;
  regNo: string;
  type: AlertType;
  severity: AlertSeverity;
  raisedAt: number;
  /** Operator should acknowledge before this (tender: within 5 minutes). */
  ackDeadline: number;
  acknowledgedAt: number | null;
  /** Joined by the server so a list row needs no second lookup. */
  routeName?: string;
  driverName?: string;
  driverPhone?: string | null;
  /** Escalation level the alert is at (1 = not escalated; absent from older servers). */
  escalationLevel?: number;
}

/**
 * Answer to an acknowledge. The first click on an alert wins (the server decides, atomically); a later or simultaneous
 * click still succeeds but changes nothing, and says who got there first.
 */
export interface AckResult {
  alreadyAcknowledged: boolean;
  /** Who acknowledged first (the winner), when the server says. */
  acknowledgedBy?: string | null;
}

export type IncidentType =
  | 'SOS'
  | 'TAMPER'
  | 'POWER_CUT'
  | 'DEVICE_FAULT'
  | 'ROUTE_DEVIATION'
  | 'LONG_STOPPAGE'
  | 'ZONE_ENTRY_EXIT'
  | 'ZONE_DELAY'
  | 'SKIPPED_CHECKPOINT'
  | 'NIGHT_DRIVING'
  | 'CONTINUOUS_DRIVING'
  | 'OTHER';
export type IncidentStatus = 'open' | 'in-progress' | 'resolved';
/** Where the incident came from: a device alert, a route deviation, or logged by hand. */
export type IncidentSource = 'alert' | 'deviation' | 'manual';
export type IncidentActionKind =
  | 'opened'
  | 'acknowledge'
  | 'call'
  | 'note'
  | 'escalate'
  | 'vendor'
  | 'resolve';
export type EscalationLevel = 1 | 2 | 3;

export interface IncidentAction {
  at: number;
  by: string;
  kind: IncidentActionKind;
  text: string;
}

/**
 * One line of the Incident Register: what happened, to which vehicle, when, who did what, and
 * when it was resolved. The escalation level and timers are worked out from these fields
 * (see dop-incident-rules.ts).
 */
export interface DopIncident {
  id: string;
  /** Short reference people can quote on the phone, e.g. INC-20417. */
  code: string;
  vehicleId: string;
  regNo: string;
  routeName: string;
  driverName: string;
  driverPhone: string | null;
  type: IncidentType;
  severity: 'critical' | 'warning';
  source: IncidentSource;
  detail: string;
  openedAt: number;
  acknowledgedAt: number | null;
  status: IncidentStatus;
  /** Someone moved it up by hand; otherwise the level follows the age. */
  forcedLevel: EscalationLevel | null;
  resolvedAt: number | null;
  resolution: string | null;
  vendorTicket: string | null;
  ackMinutes?: number;
  l2AfterMin?: number;
  l3AfterMin?: number;
  resolveMin?: number;
  actions: IncidentAction[];
}

export interface NewIncident {
  vehicleId: string;
  type: IncidentType;
  note: string;
}

// ---- vendor tickets ----------------------------------------------------------

export type TicketType =
  | 'OFFLINE'
  | 'POWER_CUT'
  | 'TAMPER'
  | 'GPS'
  | 'BATTERY'
  | 'SIGNAL'
  | 'FIRMWARE'
  | 'OTHER';

export type TicketStatus = 'open' | 'with-vendor' | 'resolved';
export type TicketActionKind = 'opened' | 'vendor-ref' | 'note' | 'resolve' | 'reopen';

export interface TicketAction {
  at: number;
  by: string;
  kind: TicketActionKind;
  text: string;
}

/** A ticket raised with the device vendor (PMU) for a faulty tracking device. */
export interface DopTicket {
  id: string;
  /** Shown to people, for example VT-1004. */
  code: string;
  vehicleId: string;
  regNo: string;
  routeName: string;
  deviceImei: string;
  type: TicketType;
  detail: string;
  openedAt: number;
  openedBy: string;
  status: TicketStatus;
  /** The vendor's own ticket number, once they give one. */
  vendorRef: string | null;
  resolvedAt: number | null;
  resolution: string | null;
  assignedVendor?: string;
  slaTargetHours?: number;
  slaDueAt?: number;
  slaBreached?: boolean;
  actions: TicketAction[];
}

export interface NewTicket {
  vehicleId: string;
  type: TicketType;
  note: string;
}

export const TICKET_LABEL: Record<TicketType, string> = {
  OFFLINE: 'Device offline',
  POWER_CUT: 'Power cut',
  TAMPER: 'Tamper',
  GPS: 'No GPS fix',
  BATTERY: 'Low battery',
  SIGNAL: 'Weak network signal',
  FIRMWARE: 'Old firmware',
  OTHER: 'Other fault',
};

export interface DopSnapshot {
  /** Server time of this snapshot, epoch ms. */
  now: number;
  routes: DopRoute[];
  vehicles: DopVehicle[];
  trips: DopTrip[];
  alerts: DopAlert[];
  incidents: DopIncident[];
  tickets: DopTicket[];
}

/** Movement figures of one finished (or running) trip, worked out from its track. */
export interface TripFacts {
  tripId: string;
  /** Distance driven on the legs finished so far, km. */
  distanceKm: number;
  movingMin: number;
  standingMin: number;
  /** Unplanned halts between stops. */
  halts: { start: number; end: number; from: string; to: string }[];
  overspeedMin: number;
  /** Number of separate over-speed runs. */
  overspeedCount: number;
  maxSpeedKmph: number;
  /** Harsh driving events the device sent during the trip (AIS-140 HB, HA, RT packets). */
  harshBraking: number;
  harshAccel: number;
  rashTurn: number;
}

/** Everything the reports need for one date range. */
export interface ReportData {
  from: number;
  to: number;
  now: number;
  routes: DopRoute[];
  vehicles: DopVehicle[];
  /** Trips that started in the range (not the ones still to come). */
  trips: DopTrip[];
  facts: Record<string, TripFacts>;
  alerts: DopAlert[];
  incidents: DopIncident[];
  /** Minutes each device was silent in the range, by vehicle id. */
  offlineMin: Record<string, number>;
}

export const INCIDENT_LABEL: Record<IncidentType, string> = {
  SOS: 'SOS / panic',
  TAMPER: 'Tamper',
  POWER_CUT: 'Power cut',
  DEVICE_FAULT: 'Device fault',
  ROUTE_DEVIATION: 'Route deviation',
  LONG_STOPPAGE: 'Long stoppage',
  ZONE_ENTRY_EXIT: 'Unauthorised zone entry/exit',
  ZONE_DELAY: 'Delay in zone',
  SKIPPED_CHECKPOINT: 'Skipped checkpoint',
  NIGHT_DRIVING: 'Night driving',
  CONTINUOUS_DRIVING: 'Continuous driving',
  OTHER: 'Other',
};

export const STATUS_LABEL: Record<VehicleStatus, string> = {
  running: 'Running',
  idle: 'Idle',
  halted: 'Halted',
  offline: 'Offline',
};

export const ALERT_LABEL: Record<AlertType, string> = {
  SOS: 'SOS / panic',
  POWER_CUT: 'Power cut',
  TAMPER: 'Tamper',
  OVER_SPEED: 'Over-speed',
  OFFLINE: 'Device offline',
  LATE_TRIP: 'Late trip',
  STOPPAGE: 'Long stoppage',
  DEVIATION: 'Route deviation',
  HARSH_BRAKING: 'Harsh braking',
  HARSH_ACCEL: 'Harsh acceleration',
  RASH_TURN: 'Rash turn',
  ZONE_ENTRY_EXIT: 'Unauthorised zone entry/exit',
  ZONE_DELAY: 'Delay in zone',
  SKIPPED_CHECKPOINT: 'Skipped checkpoint',
  NIGHT_DRIVING: 'Night driving',
  CONTINUOUS_DRIVING: 'Continuous driving',
};

/**
 * Alerts the device itself sends (AIS-140 packet types: emergency, tamper, battery disconnected,
 * harsh braking HB, harsh acceleration HA, rash turn RT). The rest the platform works out from
 * positions and the timetable.
 */
export const DEVICE_ALERTS: ReadonlySet<AlertType> = new Set<AlertType>([
  'SOS',
  'POWER_CUT',
  'TAMPER',
  'HARSH_BRAKING',
  'HARSH_ACCEL',
  'RASH_TURN',
]);

// =============================================================================
// Bounded lists and aggregates: what the screens receive from the backend.
//
// The backend never sends a screen more than one page of rows plus a few counts. Everything that
// needs history (reports, SLA, trip counts) is aggregated on the server. See dop-feed.ts.
// =============================================================================

export interface PageQuery {
  /** Zero-based. */
  page: number;
  size: number;
}

export interface Page<T> {
  rows: T[];
  /** Rows matching the filter, over all pages. */
  total: number;
  page: number;
  size: number;
}

/** The live picture of the fleet: one small object, refreshed by one shared poll. */
export interface FleetState {
  /** Server clock, epoch ms. The screens measure time against this, not the browser clock. */
  serverTime: number;
  /** Browser clock when it arrived; the screens say how old the data is. */
  receivedAt: number;
  vehicles: DopVehicle[];
  counts: Record<VehicleStatus, number>;
  alerts: {
    /** Open alerts that need a person. */
    open: number;
    critical: number;
    /** The newest few not yet acknowledged, for the pop-ups. */
    unacknowledged: DopAlert[];
  };
}

export interface AlertQuery extends PageQuery {
  status: 'open' | 'acknowledged' | 'all';
  severity: 'all' | AlertSeverity;
  type: 'all' | AlertType;
  q: string;
  from?: string;
  to?: string;
}
export interface AlertList extends Page<DopAlert> {
  counts: { open: number; critical: number; ackLate: number; acknowledgedToday: number };
}

export interface TripQuery extends PageQuery {
  state: TripState | 'all';
  routeId: string;
  q: string;
  from?: string;
  to?: string;
}
export interface TripList extends Page<DopTrip> {
  counts: {
    ongoing: number;
    completedToday: number;
    /** All finished trips the server keeps (the Completed tab). */
    completed: number;
    scheduled: number;
    late: number;
    deviating: number;
    /** Share of today's finished trips that were on time; null when none finished. */
    onTimePct: number | null;
  };
}

/** One arrival or departure on the hub board. */
export interface HubRow {
  key: string;
  kind: 'arrival' | 'departure';
  state: 'scheduled' | 'en-route' | 'at-hub' | 'arrived' | 'departed';
  vehicleId: string;
  regNo: string;
  routeName: string;
  /** Other end of the trip: where it comes from (arrivals) or goes to (departures). */
  other: string;
  /** null when the timetable has no time for this stop. */
  scheduledAt: number | null;
  /** Real time if it happened, otherwise the live estimate. */
  expectedAt: number;
  actual: boolean;
  delayMin: number;
  driverName: string;
  vehicleStatus: VehicleStatus;
  /** Server flag: the trip is more than 30 min past its ETA and still not closed. */
  unclosedOverdue?: boolean;
}
export interface HubBoardData {
  hubs: string[];
  hub: string;
  arrivals: HubRow[];
  departures: HubRow[];
  counts: { arrivingSoon: number; atHub: number; late: number; arrivedToday: number; departedToday: number };
}

export interface IncidentQuery extends PageQuery {
  tab: 'active' | 'resolved' | 'all';
  type: 'all' | IncidentType;
  escalatedOnly: boolean;
  q: string;
}
export interface IncidentList extends Page<DopIncident> {
  counts: {
    active: number;
    resolved: number;
    escalated: number;
    ackLate: number;
    pastDeadline: number;
    resolvedToday: number;
    avgResolveMin: number | null;
  };
}

/** The SLA picture, worked out on the server (tender 9.3, 9.4 and 13). */
export interface SlaSummary {
  today: { alerts: number; acknowledgedInTime: number };
  month: { incidents: number; breaches: number; penaltyPct: number };
  /** Open alerts and incidents about to breach or already late, newest risk first (at most 12). */
  atRisk: { kind: 'alert' | 'incident'; ref: string; regNo: string; what: string; msLeft: number }[];
  byType: { type: string; incidents: number; late: number; breaches: number }[];
  /** Newest first, Monday to Sunday. */
  weeks: { label: string; alerts: number; ackPct: number | null; incidents: number; inTimePct: number | null; breaches: number }[];
  breaches: { code: string; regNo: string; type: string; openedAt: number; tookMs: number | null }[];
  vendorTicketsPastTarget: number;
  vendorTicketsOpen: number;
}

export type LogKind = 'note' | 'issue' | 'call' | 'handover' | 'offline-reason' | 'status-review';
export interface LogEntry {
  id: string;
  at: number;
  by: string;
  kind: LogKind;
  regNo: string;
  text: string;
  shift?: string;
  reasonCategory?: string;
  offlineSince?: number;
}
export interface ShiftView {
  shift: string;
  serverTime?: number;
  entries: LogEntry[];
  /** Timestamp of the latest 30-minute status review in the active shift, if recorded. */
  lastStatusReviewAt?: number | null;
  /** Worked out from live data for the handover. */
  handover: {
    incidents: number;
    escalated: number;
    alerts: number;
    tickets: number;
    devices: number;
    vehiclesOnTrip?: number;
    delayedOver30Min?: number;
    urgent: string[];
  };
}

export interface DeviceIssue {
  type: TicketType;
  label: string;
  level: 'warning' | 'critical';
  detail: string;
}
export type HealthLevel = 'ok' | 'warning' | 'critical' | 'unassigned';

/**
 * One row of Device Health. Only fields the ATL-440 really sends. Any of them can be missing
 * (the latest-state store does not carry them yet), so the screens show "not reported" for undefined.
 */
export interface DopDevice {
  vehicleId: string;
  regNo: string;
  routeName: string;
  circle: string;
  imei: string;
  lastPacketAt: number;
  level: HealthLevel;
  /** Worked out on the server from the thresholds of the Alert Rules screen. */
  issues: DeviceIssue[];
  gpsFix?: boolean;
  satellites?: number;
  powerConnected?: boolean;
  mainVoltage?: number;
  internalBatteryV?: number;
  gsmSignal?: number;
  firmware?: string;
  ignition?: boolean;
  /** The open vendor ticket of this device, if any. */
  ticketId?: string;
  ticketCode?: string;
  canRaiseTicket: boolean;
}
export interface DeviceQuery extends PageQuery {
  level: 'all' | 'installed' | HealthLevel | 'no-ticket';
  routeId: string;
  q: string;
}
export interface DeviceList extends Page<DopDevice> {
  counts: { total: number; ok: number; warning: number; critical: number; noTicket: number };
}

export interface TicketQuery extends PageQuery {
  tab: 'open' | 'resolved' | 'all';
  type: 'all' | TicketType;
  q: string;
}
export interface TicketList extends Page<DopTicket> {
  counts: {
    open: number;
    waiting: number;
    withVendor: number;
    overdue: number;
    resolvedToday: number;
    avgFixMs: number | null;
    withinTargetPct: number | null;
  };
}

export type InstallStatus = 'requested' | 'scheduled' | 'installed' | 'verified';
export interface InstallRequest {
  id: string;
  code: string;
  regNo: string;
  circle: string;
  contact: string;
  requestedBy: string;
  requestedAt: number;
  status: InstallStatus;
  scheduledFor: string | null;
  history: { at: number; by: string; text: string }[];
}

export interface RouteDetail {
  route: DopRoute;
  vehicles: DopVehicle[];
  /** Today's timetable of the route, both directions. Read-only: it comes from the India Post master. */
  schedule: { direction: string; vehicleRegNo: string; stops: { name: string; at: number }[] }[];
}

/** Who to call (tender 9.2.1 C). Drivers and contractors come with the routes; the rest is India Post master data. */
export type ContactRole = 'driver' | 'contractor' | 'mms' | 'circle' | 'vendor';
export interface DopContact {
  id: string;
  role: ContactRole;
  name: string;
  phone: string | null;
  email?: string | null;
  circle: string;
  /** Vehicle and route of a driver, office of an officer, and so on. */
  detail: string;
  editable?: boolean;
}
export interface NewContact {
  role: ContactRole;
  name: string;
  phone?: string;
  email?: string;
  circle: string;
  detail?: string;
}
export interface ContactQuery extends PageQuery {
  role: 'all' | ContactRole;
  q: string;
}
export interface ContactList extends Page<DopContact> {
  counts: Record<'all' | ContactRole, number>;
}

export type BreakdownStatus = 'reported' | 'contractor-contacted' | 'dispatched' | 'completed';
export interface BreakdownAction {
  at: number;
  by: string;
  status: BreakdownStatus;
  text: string;
}
export interface BreakdownDispatch {
  id: string;
  vehicleId: string | null;
  regNo: string;
  circle: string;
  reason: string;
  location: string | null;
  contractorId: string | null;
  contractorName: string | null;
  contractorPhone: string | null;
  alternateRegNo: string | null;
  alternateDriverName: string | null;
  alternateDriverPhone: string | null;
  status: BreakdownStatus;
  reportedBy: string;
  reportedAt: number;
  dispatchedAt: number | null;
  completedAt: number | null;
  actions: BreakdownAction[];
}
export interface NewBreakdownDispatch {
  vehicleId?: string;
  regNo: string;
  circle?: string;
  reason: string;
  location?: string;
  contractorId?: string;
  contractorName?: string;
  contractorPhone?: string;
  alternateRegNo?: string;
  alternateDriverName?: string;
  alternateDriverPhone?: string;
}

export interface ReportQuery {
  from: number;
  to: number;
  routeId: string;
  /** Registration number, or empty / missing for all vehicles. */
  regNo?: string;
  /** Hub / zone name (a stop of a route), or empty / missing for all zones. */
  zone?: string;
}

export interface NewZoneInput {
  name: string;
  type: 'hub' | 'checkpoint' | 'toll' | 'restricted';
  circle: string;
  lat?: number;
  lng?: number;
  radiusM?: number;
  points?: LatLng[];
}

export interface NewRouteStopInput {
  geofenceId: string;
  plannedArrival?: string | null;
  plannedDeparture?: string | null;
  day?: number;
}

export interface NewRouteInput {
  name: string;
  circle: string;
  kind: RouteKind;
  distanceKm?: number;
  stops?: NewRouteStopInput[];
  /** Driving polyline from Google Directions; the backend stores it as the route geometry. */
  path?: LatLng[];
}

/** What can still be edited on a trip (IT 2.0 link). A missing key is left alone. */
export interface TripPatch {
  loadKg?: number | null;
  it2TripRef?: string | null;
}

export interface NewTripInput {
  vehicleId: string;
  routeId: string;
  tripDate?: string;
  startNow?: boolean;
  loadKg?: number | null;
  it2TripRef?: string | null;
}
