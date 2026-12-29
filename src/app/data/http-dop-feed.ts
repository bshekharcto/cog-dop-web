import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, EMPTY, Observable, ReplaySubject, Subject, catchError, distinctUntilChanged, filter, fromEvent, map, merge, of, scan, share, shareReplay, skip, switchMap, tap, timer } from 'rxjs';
import { environment } from '../../environments/environment';
import { AvailableList, AvailableQuery, NewShareRequest, ShareActionKind, ShareRequest } from './available.models';
import { applyAlertEvent, applyLocalAcknowledge } from './alert-live-events';
import { BosonTrackingService, LiveAlertEvent, LiveTrackingUpdate } from './boson-tracking.service';
import { DelayHeatQuery, DelayHeatmap, KpiQuery, KpiSet, ViolationHeatmap, ViolationQuery, ZoneInfo, ZoneMonitor } from './dashboard.models';
import { DopFeed } from './dop-feed';
import { DopScopeService } from './dop-scope.service';
import { DopSettings } from './dop-settings';
import { MisTemplate } from './mis.models';
import { ReportResult } from './report-defs';
import {
  AckResult,
  AlertList,
  AlertQuery,
  BreakdownDispatch,
  ContactList,
  ContactQuery,
  DeviceList,
  DopDevice,
  DeviceQuery,
  DopContact,
  DopIncident,
  DopRoute,
  DopTicket,
  DopTrack,
  DopTrip,
  DopVehicle,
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
  VehicleStatus,
} from './dop.models';
import { AuditList, AuditQuery, ConsentList, ConsentQuery, ConsentRecord, DataRequest, DeliveryRules, EscalationRule, PrivacySettings } from './settings.models';

/** Fleet poll interval without a live connection (matches Cortex 1-minute DynamoDB sync). */
const BASE_POLL_S = 60;
/**
 * Fleet poll interval while the live WebSocket is open. Positions come live; the poll is the safety net and the truth for
 * online/offline, ETA, trips and alert counts, so it corrects anything the stream missed (Redis does not replay).
 */
const LIVE_POLL_S = 120;
const ROUTES_CACHE_MS = 15 * 60_000;
const ANALYTICS_TTL_MS = 30_000;
const VISIBILITY_COOLDOWN_MS = 30_000;
const WS_KEEPALIVE_MS = 30_000;
/** A vehicle with no packet for this long is offline (same rule as Beta). The browser applies it between polls. */
const OFFLINE_AFTER_MS = 15 * 60_000;
/** An "offline" announcement is ignored when the vehicle already has a packet this much newer than the announced last packet. */
const OFFLINE_EVENT_TOLERANCE_MS = 120_000;
/** How often the browser checks for vehicles that went quiet. */
const OFFLINE_CHECK_MS = 30_000;
/** Live packet time and REST last-update further apart than this suggests a clock or timezone mismatch (logged once). */
const CLOCK_SKEW_WARN_MS = 10 * 60_000;
/** How long the socket may be closed before the poll speeds up again (Boson's 15-minute reconnect takes about a second). */
const LIVE_GRACE_MS = 5_000;

/**
 * Live HTTP adapter over cog-core-api (/api/dop/*).
 * Extends DopFeed directly so real API failures surface to the UI instead of masking errors with sample data.
 */
@Injectable({ providedIn: 'root' })
export class HttpDopFeed extends DopFeed {
  private readonly http = inject(HttpClient);
  private readonly boson = inject(BosonTrackingService);
  private readonly dopScope = inject(DopScopeService);
  private readonly api = environment.apiUrl;
  private readonly circleSiteIds = new Map<string, number>();

  private get restRoot(): string {
    return this.api.replace(/\/api\/?$/, '');
  }

  private siteUri(circle?: string): string | undefined {
    const id = circle ? this.circleSiteIds.get(circle.trim()) : undefined;
    return id != null ? `${this.restRoot}/sites/${id}` : undefined;
  }

  override readonly isSample = false;
  /** Seconds between fleet polls right now: BASE_POLL_S, or LIVE_POLL_S while the live WebSocket is open. */
  private pollS = BASE_POLL_S;
  override get pollSeconds(): number {
    return this.pollS;
  }
  private serverOffsetMs = 0;

  override now(): number {
    return Date.now() + this.serverOffsetMs;
  }

  private syncServerClock(serverTime?: number): void {
    if (typeof serverTime === 'number' && Number.isFinite(serverTime) && serverTime > 0) {
      this.serverOffsetMs = serverTime - Date.now();
    }
  }

  private withCircle(params = new HttpParams()): HttpParams {
    const circle = this.dopScope.circle;
    return circle && circle !== 'all' ? params.set('circle', circle) : params;
  }

  /** Populates circle picker from backend sites, with fleet vehicles as fallback if Site:READ is restricted. */
  syncCircles(): void {
    this.http
      .get<Array<{ id?: number | string; name?: string | null }>>(`${this.api}/site/`)
      .pipe(catchError(() => of([])))
      .subscribe(sites => {
        this.circleSiteIds.clear();
        for (const s of sites) {
          const name = s.name?.trim();
          const id = Number(s.id);
          if (name && Number.isFinite(id) && id > 0) this.circleSiteIds.set(name, id);
        }
        const names = [...new Set(sites.map(s => s.name?.trim()).filter((n): n is string => !!n))].sort((a, b) =>
          a.localeCompare(b)
        );
        if (names.length > 0) this.dopScope.circles = names;
      });
  }

