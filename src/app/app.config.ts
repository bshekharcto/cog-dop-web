import { ApplicationConfig, computed, effect, inject, Injectable, provideZoneChangeDetection } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { Title } from '@angular/platform-browser';
import { provideRouter, RouterStateSnapshot, TitleStrategy, withComponentInputBinding } from '@angular/router';
import { EMPTY, of, shareReplay, switchMap } from 'rxjs';

import { authInterceptor, envelopeInterceptor } from './core/auth.interceptor';
import { AuthService } from './core/auth.service';
import { routes } from './app.routes';
import { DopFeed } from './data/dop-feed';
import { DopScopeService } from './data/dop-scope.service';
import { DemoDopFeed } from './data/demo-data';
import { HttpDopFeed } from './data/http-dop-feed';

const APP_TAB_TITLE = 'India Post · Vehicle Tracking';

@Injectable({ providedIn: 'root' })
class DopTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(_snapshot: RouterStateSnapshot): void {
    this.title.setTitle(APP_TAB_TITLE);
  }
}

@Injectable({ providedIn: 'root' })
class RoutingDopFeed extends DopFeed {
  private readonly auth = inject(AuthService);
  private readonly demo = inject(DemoDopFeed);
  private readonly http = inject(HttpDopFeed);
  private readonly scope = inject(DopScopeService);

  constructor() {
    super();
    effect(() => {
      if (!this.auth.isAuthenticated()) {
        this.scope.circles = [];
      } else if (this.auth.isDemoSession()) {
        this.scope.circles = this.demo.demoCircles;
      } else {
        this.scope.circles = [];
        this.http.syncCircles();
      }
    });
  }

  private active(): DopFeed {
    return this.auth.isDemoSession() ? this.demo : this.http;
  }

  override get isSample(): boolean {
    return this.auth.isDemoSession();
  }

  override get pollSeconds(): number {
    return this.active().pollSeconds;
  }

  private readonly mode$ = toObservable(
    computed(() => (!this.auth.isAuthenticated() ? 'off' : this.auth.isDemoSession() ? 'demo' : 'live'))
  );

