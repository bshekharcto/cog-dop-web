import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, HostListener, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ArrowLeft, LucideAngularModule, TriangleAlert } from 'lucide-angular';
import { catchError, of, scan, switchMap } from 'rxjs';
import { DopFeed } from '../../data/dop-feed';
import { Loadable, loadable } from '../../data/dop-load';
import { delayText, delayTone } from '../../data/dop-format';
import { DOP_STATUS_COLORS } from '../../data/dop-palette';
import { dopSettings } from '../../data/dop-settings';
import { DopTrack, DopTrip, EVENT_LABEL, LatLng, TrackEvent, TrackEventType, TrackPoint } from '../../data/dop.models';
import { BadgeComponent, CardComponent, ChartComponent, ChartOption, EmptyStateComponent } from '../../ui';
import { ReplayControlsComponent, EVENT_COLOR_CLASS } from './replay-controls.component';
import { MapFocus, ReplayMapComponent } from './replay-map.component';
import { StopTimelineComponent } from './stop-timeline.component';
import { DELAY_BADGE, TRIP_STATE_TEXT } from './trip-ui';

const TICK_MS = 66;
const STEP_MS = 5 * 60_000;
const EARTH_KM = 6371;
const EVENT_TYPES: TrackEventType[] = ['stop', 'halt', 'overspeed', 'harsh', 'deviation', 'alert'];
const EVENT_GLYPH: Record<TrackEventType, string> = { stop: 'S', halt: 'H', overspeed: '!', harsh: 'B', deviation: 'D', alert: '!' };

const km = (a: LatLng, b: LatLng): number => {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
};

type Load = Loadable<DopTrack | null>;

/**
 * Trip replay: the trip played back on the map. Play, pause, step, change the speed, drag the time
 * bar, or pick an event to jump to it and zoom in.
 */