  // ---- 1. Live Fleet (REST snapshot + Boson WebSocket deltas) --------------

  private readonly refresh$ = new Subject<void>();
  private readonly latest = new BehaviorSubject<FleetState | null>(null);
  override readonly fleetLatest$ = this.latest.asObservable();
  override readonly liveConnected$ = this.boson.liveOpen$;
  private readonly pollFailed = new BehaviorSubject(false);
  override readonly feedError$ = this.pollFailed.asObservable();
  private lastPollAt = 0;
  private latestCircle = '';
  private readonly analyticsCache = new Map<string, { at: number; data: unknown }>();
  private readonly routesCache = new Map<string, { at: number; data: DopRoute[] }>();
  private readonly routePathCache = new Map<string, LatLng[]>();

  /**
   * Poll cadence. Positions arrive over the live WebSocket while it is open (only the Control Room holds one), so the
   * poll that refreshes alerts, statuses and trips then slows to LIVE_POLL_S. When the socket closes it returns to
   * BASE_POLL_S, after LIVE_GRACE_MS so Boson's quick 15-minute reconnect does not change anything.
   */
  private readonly cadence$ = this.boson.liveOpen$.pipe(
    // closed from the start (no live connection on this screen): normal pace at once; closed after being open: wait the grace first
    switchMap((open, i) => (open ? of(LIVE_POLL_S) : i === 0 ? of(BASE_POLL_S) : timer(LIVE_GRACE_MS).pipe(map(() => BASE_POLL_S)))),
    distinctUntilChanged(),
    tap(s => (this.pollS = s))
  );

  private readonly poll$ = merge(
    timer(0), // at once on the first subscriber
    this.cadence$.pipe(
      switchMap(s => {
        const ms = Math.round(s * 1000 * (0.85 + Math.random() * 0.3));
        return timer(ms, ms);
      })
    ),
    this.dopScope.circle$.pipe(skip(1)),
    this.refresh$,
    // back on the tab: catch up at once if the last poll is older than the cooldown
    fromEvent(document, 'visibilitychange').pipe(
      filter(() => !document.hidden && Date.now() - this.lastPollAt >= VISIBILITY_COOLDOWN_MS)
    )
  ).pipe(
    filter(() => !document.hidden),
    switchMap(() => {
      const circle = this.dopScope.circle;
      return this.http.get<FleetState>(`${this.api}/dop/fleet`, { params: this.withCircle() }).pipe(
        // a vehicle with no device yet belongs only in Device Health
        map(state => recountExact({ ...state, vehicles: state.vehicles.filter(v => !!v.deviceImei?.trim()) })),
        tap(state => {
          this.lastPollAt = Date.now();
          this.latestCircle = circle;
          this.latest.next(state);
          this.pollFailed.next(false);
          this.syncServerClock(state.serverTime);
          if (this.dopScope.circles.length === 0) {
            const fromFleet = [...new Set(state.vehicles.map(v => v.circle?.trim()).filter((c): c is string => !!c))].sort(
              (a, b) => a.localeCompare(b)
            );
            if (fromFleet.length > 0) this.dopScope.circles = fromFleet;
          }
        }),
        catchError(() => {
          this.pollFailed.next(true);
          return EMPTY;
        })
      );
    })
  );

  override freshFleet(maxAgeMs: number): FleetState | null {
    const s = this.latest.value;
    return s && this.latestCircle === this.dopScope.circle && Date.now() - this.lastPollAt < maxAgeMs ? s : null;
  }

  override clearAnalyticsCache(): void {
    this.analyticsCache.clear();
    this.routesCache.clear();
    this.routePathCache.clear();
  }

  override routePath(routeId: string): Observable<LatLng[]> {
    const hit = this.routePathCache.get(routeId);
    if (hit) return of(hit);
    return this.http
      .get<{ polyline: string } | LatLng[]>(`${this.api}/dop/routes/${encodeURIComponent(routeId)}/path`, { params: { format: 'polyline' } })
      .pipe(
        map(res => (Array.isArray(res) ? res : decodePolyline(res.polyline))),
        tap(path => this.routePathCache.set(routeId, path))
      );
  }

  /** GET with a short per-circle+query cache (30 s); Refresh buttons and writes call clearAnalyticsCache(). Not for live data. */
  private cachedGet<T>(path: string, params: HttpParams): Observable<T> {
    const key = `${this.dopScope.circle}|${path}?${params.toString()}`;
    const hit = this.analyticsCache.get(key);
    if (hit && Date.now() - hit.at < ANALYTICS_TTL_MS) return of(hit.data as T);
    return this.http.get<T>(`${this.api}${path}`, { params }).pipe(tap(data => this.analyticsCache.set(key, { at: Date.now(), data })));
  }

  /** One server poll for the whole app, shared by fleet$ and fleetSnapshots$; replays the latest answer. */
  private readonly snapshots$ = this.poll$.pipe(shareReplay({ bufferSize: 1, refCount: true }));

  override readonly fleetSnapshots$: Observable<FleetState> = this.snapshots$;

  override refreshFleet(): void {
    this.refresh$.next();
  }

  // ---- 1b. Live critical alerts (SOS / tamper / power cut) -------------------
  //
  // Events arrive on the same live socket as positions (Control Room). Each one is applied to BOTH fleet pictures
  // (fleetLatest$, which the pop-ups and the bell read, and the Control Room's fleet$) without any call to Beta:
  // a new alert pops up in about a second, and an alert someone acknowledged closes on every screen at once.

