import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { combineLatest, map, switchMap } from 'rxjs';
import { ArrowRight, LucideAngularModule } from 'lucide-angular';
import { DelayHeatmap, HeatColumns } from '../../../data/dashboard.models';
import { DopFeed } from '../../../data/dop-feed';
import { Loadable, loadable } from '../../../data/dop-load';
import { DopScopeService } from '../../../data/dop-scope.service';
import { CardComponent, ChartComponent } from '../../../ui';
import { DashSegComponent, SegOption } from '../seg.component';
import { DashStateComponent } from '../state.component';
import { HeatCell, heatHeight, heatOption } from './heat-option';
import { DashHeatLegendComponent } from './heat-legend.component';

type Metric = 'late' | 'delay';

/** Delays by route against day or hour of the day (tender 2.5 A.5(3)): which routes and schedules run late most often. */
@Component({
  selector: 'dash-delay-heatmap',
  standalone: true,
  imports: [CardComponent, ChartComponent, DashSegComponent, DashStateComponent, DashHeatLegendComponent, RouterLink, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <ui-card title="Delays by route" [subtitle]="'Each cell is one route in one ' + (cols() === 'day' ? 'day' : 'hour of the day') + '. Choose a cell for the detail.'">
      <div actions class="flex flex-wrap gap-2">
        <dash-seg label="Columns" [options]="colOpts" [(value)]="cols" />
        <dash-seg label="Period" [options]="dayOpts" [(value)]="days" />
        <dash-seg label="Show" [options]="metricOpts" [(value)]="metric" />
      </div>
      <dash-state [status]="state().status" [hasData]="!!state().data" [empty]="rows().length === 0"
        emptyTitle="No trips in this period" emptyText="Try 30 days or another circle."
        errorTitle="The delay heat-map could not be loaded" [error]="state().error" (retry)="retry.set(retry() + 1)">
        @if (view(); as v) {
          <div class="overflow-x-auto px-3 pt-2">
            <div [style.min-width.px]="v.minWidth">
              <ui-chart [option]="v.option" [height]="v.height" (pointClick)="pick($event.value)" />
            </div>
          </div>
          <div class="mt-2 px-5 pb-4">
            <dash-heat-legend [low]="metric() === 'late' ? '0 % late' : '0 min'" [high]="metric() === 'late' ? '100 % late' : v.top + ' min'" noneLabel="No trips" />
          </div>
          @if (picked(); as p) {
            <aside class="mx-5 mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-canvas px-4 py-3 text-sm" aria-live="polite">
              <strong class="text-ink">{{ p.route }}, {{ p.column }}{{ cols() === 'hour' ? ':00' : '' }}</strong>
              <span class="text-ink-2">{{ p.trips }} trips, {{ p.late }} late, average delay {{ p.avg }} min</span>
              <a routerLink="/trips/list" class="ml-auto inline-flex items-center gap-1 font-medium text-red hover:underline">Open the trips <lucide-icon [img]="arrow" class="h-4 w-4" aria-hidden="true" /></a>
            </aside>
          }
        }
      </dash-state>
    </ui-card>
  `,
})
export class DelayHeatmapComponent {
  private readonly feed = inject(DopFeed);
  private readonly scope = inject(DopScopeService);
  protected readonly arrow = ArrowRight;

  protected readonly colOpts: SegOption<HeatColumns>[] = [
    { value: 'day', label: 'Days' },
    { value: 'hour', label: 'Hour of day' },
  ];
  protected readonly dayOpts: SegOption<14 | 30>[] = [
    { value: 14, label: '14 days' },
    { value: 30, label: '30 days' },
  ];
  protected readonly metricOpts: SegOption<Metric>[] = [
    { value: 'late', label: 'Late trips %' },
    { value: 'delay', label: 'Average delay (min)' },
  ];

  protected readonly cols = signal<HeatColumns>('day');
  protected readonly days = signal<14 | 30>(14);
  protected readonly metric = signal<Metric>('late');
  protected readonly retry = signal(0);
  protected readonly picked = signal<{ route: string; column: string; trips: number; late: number; avg: number } | null>(null);
  private last: DelayHeatmap | null = null;

  protected readonly state = toSignal(
    combineLatest([toObservable(this.cols), toObservable(this.days), this.scope.circle$, toObservable(this.retry)]).pipe(
      switchMap(([columns, days]) => {
        this.picked.set(null);
        return loadable(this.feed.delayHeatmap({ columns, days }), this.last);
      }),
      map(r => {
        if (r.data) this.last = r.data;
        return r;
      })
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<DelayHeatmap> }
  );

  protected readonly rows = computed(() => this.state().data?.rows.filter(r => r.cells.some(c => c.trips > 0)) ?? []);

  protected readonly view = computed(() => {
    const m = this.state().data;
    const rows = this.rows();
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
      minWidth: 200 + m.columns.length * (hour ? 34 : 40),
      option: heatOption({ xs: m.columns, ys: rows.map(r => r.routeName), cells, max: top, xLabelWidth: 36, fontSize: m.columns.length > 20 ? 11 : 12 }),
    };
  });

  protected pick(v: unknown): void {
    const m = this.state().data;
    if (!m || !Array.isArray(v)) return;
    const [x, y] = v as number[];
    const row = this.rows()[y];
    const c = row?.cells[x];
    if (!row || !c || !c.trips) return;
    this.picked.set({ route: row.routeName, column: m.columns[x], trips: c.trips, late: c.late, avg: c.avgDelayMin });
  }
}
