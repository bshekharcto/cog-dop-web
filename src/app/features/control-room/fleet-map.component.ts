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
import { DOP_STATUS_COLORS } from '../../data/dop-palette';
import { DopRoute, DopVehicle, VehicleStatus } from '../../data/dop.models';
import { MapType, mapViewOptions } from '../../ui/map-styles';
import { truckIcon, truckSizeForZoom } from '../../ui/truck-icon';

export type AlertLevel = 'critical' | 'warning';

const STATUS_COLOR: Record<VehicleStatus, string> = {
  running: DOP_STATUS_COLORS.good.solid,  // #17744a
  idle: DOP_STATUS_COLORS.warn.solid,    // #a35200
  halted: DOP_STATUS_COLORS.info.solid,  // #1d57a8
  offline: DOP_STATUS_COLORS.bad.solid,  // #c4162a
};

interface MarkerEntry {
  marker: any;
  /** Latest known position; always current, even while the marker itself is not repainted (fit-all and pan-to read it). */
  position: { lat: number; lng: number };
  /** What the marker last showed; compared with the vehicle so unchanged markers cost nothing. */
  rendered: { lat: number; lng: number; sig: string };
  /** Heading currently drawn, its 15° icon bucket, and the running glide animation (if any). */
  heading: number;
  bucket: number;
  raf?: number;
  /** When the marker last started moving; the gap to the next move sets the glide length. */
  movedAt?: number;
}

/**
 * A move between GLIDE_MIN_M and GLIDE_MAX_M glides linearly for as long as the pings were apart (clamped), so a truck
 * keeps cruising until the next ping; anything else snaps (first fix, GPS jump). Turns are quick and separate.
 */
