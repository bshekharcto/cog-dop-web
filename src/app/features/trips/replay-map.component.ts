// Declare google namespace for typescript without strict npm types package
declare const google: any;

import { truckSvg } from '../../ui/truck-icon';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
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

const path = (pts: { lat: number; lng: number }[]) => pts.map(p => ({ lat: p.lat, lng: p.lng }));

/**
 * Replay map: the planned route (dashed), the part already driven, a marker for every stop and
 * event, and the vehicle at the playback position. The page decides where the vehicle is; this only
 * draws. Lines and the vehicle are made once; moving the vehicle only updates them in place.
 */
@Component({
  selector: 'app-replay-map',
  standalone: true,
  imports: [MapComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ui-map class="!min-h-0" [zoom]="5" (mapReady)="onReady($event)" />`,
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

  private readonly map = signal<any>(null);
  private plannedLine: any = null;
  private trailLine: any = null;
  private vehicle: any = null;
  private arrow: HTMLElement | null = null;
  private eventMarkers = new Map<string, any>();
  private fitted = false;
  private lastFocusN = -1;
  private trailSrc: TrackPoint[] | null = null;
  private trailCursor = -1;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.plannedLine?.setMap(null);
      this.trailLine?.setMap(null);
      this.clearEvents();
      this.vehicle?.setMap(null);
    });

    // fixed things: planned route, events, bounds
    effect(() => {
      const m = this.map();
      if (!m) return;
      const planned = this.planned();
      const pts = this.points();
      const events = this.events();
      this.plannedLine.setPath(path(planned));
      this.clearEvents();
      for (const e of events) {
        if (e.lat === null || e.lng === null) continue; // unknown position: listed on the page, never plotted
        const marker = new google.maps.Marker({ map: m, position: { lat: e.lat, lng: e.lng }, title: e.title, icon: this.eventIcon(e.type, false) });
        marker.addListener('click', () => this.eventClick.emit(e.id));
        this.eventMarkers.set(e.id, marker);
      }
      untracked(() => this.markSelected(this.selectedEventId())); // selection changes must not rebuild the markers
      if (!this.fitted && (planned.length || pts.length)) {
        const b = new google.maps.LatLngBounds();
        [...planned, ...pts].forEach(p => b.extend({ lat: p.lat, lng: p.lng }));
        m.fitBounds(b, 60);
        this.fitted = true;
      }
    });
    // the moving part: trail and vehicle
    effect(() => {
      const m = this.map();
      const pos = this.position();
      if (!m || !pos) return;
      const idx = this.index();
      this.extendTrail(this.points(), idx, pos);
      this.moveVehicle(m, pos);
      if (this.follow()) m.setCenter({ lat: pos.lat, lng: pos.lng });
    });
    effect(() => this.markSelected(this.selectedEventId()));
    effect(() => {
      const m = this.map();
      const f = this.focus();
      if (m && f && f.n !== this.lastFocusN) {
        this.lastFocusN = f.n;
        m.panTo({ lat: f.lat, lng: f.lng });
        m.setZoom(f.zoom);
      }
    });
  }

  protected onReady(m: any): void {
    // the map is rebuilt on Map/Satellite switch: drop overlays of the previous instance
    this.plannedLine?.setMap(null);
    this.trailLine?.setMap(null);
    this.vehicle?.setMap(null);
    this.vehicle = null;
    this.arrow = null;
    this.trailSrc = null;
    this.trailCursor = -1;
    this.plannedLine =new google.maps.Polyline({
      map: m,
      strokeOpacity: 0, // dashed: the line itself is invisible, a short dash is repeated along it
      icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: C.neutral.solid, scale: 3 }, offset: '0', repeat: '12px' }],
    });
    this.trailLine = new google.maps.Polyline({ map: m, strokeColor: '#A91D22', strokeWeight: 5, zIndex: 5 });
    this.map.set(m);
  }

  /**
   * The trail is an MVCArray: the driven points followed by one live element at the vehicle. Playing forward only
   * appends the new points; a seek backwards or a new track rebuilds it.
   */
  private extendTrail(pts: TrackPoint[], idx: number, pos: TrackPoint): void {
    const arr = this.trailLine.getPath();
    if (pts !== this.trailSrc || idx < this.trailCursor) {
      arr.clear();
      for (let i = 0; i <= idx; i++) arr.push(new google.maps.LatLng(pts[i].lat, pts[i].lng));
      this.trailSrc = pts;
    } else {
      if (arr.getLength() > 0) arr.pop(); // the old live element
      for (let i = this.trailCursor + 1; i <= idx; i++) arr.push(new google.maps.LatLng(pts[i].lat, pts[i].lng));
    }
    this.trailCursor = idx;
    arr.push(new google.maps.LatLng(pos.lat, pos.lng));
  }

  private eventIcon(type: TrackEventType, selected: boolean): object {
    return {
      path: google.maps.SymbolPath.CIRCLE,
      scale: selected ? 9 : 7,
      fillColor: EVENT_COLOR[type],
      fillOpacity: 1,
      strokeColor: selected ? '#1C1F26' : '#FFFFFF',
      strokeWeight: selected ? 3 : 2,
    };
  }

  private markSelected(id: string | null): void {
    for (const e of this.events()) {
      this.eventMarkers.get(e.id)?.setOptions({ icon: this.eventIcon(e.type, e.id === id), zIndex: e.id === id ? 10 : 1 });
    }
  }

  private clearEvents(): void {
    this.eventMarkers.forEach(marker => marker.setMap(null));
    this.eventMarkers.clear();
  }

  /** The vehicle is one marker created once; later calls only move and turn it. */
  private moveVehicle(m: any, pos: TrackPoint): void {
    if (!this.vehicle) {
      const el = document.createElement('div');
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', 'Vehicle position');
      el.style.cssText = 'position:absolute;transform:translate(-50%,-50%);width:44px;height:44px';
      el.innerHTML = truckSvg();
      this.arrow = el.firstElementChild as HTMLElement;
      // A DOM overlay, not AdvancedMarkerElement: that needs a cloud mapId, which would disable the Clean styles.
      const o = new google.maps.OverlayView();
      o.at = pos;
      o.onAdd = () => o.getPanes().overlayMouseTarget.appendChild(el);
      o.draw = () => {
        const px = o.getProjection()?.fromLatLngToDivPixel(new google.maps.LatLng(o.at.lat, o.at.lng));
        if (px) { el.style.left = px.x + 'px'; el.style.top = px.y + 'px'; }
      };
      o.onRemove = () => el.remove();
      o.setMap(m);
      this.vehicle = o;
    }
    this.vehicle.at = { lat: pos.lat, lng: pos.lng };
    this.vehicle.draw();
    if (this.arrow) this.arrow.style.transform = `rotate(${Math.round(pos.heading)}deg)`;
  }
}
