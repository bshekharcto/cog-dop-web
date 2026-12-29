import { Observable } from 'rxjs';
import { DelayHeatQuery, DelayHeatmap, KpiQuery, KpiSet, ViolationHeatmap, ViolationQuery, ZoneInfo, ZoneMonitor } from './dashboard.models';
import { DopSettings } from './dop-settings';
import { LiveAlertEvent } from './boson-live-frames';
import {
  AckResult,
  AlertList,
  AlertQuery,
  BreakdownDispatch,
  ContactList,
  ContactQuery,
  DeviceList,
  DeviceQuery,
  DopContact,
  DopDevice,
  DopIncident,
  DopRoute,
  DopTicket,
  DopTrip,
  DopTrack,
  FleetState,
  HubBoardData,
  IncidentActionKind,
  IncidentList,
  IncidentQuery,
  InstallRequest,
  LatLng,
  LogEntry,
  NewBreakdownDispatch,
  NewContact,
  NewIncident,
  NewRouteInput,
  NewRouteStopInput,
  NewTicket,
  NewTripInput,
  TripPatch,
  NewZoneInput,
  ReportQuery,
  RouteDetail,
  RouteSettingsChange,
  ShiftView,
  SlaSummary,
  TicketActionKind,
  TicketList,
  TicketQuery,
  TripList,
  TripQuery,
} from './dop.models';
import { ReportResult } from './report-defs';
import { MisTemplate } from './mis.models';
import { AuditList, AuditQuery, ConsentList, ConsentQuery, ConsentRecord, DataRequest, DeliveryRules, EscalationRule, PrivacySettings } from './settings.models';
import { AvailableList, AvailableQuery, NewShareRequest, ShareActionKind, ShareRequest } from './available.models';

/**
 * THE DATA CONTRACT of the DoP screens.
 *
 * Every screen talks to this class and to nothing else. Demo logins use DemoDopFeed and real logins use HttpDopFeed over cog-core-api.
 *
 * It is written for the stack we really have, so that no screen needs something the backend or
 * the database cannot give cheaply:
 *
 *  - LIVE DATA is ONE small object (fleet$): every vehicle's position, status and device health,
 *    the counts, and the newest unacknowledged alerts. It comes from the latest-state store
 *    (DynamoDB AssetLatestState, filled by the one-minute Cortex sync), never from Timestream.
 *    One shared poll, 30 to 60 seconds, paused while the browser tab is hidden. When the live
 *    stream service (Go + SSE + Redis) exists, only this stream changes. The screens show how old
 *    the data is, so a slow feed is visible, not hidden.
 *  - EVERY LIST is paged and filtered by the server (page, size, and the filter fields of its
 *    query). A response is one page plus a few counts. The browser never sorts, groups or counts a
 *    data set.
 *  - ANYTHING THAT NEEDS HISTORY is an aggregate computed by the server and cached there
 *    (report, sla, tripCounts inside trips): reports, SLA, weekly tables. They read pre-computed
 *    daily roll-ups in MySQL, not raw Timestream rows. The server caps the date range (31 days) and
 *    the rows of a report (500) and says so (ReportResult.truncated).
 *  - DETAIL IS LAZY: the track of one trip (at most about 600 points, simplified by the server),
 *    the raw packet of one device, the schedule of one route are fetched only when opened.
 *  - TIME is the server's: use now(), not Date.now(), for countdowns and deadlines.
 *  - WRITES return an Observable and can fail; the screen shows the error toast and rolls back.
 *    The server knows who the user is; no screen sends a user name.
 *  - SCOPE (circle) is enforced by the server for the signed-in user; the circle chosen in the
 *    screen is only a filter inside what the user may see.
 */
export abstract class DopFeed {
  /** True while the data is made-up sample data (the real device feed is not connected yet). */
  abstract readonly isSample: boolean;

  // ---- live -------------------------------------------------------------------------------------

  /**
   * The live picture of the fleet. Shared and reference-counted: the first subscriber starts the
   * poll, the last one stops it. Replays the latest value to a new subscriber.
   */
  abstract readonly fleet$: Observable<FleetState>;
  /**
   * The same fleet picture from the server poll only, without the live WebSocket. For everything that needs the
   * vehicle list, statuses or alert counts but not moving positions (every screen except the Control Room map),
   * so opening those screens does not hold a live connection. Shares the one poll with fleet$.
   */
  abstract readonly fleetSnapshots$: Observable<FleetState>;
  /**
   * The newest fleet picture any screen has already fetched, or null. Never starts a request: for the header
   * count and the alert pop-ups, which must not cost Beta a call of their own.
   */
  abstract readonly fleetLatest$: Observable<FleetState | null>;
  /** True while the live position stream is connected (false on every screen without one). */
  readonly liveConnected$?: Observable<boolean>;
  /** True when the underlying fleet poll failed on the latest attempt. */
  readonly feedError$?: Observable<boolean>;
  /** Triggers an immediate fleet snapshot refresh when supported. */
  refreshFleet?(): void;
  /** The newest fleet picture for the current circle if it is younger than maxAgeMs, else null (never starts a request). */
  freshFleet?(maxAgeMs: number): FleetState | null;
  /** Drops cached dashboard analytics so the next read hits the backend (manual Refresh). */
  clearAnalyticsCache?(): void;
  /** Seconds between two polls right now (for the "updated ... ago" and "delayed" states); longer while positions arrive live. */
  abstract readonly pollSeconds: number;
  /** Server time now, epoch ms: the browser clock corrected by the last known offset. */
  abstract now(): number;