  /** Changes to apply to the fleet pictures, in order. */
  private readonly fleetPatch$ = new Subject<(s: FleetState) => FleetState>();

  override readonly alertEvents$: Observable<LiveAlertEvent> = this.boson.alertEvents$;

  private patchFleet(fn: (s: FleetState) => FleetState): void {
    const current = this.latest.value;
    if (current) {
      const next = fn(current);
      if (next !== current) this.latest.next(next);
    }
    this.fleetPatch$.next(fn);
  }

  constructor() {
    super();
    this.boson.alertEvents$.subscribe(e => this.patchFleet(s => applyAlertEvent(s, e, this.now(), this.boson.alertNotifyLevel)));
    // Events sent while the socket was down are not replayed: after a reconnect, one poll brings the alert list up to
    // date. Not on the first open: the screen polled when it opened.
    this.boson.liveOpen$
      .pipe(
        scan((opens, open) => (open ? opens + 1 : opens), 0),
        distinctUntilChanged(),
        filter(opens => opens >= 2)
      )
      .subscribe(() => this.refreshFleet());
  }

  override readonly fleet$: Observable<FleetState> = merge(
    this.fleetPatch$.pipe(map(fn => ({ kind: 'patch' as const, fn }))),
    this.snapshots$.pipe(map((state) => ({ kind: 'snapshot' as const, state }))),
    // Between polls the browser marks vehicles that went quiet as offline; the next poll confirms or corrects it.
    timer(OFFLINE_CHECK_MS, OFFLINE_CHECK_MS).pipe(map(() => ({ kind: 'tick' as const }))),
    this.boson.connectFleetTracking().pipe(
      catchError(() => EMPTY),
      map((updates) => ({ kind: 'live' as const, updates }))
    )
  ).pipe(
    scan<
      | { kind: 'snapshot'; state: FleetState }
      | { kind: 'tick' }
      | { kind: 'live'; updates: LiveTrackingUpdate[] }
      | { kind: 'patch'; fn: (s: FleetState) => FleetState },
      FleetState | null
    >((current, ev) => {
      if (ev.kind === 'snapshot') return mergeSnapshot(current, ev.state);
      if (!current) return null;
      if (ev.kind === 'patch') return ev.fn(current);
      if (ev.kind === 'tick') return recountExact(markQuietOffline(current, this.now()));
      return applyLiveBatch(current, ev.updates, this.now()); // server-synced clock: a wrong PC clock must not drop live packets
    }, null),
    filter((s): s is FleetState => s !== null),
    distinctUntilChanged(),
    share({
      connector: () => new ReplaySubject<FleetState>(1),
      resetOnError: true,
      resetOnComplete: false,
      resetOnRefCountZero: () => timer(WS_KEEPALIVE_MS),
    })
  );

  // ---- 2. Routes & Settings -------------------------------------------------

  override routes(): Observable<DopRoute[]> {
    const key = this.dopScope.circle || 'all';
    const cached = this.routesCache.get(key);
    if (cached && Date.now() - cached.at < ROUTES_CACHE_MS) {
      return of(cached.data);
    }
    return this.http.get<DopRoute[]>(`${this.api}/dop/routes`, { params: this.withCircle() }).pipe(
      tap(data => this.routesCache.set(key, { at: Date.now(), data }))
    );
  }

  override routeDetail(routeId: string): Observable<RouteDetail> {
    return this.http.get<RouteDetail>(`${this.api}/dop/routes/${routeId}`);
  }

  override saveRouteSettings(change: RouteSettingsChange): Observable<void> {
    return this.http.put<void>(`${this.api}/dop/routes/${change.routeId}/settings`, change).pipe(
      tap(() => this.routesCache.clear())
    );
  }

  // ---- 3. Alerts ------------------------------------------------------------

  override alerts(q: AlertQuery): Observable<AlertList> {
    let params = this.withCircle(
      new HttpParams()
        .set('page', String(q.page))
        .set('size', String(q.size))
    );

    if (q.status) params = params.set('status', q.status);
    if (q.severity) params = params.set('severity', q.severity);
    if (q.type) params = params.set('type', q.type);
    if (q.q) params = params.set('q', q.q);
    if (q.from) params = params.set('from', q.from);
    if (q.to) params = params.set('to', q.to);

    return this.http.get<AlertList>(`${this.api}/dop/alerts`, { params });
  }

  override acknowledge(alertId: string): Observable<AckResult> {
    return this.http
      .post<{ alreadyAcknowledged?: boolean | null; acknowledgedBy?: string | null } | null>(`${this.api}/dop/alerts/${alertId}/ack`, {})
      .pipe(
        map(res => ({ alreadyAcknowledged: res?.alreadyAcknowledged === true, acknowledgedBy: res?.acknowledgedBy ?? null })),
        // Either way the alert no longer waits for a person: close its pop-up and drop the bell count now, not at the next poll.
        tap(() => this.patchFleet(s => applyLocalAcknowledge(s, alertId)))
      );
  }

  // ---- 4. Incidents ---------------------------------------------------------

  override incidents(q: IncidentQuery): Observable<IncidentList> {
    let params = this.withCircle(
      new HttpParams()
        .set('page', String(q.page))
        .set('size', String(q.size))
    );

    if (q.tab) params = params.set('tab', q.tab);
    if (q.type) params = params.set('type', q.type);
    if (q.escalatedOnly) params = params.set('escalatedOnly', 'true');
    if (q.q) params = params.set('q', q.q);

    return this.http.get<IncidentList>(`${this.api}/dop/incidents`, { params });
  }

