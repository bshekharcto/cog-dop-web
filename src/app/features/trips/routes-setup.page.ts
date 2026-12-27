import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideAngularModule, MapPin, Pencil, Plus, Route, X } from 'lucide-angular';
import { catchError, of, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { DopFeed } from '../../data/dop-feed';
import { DopScopeService } from '../../data/dop-scope.service';
import { istToUtc, utcToIst } from './ist-times';
import { simplifyToCap } from './path-simplify';
import { DopRoute, LatLng, NewRouteStopInput, RouteKind } from '../../data/dop.models';
import { BadgeComponent, CardComponent, DrawerComponent, EmptyStateComponent, Opt, SelectComponent, ToastService } from '../../ui';

declare const google: any;

/** Google Directions allows 25 waypoints per request (origin + destination + 23). */
const MAX_DIRECTIONS_STOPS = 25;

interface GoogleRoute {
  state: 'idle' | 'loading' | 'ready' | 'failed';
  km?: number;
  path?: LatLng[];
  key?: string;
}

interface DraftStop {
  geofenceId: string;
  plannedArrival: string;
  plannedDeparture: string;
  day: number;
}

const MIN_RADIUS_M = 50;
const MAX_RADIUS_M = 5000;
const PATH_TOLERANCE_M = 2;
const MAX_PATH_POINTS = 8000;
/** Full turn-by-turn road geometry (overview_path is simplified and cuts corners); drops repeated joins between steps, then Ramer-Douglas-Peucker thins it to ~2 m so curves stay exact and straight highways shrink (capped at 8,000 points; the API accepts 20,000). */
function fullPath(route: any): LatLng[] {
  const out: LatLng[] = [];
  for (const leg of route?.legs ?? []) for (const step of leg.steps ?? []) for (const p of step.path ?? []) {
    const pt = { lat: +p.lat().toFixed(6), lng: +p.lng().toFixed(6) };
    const last = out[out.length - 1];
    if (!last || last.lat !== pt.lat || last.lng !== pt.lng) out.push(pt);
  }
  return simplifyToCap(out, PATH_TOLERANCE_M, MAX_PATH_POINTS);
}

@Component({
  selector: 'app-routes-setup-page',
  standalone: true,
  imports: [RouterLink, LucideAngularModule, BadgeComponent, CardComponent, DrawerComponent, EmptyStateComponent, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink">Routes &amp; Stop Timetables</h2>
          <p class="text-xs text-ink-muted">Define mail routes, link stop geofences in travel order, and set planned arrival/departure times.</p>
        </div>
        @if (canWriteMap()) {
          <button type="button" class="btn btn-primary !h-9 px-3.5 text-xs" (click)="openNewRoute()">
            <lucide-icon [img]="icons.plus" class="h-4 w-4" aria-hidden="true" /> New route
          </button>
        }
      </div>

      @if (routes().length === 0) {
        <ui-card>
          <ui-empty title="No routes configured" text="Create your first AIRTN or MMS route and link hub geofences as ordered stops." [icon]="icons.route">
            @if (canWriteMap()) {
              <button type="button" class="btn btn-primary" (click)="openNewRoute()">Create route</button>
            }
          </ui-empty>
        </ui-card>
      } @else {
        <div class="grid gap-3 md:grid-cols-2">
          @for (r of routes(); track r.id) {
            <ui-card [title]="r.name" [subtitle]="(r.circle || '–') + ' · ' + (r.distanceKm == null ? '–' : r.distanceKm + ' km')">
              <div actions class="flex items-center gap-2">
                <ui-badge [tone]="r.kind === 'AIRTN' ? 'info' : 'neutral'">{{ r.kind }}</ui-badge>
                @if (canWriteMap() && r.stops.length > 0) {
                  <button type="button" class="btn btn-secondary !h-8 px-2.5 text-xs" (click)="openRadius(r)">Geofence radius</button>
                }
                @if (canWriteMap()) {
                  <button type="button" class="btn btn-secondary !h-8 px-2.5 text-xs" (click)="openEditStops(r)">
                    <lucide-icon [img]="icons.edit" class="h-3.5 w-3.5" aria-hidden="true" /> Edit stops
                  </button>
                }
              </div>
              @if (r.stops.length === 0) {
                <p class="text-xs text-ink-muted">No stops linked yet. Click Edit stops to attach hub geofences and timings.</p>
              } @else {
                <p class="mb-1.5 text-[11px] text-ink-muted">Timetable times are in IST.</p>
                <ol class="space-y-1.5 text-xs">
                  @for (st of ist(r.stops); track $index) {
                    <li class="flex items-center justify-between gap-2 rounded-lg border border-line-soft bg-canvas/40 px-2.5 py-1.5">
                      <span class="flex min-w-0 items-center gap-2 font-medium text-ink">
                        <span class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface text-[11px] font-semibold text-ink-2">{{ $index + 1 }}</span>
                        <span class="truncate">{{ st.name }}</span>
                      </span>
                      <span class="shrink-0 tabular-nums text-ink-muted">
                        @if (st.plannedArrival || st.plannedDeparture) {
                          {{ st.plannedArrival || '–' }} / {{ st.plannedDeparture || '–' }} IST (D{{ st.day || 1 }})
                        } @else {
                          {{ st.radiusM == null ? '–' : st.radiusM + ' m' }}
                        }
                      </span>
                    </li>
                  }
                </ol>
              }
            </ui-card>
          }
        </div>
      }
    </div>

    <ui-drawer [open]="radiusRoute() !== null" (openChange)="!$event && radiusRoute.set(null)" [title]="'Geofence radius: ' + (radiusRoute()?.name ?? '')">
      <form class="space-y-3" (submit)="$event.preventDefault(); saveRadius()">
        <p class="text-xs text-ink-muted">A trip starts and closes by itself when the vehicle crosses a stop's geofence. Allowed: {{ minRadius }} to {{ maxRadius }} m (default 200 m).</p>
        @for (s of radiusRoute()?.stops ?? []; track $index) {
          <div class="flex items-center justify-between gap-3 rounded-lg border border-line-soft bg-canvas/30 px-3 py-2">
            <label class="min-w-0 flex-1 truncate text-sm font-medium text-ink" [for]="'rad-' + $index">{{ $index + 1 }}. {{ s.name }}</label>
            <input [id]="'rad-' + $index" type="number" [min]="minRadius" [max]="maxRadius" step="10" class="input !w-28 text-right" placeholder="–" [value]="radii()[$index]" (input)="setRadius($index, $any($event.target).value)" />
            <span class="text-xs text-ink-muted">m</span>
          </div>
        }
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn btn-secondary" (click)="radiusRoute.set(null)" [disabled]="busy()">Cancel</button>
          <button type="submit" class="btn btn-primary" [disabled]="busy()">{{ busy() ? 'Saving...' : 'Save radius' }}</button>
        </div>
      </form>
    </ui-drawer>

    <ui-drawer [open]="drawerOpen()" (openChange)="drawerOpen.set($event)" [title]="editingRoute() ? 'Edit stops: ' + editingRoute()!.name : 'New route'" width="600px">
      <form class="space-y-4" (submit)="$event.preventDefault(); save()">
        @if (!editingRoute()) {
          <div>
            <label class="label" for="r-name">Route name</label>
            <input id="r-name" type="text" class="input" placeholder="e.g. Delhi-Ambala-Chandigarh-Parwanoo" [value]="rName()" (input)="rName.set($any($event.target).value)" />
          </div>
          <div class="grid grid-cols-3 gap-3">
            <div>
              <span class="label">Type</span>
              <ui-select label="Route kind" [options]="kindOpts" [value]="rKind()" (valueChange)="setKind($event)" />
            </div>
            <div>
              <span class="label">Circle</span>
              <ui-select label="Circle" [options]="circleOpts()" [value]="rCircle()" (valueChange)="rCircle.set($event)" />
            </div>
            <div>
              <label class="label" for="r-dist">Distance (km)</label>
              <input id="r-dist" type="number" min="1" class="input" [value]="rDist()" (input)="rDist.set($any($event.target).value)" />
            </div>
          </div>
        }

        <div class="space-y-2 border-t border-line-soft pt-3">
          <div class="flex items-center justify-between">
            <span class="text-sm font-medium text-ink">Ordered stops &amp; timetable (24-hour HH:MM, IST)</span>
            <button type="button" class="btn btn-secondary !h-8 px-2.5 text-xs" (click)="addStop()">
              <lucide-icon [img]="icons.plus" class="h-3.5 w-3.5" aria-hidden="true" /> Add stop
            </button>
          </div>

          @if (zoneOpts().length === 0) {
            <p class="rounded-lg border border-warn/40 bg-warn-wash/30 px-3 py-2 text-xs text-ink-2">
              No geofences found yet. <a routerLink="/dashboard/zones" class="font-semibold text-red underline">Create hub geofences in Zones first &rarr;</a>
            </p>
          }

          <datalist id="time24">@for (t of timeSlots; track t) {<option [value]="t"></option>}</datalist>
          @for (s of stops(); track $index) {
            <div class="grid grid-cols-12 items-end gap-2 rounded-lg border border-line-soft bg-canvas/30 p-2.5">
              <div class="col-span-5">
                <span class="label">Stop {{ $index + 1 }}</span>
                <ui-select [label]="'Stop ' + ($index + 1)" [options]="zoneOpts()" [value]="s.geofenceId" (valueChange)="patchStop($index, { geofenceId: $event })" placeholder="Select geofence" />
              </div>
              <div class="col-span-2">
                <label class="label">Arrival (IST)</label>
                <input type="text" list="time24" inputmode="numeric" maxlength="5" placeholder="HH:MM" class="input !px-2 text-xs" [value]="s.plannedArrival" (change)="setTime($index, 'plannedArrival', $event)" />
              </div>
              <div class="col-span-2">
                <label class="label">Depart (IST)</label>
                <input type="text" list="time24" inputmode="numeric" maxlength="5" placeholder="HH:MM" class="input !px-2 text-xs" [value]="s.plannedDeparture" (change)="setTime($index, 'plannedDeparture', $event)" />
              </div>
              <div class="col-span-2">
                <label class="label">Day</label>
                <input type="number" min="1" max="7" class="input !px-2 text-xs" [value]="s.day" (input)="patchStop($index, { day: +$any($event.target).value || 1 })" />
              </div>
              <div class="col-span-1 flex justify-end">
                <button type="button" class="btn btn-ghost !h-9 !px-2 text-ink-muted hover:text-bad" (click)="removeStop($index)" aria-label="Remove stop">
                  <lucide-icon [img]="icons.x" class="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          }
          @if (zoneOpts().length > 0) {
            <p class="text-xs text-ink-muted">Hub not in the list? <a routerLink="/dashboard/zones" class="font-semibold text-red underline">Add it in Zones &rarr;</a></p>
          }
        </div>

        @if (gRoute().state !== 'idle') {
          <p class="rounded-lg border px-3 py-2 text-xs" role="status"
            [class]="gRoute().state === 'failed' ? 'border-warn/40 bg-warn-wash/30 text-ink-2' : 'border-line-soft bg-canvas/30 text-ink-2'">
            @switch (gRoute().state) {
              @case ('loading') { Fetching the driving route from Google Maps... }
              @case ('ready') { <strong class="text-ink">Google Maps driving route: {{ gRoute().km }} km</strong> &middot; {{ gRoute().path!.length }} road points will be saved as the route line. }
              @default { Google Maps could not draw a driving route for these stops; the route will be saved without a road line. }
            }
          </p>
        }

        <div class="flex items-center justify-end gap-2 pt-2">
          @if (editingRoute()) {
            <button type="button" class="btn btn-secondary mr-auto" (click)="regenerateRoad()" [disabled]="busy() || !stopsUnchanged() || gRoute().state !== 'ready'"
              [title]="stopsUnchanged() ? 'Redraw the stored road line from Google Maps without changing stops' : 'Stops changed: Save already refreshes the road line'">Regenerate road</button>
          }
          <button type="button" class="btn btn-secondary" (click)="drawerOpen.set(false)" [disabled]="busy()">Cancel</button>
          <button type="submit" class="btn btn-primary" [disabled]="busy() || gRoute().state === 'loading'">{{ busy() ? 'Saving...' : 'Save' }}</button>
        </div>
      </form>
    </ui-drawer>
  `,
})
export class RoutesSetupPage {
  private readonly feed = inject(DopFeed);
  private readonly auth = inject(AuthService);
  private readonly scope = inject(DopScopeService);
  private readonly toast = inject(ToastService);

  protected readonly icons = { plus: Plus, edit: Pencil, route: Route, pin: MapPin, x: X };
  protected readonly canWriteMap = computed(() => this.auth.hasPermission('Map', 'WRITE'));
  protected readonly kindOpts: Opt[] = [
    { value: 'AIRTN', label: 'AIRTN (Inter-state)' },
    { value: 'MMS', label: 'MMS (Intra-circle)' },
  ];

  private readonly bump = signal(0);
  protected readonly routes = toSignal(
    toObservable(this.bump).pipe(switchMap(() => this.feed.routes().pipe(catchError(() => of([] as DopRoute[]))))),
    { initialValue: [] as DopRoute[] }
  );
  private readonly zoneData = toSignal(
    toObservable(this.bump).pipe(switchMap(() => this.feed.zoneMonitor().pipe(catchError(() => of(null))))),
    { initialValue: null }
  );

  protected readonly zoneOpts = computed<Opt[]>(() =>
    (this.zoneData()?.zones ?? []).map(z => ({ value: z.id, label: `${z.name} (${z.circle})` }))
  );
  protected readonly circleOpts = computed<Opt[]>(() => {
    const names = new Set<string>(this.scope.circles);
    for (const r of this.routes()) if (r.circle) names.add(r.circle);
    for (const z of this.zoneData()?.zones ?? []) if (z.circle) names.add(z.circle);
    return [...names].sort().map(c => ({ value: c, label: c }));
  });

  protected readonly drawerOpen = signal(false);
  protected readonly radiusRoute = signal<DopRoute | null>(null);
  protected readonly radii = signal<string[]>([]);
  protected readonly minRadius = MIN_RADIUS_M;
  protected readonly maxRadius = MAX_RADIUS_M;
  protected readonly busy = signal(false);
  protected readonly editingRoute = signal<DopRoute | null>(null);
  protected readonly rName = signal('');
  protected readonly rKind = signal<RouteKind>('AIRTN');
  protected readonly rCircle = signal('');
  protected readonly rDist = signal('');
  protected readonly stops = signal<DraftStop[]>([]);
  protected readonly gRoute = signal<GoogleRoute>({ state: 'idle' });
  private dirTimer: ReturnType<typeof setTimeout> | undefined;
  private dirKey = '';
  private editBaseline = ''; // stops as loaded, so Save only calls the API when something changed

  constructor() {
    // Re-draw the Google route a moment after the stops settle (new routes and Edit stops).
    effect(() => {
      const stops = this.stops();
      const centres = new Map((this.zoneData()?.zones ?? []).map(z => [z.id, z.centre]));
      const open = this.drawerOpen();
      clearTimeout(this.dirTimer);
      const pts = stops.map(s => centres.get(s.geofenceId)).filter((c): c is LatLng => !!c);
      if (!open || pts.length < 2 || pts.length !== stops.length || pts.length > MAX_DIRECTIONS_STOPS) {
        this.gRoute.set({ state: 'idle' });
        return;
      }
      this.gRoute.set({ state: 'loading' });
      this.dirTimer = setTimeout(() => this.fetchGoogleRoute(pts), 600);
    });
  }

  private fetchGoogleRoute(pts: LatLng[]): void {
    const key = (this.dirKey = JSON.stringify(pts));
    if (typeof google === 'undefined' || !google.maps?.DirectionsService) return void this.gRoute.set({ state: 'failed' });
    new google.maps.DirectionsService()
      .route({
        origin: pts[0],
        destination: pts[pts.length - 1],
        waypoints: pts.slice(1, -1).map(location => ({ location, stopover: true })),
        travelMode: google.maps.TravelMode.DRIVING,
      })
      .then((res: any) => {
        if (key !== this.dirKey) return; // the stops changed while Google was answering
        const route = res.routes?.[0];
        const path = fullPath(route);
        const metres = (route?.legs ?? []).reduce((sum: number, l: any) => sum + (l.distance?.value ?? 0), 0);
        if (path.length < 2) throw new Error('empty route');
        this.gRoute.set({ state: 'ready', km: Math.round(metres / 100) / 10, path, key });
        if (metres > 0) this.rDist.set(String(Math.round(metres / 1000)));
      })
      .catch(() => key === this.dirKey && this.gRoute.set({ state: 'failed' }));
  }

  protected readonly timeSlots = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);

  /** Accepts 13:00, 1300, 9:5 -> "HH:mm"; anything invalid clears the field. */
  protected setTime(i: number, field: 'plannedArrival' | 'plannedDeparture', e: Event): void {
    const el = e.target as HTMLInputElement;
    const m = /^(\d{1,2}):?(\d{2})$|^(\d{1,2}):(\d)$/.exec(el.value.trim());
    const h = m ? +(m[1] ?? m[3]) : -1, min = m ? +(m[2] ?? m[4]) : -1;
    const v = h >= 0 && h < 24 && min >= 0 && min < 60 ? `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` : '';
    el.value = v;
    this.patchStop(i, { [field]: v });
  }

  protected setKind(v: string): void {
    this.rKind.set(v === 'MMS' ? 'MMS' : 'AIRTN');
  }

  protected readonly ist = utcToIst;

  protected openNewRoute(): void {
    this.editingRoute.set(null);
    this.rName.set('');
    this.rKind.set('AIRTN');
    this.rDist.set('');
    const cur = this.scope.circle !== 'all' ? this.scope.circle : (this.circleOpts()[0]?.value ?? '');
    this.rCircle.set(cur);
    this.stops.set([]);
    this.drawerOpen.set(true);
  }

  protected openEditStops(r: DopRoute): void {
    this.editingRoute.set(r);
    const zones = this.zoneData()?.zones ?? [];
    this.stops.set(
      utcToIst(r.stops).map(s => ({
        geofenceId: s.geofenceId || zones.find(z => z.name.toLowerCase() === s.name.toLowerCase())?.id || '',
        plannedArrival: s.plannedArrival ?? '',
        plannedDeparture: s.plannedDeparture ?? '',
        day: s.day ?? 1,
      }))
    );
    this.editBaseline = JSON.stringify(this.stops());
    this.drawerOpen.set(true);
  }

  protected addStop(): void {
    this.stops.update(list => [...list, { geofenceId: this.zoneOpts()[0]?.value ?? '', plannedArrival: '', plannedDeparture: '', day: 1 }]);
  }

  protected patchStop(idx: number, patch: Partial<DraftStop>): void {
    this.stops.update(list => list.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  }

  protected removeStop(idx: number): void {
    this.stops.update(list => list.filter((_, i) => i !== idx));
  }

  protected openRadius(r: DopRoute): void {
    this.radii.set(r.stops.map(s => (s.radiusM == null ? '' : String(s.radiusM))));
    this.radiusRoute.set(r);
  }

  protected setRadius(i: number, v: string): void {
    this.radii.update(a => a.map((x, j) => (j === i ? v : x)));
  }

  /** Sends only the radii that changed, keyed by geofence id (the server rejects anything outside 50 to 5000 m). */
  protected saveRadius(): void {
    const r = this.radiusRoute();
    if (!r || this.busy()) return;
    const stopRadii: Record<string, number> = {};
    for (let i = 0; i < r.stops.length; i++) {
      const raw = this.radii()[i].trim();
      if (raw === (r.stops[i].radiusM == null ? '' : String(r.stops[i].radiusM))) continue;
      const v = Number(raw);
      if (!raw || !Number.isFinite(v) || v < MIN_RADIUS_M || v > MAX_RADIUS_M) {
        return this.toast.show(`Radius of "${r.stops[i].name}" must be between ${MIN_RADIUS_M} and ${MAX_RADIUS_M} m.`, 'error');
      }
      stopRadii[r.stops[i].geofenceId || r.stops[i].name] = Math.round(v);
    }
    if (Object.keys(stopRadii).length === 0) {
      this.radiusRoute.set(null);
      return this.toast.show('No changes to save.', 'info');
    }
    this.busy.set(true);
    this.feed.saveRouteSettings({ routeId: r.id, stopRadii, drivers: [] }).subscribe({
      next: () => {
        this.busy.set(false);
        this.radiusRoute.set(null);
        this.bump.update(n => n + 1);
        this.toast.show(`Geofence radius saved for "${r.name}".`, 'success');
      },
      error: () => {
        this.busy.set(false);
        this.toast.show('Could not save the geofence radius.', 'error');
      },
    });
  }

  protected stopsUnchanged(): boolean {
    return JSON.stringify(this.stops()) === this.editBaseline;
  }

  /** Redraws only the stored road line for the saved stops (no stop changes). */
  protected regenerateRoad(): void {
    const editing = this.editingRoute();
    const g = this.gRoute();
    if (!editing || this.busy() || g.state !== 'ready' || !this.stopsUnchanged()) return;
    this.busy.set(true);
    this.feed.saveRoutePath(editing.id, g.path!, g.km!).subscribe({
      next: () => this.toast.show(`Road line regenerated for "${editing.name}".`, 'success'),
      error: () => {
        this.busy.set(false);
        this.toast.show('Could not regenerate the road line.', 'error');
      },
      complete: () => {
        this.busy.set(false);
        this.drawerOpen.set(false);
        this.bump.update(n => n + 1);
      },
    });
  }

  protected save(): void {
    if (this.busy()) return;
    const stopInputs: NewRouteStopInput[] = istToUtc(this.stops())
      .filter(s => s.geofenceId)
      .map(s => ({
        geofenceId: s.geofenceId,
        plannedArrival: s.plannedArrival || null,
        plannedDeparture: s.plannedDeparture || null,
        day: s.day || 1,
      }));

    if (stopInputs.length !== this.stops().length) {
      return this.toast.show('Select a geofence for every stop or remove empty rows.', 'error');
    }

    const editing = this.editingRoute();
    if (editing && JSON.stringify(this.stops()) === this.editBaseline) {
      this.drawerOpen.set(false);
      return this.toast.show('No changes to save.', 'info');
    }
    this.busy.set(true);
    if (editing) {
      this.feed.saveRouteStops(editing.id, stopInputs).subscribe({
        next: () => {
          const g = this.gRoute();
          // Stops are saved; also refresh the stored road line when Google's route is ready.
          const path$ = g.state === 'ready' ? this.feed.saveRoutePath(editing.id, g.path!, g.km!) : of(undefined);
          path$.subscribe({
            next: () => this.toast.show(`Stops saved for "${editing.name}".`, 'success'),
            error: () => this.toast.show(`Stops saved for "${editing.name}", but the road line could not be updated.`, 'error'),
            complete: () => {
              this.busy.set(false);
              this.drawerOpen.set(false);
              this.bump.update(n => n + 1);
            },
          });
        },
        error: () => {
          this.busy.set(false);
          this.toast.show('Could not save route stops.', 'error');
        },
      });
      return;
    }

    const name = this.rName().trim();
    if (!name) {
      this.busy.set(false);
      return this.toast.show('Enter a route name.', 'error');
    }
    const dist = Number(this.rDist());
    if (!this.rCircle()) return this.toast.show('Choose the circle of this route.', 'error');
    if (!Number.isFinite(dist) || dist <= 0) return this.toast.show('Enter the route distance in km, or add two or more stops so it is measured.', 'error');
    this.feed.createRoute({ name, kind: this.rKind(), circle: this.rCircle(), distanceKm: dist, stops: stopInputs, ...(this.gRoute().state === 'ready' ? { path: this.gRoute().path } : {}) }).subscribe({
      next: created => {
        this.busy.set(false);
        this.drawerOpen.set(false);
        this.bump.update(n => n + 1);
        this.toast.show(`Route "${created.name}" created.`, 'success');
      },
      error: () => {
        this.busy.set(false);
        this.toast.show('Could not create route.', 'error');
      },
    });
  }
}
