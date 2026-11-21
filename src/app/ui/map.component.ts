import { afterNextRender, booleanAttribute, ChangeDetectionStrategy, Component, effect, ElementRef, inject, input, NgZone, OnDestroy, output, signal, untracked, viewChild } from '@angular/core';
import * as maplibregl from 'maplibre-gl';
import { ThemeService } from '../core/theme.service';

/** Free vector map styles from OpenFreeMap (no key, no fee). "positron" is a quiet grey base that lets data show. */
export const MAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  streets: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

// MapLibre 6 runs its tile work in a module worker. The two worker files are copied to /maplibre by angular.json.
maplibregl.setWorkerUrl(new URL('maplibre/maplibre-gl-worker.mjs', document.baseURI).href);

export const INDIA_CENTER: [number, number] = [78.9, 22.6];

/**
 * The map. Give the parent a height. When it is ready it emits the MapLibre map: add your own
 * GeoJSON sources and layers (WebGL, so hundreds of moving vehicles stay smooth). Update a
 * source's data in place with `source.setData(...)`; never remove and re-add layers per update.
 * When the theme changes the map is rebuilt with the matching tiles and `mapReady` fires again
 * with the new map, at the same position: add your layers again then.
 */
@Component({
  selector: 'ui-map',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block h-full min-h-[280px] w-full' },
  template: `<div #host class="h-full w-full"></div>`,
})
export class MapComponent implements OnDestroy {
  readonly center = input<[number, number]>(INDIA_CENTER);
  readonly zoom = input(4);
  readonly style = input<keyof typeof MAP_STYLES>('light');
  readonly controls = input(true, { transform: booleanAttribute });
  /** Emits once the style has loaded; safe to add sources and layers then. */
  readonly mapReady = output<maplibregl.Map>();
  readonly map = signal<maplibregl.Map | null>(null);

  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private readonly zone = inject(NgZone);
  private readonly theme = inject(ThemeService);
  private ro?: ResizeObserver;
  private started = false;
  private builtDark: boolean | null = null;

  constructor() {
    afterNextRender(() => {
      this.started = true;
      this.build();
    });
    // a new theme means new tiles
    effect(() => {
      const dark = this.theme.isDark();
      untracked(() => {
        if (this.started && dark !== this.builtDark) this.build();
      });
    });
  }

  private styleUrl(dark: boolean): string {
    return dark && this.style() === 'light' ? MAP_STYLES.dark : MAP_STYLES[this.style()];
  }

  private build(): void {
    const el = this.host().nativeElement;
    const old = this.map();
    const camera = old ? { center: old.getCenter().toArray() as [number, number], zoom: old.getZoom(), bearing: old.getBearing(), pitch: old.getPitch() } : null;
    this.ro?.disconnect();
    old?.remove();
    this.map.set(null);

    const dark = this.theme.isDark();
    this.builtDark = dark;
    // Created outside Angular so map mouse/zoom events do not trigger change detection.
    const m = this.zone.runOutsideAngular(
      () =>
        new maplibregl.Map({
          container: el,
          style: this.styleUrl(dark),
          center: camera?.center ?? this.center(),
          zoom: camera?.zoom ?? this.zoom(),
          bearing: camera?.bearing ?? 0,
          pitch: camera?.pitch ?? 0,
          attributionControl: { compact: true },
        })
    );
    if (this.controls()) {
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    }
    this.ro = new ResizeObserver(() => m.resize());
    this.ro.observe(el);
    m.on('load', () => {
      // back inside Angular once, so the signal and the output reach the page
      this.zone.run(() => {
        this.map.set(m);
        this.mapReady.emit(m);
      });
    });
  }

  ngOnDestroy(): void {
    this.ro?.disconnect();
    this.map()?.remove();
  }
}
