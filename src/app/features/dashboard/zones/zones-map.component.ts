// Declare google namespace for typescript without strict npm types package
declare const google: any;

import { TRUCK_STATUS_COLOR, truckIcon, truckSizeForZoom } from '../../../ui/truck-icon';
import { VehicleStatus } from '../../../data/dop.models';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { ZoneInfo } from '../../../data/dashboard.models';
import { MapComponent } from '../../../ui';
import { circleRing, ZONE_COLOR } from './zone-format';

type Pt = { lat: number; lng: number };

/**
 * Map of the zones: circles and polygons, vehicle dots and a highlighted zone. Zones are drawn here, not edited.
 */
@Component({
  selector: 'dash-zones-map',
  standalone: true,
  imports: [MapComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'relative block h-full' },
  template: `
    <ui-map [zoom]="4" (mapReady)="map.set($event)" />
  `,
})
export class ZonesMapComponent {
  readonly zones = input.required<ZoneInfo[]>();
  readonly vehicles = input.required<{ regNo: string; position: { lat: number; lng: number }; status: string; heading?: number }[]>();
  readonly selectedId = input<string | null>(null);
  readonly fitTrigger = input(0);
  readonly zoneClick = output<string>();

  protected readonly map = signal<any>(null);
  private zonePolygons = new Map<string, any>();
  private vehicleMarkers: any[] = [];
  private info: any = null;
  private fitted = false;
  private zoneIds = new Set<string>();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.clearZones();
      this.clearVehicles();
      this.info?.close();
      const m = this.map();
      if (m) google.maps.event.clearListeners(m, 'zoom_changed');
    });

    effect(() => {
      const m = this.map();
      if (!m) return;
      const zones = this.zones();
      // a different dataset (none of the drawn zones remain, e.g. another circle) must re-fit the map
      if (zones.length) {
        if (this.zoneIds.size && !zones.some(z => this.zoneIds.has(z.id))) this.fitted = false;
        this.zoneIds = new Set(zones.map(z => z.id));
      }
      this.clearZones();
      for (const z of zones) {
        const polygon = new google.maps.Polygon({
          map: m,
          paths: this.ring(z),
          strokeColor: ZONE_COLOR[z.type],
          strokeWeight: z.id === untracked(this.selectedId) ? 4 : 1.5,
          fillColor: ZONE_COLOR[z.type],
          fillOpacity: 0.2,
        });
        polygon.addListener('click', () => this.zoneClick.emit(z.id));
        this.zonePolygons.set(z.id, polygon);
      }
      if (!this.fitted && (zones.length || this.vehicles().length)) {
        this.fitBounds(m);
        this.fitted = true;
      }
    });

    effect(() => {
      const m = this.map();
      if (!m) return;
      const vehicles = this.vehicles();
      this.clearVehicles();
      this.info ??= new google.maps.InfoWindow();
      for (const v of vehicles) {
        const truck = { heading: v.heading ?? 0, status: TRUCK_STATUS_COLOR[v.status as VehicleStatus] ?? TRUCK_STATUS_COLOR.halted };
        const marker = new google.maps.Marker({
          map: m,
          position: v.position,
          title: `${v.regNo} (${v.status})`,
          icon: truckIcon(truck, truckSizeForZoom(m.getZoom() ?? 4, vehicles.length)),
          zIndex: 5,
        });
        marker.addListener('click', () => {
          this.info.setContent(`${v.regNo} (${v.status})`);
          this.info.open({ map: m, anchor: marker });
        });
        marker.set('truck', truck);
        this.vehicleMarkers.push(marker);
      }
      // Trucks shrink at national zoom and grow as you zoom in.
      google.maps.event.clearListeners(m, 'zoom_changed');
      m.addListener('zoom_changed', () => this.vehicleMarkers.forEach(mk => mk.setIcon(truckIcon(mk.get('truck'), truckSizeForZoom(m.getZoom(), vehicles.length)))));
      if (!this.fitted && (this.zones().length || vehicles.length)) {
        this.fitBounds(m);
        this.fitted = true;
      }
    });

    effect(() => {
      const m = this.map();
      if (!m) return;
      const id = this.selectedId();
      this.zonePolygons.forEach((polygon, zoneId) => polygon.setOptions({ strokeWeight: zoneId === id ? 4 : 1.5, zIndex: zoneId === id ? 2 : 1 }));
      const z = id ? this.zones().find(x => x.id === id) : undefined;
      if (z) {
        m.panTo({ lat: z.centre.lat, lng: z.centre.lng });
        m.setZoom(Math.max(m.getZoom(), 11));
      }
    });

    effect(() => {
      const trig = this.fitTrigger();
      const m = this.map();
      if (!m || trig <= 0) return;
      this.fitBounds(m);
    });
  }

  private fitBounds(m: any): void {
    const vehicles = this.vehicles();
    if (!this.zones().length && !vehicles.length) return;
    const b = new google.maps.LatLngBounds();
    this.zonePolygons.forEach(polygon => polygon.getPath().forEach((p: any) => b.extend(p)));
    for (const v of vehicles) b.extend(v.position);
    if (b.isEmpty()) return;
    m.fitBounds(b, 48);
    // a single zone would otherwise zoom in to street level
    google.maps.event.addListenerOnce(m, 'idle', () => m.getZoom() > 11 && m.setZoom(11));
  }

  /** The zone outline: its polygon, or a circle drawn as a ring (at least 600 m wide so it stays visible). */
  private ring(z: ZoneInfo): Pt[] {
    return z.polygon
      ? z.polygon.map(p => ({ lat: p.lat, lng: p.lng }))
      : circleRing(z.centre.lat, z.centre.lng, Math.max(z.radiusM ?? 0, 600)).map(([lng, lat]) => ({ lat, lng }));
  }

  private clearZones(): void {
    this.zonePolygons.forEach(polygon => {
      google.maps.event.clearInstanceListeners(polygon);
      polygon.setMap(null);
    });
    this.zonePolygons.clear();
  }

  private clearVehicles(): void {
    this.vehicleMarkers.forEach(marker => {
      google.maps.event.clearInstanceListeners(marker);
      marker.setMap(null);
    });
    this.vehicleMarkers = [];
  }
}
