// Declare google namespace for typescript without strict npm types package
declare const google: any;

import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, effect, ElementRef, inject, input, NgZone, output, signal, viewChild } from '@angular/core';

import { MapType, mapViewOptions } from './map-styles';

export type { MapType };

const MAX_SCRIPT_TRIES = 120;

/**
 * The map: Google Maps vector map with a Map / Satellite switch (cloud styled via DOP_VECTOR_MAP_ID). Give the parent a height.
 * When the map exists it emits the `google.maps.Map`: add your own markers, polylines and polygons.
 */
@Component({
  selector: 'ui-map',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'relative block h-full min-h-[280px] w-full' },
  template: `
    <div #host class="h-full w-full"></div>
    @if (!ready()) {
      <div class="absolute inset-0 flex items-center justify-center bg-canvas/80 text-sm font-medium text-ink-muted backdrop-blur-sm">
        {{ failed() ? 'The map could not be loaded. Check the connection and reload the page.' : 'Initializing Google Maps...' }}
      </div>
    }
    <div class="absolute left-3 top-3 z-10 flex items-center rounded-lg border border-line bg-canvas p-1 shadow-card" role="group" aria-label="Map style">
      <button type="button" (click)="mapType.set('roadmap')" [attr.aria-pressed]="mapType() === 'roadmap'"
        class="rounded-md px-2.5 py-1.5 text-xs font-bold transition-all"
        [class]="mapType() === 'roadmap' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'">Map</button>
      <button type="button" (click)="mapType.set('hybrid')" [attr.aria-pressed]="mapType() === 'hybrid'"
        class="rounded-md px-2.5 py-1.5 text-xs font-bold transition-all"
        [class]="mapType() === 'hybrid' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'">Satellite</button>
    </div>
  `,
})
export class MapComponent {
  readonly center = input<{ lat: number; lng: number }>({ lat: 22.6, lng: 78.9 });
  readonly zoom = input(5);
  /** Emits once, when the map is ready for your overlays. */
  readonly mapReady = output<any>();
  readonly map = signal<any>(null);
  protected readonly ready = signal(false);
  protected readonly failed = signal(false);
  protected readonly mapType = signal<MapType>('roadmap');

  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private readonly zone = inject(NgZone);
  private destroyed = false;
  private tries = 0;
  private activeMapType: MapType | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      const m = this.map();
      if (m && typeof google !== 'undefined') google.maps.event.clearInstanceListeners(m);
    });
    afterNextRender(() => this.init());

    effect(() => {
      const type = this.mapType();
      const m = this.map();
      if (!m || type === this.activeMapType) return;
      // mapId is fixed per map instance: rebuild at the same camera
      const c = m.getCenter();
      const center = c ? { lat: c.lat(), lng: c.lng() } : undefined;
      const zoom = m.getZoom?.();
      google.maps.event.clearInstanceListeners(m);
      setTimeout(() => this.init(center, zoom), 0);
    });
  }

  private init(center?: { lat: number; lng: number }, zoom?: number): void {
    if (this.destroyed) return;
    if (typeof google === 'undefined' || !google.maps) {
      if (++this.tries > MAX_SCRIPT_TRIES) return void this.failed.set(true); // about 30 s: the script is blocked or offline
      setTimeout(() => this.init(), 250); // the Google script is still loading
      return;
    }
    const type = this.mapType();
    this.activeMapType = type;
    // Created outside Angular so map mouse/zoom events do not trigger change detection.
    const m = this.zone.runOutsideAngular(
      () =>
        new google.maps.Map(this.host().nativeElement, {
          center: center ?? this.center(),
          zoom: zoom ?? this.zoom(),
          ...mapViewOptions(type),
          disableDefaultUI: true,
          zoomControl: true,
        })
    );
    this.map.set(m);
    this.ready.set(true);
    this.mapReady.emit(m);
  }
}
