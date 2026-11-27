import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideAngularModule, RefreshCw } from 'lucide-angular';
import { map, switchMap } from 'rxjs';
import { DOP_STATUS_COLORS } from '../../../data/dop-palette';
import { DopFeed } from '../../../data/dop-feed';
import { loadable, Loadable } from '../../../data/dop-load';
import { ACK_WITHIN_MIN } from '../../../data/dop-incident-rules';
import { INCIDENT_LABEL, IncidentType, SlaSummary } from '../../../data/dop.models';
import { BadgeComponent, CardComponent, ChartComponent, ChartOption, EmptyStateComponent, KpiComponent } from '../../../ui';
import { fmtTime, leftText, spanText } from './shared/incident-ui';
import { LoadStateComponent } from './shared/load-state.component';

/** SLA: the contract scorecard (tender 9.3 D, 9.4, 13): acknowledged in time, solved in time, breaches and the penalty. */
@Component({
  selector: 'app-incident-sla',
  standalone: true,
  imports: [RouterLink, LucideAngularModule, BadgeComponent, CardComponent, ChartComponent, EmptyStateComponent, KpiComponent, LoadStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex items-center justify-between gap-3">
      <p class="text-sm text-ink-muted">Worked out for the last 4 weeks and this month.</p>
      <button type="button" class="btn btn-secondary" (click)="reload.set(reload() + 1)" aria-label="Refresh the SLA figures">
        <lucide-icon [img]="refreshIcon" class="h-4 w-4" aria-hidden="true"></lucide-icon> Refresh
      </button>
    </div>

    <inc-state [status]="state().status" [hasData]="!!state().data" [error]="state().error" title="The SLA figures could not be loaded" [rowCount]="6" (retry)="reload.set(reload() + 1)">
      @if (state().data; as d) {
        <div class="mt-4 space-y-4">
          <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <ui-kpi [label]="'Acknowledged in ' + ackMin + ' min'" [value]="ackPct()" [hint]="'Today: ' + d.today.acknowledgedInTime + ' of ' + d.today.alerts + ' alerts'" />
            <ui-kpi label="Incidents on target" [value]="onTargetPct()" [hint]="'This month: ' + (d.month.incidents - d.month.breaches) + ' of ' + d.month.incidents" />
            <ui-kpi label="Breaches this month" [value]="d.month.breaches" [hint]="'Penalty ' + d.month.penaltyPct + '% of the monthly fee (1% per breach)'" [tone]="d.month.breaches > 0 ? 'bad' : 'good'" />
            <ui-kpi label="Vendor tickets past target" [value]="d.vendorTicketsPastTarget" [hint]="d.vendorTicketsOpen + ' open tickets now'" [tone]="d.vendorTicketsPastTarget > 0 ? 'warn' : 'neutral'" />
          </div>

          <div class="grid gap-4 xl:grid-cols-2">
            <ui-card title="Weekly trend" subtitle="Share on target, and breaches per week">
              @if (d.weeks.length === 0) { <ui-empty title="No weeks to show" text="The weekly figures appear once there are incidents." /> }
              @else { <ui-chart [option]="weekChart()" height="260px" /> }
            </ui-card>
            <ui-card title="By incident type" subtitle="This month">
              @if (d.byType.length === 0) { <ui-empty title="No incidents this month" /> }
              @else { <ui-chart [option]="typeChart()" height="260px" /> }
            </ui-card>
          </div>

          <div class="grid gap-4 xl:grid-cols-2">
            <ui-card title="About to breach" subtitle="Open alerts and incidents close to their limit, or already late" [flush]="true">
              @if (d.atRisk.length === 0) {
                <ui-empty title="Nothing is close to a breach" text="Open items are all within their time." />
              } @else {
                <div class="ui-scroll max-h-[22rem] overflow-auto">
                  <table class="w-full min-w-[460px] text-left text-sm">
                    <thead class="sticky top-0 z-10 bg-surface"><tr class="border-b border-line-soft"><th scope="col" class="th-muted px-5 py-2.5">Item</th><th scope="col" class="th-muted px-3 py-2.5">Vehicle</th><th scope="col" class="th-muted px-3 py-2.5">What</th><th scope="col" class="th-muted px-3 py-2.5">Time</th></tr></thead>
                    <tbody>
                      @for (r of d.atRisk; track r.ref) {
                        <tr class="border-b border-line-soft">
                          <td class="px-5 py-2.5">
                            @if (r.kind === 'incident') { <a class="font-medium text-info underline" routerLink="/alerts/register" [queryParams]="{ incident: r.ref }">{{ r.ref }}</a> }
                            @else { <a class="font-medium text-info underline" routerLink="/alerts" [queryParams]="{ alert: r.ref, vehicle: r.regNo }">{{ r.ref }}</a> }
                          </td>
                          <td class="px-3 py-2.5">{{ r.regNo }}</td>
                          <td class="px-3 py-2.5 text-ink-2">{{ r.what }}</td>
                          <td class="px-3 py-2.5"><ui-badge [tone]="r.msLeft < 0 ? 'bad' : 'warn'">{{ leftText(r.msLeft) }}</ui-badge></td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </ui-card>

            <ui-card title="Latest breaches" subtitle="This month" [flush]="true">
              @if (d.breaches.length === 0) {
                <ui-empty title="No breaches this month" />
              } @else {
                <div class="ui-scroll max-h-[22rem] overflow-auto">
                  <table class="w-full min-w-[460px] text-left text-sm">
                    <thead class="sticky top-0 z-10 bg-surface"><tr class="border-b border-line-soft"><th scope="col" class="th-muted px-5 py-2.5">Incident</th><th scope="col" class="th-muted px-3 py-2.5">Vehicle</th><th scope="col" class="th-muted px-3 py-2.5">Type</th><th scope="col" class="th-muted px-3 py-2.5">Opened</th><th scope="col" class="th-muted px-3 py-2.5">Took</th></tr></thead>
                    <tbody>
                      @for (b of d.breaches; track b.code) {
                        <tr class="border-b border-line-soft">
                          <td class="px-5 py-2.5 font-medium">{{ b.code }}</td>
                          <td class="px-3 py-2.5">{{ b.regNo }}</td>
                          <td class="px-3 py-2.5 text-ink-2">{{ typeName(b.type) }}</td>
                          <td class="px-3 py-2.5 text-ink-2">{{ fmt(b.openedAt) }}</td>
                          <td class="px-3 py-2.5">{{ b.tookMs === null ? 'Still open' : span(0, b.tookMs) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </ui-card>
          </div>
        </div>
      }
    </inc-state>
  `,
})
export class IncidentSlaPage {
  private readonly feed = inject(DopFeed);
  protected readonly reload = signal(0);
  protected readonly ackMin = ACK_WITHIN_MIN;
  protected readonly refreshIcon = RefreshCw;
  protected readonly leftText = leftText;
  protected readonly fmt = fmtTime;
  protected readonly span = spanText;

  private last: SlaSummary | null = null;
  protected readonly state = toSignal(
    toObservable(this.reload).pipe(
      switchMap(() => loadable(this.feed.sla(), this.last)),
      map(l => {
        if (l.status === 'ready') this.last = l.data;
        return l;
      })
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<SlaSummary> }
  );

  protected readonly ackPct = computed(() => {
    const t = this.state().data?.today;
    return !t || t.alerts === 0 ? 'No alerts' : `${Math.round((t.acknowledgedInTime / t.alerts) * 100)}%`;
  });
  protected readonly onTargetPct = computed(() => {
    const m = this.state().data?.month;
    return !m || m.incidents === 0 ? 'No incidents' : `${Math.round(((m.incidents - m.breaches) / m.incidents) * 100)}%`;
  });

  protected typeName(t: string): string {
    return INCIDENT_LABEL[t as IncidentType] ?? t;
  }

  protected readonly weekChart = computed<ChartOption>(() => {
    const weeks = [...(this.state().data?.weeks ?? [])].reverse();
    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0 },
      grid: { left: 8, right: 8, top: 40, bottom: 8, containLabel: true },
      xAxis: { type: 'category', data: weeks.map(w => w.label) },
      yAxis: [
        { type: 'value', name: 'Breaches', minInterval: 1 },
        { type: 'value', name: '%', min: 0, max: 100, splitLine: { show: false } },
      ],
      series: [
        { name: 'Breaches', type: 'bar', data: weeks.map(w => w.breaches), itemStyle: { color: DOP_STATUS_COLORS.bad.solid }, barMaxWidth: 28 },
        { name: 'Acknowledged in 5 min', type: 'line', yAxisIndex: 1, data: weeks.map(w => w.ackPct), connectNulls: true, symbol: 'circle' },
        { name: 'Incidents on target', type: 'line', yAxisIndex: 1, data: weeks.map(w => w.inTimePct), connectNulls: true, symbol: 'circle' },
      ],
    };
  });

  protected readonly typeChart = computed<ChartOption>(() => {
    const rows = [...(this.state().data?.byType ?? [])].reverse();
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { top: 0 },
      grid: { left: 8, right: 16, top: 40, bottom: 8, containLabel: true },
      xAxis: { type: 'value', minInterval: 1 },
      yAxis: { type: 'category', data: rows.map(r => this.typeName(r.type)) },
      series: [
        { name: 'Incidents', type: 'bar', data: rows.map(r => r.incidents), barMaxWidth: 14 },
        { name: 'Late to acknowledge', type: 'bar', data: rows.map(r => r.late), itemStyle: { color: DOP_STATUS_COLORS.warn.solid }, barMaxWidth: 14 },
        { name: 'Breaches', type: 'bar', data: rows.map(r => r.breaches), itemStyle: { color: DOP_STATUS_COLORS.bad.solid }, barMaxWidth: 14 },
      ],
    };
  });
}
