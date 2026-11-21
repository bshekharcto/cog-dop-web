import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { combineLatest, map, switchMap } from 'rxjs';
import { ViolationDim, ViolationHeatmap } from '../../../data/dashboard.models';
import { DopFeed } from '../../../data/dop-feed';
import { Loadable, loadable } from '../../../data/dop-load';
import { DopScopeService } from '../../../data/dop-scope.service';
import { CardComponent, ChartComponent } from '../../../ui';
import { DashSegComponent, SegOption } from '../seg.component';
import { DashStateComponent } from '../state.component';
import { HeatCell, heatHeight, heatOption } from './heat-option';
import { DashHeatLegendComponent } from './heat-legend.component';

const TOP = 10;

/** Violation density by zone, vehicle or route against the violation types (tender 2.5 A.8(2)): where and what. */
@Component({
  selector: 'dash-violation-heatmap',
  standalone: true,
  imports: [CardComponent, ChartComponent, DashSegComponent, DashStateComponent, DashHeatLegendComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <ui-card title="Violation density" subtitle="Where and what. A zone is the hub a trip starts from (assumption). Highest total first.">
      <div actions class="flex flex-wrap gap-2">
        <dash-seg label="Rows" [options]="dimOpts" [(value)]="dim" />
        <dash-seg label="Period" [options]="dayOpts" [(value)]="days" />
      </div>
      <dash-state [status]="state().status" [hasData]="!!state().data" [empty]="total() === 0"
        emptyTitle="No violations in this period" emptyText="Try 30 days or another circle."
        errorTitle="The violation heat-map could not be loaded" [error]="state().error" (retry)="retry.set(retry() + 1)">
        @if (view(); as v) {
          <div class="overflow-x-auto px-3 pt-2">
            <div class="min-w-[720px]"><ui-chart [option]="v.option" [height]="v.height" /></div>
          </div>
          <div class="mt-2 flex flex-wrap items-center gap-3 px-5 pb-4">
            <div class="min-w-0 flex-1"><dash-heat-legend low="0" [high]="v.max + ' violations'" /></div>
            @if (total() > top) {
              <button type="button" class="btn btn-secondary" [attr.aria-pressed]="showAll()" (click)="showAll.set(!showAll())">{{ showAll() ? 'Show top ' + top : 'Show all ' + total() }}</button>
            }
          </div>
        }
      </dash-state>
    </ui-card>
  `,
})
export class ViolationHeatmapComponent {
  private readonly feed = inject(DopFeed);
  private readonly scope = inject(DopScopeService);
  protected readonly top = TOP;

  protected readonly dimOpts: SegOption<ViolationDim>[] = [
    { value: 'zone', label: 'Zone' },
    { value: 'vehicle', label: 'Vehicle' },
    { value: 'route', label: 'Route' },
  ];
  protected readonly dayOpts: SegOption<7 | 30>[] = [
    { value: 7, label: '7 days' },
    { value: 30, label: '30 days' },
  ];
  protected readonly dim = signal<ViolationDim>('route');
  protected readonly days = signal<7 | 30>(7);
  protected readonly showAll = signal(false);
  protected readonly retry = signal(0);
  private last: ViolationHeatmap | null = null;

  protected readonly state = toSignal(
    combineLatest([toObservable(this.dim), toObservable(this.days), this.scope.circle$, toObservable(this.retry)]).pipe(
      switchMap(([dim, days]) => loadable(this.feed.violationHeatmap({ dim, days }), this.last)),
      map(r => {
        if (r.data) this.last = r.data;
        return r;
      })
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<ViolationHeatmap> }
  );

  protected readonly total = computed(() => this.state().data?.rows.length ?? 0);

  protected readonly view = computed(() => {
    const m = this.state().data;
    if (!m || !m.rows.length) return null;
    const rows = this.showAll() ? m.rows : m.rows.slice(0, TOP);
    const max = Math.max(1, ...m.rows.flatMap(r => r.counts));
    const dim = this.dim();
    const cells: HeatCell[] = [];
    rows.forEach((r, y) => {
      r.counts.forEach((n, x) => cells.push({ x, y, value: n, tip: [r.key, `${m.types[x]}: ${n}`, `Total for this ${dim}: ${r.total}`] }));
      cells.push({ x: m.types.length, y, value: r.total, fixed: { bg: '#EEF1F6', fg: '#1C1F26' }, tip: [r.key, `Total violations: ${r.total}`] });
    });
    return {
      max,
      height: heatHeight(rows.length),
      option: heatOption({
        xs: [...m.types, 'Total'],
        ys: rows.map(r => r.key),
        cells,
        max,
        xLabelWidth: 84,
        fmt: c => (c.value === 0 ? '–' : String(c.value)),
      }),
    };
  });
}
