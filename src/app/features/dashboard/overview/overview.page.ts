import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, combineLatest, map, of, switchMap, take, tap } from 'rxjs';
import { ArrowRight, Clock, Fuel, LucideAngularModule, Radio, RefreshCw, Route, ShieldCheck, SlidersHorizontal, TriangleAlert, Truck } from 'lucide-angular';
import { ThemeService } from '../../../core/theme.service';
import { DashPeriod, KpiSet, WidgetId, WidgetLayout } from '../../../data/dashboard.models';
import { DopFeed } from '../../../data/dop-feed';
import { Loadable, loadable } from '../../../data/dop-load';
import { DopScopeService } from '../../../data/dop-scope.service';
import { DOP_CHART_COLORS } from '../../../data/dop-palette';
import { BadgeComponent, ChartComponent, EmptyStateComponent } from '../../../ui';
import { DashPeriodSelectComponent, PeriodPreset, PeriodSelection } from '../period-select.component';
import { DashCustomizeComponent, DashRankListComponent, DashRingComponent, DashWidgetComponent, RankRow } from './dash-parts';
import { alertColor, alertRingOption, TREND_COLORS, trendOption } from './overview-charts';
import { defaultLayout, loadLayout, saveLayout, WIDGETS } from './widgets';

interface AttentionItem {
  label: string;
  n: number;
  link: string;
  tone: 'good' | 'warn' | 'bad';
}

