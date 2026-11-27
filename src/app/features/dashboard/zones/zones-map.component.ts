import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import type { FeatureCollection, Polygon } from 'geojson';
import * as maplibregl from 'maplibre-gl';
import { ZoneInfo } from '../../../data/dashboard.models';
import { DOP_STATUS_COLORS } from '../../../data/dop-palette';
import { MapComponent } from '../../../ui';
import { circleRing, ZONE_COLOR, ZONE_TYPE_LABEL } from './zone-format';

const ZONES = 'dash-zones';
const VEHICLES = 'dash-vehicles';
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/**
 * Map of the zones: circles and polygons, vehicle dots and a highlighted zone. The sources and layers
 * are added once; later changes only call setData. Zones are drawn here, not edited.
 */
@Component({
  selector: 'dash-zones-map',
  standalone: true,
  imports: [MapComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'relative block h-full' },
  template: `
    <ui-map [center]="[78.9, 22.6]" [zoom]="4" (mapReady)="onReady($event)" />
  `,
})
export class ZonesMapComponent {
  readonly zones = input.required<ZoneInfo[]>();
  readonly vehicles = input.required<{ regNo: string; position: { lat: number; lng: number }; status: string }[]>();
  readonly selectedId = input<string | null>(null);
  readonly fitTrigger = input(0);
  readonly zoneClick = output<string>();

  private readonly map = signal<maplibregl.Map | null>(null);
  private fitted = false;

  constructor() {
    effect(() => {
      const m = this.map();
      if (!m) return;
      const zones = this.zones();
      const vehicles = this.vehicles();
      (m.getSource(ZONES) as maplibregl.GeoJSONSource).setData(this.zoneCollection(zones));
      (m.getSource(VEHICLES) as maplibregl.GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: vehicles.map(v => ({
          type: 'Feature',
          properties: { regNo: v.regNo, status: v.status, color: v.status === 'offline' ? DOP_STATUS_COLORS.neutral.solid : DOP_STATUS_COLORS.info.solid },
          geometry: { type: 'Point', coordinates: [v.position.lng, v.position.lat] },
        })),
      });
      if (!this.fitted && (zones.length || vehicles.length)) {
        this.fitBounds(m, zones, vehicles, 0);
        this.fitted = true;
      }
    });

    effect(() => {
      const m = this.map();
      if (!m) return;
      const id = this.selectedId();
      const filter: maplibregl.FilterSpecification = ['==', ['get', 'id'], id ?? ''];
      m.setFilter(`${ZONES}-selected`, filter);
      const z = id ? this.zones().find(x => x.id === id) : undefined;
      if (z) m.flyTo({ center: [z.centre.lng, z.centre.lat], zoom: Math.max(m.getZoom(), 11), duration: 600 });
    });

    effect(() => {
      const trig = this.fitTrigger();
      const m = this.map();
      if (!m || trig <= 0) return;
      this.fitBounds(m, this.zones(), this.vehicles(), 450);
    });
  }

  private fitBounds(
    m: maplibregl.Map,
    zones: ZoneInfo[],
    vehicles: { position: { lat: number; lng: number } }[],
    duration: number
  ): void {
    if (!zones.length && !vehicles.length) return;
    const b = new maplibregl.LngLatBounds();
    for (const f of this.zoneCollection(zones).features) for (const p of (f.geometry as Polygon).coordinates[0]) b.extend(p as [number, number]);
    for (const v of vehicles) b.extend([v.position.lng, v.position.lat]);
    if (!b.isEmpty()) m.fitBounds(b, { padding: 48, maxZoom: 11, duration });
  }

  private zoneCollection(zones: ZoneInfo[]): FeatureCollection {
    return {
      type: 'FeatureCollection',
      features: zones.map(z => ({
        type: 'Feature',
        properties: { id: z.id, name: z.name, type: ZONE_TYPE_LABEL[z.type], color: ZONE_COLOR[z.type] },
        geometry: {
          type: 'Polygon',
          coordinates: [z.polygon ? [...z.polygon, z.polygon[0]].map(p => [p.lng, p.lat]) : circleRing(z.centre.lat, z.centre.lng, Math.max(z.radiusM ?? 0, 600))],
        },
      })),
    };
  }

  protected onReady(m: maplibregl.Map): void {
    m.addSource(ZONES, { type: 'geojson', data: EMPTY });
    m.addSource(VEHICLES, { type: 'geojson', data: EMPTY });
    m.addLayer({ id: `${ZONES}-fill`, type: 'fill', source: ZONES, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.2 } });
    m.addLayer({ id: `${ZONES}-line`, type: 'line', source: ZONES, paint: { 'line-color': ['get', 'color'], 'line-width': 1.5 } });
    m.addLayer({
      id: `${ZONES}-selected`,
      type: 'line',
      source: ZONES,
      filter: ['==', ['get', 'id'], ''],
      paint: { 'line-color': ['get', 'color'], 'line-width': 4 },
    });
    m.addLayer({
      id: VEHICLES,
      type: 'circle',
      source: VEHICLES,
      paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
    });

    m.on('click', `${ZONES}-fill`, e => {
      const id = e.features?.[0]?.properties?.['id'];
      if (typeof id === 'string') this.zoneClick.emit(id);
    });
    m.on('click', VEHICLES, e => {
      const f = e.features?.[0];
      if (!f || f.geometry.type !== 'Point') return;
      new maplibregl.Popup({ closeButton: false, offset: 10 })
        .setLngLat(f.geometry.coordinates as [number, number])
        .setText(`${f.properties?.['regNo']} (${f.properties?.['status']})`)
        .addTo(m);
    });
    for (const layer of [`${ZONES}-fill`, VEHICLES]) {
      m.on('mouseenter', layer, () => (m.getCanvas().style.cursor = 'pointer'));
      m.on('mouseleave', layer, () => (m.getCanvas().style.cursor = ''));
    }
    this.map.set(m);
  }
}
