import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, filter, merge, of, shareReplay, skip, switchMap, timer } from 'rxjs';
import { environment } from '../../environments/environment';
import { AvailableList, AvailableQuery, NewShareRequest, ShareActionKind, ShareRequest } from './available.models';
import { DelayHeatQuery, DelayHeatmap, KpiQuery, KpiSet, ViolationHeatmap, ViolationQuery, ZoneMonitor } from './dashboard.models';
import { DopScopeService } from './dop-scope.service';
import { DopSettings } from './dop-settings';
import { MisTemplate } from './mis.models';
import { MockDopFeed } from './mock-dop-feed';
import { ReportResult } from './report-defs';
import {
  AlertList,
  AlertQuery,
  ContactList,
  ContactQuery,
  DeviceList,
  DeviceQuery,
  DopIncident,
  DopRoute,
  DopTicket,
  DopTrack,
  DopTrip,
  FleetState,
  HubBoardData,
  IncidentActionKind,
  IncidentList,
  IncidentQuery,
  InstallRequest,
  LogEntry,
  NewIncident,
  NewTicket,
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
import { AuditList, AuditQuery, ConsentList, ConsentQuery, ConsentRecord, DataRequest, DeliveryRules, PrivacySettings } from './settings.models';

/**
 * Real HTTP adapter over cog-core-api (/api/dop/*).
 * Extends MockDopFeed so that any endpoint still under development
 * falls back seamlessly to sample data instead of breaking the UI.
 */
@Injectable({ providedIn: 'root' })
export class HttpDopFeed extends MockDopFeed {
  private readonly http = inject(HttpClient);
  private readonly dopScope = inject(DopScopeService);
  private readonly api = environment.apiUrl;

  override readonly isSample = false;
  override readonly pollSeconds = 15;

  // ---- 1. Live Fleet --------------------------------------------------------

  override readonly fleet$: Observable<FleetState> = merge(
    timer(0, this.pollSeconds * 1000),
    this.dopScope.circle$.pipe(skip(1))
  ).pipe(
    filter(() => !document.hidden),
    switchMap(() =>
      this.http.get<FleetState>(`${this.api}/dop/fleet`).pipe(
        catchError(err => {
          console.warn('[HttpDopFeed] Live fleet poll failed, falling back to mock:', err);
          return of(this.fleetNow());
        })
      )
    ),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  // ---- 2. Routes & Settings -------------------------------------------------

  override routes(): Observable<DopRoute[]> {
    return this.http.get<DopRoute[]>(`${this.api}/dop/routes`).pipe(
      catchError(() => super.routes())
    );
  }

  override routeDetail(routeId: string): Observable<RouteDetail> {
    return this.http.get<RouteDetail>(`${this.api}/dop/routes/${routeId}`).pipe(
      catchError(() => super.routeDetail(routeId))
    );
  }

  override saveRouteSettings(change: RouteSettingsChange): Observable<void> {
    return this.http.put<void>(`${this.api}/dop/routes/${change.routeId}/settings`, change).pipe(
      catchError(() => super.saveRouteSettings(change))
    );
  }

  // ---- 3. Alerts ------------------------------------------------------------

  override alerts(q: AlertQuery): Observable<AlertList> {
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size));

    if (q.status) params = params.set('status', q.status);
    if (q.severity) params = params.set('severity', q.severity);
    if (q.type) params = params.set('type', q.type);
    if (q.q) params = params.set('q', q.q);
    if (q.from) params = params.set('from', q.from);
    if (q.to) params = params.set('to', q.to);
    if (this.dopScope.circle && this.dopScope.circle !== 'all') {
      params = params.set('circle', this.dopScope.circle);
    }

    return this.http.get<AlertList>(`${this.api}/dop/alerts`, { params }).pipe(
      catchError(() => super.alerts(q))
    );
  }

  override acknowledge(alertId: string): Observable<void> {
    return this.http.post<void>(`${this.api}/dop/alerts/${alertId}/ack`, {}).pipe(
      catchError(() => super.acknowledge(alertId))
    );
  }

  // ---- 4. Incidents ---------------------------------------------------------

  override incidents(q: IncidentQuery): Observable<IncidentList> {
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size));

    if (q.tab) params = params.set('tab', q.tab);
    if (q.type) params = params.set('type', q.type);
    if (q.escalatedOnly) params = params.set('escalatedOnly', 'true');
    if (q.q) params = params.set('q', q.q);
    if (this.dopScope.circle && this.dopScope.circle !== 'all') {
      params = params.set('circle', this.dopScope.circle);
    }

    return this.http.get<IncidentList>(`${this.api}/dop/incidents`, { params }).pipe(
      catchError(() => super.incidents(q))
    );
  }

  override logIncident(input: NewIncident): Observable<DopIncident> {
    return this.http.post<DopIncident>(`${this.api}/dop/incidents`, input).pipe(
      catchError(() => super.logIncident(input))
    );
  }

  override incidentAction(
    incidentId: string,
    kind: Exclude<IncidentActionKind, 'opened'>,
    text: string
  ): Observable<DopIncident> {
    return this.http.post<DopIncident>(`${this.api}/dop/incidents/${incidentId}/actions`, { kind, text }).pipe(
      catchError(() => super.incidentAction(incidentId, kind, text))
    );
  }

  override sla(): Observable<SlaSummary> {
    return this.http.get<SlaSummary>(`${this.api}/dop/sla`).pipe(
      catchError(() => super.sla())
    );
  }

  // ---- 5. Trips & Playback --------------------------------------------------

  override trips(q: TripQuery): Observable<TripList> {
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size));

    if (q.state && q.state !== 'all') params = params.set('state', q.state);
    if (q.routeId) params = params.set('routeId', q.routeId);
    if (q.q) params = params.set('q', q.q);
    if (q.from) params = params.set('from', q.from);
    if (q.to) params = params.set('to', q.to);
    if (this.dopScope.circle && this.dopScope.circle !== 'all') {
      params = params.set('circle', this.dopScope.circle);
    }

    return this.http.get<TripList>(`${this.api}/dop/trips`, { params }).pipe(
      catchError(() => super.trips(q))
    );
  }

  override trip(tripId: string): Observable<DopTrip | null> {
    return this.http.get<DopTrip>(`${this.api}/dop/trips/${tripId}`).pipe(
      catchError(() => super.trip(tripId))
    );
  }

  override track(tripId: string): Observable<DopTrack | null> {
    return this.http.get<DopTrack>(`${this.api}/dop/trips/${tripId}/track`).pipe(
      catchError(() => super.track(tripId))
    );
  }

  override hubBoard(hub: string): Observable<HubBoardData> {
    const params = new HttpParams().set('hub', hub || '');
    return this.http.get<HubBoardData>(`${this.api}/dop/hubs/board`, { params }).pipe(
      catchError(() => super.hubBoard(hub))
    );
  }

  // ---- 6. Device Health & Tickets -------------------------------------------

  override devices(q: DeviceQuery): Observable<DeviceList> {
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size));

    if (q.level) params = params.set('level', q.level);
    if (q.routeId) params = params.set('routeId', q.routeId);
    if (q.q) params = params.set('q', q.q);

    return this.http.get<DeviceList>(`${this.api}/dop/health`, { params }).pipe(
      catchError(() => super.devices(q))
    );
  }

  override devicePacket(vehicleId: string): Observable<{ field: string; value: string; meaning: string }[]> {
    return this.http.get<{ field: string; value: string; meaning: string }[]>(`${this.api}/dop/health/${vehicleId}/packet`).pipe(
      catchError(() => super.devicePacket(vehicleId))
    );
  }

  override installs(): Observable<InstallRequest[]> {
    return this.http.get<InstallRequest[]>(`${this.api}/dop/installs`).pipe(
      catchError(() => super.installs())
    );
  }

  override requestInstall(input: { regNo: string; circle: string; contact: string; note: string }): Observable<InstallRequest> {
    return this.http.post<InstallRequest>(`${this.api}/dop/installs`, input).pipe(
      catchError(() => super.requestInstall(input))
    );
  }

  override installAction(
    id: string,
    kind: 'schedule' | 'installed' | 'verified' | 'note',
    text: string,
    date?: string
  ): Observable<InstallRequest> {
    return this.http.post<InstallRequest>(`${this.api}/dop/installs/${id}/action`, { kind, text, ...(date ? { date } : {}) }).pipe(
      catchError(() => super.installAction(id, kind, text, date))
    );
  }

  override tickets(q: TicketQuery): Observable<TicketList> {
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size));

    if (q.tab) params = params.set('status', q.tab);
    if (q.type) params = params.set('type', q.type);
    if (q.q) params = params.set('q', q.q);

    return this.http.get<TicketList>(`${this.api}/dop/tickets`, { params }).pipe(
      catchError(() => super.tickets(q))
    );
  }

  override raiseTicket(input: NewTicket): Observable<DopTicket> {
    return this.http.post<DopTicket>(`${this.api}/dop/tickets`, input).pipe(
      catchError(() => super.raiseTicket(input))
    );
  }

  override ticketAction(
    ticketId: string,
    kind: Exclude<TicketActionKind, 'opened'>,
    text: string
  ): Observable<DopTicket> {
    return this.http.post<DopTicket>(`${this.api}/dop/tickets/${ticketId}/action`, { kind, text }).pipe(
      catchError(() => super.ticketAction(ticketId, kind, text))
    );
  }

  // ---- 7. Shift Handover Log ------------------------------------------------

  override shiftLog(range: 'shift' | 'today' | '7d'): Observable<ShiftView> {
    const params = new HttpParams().set('range', range);
    return this.http.get<ShiftView>(`${this.api}/dop/shift-log`, { params }).pipe(
      catchError(() => super.shiftLog(range))
    );
  }

  override addLogEntry(kind: Exclude<LogEntry['kind'], 'handover'>, regNo: string, text: string): Observable<LogEntry> {
    return this.http.post<LogEntry>(`${this.api}/dop/shift-log`, { kind, regNo, text }).pipe(
      catchError(() => super.addLogEntry(kind, regNo, text))
    );
  }

  override handOver(note: string): Observable<LogEntry> {
    return this.http.post<LogEntry>(`${this.api}/dop/shift-log`, { kind: 'handover', regNo: 'ALL', text: note }).pipe(
      catchError(() => super.handOver(note))
    );
  }

  // ---- 8. Contacts & Audit --------------------------------------------------

  override contacts(q: ContactQuery): Observable<ContactList> {
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size));

    if (q.role && q.role !== 'all') params = params.set('role', q.role);
    if (q.q) params = params.set('q', q.q);
    if (this.dopScope.circle && this.dopScope.circle !== 'all') {
      params = params.set('circle', this.dopScope.circle);
    }

    return this.http.get<ContactList>(`${this.api}/dop/contacts`, { params }).pipe(
      catchError(() => super.contacts(q))
    );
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

    return this.http.get<AuditList>(`${this.api}/dop/audit`, { params }).pipe(
      catchError(() => super.auditLog(q))
    );
  }

  // ---- 9. Reports, Dashboard Analytics, Zones & MIS -------------------------

  override report(reportId: string, q: ReportQuery): Observable<ReportResult> {
    let params = new HttpParams()
      .set('from', String(q.from))
      .set('to', String(q.to));
    if (q.routeId) params = params.set('routeId', q.routeId);
    if (q.regNo) params = params.set('regNo', q.regNo);

    return this.http.get<ReportResult>(`${this.api}/dop/reports/run/${reportId}`, { params }).pipe(
      catchError(() => super.report(reportId, q))
    );
  }

  override alertRules(): Observable<DopSettings> {
    return this.http.get<DopSettings>(`${this.api}/dop/settings/alert-rules`).pipe(
      catchError(() => super.alertRules())
    );
  }

  override saveAlertRules(rules: DopSettings): Observable<DopSettings> {
    return this.http.put<DopSettings>(`${this.api}/dop/settings/alert-rules`, rules).pipe(
      catchError(() => super.saveAlertRules(rules))
    );
  }

  override kpis(q: KpiQuery): Observable<KpiSet> {
    let params = new HttpParams().set('period', q.period);
    if (q.from) params = params.set('from', q.from);
    if (q.to) params = params.set('to', q.to);
    if (this.dopScope.circle && this.dopScope.circle !== 'all') {
      params = params.set('circle', this.dopScope.circle);
    }
    return this.http.get<KpiSet>(`${this.api}/dop/analytics/kpis`, { params }).pipe(
      catchError(() => super.kpis(q))
    );
  }

  override delayHeatmap(q: DelayHeatQuery): Observable<DelayHeatmap> {
    const params = new HttpParams()
      .set('columns', q.columns)
      .set('days', String(q.days));
    return this.http.get<DelayHeatmap>(`${this.api}/dop/analytics/delay-heatmap`, { params }).pipe(
      catchError(() => super.delayHeatmap(q))
    );
  }

  override violationHeatmap(q: ViolationQuery): Observable<ViolationHeatmap> {
    const params = new HttpParams()
      .set('dim', q.dim)
      .set('days', String(q.days));
    return this.http.get<ViolationHeatmap>(`${this.api}/dop/analytics/violation-heatmap`, { params }).pipe(
      catchError(() => super.violationHeatmap(q))
    );
  }

  override zoneMonitor(): Observable<ZoneMonitor> {
    return this.http.get<ZoneMonitor>(`${this.api}/dop/analytics/zones`).pipe(
      catchError(() => super.zoneMonitor())
    );
  }

  override misTemplates(): Observable<MisTemplate[]> {
    return this.http.get<MisTemplate[]>(`${this.api}/dop/mis/templates`).pipe(
      catchError(() => super.misTemplates())
    );
  }

  override saveMisTemplate(t: MisTemplate): Observable<MisTemplate> {
    return this.http.post<MisTemplate>(`${this.api}/dop/mis/templates`, t).pipe(
      catchError(() => super.saveMisTemplate(t))
    );
  }

  override deleteMisTemplate(id: string): Observable<void> {
    return this.http.delete<void>(`${this.api}/dop/mis/templates/${id}`).pipe(
      catchError(() => super.deleteMisTemplate(id))
    );
  }

  override runMisTemplate(t: MisTemplate | string, q: ReportQuery): Observable<ReportResult> {
    const body = typeof t === 'string'
      ? { templateId: t, from: q.from, to: q.to }
      : { template: t, from: q.from, to: q.to };
    return this.http.post<ReportResult>(`${this.api}/dop/mis/run`, body).pipe(
      catchError(() => super.runMisTemplate(t, q))
    );
  }

  // ---- 10. Privacy, Consents, Delivery Rules & 3PL Sharing ------------------

  override privacySettings(): Observable<PrivacySettings> {
    return this.http.get<PrivacySettings>(`${this.api}/dop/settings/privacy`).pipe(
      catchError(() => super.privacySettings())
    );
  }

  override savePrivacySettings(s: PrivacySettings): Observable<PrivacySettings> {
    return this.http.put<PrivacySettings>(`${this.api}/dop/settings/privacy`, s).pipe(
      catchError(() => super.savePrivacySettings(s))
    );
  }

  override consents(q: ConsentQuery): Observable<ConsentList> {
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size));
    if (q.status) params = params.set('status', q.status);
    if (q.q) params = params.set('q', q.q);
    return this.http.get<ConsentList>(`${this.api}/dop/privacy/consents`, { params }).pipe(
      catchError(() => super.consents(q))
    );
  }

  override recordConsent(id: string, status: 'given' | 'withdrawn'): Observable<ConsentRecord> {
    return this.http.post<ConsentRecord>(`${this.api}/dop/privacy/consents/${id}`, { status }).pipe(
      catchError(() => super.recordConsent(id, status))
    );
  }

  override dataRequests(): Observable<DataRequest[]> {
    return this.http.get<DataRequest[]>(`${this.api}/dop/privacy/data-requests`).pipe(
      catchError(() => super.dataRequests())
    );
  }

  override deliveryRules(): Observable<DeliveryRules> {
    return this.http.get<DeliveryRules>(`${this.api}/dop/settings/delivery-rules`).pipe(
      catchError(() => super.deliveryRules())
    );
  }

  override saveDeliveryRules(r: DeliveryRules): Observable<DeliveryRules> {
    return this.http.put<DeliveryRules>(`${this.api}/dop/settings/delivery-rules`, r).pipe(
      catchError(() => super.saveDeliveryRules(r))
    );
  }

  override availableVehicles(q: AvailableQuery): Observable<AvailableList> {
    let params = new HttpParams()
      .set('page', String(q.page))
      .set('size', String(q.size))
      .set('minFreeKg', String(q.minFreeKg ?? 0));
    if (q.routeId) params = params.set('routeId', q.routeId);
    if (q.circle) params = params.set('circle', q.circle);
    return this.http.get<AvailableList>(`${this.api}/dop/available-vehicles`, { params }).pipe(
      catchError(() => super.availableVehicles(q))
    );
  }

  override shareRequests(): Observable<ShareRequest[]> {
    return this.http.get<ShareRequest[]>(`${this.api}/dop/share-requests`).pipe(
      catchError(() => super.shareRequests())
    );
  }

  override createShareRequest(input: NewShareRequest): Observable<ShareRequest> {
    return this.http.post<ShareRequest>(`${this.api}/dop/share-requests`, input).pipe(
      catchError(() => super.createShareRequest(input))
    );
  }

  override shareRequestAction(id: string, kind: ShareActionKind, text: string): Observable<ShareRequest> {
    return this.http.post<ShareRequest>(`${this.api}/dop/share-requests/${id}/action`, { kind, text }).pipe(
      catchError(() => super.shareRequestAction(id, kind, text))
    );
  }
}