const GLIDE_FIRST_MS = 16_000;
const GLIDE_STRETCH = 1.15; // glide a little longer than the gap so the next ping lands before the truck stops
const GLIDE_MIN_MS = 4_000;
const GLIDE_MAX_MS = 24_000;
const TURN_MS = 600;
const GLIDE_MIN_M = 2;
const GLIDE_MAX_M = 5000;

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
  private polylines: any[] = [];
  private stopMarkers: any[] = [];
  private geofenceCircles: any[] = [];
  private lastFitKey = '';
  private lastFocusedId: string | null = null;
  /** Padded visible area; null until the map first settles, which means "everything is in view". */
  private viewBounds: any = null;
  private lastUpdate: [DopVehicle[], ReadonlyMap<string, AlertLevel>, string | null, boolean] | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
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
      if (!this.mapReady() || !id || id === this.lastFocusedId) return;
      const entry = this.markers.get(id);
      if (entry && this.map) {
        this.lastFocusedId = id;
        this.map.panTo(entry.position);
        if (this.map.getZoom() < 13) this.map.setZoom(13);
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

    // Map / Satellite, live (no mapId, so styles apply)
    effect(() => {
      const view = mapViewOptions(this.mapType());
      if (!this.mapReady() || !this.map) return;
      this.zone.runOutsideAngular(() => this.map.setOptions(view));
    });
  }

  zoomIn(): void {
    if (this.map) {
      this.zone.runOutsideAngular(() => {
        this.map.setZoom(this.map.getZoom() + 1);
      });
    }
  }

  zoomOut(): void {
    if (this.map) {
      this.zone.runOutsideAngular(() => {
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
      this.map.addListener('dragstart', () => this.zone.run(() => this.followPause.emit()));
      this.map.addListener('idle', () => {
        this.viewBounds = this.paddedBounds();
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

    this.zone.runOutsideAngular(() => {
      for (const v of list) {
        if (!v.position) continue; // no GPS fix yet: listed elsewhere, never plotted
        activeIds.add(v.id);
        const alert = levels.get(v.id);
        const isSelected = v.id === selectedId;
        const { lat, lng } = v.position;
        const color = STATUS_COLOR[v.status] || '#17744a';
        const known = this.markers.get(v.id);
        const rotate = v.status === 'running' || !known ? v.heading : known.heading; // stopped trucks keep their last heading
        const sig = `${v.regNo}|${v.status}|${rotate}|${alert ?? ''}|${isSelected}|${isFocused}${isFocused ? `|${v.speedKmph}` : ''}|${truckSizeForZoom(this.map.getZoom() ?? 5)}`;
        const zIndex = isSelected ? 1000 : alert ? 30 : 20;

        const entry = this.markers.get(v.id);
        if (!entry) {
          const newPos = { lat, lng };
          const marker = new google.maps.Marker({ map: this.map, position: newPos, icon: this.vehicleIcon(v, color, alert, isSelected, isFocused, rotate), label: this.vehicleLabel(v, isSelected), zIndex, title: `${v.regNo} (${v.status.toUpperCase()})` });
          marker.addListener('click', () => this.zone.run(() => this.vehicleSelect.emit(v.id)));
          this.markers.set(v.id, { marker, position: newPos, rendered: { lat, lng, sig }, heading: rotate, bucket: -1 });
          continue;
        }

        if (entry.position.lat !== lat || entry.position.lng !== lng) entry.position = { lat, lng };
        if (!isSelected && !this.inView(lat, lng)) continue;

        const moved = entry.rendered.lat !== lat || entry.rendered.lng !== lng;
        const meters = moved ? this.metersBetween(entry.rendered, { lat, lng }) : 0;
        const gliding = moved && meters >= GLIDE_MIN_M && meters <= GLIDE_MAX_M && !this.reduceMotion();
        const from = entry.rendered;
        entry.rendered = { lat, lng, sig };
        if (gliding) {
          entry.marker.setOptions({ label: this.vehicleLabel(v, isSelected), zIndex });
          this.glide(entry, from, { lat, lng }, rotate, h => this.vehicleIcon(v, color, alert, isSelected, isFocused, h));
        } else {
          if (moved) { this.stopGlide(entry); entry.movedAt = undefined; entry.marker.setPosition(entry.position); if (this.followTarget(entry)) this.map.setCenter(entry.position); }
          if (from.sig !== sig || moved) {
            entry.marker.setOptions({ icon: this.vehicleIcon(v, color, alert, isSelected, isFocused, entry.raf !== undefined ? entry.heading : rotate), label: this.vehicleLabel(v, isSelected), zIndex });
            if (entry.raf === undefined) entry.heading = rotate;
          }
        }
      }

      // Cleanup removed vehicles
      for (const [id, entry] of this.markers.entries()) {
        if (!activeIds.has(id)) {
          this.stopGlide(entry);
          entry.marker.setMap(null);
          this.markers.delete(id);
        }
      }
    });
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

  private stopGlide(entry: MarkerEntry): void {
    if (entry.raf !== undefined) cancelAnimationFrame(entry.raf);
    entry.raf = undefined;
  }

  /** Linear move from the marker's current spot (or the last target) to the new ping, turning along the shortest angle. */
  private glide(entry: MarkerEntry, lastTarget: { lat: number; lng: number }, to: { lat: number; lng: number }, toHeading: number, iconAt: (heading: number) => object): void {
    const cur = entry.raf !== undefined ? entry.marker.getPosition() : null; // mid-glide: continue from where it is drawn
    this.stopGlide(entry);
    const from = cur ? { lat: cur.lat(), lng: cur.lng() } : lastTarget;
    const fromHeading = entry.heading;
    const turn = ((toHeading - fromHeading + 540) % 360) - 180;
    entry.bucket = -1; // the first frame always refreshes the icon (status, alert, selection may have changed)
    const t0 = performance.now();
    const wall = Date.now();
    const duration = entry.movedAt === undefined ? GLIDE_FIRST_MS : Math.min(GLIDE_MAX_MS, Math.max(GLIDE_MIN_MS, (wall - entry.movedAt) * GLIDE_STRETCH));
    entry.movedAt = wall;
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      const pos = { lat: from.lat + (to.lat - from.lat) * t, lng: from.lng + (to.lng - from.lng) * t };
      entry.marker.setPosition(pos);
      if (this.followTarget(entry)) this.map.setCenter(pos);
      const turned = Math.min(1, (now - t0) / TURN_MS);
      entry.heading = (fromHeading + turn * (1 - (1 - turned) ** 2) + 360) % 360;
      const bucket = Math.round(entry.heading / 15) % 24;
      if (bucket !== entry.bucket) {
        entry.bucket = bucket;
        entry.marker.setIcon(iconAt(entry.heading));
      }
      entry.raf = t < 1 ? requestAnimationFrame(step) : undefined;
    };
    entry.raf = requestAnimationFrame(step);
  }

  private vehicleLabel(v: DopVehicle, isSelected: boolean): object | null {
    return isSelected ? { text: v.regNo, className: 'fleet-map-label', color: '#111827', fontSize: '11px', fontWeight: '700' } : null;
  }

  private vehicleIcon(v: DopVehicle, color: string, alert: AlertLevel | undefined, isSelected: boolean, isFocused: boolean, heading: number): object {
    return truckIcon(
      { heading, status: color, alert: alert === 'critical' ? '#c4162a' : alert === 'warning' ? '#a35200' : undefined, selected: isSelected },
      truckSizeForZoom(this.map.getZoom() ?? 5) * (isFocused ? 1.25 : 1)
    );
  }

  private drawRoutes(routes: DopRoute[], showRoutes: boolean, showStops: boolean, focusId: string | null): void {
    this.clearRoutes();
    if (!this.map || (!showRoutes && !showStops && !focusId)) return;

    this.zone.runOutsideAngular(() => {
      const seenFences = new Set<string>();

      for (const r of routes) {
        const isFocus = r.id === focusId;

        // When a route is selected/focused (focusId), ONLY draw that route to avoid clutter!
        // When no route is selected, draw all if showRoutes is enabled.
        const shouldDrawRoute = focusId ? isFocus : showRoutes;

        if (shouldDrawRoute) {
          const pathCoords = (r.path?.length ? r.path : r.stops).map(p => ({ lat: p.lat, lng: p.lng }));
          const routeColor = r.color || '#FFE600';
          const polyline = new google.maps.Polyline({
            path: pathCoords,
            geodesic: true,
            strokeColor: routeColor,
            strokeOpacity: isFocus ? 1.0 : 0.95,
            strokeWeight: isFocus ? 6.5 : 4.5,
            map: this.map,
            zIndex: isFocus ? 30 : 10,
          });
          this.polylines.push(polyline);
        }

        // Stops & Geofences:
        // When a route is focused, ALWAYS draw its stops & geofences so the user clearly sees origin, transit hubs, and destination!
        // When no route is focused, draw if showStops is enabled.
        const shouldDrawStops = focusId ? isFocus : showStops;
        if (shouldDrawStops) {
          for (const s of r.stops) {
            const stopColor = r.color || '#FFE600';
            const stopMarker = new google.maps.Marker({
              position: { lat: s.lat, lng: s.lng },
              map: this.map,
              title: `Stop: ${s.name}`,
              zIndex: isFocus ? 35 : 15,
              icon: {
                path: google.maps.SymbolPath.CIRCLE,
                scale: isFocus ? 6.5 : 5,
                fillColor: '#FFFFFF',
                fillOpacity: 1,
                strokeColor: stopColor,
                strokeWeight: isFocus ? 3 : 2.5,
              },
            });
            this.stopMarkers.push(stopMarker);

            // Geofence Circle Boundary around each post office stop
            const fenceKey = `${s.lat},${s.lng}`;
            if (!seenFences.has(fenceKey)) {
              seenFences.add(fenceKey);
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
                zIndex: isFocus ? 25 : 5,
              });
              this.geofenceCircles.push(circle);
            }
          }
        }
      }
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
    for (const entry of this.markers.values()) {
      this.stopGlide(entry);
      entry.marker?.setMap(null);
    }
    this.markers.clear();
  }

  private clearRoutes(): void {
    for (const p of this.polylines) p.setMap(null);
    for (const s of this.stopMarkers) s.setMap(null);
    for (const c of this.geofenceCircles) c.setMap(null);
    this.polylines = [];
    this.stopMarkers = [];
    this.geofenceCircles = [];
  }
}