@Component({
  selector: 'app-replay-page',
  standalone: true,
  imports: [DatePipe, RouterLink, LucideAngularModule, BadgeComponent, CardComponent, ChartComponent, EmptyStateComponent, ReplayControlsComponent, ReplayMapComponent, StopTimelineComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <a routerLink="/trips/list" class="btn btn-secondary !h-9"><lucide-icon [img]="icons.back" class="h-4 w-4" aria-hidden="true"></lucide-icon> Trips</a>
        @if (trip(); as t) {
          <strong class="text-lg text-ink">{{ t.regNo }}</strong>
          <span class="text-sm text-ink-2">{{ t.routeName }} · {{ t.from }} → {{ t.to }}</span>
          <ui-badge [tone]="t.state === 'running' ? 'info' : 'neutral'">{{ stateText[t.state] }}</ui-badge>
          @if (t.state !== 'scheduled') { <ui-badge [tone]="delayTone(t)">{{ delayLabel(t) }}</ui-badge> }
          @if (t.deviationKm !== null) { <ui-badge tone="warn">Off route, up to {{ t.deviationKm }} km</ui-badge> }
        }
      </div>

      @if (state().status === 'error') {
        <div class="rounded-xl border border-line bg-surface shadow-card">
          <ui-empty title="The trip could not be loaded" [text]="state().error.startsWith('You do not have permission') ? state().error : 'The replay could not reach the data source. Check the connection and try again.'" [icon]="icons.alert">
            <button type="button" class="btn btn-primary" (click)="reload()">Try again</button>
          </ui-empty>
        </div>
      } @else if (state().status === 'loading' && !track()) {
        <div class="h-[34rem] animate-pulse rounded-xl bg-line-soft" aria-busy="true"></div>
      } @else if (!track() && noTelemetry()) {
        <div class="rounded-xl border border-line bg-surface shadow-card">
          <ui-empty title="No GPS telemetry available for this trip" text="The trip took place, but no GPS positions were recorded for it (the vehicle has no device, or the device did not report), so there is no movement to replay.">
            <a routerLink="/trips/list" class="btn btn-primary">Back to trips</a>
          </ui-empty>
        </div>
      } @else if (!track()) {
        <div class="rounded-xl border border-line bg-surface shadow-card">
          <ui-empty title="This trip has not started" [text]="'The vehicle has not left ' + (trip()?.from || 'its first stop') + ' yet, so there is no movement to replay. Come back once the trip has started.'">
            <a routerLink="/trips/list" class="btn btn-primary">Back to trips</a>
          </ui-empty>
        </div>
      } @else {
        <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <div class="space-y-4">
            <section class="overflow-hidden rounded-xl border border-line bg-surface shadow-card" aria-label="Trip map and controls">
              <div class="h-[26rem] lg:h-[30rem]">
                <app-replay-map [planned]="track()!.plannedPath" [points]="track()!.points" [events]="events()" [position]="position()" [index]="index()"
                  [follow]="follow()" [focus]="focus()" [selectedEventId]="selectedEventId()" (eventClick)="onMapEvent($event)" />
              </div>
              <app-replay-controls [start]="start()" [end]="end()" [playhead]="playhead()" [playing]="playing()" [events]="events()" [(speed)]="speed" [(follow)]="follow"
                (seek)="onSeek($event)" (step)="step($event)" (jump)="jump($event)" (toggle)="togglePlay()" />
            </section>

            <ui-card title="Speed" [subtitle]="(hasLimit ? 'Limit ' + limit + ' km/h. ' : '') + 'The line marks the replay time.'">
              <div class="relative">
                <ui-chart [option]="speedOption()" height="190px" (pointClick)="onChartClick($event)" />
                <div class="pointer-events-none absolute top-[14px] h-[calc(190px-14px-30px)] w-px bg-ink/70" [style.left]="'calc(44px + (100% - 60px) * ' + fraction() + ')'" aria-hidden="true"></div>
              </div>
            </ui-card>
          </div>

          <aside class="space-y-4" aria-label="Trip details">
            <ui-card [title]="'At ' + (playhead() | date: 'HH:mm')" [flush]="false">
              <dl class="grid grid-cols-2 gap-x-3 gap-y-3 text-sm">
                <div>
                  <dt class="text-ink-muted">Speed</dt>
                  <dd class="font-semibold text-ink">{{ position()!.speedKmph }} km/h @if (hasLimit && position()!.speedKmph > limit) { <ui-badge tone="bad">Over {{ limit }}</ui-badge> }</dd>
                </div>
                <div><dt class="text-ink-muted">Vehicle</dt><dd class="font-semibold text-ink">{{ position()!.speedKmph > 0 ? 'Moving' : 'Halted' }}</dd></div>
                <div><dt class="text-ink-muted">Driven so far</dt><dd class="font-semibold text-ink">{{ driven() }} km <span class="font-normal text-ink-muted">of {{ track()!.distanceKm }} km</span></dd></div>
                <div>
                  <dt class="text-ink-muted">Next stop</dt>
                  <dd class="font-semibold text-ink">{{ nextStop()?.name ?? 'None ahead' }} @if (nextStop(); as n) { <span class="block text-xs font-normal text-ink-muted">{{ n.at | date: 'HH:mm' }}</span> }</dd>
                </div>
              </dl>
            </ui-card>

            <ui-card title="Events on this trip" [flush]="true">
              <div class="flex flex-wrap gap-1.5 border-b border-line-soft px-4 py-3" role="group" aria-label="Show events of type">
                <button type="button" class="chip" [class.chip-on]="filter() === 'all'" [attr.aria-pressed]="filter() === 'all'" (click)="filter.set('all')">All {{ events().length }}</button>
                @for (t of eventTypes; track t) {
                  <button type="button" class="chip" [class.chip-on]="filter() === t" [attr.aria-pressed]="filter() === t" [disabled]="count(t) === 0" (click)="filter.set(t)">{{ labels[t] }} {{ count(t) }}</button>
                }
              </div>
              @if (filtered().length === 0) {
                <p class="px-4 py-6 text-center text-sm text-ink-muted">Nothing of this kind on this trip.</p>
              } @else {
                <ul class="max-h-80 divide-y divide-line-soft overflow-y-auto">
                  @for (e of filtered(); track e.id) {
                    <li>
                      <button type="button" class="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-line-soft" [class.bg-red-wash]="e.id === selectedEventId()" [attr.aria-current]="isNow(e) ? 'true' : null" (click)="goTo(e)">
                        <span class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" [class]="colorClass[e.type]" aria-hidden="true">{{ glyph[e.type] }}</span>
                        <span class="min-w-0 flex-1">
                          <span class="block text-sm font-medium text-ink">{{ e.title }}</span>
                          <span class="block text-xs text-ink-muted">{{ e.detail }}@if (e.lat === null || e.lng === null) { · position not recorded }</span>
                        </span>
                        <span class="shrink-0 text-right text-sm">
                          <strong class="block text-ink">{{ e.start | date: 'HH:mm' }}</strong>
                          @if (e.end > e.start) { <span class="block text-xs text-ink-muted">to {{ e.end | date: 'HH:mm' }}</span> }
                          @if (e.severity !== 'info') { <ui-badge [tone]="e.severity === 'critical' ? 'bad' : 'warn'">{{ e.severity === 'critical' ? 'Serious' : 'Check' }}</ui-badge> }
                        </span>
                      </button>
                    </li>
                  }
                </ul>
              }
              <p class="border-t border-line-soft px-4 py-2.5 text-xs text-ink-muted">Over-speed events are the over-speed alerts recorded for this trip. Halts and route deviations are worked out from the GPS positions. Events with no recorded position are listed but not shown on the map.</p>
            </ui-card>

            <ui-card title="Trip totals">
              <dl class="grid grid-cols-2 gap-x-3 gap-y-3 text-sm">
                <div><dt class="text-ink-muted">Distance</dt><dd class="font-semibold text-ink">{{ track()!.distanceKm }} km</dd></div>
                <div><dt class="text-ink-muted">Average speed</dt><dd class="font-semibold text-ink">{{ track()!.avgSpeedKmph }} km/h</dd></div>
                <div><dt class="text-ink-muted">Highest speed</dt><dd class="font-semibold text-ink">{{ track()!.maxSpeedKmph }} km/h</dd></div>
                <div><dt class="text-ink-muted">Moving / standing</dt><dd class="font-semibold text-ink">{{ track()!.movingMin }} / {{ track()!.haltMin }} min</dd></div>
              </dl>
            </ui-card>

            @if (trip(); as t) {
              <ui-card title="Stops" subtitle="Timetable and actual"><app-stop-timeline [trip]="t" /></ui-card>
            }
          </aside>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .chip { border-radius: 999px; border: 1px solid var(--line); padding: 2px 10px; font-size: 12px; font-weight: 500; color: var(--ink-2); background: var(--surface, #fff); }
      .chip:hover:not(:disabled) { background: var(--line-soft); }
      .chip:disabled { opacity: 0.45; cursor: default; }
      .chip-on { background: var(--ip-red-wash); border-color: var(--ip-red); color: var(--ip-red); }
    `,
  ],
})
export class ReplayPage {
  private readonly feed = inject(DopFeed);
  private readonly tripId = inject(ActivatedRoute).snapshot.paramMap.get('tripId') ?? '';
  private readonly destroyRef = inject(DestroyRef);
  private timer: ReturnType<typeof setInterval> | null = null;
  private focusSeq = 0;
  /** Distance driven up to each track point, km, scaled to the distance the server reports. */
  private cumKm: number[] = [];

  protected readonly icons = { back: ArrowLeft, alert: TriangleAlert };
  protected readonly stateText = TRIP_STATE_TEXT;
  protected readonly eventTypes = EVENT_TYPES;
  protected readonly labels = EVENT_LABEL;
  protected readonly glyph = EVENT_GLYPH;
  protected readonly colorClass = EVENT_COLOR_CLASS;
  protected readonly limit = dopSettings().speedLimitKmph;
  protected readonly hasLimit = Number.isFinite(this.limit) && this.limit > 0;

  private readonly bump = signal(0);
  protected readonly state = toSignal(
    toObservable(this.bump).pipe(
      switchMap(() => loadable(this.feed.track(this.tripId))),
      scan((_p: Load, r: Load): Load => r, { status: 'loading', data: null, error: '' } as Load)
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Load }
  );
  /** A track needs two points to be played. */
  protected readonly track = computed(() => {
    const t = this.state().data;
    return t && t.points.length >= 2 ? t : null;
  });

  /** The server says there are no positions, or the trip has begun (or ended) and still has fewer than two. */
  protected readonly noTelemetry = computed(() => {
    const d = this.state().data;
    if (this.track() || this.state().status !== 'ready') return false;
    return !!d?.noTelemetry || (this.trip() !== null && this.trip()!.state !== 'scheduled');
  });

  /** The trip as the list handed it over, else loaded by its id. */
  private readonly handed: DopTrip | null = (inject(Router).getCurrentNavigation()?.extras.state?.['trip'] ?? history.state?.['trip'] ?? null) as DopTrip | null;
  protected readonly trip = toSignal(this.handed ? of(this.handed) : this.feed.trip(this.tripId).pipe(catchError(() => of(null))), { initialValue: this.handed });

  protected readonly events = computed<TrackEvent[]>(() => [...(this.track()?.events ?? [])].sort((a, b) => a.start - b.start));
  protected readonly start = computed(() => this.track()?.points[0].t ?? 0);
  protected readonly end = computed(() => {
    const p = this.track()?.points;
    return p ? p[p.length - 1].t : 0;
  });

  protected readonly playhead = signal(0);
  protected readonly playing = signal(false);
  protected readonly speed = signal(120);
  protected readonly follow = signal(true);
  protected readonly filter = signal<TrackEventType | 'all'>('all');
  protected readonly selectedEventId = signal<string | null>(null);
  protected readonly focus = signal<MapFocus | null>(null);

  protected readonly filtered = computed(() => (this.filter() === 'all' ? this.events() : this.events().filter(e => e.type === this.filter())));
  protected readonly fraction = computed(() => (this.end() > this.start() ? (this.playhead() - this.start()) / (this.end() - this.start()) : 0));

  /** Where the vehicle is at the playback time, between two simplified track points. */
  private readonly located = computed(() => {
    const pts = this.track()?.points ?? [];
    if (pts.length === 0) return null;
    const t = this.playhead();
    let lo = 0;
    let hi = pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (pts[mid].t <= t) lo = mid;
      else hi = mid - 1;
    }
    const a = pts[lo];
    const nxt = Math.min(lo + 1, pts.length - 1);
    const b = pts[nxt];
    const f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    const position: TrackPoint = { t, lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, speedKmph: a.speedKmph, heading: a.heading };
    const cum = this.cumKm;
    return { index: lo, position, driven: Math.round(cum[lo] + (cum[nxt] - cum[lo]) * f) };
  });
  protected readonly position = computed(() => this.located()?.position ?? null);
  protected readonly index = computed(() => this.located()?.index ?? 0);
  protected readonly driven = computed(() => this.located()?.driven ?? 0);

  protected readonly nextStop = computed(() => {
    const t = this.trip();
    const now = this.playhead();
    if (t) {
      const s = t.stops.find(x => x.expectedArrival !== null && x.expectedArrival > now);
      return s ? { name: s.name, at: s.expectedArrival as number } : null;
    }
    const e = this.events().find(x => x.type === 'stop' && x.start > now);
    return e ? { name: e.title, at: e.start } : null;
  });

  protected readonly speedOption = computed<ChartOption>(() => {
    const pts = this.track()?.points ?? [];
    return {
      grid: { left: 44, right: 16, top: 14, bottom: 30, containLabel: false },
      legend: { show: false },
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${v} km/h` },
      xAxis: { type: 'time', min: this.start(), max: this.end(), axisLabel: { hideOverlap: true } },
      yAxis: { type: 'value', name: '', min: 0, axisLabel: { formatter: '{value}' }, splitLine: { lineStyle: { color: '#EEF0F4' } } },
      series: [
        {
          name: 'Speed', type: 'line', showSymbol: false, smooth: false, lineStyle: { width: 2 },
          areaStyle: { opacity: 0.08 },
          data: pts.map(p => [p.t, p.speedKmph]),
          markLine: !this.hasLimit ? undefined : { silent: true, symbol: 'none', label: { formatter: 'Limit', position: 'insideEndTop' }, lineStyle: { color: DOP_STATUS_COLORS.bad.solid, type: 'dashed' }, data: [{ yAxis: this.limit }] },
        },
      ],
    };
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.pause());
    // a new track: reset the playhead and the distances
    toObservable(this.track).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(track => {
      this.pause();
      if (!track) return;
      const pts = track.points;
      let run = 0;
      const raw = pts.map((p, i) => (run += i > 0 ? km(pts[i - 1], p) : 0));
      const scale = run > 0 ? track.distanceKm / run : 1;
      this.cumKm = raw.map(v => v * scale);
      this.playhead.set(pts[0].t);
    });
  }

  protected delayTone(t: DopTrip) {
    return DELAY_BADGE[delayTone(t.delayMin)];
  }
  protected delayLabel(t: DopTrip): string {
    return delayText(t.delayMin);
  }

  protected reload(): void {
    this.bump.update(n => n + 1);
  }

  // ---- playback -------------------------------------------------------------------------------

  protected togglePlay(): void {
    if (this.playing()) return this.pause();
    if (this.playhead() >= this.end()) this.seekTo(this.start());
    this.playing.set(true);
    this.timer = setInterval(() => {
      this.seekTo(this.playhead() + TICK_MS * this.speed());
      if (this.playhead() >= this.end()) this.pause();
    }, TICK_MS);
  }

  private pause(): void {
    this.playing.set(false);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private seekTo(ms: number): void {
    this.playhead.set(Math.min(this.end(), Math.max(this.start(), ms)));
  }

  protected onSeek(ms: number): void {
    this.selectedEventId.set(null);
    this.seekTo(ms);
  }

  protected step(dir: 1 | -1): void {
    this.seekTo(this.playhead() + dir * STEP_MS);
  }

  protected jump(dir: 1 | -1): void {
    const ev = this.events();
    const target = dir === 1 ? ev.find(e => e.start > this.playhead() + 1000) : [...ev].reverse().find(e => e.start < this.playhead() - 1000);
    if (target) this.goTo(target);
  }

  /** Jump to an event, pause, and zoom the map in on it. */
  protected goTo(e: TrackEvent): void {
    this.pause();
    this.follow.set(false);
    this.selectedEventId.set(e.id);
    this.seekTo(e.start);
    if (e.lat !== null && e.lng !== null) this.focus.set({ lat: e.lat, lng: e.lng, zoom: 13, n: ++this.focusSeq });
  }

  protected onMapEvent(id: string): void {
    const e = this.events().find(x => x.id === id);
    if (e) this.goTo(e);
  }

  protected onChartClick(p: { value: unknown }): void {
    if (Array.isArray(p.value) && typeof p.value[0] === 'number') this.onSeek(p.value[0]);
  }

  protected count(t: TrackEventType): number {
    return this.events().filter(e => e.type === t).length;
  }
  protected isNow(e: TrackEvent): boolean {
    return this.playhead() >= e.start && this.playhead() <= e.end;
  }

  @HostListener('document:keydown', ['$event'])
  protected onKey(ev: KeyboardEvent): void {
    const el = ev.target as HTMLElement | null;
    if (!this.track() || (el && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'A'].includes(el.tagName))) return;
    if (ev.key === ' ') {
      ev.preventDefault();
      this.togglePlay();
    } else if (ev.key === 'ArrowRight') this.step(1);
    else if (ev.key === 'ArrowLeft') this.step(-1);
  }
}
