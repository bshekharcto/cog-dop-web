import { ChangeDetectionStrategy, Component, computed, DestroyRef, linkedSignal, HostListener, inject, NgZone, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { ChevronLeft, ChevronRight, Crosshair, Layers, LucideAngularModule, Maximize, Minimize, Minus, Plus, RefreshCw, Search, TriangleAlert, X } from 'lucide-angular';
import { BehaviorSubject, catchError, combineLatest, EMPTY, map, of, switchMap, tap, timer } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DopFeed } from '../../data/dop-feed';
import { agoText } from '../../data/dop-format';
import { DopScopeService } from '../../data/dop-scope.service';
import { DopAlert, DopRoute, DopVehicle, FleetState, STATUS_LABEL, VehicleStatus } from '../../data/dop.models';
import { VehicleDetailComponent } from '../../shared/vehicle-detail/vehicle-detail.component';
import { EmptyStateComponent, Opt, SelectComponent, ToastService } from '../../ui';
import { AlertLevel, FleetMapComponent } from './fleet-map.component';
import { STATUS_DOT, VehicleListComponent } from './vehicle-list.component';

type StatusFilter = VehicleStatus | 'all';

const STATUSES: VehicleStatus[] = ['running', 'idle', 'halted', 'offline'];
/** What needs a person first: silent devices, then stopped vehicles. */
const LIST_ORDER: Record<VehicleStatus, number> = { running: 0, idle: 1, halted: 2, offline: 3 };
const alertRank = (l: AlertLevel | undefined): number => (l === 'critical' ? 0 : l === 'warning' ? 1 : 2);

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}
function saveFlag(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* not remembered in this browser */
  }
}

/**
 * Control room (tender 2.5 A.1, A.2): the whole fleet on one map, with counts, filters and a list
 * to find a vehicle. Everything comes from the one shared fleet picture (fleet$); filters work on
 * that small object in the browser. The selected vehicle lives in the address (?vehicle=ID).
 */