  override logIncident(input: NewIncident): Observable<DopIncident> {
    return this.http.post<DopIncident>(`${this.api}/dop/incidents`, input);
  }

  override incidentAction(
    incidentId: string,
    kind: Exclude<IncidentActionKind, 'opened'>,
    text: string
  ): Observable<DopIncident> {
    return this.http.post<DopIncident>(`${this.api}/dop/incidents/${incidentId}/actions`, { kind, text });
  }

  override sla(): Observable<SlaSummary> {
    return this.http.get<SlaSummary>(`${this.api}/dop/sla`, { params: this.withCircle() });
  }

  // ---- 5. Trips & Playback --------------------------------------------------

  override trips(q: TripQuery): Observable<TripList> {
    let params = this.withCircle(
      new HttpParams()
        .set('page', String(q.page))
        .set('size', String(q.size))
    );

    if (q.state && q.state !== 'all') params = params.set('state', q.state);
    if (q.routeId && q.routeId !== 'all') params = params.set('routeId', q.routeId);
    if (q.q) params = params.set('q', q.q);
    if (q.from) params = params.set('from', q.from);
    if (q.to) params = params.set('to', q.to);

    return this.cachedGet<TripList>('/dop/trips', params);
  }

  override trip(tripId: string): Observable<DopTrip | null> {
    return this.http.get<DopTrip>(`${this.api}/dop/trips/${tripId}`);
  }

  override track(tripId: string): Observable<DopTrack | null> {
    return this.http.get<DopTrack>(`${this.api}/dop/trips/${tripId}/track`);
  }

  override hubBoard(hub: string): Observable<HubBoardData> {
    const params = this.withCircle(new HttpParams().set('hub', hub || ''));
    return this.cachedGet<HubBoardData>('/dop/hubs/board', params);
  }

  // ---- 6. Device Health & Tickets -------------------------------------------

  override devices(q: DeviceQuery): Observable<DeviceList> {
    let params = this.withCircle(
      new HttpParams()
        .set('page', String(q.page))
        .set('size', String(q.size))
    );

    if (q.level) params = params.set('level', q.level);
    if (q.routeId) params = params.set('routeId', q.routeId);
    if (q.q) params = params.set('q', q.q);

    return this.http.get<DeviceList>(`${this.api}/dop/health`, { params }).pipe(
      map(list => {
        let adjustedCritical = 0;
        let adjustedNoTicket = 0;
        const rows = list.rows.map(raw => {
          const row = deviceRow(raw);
          const hasImei = !!row.imei && row.imei.trim() !== '' && row.imei.trim() !== '—';
          if (!hasImei) {
            if (raw.level === 'critical') adjustedCritical++;
            if (raw.canRaiseTicket) adjustedNoTicket++;
            return { ...row, level: 'unassigned' as const, issues: [], canRaiseTicket: false };
          }
          return row;
        });
        return {
          ...list,
          rows,
          counts: {
            ...list.counts,
            critical: Math.max(0, list.counts.critical - adjustedCritical),
            noTicket: Math.max(0, list.counts.noTicket - adjustedNoTicket),
          },
        };
      })
    );
  }

  override devicePacket(vehicleId: string): Observable<{ field: string; value: string; meaning: string }[]> {
    return this.http.get<{ field: string; value: string; meaning: string }[]>(`${this.api}/dop/health/${vehicleId}/packet`);
  }

  override installs(): Observable<InstallRequest[]> {
    return this.http.get<InstallRequest[]>(`${this.api}/dop/installs`, { params: this.withCircle() });
  }

  override requestInstall(input: { regNo: string; circle: string; contact: string; note: string }): Observable<InstallRequest> {
    return this.http.post<InstallRequest>(`${this.api}/dop/installs`, input);
  }

  override installAction(
    id: string,
    kind: 'schedule' | 'installed' | 'verified' | 'note',
    text: string,
    date?: string
  ): Observable<InstallRequest> {
    return this.http.post<InstallRequest>(`${this.api}/dop/installs/${id}/action`, { kind, text, ...(date ? { date } : {}) });
  }

  override tickets(q: TicketQuery): Observable<TicketList> {
    let params = this.withCircle(
      new HttpParams()
        .set('page', String(q.page))
        .set('size', String(q.size))
    );

    if (q.tab) params = params.set('status', q.tab);
    if (q.type) params = params.set('type', q.type);
    if (q.q) params = params.set('q', q.q);

    return this.http.get<TicketList>(`${this.api}/dop/tickets`, { params });
  }

  override raiseTicket(input: NewTicket): Observable<DopTicket> {
    return this.http.post<DopTicket>(`${this.api}/dop/tickets`, input);
  }

  override ticketAction(
    ticketId: string,
    kind: Exclude<TicketActionKind, 'opened'>,
    text: string
  ): Observable<DopTicket> {
    return this.http.post<DopTicket>(`${this.api}/dop/tickets/${ticketId}/action`, { kind, text });
  }

  // ---- 7. Shift Handover Log ------------------------------------------------

  override shiftLog(range: 'shift' | 'today' | '7d'): Observable<ShiftView> {
    const params = this.withCircle(new HttpParams().set('range', range));
    return this.http.get<ShiftView>(`${this.api}/dop/shift-log`, { params }).pipe(
      tap((view) => this.syncServerClock(view.serverTime))
    );
  }

