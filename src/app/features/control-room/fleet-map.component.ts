// Declare google namespace for typescript without strict npm types package
declare const google: any;

import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Observable, Subject, take, takeUntil } from 'rxjs';
import { agoText } from '../../data/dop-format';
import { DopRoute, DopVehicle, LatLng } from '../../data/dop.models';
import { DOP_VECTOR_MAP_ID, MapType, mapViewOptions } from '../../ui/map-styles';
import { TRUCK_STATUS_COLOR, truckIcon, truckSizeForZoom } from '../../ui/truck-icon';
import { simplifyPath } from '../trips/path-simplify';

export type AlertLevel = 'critical' | 'warning';

interface MarkerEntry {
  id: string;
  marker: any;
  /** Latest vehicle and alert, read by the hover card so listeners never need re-binding. */
  vehicle: DopVehicle;
  alert: AlertLevel | undefined;
  /** Latest known position; always current, even while the marker itself is not repainted (fit-all and pan-to read it). */
  position: { lat: number; lng: number };
  /** What the marker last showed; compared with the vehicle so unchanged markers cost nothing. */
  rendered: { lat: number; lng: number; sig: string };
  /** Heading currently drawn, its 15° icon bucket. */
  heading: number;
  bucket: number;
  /** When the marker last started moving; the gap to the next move sets the glide length. */
  movedAt?: number;
  avgGapMs?: number;
}

interface GlideState {
  entry: MarkerEntry;
  from: Pt;
  to: Pt;
  fromHeading: number;
  toHeading: number;
  turn: number;
  t0: number;
  duration: number;
  leg: Pt[] | null;
  cum: number[];
  prev: number;
  iconAt: (heading: number) => object;
}

/**
 * A move between GLIDE_MIN_M and GLIDE_MAX_M glides linearly for as long as the pings were apart (clamped), so a truck
 * keeps cruising until the next ping; anything else snaps (first fix, GPS jump). Turns are quick and separate.
 */
const GLIDE_FIRST_MS = 16_000;
const GLIDE_STRETCH = 1.25; // glide a little longer than the gap so the next ping lands before the truck stops
const GLIDE_MIN_MS = 4_000;
const GLIDE_MAX_MS = 35_000;
const TURN_MS = 600;
const GLIDE_MIN_M = 2;
const GLIDE_MAX_M = 600; // a bigger jump is a GPS fix change, not driving: snap instead of flying over buildings
const GLIDE_MIN_ZOOM = 9; // overview zoom snaps directly; gliding 1px moves is invisible
const GLIDE_FRAME_MS = 33; // ~30fps shared loop cap
const ROUTE_SNAP_M = 80; // both ends of a glide must be this close to a route line to follow its bends
const ROUTE_ARC_RATIO = 2; // ...and the route arc between them at most this many times the straight chord
const ZOOM_QUIET_MS = 450; // follow stays out of the way while the user zooms

type Pt = { lat: number; lng: number };

const NEAR_DEG = 0.001; // about 100 m, a little over ROUTE_SNAP_M
const boxes = new WeakMap<Pt[], [number, number, number, number]>();

/** Bounding box [minLat, maxLat, minLng, maxLng] of a line, cached per path array. */
export function routeBox(path: Pt[]): [number, number, number, number] {
  let box = boxes.get(path);
  if (!box) {
    box = [90, -90, 180, -180];
    for (const q of path) box = [Math.min(box[0], q.lat), Math.max(box[1], q.lat), Math.min(box[2], q.lng), Math.max(box[3], q.lng)];
    boxes.set(path, box);
  }
  return box;
}

/** True when a routeBox overlaps the view; a null view (map not settled yet) means everything is in view. */
export function intersectsBounds(box: [number, number, number, number], bounds: { north: number; south: number; east: number; west: number } | null): boolean {
  return !bounds || (box[0] <= bounds.north && box[1] >= bounds.south && box[2] <= bounds.east && box[3] >= bounds.west);
}

export type RouteTier = 'coarse' | 'overview' | 'full';

/** How much of a route to draw: the full-resolution line only when zoomed in (or focused), a thinned one when zoomed far out. */
export function routeTierForZoom(zoom: number, isFocus: boolean): RouteTier {
  return isFocus || zoom >= 11 ? 'full' : zoom >= 8 ? 'overview' : 'coarse';
}

/** Hub dot size scaled by zoom so overview dots never hide trucks. */
export function stopDotStyle(zoom: number, isFocus: boolean): { scale: number; strokeWeight: number } {
  if (isFocus) return zoom >= 10 ? { scale: 5.5, strokeWeight: 2.5 } : { scale: 4, strokeWeight: 2 };
  return zoom < 8 ? { scale: 2.5, strokeWeight: 1.5 } : zoom < 11 ? { scale: 3.5, strokeWeight: 2 } : { scale: 5, strokeWeight: 2.5 };
}

/** Pixel-grid clustering in Web Mercator at the given zoom; returns centroid and members per occupied cell. */
export function clusterPoints<T>(items: readonly { item: T; lat: number; lng: number }[], zoom: number, cellPx = 42): { lat: number; lng: number; items: T[] }[] {
  const scale = 256 * 2 ** zoom;
  const buckets = new Map<string, { sumLat: number; sumLng: number; items: T[] }>();
  for (const p of items) {
    const lat = Math.max(-85.05112878, Math.min(85.05112878, p.lat));
    const sinLat = Math.sin((lat * Math.PI) / 180);
    const px = ((p.lng + 180) / 360) * scale;
    const py = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
    const key = `${Math.floor(px / cellPx)}:${Math.floor(py / cellPx)}`;
    const b = buckets.get(key);
    if (b) {
      b.sumLat += p.lat;
      b.sumLng += p.lng;
      b.items.push(p.item);
    } else {
      buckets.set(key, { sumLat: p.lat, sumLng: p.lng, items: [p.item] });
    }
  }
  return Array.from(buckets.values(), b => ({ lat: b.sumLat / b.items.length, lng: b.sumLng / b.items.length, items: b.items }));
}

export interface ClusterStatusCounts { running: number; idle: number; halted: number; offline: number; }
export interface DonutSegment { color: string; startFrac: number; endFrac: number; count: number; }

const DONUT_COLORS: [keyof ClusterStatusCounts, string][] = [['running', '#16A34A'], ['idle', '#D97706'], ['halted', '#2563EB'], ['offline', '#64748B']];

