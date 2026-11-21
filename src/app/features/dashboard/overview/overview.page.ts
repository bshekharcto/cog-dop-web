import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, combineLatest, map, of, switchMap, take } from 'rxjs';
import { Fuel, LucideAngularModule, RefreshCw, SlidersHorizontal } from 'lucide-angular';
import { DashPeriod, KpiSet, WidgetId, WidgetLayout } from '../../../data/dashboard.models';
import { DopFeed } from '../../../data/dop-feed';
import { Loadable, loadable } from '../../../data/dop-load';
import { DopScopeService } from '../../../data/dop-scope.service';
import { DOP_CHART_COLORS } from '../../../data/dop-palette';
import { BadgeComponent, ChartComponent, DateRange, DateRangeComponent, EmptyStateComponent } from '../../../ui';
import { DashCustomizeComponent, DashRankListComponent, DashRingComponent, DashWidgetComponent, RankRow } from './dash-parts';
import { alertColor, alertRingOption, TREND_COLORS, trendOption } from './overview-charts';
import { defaultLayout, loadLayout, saveLayout, WIDGETS } from './widgets';

interface AttentionItem {
  label: string;
  n: number;
  link: string;
  tone: 'good' | 'warn' | 'bad';
}

const TONE_TEXT = { good: 'text-good', warn: 'text-warn', bad: 'text-bad' } as const;
const TONE_DOT = { good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad' } as const;
const TONE_WORD = { good: 'Clear', warn: 'Watch', bad: 'Act' } as const;

/**
 * Dashboard, Overview (tender 2.5 A.1(2), 2.5 B and 2.5 E): the fleet summary, the things that need
 * attention now, and the mandatory KPI widgets for the chosen period. The server computes the
 * numbers; this screen only draws them. The user can show, hide and reorder the widgets (kept in
 * this browser).
 */
@Component({
  selector: 'app-dashboard-overview',
  standalone: true,
  imports: [
    RouterLink,
    LucideAngularModule,
    BadgeComponent,
    ChartComponent,
    EmptyStateComponent,
    DateRangeComponent,
    DashRingComponent,
    DashRankListComponent,
    DashWidgetComponent,
    DashCustomizeComponent,
  ],
  templateUrl: './overview.page.html',
  host: { class: 'block space-y-5' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OverviewPage {
  private readonly feed = inject(DopFeed);
  private readonly scope = inject(DopScopeService);

  protected readonly meta = WIDGETS;
  protected readonly icons = { fuel: Fuel, sliders: SlidersHorizontal, refresh: RefreshCw };
  protected readonly tonText = TONE_TEXT;
  protected readonly tonDot = TONE_DOT;
  protected readonly tonWord = TONE_WORD;
  protected readonly accent = DOP_CHART_COLORS[0];
  protected readonly periods: { id: DashPeriod; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: '7d', label: '7 days' },
    { id: '30d', label: '30 days' },
  ];

  protected readonly period = signal<DashPeriod>('7d');
  protected readonly dateRange = signal<DateRange>({ from: '', to: '' });
  protected readonly isCustom = computed(() => this.period() === 'custom');
  protected readonly customFrom = computed(() => this.dateRange().from);
  protected readonly customTo = computed(() => this.dateRange().to);
  protected readonly customizing = signal(false);
  protected readonly layout = signal<WidgetLayout[]>(loadLayout());
  protected readonly visible = computed(() => this.layout().filter(w => !w.hidden));
  private readonly retry = signal(0);
  private last: KpiSet | null = null;

  protected readonly state = toSignal(
    combineLatest([toObservable(this.period), toObservable(this.dateRange), this.scope.circle$, toObservable(this.retry)]).pipe(
      switchMap(([period, range]) =>
        loadable(
          this.feed.kpis({
            period,
            from: range.from || undefined,
            to: range.to || undefined,
          }),
          this.last
        )
      ),
      map(r => {
        if (r.data) this.last = r.data;
        return r;
      })
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<KpiSet> }
  );

  /** The few counts a controller acts on first, each linking to its screen. null = could not be read. */
  protected readonly attention = toSignal(
    this.scope.circle$.pipe(
      switchMap(() =>
        combineLatest([
          this.feed.trips({ state: 'all', routeId: 'all', q: '', page: 0, size: 1 }),
          this.feed.incidents({ tab: 'active', type: 'all', escalatedOnly: false, q: '', page: 0, size: 1 }),
          this.feed.fleet$.pipe(take(1)),
        ]).pipe(
          map(([t, i, f]): AttentionItem[] => [
            { label: 'Alerts not acknowledged', n: f.alerts.open, link: '/alerts', tone: f.alerts.critical > 0 ? 'bad' : f.alerts.open > 0 ? 'warn' : 'good' },
            { label: 'Late trips', n: t.counts.late, link: '/trips/list', tone: t.counts.late > 0 ? 'warn' : 'good' },
            { label: 'Trips off route', n: t.counts.deviating, link: '/reports/route-deviation', tone: t.counts.deviating > 0 ? 'bad' : 'good' },
            { label: 'Devices offline', n: f.counts.offline, link: '/devices', tone: f.counts.offline > 0 ? 'bad' : 'good' },
            { label: 'Open incidents', n: i.counts.active, link: '/alerts/register', tone: i.counts.active > 0 ? 'warn' : 'good' },
          ]),
          catchError(() => of(null))
        )
      )
    ),
    { initialValue: undefined }
  );

  protected readonly kpis = computed(() => this.state().data);

  /** Everything derived from the KPI set, computed once per load. */
  protected readonly view = computed(() => {
    const k = this.kpis();
    if (!k) return null;
    const f = k.fleet;
    const total = Math.max(1, f.total);
    const maxDev = Math.max(1, ...k.deviations.byRoute.map(x => x.value));
    const maxStop = Math.max(1, ...k.stoppage.rows.map(x => x.totalMin));
    const alertTotal = Math.max(1, k.alerts.byType.reduce((s, x) => s + x.value, 0));
    return {
      fleetBar: [
        { label: 'On trip', n: f.onTrip, cls: 'bg-info' },
        { label: 'Off trip', n: Math.max(0, f.active - f.onTrip), cls: 'bg-ink-muted' },
        { label: 'Inactive', n: f.inactive, cls: 'bg-warn' },
      ].map(s => ({ ...s, pct: (s.n / total) * 100 })),
      onTime: trendOption(k.onTime.series, 'On time', '%', TREND_COLORS.onTime, 100),
      delay: trendOption(k.delay.series, 'Average delay', ' min', TREND_COLORS.delay),
      alertRing: alertRingOption(k.alerts.byType),
      alertLegend: k.alerts.byType.map((x, i) => ({ ...x, color: alertColor(i), share: Math.round((x.value / alertTotal) * 100) })),
      deviations: k.deviations.byRoute.map<RankRow>(x => ({ label: x.label, pct: (x.value / maxDev) * 100, text: `${x.value} ${x.value === 1 ? 'trip' : 'trips'}`, bar: 'bg-bad' })),
      stoppage: k.stoppage.rows.map<RankRow>(x => ({ label: x.regNo, pct: (x.totalMin / maxStop) * 100, text: `${x.totalMin} min`, hint: `${x.stops} ${x.stops === 1 ? 'stop' : 'stops'}`, bar: 'bg-warn' })),
      uptime: k.deviceUptime.rows.map<RankRow>(x => ({
        label: x.regNo,
        pct: x.uptimePct,
        text: `${x.uptimePct}%`,
        hint: x.silentMin > 0 ? `Silent for ${x.silentMin} min` : 'Reporting',
        bar: x.uptimePct < k.deviceUptime.avgPct ? 'bg-warn' : 'bg-good',
      })),
      safety: k.safety.drivers.map<RankRow>(d => ({
        label: d.name,
        pct: d.score,
        text: `${d.score} / 100`,
        hint: `${d.speeding} over-speed, ${d.harsh} harsh braking, ${d.idlingMin} min idling`,
        bar: d.score < 60 ? 'bg-bad' : d.score < 80 ? 'bg-warn' : 'bg-good',
      })),
    };
  });

  protected setPeriod(p: DashPeriod): void {
    this.dateRange.set({ from: '', to: '' });
    this.period.set(p);
  }

  protected onDateRangeChange(r: DateRange): void {
    if (r.from && r.to) {
      this.dateRange.set(r);
      this.period.set('custom');
    } else {
      this.dateRange.set({ from: '', to: '' });
      this.period.set('7d');
    }
  }

  protected reload(): void {
    this.retry.update(n => n + 1);
  }

  protected toggle(id: WidgetId): void {
    this.layout.update(l => l.map(w => (w.id === id ? { ...w, hidden: !w.hidden } : w)));
    saveLayout(this.layout());
  }

  protected move(e: { index: number; by: -1 | 1 }): void {
    const j = e.index + e.by;
    const next = [...this.layout()];
    if (j < 0 || j >= next.length) return;
    [next[e.index], next[j]] = [next[j], next[e.index]];
    this.layout.set(next);
    saveLayout(next);
  }

  protected reset(): void {
    this.layout.set(defaultLayout());
    saveLayout(null);
  }
}