const FLEET_FRESH_MS = 30_000;
const TONE_TEXT ={ good: 'text-good', warn: 'text-warn', bad: 'text-bad' } as const;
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
    DecimalPipe,
    NgTemplateOutlet,
    LucideAngularModule,
    BadgeComponent,
    ChartComponent,
    EmptyStateComponent,
    DashPeriodSelectComponent,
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
  private readonly theme = inject(ThemeService);

  protected readonly meta = WIDGETS;
  protected readonly icons = {
    arrow: ArrowRight,
    fuel: Fuel,
    sliders: SlidersHorizontal,
    refresh: RefreshCw,
    truck: Truck,
    route: Route,
    clock: Clock,
    alert: TriangleAlert,
    radio: Radio,
    shield: ShieldCheck,
  };
  protected readonly tonText = TONE_TEXT;
  protected readonly tonDot = TONE_DOT;
  protected readonly tonWord = TONE_WORD;
  protected readonly accent = DOP_CHART_COLORS[0];
  protected readonly overviewPresets: PeriodPreset[] = [
    { days: 1, label: 'Today' },
    { days: 3, label: '3D' },
    { days: 7, label: '7D' },
    { days: 30, label: '30D' },
  ];

  protected readonly query = signal<{ period: DashPeriod; from?: string; to?: string }>({ period: '7d' });
  protected readonly customizing = signal(false);
  protected readonly layout = signal<WidgetLayout[]>(loadLayout());
  protected readonly visible = computed(() => this.layout().filter(w => !w.hidden));
  protected readonly customizableLayout = computed(() => this.layout().filter(w => w.id !== 'onTime' && w.id !== 'fleetUtilization'));
  protected readonly tier3Widgets = computed(() => this.visible().filter(w => w.id !== 'onTime' && w.id !== 'fleetUtilization'));
  protected readonly tier3ColumnWidgets = computed(() => this.tier3Widgets().filter(w => w.id !== 'maintenance'));
  protected readonly tier3Maintenance = computed(() => this.tier3Widgets().find(w => w.id === 'maintenance') ?? null);
  protected widgetMeta(id: WidgetId) { return this.meta[id]; }
  private readonly retry = signal(0);
  private last: KpiSet | null = null;
  /** Circle changes drop the previous circle's data so an error never shows it. */
  private readonly circle$ = this.scope.circle$.pipe(tap(() => (this.last = null)));

  protected readonly state = toSignal(
    combineLatest([toObservable(this.query), this.circle$, toObservable(this.retry)]).pipe(
      switchMap(([q]) => loadable(this.feed.kpis(q), this.last)),
      map(r => {
        if (r.data) this.last = r.data;
        return r;
      })
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<KpiSet> }
  );

  /** The few counts a controller acts on first, each linking to its screen. null = could not be read. */
  protected readonly attention = toSignal(
    combineLatest([this.scope.circle$, toObservable(this.retry)]).pipe(
      switchMap(([, n]) => {
        // visits and tab switches (retry 0) reuse a fresh cached fleet; the Refresh button always refetches
        const cached = n === 0 ? this.feed.freshFleet?.(FLEET_FRESH_MS) : null;
        return combineLatest([
          this.feed.trips({ state: 'all', routeId: 'all', q: '', page: 0, size: 1 }),
          this.feed.incidents({ tab: 'active', type: 'all', escalatedOnly: false, q: '', page: 0, size: 1 }),
          cached ? of(cached) : this.feed.fleetSnapshots$.pipe(take(1)),
        ]).pipe(
          map(([t, i, f]): AttentionItem[] => [
            { label: 'Alerts not acknowledged', n: f.alerts.open, link: '/alerts', tone: f.alerts.critical > 0 ? 'bad' : f.alerts.open > 0 ? 'warn' : 'good' },
            { label: 'Late trips', n: t.counts.late, link: '/trips/list', tone: t.counts.late > 0 ? 'warn' : 'good' },
            { label: 'Trips off route', n: t.counts.deviating, link: '/reports/route-deviation', tone: t.counts.deviating > 0 ? 'bad' : 'good' },
            { label: 'Devices offline', n: f.counts.offline, link: '/devices', tone: f.counts.offline > 0 ? 'bad' : 'good' },
            { label: 'Open incidents', n: i.counts.active, link: '/alerts/register', tone: i.counts.active > 0 ? 'warn' : 'good' },
          ]),
          catchError(() => of(null))
        );
      })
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
    const dark = this.theme.isDark();
    const maxDev = Math.max(1, ...k.deviations.byRoute.map(x => x.value));
    const maxStop = Math.max(1, ...k.stoppage.rows.map(x => x.totalMin));
    const alertTotal = Math.max(1, k.alerts.byType.reduce((s, x) => s + x.value, 0));
    return {
      fleetBar: [
        { label: 'On trip', n: f.onTrip, cls: 'bg-info' },
        { label: 'Off trip', n: Math.max(0, f.active - f.onTrip), cls: 'bg-ink-muted' },
        { label: 'Inactive', n: f.inactive, cls: 'bg-warn' },
      ].map(s => ({ ...s, pct: (s.n / total) * 100 })),
      onTime: trendOption(k.onTime.series, 'On time', '%', TREND_COLORS.onTime, 100, dark),
      delay: trendOption(k.delay.series, 'Average delay', ' min', TREND_COLORS.delay, undefined, dark),
      alertRing: alertRingOption(k.alerts.byType, dark),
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

  protected onPeriodChange(p: PeriodSelection): void {
    const preset = !p.custom ? ({ 1: 'today', 7: '7d', 30: '30d' } as Record<number, DashPeriod>)[p.days] : undefined;
    const next = preset ? { period: preset } : { period: 'custom' as const, from: p.from || undefined, to: p.to || undefined };
    const cur = this.query();
    // same effective query: no new emission, so no extra KPI call
    if (next.period !== cur.period || next.from !== cur.from || next.to !== cur.to) this.query.set(next);
  }

  protected reload(): void {
    this.feed.clearAnalyticsCache?.();
    this.retry.update(n => n + 1);
  }

  protected toggle(id: WidgetId): void {
    this.layout.update(l => l.map(w => (w.id === id ? { ...w, hidden: !w.hidden } : w)));
    saveLayout(this.layout());
  }

  protected move(e: { id: WidgetId; by: -1 | 1 }): void {
    const reorderable = this.layout()
      .filter(w => w.id !== 'onTime' && w.id !== 'fleetUtilization' && w.id !== 'maintenance')
      .map(w => w.id);
    const rIdx = reorderable.indexOf(e.id);
    const rTarget = rIdx + e.by;
    if (rIdx === -1 || rTarget < 0 || rTarget >= reorderable.length) return;
    const neighborId = reorderable[rTarget];
    const next = [...this.layout()];
    const i = next.findIndex(w => w.id === e.id);
    const j = next.findIndex(w => w.id === neighborId);
    if (i === -1 || j === -1) return;
    [next[i], next[j]] = [next[j], next[i]];
    this.layout.set(next);
    saveLayout(next);
  }

  protected reset(): void {
    this.layout.set(defaultLayout());
    saveLayout(null);
  }
}