  override addLogEntry(
    kind: Exclude<LogEntry['kind'], 'handover'>,
    regNo: string,
    text: string,
    meta?: { reasonCategory?: string; offlineSince?: number }
  ): Observable<LogEntry> {
    return this.http.post<LogEntry>(`${this.api}/dop/shift-log`, {
      kind,
      regNo,
      text,
      ...(meta?.reasonCategory ? { reasonCategory: meta.reasonCategory } : {}),
      ...(meta?.offlineSince !== undefined ? { offlineSince: meta.offlineSince } : {}),
    });
  }

  override handOver(note: string): Observable<LogEntry> {
    return this.http.post<LogEntry>(`${this.api}/dop/shift-log`, { kind: 'handover', regNo: 'ALL', text: note });
  }

  // ---- 8. Contacts & Audit --------------------------------------------------

  override contacts(q: ContactQuery): Observable<ContactList> {
    let params = this.withCircle(
      new HttpParams()
        .set('page', String(q.page))
        .set('size', String(q.size))
    );

    if (q.role && q.role !== 'all') params = params.set('role', q.role);
    if (q.q) params = params.set('q', q.q);

    return this.http.get<ContactList>(`${this.api}/dop/contacts`, { params });
  }

  override createContact(input: NewContact): Observable<DopContact> {
    return this.http.post<DopContact>(`${this.api}/dop/contacts`, input);
  }

  override updateContact(id: string, input: NewContact): Observable<DopContact> {
    return this.http.put<DopContact>(`${this.api}/dop/contacts/${encodeURIComponent(id)}`, input);
  }

  override deleteContact(id: string): Observable<void> {
    return this.http.delete<void>(`${this.api}/dop/contacts/${encodeURIComponent(id)}`);
  }

  override breakdowns(q: { status?: string; q?: string } = {}): Observable<{ rows: BreakdownDispatch[]; total: number }> {
    let params = this.withCircle(new HttpParams());
    if (q.status && q.status !== 'all') params = params.set('status', q.status);
    if (q.q) params = params.set('q', q.q);
    return this.http.get<{ rows: BreakdownDispatch[]; total: number }>(`${this.api}/dop/breakdowns`, { params });
  }

  override createBreakdown(input: NewBreakdownDispatch): Observable<BreakdownDispatch> {
    return this.http.post<BreakdownDispatch>(`${this.api}/dop/breakdowns`, input);
  }

  override updateBreakdown(
    id: string,
    patch: Partial<NewBreakdownDispatch> & { status?: BreakdownDispatch['status']; note?: string }
  ): Observable<BreakdownDispatch> {
    return this.http.put<BreakdownDispatch>(`${this.api}/dop/breakdowns/${encodeURIComponent(id)}`, patch);
  }

