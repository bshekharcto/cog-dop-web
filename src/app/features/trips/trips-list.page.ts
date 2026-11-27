import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { ColDef, ICellRendererParams, ValueGetterParams } from 'ag-grid-community';
import { LucideAngularModule, Search, TriangleAlert } from 'lucide-angular';
import { catchError, debounceTime, distinctUntilChanged, of, scan, Subject, switchMap } from 'rxjs';
import { DopFeed } from '../../data/dop-feed';
import { Loadable, loadable } from '../../data/dop-load';
import { delayTone, lateMin, onTimeGraceMin } from '../../data/dop-format';
import { DopRoute, DopTrip, TripList, TripState } from '../../data/dop.models';
import { CardComponent, DataGridComponent, DateRange, DateRangeComponent, EmptyStateComponent, KpiComponent, Opt, PagerComponent, SelectComponent, TabItem, TabsComponent, ToastService, TONE_CLASS, Tone } from '../../ui';
import { DELAY_BADGE, dayTime, esc, hhmm, TRIP_STATE_TEXT, TRIP_STATE_TONE } from './trip-ui';

type Tab = 'ongoing' | 'completed' | 'scheduled' | 'all';
const PAGE_SIZE = 25;
const NOT_CLOSED_MS = 30 * 60_000;
const TAB_STATE: Record<Tab, TripState | 'all'> = { ongoing: 'running', completed: 'completed', scheduled: 'scheduled', all: 'all' };
const EMPTY_TEXT: Record<Tab, string> = {
  ongoing: 'No trip is on the road right now.',
  completed: 'No completed trip matches. Try another route or clear the search.',
  scheduled: 'No trip is waiting to start.',
  all: 'No trip matches. Clear the search or choose all routes.',
};

type Load = Loadable<TripList>;
const START: Load = { status: 'loading', data: null, error: '' };

const pill = (tone: Tone, text: string): string =>
  `<span class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONE_CLASS[tone]}"><span class="h-1.5 w-1.5 rounded-full bg-current"></span>${esc(text)}</span>`;
const two = (top: string, sub: string): string =>
  `<div class="flex h-full flex-col justify-center leading-tight"><span class="truncate font-medium text-ink">${esc(top)}</span><span class="truncate text-xs text-ink-muted">${esc(sub)}</span></div>`;

/** Delay as a signed number of minutes: late is positive. */
const delayLabel = (m: number): string => (Math.abs(m) <= onTimeGraceMin() ? 'On time' : `${m > 0 ? '+' : '−'}${Math.abs(Math.round(m))} min`);

function timeCell(plan: number | null, at: number | null, actual: boolean, verb: string, est: string): string {
  if (at === null && plan === null) return '';
  const sameDay = (t: number): boolean => new Date(t).toDateString() === new Date().toDateString();
  const f = (t: number): string => (sameDay(t) ? hhmm(t) : dayTime(t));
  return two(at !== null ? f(at) : '', `${at !== null ? (actual ? verb : est) + (plan !== null ? ' · ' : '') : ''}${plan !== null ? 'Plan ' + f(plan) : ''}`);
}

/**
 * Trips list: the server pages and filters; sorting reorders the page on screen.
 * Open a trip that has started to replay it.
 */
