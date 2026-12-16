import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { combineLatest, map, switchMap, tap } from 'rxjs';
import { ArrowRight, ArrowUpDown, Clock, Flame, LucideAngularModule, Route, Search, Truck, X } from 'lucide-angular';
import { ThemeService } from '../../../core/theme.service';
import { DelayHeatmap, HeatColumns } from '../../../data/dashboard.models';
import { DopFeed } from '../../../data/dop-feed';
import { Loadable, loadable } from '../../../data/dop-load';
import { DopScopeService } from '../../../data/dop-scope.service';
import { CardComponent, ChartComponent } from '../../../ui';
import { DashPeriodSelectComponent, periodPreset, PeriodSelection } from '../period-select.component';
import { DashSegComponent, SegOption } from '../seg.component';
import { DashStateComponent } from '../state.component';
import { HeatCell, heatHeight, heatOption } from './heat-option';
import { DashHeatLegendComponent } from './heat-legend.component';

type Metric = 'late' | 'delay';

/** Delays by route against day or hour of the day (tender 2.5 A.5(3)): which routes and schedules run late most often. */
@Component({
  selector: 'dash-delay-heatmap',
  standalone: true,
  imports: [CardComponent, ChartComponent, DashPeriodSelectComponent, DashSegComponent, DashStateComponent, DashHeatLegendComponent, RouterLink, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <ui-card title="Delays by route" [subtitle]="'Each cell is one route in one ' + (cols() === 'day' ? 'day' : 'hour of the day') + '. Choose a cell or summary card to inspect.'">
      <div actions class="flex flex-wrap items-center gap-2">
        <dash-seg [compact]="true" label="Columns" [options]="colOpts" [(value)]="cols" />
        <dash-period-select [defaultDays]="7" (periodChange)="period.set($event)" />
        <dash-seg [compact]="true" label="Show" [options]="metricOpts" [(value)]="metric" />
      </div>
      <dash-state [status]="state().status" [hasData]="!!state().data" [empty]="allRows().length === 0"
        emptyTitle="No trips in this period" emptyText="Try 30 days or another circle."
        errorTitle="The delay heat-map could not be loaded" [error]="state().error" (retry)="reload()">
        @if (summary(); as s) {
          <!-- 4-Stat Summary Strip (derived strictly from loaded matrix) -->
          <div class="grid grid-cols-2 gap-2.5 border-b border-line-soft px-4 py-3 sm:grid-cols-4">
            <button type="button" (click)="focusWorstRoute()"
              class="group flex flex-col justify-between rounded-lg border border-line bg-canvas/60 px-3 py-2 text-left transition-all hover:border-red/40 hover:bg-red-wash/40">
              <span class="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>Worst route</span>
                <lucide-icon [img]="icons.flame" class="h-3.5 w-3.5 text-red" aria-hidden="true" />
              </span>
              <span class="mt-1 truncate text-sm font-semibold text-ink group-hover:text-red">{{ s.worstRoute.name }}</span>
              <span class="text-xs font-medium text-red tabular-nums">{{ s.worstRoute.stat }} · Click to inspect</span>
            </button>

            <button type="button" (click)="focusPeakWindow()"
              class="group flex flex-col justify-between rounded-lg border border-line bg-canvas/60 px-3 py-2 text-left transition-all hover:border-warn/50 hover:bg-warn-wash/30">
              <span class="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>Peak delay window</span>
                <lucide-icon [img]="icons.clock" class="h-3.5 w-3.5 text-warn" aria-hidden="true" />
              </span>
              <span class="mt-1 truncate text-sm font-semibold text-ink tabular-nums">{{ s.peakWindow.label }}</span>
              <span class="text-xs font-medium text-ink-2 tabular-nums">{{ s.peakWindow.stat }} · Click to jump</span>
            </button>

            <div class="flex flex-col justify-between rounded-lg border border-line bg-canvas/60 px-3 py-2">
              <span class="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>Overall late rate</span>
                <lucide-icon [img]="icons.route" class="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              </span>
              <span class="mt-1 text-lg font-bold leading-tight text-ink tabular-nums">{{ s.latePct }}%</span>
              <span class="text-xs text-ink-2 tabular-nums">{{ s.totalLate }} of {{ s.totalTrips }} trips late</span>
            </div>

            <div class="flex flex-col justify-between rounded-lg border border-line bg-canvas/60 px-3 py-2">
              <span class="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>Trips analyzed</span>
                <lucide-icon [img]="icons.truck" class="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              </span>
              <span class="mt-1 text-lg font-bold leading-tight text-ink tabular-nums">{{ s.totalTrips }}</span>
              <span class="text-xs text-ink-2 tabular-nums">Across {{ s.routeCount }} active routes</span>
            </div>
          </div>

          <!-- 1-Click Filter & Sort Bar -->
          <div class="flex flex-wrap items-center gap-2 border-b border-line-soft bg-canvas/30 px-4 py-2.5">
            <div class="relative w-60 max-w-full">
              <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
              <input type="text" [value]="query()" (input)="onQuery($event)" placeholder="Filter routes..."
                aria-label="Filter routes in delay heat-map"
                class="h-8 w-full rounded-lg border border-line bg-surface pl-8 pr-7 text-xs text-ink placeholder:text-ink-muted focus:border-red focus:outline-none focus:ring-2 focus:ring-red/20" />
              @if (query()) {
                <button type="button" (click)="query.set('')" aria-label="Clear route filter"
                  class="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-muted hover:bg-line-soft hover:text-ink">
                  <lucide-icon [img]="icons.close" class="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              }
            </div>

            <button type="button" (click)="sortWorst.set(!sortWorst())" [attr.aria-pressed]="sortWorst()"
              class="btn !h-8 px-3 text-xs"
              [class.btn-primary]="sortWorst()" [class.btn-secondary]="!sortWorst()">
              <lucide-icon [img]="icons.sort" class="h-3.5 w-3.5" aria-hidden="true" />
              Worst routes first
            </button>

            <button type="button" (click)="hotspotsOnly.set(!hotspotsOnly())" [attr.aria-pressed]="hotspotsOnly()"
              class="btn !h-8 px-3 text-xs"
              [class.btn-primary]="hotspotsOnly()" [class.btn-secondary]="!hotspotsOnly()">
              <lucide-icon [img]="icons.flame" class="h-3.5 w-3.5" aria-hidden="true" />
              {{ metric() === 'late' ? 'Spikes ≥35%' : 'Delay ≥20m' }}
            </button>

            <span class="ml-auto text-xs text-ink-muted tabular-nums">Showing {{ displayRows().length }} of {{ allRows().length }} routes</span>
          </div>
        }

        <!-- Selected Cell Top Contextual Bar (Zero-scroll) -->
        @if (picked(); as p) {
          <aside class="mx-4 mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-red/25 bg-red-wash/40 px-4 py-2.5 text-sm" aria-live="polite">
            <div class="min-w-0 flex-1">
              <span class="font-semibold text-ink">{{ p.route }}</span>
              <span class="mx-2 text-ink-muted">·</span>
              <span class="font-medium text-ink-2">{{ p.column }}{{ cols() === 'hour' ? ':00' : '' }}</span>
              <span class="ml-3 inline-flex items-center gap-2 text-xs font-medium text-ink-2 tabular-nums">
                <span><strong class="text-ink">{{ p.late }}/{{ p.trips }}</strong> trips late ({{ p.latePct }}%)</span>
                <span>·</span>
                <span>Avg delay <strong class="text-ink">{{ p.avg }} min</strong></span>
              </span>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <a routerLink="/trips/list" class="btn btn-primary !h-8 px-3 text-xs">
                Open trips <lucide-icon [img]="icons.arrow" class="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a routerLink="/reports/route-deviation" class="btn btn-secondary !h-8 px-3 text-xs">
                Deviation report
              </a>
              <button type="button" class="btn btn-ghost !h-8 px-2.5 text-xs" (click)="picked.set(null)">
                Clear
              </button>
            </div>
          </aside>
        }

        @if (view(); as v) {
          <div class="overflow-x-auto px-3 pt-2">
            <div [style.min-width.px]="v.minWidth">
              <ui-chart [option]="v.option" [height]="v.height" (pointClick)="pick($event.value)" />
            </div>
          </div>
          <div class="mt-2 px-5 pb-4">
            <dash-heat-legend [low]="metric() === 'late' ? '0 % late' : '0 min'" [high]="metric() === 'late' ? '100 % late' : v.top + ' min'" noneLabel="No trips" />
          </div>
        } @else if (allRows().length > 0) {
          <div class="flex flex-col items-center justify-center gap-2 px-5 py-10 text-center">
            <p class="text-sm font-medium text-ink">No routes match your filter criteria.</p>
            <button type="button" class="btn btn-secondary !h-8 px-3 text-xs" (click)="resetFilters()">Reset filters</button>
          </div>
        }
      </dash-state>
    </ui-card>
  `,
})
export class DelayHeatmapComponent {
  private readonly feed = inject(DopFeed);
  private readonly scope = inject(DopScopeService);
  private readonly theme = inject(ThemeService);

  protected readonly icons = {
    arrow: ArrowRight,
    sort: ArrowUpDown,
    clock: Clock,
    flame: Flame,
    route: Route,
    search: Search,
    truck: Truck,
    close: X,
  };

  protected readonly colOpts: SegOption<HeatColumns>[] = [
    { value: 'day', label: 'Days' },
    { value: 'hour', label: 'Hour of day' },
  ];
  protected readonly metricOpts: SegOption<Metric>[] = [
    { value: 'late', label: 'Late trips %' },
    { value: 'delay', label: 'Average delay (min)' },
  ];

  protected readonly cols = signal<HeatColumns>('day');
  protected readonly period = signal<PeriodSelection>(periodPreset(7));
  protected readonly metric = signal<Metric>('late');
  protected readonly query = signal('');
  protected readonly sortWorst = signal(true);
  protected readonly hotspotsOnly = signal(false);
  protected readonly retry = signal(0);
  protected readonly picked = signal<{ route: string; column: string; trips: number; late: number; latePct: number; avg: number } | null>(null);
  private last: DelayHeatmap | null = null;

  protected readonly state = toSignal(
    combineLatest([toObservable(this.cols), toObservable(this.period), this.scope.circle$.pipe(tap(() => (this.last = null))), toObservable(this.retry)]).pipe(
      switchMap(([columns, p]) => {
        this.picked.set(null);
        return loadable(
          this.feed.delayHeatmap({
            columns,
            days: p.days,
            from: p.from,
            to: p.to,
          }),
          this.last
        );
      }),
      map(r => {
        if (r.data) this.last = r.data;
        return r;
      })
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<DelayHeatmap> }
  );

  protected readonly allRows = computed(() => this.state().data?.rows.filter(r => r.cells.some(c => c.trips > 0)) ?? []);

  protected readonly summary = computed(() => {
    const m = this.state().data;
    const rows = this.allRows();
    if (!m || !rows.length) return null;

    const metric = this.metric();
    const hour = this.cols() === 'hour';
    let totalTrips = 0;
    let totalLate = 0;
    const colTrips = new Array<number>(m.columns.length).fill(0);
    const colLate = new Array<number>(m.columns.length).fill(0);
    const colWeightedDelay = new Array<number>(m.columns.length).fill(0);

    let worstRoute = { name: rows[0].routeName, score: -1, stat: '', peakX: 0 };

    rows.forEach(r => {
      let rTrips = 0;
      let rLate = 0;
      let rWeightedDelay = 0;
      let bestCellX = 0;
      let bestCellVal = -1;

      r.cells.forEach((c, x) => {
        if (!c.trips) return;
        totalTrips += c.trips;
        totalLate += c.late;
        rTrips += c.trips;
        rLate += c.late;
        rWeightedDelay += c.avgDelayMin * c.trips;

        colTrips[x] += c.trips;
        colLate[x] += c.late;
        colWeightedDelay[x] += c.avgDelayMin * c.trips;

        const cellVal = metric === 'late' ? Math.round((c.late / c.trips) * 100) : c.avgDelayMin;
        if (cellVal > bestCellVal) {
          bestCellVal = cellVal;
          bestCellX = x;
        }
      });

      const rLatePct = rTrips ? Math.round((rLate / rTrips) * 100) : 0;
      const rAvgDelay = rTrips ? Math.round(rWeightedDelay / rTrips) : 0;
      const routeScore = metric === 'late' ? rLatePct : rAvgDelay;
      if (routeScore > worstRoute.score) {
        worstRoute = {
          name: r.routeName,
          score: routeScore,
          stat: metric === 'late' ? `${rLatePct}% late (${rLate}/${rTrips})` : `${rAvgDelay} min avg delay`,
          peakX: bestCellX,
        };
      }
    });

    let peakColIdx = 0;
    let peakColScore = -1;
    m.columns.forEach((_, x) => {
      if (!colTrips[x]) return;
      const score = metric === 'late' ? (colLate[x] / colTrips[x]) * 100 : colWeightedDelay[x] / colTrips[x];
      if (score > peakColScore) {
        peakColScore = score;
        peakColIdx = x;
      }
    });

    const peakTrips = colTrips[peakColIdx] || 0;
    const peakPct = peakTrips ? Math.round((colLate[peakColIdx] / peakTrips) * 100) : 0;
    const peakAvgDelay = peakTrips ? Math.round(colWeightedDelay[peakColIdx] / peakTrips) : 0;

    return {
      totalTrips,
      totalLate,
      latePct: totalTrips ? Math.round((totalLate / totalTrips) * 100) : 0,
      routeCount: rows.length,
      worstRoute,
      peakWindow: {
        colIdx: peakColIdx,
        label: `${m.columns[peakColIdx]}${hour ? ':00' : ''}`,
        stat: metric === 'late' ? `${peakPct}% late across ${peakTrips} trips` : `${peakAvgDelay} min avg (${peakTrips} trips)`,
      },
    };
  });

  protected readonly displayRows = computed(() => {
    const q = this.query().trim().toLowerCase();
    const metric = this.metric();
    const onlyHotspots = this.hotspotsOnly();
    const sortWorst = this.sortWorst();
    const thresh = metric === 'late' ? 35 : 20;

    let rows = this.allRows().filter(r => {
      if (q && !r.routeName.toLowerCase().includes(q)) return false;
      if (onlyHotspots) {
        return r.cells.some(c => c.trips > 0 && (metric === 'late' ? (c.late / c.trips) * 100 >= thresh : c.avgDelayMin >= thresh));
      }
      return true;
    });

    if (sortWorst) {
      const score = (r: DelayHeatmap['rows'][number]) => {
        let trips = 0;
        let late = 0;
        let wDelay = 0;
        for (const c of r.cells) {
          trips += c.trips;
          late += c.late;
          wDelay += c.avgDelayMin * c.trips;
        }
        return metric === 'late' ? (trips ? late / trips : 0) : trips ? wDelay / trips : 0;
      };
      rows = [...rows].sort((a, b) => score(b) - score(a));
    }
    return rows;
  });

  protected readonly view = computed(() => {
    const m = this.state().data;
    const rows = this.displayRows();
    if (!m || !rows.length) return null;
    const metric = this.metric();
    const hour = this.cols() === 'hour';
    const val = (late: number, trips: number, avg: number): number => (metric === 'late' ? Math.round((late / trips) * 100) : avg);
    const top = metric === 'late' ? 100 : Math.max(10, ...rows.flatMap(r => r.cells.filter(c => c.trips).map(c => c.avgDelayMin)));
    const cells: HeatCell[] = [];
    rows.forEach((r, y) =>
      r.cells.forEach((c, x) => {
        if (!c.trips) return;
        cells.push({
          x,
          y,
          value: val(c.late, c.trips, c.avgDelayMin),
          tip: [`${r.routeName}, ${m.columns[x]}${hour ? ':00' : ''}`, `${c.late} of ${c.trips} trips late`, `Average delay ${c.avgDelayMin} min`],
        });
      })
    );
    return {
      top,
      height: heatHeight(rows.length),
      minWidth: 260 + m.columns.length * (hour ? 38 : 44),
      option: heatOption({
        xs: m.columns,
        ys: rows.map(r => r.routeName),
        cells,
        max: top,
        xLabelWidth: 40,
        yLabelWidth: 248,
        fontSize: m.columns.length > 20 ? 10 : 11,
        fmt: c => (metric === 'late' ? `${c.value}%` : `${c.value}m`),
        dark: this.theme.isDark(),
      }),
    };
  });

  protected reload(): void {
    this.feed.clearAnalyticsCache?.();
    this.retry.update(n => n + 1);
  }

  protected onQuery(e: Event): void {
    this.query.set((e.target as HTMLInputElement).value);
  }

  protected resetFilters(): void {
    this.query.set('');
    this.hotspotsOnly.set(false);
  }

  protected focusWorstRoute(): void {
    const s = this.summary();
    const m = this.state().data;
    const row = this.allRows().find(r => r.routeName === s?.worstRoute.name);
    if (!s || !m || !row) return;
    const c = row.cells[s.worstRoute.peakX];
    if (c && c.trips) {
      this.picked.set({
        route: row.routeName,
        column: m.columns[s.worstRoute.peakX],
        trips: c.trips,
        late: c.late,
        latePct: Math.round((c.late / c.trips) * 100),
        avg: c.avgDelayMin,
      });
    }
  }

  protected focusPeakWindow(): void {
    const s = this.summary();
    const m = this.state().data;
    if (!s || !m) return;
    const x = s.peakWindow.colIdx;
    const metric = this.metric();
    let bestRow = this.allRows()[0];
    let bestScore = -1;
    for (const r of this.allRows()) {
      const c = r.cells[x];
      if (!c || !c.trips) continue;
      const sc = metric === 'late' ? c.late / c.trips : c.avgDelayMin;
      if (sc > bestScore) {
        bestScore = sc;
        bestRow = r;
      }
    }
    const cell = bestRow?.cells[x];
    if (bestRow && cell && cell.trips) {
      this.picked.set({
        route: bestRow.routeName,
        column: m.columns[x],
        trips: cell.trips,
        late: cell.late,
        latePct: Math.round((cell.late / cell.trips) * 100),
        avg: cell.avgDelayMin,
      });
    }
  }

  protected pick(v: unknown): void {
    const m = this.state().data;
    if (!m || !Array.isArray(v)) return;
    const [x, y] = v as number[];
    const row = this.displayRows()[y];
    const c = row?.cells[x];
    if (!row || !c || !c.trips) return;
    this.picked.set({
      route: row.routeName,
      column: m.columns[x],
      trips: c.trips,
      late: c.late,
      latePct: Math.round((c.late / c.trips) * 100),
      avg: c.avgDelayMin,
    });
  }
}