@Component({
  selector: 'app-control-room',
  standalone: true,
  host: { class: 'block w-full h-full min-h-0 flex-1 flex flex-col' },
  imports: [LucideAngularModule, SelectComponent, EmptyStateComponent, FleetMapComponent, VehicleListComponent, VehicleDetailComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './control-room.page.html',
})
export class ControlRoomPage {
  protected readonly feed = inject(DopFeed);
  protected readonly scope = inject(DopScopeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);

  protected readonly fleetMap = viewChild<FleetMapComponent>('fleetMap');
  protected readonly mapType = signal<'hybrid' | 'roadmap'>('roadmap');

  protected readonly icons = { follow: Crosshair, chevronLeft: ChevronLeft, chevronRight: ChevronRight, layers: Layers, fit: Maximize, search: Search, warn: TriangleAlert, x: X, fullscreen: Maximize, exitFullscreen: Minimize, plus: Plus, minus: Minus, refresh: RefreshCw };
  protected readonly statuses = STATUSES;
  protected readonly statusLabel = STATUS_LABEL;
  protected readonly dot = STATUS_DOT;

  // ---- data ----------------------------------------------------------------------------------
  private readonly retry$ = new BehaviorSubject<void>(undefined);
  protected readonly fleet = signal<FleetState | null>(null);
  protected readonly failed = signal(false);
  /** True once the live position stream has been down for 5 s (a quick reconnect does not count). Positions then come from the 15 s poll. */
  protected readonly liveDown = toSignal(
    (this.feed.liveConnected$ ?? of(true)).pipe(switchMap(up => (up || !environment.bosonWsUrl ? of(false) : timer(5000).pipe(map(() => true))))),
    { initialValue: false }
  );

  protected readonly circle = toSignal(this.scope.circle$, { initialValue: this.scope.circle });
  protected readonly circleOptions = computed<Opt[]>(() => [...(this.scope.canSeeAll ? [{ value: 'all', label: 'All circles' }] : []), ...this.scope.circles.map(c => ({ value: c, label: c }))]);

  /** Routes for the route filter and the route / stop layers; a failure only means those draw nothing. */
  private readonly routesRefresh$ = new BehaviorSubject<void>(undefined);
  protected readonly routes = toSignal(
    combineLatest([this.scope.circle$, this.routesRefresh$]).pipe(switchMap(() => this.feed.routes().pipe(catchError(() => of([] as DopRoute[]))))),
    { initialValue: [] as DopRoute[] }
  );

  // ---- quick edit: road name, hub name + position (radius stays at its default) ----------------
  private readonly toast = inject(ToastService);
  protected readonly edit = signal<{ kind: 'road'; id: string } | { kind: 'hub'; id: string } | null>(null);
  protected readonly editName = signal('');
  protected readonly editLat = signal('');
  protected readonly editLng = signal('');
  protected readonly editCircle = signal('');
  protected readonly editCircleOptions = computed<Opt[]>(() => this.scope.circles.map(c => ({ value: c, label: c })));
  protected readonly saving = signal(false);
  protected readonly editValid = computed(() => {
    const lat = Number(this.editLat()), lng = Number(this.editLng());
    return !!this.editName().trim() && (this.edit()?.kind === 'road' || (this.editLat().trim() !== '' && this.editLng().trim() !== '' && Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180));
  });
  protected readonly routeOptions = computed<Opt[]>(() => this.routes().map(r => ({ value: r.id, label: r.name, hint: r.circle })));

  /** Server clock, ticking every second (outside the zone) for "updated N s ago". */
  private readonly clock = signal(this.feed.now());
  protected readonly ageText = computed(() => {
    const f = this.fleet();
    return f ? agoText(f.serverTime, this.clock()) : '';
  });
  protected readonly stale = computed(() => {
    const f = this.fleet();
    return !!f && this.clock() - f.serverTime > this.feed.pollSeconds * 2000 + 5000;
  });

  // ---- filters -------------------------------------------------------------------------------
  protected readonly status = signal<StatusFilter>('all');
  // a route belongs to one circle: a new circle clears it
  protected readonly routeId = linkedSignal(() => (this.circle(), ''));
  protected readonly query = signal('');
  protected readonly alertsOnly = signal(false);
  private readonly fitN = signal(0);
  private readonly acked = signal<ReadonlySet<string>>(new Set());

  // ---- layers and panels (remembered per browser) --------------------------------------------
  protected readonly isFullscreen = signal(false);
  protected readonly showVehicles = signal(true);
  protected readonly showRoutes = signal(readFlag('dop.cr.routes', true));
  protected readonly showStops = signal(readFlag('dop.cr.stops', false));
  protected readonly layersOpen = signal(false);
  protected readonly narrow = signal(window.innerWidth < 1024);
  protected readonly listOpen = signal(window.innerWidth < 1024 ? false : readFlag('dop.cr.list', true));

  protected readonly selectedId = toSignal(this.route.queryParamMap.pipe(map(p => p.get('vehicle'))), { initialValue: null });
  /** Auto-follow the selected vehicle; on whenever a vehicle gets selected, off when deselected or the user drags the map. */
  protected readonly following = linkedSignal(() => !!this.selectedId());

  /** The details panel can be tucked away while the vehicle stays selected and followed. */
  protected readonly detailOpen = linkedSignal(() => !!this.selectedId());

  /** Open alerts of the picture, minus the ones acknowledged here (the next poll catches up). */
  private readonly openAlerts = computed<DopAlert[]>(() => (this.fleet()?.alerts.unacknowledged ?? []).filter(a => !this.acked().has(a.id)));
  protected readonly levels = computed(() => {
    const m = new Map<string, AlertLevel>();
    for (const a of this.openAlerts()) if (m.get(a.vehicleId) !== 'critical') m.set(a.vehicleId, a.severity);
    return m;
  });
  protected readonly alertVehicles = computed(() => this.levels().size);

  /** The vehicles that pass the filters: running, idle, halted, offline; alerted ones first within each. The map draws all of them, the list scrolls through them. */
  protected readonly filtered = computed<DopVehicle[]>(() => {
    const f = this.fleet();
    if (!f) return [];
    const st = this.status();
    const rid = this.routeId();
    const q = this.query().trim().toLowerCase();
    const only = this.alertsOnly();
    const lv = this.levels();
    return f.vehicles
      .filter(v => (st === 'all' || v.status === st) && (!rid || v.routeId === rid) && (!only || lv.has(v.id)) && (!q || `${v.regNo} ${v.routeName} ${v.driverName}`.toLowerCase().includes(q)))
      .sort((a, b) => LIST_ORDER[a.status] - LIST_ORDER[b.status] || alertRank(lv.get(a.id)) - alertRank(lv.get(b.id)) || a.regNo.localeCompare(b.regNo));
  });

  protected readonly selected = computed<DopVehicle | null>(() => {
    const id = this.selectedId();
    return id ? (this.fleet()?.vehicles.find(v => v.id === id) ?? null) : null;
  });
  protected readonly selectedAlerts = computed(() => this.openAlerts().filter(a => a.vehicleId === this.selectedId()));
  protected readonly focusRouteId = computed(() => this.routeId() || this.selected()?.routeId || null);
  protected readonly filterRouteId = computed(() => this.routeId() || null);
  protected readonly isFocusedView = computed(() => this.circle() !== 'all' || !!this.routeId() || !!this.selectedId());
  protected readonly fitKey = computed(() => `${this.status()}|${this.routeId()}|${this.query().trim()}|${this.alertsOnly()}|${this.fitN()}|${this.circle()}`);
  protected readonly filtering = computed(() => this.status() !== 'all' || !!this.routeId() || !!this.query() || this.alertsOnly());

  constructor() {
    this.feed.feedError$?.pipe(takeUntilDestroyed()).subscribe(v => this.failed.set(v));
    this.retry$
      .pipe(
        tap(() => this.failed.set(false)),
        switchMap(() =>
          this.feed.fleet$.pipe(
            tap(f => {
              this.fleet.set(f);
              this.failed.set(false);
            }),
            catchError(() => {
              this.failed.set(true);
              return EMPTY;
            })
          )
        ),
        takeUntilDestroyed()
      )
      .subscribe();

    let timer: ReturnType<typeof setInterval> | undefined;
    this.zone.runOutsideAngular(() => {
      timer = setInterval(() => this.clock.set(this.feed.now()), 1000);
    });
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  @HostListener('window:resize')
  protected onResize(): void {
    const n = window.innerWidth < 1024;
    if (n === this.narrow()) return;
    this.narrow.set(n);
    this.listOpen.set(n ? false : readFlag('dop.cr.list', true));
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.edit()) { this.edit.set(null); return; }
    if (this.isFullscreen()) this.isFullscreen.set(false);
    if (this.selectedId()) this.select(null);
  }

  /** Asks the server for the full picture now (statuses, ETA, trips, alerts): the stream only carries positions. */
  protected refreshNow(): void {
    this.feed.refreshFleet?.();
  }

  protected reload(): void {
    this.retry$.next();
  }

  protected toggleFullscreen(): void {
    this.isFullscreen.set(!this.isFullscreen());
  }

  protected setStatus(s: VehicleStatus | 'all'): void {
    this.status.set(this.status() === s ? 'all' : s);
  }

  protected onQuery(e: Event): void {
    this.query.set((e.target as HTMLInputElement).value);
  }

  protected clearFilters(): void {
    this.status.set('all');
    this.routeId.set('');
    this.query.set('');
    this.alertsOnly.set(false);
  }

  /** The address holds the selection, so a reload or a shared link keeps it. */
  protected select(id: string | null): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { vehicle: id }, queryParamsHandling: 'merge', replaceUrl: true });
    if (id && this.narrow()) this.listOpen.set(false);
    // Clicking the already-selected truck brings a hidden panel back.
    if (id) this.detailOpen.set(true);
  }

  protected fitAll(): void {
    if (this.selectedId()) this.select(null);
    this.fitN.update(n => n + 1);
  }

  protected toggleList(): void {
    this.listOpen.update(o => !o);
    if (!this.narrow()) saveFlag('dop.cr.list', this.listOpen());
  }

  protected toggleRoutes(): void {
    this.showRoutes.update(o => !o);
    saveFlag('dop.cr.routes', this.showRoutes());
  }

  protected toggleStops(): void {
    this.showStops.update(o => !o);
    saveFlag('dop.cr.stops', this.showStops());
  }

  private defaultEditCircle(c: string): string {
    const sel = this.circle();
    return c || (sel !== 'all' ? sel : this.scope.circles[0] ?? '');
  }

  protected openRouteEdit(r: { id: string; name: string; circle: string }): void {
    this.edit.set({ kind: 'road', id: r.id });
    this.editName.set(r.name);
    this.editCircle.set(this.defaultEditCircle(r.circle));
  }

  protected openHubEdit(h: { geofenceId: string; name: string; circle: string; lat: number; lng: number }): void {
    this.edit.set({ kind: 'hub', id: h.geofenceId });
    this.editName.set(h.name);
    this.editCircle.set(this.defaultEditCircle(h.circle));
    this.editLat.set(String(h.lat));
    this.editLng.set(String(h.lng));
  }

  protected onEditInput(field: 'name' | 'lat' | 'lng', e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    (field === 'name' ? this.editName : field === 'lat' ? this.editLat : this.editLng).set(v);
  }

  protected saveEdit(): void {
    const e = this.edit();
    if (!e || !this.editValid() || this.saving()) return;
    const name = this.editName().trim();
    this.saving.set(true);
    const circle = this.editCircle() || undefined;
    (e.kind === 'road' ? this.feed.renameRoute(e.id, name, circle) : this.feed.updateZone(e.id, { name, lat: Number(this.editLat()), lng: Number(this.editLng()), circle })).subscribe({
      next: () => {
        this.saving.set(false);
        this.edit.set(null);
        this.routesRefresh$.next();
        this.toast.success(e.kind === 'road' ? 'Road updated' : 'Hub updated');
      },
      error: () => {
        this.saving.set(false);
        this.toast.error('Could not save. Try again.');
      },
    });
  }

  protected onAcknowledged(id: string): void {
    this.acked.update(s => new Set(s).add(id));
  }
}