  // ---- reference data (fetched once, cached) -------------------------------------------------------

  abstract routes(): Observable<DopRoute[]>;
  /** Stops, vehicles and drivers of one route, and its timetable for today. Lazy. */
  abstract routeDetail(routeId: string): Observable<RouteDetail>;
  /** Save geofence sizes and driver details for one route. */
  abstract saveRouteSettings(change: RouteSettingsChange): Observable<void>;
  /** The contact directory: drivers, contractors, MMS in-charges, Circle officers, the vendor desk. Paged. */
  abstract contacts(q: ContactQuery): Observable<ContactList>;
  abstract createContact(input: NewContact): Observable<DopContact>;
  abstract updateContact(id: string, input: NewContact): Observable<DopContact>;
  abstract deleteContact(id: string): Observable<void>;
  /** Breakdown and alternate-contractor vehicle dispatch tracking (tender 9.2.1 C / 9.3 B). */
  abstract breakdowns(q?: { status?: string; q?: string }): Observable<{ rows: BreakdownDispatch[]; total: number }>;
  abstract createBreakdown(input: NewBreakdownDispatch): Observable<BreakdownDispatch>;
  abstract updateBreakdown(id: string, patch: Partial<NewBreakdownDispatch> & { status?: BreakdownDispatch['status']; note?: string }): Observable<BreakdownDispatch>;

  // ---- alerts ---------------------------------------------------------------------------------------------

  abstract alerts(q: AlertQuery): Observable<AlertList>;
  /** First acknowledge wins: the result says when someone else had already acknowledged, and who. */
  abstract acknowledge(alertId: string): Observable<AckResult>;
  /**
   * Critical alert changes pushed live (new SOS / tamper / power cut, acknowledged by someone, escalated, resolved), for
   * vehicles this user can see, while the live socket is open (the Control Room). fleetLatest$ already reflects them;
   * this stream is for messages such as "acknowledged by ops.one" and escalation cards.
   */
  readonly alertEvents$?: Observable<LiveAlertEvent>;

  // ---- trips --------------------------------------------------------------------------------------------------

  abstract trips(q: TripQuery): Observable<TripList>;
  /** One trip with its stops, so a replay opened by its address can show its header. Lazy. */
  abstract trip(tripId: string): Observable<DopTrip | null>;
  /** Movement of one trip for the replay; at most about 600 points. null when it has not started. */
  abstract track(tripId: string): Observable<DopTrack | null>;
  /** Arrivals and departures of one hub, the next hours and the last hours; a few dozen rows. */
  abstract hubBoard(hub: string): Observable<HubBoardData>;

  // ---- incidents, SLA, shift log -------------------------------------------------------------------------------------

  abstract incidents(q: IncidentQuery): Observable<IncidentList>;
  abstract logIncident(input: NewIncident): Observable<DopIncident>;
  abstract incidentAction(
    incidentId: string,
    kind: Exclude<IncidentActionKind, 'opened'>,
    text: string
  ): Observable<DopIncident>;
  abstract sla(): Observable<SlaSummary>;
  /** The operator log of one period and the live summary for the handover. */
  abstract shiftLog(range: 'shift' | 'today' | '7d'): Observable<ShiftView>;
  abstract addLogEntry(
    kind: Exclude<LogEntry['kind'], 'handover'>,
    regNo: string,
    text: string,
    meta?: { reasonCategory?: string; offlineSince?: number }
  ): Observable<LogEntry>;
  abstract handOver(note: string): Observable<LogEntry>;

  // ---- devices, vendor tickets, installations ---------------------------------------------------------------------------

  abstract devices(q: DeviceQuery): Observable<DeviceList>;
  /** The last location packet of one device, field by field, as the device sent it. Lazy. */
  abstract devicePacket(vehicleId: string): Observable<{ field: string; value: string; meaning: string }[]>;
  abstract tickets(q: TicketQuery): Observable<TicketList>;
  abstract raiseTicket(input: NewTicket): Observable<DopTicket>;
  abstract ticketAction(
    ticketId: string,
    kind: Exclude<TicketActionKind, 'opened'>,
    text: string
  ): Observable<DopTicket>;
  abstract installs(): Observable<InstallRequest[]>;
  abstract requestInstall(input: { regNo: string; circle: string; contact: string; note: string }): Observable<InstallRequest>;
  abstract installAction(
    id: string,
    kind: 'schedule' | 'installed' | 'verified' | 'note',
    text: string,
    date?: string
  ): Observable<InstallRequest>;

