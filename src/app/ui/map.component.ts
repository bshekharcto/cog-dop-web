// Declare google namespace for typescript without strict npm types package
declare const google: any;

import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, effect, ElementRef, inject, input, NgZone, output, signal, viewChild } from '@angular/core';

import { MapType, mapViewOptions } from './map-styles';

export type { MapType };

/**
 * The map: Google Maps with Map / Satellite and Clean / Detailed switches (no cloud mapId, so `styles` apply live). Give the parent a height.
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
        Initializing Google Maps...
      </div>
    }
    <div class="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
    <div class="flex items-center rounded-lg border border-line bg-canvas p-1 shadow-card" role="group" aria-label="Map style">
      <button type="button" (click)="mapType.set('roadmap')" [attr.aria-pressed]="mapType() === 'roadmap'"
        class="rounded-md px-2.5 py-1.5 text-xs font-bold transition-all"
        [class]="mapType() === 'roadmap' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'">Map</button>
      <button type="button" (click)="mapType.set('hybrid')" [attr.aria-pressed]="mapType() === 'hybrid'"
        class="rounded-md px-2.5 py-1.5 text-xs font-bold transition-all"
        [class]="mapType() === 'hybrid' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'">Satellite</button>
    </div>
    <div class="flex items-center rounded-lg border border-line bg-canvas p-1 shadow-card" role="group" aria-label="Map detail">
      <button type="button" (click)="clean.set(true)" [attr.aria-pressed]="clean()"
        class="rounded-md px-2.5 py-1.5 text-xs font-bold transition-all"
        [class]="clean() ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'">Clean</button>
      <button type="button" (click)="clean.set(false)" [attr.aria-pressed]="!clean()"
        class="rounded-md px-2.5 py-1.5 text-xs font-bold transition-all"
        [class]="!clean() ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'">Detailed</button>
    </div>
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
  protected readonly mapType = signal<MapType>('roadmap');
  protected readonly clean = signal(true);

  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private readonly zone = inject(NgZone);
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    afterNextRender(() => this.init());

    effect(() => {
      const view = mapViewOptions(this.mapType(), this.clean());
      const m = this.map();
      if (m) this.zone.runOutsideAngular(() => m.setOptions(view));
    });
  }

  private init(): void {
    if (this.destroyed) return;
    if (typeof google === 'undefined' || !google.maps) {
      setTimeout(() => this.init(), 250); // the Google script is still loading
      return;
    }
    // Created outside Angular so map mouse/zoom events do not trigger change detection.
    const m = this.zone.runOutsideAngular(
      () =>
        new google.maps.Map(this.host().nativeElement, {
          center: this.center(),
          zoom: this.zoom(),
          ...mapViewOptions(this.mapType(), this.clean()),
          disableDefaultUI: true,
          zoomControl: true,
        })
    );
    this.map.set(m);
    this.ready.set(true);
    this.mapReady.emit(m);
  }
}