  override auditLog(q: AuditQuery): Observable<AuditList> {
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size));

    if (q.from) params = params.set('from', q.from);
    if (q.to) params = params.set('to', q.to);
    if (q.user) params = params.set('user', q.user);
    if (q.action) params = params.set('action', q.action);
    if (q.result) params = params.set('result', q.result);
    if (q.q) params = params.set('q', q.q);

    return this.http.get<AuditList>(`${this.api}/dop/audit`, { params });
  }

  // ---- 9. Reports, Dashboard Analytics, Zones & MIS -------------------------

  override report(reportId: string, q: ReportQuery): Observable<ReportResult> {
    let params = this.withCircle(
      new HttpParams()
        .set('from', String(q.from))
        .set('to', String(q.to))
    );
    if (q.routeId) params = params.set('routeId', q.routeId);
    if (q.regNo) params = params.set('regNo', q.regNo);
    if (q.zone) params = params.set('zone', q.zone);

    return this.http.get<ReportResult>(`${this.api}/dop/reports/run/${reportId}`, { params });
  }

  override alertRules(): Observable<DopSettings> {
    return this.http.get<DopSettings>(`${this.api}/dop/settings/alert-rules`);
  }

  override saveAlertRules(rules: DopSettings): Observable<DopSettings> {
    return this.http.put<DopSettings>(`${this.api}/dop/settings/alert-rules`, rules);
  }

  override kpis(q: KpiQuery): Observable<KpiSet> {
    let params = this.withCircle(new HttpParams().set('period', q.period));
    if (q.from) params = params.set('from', q.from);
    if (q.to) params = params.set('to', q.to);
    return this.cachedGet<KpiSet>('/dop/analytics/kpis', params);
  }

  override delayHeatmap(q: DelayHeatQuery): Observable<DelayHeatmap> {
    let params = this.withCircle(
      new HttpParams()
        .set('columns', q.columns)
        .set('days', String(q.days))
    );
    if (q.from) params = params.set('from', q.from);
    if (q.to) params = params.set('to', q.to);
    return this.cachedGet<DelayHeatmap>('/dop/analytics/delay-heatmap', params);
  }

  override violationHeatmap(q: ViolationQuery): Observable<ViolationHeatmap> {
    let params = this.withCircle(
      new HttpParams()
        .set('dim', q.dim)
        .set('days', String(q.days))
    );
    if (q.from) params = params.set('from', q.from);
    if (q.to) params = params.set('to', q.to);
    return this.cachedGet<ViolationHeatmap>('/dop/analytics/violation-heatmap', params);
  }

  override zoneMonitor(): Observable<ZoneMonitor> {
    return this.cachedGet<ZoneMonitor>('/dop/analytics/zones', this.withCircle());
  }

  override misTemplates(): Observable<MisTemplate[]> {
    return this.http.get<MisTemplate[]>(`${this.api}/dop/mis/templates`);
  }

  override saveMisTemplate(t: MisTemplate): Observable<MisTemplate> {
    return this.http.post<MisTemplate>(`${this.api}/dop/mis/templates`, t);
  }

  override deleteMisTemplate(id: string): Observable<void> {
    // The server answers 200 with the plain text "Deleted": parse it as text, not JSON.
    return this.http.delete(`${this.api}/dop/mis/templates/${id}`, { responseType: 'text' }).pipe(map(() => undefined));
  }

  override runMisTemplate(t: MisTemplate | string, q: ReportQuery): Observable<ReportResult> {
    const body = typeof t === 'string'
      ? { templateId: t, from: q.from, to: q.to }
      : { template: t, from: q.from, to: q.to };
    return this.http.post<ReportResult>(`${this.api}/dop/mis/run`, body);
  }

  // ---- 10. Privacy, Consents, Delivery Rules & 3PL Sharing ------------------

  override privacySettings(): Observable<PrivacySettings> {
    return this.http.get<PrivacySettings>(`${this.api}/dop/settings/privacy`);
  }

  override savePrivacySettings(s: PrivacySettings): Observable<PrivacySettings> {
    return this.http.put<PrivacySettings>(`${this.api}/dop/settings/privacy`, s);
  }

  override consents(q: ConsentQuery): Observable<ConsentList> {
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size));
    if (q.status) params = params.set('status', q.status);
    if (q.q) params = params.set('q', q.q);
    return this.http.get<ConsentList>(`${this.api}/dop/privacy/consents`, { params });
  }

  override recordConsent(id: string, status: 'given' | 'withdrawn'): Observable<ConsentRecord> {
    return this.http.post<ConsentRecord>(`${this.api}/dop/privacy/consents/${id}`, { status });
  }

  override dataRequests(): Observable<DataRequest[]> {
    return this.http.get<DataRequest[]>(`${this.api}/dop/privacy/data-requests`);
  }

  override deliveryRules(): Observable<DeliveryRules> {
    return this.http.get<DeliveryRules>(`${this.api}/dop/settings/delivery-rules`);
  }

  override saveDeliveryRules(r: DeliveryRules): Observable<DeliveryRules> {
    return this.http.put<DeliveryRules>(`${this.api}/dop/settings/delivery-rules`, r);
  }

  override escalationSettings(): Observable<EscalationRule[]> {
    return this.http.get<EscalationRule[]>(`${this.api}/dop/settings/escalation-settings`);
  }

  override availableVehicles(q: AvailableQuery): Observable<AvailableList> {
    const circle = q.circle && q.circle !== 'all' ? q.circle : this.dopScope.circle;
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size))
      .set('minFreeKg', String(q.minFreeKg ?? 0));
    if (q.routeId) params = params.set('routeId', q.routeId);
    if (circle && circle !== 'all') params = params.set('circle', circle);
    return this.cachedGet<AvailableList>('/dop/available-vehicles', params);
  }

  override shareRequests(): Observable<ShareRequest[]> {
    return this.cachedGet<ShareRequest[]>('/dop/share-requests', new HttpParams());
  }

  override createShareRequest(input: NewShareRequest): Observable<ShareRequest> {
    return this.http.post<ShareRequest>(`${this.api}/dop/share-requests`, input).pipe(tap(() => this.clearAnalyticsCache()));
  }

  override shareRequestAction(id: string, kind: ShareActionKind, text: string): Observable<ShareRequest> {
    return this.http.post<ShareRequest>(`${this.api}/dop/share-requests/${id}/action`, { kind, text }).pipe(tap(() => this.clearAnalyticsCache()));
  }

  override createZone(input: NewZoneInput): Observable<ZoneInfo> {
    return this.http.post<ZoneInfo>(`${this.api}/dop/zones`, input).pipe(tap(() => this.analyticsCache.clear()));
  }

  override deleteZone(zoneId: string): Observable<void> {
    return this.http.delete<void>(`${this.api}/dop/zones/${encodeURIComponent(zoneId)}`).pipe(tap(() => this.analyticsCache.clear()));
  }

  override updateZone(zoneId: string, patch: { name: string; lat: number; lng: number; circle?: string }): Observable<void> {
    const site = this.siteUri(patch.circle);
    // Uses existing Spring Data REST endpoint; omit radius so the default 200m stays untouched.
    const body = {
      name: patch.name,
      geofenceCoordinates: [{ latitude: patch.lat, longitude: patch.lng }],
      ...(site ? { site } : {}),
    };
    return this.http.patch<void>(`${this.restRoot}/geofences/${encodeURIComponent(zoneId)}`, body).pipe(tap(() => this.clearAnalyticsCache()));
  }

  override renameRoute(routeId: string, name: string, circle?: string): Observable<void> {
    const site = this.siteUri(circle);
    const body = { name, ...(site ? { site } : {}) };
    return this.http.patch<void>(`${this.restRoot}/roads/${encodeURIComponent(routeId)}`, body).pipe(tap(() => this.clearAnalyticsCache()));
  }

  override createRoute(input: NewRouteInput): Observable<DopRoute> {
    return this.http.post<DopRoute>(`${this.api}/dop/routes`, input).pipe(tap(() => this.clearAnalyticsCache()));
  }

  override saveRouteStops(routeId: string, stops: NewRouteStopInput[]): Observable<DopRoute> {
    return this.http.put<DopRoute>(`${this.api}/dop/routes/${encodeURIComponent(routeId)}/stops`, stops).pipe(
      tap(() => this.clearAnalyticsCache())
    );
  }

  override saveRoutePath(routeId: string, path: LatLng[], distanceKm: number): Observable<void> {
    return this.http.put<void>(`${this.api}/dop/routes/${encodeURIComponent(routeId)}/path`, { path, distanceKm }).pipe(
      tap(() => this.clearAnalyticsCache())
    );
  }

  override createTrip(input: NewTripInput): Observable<DopTrip> {
    return this.http.post<DopTrip>(`${this.api}/dop/trips`, input).pipe(tap(() => this.clearAnalyticsCache()));
  }

  override updateTrip(tripId: string, patch: TripPatch): Observable<DopTrip> {
    return this.http.put<DopTrip>(`${this.api}/dop/trips/${encodeURIComponent(tripId)}`, patch).pipe(tap(() => this.clearAnalyticsCache()));
  }

  override startTrip(tripId: string): Observable<DopTrip> {
    return this.http.post<DopTrip>(`${this.api}/dop/trips/${encodeURIComponent(tripId)}/start`, {}).pipe(tap(() => this.clearAnalyticsCache()));
  }

  override endTrip(tripId: string): Observable<DopTrip> {
    return this.http.post<DopTrip>(`${this.api}/dop/trips/${encodeURIComponent(tripId)}/end`, {}).pipe(tap(() => this.clearAnalyticsCache()));
  }
}

