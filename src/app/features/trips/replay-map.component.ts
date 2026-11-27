import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import type { FeatureCollection } from 'geojson';
import * as maplibregl from 'maplibre-gl';
import { DOP_STATUS_COLORS } from '../../data/dop-palette';
import { LatLng, TrackEvent, TrackEventType, TrackPoint } from '../../data/dop.models';
import { MapComponent } from '../../ui';

export interface MapFocus {
  lat: number;
  lng: number;
  zoom: number;
  /** Changes every time, so the same place can be focused twice. */
  n: number;
}

const C = DOP_STATUS_COLORS;
const EVENT_COLOR: Record<TrackEventType, string> = {
  stop: C.info.solid,
  halt: C.warn.solid,
  overspeed: C.bad.solid,
  harsh: C.warn.solid,
  deviation: C.neutral.solid,
  alert: C.bad.solid,
};

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const line = (coords: number[][]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: coords.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] : [],
});

/**
 * Replay map: the planned route (dashed), the part already driven, a marker for every stop and
 * event, and the vehicle at the playback position. The page decides where the vehicle is; this only
 * draws. Sources and layers are made once; moving the vehicle only updates data in place.
 */
@Component({
  selector: 'app-replay-map',
  standalone: true,
  imports: [MapComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ui-map class="!min-h-0" [controls]="true" [zoom]="5" (mapReady)="onReady($event)" />`,
  host: { class: 'block h-full w-full' },
})
export class ReplayMapComponent {
  readonly planned = input<LatLng[]>([]);
  readonly points = input<TrackPoint[]>([]);
  readonly events = input<TrackEvent[]>([]);
  readonly position = input<TrackPoint | null>(null);
  readonly index = input(0);
  readonly follow = input(true);
  readonly focus = input<MapFocus | null>(null);
  readonly selectedEventId = input<string | null>(null);
  readonly eventClick = output<string>();

  private readonly map = signal<maplibregl.Map | null>(null);
  private vehicle: maplibregl.Marker | null = null;
  private arrow: HTMLElement | null = null;
  private fitted = false;
  private lastFocusN = -1;

  constructor() {
    // fixed things: planned route, events, bounds
    effect(() => {
      const m = this.map();
      if (!m) return;
      const planned = this.planned();
      const pts = this.points();
      const events = this.events();
      this.setData(m, 'planned', line(planned.map(p => [p.lng, p.lat])));
      this.setData(m, 'events', {
        type: 'FeatureCollection',
        features: events.map(e => ({
          type: 'Feature',
          properties: { id: e.id, type: e.type, color: EVENT_COLOR[e.type], title: e.title },
          geometry: { type: 'Point', coordinates: [e.lng, e.lat] },
        })),
      });
      if (!this.fitted && (planned.length || pts.length)) {
        const b = new maplibregl.LngLatBounds();
        planned.forEach(p => b.extend([p.lng, p.lat]));
        pts.forEach(p => b.extend([p.lng, p.lat]));
        m.fitBounds(b, { padding: 60, animate: false });
        this.fitted = true;
      }
    });
    // the moving part: trail and vehicle
    effect(() => {
      const m = this.map();
      const pos = this.position();
      if (!m || !pos) return;
      const idx = this.index();
      const trail = this.points().slice(0, idx + 1).map(p => [p.lng, p.lat]);
      trail.push([pos.lng, pos.lat]);
      this.setData(m, 'trail', line(trail));
      this.ensureVehicle(m, pos);
      if (this.follow()) m.easeTo({ center: [pos.lng, pos.lat], duration: 0 });
    });
    effect(() => {
      const m = this.map();
      const id = this.selectedEventId();
      if (m?.getLayer('events-selected')) m.setFilter('events-selected', ['==', ['get', 'id'], id ?? '']);
    });
    effect(() => {
      const m = this.map();
      const f = this.focus();
      if (m && f && f.n !== this.lastFocusN) {
        this.lastFocusN = f.n;
        m.easeTo({ center: [f.lng, f.lat], zoom: f.zoom, duration: 500 });
      }
    });
  }

  protected onReady(m: maplibregl.Map): void {
    // ui-map rebuilds the map when the theme changes and fires this again: the old marker went with the old map, so make a new one (BUG-29).
    this.vehicle = null;
    this.arrow = null;
    m.addSource('planned', { type: 'geojson', data: EMPTY });
    m.addSource('trail', { type: 'geojson', data: EMPTY });
    m.addSource('events', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'planned', type: 'line', source: 'planned', paint: { 'line-color': C.neutral.solid, 'line-width': 3, 'line-dasharray': [2, 2] } });
    m.addLayer({ id: 'trail', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#A91D22', 'line-width': 5 } });
    m.addLayer({ id: 'events', type: 'circle', source: 'events', paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 } });
    m.addLayer({
      id: 'events-selected', type: 'circle', source: 'events', filter: ['==', ['get', 'id'], ''],
      paint: { 'circle-radius': 11, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#1C1F26', 'circle-stroke-width': 3 },
    });
    m.on('click', 'events', e => {
      const id = e.features?.[0]?.properties?.['id'];
      if (typeof id === 'string') this.eventClick.emit(id);
    });
    m.on('mouseenter', 'events', () => (m.getCanvas().style.cursor = 'pointer'));
    m.on('mouseleave', 'events', () => (m.getCanvas().style.cursor = ''));
    this.map.set(m);
  }

  private setData(m: maplibregl.Map, id: string, data: FeatureCollection): void {
    (m.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data);
  }

  /** The vehicle is one DOM marker created once; later calls only move and turn it. */
  private ensureVehicle(m: maplibregl.Map, pos: TrackPoint): void {
    if (!this.vehicle) {
      const el = document.createElement('div');
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', 'Vehicle position');
      el.style.cssText = 'width:30px;height:30px;border-radius:50%;background:#A91D22;border:3px solid #fff;box-shadow:0 2px 6px rgba(28,31,38,.45);display:grid;place-items:center';
      el.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" style="fill:#fff;transition:none"><path d="M12 2 L19 21 L12 17 L5 21 Z"/></svg>';
      this.arrow = el.firstElementChild as HTMLElement;
      this.vehicle = new maplibregl.Marker({ element: el }).setLngLat([pos.lng, pos.lat]).addTo(m);
    }
    this.vehicle.setLngLat([pos.lng, pos.lat]);
    if (this.arrow) this.arrow.style.transform = `rotate(${Math.round(pos.heading)}deg)`;
  }
}