/** Proportional ring arcs for a cluster's status mix; zero-count statuses are skipped and the fractions sum to 1. */
export function clusterDonutSegments(counts: ClusterStatusCounts): DonutSegment[] {
  const total = DONUT_COLORS.reduce((n, [k]) => n + counts[k], 0);
  let at = 0;
  const out: DonutSegment[] = [];
  for (const [k, color] of DONUT_COLORS) {
    if (!counts[k]) continue;
    out.push({ color, startFrac: at, endFrac: (at += counts[k] / total), count: counts[k] });
  }
  return out;
}

/** Appends next unless it is within ~1 m of the last point; keeps only the newest maxPoints. */
export function pushBreadcrumb(trail: Pt[], next: Pt, maxPoints = 20): Pt[] {
  const last = trail[trail.length - 1];
  if (last && Math.abs(last.lat - next.lat) < 1e-5 && Math.abs(last.lng - next.lng) < 1e-5) return trail;
  return [...trail, next].slice(-maxPoints);
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const MAX_PULSE_MARKERS = 15;
const PULSE_SIZE = 60;
const PULSE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${PULSE_SIZE}" height="${PULSE_SIZE}" viewBox="0 0 60 60"><circle cx="30" cy="30" r="10" fill="none" stroke="#E11D2E" stroke-width="3"><animate attributeName="r" from="10" to="28" dur="1.6s" repeatCount="indefinite"/><animate attributeName="opacity" from="0.75" to="0" dur="1.6s" repeatCount="indefinite"/></circle></svg>`;
const CHEVRON_STEP_MS = 80;

const CLUSTER_MIN_ZOOM = 11;
const CLUSTER_CELL_PX = 42;

const COARSE_TOLERANCE_M = 1500;
const MAX_PATH_FETCHES = 10;

/** Cheap reject before a vertex-by-vertex snap: is p within the line's bounding box? */
function nearLine(path: Pt[], p: Pt): boolean {
  const box = routeBox(path);
  return p.lat >= box[0] - NEAR_DEG && p.lat <= box[1] + NEAR_DEG && p.lng >= box[2] - NEAR_DEG && p.lng <= box[3] + NEAR_DEG;
}

/** The route vertices a truck passes between two pings, or null when it is off-route or the arc is not a plausible bend. */
function routeLeg(routes: DopRoute[], a: Pt, b: Pt, routeId: string | undefined, full: ReadonlyMap<string, Pt[]>): Pt[] | null {
  const k = 111_320 * Math.cos((a.lat * Math.PI) / 180);
  const xy = (p: Pt) => [p.lng * k, p.lat * 111_320];
  // Nearest point of a polyline to p: segment index, fraction along it, distance in metres.
  const snap = (path: Pt[], p: Pt) => {
    const [px, py] = xy(p);
    let best = { i: 0, u: 0, d: Infinity };
    for (let i = 0; i < path.length - 1; i++) {
      const [x1, y1] = xy(path[i]);
      const [x2, y2] = xy(path[i + 1]);
      const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
      const u = len2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2)) : 0;
      const d = Math.hypot(px - (x1 + u * dx), py - (y1 + u * dy));
      if (d < best.d) best = { i, u, d };
    }
    return best;
  };
  const chord = Math.hypot(xy(b)[0] - xy(a)[0], xy(b)[1] - xy(a)[1]);
  // The vehicle's own route first: another route running alongside must not steer it.
  const ordered = routeId ? [...routes.filter((r) => r.id === routeId), ...routes.filter((r) => r.id !== routeId)] : routes;
  for (const r of ordered) {
    const path = full.get(r.id) ?? (r.path?.length ? r.path : r.stops); // the line drawn at close zoom
    // Scanning every vertex of every route on each ping froze the page.
    if (!path || path.length < 3 || !nearLine(path, a) || !nearLine(path, b)) continue;
    const sa = snap(path, a), sb = snap(path, b);
    if (sa.d > ROUTE_SNAP_M || sb.d > ROUTE_SNAP_M) continue;
    const fwd = sa.i + sa.u <= sb.i + sb.u;
    const [lo, hi] = fwd ? [sa, sb] : [sb, sa];
    const mid = path.slice(lo.i + 1, hi.i + 1);
    const leg = fwd ? [a, ...mid, b] : [a, ...mid.reverse(), b];
    let arc = 0;
    for (let i = 1; i < leg.length; i++) arc += Math.hypot(xy(leg[i])[0] - xy(leg[i - 1])[0], xy(leg[i])[1] - xy(leg[i - 1])[1]);
    if (mid.length && arc <= GLIDE_MAX_M && arc <= ROUTE_ARC_RATIO * chord) return leg;
  }
  return null;
}

/** Share of the visible span added on each side when deciding whether a marker is worth repainting. */
const VIEW_PAD = 0.25;

@Component({
  selector: 'app-fleet-map',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'relative block h-full w-full' },
  template: `
    <div #mapContainer class="h-full w-full min-h-[400px]"></div>
    @if (!mapReady()) {
      <div class="absolute inset-0 flex items-center justify-center bg-canvas/80 text-sm font-medium text-ink-muted backdrop-blur-sm">
        Initializing Google Maps...
      </div>
    }
  `,
})
export class FleetMapComponent {
  private readonly mapContainer = viewChild.required<ElementRef<HTMLDivElement>>('mapContainer');
  private readonly zone = inject(NgZone);

  readonly vehicles = input.required<DopVehicle[]>();
  readonly alerts = input<ReadonlyMap<string, AlertLevel>>(new Map());
  readonly selectedId = input<string | null>(null);
  readonly routes = input<DopRoute[]>([]);
  readonly showVehicles = input(true);
  readonly showRoutes = input(false);
  readonly showStops = input(false);
  readonly focusRouteId = input<string | null>(null);
  /** Fetches one route's full-resolution path; without it the map keeps drawing the summary path at every zoom. */
  readonly loadRoutePath = input<((routeId: string) => Observable<LatLng[]>) | null>(null);
  readonly isFocusedView = input(false);
  readonly mapType = input<MapType>('roadmap');
  readonly fitKey = input('');
  readonly pollSeconds = input(15);
  readonly padRight = input(0);
  /** Keep the selected truck centred while it moves. */
  readonly following = input(false);
  readonly vehicleSelect = output<string>();
  /** The user dragged the map, so follow should pause. */
  readonly followPause = output<void>();

  protected readonly mapReady = signal(false);