/** Standard Google Encoded Polyline decoder (1e5 precision). */
export function decodePolyline(encoded: string): LatLng[] {
  const out: LatLng[] = [];
  let i = 0, lat = 0, lng = 0;
  const next = (): number => {
    let shift = 0, result = 0, b: number;
    do {
      b = encoded.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && i < encoded.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < encoded.length) {
    lat += next();
    lng += next();
    out.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return out;
}

/** The server sends null for what a device has not reported; the DopDevice model (and every screen) means "not reported" by a missing field (BUG-33). */
function unreported<T extends object>(row: T): T {
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null)) as T;
}

function mergeSnapshot(current: FleetState | null, snap: FleetState): FleetState {
  if (!current) return snap;
  const prevById = new Map(current.vehicles.map((v) => [v.id, v]));
  let mergedAny = false;
  const now = Date.now();
  const vehicles = snap.vehicles.map((v) => {
    const prev = prevById.get(v.id);
    if (!prev) return v;
    // The snapshot lags (DynamoDB, ~1 min): a vehicle with a recent live packet keeps its live state.
    const liveFresh = !!prev.deviceImei && now - (lastLiveAt.get(prev.deviceImei) ?? 0) <= LIVE_FRESH_MS;
    if (prev.lastUpdate <= v.lastUpdate && !liveFresh) {
      // The REST snapshot has no heading (always 0): keep the live one so a poll never turns the truck north.
      if (v.heading || !prev.heading) return v;
      mergedAny = true;
      return { ...v, heading: prev.heading };
    }
    mergedAny = true;
    return {
      ...v,
      position: prev.position,
      speedKmph: prev.speedKmph,
      heading: prev.heading,
      ignition: prev.ignition,
      status: prev.status,
      lastUpdate: prev.lastUpdate,
    };
  });
  if (!mergedAny) return snap;

  const counts: Record<VehicleStatus, number> = { running: 0, idle: 0, halted: 0, offline: 0 };
  for (const v of vehicles) counts[v.status]++;
  return {
    ...snap,
    serverTime: Math.max(current.serverTime, snap.serverTime),
    vehicles,
    counts,
  };
}

/** imei -> index in a vehicles array. Built once per array; carried over to the copy a batch makes (indices do not move). */
const imeiIndexCache = new WeakMap<DopVehicle[], Map<string, number>>();

function imeiIndexOf(vehicles: DopVehicle[]): Map<string, number> {
  let index = imeiIndexCache.get(vehicles);
  if (!index) {
    index = new Map();
    vehicles.forEach((v, i) => {
      if (v.deviceImei && !index!.has(v.deviceImei)) index!.set(v.deviceImei, i);
    });
    imeiIndexCache.set(vehicles, index);
  }
  return index;
}

/** imei -> time of the last live packet applied, for the out-of-order guard. */
const lastLiveTs = new Map<string, number>();
/** imei -> wall-clock time the last live packet was applied; a snapshot never overrides a vehicle live within LIVE_FRESH_MS. */
const lastLiveAt = new Map<string, number>();
const LIVE_FRESH_MS = 90_000;
/** A live packet older than this (by its own timestamp) is ignored; Boson already drops history, this is the second line. */
const STALE_LIVE_PACKET_MS = 180_000;
let skewWarned = false;

/** Marks vehicles with no packet for OFFLINE_AFTER_MS as offline. Returns the same object when nothing changed. */
function markQuietOffline(current: FleetState, now: number): FleetState {
  let vehicles: DopVehicle[] | null = null;
  for (let i = 0; i < current.vehicles.length; i++) {
    const v = current.vehicles[i];
    if (v.status === 'offline' || v.lastUpdate <= 0 || now - v.lastUpdate <= OFFLINE_AFTER_MS) continue;
    vehicles ??= current.vehicles.slice();
    vehicles[i] = { ...v, status: 'offline', speedKmph: 0 };
  }
  if (!vehicles) return current;
  imeiIndexCache.set(vehicles, imeiIndexOf(current.vehicles));
  const counts: Record<VehicleStatus, number> = { running: 0, idle: 0, halted: 0, offline: 0 };
  for (const v of vehicles) counts[v.status]++;
  return { ...current, vehicles, counts, receivedAt: now };
}