@Component({
  selector: 'app-trips-list-page',
  standalone: true,
  imports: [LucideAngularModule, CardComponent, DataGridComponent, DateRangeComponent, EmptyStateComponent, KpiComponent, PagerComponent, SelectComponent, TabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <ui-kpi label="Ongoing trips" [value]="c()?.ongoing ?? '–'" />
        <ui-kpi label="Completed today" [value]="c()?.completedToday ?? '–'" />
        <ui-kpi label="On time today" [value]="onTime()" [hint]="'Within ' + grace + ' min of the timetable'" />
        <ui-kpi [label]="'Running ' + late + '+ min late'" [value]="c()?.late ?? '–'" [tone]="(c()?.late ?? 0) > 0 ? 'bad' : 'neutral'" />
        <ui-kpi label="Off the planned route" [value]="c()?.deviating ?? '–'" [tone]="(c()?.deviating ?? 0) > 0 ? 'warn' : 'neutral'" />
      </div>

      <ui-card [flush]="true">
        <div class="flex flex-wrap items-end gap-3 border-b border-line-soft px-4 py-3">
          <div class="min-w-[14rem] flex-1 sm:max-w-sm">
            <label class="label" for="trip-q">Find a trip</label>
            <div class="relative">
              <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true"></lucide-icon>
              <input id="trip-q" type="search" class="input !pl-9" placeholder="Vehicle, route or place" [value]="q()" (input)="onSearch($event)" />
            </div>
          </div>
          <div class="w-64 max-w-full">
            <span class="label">Route</span>
            <ui-select label="Route" [options]="routeOptions()" [value]="routeId()" (valueChange)="setRoute($event)" placeholder="All routes" [clearable]="true" />
          </div>
          <div class="w-64 max-w-full">
            <span class="label">Date range</span>
            <ui-date-range [from]="dateRange().from" [to]="dateRange().to" (rangeChange)="setDateRange($event)" placeholder="Selective dates..." />
          </div>
        </div>
        <div class="px-4"><ui-tabs [items]="tabs()" [active]="tab()" (activeChange)="setTab($event)" /></div>

        @if (state().status === 'error') {
          <ui-empty title="The trips could not be loaded" text="The list could not reach the data source. Check the connection and try again." [icon]="icons.alert">
            <button type="button" class="btn btn-primary" (click)="reload()">Try again</button>
          </ui-empty>
        } @else if (!list()) {
          <div class="space-y-2 p-4" aria-busy="true">
            @for (i of [1, 2, 3, 4, 5, 6]; track i) { <div class="h-10 animate-pulse rounded bg-line-soft"></div> }
          </div>
        } @else if (rows().length === 0) {
          <ui-empty title="No trips to show" [text]="emptyText()" />
        } @else {
          <div [class.opacity-60]="state().status === 'loading'" class="transition-opacity">
            <ui-grid [rows]="rows()" [columns]="columns" paging="none" [autoHeight]="true" [rowId]="rowId" (rowClicked)="open($event.data)" />
          </div>
          <ui-pager [page]="page() + 1" [pageSize]="size" [total]="list()!.total" (pageChange)="setPage($event - 1)" />
        }
      </ui-card>
      <p class="text-xs text-ink-muted">Open a trip that has started to replay it. A trip starts and ends when the vehicle leaves or enters the area around a stop. Sorting reorders the page you see.</p>
    </div>
  `,
})
export class TripsListPage {
  private readonly feed = inject(DopFeed);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly toast = inject(ToastService);

  protected readonly icons = { search: Search, alert: TriangleAlert };
  protected readonly size = PAGE_SIZE;
  protected readonly grace = onTimeGraceMin();
  protected readonly late = lateMin();

  protected readonly tab = signal<Tab>('ongoing');
  protected readonly routeId = signal('');
  protected readonly q = signal('');
  protected readonly page = signal(0);
  protected readonly dateRange = signal<DateRange>({ from: '', to: '' });
  private readonly bump = signal(0);
  private readonly search$ = new Subject<string>();

  private readonly routes = toSignal(this.feed.routes().pipe(catchError(() => of([] as DopRoute[]))), { initialValue: [] as DopRoute[] });
  protected readonly routeOptions = computed<Opt[]>(() => this.routes().map(r => ({ value: r.id, label: r.name })));

  protected readonly state = toSignal(
    toObservable(computed(() => ({ tab: this.tab(), routeId: this.routeId(), q: this.q(), page: this.page(), range: this.dateRange(), n: this.bump() }))).pipe(
      switchMap(f => loadable(this.feed.trips({ page: f.page, size: PAGE_SIZE, state: TAB_STATE[f.tab], routeId: f.routeId, q: f.q, from: f.range.from || undefined, to: f.range.to || undefined }))),
      // keep the previous page while the next one loads
      scan((prev: Load, r: Load): Load => ({ ...r, data: r.data ?? prev.data }), START)
    ),
    { initialValue: START }
  );
  protected readonly list = computed(() => this.state().data);
  protected readonly c = computed(() => this.list()?.counts ?? null);
  protected readonly rows = computed(() => this.list()?.rows ?? []);
  protected readonly gridHeight = computed(() => `${Math.min(this.rows().length, PAGE_SIZE) * 48 + 46}px`);
  protected readonly emptyText = computed(() => EMPTY_TEXT[this.tab()]);
  protected readonly onTime = computed(() => {
    const p = this.c()?.onTimePct;
    return p === undefined ? '–' : p === null ? 'None finished' : `${p}%`;
  });
  protected readonly tabs = computed<TabItem[]>(() => {
    const c = this.c();
    return [
      { id: 'ongoing', label: 'Ongoing', count: c?.ongoing ?? null },
      { id: 'completed', label: 'Completed', count: c?.completed ?? null },
      { id: 'scheduled', label: 'Scheduled', count: c?.scheduled ?? null },
      { id: 'all', label: 'All' },
    ];
  });

  protected readonly rowId = (p: { data: DopTrip }): string => p.data.id;

  protected readonly columns: ColDef<DopTrip>[] = [
    {
      headerName: 'Vehicle', field: 'regNo', minWidth: 130, flex: 1,
      cellRenderer: (p: ICellRendererParams<DopTrip>) => (p.data ? two(p.data.regNo, p.data.driverName ?? '') : ''),
    },
    {
      headerName: 'Route', field: 'routeName', minWidth: 190, flex: 2,
      cellRenderer: (p: ICellRendererParams<DopTrip>) => (p.data ? two(p.data.routeName, `${p.data.from} → ${p.data.to}`) : ''),
    },
    {
      headerName: 'Start', minWidth: 120,
      valueGetter: (p: ValueGetterParams<DopTrip>) => p.data?.stops[0]?.departedAt ?? p.data?.stops[0]?.expectedDeparture ?? 0,
      cellRenderer: (p: ICellRendererParams<DopTrip>) => {
        const s = p.data?.stops[0];
        return s ? timeCell(s.scheduledDeparture, s.departedAt ?? s.expectedDeparture, s.departedAt !== null, 'Left', 'Due') : '';
      },
    },
    {
      headerName: 'Arrival', minWidth: 120,
      valueGetter: (p: ValueGetterParams<DopTrip>) => { const s = p.data?.stops[p.data.stops.length - 1]; return s?.arrivedAt ?? s?.expectedArrival ?? 0; },
      cellRenderer: (p: ICellRendererParams<DopTrip>) => {
        const s = p.data?.stops[p.data.stops.length - 1];
        return s ? timeCell(s.scheduledArrival, s.arrivedAt ?? s.expectedArrival, s.arrivedAt !== null, 'Arrived', 'ETA') : '';
      },
    },
    {
      headerName: 'Status', field: 'state', minWidth: 150,
      cellRenderer: (p: ICellRendererParams<DopTrip>) => {
        const t = p.data;
        if (!t) return '';
        const closed = t.state === 'running' && this.isNotClosed(t);
        return `<div class="flex h-full flex-wrap items-center gap-1">${pill(TRIP_STATE_TONE[t.state], TRIP_STATE_TEXT[t.state])}${t.deviationKm !== null ? pill('warn', `Off route ${t.deviationKm} km`) : ''}${closed ? pill('bad', 'Not closed') : ''}</div>`;
      },
    },
    {
      headerName: 'Delay', field: 'delayMin', minWidth: 110, type: 'rightAligned',
      cellRenderer: (p: ICellRendererParams<DopTrip>) =>
        p.data && p.data.state !== 'scheduled' ? pill(DELAY_BADGE[delayTone(p.data.delayMin)], delayLabel(p.data.delayMin)) : '<span class="text-ink-muted">Not started</span>',
    },
    {
      headerName: 'Load', minWidth: 120, type: 'rightAligned',
      valueGetter: (p: ValueGetterParams<DopTrip>) => p.data?.loadKg ?? -1,
      cellRenderer: (p: ICellRendererParams<DopTrip>) => {
        const t = p.data;
        if (!t) return '';
        if (t.loadKg == null) return `<span class="text-xs text-ink-muted">${t.state === 'scheduled' ? 'Not loaded yet' : 'Not received'}</span>`;
        const pct = t.capacityKg ? ` · ${Math.round((t.loadKg / t.capacityKg) * 100)}%` : '';
        return two(`${t.loadKg.toLocaleString('en-IN')} kg`, `of ${(t.capacityKg ?? 0).toLocaleString('en-IN')} kg${pct}`.replace(/^of 0 kg$/, ''));
      },
    },
    {
      headerName: 'Progress', minWidth: 130,
      valueGetter: (p: ValueGetterParams<DopTrip>) => (p.data ? this.reached(p.data) / Math.max(1, p.data.stops.length) : 0),
      cellRenderer: (p: ICellRendererParams<DopTrip>) => {
        const t = p.data;
        if (!t) return '';
        const r = this.reached(t);
        const pct = t.state === 'completed' ? 100 : Math.round((r / Math.max(1, t.stops.length)) * 100);
        return `<div class="flex h-full flex-col justify-center gap-1"><div class="h-1.5 w-full overflow-hidden rounded-full bg-line-soft" aria-hidden="true"><div class="h-full rounded-full ${t.state === 'completed' ? 'bg-ink-muted' : 'bg-info'}" style="width:${pct}%"></div></div><span class="text-xs text-ink-muted">${r} of ${t.stops.length} stops</span></div>`;
      },
    },
  ];

  constructor() {
    this.search$.pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe(q => {
      this.q.set(q);
      this.page.set(0);
    });
  }

  private reached(t: DopTrip): number {
    return t.stops.filter((s, i) => (i === 0 ? s.departedAt !== null : s.arrivedAt !== null)).length;
  }

  private isNotClosed(t: DopTrip): boolean {
    const due = t.stops[t.stops.length - 1]?.scheduledArrival ?? null;
    return due !== null && this.feed.now() > due + NOT_CLOSED_MS;
  }

  protected setTab(t: string): void {
    this.tab.set(t as Tab);
    this.page.set(0);
  }
  protected setRoute(id: string): void {
    this.routeId.set(id);
    this.page.set(0);
  }
  protected setDateRange(r: DateRange): void {
    this.dateRange.set(r);
    this.page.set(0);
  }
  protected onSearch(e: Event): void {
    this.search$.next((e.target as HTMLInputElement).value.trim());
  }
  protected setPage(p: number): void {
    this.page.set(p);
  }
  protected reload(): void {
    this.bump.update(n => n + 1);
  }
  protected open(t: DopTrip | undefined): void {
    if (!t) return;
    if (t.state === 'scheduled') return this.toast.show('This trip has not started yet. It can be replayed once the vehicle leaves its first stop.');
    void this.router.navigate(['/trips/replay', t.id], { state: { trip: t } });
  }
}