  private map: any = null;
  private markers = new Map<string, MarkerEntry>();
  private clusterMarkers: any[] = [];
  private readonly pulseMarkers = new Map<string, any>();
  private hoverInfo: any = null;
  private hoverEntry: MarkerEntry | null = null;
  private readonly breadcrumbs = new Map<string, Pt[]>();
  private tailPolyline: any = null;
  private chevronTimer: ReturnType<typeof setInterval> | undefined;
  private chevronOffset = 0;
  private flyListener: any = null;
  private readonly glides = new Map<MarkerEntry, GlideState>();
  private glideRaf: number | undefined;
  private lastGlideFrame = 0;
  private readonly routePolylines = new Map<string, { polyline: any; tier: RouteTier; pathRef: Pt[]; color: string; isFocus: boolean; weight: number }>();
  private readonly coarsePaths = new WeakMap<Pt[], Pt[]>();
  private readonly fullPaths = new Map<string, Pt[]>();
  private readonly loadingPaths = new Set<string>();
  private readonly failedPaths = new Set<string>(); // a 404/error is not retried on every idle
  private readonly destroyed$ = new Subject<void>();
  private routeArgs: { routes: DopRoute[]; showRoutes: boolean; focusId: string | null } = { routes: [], showRoutes: false, focusId: null };
  private stopMarkers: { marker: any; color: string; isFocus: boolean }[] = [];
  private geofenceCircles: any[] = [];
  private lastStopZoomTier = -1;
  private lastFitKey = '';
  private lastFocusedId: string | null = null;
  private lastZoomAt = 0;
  /** Padded visible area; null until the map first settles, which means "everything is in view". */
  private viewBounds: any = null;
  private lastUpdate: [DopVehicle[], ReadonlyMap<string, AlertLevel>, string | null, boolean] | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed$.next();
      this.cancelFly();
      this.stopChevrons();
      this.closeHover();
      this.tailPolyline?.setMap(null);
      this.tailPolyline = null;
      this.breadcrumbs.clear();
      if (this.map && typeof google !== 'undefined' && google.maps?.event) {
        google.maps.event.clearInstanceListeners(this.map);
      }
      this.clearAllMarkers(); // also cancels every running glide
      this.clearRoutes();
    });

    // Initialize Google Map after view is ready
    setTimeout(() => this.initGoogleMap(), 50);

    // Watch vehicle changes & stream smoothly
    effect(() => {
      if (!this.mapReady()) return;
      const list = this.showVehicles() ? this.vehicles() : [];
      const levels = this.alerts();
      const selId = this.selectedId();
      const isFocused = this.isFocusedView();
      this.updateVehicles(list, levels, selId, isFocused);
    });

    // Fit map when fitKey triggers or initial vehicles arrive
    effect(() => {
      const key = this.fitKey();
      if (!this.mapReady() || this.vehicles().length === 0 || key === this.lastFitKey) return;
      // Consume the key only once something was framed: with no plotted vehicle yet, try again when data arrives.
      if (this.fitBounds()) this.lastFitKey = key;
    });

    // Pan to selected vehicle smoothly
    effect(() => {
      const id = this.selectedId();
      this.vehicles(); // re-run when vehicles arrive after a deep-linked selection
      if (!id) this.cancelFly();
      if (!this.mapReady() || !id || id === this.lastFocusedId) return;
      const entry = this.markers.get(id);
      if (entry && this.map) {
        this.lastFocusedId = id;
        this.lastZoomAt = Date.now();
        this.map.panTo(entry.position);
        this.flyToZoom(13);
      }
    });

    // Turning follow on re-centres on the selected truck straight away
    effect(() => {
      const on = this.following();
      const id = untracked(() => this.selectedId());
      const entry = on && id && this.mapReady() ? this.markers.get(id) : undefined;
      if (entry) this.map.panTo(entry.marker.getPosition() ?? entry.position);
    });

    // Draw route paths & stops/geofences
    effect(() => {
      if (!this.mapReady()) return;
      this.drawRoutes(this.routes(), this.showRoutes(), this.showStops(), this.focusRouteId());
    });

    // Map / Satellite, live (cloud style applies via DOP_VECTOR_MAP_ID)
    effect(() => {
      const view = mapViewOptions(this.mapType());
      if (!this.mapReady() || !this.map) return;
      this.zone.runOutsideAngular(() => this.map.setOptions(view));
    });
  }

  /** Zooms to target in at most two idle-separated steps (one jump with reduced motion); any user input cancels the rest. */
  private flyToZoom(target: number): void {
    this.cancelFly();
    const cur = this.map?.getZoom?.();
    if (cur === undefined || cur >= target) return;
    this.zone.runOutsideAngular(() => {
      if (this.reduceMotion()) return this.map.setZoom(target);
      const step = Math.min(target, Math.max(cur + 3, 10));
      this.map.setZoom(step);
      if (step < target) {
        this.flyListener = google.maps.event.addListenerOnce(this.map, 'idle', () => {
          this.flyListener = null;
          if (this.map && this.map.getZoom() < target) this.map.setZoom(target);
        });
      }
    });
  }

  private cancelFly(): void {
    if (this.flyListener && typeof google !== 'undefined') google.maps.event.removeListener(this.flyListener);
    this.flyListener = null;
  }

  zoomIn(): void {
    this.cancelFly();
    if (this.map) {
      this.zone.runOutsideAngular(() => {
        this.lastZoomAt = Date.now();
        this.map.setZoom(this.map.getZoom() + 1);
      });
    }
  }

  zoomOut(): void {
    this.cancelFly();
    if (this.map) {
      this.zone.runOutsideAngular(() => {
        this.lastZoomAt = Date.now();
        this.map.setZoom(this.map.getZoom() - 1);
      });
    }
  }

  private initGoogleMap(): void {
    if (typeof google === 'undefined' || !google.maps) {
      setTimeout(() => this.initGoogleMap(), 250);
      return;
    }

    const mapOptions: any = {
      center: { lat: 20.5937, lng: 78.9629 }, // Center of India
      zoom: 5,
      mapId: DOP_VECTOR_MAP_ID,
      ...mapViewOptions(this.mapType()),
      disableDefaultUI: true, // Hide ALL Google default buttons completely!
      zoomControl: false,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false,
    };

    this.zone.runOutsideAngular(() => {
      this.map = new google.maps.Map(this.mapContainer().nativeElement, mapOptions);
      // After every pan/zoom: remember what is visible and repaint markers that moved while off-screen.
      this.map.addListener('zoom_changed', () => (this.lastZoomAt = Date.now()));
      this.mapContainer().nativeElement.addEventListener('wheel', () => { this.lastZoomAt = Date.now(); this.cancelFly(); }, { passive: true });
      this.map.addListener('dragstart', () => {
        this.cancelFly();
        this.closeHover();
        this.zone.run(() => this.followPause.emit());
      });
      this.map.addListener('idle', () => {
        this.viewBounds = this.paddedBounds();
        this.refreshPolylines();
        this.refreshStopSizes();
        if (this.lastUpdate) this.updateVehicles(...this.lastUpdate);
      });
      setTimeout(() => {
        if (this.map && typeof google !== 'undefined' && google.maps && google.maps.event) {
          google.maps.event.trigger(this.map, 'resize');
        }
      }, 150);
      this.zone.run(() => this.mapReady.set(true));
    });
  }

  /** The visible map area widened by VIEW_PAD on every side; null while the map has no bounds yet. */
  private paddedBounds(): any {
    const b = this.map?.getBounds?.();
    if (!b) return null;
    const ne = b.getNorthEast();
    const sw = b.getSouthWest();
    const dLat = (ne.lat() - sw.lat()) * VIEW_PAD;
    const dLng = (ne.lng() - sw.lng()) * VIEW_PAD;
    return new google.maps.LatLngBounds(
      { lat: sw.lat() - dLat, lng: sw.lng() - dLng },
      { lat: ne.lat() + dLat, lng: ne.lng() + dLng }
    );
  }

  private inView(lat: number, lng: number): boolean {
    return !this.viewBounds || this.viewBounds.contains({ lat, lng });
  }

  /**
   * Plain Google markers (symbol icons; AdvancedMarkerElement needs a cloud mapId, which would disable the Clean styles).
   * Only what changed is touched: a marker is moved when its position changed and restyled when what it shows changed;
   * markers outside the padded view keep their data position current but are repainted on the next map idle.
   */
  private updateVehicles(list: DopVehicle[], levels: ReadonlyMap<string, AlertLevel>, selectedId: string | null, isFocused: boolean): void {
    this.lastUpdate = [list, levels, selectedId, isFocused];
    const activeIds = new Set<string>();
    const zoom = this.map?.getZoom?.() ?? 5;
    const plottedCount = list.reduce((n, v) => n + (v.position ? 1 : 0), 0);
    const iconSize = truckSizeForZoom(zoom, plottedCount);

    this.zone.runOutsideAngular(() => {
      for (const v of list) {
        if (!v.position) continue; // no GPS fix yet: listed elsewhere, never plotted
        activeIds.add(v.id);
        const alert = levels.get(v.id);
        const isSelected = v.id === selectedId;
        const { lat, lng } = v.position;
        this.breadcrumbs.set(v.id, pushBreadcrumb(this.breadcrumbs.get(v.id) ?? [], { lat, lng }));
        const color = TRUCK_STATUS_COLOR[v.status] || TRUCK_STATUS_COLOR.running;
        const known = this.markers.get(v.id);
        const rotate = v.status === 'running' || !known ? v.heading : known.heading; // stopped trucks keep their last heading
        const sig = `${v.regNo}|${v.status}|${rotate}|${alert ?? ''}|${isSelected}|${isFocused}${isFocused ? `|${v.speedKmph}` : ''}|${iconSize}`;
        // Keep trucks above stops (15/35), routes (10/25), and geofences (4/8).
        const zIndex = isSelected ? 1000 : alert ? 300 : 100;

        const entry = this.markers.get(v.id);
        if (!entry) {
          const newPos = { lat, lng };
          const marker = new google.maps.Marker({ map: this.map, position: newPos, icon: this.vehicleIcon(v, color, alert, isSelected, isFocused, rotate, iconSize), label: this.vehicleLabel(v, isSelected), zIndex, optimized: !alert });
          const created: MarkerEntry = { id: v.id, marker, vehicle: v, alert, position: newPos, rendered: { lat, lng, sig }, heading: rotate, bucket: -1 };
          marker.addListener('click', () => this.zone.run(() => this.vehicleSelect.emit(v.id)));
          marker.addListener('mouseover', () => this.showHover(created));
          marker.addListener('mouseout', () => this.closeHover());
          this.markers.set(v.id, created);
          continue;
        }

        entry.vehicle = v;
        entry.alert = alert;

        if (entry.position.lat !== lat || entry.position.lng !== lng) entry.position = { lat, lng };
        if (!isSelected && !this.inView(lat, lng)) {
          this.stopGlide(entry);
          continue;
        }

        const moved = entry.rendered.lat !== lat || entry.rendered.lng !== lng;
        const meters = moved ? this.metersBetween(entry.rendered, { lat, lng }) : 0;
        // Only a running truck glides; a halted/idle/offline one that "moves" is GPS drift, so it snaps.
        const gliding = v.status === 'running' && zoom >= GLIDE_MIN_ZOOM && moved &&meters >= GLIDE_MIN_M && meters <= GLIDE_MAX_M && !this.reduceMotion();
        const from = entry.rendered;
        entry.rendered = { lat, lng, sig };
        if (gliding) {
          entry.marker.setOptions({ label: this.vehicleLabel(v, isSelected), zIndex, optimized: !alert });
          this.glide(entry, from, { lat, lng }, rotate, v.routeId, h => this.vehicleIcon(v, color, alert, isSelected, isFocused, h, iconSize));
        } else {
          if (moved) { this.stopGlide(entry); entry.movedAt = undefined; entry.avgGapMs = undefined; entry.marker.setPosition(entry.position); if (this.followTarget(entry) && Date.now() - this.lastZoomAt > ZOOM_QUIET_MS) this.map.setCenter(entry.position); }
          if (from.sig !== sig || moved) {
            entry.marker.setOptions({ icon: this.vehicleIcon(v, color, alert, isSelected, isFocused, this.glides.has(entry) ? entry.heading : rotate, iconSize), label: this.vehicleLabel(v, isSelected), zIndex, optimized: !alert });
            if (!this.glides.has(entry)) entry.heading = rotate;
          }
        }
      }

      // Cleanup removed vehicles
      for (const [id, entry] of this.markers.entries()) {
        if (!activeIds.has(id)) {
          this.stopGlide(entry);
          if (this.hoverEntry === entry) this.closeHover();
          entry.marker.setMap(null);
          this.markers.delete(id);
        }
      }
      for (const id of this.breadcrumbs.keys()) if (!activeIds.has(id)) this.breadcrumbs.delete(id);

      this.applyClusters(list, levels, selectedId, zoom);
      this.syncPulses();
      this.syncTail(selectedId);
    });
  }

  /** One non-clickable SMIL-animated ring under each visible critical truck (capped); no JS animation loop. */
  private syncPulses(): void {
    const motion = !this.reduceMotion();
    let n = 0;
    for (const [id, entry] of this.markers) {
      const pulse = this.pulseMarkers.get(id);
      const want = motion && n < MAX_PULSE_MARKERS && entry.alert === 'critical' && entry.marker.getMap() === this.map && this.inView(entry.position.lat, entry.position.lng);
      if (!want) {
        pulse?.setMap(null);
        this.pulseMarkers.delete(id);
        continue;
      }
      n++;
      const pos = entry.marker.getPosition() ?? entry.position;
      if (pulse) pulse.setPosition(pos);
      else this.pulseMarkers.set(id, new google.maps.Marker({ map: this.map, position: pos, clickable: false, optimized: false, zIndex: 95, icon: { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(PULSE_SVG)}`, scaledSize: new google.maps.Size(PULSE_SIZE, PULSE_SIZE), anchor: new google.maps.Point(PULSE_SIZE / 2, PULSE_SIZE / 2) } }));
    }
    for (const [id, pulse] of this.pulseMarkers) {
      if (!this.markers.has(id)) {
        pulse.setMap(null);
        this.pulseMarkers.delete(id);
      }
    }
  }

  /** The selected truck's recent trail, on one reusable dashed polyline. */
  private syncTail(selectedId: string | null): void {
    const trail = selectedId ? this.breadcrumbs.get(selectedId) : undefined;
    if (!trail || trail.length < 2) {
      this.tailPolyline?.setMap(null);
      return;
    }
    this.tailPolyline ??= new google.maps.Polyline({
      geodesic: false,
      clickable: false,
      strokeOpacity: 0,
      zIndex: 40,
      icons: [{ icon: { path: 'M 0,-1 0,1', strokeColor: '#0F172A', strokeOpacity: 0.45, strokeWeight: 3, scale: 1 }, offset: '0', repeat: '10px' }],
    });
    this.tailPolyline.setPath(trail);
    if (this.tailPolyline.getMap() !== this.map) this.tailPolyline.setMap(this.map);
  }

  private showHover(entry: MarkerEntry): void {
    const v = entry.vehicle;
    this.hoverInfo ??= new google.maps.InfoWindow({ disableAutoPan: true });
    this.hoverEntry = entry;
    const color = TRUCK_STATUS_COLOR[v.status] || TRUCK_STATUS_COLOR.running;
    const pill = entry.alert ? `<span style="margin-left:6px;padding:1px 6px;border-radius:9px;color:#fff;font-size:10px;font-weight:700;background:${entry.alert === 'critical' ? '#E11D2E' : '#D97706'}">${entry.alert === 'critical' ? 'Critical' : 'Warning'}</span>` : '';
    const status = v.status.charAt(0).toUpperCase() + v.status.slice(1);
    this.hoverInfo.setContent(
      `<div style="font:12px/1.5 system-ui,sans-serif;color:#111827;min-width:150px"><div><b>${esc(v.regNo)}</b>${pill}</div>` +
        `<div><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};margin-right:5px"></span>${esc(status)} · ${esc(String(v.speedKmph))} km/h</div>` +
        (v.routeName ? `<div>${esc(v.routeName)}</div>` : '') +
        `<div style="color:#64748B">${esc(agoText(v.lastUpdate, Date.now()))}</div></div>`
    );
    this.hoverInfo.open({ map: this.map, anchor: entry.marker, shouldFocus: false });
  }

  private closeHover(): void {
    this.hoverInfo?.close();
    this.hoverEntry = null;
  }

  private clearClusters(): void {
    for (const m of this.clusterMarkers) m.setMap(null);
    this.clusterMarkers = [];
  }

  /** Groups nearby vehicles into alert-aware count badges below CLUSTER_MIN_ZOOM; selected truck stays solo. */
  private applyClusters(list: DopVehicle[], levels: ReadonlyMap<string, AlertLevel>, selectedId: string | null, zoom: number): void {
    this.clearClusters();
    const showSolo = (entry: MarkerEntry) => {
      if (entry.marker.getMap() !== this.map) entry.marker.setMap(this.map);
    };
    if (zoom >= CLUSTER_MIN_ZOOM) {
      for (const entry of this.markers.values()) showSolo(entry);
      return;
    }

    const candidates: { item: DopVehicle; lat: number; lng: number }[] = [];
    for (const v of list) {
      if (!v.position) continue;
      const entry = this.markers.get(v.id);
      if (!entry) continue;
      if (v.id === selectedId) {
        showSolo(entry);
        continue;
      }
      candidates.push({ item: v, lat: entry.position.lat, lng: entry.position.lng });
    }

    for (const c of clusterPoints(candidates, zoom, CLUSTER_CELL_PX)) {
      if (c.items.length < 2) {
        const entry = this.markers.get(c.items[0].id);
        if (entry) showSolo(entry);
        continue;
      }
      let critical = 0, warning = 0;
      const counts: ClusterStatusCounts = { running: 0, idle: 0, halted: 0, offline: 0 };
      for (const v of c.items) {
        const entry = this.markers.get(v.id);
        if (entry) {
          this.stopGlide(entry);
          entry.marker.setMap(null);
        }
        const lvl = levels.get(v.id);
        if (lvl === 'critical') critical++;
        else if (lvl === 'warning') warning++;
        counts[v.status === 'running' || v.status === 'idle' || v.status === 'halted' ? v.status : 'offline']++;
      }
      const hasCritical = critical > 0;
      const zIndex = hasCritical ? 500 : warning ? 400 : 200;
      const count = c.items.length;
      const size = count >= 100 ? 42 : count >= 10 ? 38 : 34;
      const r = size / 2;
      const ringR = r - 3.5; // 5px ring stroke centred here
      const circ = 2 * Math.PI * ringR;
      const arcs = clusterDonutSegments(counts)
        .map(s => `<circle cx="${r}" cy="${r}" r="${ringR}" fill="none" stroke="${s.color}" stroke-width="5" stroke-dasharray="${(s.endFrac - s.startFrac) * circ} ${circ}" stroke-dashoffset="${-s.startFrac * circ}" transform="rotate(-90 ${r} ${r})"/>`)
        .join('');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${r}" cy="${r}" r="${r - 0.5}" fill="#FFFFFF" stroke="#0F172A" stroke-opacity="0.25"/>${arcs}<circle cx="${r}" cy="${r}" r="${r - 7}" fill="${hasCritical ? '#E11D2E' : '#1E293B'}"/><text x="${r}" y="${r + 4}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="${count >= 100 ? 11 : 12}" font-weight="700" fill="#FFFFFF">${count}</text></svg>`;
      const center = { lat: c.lat, lng: c.lng };
      const alertNote = critical || warning ? ` (${[critical && `${critical} critical`, warning && `${warning} warning`].filter(Boolean).join(', ')})` : '';
      const mix = (['running', 'idle', 'halted', 'offline'] as const).filter(k => counts[k]).map(k => `${counts[k]} ${k[0].toUpperCase()}${k.slice(1)}`).join(', ');
      const marker = new google.maps.Marker({
        map: this.map,
        position: center,
        zIndex,
        title: `${count} vehicles${alertNote}: ${mix}`,
        icon: { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`, scaledSize: new google.maps.Size(size, size), anchor: new google.maps.Point(r, r) },
      });
      const members = c.items.map(v => this.markers.get(v.id)?.position ?? v.position!);
      marker.addListener('click', () => this.zone.runOutsideAngular(() => {
        if (!this.map) return;
        const bounds = new google.maps.LatLngBounds();
        for (const pt of members) bounds.extend(pt);
        const ne = bounds.getNorthEast(), sw = bounds.getSouthWest();
        if (this.metersBetween({ lat: sw.lat(), lng: sw.lng() }, { lat: ne.lat(), lng: ne.lng() }) > 50) {
          google.maps.event.addListenerOnce(this.map, 'idle', () => {
            if (this.map.getZoom() > 13) this.map.setZoom(13);
          });
          this.map.fitBounds(bounds, { top: 80, bottom: 80, left: 80, right: 80 });
        } else {
          this.map.panTo(center);
          this.map.setZoom(Math.min(14, (this.map.getZoom?.() ?? zoom) + 2));
        }
      }));
      this.clusterMarkers.push(marker);
    }
  }

  private reduceMotion(): boolean {
    return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
    const dLat = (b.lat - a.lat) * 111_320;
    const dLng = (b.lng - a.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
    return Math.hypot(dLat, dLng);
  }

  private followTarget(entry: MarkerEntry): boolean {
    const id = this.selectedId();
    return this.following() && !!id && this.markers.get(id) === entry;
  }

  private bearing(a: Pt, b: Pt): number {
    const dy = b.lat - a.lat, dx = (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180);
    return (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
  }

  private stopGlide(entry: MarkerEntry): void {
    this.glides.delete(entry);
    if (this.glides.size === 0 && this.glideRaf !== undefined) {
      cancelAnimationFrame(this.glideRaf);
      this.glideRaf = undefined;
    }
  }

  /** Linear move from the marker's current spot (or the last target) to the new ping, turning along the shortest angle. */
  private glide(entry: MarkerEntry, lastTarget: { lat: number; lng: number }, to: { lat: number; lng: number }, toHeading: number, routeId: string, iconAt: (heading: number) => object): void {
    const cur = this.glides.has(entry) ? entry.marker.getPosition() : null; // mid-glide: continue from where it is drawn
    this.glides.delete(entry);
    const from = cur ? { lat: cur.lat(), lng: cur.lng() } : lastTarget;
    const fromHeading = entry.heading;
    const turn = ((toHeading - fromHeading + 540) % 360) - 180;
    entry.bucket = -1; // the first frame always refreshes the icon (status, alert, selection may have changed)
    const t0 = performance.now();
    const wall = Date.now();
    let duration = GLIDE_FIRST_MS;
    if (entry.movedAt !== undefined) {
      const gap = wall - entry.movedAt;
      entry.avgGapMs = entry.avgGapMs === undefined ? gap : entry.avgGapMs * 0.65 + gap * 0.35;
      duration = Math.min(GLIDE_MAX_MS, Math.max(GLIDE_MIN_MS, entry.avgGapMs * GLIDE_STRETCH));
    }
    entry.movedAt = wall;
    // On a route bend the truck follows the polyline vertices at constant speed and turns with each segment.
    const leg = routeLeg(this.routes(), from, to, routeId, this.fullPaths);
    const cum = [0];
    leg?.forEach((p, i) => i && cum.push(cum[i - 1] + this.metersBetween(leg[i - 1], p)));
    this.glides.set(entry, { entry, from, to, fromHeading, toHeading, turn, t0, duration, leg, cum, prev: t0, iconAt });
    if (this.glideRaf === undefined) {
      this.glideRaf = requestAnimationFrame(this.tickGlides);
    }
  }

  private readonly tickGlides = (now: number): void => {
    if (this.glides.size === 0) {
      this.glideRaf = undefined;
      return;
    }
    if (now - this.lastGlideFrame < GLIDE_FRAME_MS) {
      this.glideRaf = requestAnimationFrame(this.tickGlides);
      return;
    }
    this.lastGlideFrame = now;

    for (const [entry, g] of this.glides) {
      if (!this.followTarget(entry) && !this.inView(g.to.lat, g.to.lng)) {
        entry.marker.setPosition(g.to);
        this.glides.delete(entry);
        continue;
      }
      const t = Math.min(1, (now - g.t0) / g.duration);
      let pos: Pt;
      if (g.leg) {
        const d = t * g.cum[g.cum.length - 1];
        let i = 1;
        while (i < g.cum.length - 1 && g.cum[i] < d) i++;
        const u = g.cum[i] > g.cum[i - 1] ? (d - g.cum[i - 1]) / (g.cum[i] - g.cum[i - 1]) : 1;
        pos = { lat: g.leg[i - 1].lat + (g.leg[i].lat - g.leg[i - 1].lat) * u, lng: g.leg[i - 1].lng + (g.leg[i].lng - g.leg[i - 1].lng) * u };
        const want =
          i === g.leg.length - 1
            ? g.toHeading
            : i === 1
              ? g.leg.length > 3
                ? this.bearing(g.leg[1], g.leg[2])
                : g.toHeading
              : this.bearing(g.leg[i - 1], g.leg[i]);
        entry.heading = (entry.heading + (((want - entry.heading + 540) % 360) - 180) * Math.min(1, (now - g.prev) / 250) + 360) % 360;
        g.prev = now;
      } else {
        pos = { lat: g.from.lat + (g.to.lat - g.from.lat) * t, lng: g.from.lng + (g.to.lng - g.from.lng) * t };
        const turned = Math.min(1, (now - g.t0) / TURN_MS);
        entry.heading = (g.fromHeading + g.turn * (1 - (1 - turned) ** 2) + 360) % 360;
      }
      entry.marker.setPosition(pos);
      this.pulseMarkers.get(entry.id)?.setPosition(pos);
      if (this.followTarget(entry) && Date.now() - this.lastZoomAt > ZOOM_QUIET_MS) this.map.setCenter(pos);
      const bucket = Math.round(entry.heading / 15) % 24;
      if (bucket !== entry.bucket) {
        entry.bucket = bucket;
        entry.marker.setIcon(g.iconAt(entry.heading));
      }
      if (t >= 1) {
        entry.heading = g.toHeading;
        const endBucket = Math.round(entry.heading / 15) % 24;
        if (endBucket !== entry.bucket) {
          entry.bucket = endBucket;
          entry.marker.setIcon(g.iconAt(entry.heading));
        }
        this.glides.delete(entry);
      }
    }

    this.glideRaf = this.glides.size > 0 ? requestAnimationFrame(this.tickGlides) : undefined;
  };

  private vehicleLabel(v: DopVehicle, isSelected: boolean): object | null {
    return isSelected ? { text: v.regNo, className: 'fleet-map-label', color: '#111827', fontSize: '11px', fontWeight: '700' } : null;
  }

  private vehicleIcon(v: DopVehicle, color: string, alert: AlertLevel | undefined, isSelected: boolean, isFocused: boolean, heading: number, size: number): object {
    return truckIcon(
      { heading, status: color, alert: alert === 'critical' ? '#E11D2E' : alert === 'warning' ? '#D97706' : undefined, selected: isSelected },
      size * (isFocused ? 1.25 : 1)
    );
  }

  private drawRoutes(routes: DopRoute[], showRoutes: boolean, showStops: boolean, focusId: string | null): void {
    this.routeArgs = { routes, showRoutes, focusId };
    this.refreshPolylines();
    this.clearStops();
    if (!this.map || (!showStops && !focusId)) return;

    const zoom = this.map.getZoom?.() ?? 5;
    this.lastStopZoomTier = this.stopZoomTier(zoom);
    this.zone.runOutsideAngular(() => {
      const seenFences = new Set<string>();
      const seenStops = new Set<string>();

      for (const r of routes) {
        const isFocus = r.id === focusId;

        // Stops & Geofences:
        // When a route is focused, ALWAYS draw its stops & geofences so the user clearly sees origin, transit hubs, and destination!
        // When no route is focused, draw if showStops is enabled.
        const shouldDrawStops = focusId ? isFocus : showStops;
        if (shouldDrawStops) {
          for (const s of r.stops) {
            // Many routes share a hub: one dot and one circle per place, not a stack of them.
            const stopKey = `${s.lat},${s.lng}`;
            if (seenStops.has(stopKey)) continue;
            seenStops.add(stopKey);
            const stopColor = r.color || '#FFE600';
            const stopMarker = new google.maps.Marker({
              position: { lat: s.lat, lng: s.lng },
              map: this.map,
              title: `Stop: ${s.name}`,
              zIndex: isFocus ? 35 : 15,
              icon: this.stopIcon(stopColor, zoom, isFocus),
            });
            this.stopMarkers.push({ marker: stopMarker, color: stopColor, isFocus });

            // Geofence Circle Boundary around each post office stop
            if (!seenFences.has(stopKey)) {
              seenFences.add(stopKey);
              const radius = s.radiusM || 150;
              const circle = new google.maps.Circle({
                map: this.map,
                center: { lat: s.lat, lng: s.lng },
                radius: radius,
                strokeColor: stopColor,
                strokeOpacity: isFocus ? 0.92 : 0.85,
                strokeWeight: isFocus ? 2.5 : 2,
                fillColor: stopColor,
                fillOpacity: isFocus ? 0.28 : 0.2,
                zIndex: isFocus ? 8 : 4,
              });
              this.geofenceCircles.push(circle);
            }
          }
        }
      }
    });
  }

  private stopZoomTier(zoom: number): number {
    return zoom < 8 ? 0 : zoom < 10 ? 1 : zoom < 11 ? 2 : 3;
  }

  private stopIcon(color: string, zoom: number, isFocus: boolean): object {
    const { scale, strokeWeight } = stopDotStyle(zoom, isFocus);
    return { path: google.maps.SymbolPath.CIRCLE, scale, fillColor: '#FFFFFF', fillOpacity: 1, strokeColor: color, strokeWeight };
  }

  private refreshStopSizes(): void {
    if (!this.map || !this.stopMarkers.length) return;
    const zoom = this.map.getZoom?.() ?? 5;
    const tier = this.stopZoomTier(zoom);
    if (tier === this.lastStopZoomTier) return;
    this.lastStopZoomTier = tier;
    this.zone.runOutsideAngular(() => {
      for (const s of this.stopMarkers) s.marker.setIcon(this.stopIcon(s.color, zoom, s.isFocus));
    });
  }

  /**
   * Keeps one reusable polyline per route and only re-paths it when its tier or data changed. Runs on every inputs change
   * and map idle: routes off screen are detached, far-out zoom draws a thinned line, close zoom the lazily fetched full path.
   */
  private refreshPolylines(): void {
    if (!this.map) return;
    const { routes, showRoutes, focusId } = this.routeArgs;
    const zoom = this.map.getZoom?.() ?? 5;
    const vb = this.viewBounds;
    const view = vb ? { north: vb.getNorthEast().lat(), east: vb.getNorthEast().lng(), south: vb.getSouthWest().lat(), west: vb.getSouthWest().lng() } : null;
    this.zone.runOutsideAngular(() => {
      const ids = new Set<string>();
      for (const r of routes) {
        ids.add(r.id);
        const isFocus = r.id === focusId;
        const entry = this.routePolylines.get(r.id);
        const basePath: Pt[] | undefined = r.path?.length ? r.path : r.stops;
        const tier = routeTierForZoom(zoom, isFocus);
        // Off-screen lines are only detached (cheap to re-attach); coarse lines are few points, so they stay.
        const hidden = !(focusId ? isFocus : showRoutes) || !basePath || basePath.length < 2 || (!isFocus && tier !== 'coarse' && !intersectsBounds(routeBox(basePath), view));
        if (hidden) {
          entry?.polyline.setMap(null);
          continue;
        }
        let target = basePath;
        if (tier === 'coarse') {
          target = this.coarsePaths.get(basePath) ?? simplifyPath(basePath, COARSE_TOLERANCE_M);
          this.coarsePaths.set(basePath, target);
        } else if (tier === 'full') {
          target = this.fullPaths.get(r.id) ?? basePath;
          this.fetchFullPath(r.id);
        }
        const color = r.color || '#FFE600';
        const strokeOpacity = isFocus ? 1.0 : 0.52;
        const strokeWeight = isFocus ? 5.5 : zoom >= 10 ? 3.5 : 2.5;
        const zIndex = isFocus ? 25 : 10;
        if (!entry) {
          const polyline = new google.maps.Polyline({
            path: target,
            geodesic: false,
            clickable: false,
            strokeColor: color,
            strokeOpacity,
            strokeWeight,
            map: this.map,
            zIndex,
            icons: isFocus ? this.chevronIcons(color) : [],
          });
          this.routePolylines.set(r.id, { polyline, tier, pathRef: target, color, isFocus, weight: strokeWeight });
          continue;
        }
        if (entry.polyline.getMap() !== this.map) entry.polyline.setMap(this.map);
        if (entry.pathRef !== target || entry.tier !== tier) entry.polyline.setPath(target);
        if (entry.isFocus !== isFocus || entry.color !== color || entry.weight !== strokeWeight) {
          entry.polyline.setOptions({ strokeColor: color, strokeOpacity, strokeWeight, zIndex, icons: isFocus ? this.chevronIcons(color) : [] });
        }
        Object.assign(entry, { tier, pathRef: target, color, isFocus, weight: strokeWeight });
      }
      for (const [id, entry] of this.routePolylines) {
        if (!ids.has(id)) {
          entry.polyline.setMap(null);
          this.routePolylines.delete(id);
        }
      }
      this.syncChevrons();
    });
  }

  private chevronIcons(color: string): object[] {
    return [{ icon: { path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW, scale: 2.5, fillColor: '#FFFFFF', fillOpacity: 0.95, strokeColor: color, strokeWeight: 1.5 }, offset: `${this.chevronOffset}%`, repeat: '90px' }];
  }

  /** Slides the focused route's chevrons along it (~12fps); runs only while a route is drawn focused and motion is allowed. */
  private syncChevrons(): void {
    const focused = [...this.routePolylines.values()].some(e => e.isFocus && e.polyline.getMap());
    if (!focused || this.reduceMotion()) return this.stopChevrons();
    if (this.chevronTimer !== undefined) return;
    this.chevronTimer = setInterval(() => {
      const poly = [...this.routePolylines.values()].find(e => e.isFocus && e.polyline.getMap())?.polyline;
      if (!poly) return this.stopChevrons();
      this.chevronOffset = (this.chevronOffset + 2) % 100;
      const icons = poly.get('icons');
      if (!icons?.length) return;
      icons[0].offset = `${this.chevronOffset}%`;
      poly.set('icons', icons);
    }, CHEVRON_STEP_MS);
  }

  private stopChevrons(): void {
    if (this.chevronTimer !== undefined) clearInterval(this.chevronTimer);
    this.chevronTimer = undefined;
  }

  /** Loads a route's full path once (at most MAX_PATH_FETCHES in flight), then upgrades its polyline in place. */
  private fetchFullPath(id: string): void {
    const load = this.loadRoutePath();
    if (!load || this.fullPaths.has(id) || this.loadingPaths.has(id) || this.failedPaths.has(id) || this.loadingPaths.size >= MAX_PATH_FETCHES) return;
    this.loadingPaths.add(id);
    load(id).pipe(take(1), takeUntil(this.destroyed$)).subscribe({
      next: path => {
        this.loadingPaths.delete(id);
        if (path.length >= 2) this.fullPaths.set(id, path);
        else this.failedPaths.add(id);
        this.refreshPolylines();
      },
      error: () => {
        this.loadingPaths.delete(id);
        this.failedPaths.add(id);
      },
    });
  }

  private fitBounds(): boolean {
    if (!this.map) return false;
    let fitted = false;
    this.zone.runOutsideAngular(() => {
      const bounds = new google.maps.LatLngBounds();
      let hasPoints = false;

      for (const entry of this.markers.values()) {
        bounds.extend(entry.position);
        hasPoints = true;
      }

      // If a route is focused, extend bounds to frame the route stops/path perfectly
      const focusId = this.focusRouteId();
      if (focusId) {
        const route = this.routes().find(r => r.id === focusId);
        if (route) {
          const coords = route.path?.length ? route.path : route.stops;
          for (const pt of coords) {
            bounds.extend({ lat: pt.lat, lng: pt.lng });
            hasPoints = true;
          }
        }
      }

      if (hasPoints) {
        fitted = true;
        // A close pair (or one vehicle) would otherwise zoom to street level: cap the fit at zoom 12.
        google.maps.event.addListenerOnce(this.map, 'idle', () => {
          if (this.map.getZoom() > 12) this.map.setZoom(12);
        });
        this.map.fitBounds(bounds, {
          top: 70,
          bottom: 50,
          left: 60,
          right: 60 + this.padRight(),
        });
      }
    });
    return fitted;
  }

  private clearAllMarkers(): void {
    if (this.glideRaf !== undefined) {
      cancelAnimationFrame(this.glideRaf);
      this.glideRaf = undefined;
    }
    this.glides.clear();
    this.clearClusters();
    this.closeHover();
    for (const p of this.pulseMarkers.values()) p.setMap(null);
    this.pulseMarkers.clear();
    for (const entry of this.markers.values()) {
      entry.marker?.setMap(null);
    }
    this.markers.clear();
  }

  private clearStops(): void {
    for (const s of this.stopMarkers) s.marker.setMap(null);
    for (const c of this.geofenceCircles) c.setMap(null);
    this.stopMarkers = [];
    this.geofenceCircles = [];
    this.lastStopZoomTier = -1;
  }

  private clearRoutes(): void {
    for (const e of this.routePolylines.values()) e.polyline.setMap(null);
    this.routePolylines.clear();
    this.stopChevrons();
    this.clearStops();
  }
}