  // ---- reports and settings ------------------------------------------------------------------------------------------------

  /** One report, computed by the server for the period. Slow by nature: the screen shows a skeleton. */
  abstract report(reportId: string, q: ReportQuery): Observable<ReportResult>;
  abstract alertRules(): Observable<DopSettings>;
  abstract saveAlertRules(rules: DopSettings): Observable<DopSettings>;

  // ---- dashboard, heat-maps, zones (tender 2.5 A.5, A.7, A.8, B, E) ---------------------------------------------------

  /** The KPI set of the Overview: fleet summary and the mandatory KPIs for the period, computed by the server. */
  abstract kpis(q: KpiQuery): Observable<KpiSet>;
  /** Share of late trips and average delay by route and day (or hour of day). */
  abstract delayHeatmap(q: DelayHeatQuery): Observable<DelayHeatmap>;
  /** Violation counts by zone, vehicle or route against the violation types. */
  abstract violationHeatmap(q: ViolationQuery): Observable<ViolationHeatmap>;
  /** Zones with vehicles inside now, the last 24 h of zone events, skipped checkpoints and touchpoint adherence. */
  abstract zoneMonitor(): Observable<ZoneMonitor>;

  // ---- MIS Builder (custom report templates) ---------------------------------------------------------------

  /** The saved report templates (the two ready-made examples first time). */
  abstract misTemplates(): Observable<MisTemplate[]>;
  /** Create (empty id) or change a template. Returns it as saved. */
  abstract saveMisTemplate(t: MisTemplate): Observable<MisTemplate>;
  abstract deleteMisTemplate(id: string): Observable<void>;
  /** Run a template (or a saved one by id) for a period. The template's own filters win over q's. */
  abstract runMisTemplate(t: MisTemplate | string, q: ReportQuery): Observable<ReportResult>;

  // ---- audit log, privacy and consent, alert delivery, available vehicles (work area C) ----------------------------

  /** The audit log, paged and filtered by the server. Read only: nothing can edit or delete an entry. */
  abstract auditLog(q: AuditQuery): Observable<AuditList>;
  abstract privacySettings(): Observable<PrivacySettings>;
  abstract savePrivacySettings(s: PrivacySettings): Observable<PrivacySettings>;
  abstract consents(q: ConsentQuery): Observable<ConsentList>;
  abstract recordConsent(id: string, status: 'given' | 'withdrawn'): Observable<ConsentRecord>;
  abstract dataRequests(): Observable<DataRequest[]>;
  /** Who gets which alert by SMS, WhatsApp and email, and when an alert moves up a level. */
  abstract deliveryRules(): Observable<DeliveryRules>;
  abstract saveDeliveryRules(r: DeliveryRules): Observable<DeliveryRules>;
  /** The client's escalation rules (empty = alerts are not escalated by level). Read only. */
  abstract escalationSettings(): Observable<EscalationRule[]>;
  /** Vehicles that are empty or under-used on a leg, for sharing with third party logistics customers. */
  abstract availableVehicles(q: AvailableQuery): Observable<AvailableList>;
  abstract shareRequests(): Observable<ShareRequest[]>;
  abstract createShareRequest(input: NewShareRequest): Observable<ShareRequest>;
  abstract shareRequestAction(id: string, kind: ShareActionKind, text: string): Observable<ShareRequest>;
  abstract createZone(input: NewZoneInput): Observable<ZoneInfo>;
  abstract deleteZone(zoneId: string): Observable<void>;
  /** Edits a hub's name and centre only; the radius stays as it is. */
  abstract updateZone(zoneId: string, patch: { name: string; lat: number; lng: number; circle?: string }): Observable<void>;
  /** Renames a road/route (and optionally moves it to another circle); coordinates are never touched. */
  abstract renameRoute(routeId: string, name: string, circle?: string): Observable<void>;
  abstract createRoute(input: NewRouteInput): Observable<DopRoute>;
  abstract saveRouteStops(routeId: string, stops: NewRouteStopInput[]): Observable<DopRoute>;
  /** Replaces the stored road line of an existing route with a Google driving path. */
  abstract saveRoutePath(routeId: string, path: LatLng[], distanceKm: number): Observable<void>;
  /** Full-resolution path of one route, fetched on demand by the map's close zoom levels. */
  routePath?(routeId: string): Observable<LatLng[]>;
  abstract createTrip(input: NewTripInput): Observable<DopTrip>;
  abstract updateTrip(tripId: string, patch: TripPatch): Observable<DopTrip>;
  abstract startTrip(tripId: string): Observable<DopTrip>;
  abstract endTrip(tripId: string): Observable<DopTrip>;
}

/** A device row as the feed returns it (exported for convenience of the screens). */
export type { DopDevice };
