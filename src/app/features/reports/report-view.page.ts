import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of, switchMap, take } from 'rxjs';
import { ArrowLeft, CircleAlert, LucideAngularModule, RotateCw } from 'lucide-angular';
import { DopFeed } from '../../data/dop-feed';
import { Loadable, loadable } from '../../data/dop-load';
import { DopScopeService } from '../../data/dop-scope.service';
import { ReportResult, dateTimeText, reportById, zoneNames } from '../../data/report-defs';
import { CardComponent, DateRange, DateRangeComponent, EmptyStateComponent, Opt, SelectComponent, ToastService } from '../../ui';
import { DownloadKind, DownloadMenuComponent, ReportBodyComponent } from './report-parts';
import { FileContext, downloadCsv, downloadExcel, downloadPdf } from './report-file';
import { lastDays, periodText } from './report-util';

const PERIODS: Opt[] = [
  { value: '1', label: 'Today' },
  { value: '7', label: 'Last 7 days' },
  { value: '14', label: 'Last 14 days' },
  { value: '30', label: 'Last 30 days' },
];

/**
 * One report, for all 19 reports: a header line (title, Download), the filters, then key figures,
 * chart and table. The Archive opens a past period here with ?from=...&to=... (epoch ms).
 */
@Component({
  selector: 'app-report-view',
  standalone: true,
  imports: [RouterLink, LucideAngularModule, CardComponent, DateRangeComponent, EmptyStateComponent, SelectComponent, DownloadMenuComponent, ReportBodyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      @if (def(); as d) {
        <div class="space-y-3">
          <div class="flex items-center gap-3">
            <a routerLink="/reports" class="rounded-lg p-1.5 text-ink-muted hover:bg-line-soft hover:text-ink" aria-label="Back to all reports">
              <lucide-icon [img]="icons.back" class="h-5 w-5"></lucide-icon>
            </a>
            <h2 class="min-w-0 flex-1 truncate text-lg font-semibold text-ink">{{ d.title }}</h2>
            <app-download-menu [disabled]="!canDownload()" (chosen)="download($event)" />
          </div>
          <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
            @if (circleOptions().length > 1) {
              <ui-select class="w-44" label="Circle" placeholder="All circles" [clearable]="true" [options]="circleOptions()" [value]="circle()" (valueChange)="setCircle($event)" />
            }
            <ui-select class="w-56" label="Route" placeholder="All routes" [clearable]="true" [options]="routeOptions()" [value]="routeId()" (valueChange)="routeId.set($event)" />
            <ui-select class="w-44" label="Vehicle" placeholder="All vehicles" [clearable]="true" [options]="vehicleOptions()" [value]="regNo()" (valueChange)="regNo.set($event)" />
            <ui-select class="w-48" label="Zone or hub" placeholder="All zones" [clearable]="true" [options]="zoneOptions()" [value]="zone()" (valueChange)="zone.set($event)" />
            @if (archive(); as a) {
              <span class="inline-flex h-10 items-center gap-2 rounded-lg bg-gold-wash px-3 text-sm text-gold-ink">
                Archive: {{ a.text }}
                <a routerLink="." class="font-medium underline">Back to current</a>
              </span>
            } @else {
              <ui-date-range class="w-60 max-w-full" label="Date range" [from]="customFrom()" [to]="customTo()" (rangeChange)="setCustomRange($event)" placeholder="Select dates..." />
            }
          </div>
          <p class="mb-3 text-sm text-ink-muted">
            @if (asOf()) { Data complete as of {{ asOfText() }} · } {{ periodLabel() }}@if (filterLines().length) { · {{ filterLines().join(', ') }} }
          </p>
        </div>

        @if (state().data; as res) {
          <app-report-body [result]="res" [busy]="state().status === 'loading'" />
          @if (state().status === 'error') {
            <p class="rounded-lg border border-bad/30 bg-bad-wash px-3 py-2 text-sm text-bad" role="alert">
              The report could not be refreshed, the figures above are from the last good load.
              <button type="button" class="font-medium underline" (click)="retry()">Try again</button>
            </p>
          }
        } @else if (state().status === 'error') {
          <ui-card>
            <ui-empty title="The report could not be prepared" [icon]="icons.error" [text]="state().error || 'The server did not answer. Check your connection and try again.'">
              <button type="button" class="btn btn-primary" (click)="retry()"><lucide-icon [img]="icons.retry" class="h-4 w-4"></lucide-icon> Try again</button>
            </ui-empty>
          </ui-card>
        } @else {
          <div class="space-y-4" aria-busy="true" aria-label="Preparing the report">
            <div class="h-20 animate-pulse rounded-xl bg-line-soft"></div>
            <div class="h-72 animate-pulse rounded-xl bg-line-soft"></div>
            <div class="h-64 animate-pulse rounded-xl bg-line-soft"></div>
          </div>
        }
      } @else {
        <ui-card>
          <ui-empty title="This report does not exist" text="It may have been renamed. Pick one from the list.">
            <a routerLink="/reports" class="btn btn-primary">All reports</a>
          </ui-empty>
        </ui-card>
      }
    </div>
  `,
})
export class ReportViewPage {
  private readonly feed = inject(DopFeed);
  private readonly scope = inject(DopScopeService);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);
  protected readonly icons = { back: ArrowLeft, error: CircleAlert, retry: RotateCw };
  protected readonly periods = PERIODS;

  private readonly params = toSignal(this.route.paramMap);
  private readonly queryParams = toSignal(this.route.queryParamMap);
  protected readonly def = computed(() => reportById((this.params()?.get('id') ?? '').replace(/^dop-/, '')));

  protected readonly circle = toSignal(this.scope.circle$.pipe(map(c => (c === 'all' ? '' : c))), { initialValue: '' });
  protected readonly routeId = signal('');
  protected readonly regNo = signal('');
  protected readonly zone = signal('');
  protected readonly days = signal('7');
  protected readonly customRange = signal<DateRange>({ from: '', to: '' });
  protected readonly customFrom = computed(() => this.customRange().from);
  protected readonly customTo = computed(() => this.customRange().to);
  private readonly retryCount = signal(0);

  /** A past period opened from the Archive. */
  protected readonly archive = computed(() => {
    const q = this.queryParams();
    const from = Number(q?.get('from'));
    const to = Number(q?.get('to'));
    return from > 0 && to > from ? { from, to, text: periodText(from, to) } : null;
  });
  private readonly range = computed(() => {
    if (this.archive()) return this.archive()!;
    const cr = this.customRange();
    if (cr.from && cr.to) {
      const from = new Date(cr.from + 'T00:00:00').getTime();
      const to = new Date(cr.to + 'T23:59:59').getTime();
      return { from, to, text: periodText(from, to) };
    }
    return lastDays(Number(this.days()));
  });
  protected readonly periodLabel = computed(() => periodText(this.range().from, this.range().to));

  protected setCustomRange(r: DateRange): void {
    this.customRange.set(r);
  }

  protected readonly circleOptions = computed<Opt[]>(() => this.scope.circles.map(c => ({ value: c, label: c })));

  private readonly routes = toSignal(
    this.scope.circle$.pipe(switchMap(() => this.feed.routes().pipe(catchError(() => of([]))))),
    { initialValue: [] }
  );
  protected readonly routeOptions = computed<Opt[]>(() => this.routes().map(r => ({ value: r.id, label: r.name })));
  protected readonly zoneOptions = computed<Opt[]>(() => zoneNames(this.routes()).map(z => ({ value: z, label: z })));
  protected readonly vehicleOptions = toSignal(
    this.scope.circle$.pipe(
      switchMap(() =>
        this.feed.fleetSnapshots$.pipe(
          take(1),
          map(f => f.vehicles.map(v => v.regNo).sort((a, b) => a.localeCompare(b)).map(r => ({ value: r, label: r }) as Opt)),
          catchError(() => of([] as Opt[]))
        )
      )
    ),
    { initialValue: [] as Opt[] }
  );

  protected readonly state = signal<Loadable<ReportResult>>({ status: 'loading', data: null, error: '' });
  protected readonly asOf = signal(0);
  protected readonly asOfText = computed(() => dateTimeText(this.asOf()));
  protected readonly canDownload = computed(() => !!this.state().data && this.state().data!.rows.length > 0);

  protected readonly filterLines = computed(() => {
    const lines: string[] = [];
    if (this.circle()) lines.push('Circle: ' + this.circle());
    const r = this.routeOptions().find(o => o.value === this.routeId());
    if (this.routeId()) lines.push('Route: ' + (r?.label ?? this.routeId()));
    if (this.regNo()) lines.push('Vehicle: ' + this.regNo());
    if (this.zone()) lines.push('Zone: ' + this.zone());
    return lines;
  });

  constructor() {
    const request = computed(() => ({
      def: this.def(),
      from: this.range().from,
      to: this.range().to,
      routeId: this.routeId(),
      regNo: this.regNo(),
      zone: this.zone(),
      circle: this.circle(),
      retry: this.retryCount(),
    }));
    // A new choice cancels the request still running; the old figures stay visible meanwhile.
    toObservable(request)
      .pipe(
        switchMap(r =>
          r.def
            ? loadable(this.feed.report(r.def.id, { from: r.from, to: r.to, routeId: r.routeId, regNo: r.regNo, zone: r.zone }), this.state().data)
            : of<Loadable<ReportResult>>({ status: 'ready', data: null, error: '' })
        ),
        takeUntilDestroyed()
      )
      .subscribe(l => {
        if (l.status === 'ready' && l.data) this.asOf.set(Date.now());
        this.state.set(l);
      });
  }

  protected setCircle(c: string): void {
    this.routeId.set('');
    this.regNo.set('');
    this.zone.set('');
    this.scope.set(c || 'all');
  }

  protected retry(): void {
    this.retryCount.update(n => n + 1);
  }

  protected download(kind: DownloadKind): void {
    const d = this.def();
    const res = this.state().data;
    if (!d || !res) return;
    const ctx: FileContext = { period: this.periodLabel(), filters: this.filterLines() };
    if (kind === 'csv') downloadCsv(d, res, ctx);
    else if (kind === 'excel') downloadExcel(d, res, ctx);
    else downloadPdf(d, res, ctx);
    this.toast.success(`${kind === 'csv' ? 'CSV' : kind === 'excel' ? 'Excel' : 'PDF'} downloaded`);
  }
}
