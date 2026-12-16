import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { combineLatest, map, switchMap, tap } from 'rxjs';
import { ArrowRight, Flame, LucideAngularModule, Search, ShieldAlert, TriangleAlert, X } from 'lucide-angular';
import { ThemeService } from '../../../core/theme.service';
import { ViolationDim, ViolationHeatmap } from '../../../data/dashboard.models';
import { DopFeed } from '../../../data/dop-feed';
import { Loadable, loadable } from '../../../data/dop-load';
import { DopScopeService } from '../../../data/dop-scope.service';
import { periodLabel } from '../../../data/dop-format';
import { CardComponent, ChartComponent } from '../../../ui';
import { DashPeriodSelectComponent, periodPreset, PeriodSelection } from '../period-select.component';
import { DashSegComponent, SegOption } from '../seg.component';
import { DashStateComponent } from '../state.component';
import { HeatCell, heatHeight, heatOption } from './heat-option';
import { DashHeatLegendComponent } from './heat-legend.component';

const TOP = 10;

/** Violation density by zone, vehicle or route against the violation types (tender 2.5 A.8(2)): where and what. */
@Component({
  selector: 'dash-violation-heatmap',
  standalone: true,
  imports: [CardComponent, ChartComponent, DashPeriodSelectComponent, DashSegComponent, DashStateComponent, DashHeatLegendComponent, RouterLink, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <ui-card title="Violation density" subtitle="Where and what. Highest total first. Choose a cell or card to inspect alerts.">
      <div actions class="flex flex-wrap items-center gap-2">
        <dash-seg [compact]="true" label="Rows" [options]="dimOpts" [(value)]="dim" />
        <dash-period-select [defaultDays]="7" (periodChange)="period.set($event)" />
      </div>
      <dash-state [status]="state().status" [hasData]="!!state().data" [empty]="total() === 0"
        emptyTitle="No violations in this period" emptyText="Try 30 days or another circle."
        errorTitle="The violation heat-map could not be loaded" [error]="state().error" (retry)="reload()">
        @if (summary(); as s) {
          <!-- 3-Stat Executive Summary Strip (derived strictly from loaded ViolationHeatmap) -->
          <div class="grid grid-cols-1 gap-2.5 border-b border-line-soft px-4 py-3 sm:grid-cols-3">
            <button type="button" (click)="focusTopOffender()"
              class="group flex flex-col justify-between rounded-lg border border-line bg-canvas/60 px-3 py-2 text-left transition-all hover:border-red/40 hover:bg-red-wash/40">
              <span class="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>Top offender ({{ dim() }})</span>
                <lucide-icon [img]="icons.flame" class="h-3.5 w-3.5 text-red" aria-hidden="true" />
              </span>
              <span class="mt-1 truncate text-sm font-semibold text-ink group-hover:text-red">{{ s.topOffender.key }}</span>
              <span class="text-xs font-medium text-red tabular-nums">{{ s.topOffender.total }} violations · Click to inspect</span>
            </button>

            <div class="flex flex-col justify-between rounded-lg border border-line bg-canvas/60 px-3 py-2">
              <span class="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>Top violation type</span>
                <lucide-icon [img]="icons.alert" class="h-3.5 w-3.5 text-warn" aria-hidden="true" />
              </span>
              <span class="mt-1 truncate text-sm font-semibold text-ink">{{ s.topType.name }}</span>
              <span class="text-xs text-ink-2 tabular-nums">{{ s.topType.count }} incidents ({{ s.topType.share }}% of total)</span>
            </div>

            <div class="flex flex-col justify-between rounded-lg border border-line bg-canvas/60 px-3 py-2">
              <span class="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>Total violations</span>
                <lucide-icon [img]="icons.shield" class="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              </span>
              <span class="mt-1 text-lg font-bold leading-tight text-ink tabular-nums">{{ s.grandTotal }}</span>
              <span class="text-xs text-ink-2 tabular-nums">Across {{ s.entityCount }} {{ dim() }}s · {{ periodText() }}</span>
            </div>
          </div>

          <!-- Compact Filter Bar -->
          <div class="flex flex-wrap items-center gap-2 border-b border-line-soft bg-canvas/30 px-4 py-2.5">
            <div class="relative w-60 max-w-full">
              <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
              <input type="text" [value]="query()" (input)="onQuery($event)" [placeholder]="'Filter ' + dim() + 's...'"
                [attr.aria-label]="'Filter ' + dim() + 's in violation heat-map'"
                class="h-8 w-full rounded-lg border border-line bg-surface pl-8 pr-7 text-xs text-ink placeholder:text-ink-muted focus:border-red focus:outline-none focus:ring-2 focus:ring-red/20" />
              @if (query()) {
                <button type="button" (click)="query.set('')" aria-label="Clear filter"
                  class="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-muted hover:bg-line-soft hover:text-ink">
                  <lucide-icon [img]="icons.close" class="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              }
            </div>
            @if (filteredTotal() > top) {
              <button type="button" class="btn btn-secondary !h-8 px-3 text-xs" [attr.aria-pressed]="showAll()" (click)="showAll.set(!showAll())">
                {{ showAll() ? 'Show top ' + top : 'Show all ' + filteredTotal() }}
              </button>
            }
            <span class="ml-auto text-xs text-ink-muted tabular-nums">Showing {{ visibleRows().length }} of {{ total() }} {{ dim() }}s</span>
          </div>
        }

        <!-- Selected Cell Top Contextual Bar -->
        @if (picked(); as p) {
          <aside class="mx-4 mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-red/25 bg-red-wash/40 px-4 py-2.5 text-sm" aria-live="polite">
            <div class="min-w-0 flex-1">
              <span class="font-semibold text-ink">{{ p.key }}</span>
              <span class="mx-2 text-ink-muted">·</span>
              <span class="font-medium text-ink-2">{{ p.type }}</span>
              <span class="ml-3 text-xs font-medium text-ink-2 tabular-nums">
                <strong class="text-ink">{{ p.count }}</strong> violation{{ p.count === 1 ? '' : 's' }} (of {{ p.total }} total)
              </span>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <a routerLink="/alerts" [queryParams]="dim() === 'vehicle' ? { vehicle: p.key } : null" class="btn btn-primary !h-8 px-3 text-xs">
                Open alerts <lucide-icon [img]="icons.arrow" class="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a routerLink="/alerts/register" class="btn btn-secondary !h-8 px-3 text-xs">
                Incident register
              </a>
              <button type="button" class="btn btn-ghost !h-8 px-2.5 text-xs" (click)="picked.set(null)">
                Clear
              </button>
            </div>
          </aside>
        }

        @if (view(); as v) {
          <div class="overflow-x-auto px-3 pt-2">
            <div class="min-w-[740px]"><ui-chart [option]="v.option" [height]="v.height" (pointClick)="pick($event.value)" /></div>
          </div>
          <div class="mt-2 px-5 pb-4">
            <dash-heat-legend low="0" [high]="v.max + ' violations'" noneLabel="Zero" />
          </div>
        } @else if (total() > 0) {
          <div class="flex flex-col items-center justify-center gap-2 px-5 py-10 text-center">
            <p class="text-sm font-medium text-ink">No {{ dim() }}s match "{{ query() }}".</p>
            <button type="button" class="btn btn-secondary !h-8 px-3 text-xs" (click)="query.set('')">Clear filter</button>
          </div>
        }
      </dash-state>
    </ui-card>
  `,
})
export class ViolationHeatmapComponent {
  private readonly feed = inject(DopFeed);
  private readonly scope = inject(DopScopeService);
  private readonly theme = inject(ThemeService);
  protected readonly top = TOP;

  protected readonly icons = {
    arrow: ArrowRight,
    flame: Flame,
    alert: TriangleAlert,
    shield: ShieldAlert,
    search: Search,
    close: X,
  };

  protected readonly dimOpts: SegOption<ViolationDim>[] = [
    { value: 'zone', label: 'Zone' },
    { value: 'vehicle', label: 'Vehicle' },
    { value: 'route', label: 'Route' },
  ];
  protected readonly dim = signal<ViolationDim>('route');
  protected readonly period = signal<PeriodSelection>(periodPreset(7));
  protected readonly periodText = computed(() => {
    const p = this.period();
    if (p.custom) return periodLabel('custom', p.from, p.to);
    return p.days === 1 ? 'today' : `last ${p.days}d`;
  });
  protected readonly query = signal('');
  protected readonly showAll = signal(false);
  protected readonly retry = signal(0);
  protected readonly picked = signal<{ key: string; type: string; count: number; total: number } | null>(null);
  private last: ViolationHeatmap | null = null;

  protected readonly state = toSignal(
    combineLatest([toObservable(this.dim), toObservable(this.period), this.scope.circle$.pipe(tap(() => (this.last = null))), toObservable(this.retry)]).pipe(
      switchMap(([dim, p]) => {
        this.picked.set(null);
        return loadable(
          this.feed.violationHeatmap({
            dim,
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
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<ViolationHeatmap> }
  );

  protected readonly total = computed(() => this.state().data?.rows.length ?? 0);

  protected readonly summary = computed(() => {
    const m = this.state().data;
    if (!m || !m.rows.length) return null;
    const typeTotals = new Array<number>(m.types.length).fill(0);
    let grandTotal = 0;
    let topOffender = m.rows[0];
    for (const r of m.rows) {
      grandTotal += r.total;
      if (r.total > topOffender.total) topOffender = r;
      r.counts.forEach((n, i) => (typeTotals[i] += n));
    }
    let topTypeIdx = 0;
    typeTotals.forEach((c, i) => {
      if (c > typeTotals[topTypeIdx]) topTypeIdx = i;
    });
    const topTypeCount = typeTotals[topTypeIdx] ?? 0;
    return {
      topOffender,
      topType: {
        name: m.types[topTypeIdx] ?? 'Unknown',
        count: topTypeCount,
        share: grandTotal ? Math.round((topTypeCount / grandTotal) * 100) : 0,
      },
      grandTotal,
      entityCount: m.rows.length,
    };
  });

  protected readonly filteredRows = computed(() => {
    const rows = this.state().data?.rows ?? [];
    const q = this.query().trim().toLowerCase();
    return q ? rows.filter(r => r.key.toLowerCase().includes(q)) : rows;
  });

  protected readonly filteredTotal = computed(() => this.filteredRows().length);

  protected readonly visibleRows = computed(() => {
    const rows = this.filteredRows();
    return this.showAll() ? rows : rows.slice(0, TOP);
  });

  protected readonly view = computed(() => {
    const m = this.state().data;
    const rows = this.visibleRows();
    if (!m || !rows.length) return null;
    const dark = this.theme.isDark();
    const max = Math.max(1, ...m.rows.flatMap(r => r.counts));
    const dim = this.dim();
    const totalStyle = dark ? { bg: '#252C3B', fg: '#F1F5F9' } : { bg: '#EEF1F6', fg: '#1C1F26' };
    const cells: HeatCell[] = [];
    rows.forEach((r, y) => {
      r.counts.forEach((n, x) => cells.push({ x, y, value: n, tip: [r.key, `${m.types[x]}: ${n}`, `Total for this ${dim}: ${r.total}`] }));
      cells.push({ x: m.types.length, y, value: r.total, fixed: totalStyle, tip: [r.key, `Total violations: ${r.total}`] });
    });
    return {
      max,
      height: heatHeight(rows.length),
      option: heatOption({
        xs: [...m.types, 'Total'],
        ys: rows.map(r => r.key),
        cells,
        max,
        xLabelWidth: 88,
        yLabelWidth: 220,
        dark,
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

  protected focusTopOffender(): void {
    const m = this.state().data;
    const top = this.summary()?.topOffender;
    if (!m || !top) return;
    let maxIdx = 0;
    top.counts.forEach((n, i) => {
      if (n > (top.counts[maxIdx] ?? 0)) maxIdx = i;
    });
    this.picked.set({
      key: top.key,
      type: m.types[maxIdx] ?? 'All violations',
      count: top.counts[maxIdx] ?? top.total,
      total: top.total,
    });
  }

  protected pick(v: unknown): void {
    const m = this.state().data;
    if (!m || !Array.isArray(v)) return;
    const [x, y] = v as number[];
    const row = this.visibleRows()[y];
    if (!row) return;
    if (x === m.types.length) {
      this.picked.set({ key: row.key, type: 'All violation types', count: row.total, total: row.total });
      return;
    }
    const count = row.counts[x] ?? 0;
    this.picked.set({ key: row.key, type: m.types[x] ?? '', count, total: row.total });
  }
}
