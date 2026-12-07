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
  viewChild,
} from '@angular/core';
import { DOP_STATUS_COLORS } from '../../data/dop-palette';
import { DopRoute, DopVehicle, VehicleStatus } from '../../data/dop.models';
import { ThemeService } from '../../core/theme.service';

export type AlertLevel = 'critical' | 'warning';

const STATUS_COLOR: Record<VehicleStatus, string> = {
  running: DOP_STATUS_COLORS.good.solid,  // #17744a
  idle: DOP_STATUS_COLORS.warn.solid,    // #a35200
  halted: DOP_STATUS_COLORS.info.solid,  // #1d57a8
  offline: DOP_STATUS_COLORS.bad.solid,  // #c4162a
};

interface MarkerEntry {
  marker: any;
  element: HTMLElement;
  /** Latest known position; always current, even while the marker itself is not repainted (fit-all and pan-to read it). */
  position: { lat: number; lng: number };
  /** What the marker last showed; compared with the vehicle so unchanged markers cost nothing. */
  rendered: { lat: number; lng: number; sig: string };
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
  private readonly theme = inject(ThemeService);

  readonly vehicles = input.required<DopVehicle[]>();
  readonly alerts = input<ReadonlyMap<string, AlertLevel>>(new Map());
  readonly selectedId = input<string | null>(null);
  readonly routes = input<DopRoute[]>([]);
  readonly showVehicles = input(true);
  readonly showRoutes = input(false);
  readonly showStops = input(false);
  readonly focusRouteId = input<string | null>(null);
  readonly isFocusedView = input(false);
  readonly mapType = input<'hybrid' | 'roadmap'>('hybrid');
  readonly fitKey = input('');
  readonly pollSeconds = input(15);
  readonly padRight = input(0);
  readonly vehicleSelect = output<string>();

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
      this.clearAllMarkers();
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
      this.lastFitKey = key;
      this.fitBounds();
    });

    // Pan to selected vehicle smoothly
    effect(() => {
      const id = this.selectedId();
      if (!this.mapReady() || !id || id === this.lastFocusedId) return;
      this.lastFocusedId = id;
      const entry = this.markers.get(id);
      if (entry && this.map) {
        this.map.panTo(entry.position);
        if (this.map.getZoom() < 13) this.map.setZoom(13);
      }
    });

    // Draw route paths & stops/geofences
    effect(() => {
      if (!this.mapReady()) return;
      this.drawRoutes(this.routes(), this.showRoutes(), this.showStops(), this.focusRouteId());
    });

    // Switch map type dynamically (hybrid <-> roadmap)
    effect(() => {
      const type = this.mapType();
      if (!this.mapReady() || !this.map) return;
      this.zone.runOutsideAngular(() => {
        this.map.setMapTypeId(type);
      });
    });

    // Adapt map styling dynamically when dark/light theme changes
    effect(() => {
      const isDark = this.theme.isDark();
      if (!this.mapReady() || !this.map) return;
      this.zone.runOutsideAngular(() => {
        this.map.setOptions({
          styles: isDark ? this.getDarkMapStyles() : this.getLightMapStyles(),
        });
      });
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

    const isDark = this.theme.isDark();
    const mapOptions: any = {
      center: { lat: 20.5937, lng: 78.9629 }, // Center of India
      zoom: 5,
      mapId: '62304de93ee45a67',
      mapTypeId: this.mapType(),
      disableDefaultUI: true, // Hide ALL Google default buttons completely!
      zoomControl: false,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false,
      styles: isDark ? this.getDarkMapStyles() : this.getLightMapStyles(),
    };

    this.zone.runOutsideAngular(() => {
      this.map = new google.maps.Map(this.mapContainer().nativeElement, mapOptions);
      // After every pan/zoom: remember what is visible and repaint markers that moved while off-screen.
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
   * Advanced Markers: only what changed is touched. A marker is moved when its position changed and
   * restyled when what it shows changed; markers outside the padded view keep their data position
   * current but are repainted on the next map idle.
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
        const rotate = v.status === 'running' ? v.heading : 0;
        const sig = `${v.regNo}|${v.status}|${rotate}|${alert ?? ''}|${isSelected}|${isFocused}${isFocused ? `|${v.speedKmph}` : ''}`;

        let entry = this.markers.get(v.id);
        if (!entry) {
          const newPos = { lat, lng };
          // Create marker DOM pin
          const el = this.createVehicleElement(v, color, alert, isSelected, isFocused);
          let marker: any;
          if (google.maps.marker && google.maps.marker.AdvancedMarkerElement) {
            marker = new google.maps.marker.AdvancedMarkerElement({
              map: this.map,
              position: newPos,
              content: el,
              title: `${v.regNo} (${v.status.toUpperCase()})`,
            });
          } else {
            // Fallback standard Google Maps Marker
            marker = new google.maps.Marker({
              map: this.map,
              position: newPos,
              title: `${v.regNo} (${v.status.toUpperCase()})`,
            });
          }

          el.addEventListener('click', (e) => {
            e.stopPropagation();
            this.zone.run(() => this.vehicleSelect.emit(v.id));
          });

          entry = { marker, element: el, position: newPos, rendered: { lat, lng, sig } };
          this.markers.set(v.id, entry);
          continue;
        }

        if (entry.position.lat !== lat || entry.position.lng !== lng) entry.position = { lat, lng };
        if (!isSelected && !this.inView(lat, lng)) continue;

        if (entry.rendered.lat !== lat || entry.rendered.lng !== lng) {
          entry.marker.position = entry.position;
          entry.rendered.lat = lat;
          entry.rendered.lng = lng;
        }
        if (entry.rendered.sig !== sig) {
          this.updateVehicleElement(entry.element, v, color, alert, isSelected, isFocused);
          entry.rendered.sig = sig;
        }
      }

      // Cleanup removed vehicles
      for (const [id, entry] of this.markers.entries()) {
        if (!activeIds.has(id)) {
          entry.marker.map = null;
          this.markers.delete(id);
        }
      }
    });
  }

  private createVehicleElement(v: DopVehicle, color: string, alert: AlertLevel | undefined, isSelected: boolean, isFocused: boolean): HTMLElement {
    const div = document.createElement('div');
    div.className = 'group relative flex cursor-pointer items-center justify-center transition-transform duration-300';
    div.style.willChange = 'transform';
    this.updateVehicleElement(div, v, color, alert, isSelected, isFocused);
    return div;
  }

  private updateVehicleElement(el: HTMLElement, v: DopVehicle, color: string, alert: AlertLevel | undefined, isSelected: boolean, isFocused: boolean): void {
    const rotate = v.status === 'running' ? v.heading : 0;
    const isAlert = !!alert;
    const alertPulseClass = alert === 'critical' ? 'animate-ping border-bad bg-bad/40' : alert === 'warning' ? 'animate-ping border-warn bg-warn/40' : '';
    const selRing = isSelected ? 'ring-2 ring-offset-2 ring-red-deep scale-[2.2] z-50' : 'z-20 hover:scale-130';

    if (isFocused) {
      // Highlighted, enlarged 16px marker for focused circle or route view
      el.innerHTML = `
        <div class="relative flex flex-col items-center justify-center ${selRing} transition-all duration-200" title="${v.regNo} · ${v.status.toUpperCase()} · ${v.speedKmph} km/h">
          ${isAlert ? `<div class="absolute -inset-1 rounded-full border ${alertPulseClass}"></div>` : ''}
          <div style="background-color:${color};width:16px;height:16px;border-radius:50%;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;">
            <svg style="transform:rotate(${rotate}deg);width:9px;height:9px;" viewBox="0 0 24 24" fill="white">
              <path d="M12 2L4 20l8-4 8 4z"/>
            </svg>
          </div>
          ${isSelected ? `<span class="mt-0.5 whitespace-nowrap rounded bg-surface/95 px-1 py-0.2 text-[9px] font-bold text-ink shadow-sm border border-line">${v.regNo}</span>` : ''}
        </div>
      `;
    } else {
      // Compact 10px dot marker for 300+ national asset fleet view — roads & stops underneath stay crystal clear!
      el.innerHTML = `
        <div class="relative flex items-center justify-center ${selRing} rounded-full transition-all duration-200" title="${v.regNo} · ${v.status}">
          ${isAlert ? `<div class="absolute -inset-[3px] rounded-full border ${alertPulseClass}"></div>` : ''}
          <div style="background-color:${color};width:10px;height:10px;border-radius:50%;border:1.5px solid rgba(255,255,255,0.9);box-shadow:0 1px 3px rgba(0,0,0,0.4);">
            <svg style="transform:rotate(${rotate}deg);display:block;width:6px;height:6px;margin:auto;margin-top:1px;" viewBox="0 0 24 24" fill="white">
              <path d="M12 2L4 20l8-4 8 4z"/>
            </svg>
          </div>
        </div>
      `;
    }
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

  private fitBounds(): void {
    if (!this.map) return;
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
        this.map.fitBounds(bounds, {
          top: 70,
          bottom: 50,
          left: 60,
          right: 60 + this.padRight(),
        });
      }
    });
  }

  private clearAllMarkers(): void {
    for (const entry of this.markers.values()) {
      if (entry.marker) entry.marker.map = null;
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

  private getLightMapStyles(): any[] {
    return [
      { featureType: 'poi', stylers: [{ visibility: 'off' }] },
      { featureType: 'transit', stylers: [{ visibility: 'simplified' }] },
      { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
      { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#c4c8d0' }] },
    ];
  }

  private getDarkMapStyles(): any[] {
    return [
      { elementType: 'geometry', stylers: [{ color: '#181b22' }] },
      { elementType: 'labels.text.stroke', stylers: [{ color: '#181b22' }] },
      { elementType: 'labels.text.fill', stylers: [{ color: '#8d96a5' }] },
      { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#252a35' }] },
      { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0f1218' }] },
      { featureType: 'poi', stylers: [{ visibility: 'off' }] },
    ];
  }
}