/** The exact status counts; returns the same object when the stored counts are already right. */
function recountExact(state: FleetState): FleetState {
  const counts: Record<VehicleStatus, number> = { running: 0, idle: 0, halted: 0, offline: 0 };
  for (const v of state.vehicles) counts[v.status]++;
  const c = state.counts;
  if (counts.running === c.running && counts.idle === c.idle && counts.halted === c.halted && counts.offline === c.offline) return state;
  return { ...state, counts };
}

/** Applies one batch (newest packet per IMEI) in a single pass: one array copy, counts moved by difference, one new state. */
function applyLiveBatch(current: FleetState, batch: LiveTrackingUpdate[], now: number): FleetState {
  const index = imeiIndexOf(current.vehicles);
  let vehicles: DopVehicle[] | null = null;
  // Counts move by the difference only: a vehicle that changes status leaves one bucket and joins another. The exact
  // recount runs on every snapshot and every OFFLINE_CHECK_MS tick, so a slip here cannot last.
  let counts: Record<VehicleStatus, number> | null = null;
  const moveCount = (from: VehicleStatus, to: VehicleStatus) => {
    if (from === to) return;
    counts ??= { ...current.counts };
    counts[from]--;
    counts[to]++;
  };
  let newestUpdate = 0;

  for (const u of batch) {
    const idx = index.get(u.imei);
    if (idx === undefined) continue;

    const prev = (vehicles ?? current.vehicles)[idx];
    const parsedTs = u.ts ? Date.parse(u.ts) : NaN;

    // Boson says this vehicle went quiet. Apply it unless the vehicle is already offline or a newer packet came in since.
    if (u.offline) {
      if (prev.status === 'offline') continue;
      if (Number.isFinite(parsedTs) && prev.lastUpdate > parsedTs + OFFLINE_EVENT_TOLERANCE_MS) continue;
      vehicles ??= current.vehicles.slice();
      vehicles[idx] = { ...prev, status: 'offline', speedKmph: 0 };
      moveCount(prev.status, 'offline');
      continue;
    }
    // Safety net: a packet this old is buffered history, never live. Applying it would move the truck back and flip its status.
    if (Number.isFinite(parsedTs) && now - parsedTs > STALE_LIVE_PACKET_MS) continue;
    // Out-of-order guard: compare with the last LIVE packet of this vehicle only. The REST last-update comes from another
    // pipeline (DynamoDB) and can be ahead of the device's own clock, which would silently drop every live packet.
    const lastLive = lastLiveTs.get(u.imei) ?? 0;
    if (Number.isFinite(parsedTs) && parsedTs < lastLive) continue;
    if (Number.isFinite(parsedTs) && Math.abs(parsedTs - prev.lastUpdate) > CLOCK_SKEW_WARN_MS && prev.lastUpdate > 0 && !skewWarned) {
      skewWarned = true;
      console.warn(`Live packet time ${u.ts} is far from the fleet last-update for ${u.imei}: check clocks/timezones between Boson and Beta.`);
    }

    // A device clock running ahead must not pin the vehicle "online" in the future: never later than now.
    const lastUpdate = Number.isFinite(parsedTs) ? Math.min(parsedTs, now) : now;
    if (Number.isFinite(parsedTs)) lastLiveTs.set(u.imei, parsedTs);
    lastLiveAt.set(u.imei, Date.now()); // local clock: mergeSnapshot compares it with Date.now()
    const speed = u.speed ?? prev.speedKmph;
    // Boson sends the status, computed by the same rule as Beta's fleet snapshot; the local rule is the fallback for older packets
    const status: VehicleStatus = u.status ?? (speed > 5 ? 'running' : u.ignition ? 'idle' : 'halted');

    vehicles ??= current.vehicles.slice();
    vehicles[idx] = {
      ...prev,
      position: u.lat !== null && u.lon !== null ? { lat: u.lat, lng: u.lon } : prev.position,
      speedKmph: speed,
      heading: u.heading ?? prev.heading,
      ignition: u.ignition,
      status,
      lastUpdate,
      offlineReason: null,
    };
    moveCount(prev.status, status);
    newestUpdate = Math.max(newestUpdate, lastUpdate);
  }

  if (!vehicles) return current;
  imeiIndexCache.set(vehicles, index);

  return {
    ...current,
    serverTime: Math.max(current.serverTime, Math.min(newestUpdate, now)),
    vehicles,
    counts: counts ?? current.counts,
    receivedAt: now,
  };
}

const TELEMETRY = ['gpsFix', 'satellites', 'powerConnected', 'mainVoltage', 'internalBatteryV', 'gsmSignal', 'firmware', 'ignition'];

/** A device that never sent a packet has no readings: the server's zeros/blanks are placeholders, so drop them (screens show "Not reported"). */
function deviceRow(row: DopDevice): DopDevice {
  const r = unreported(row) as unknown as Record<string, unknown>;
  const never = !(row.lastPacketAt > 0);
  for (const k of TELEMETRY) if ((never || r[k] === '') && k in r) delete r[k];
  return r as unknown as DopDevice;
}