  override readonly fleet$ = this.mode$.pipe(
    switchMap(mode => (mode === 'off' ? EMPTY : mode === 'demo' ? this.demo.fleet$ : this.http.fleet$)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  override readonly fleetSnapshots$ = this.mode$.pipe(
    switchMap(mode => (mode === 'off' ? EMPTY : mode === 'demo' ? this.demo.fleetSnapshots$ : this.http.fleetSnapshots$)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  override readonly fleetLatest$ = this.mode$.pipe(
    switchMap(mode => (mode === 'off' ? of(null) : mode === 'demo' ? this.demo.fleetLatest$ : this.http.fleetLatest$))
  );

  override readonly liveConnected$ = this.mode$.pipe(switchMap(mode => (mode === 'live' ? this.http.liveConnected$ : of(false))));

  override readonly alertEvents$ = this.mode$.pipe(switchMap(mode => (mode === 'live' ? this.http.alertEvents$ : EMPTY)));

  override readonly feedError$ = this.mode$.pipe(switchMap(mode => (mode === 'live' ? this.http.feedError$ : of(false))));
  override refreshFleet = () => this.active().refreshFleet?.();
  override freshFleet = (maxAgeMs: number) => this.active().freshFleet?.(maxAgeMs) ?? null;
  override clearAnalyticsCache = () => this.active().clearAnalyticsCache?.();
  override now = () => this.active().now();
  override routes = () => this.active().routes();
  override routeDetail = (routeId: string) => this.active().routeDetail(routeId);
  override saveRouteSettings = (change: Parameters<DopFeed['saveRouteSettings']>[0]) => this.active().saveRouteSettings(change);
  override contacts = (q: Parameters<DopFeed['contacts']>[0]) => this.active().contacts(q);
  override createContact = (input: Parameters<DopFeed['createContact']>[0]) => this.active().createContact(input);
  override updateContact = (id: string, input: Parameters<DopFeed['updateContact']>[1]) => this.active().updateContact(id, input);
  override deleteContact = (id: string) => this.active().deleteContact(id);
  override breakdowns = (q?: Parameters<DopFeed['breakdowns']>[0]) => this.active().breakdowns(q);
  override createBreakdown = (input: Parameters<DopFeed['createBreakdown']>[0]) => this.active().createBreakdown(input);
  override updateBreakdown = (id: string, patch: Parameters<DopFeed['updateBreakdown']>[1]) => this.active().updateBreakdown(id, patch);
  override alerts = (q: Parameters<DopFeed['alerts']>[0]) => this.active().alerts(q);
  override acknowledge = (alertId: string) => this.active().acknowledge(alertId);
  override trips = (q: Parameters<DopFeed['trips']>[0]) => this.active().trips(q);
  override trip = (tripId: string) => this.active().trip(tripId);
  override track = (tripId: string) => this.active().track(tripId);
  override hubBoard = (hub: string) => this.active().hubBoard(hub);
  override incidents = (q: Parameters<DopFeed['incidents']>[0]) => this.active().incidents(q);
  override logIncident = (input: Parameters<DopFeed['logIncident']>[0]) => this.active().logIncident(input);
  override incidentAction = (id: string, kind: Parameters<DopFeed['incidentAction']>[1], text: string) => this.active().incidentAction(id, kind, text);
  override sla = () => this.active().sla();
  override shiftLog = (range: Parameters<DopFeed['shiftLog']>[0]) => this.active().shiftLog(range);
  override addLogEntry = (
    kind: Parameters<DopFeed['addLogEntry']>[0],
    regNo: string,
    text: string,
    meta?: Parameters<DopFeed['addLogEntry']>[3]
  ) => this.active().addLogEntry(kind, regNo, text, meta);
  override handOver = (note: string) => this.active().handOver(note);
  override devices = (q: Parameters<DopFeed['devices']>[0]) => this.active().devices(q);
  override devicePacket = (vehicleId: string) => this.active().devicePacket(vehicleId);
  override installs = () => this.active().installs();
  override requestInstall = (input: Parameters<DopFeed['requestInstall']>[0]) => this.active().requestInstall(input);
  override installAction = (id: string, kind: Parameters<DopFeed['installAction']>[1], text: string, date?: string) => this.active().installAction(id, kind, text, date);
  override tickets = (q: Parameters<DopFeed['tickets']>[0]) => this.active().tickets(q);
  override raiseTicket = (input: Parameters<DopFeed['raiseTicket']>[0]) => this.active().raiseTicket(input);
  override ticketAction = (id: string, kind: Parameters<DopFeed['ticketAction']>[1], text: string) => this.active().ticketAction(id, kind, text);
  override report = (reportId: string, q: Parameters<DopFeed['report']>[1]) => this.active().report(reportId, q);
  override alertRules = () => this.active().alertRules();
  override saveAlertRules = (rules: Parameters<DopFeed['saveAlertRules']>[0]) => this.active().saveAlertRules(rules);
  override kpis = (q: Parameters<DopFeed['kpis']>[0]) => this.active().kpis(q);
  override delayHeatmap = (q: Parameters<DopFeed['delayHeatmap']>[0]) => this.active().delayHeatmap(q);
  override violationHeatmap = (q: Parameters<DopFeed['violationHeatmap']>[0]) => this.active().violationHeatmap(q);
  override zoneMonitor = () => this.active().zoneMonitor();
  override misTemplates = () => this.active().misTemplates();
  override saveMisTemplate = (t: Parameters<DopFeed['saveMisTemplate']>[0]) => this.active().saveMisTemplate(t);
  override deleteMisTemplate = (id: string) => this.active().deleteMisTemplate(id);
  override runMisTemplate = (t: Parameters<DopFeed['runMisTemplate']>[0], q: Parameters<DopFeed['runMisTemplate']>[1]) => this.active().runMisTemplate(t, q);
  override auditLog = (q: Parameters<DopFeed['auditLog']>[0]) => this.active().auditLog(q);
  override privacySettings = () => this.active().privacySettings();
  override savePrivacySettings = (s: Parameters<DopFeed['savePrivacySettings']>[0]) => this.active().savePrivacySettings(s);
  override consents = (q: Parameters<DopFeed['consents']>[0]) => this.active().consents(q);
  override recordConsent = (id: string, status: Parameters<DopFeed['recordConsent']>[1]) => this.active().recordConsent(id, status);
  override dataRequests = () => this.active().dataRequests();
  override deliveryRules = () => this.active().deliveryRules();
  override saveDeliveryRules = (r: Parameters<DopFeed['saveDeliveryRules']>[0]) => this.active().saveDeliveryRules(r);
  override escalationSettings = () => this.active().escalationSettings();
  override availableVehicles = (q: Parameters<DopFeed['availableVehicles']>[0]) => this.active().availableVehicles(q);
  override shareRequests = () => this.active().shareRequests();
  override createShareRequest = (input: Parameters<DopFeed['createShareRequest']>[0]) => this.active().createShareRequest(input);
  override shareRequestAction = (id: string, kind: Parameters<DopFeed['shareRequestAction']>[1], text: string) => this.active().shareRequestAction(id, kind, text);
  override createZone = (input: Parameters<DopFeed['createZone']>[0]) => this.active().createZone(input);
  override deleteZone = (zoneId: string) => this.active().deleteZone(zoneId);
  override updateZone = (zoneId: string, patch: Parameters<DopFeed['updateZone']>[1]) => this.active().updateZone(zoneId, patch);
  override renameRoute = (routeId: string, name: string, circle?: string) => this.active().renameRoute(routeId, name, circle);
  override createRoute = (input: Parameters<DopFeed['createRoute']>[0]) => this.active().createRoute(input);
  override saveRouteStops = (routeId: string, stops: Parameters<DopFeed['saveRouteStops']>[1]) => this.active().saveRouteStops(routeId, stops);
  override saveRoutePath = (routeId: string, path: Parameters<DopFeed['saveRoutePath']>[1], distanceKm: number) => this.active().saveRoutePath(routeId, path, distanceKm);
  override createTrip = (input: Parameters<DopFeed['createTrip']>[0]) => this.active().createTrip(input);
  override updateTrip = (tripId: string, patch: Parameters<DopFeed['updateTrip']>[1]) => this.active().updateTrip(tripId, patch);
  override startTrip = (tripId: string) => this.active().startTrip(tripId);
  override endTrip = (tripId: string) => this.active().endTrip(tripId);
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withComponentInputBinding()),
    { provide: TitleStrategy, useClass: DopTitleStrategy },
    provideHttpClient(withInterceptors([authInterceptor, envelopeInterceptor])),
    { provide: DopFeed, useExisting: RoutingDopFeed },
  ],
};
