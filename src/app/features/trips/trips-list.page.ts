import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { ColDef, ICellRendererParams, RowClickedEvent, ValueGetterParams } from 'ag-grid-community';
import { LucideAngularModule, Plus, Search, TriangleAlert } from 'lucide-angular';
import { catchError, debounceTime, distinctUntilChanged, of, scan, Subject, switchMap, take } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { DopFeed } from '../../data/dop-feed';
import { Loadable, loadable } from '../../data/dop-load';
import { delayTone, onTimeGraceMin } from '../../data/dop-format';
import { DopRoute, DopTrip, TripList, TripState } from '../../data/dop.models';
import { CardComponent, DataGridComponent, DateRange, DateRangeComponent, DrawerComponent, EmptyStateComponent, KpiComponent, Opt, PagerComponent, SelectComponent, TabItem, TabsComponent, ToastService, TONE_CLASS, Tone } from '../../ui';
import { DELAY_BADGE, dayTime, esc, hhmm, TRIP_STATE_TEXT, TRIP_STATE_TONE } from './trip-ui';

type Tab = 'ongoing' | 'completed' | 'scheduled' | 'all';
const PAGE_SIZE = 25;
const NOT_CLOSED_MS = 30 * 60_000;
/** The server counts "late" and "on time" with these fixed limits, so the KPI labels state them rather than the editable display settings. */
const SERVER_LATE_MIN = 30;
const SERVER_GRACE_MIN = 5;
/** Today's date in India (yyyy-mm-dd): toISOString() is UTC and gives yesterday between 00:00 and 05:30 IST. */
const istToday = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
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
  `<div class="flex h-full flex-col justify-center leading-tight"><span class="truncate font-medium text-ink" title="${esc(top)}">${esc(top)}</span><span class="truncate text-xs text-ink-muted" title="${esc(sub)}">${esc(sub)}</span></div>`;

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
  imports: [LucideAngularModule, CardComponent, DataGridComponent, DateRangeComponent, DrawerComponent, EmptyStateComponent, KpiComponent, PagerComponent, SelectComponent, TabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-3">
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <ui-kpi label="Ongoing trips" [value]="c()?.ongoing ?? '–'" />
        <ui-kpi label="Completed today" [value]="c()?.completedToday ?? '–'" />
        <ui-kpi label="On time today" [value]="onTime()" [hint]="'Within ' + grace + ' min of the timetable (fixed)'" />
        <ui-kpi [label]="'Running ' + late + '+ min late'" [hint]="'Fixed ' + late + ' min limit'" [value]="c()?.late ?? '–'" [tone]="(c()?.late ?? 0) > 0 ? 'bad' : 'neutral'" />
        <ui-kpi label="Off the planned route" [value]="c()?.deviating ?? '–'" [tone]="(c()?.deviating ?? 0) > 0 ? 'warn' : 'neutral'" />
      </div>

      <ui-card [flush]="true">
        <div class="flex flex-wrap items-end gap-3 border-b border-line-soft px-4 py-3">
          <div class="min-w-[14rem] flex-1 sm:max-w-sm">
            <label class="label" for="trip-q">Find a trip</label>
            <div class="relative">
              <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true"></lucide-icon>
              <input id="trip-q" type="search" class="input !pl-9" placeholder="Vehicle, route, place or IT 2.0 ref" [value]="q()" (input)="onSearch($event)" />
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
          @if (canWriteFleet()) {
            <button type="button" class="btn btn-primary ml-auto" (click)="openNewTrip()">
              <lucide-icon [img]="icons.plus" class="h-4 w-4" aria-hidden="true" /> New trip
            </button>
          }
        </div>
        <div class="px-4"><ui-tabs [items]="tabs()" [active]="tab()" (activeChange)="setTab($event)" /></div>

        @if (state().status === 'error') {
          <ui-empty title="The trips could not be loaded" [text]="state().error.startsWith('You do not have permission') ? state().error : 'The list could not reach the data source. Check the connection and try again.'" [icon]="icons.alert">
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
            <ui-grid [rows]="rows()" [columns]="gridColumns()" paging="none" [autoHeight]="true" [rowId]="rowId" (rowClicked)="open($event)" />
          </div>
          <ui-pager [page]="page() + 1" [pageSize]="size" [total]="list()!.total" (pageChange)="setPage($event - 1)" />
        }
      </ui-card>
      <p class="text-xs text-ink-muted">Open a trip that has started to replay it. A trip starts and ends automatically at hub geofences, or manually using Start / End. Sorting reorders the page you see.</p>
    </div>

    <ui-drawer [open]="editTrip() !== null" (openChange)="!$event && editTrip.set(null)" [title]="'IT 2.0 details: ' + (editTrip()?.regNo ?? '')">
      <form class="space-y-4" (submit)="$event.preventDefault(); saveEdit()">
        <div>
          <label class="label" for="e-load">Mail load (kg)</label>
          <input id="e-load" type="number" min="0" step="10" class="input" placeholder="Leave empty if not received" [value]="eLoadKg()" (input)="eLoadKg.set($any($event.target).value)" />
        </div>
        <div>
          <label class="label" for="e-ref">IT 2.0 Trip Ref</label>
          <input id="e-ref" type="text" class="input" maxlength="64" placeholder="e.g. IT2-DEL-001" [value]="eRef()" (input)="eRef.set($any($event.target).value)" />
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn btn-secondary" (click)="editTrip.set(null)" [disabled]="savingEdit()">Cancel</button>
          <button type="submit" class="btn btn-primary" [disabled]="savingEdit()">{{ savingEdit() ? 'Saving...' : 'Save' }}</button>
        </div>
      </form>
    </ui-drawer>

    <ui-drawer [open]="newOpen()" (openChange)="newOpen.set($event)" title="Schedule or start trip">
      <form class="space-y-4" (submit)="$event.preventDefault(); saveTrip()">
        <div>
          <span class="label">Vehicle</span>
          <ui-select label="Vehicle" [options]="vehicleOptions()" [value]="tVehicleId()" (valueChange)="tVehicleId.set($event)" placeholder="Choose vehicle" />
        </div>
        <div>
          <span class="label">Route</span>
          <ui-select label="Route" [options]="routeOptions()" [value]="tRouteId()" (valueChange)="tRouteId.set($event)" placeholder="Choose route" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label" for="t-date">Trip date</label>
            <input id="t-date" type="date" class="input" [value]="tDate()" (input)="tDate.set($any($event.target).value)" />
          </div>
          <div>
            <label class="label" for="t-load">Mail load (kg, optional)</label>
            <input id="t-load" type="number" min="0" step="10" class="input" placeholder="e.g. 2400" [value]="tLoadKg()" (input)="tLoadKg.set($any($event.target).value)" />
          </div>
        </div>
        <div>
          <label class="label" for="t-ref">IT 2.0 Trip Ref (optional)</label>
          <input id="t-ref" type="text" class="input" placeholder="e.g. IT2-DEL-001" [value]="tRef()" (input)="tRef.set($any($event.target).value)" />
        </div>
        <label class="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" class="h-4 w-4 accent-red" [checked]="tStartNow()" (change)="tStartNow.set($any($event.target).checked)" />
          Start immediately (status Running)
        </label>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn btn-secondary" (click)="newOpen.set(false)" [disabled]="savingTrip()">Cancel</button>
          <button type="submit" class="btn btn-primary" [disabled]="savingTrip()">{{ savingTrip() ? 'Saving...' : (tStartNow() ? 'Start trip' : 'Schedule trip') }}</button>
        </div>
      </form>
    </ui-drawer>
  `,
})
export class TripsListPage {
  private readonly feed = inject(DopFeed);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly toast = inject(ToastService);

  protected readonly icons = { search: Search, alert: TriangleAlert, plus: Plus };
  protected readonly canWriteFleet = computed(() => this.auth.hasPermission('Fleet', 'WRITE'));
  protected readonly size = PAGE_SIZE;
  protected readonly grace = SERVER_GRACE_MIN;
  protected readonly late = SERVER_LATE_MIN;

  protected readonly tab = signal<Tab>('ongoing');
  protected readonly routeId = signal('');
  protected readonly q = signal('');
  protected readonly page = signal(0);
  protected readonly dateRange = signal<DateRange>({ from: '', to: '' });
  private readonly bump = signal(0);
  private readonly search$ = new Subject<string>();

  private readonly routes = toSignal(this.feed.routes().pipe(catchError(() => of([] as DopRoute[]))), { initialValue: [] as DopRoute[] });
  protected readonly routeOptions = computed<Opt[]>(() => this.routes().map(r => ({ value: r.id, label: r.name })));
  private readonly fleet = toSignal(this.feed.fleetSnapshots$.pipe(take(1), catchError(() => of(null))), { initialValue: null });
  protected readonly vehicleOptions = computed<Opt[]>(() =>
    (this.fleet()?.vehicles ?? []).map(v => ({ value: v.id, label: `${v.regNo} (${v.circle})` }))
  );

  protected readonly newOpen = signal(false);
  protected readonly savingTrip = signal(false);
  protected readonly tVehicleId = signal('');
  protected readonly tRouteId = signal('');
  protected readonly tDate = signal(istToday());
  protected readonly tLoadKg = signal('');
  protected readonly tRef = signal('');
  protected readonly tStartNow = signal(false);
  private readonly actionBusyId = signal<string | null>(null);
  protected readonly editTrip = signal<DopTrip | null>(null);
  protected readonly savingEdit = signal(false);
  protected readonly eLoadKg = signal('');
  protected readonly eRef = signal('');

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
      headerName: 'Vehicle', field: 'regNo', minWidth: 120, flex: 1,
      cellRenderer: (p: ICellRendererParams<DopTrip>) => (p.data ? two(p.data.regNo, [p.data.driverName, p.data.it2TripRef ? 'IT2 ' + p.data.it2TripRef : ''].filter(Boolean).join(' · ')) : ''),
    },
    {
      headerName: 'Route', field: 'routeName', minWidth: 170, flex: 2,
      cellRenderer: (p: ICellRendererParams<DopTrip>) => (p.data ? two(p.data.routeName, p.data.from || p.data.to ? `${p.data.from || '–'} → ${p.data.to || '–'}` : '') : ''),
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
      headerName: 'Status', field: 'state', minWidth: 140,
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
      headerName: 'Progress', minWidth: 110,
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

  private readonly actionCol: ColDef<DopTrip> = {
    headerName: 'Action',
    width: 140,
    pinned: 'right', // stays in view at 1366px, the AG Grid way of the BUG-18 sticky-end pattern
    sortable: false,
    cellRenderer: (p: ICellRendererParams<DopTrip>) => {
      const t = p.data;
      if (!t) return '';
      const edit = `<button type="button" data-trip-action="edit" class="btn btn-ghost !h-7 px-2 text-xs" aria-label="Edit IT 2.0 details of ${esc(t.regNo)}">Edit</button>`;
      if (t.state === 'completed') return `<div class="flex h-full items-center gap-1">${edit}</div>`;
      const main = t.state === 'scheduled'
        ? `<button type="button" data-trip-action="start" class="btn btn-primary !h-7 px-2.5 text-xs">Start</button>`
        : `<button type="button" data-trip-action="end" class="btn btn-secondary !h-7 px-2.5 text-xs">End</button>`;
      return `<div class="flex h-full items-center gap-1">${main}${edit}</div>`;
    },
  };

  protected readonly gridColumns = computed<ColDef<DopTrip>[]>(() =>
    this.canWriteFleet() ? [...this.columns, this.actionCol] : this.columns
  );

  constructor() {
    this.search$.pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe(q => {
      this.q.set(q);
      this.page.set(0);
    });
  }

  private reached(t: DopTrip): number {
    return t.stops.filter((s, i) => (i === 0 ? s.departedAt !== null : s.arrivedAt !== null)).length;
  }

  /** The server flag decides; the stop times are only the fallback for a feed that does not send it. */
  private isNotClosed(t: DopTrip): boolean {
    if (t.unclosedOverdue !== undefined) return t.unclosedOverdue;
    const last = t.stops[t.stops.length - 1];
    const due = last?.expectedArrival ?? last?.scheduledArrival ?? null;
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
  protected open(ev: RowClickedEvent<DopTrip>): void {
    const t = ev.data;
    if (!t) return;
    const btn = (ev.event?.target as HTMLElement | null)?.closest('[data-trip-action]') as HTMLElement | null;
    if (btn) {
      const act = btn.getAttribute('data-trip-action');
      if (act === 'start' || act === 'end') {
        this.runTripAction(t, act);
        return;
      }
      if (act === 'edit') {
        this.editTrip.set(t);
        this.eLoadKg.set(t.loadKg == null ? '' : String(t.loadKg));
        this.eRef.set(t.it2TripRef ?? '');
        return;
      }
    }
    if (t.state === 'scheduled') return this.toast.show('This trip has not started yet. It can be replayed once the vehicle leaves its first stop.');
    void this.router.navigate(['/trips/replay', t.id], { state: { trip: t } });
  }

  protected openNewTrip(): void {
    this.tVehicleId.set(this.vehicleOptions()[0]?.value ?? '');
    this.tRouteId.set(this.routeOptions()[0]?.value ?? '');
    this.tDate.set(istToday());
    this.tLoadKg.set('');
    this.tRef.set('');
    this.tStartNow.set(false);
    this.newOpen.set(true);
  }

  protected saveEdit(): void {
    const t = this.editTrip();
    if (!t || this.savingEdit()) return;
    const raw = this.eLoadKg().trim();
    const loadKg = raw ? Number(raw) : null;
    if (loadKg !== null && (!Number.isFinite(loadKg) || loadKg < 0)) return this.toast.show('Enter the load as a number of kg, or leave it empty.', 'error');
    this.savingEdit.set(true);
    this.feed.updateTrip(t.id, { loadKg, it2TripRef: this.eRef().trim() || null }).subscribe({
      next: () => {
        this.savingEdit.set(false);
        this.editTrip.set(null);
        this.reload();
        this.toast.show('Trip details saved.', 'success');
      },
      error: () => {
        this.savingEdit.set(false);
        this.toast.show('Could not save the trip details.', 'error');
      },
    });
  }

  protected saveTrip(): void {
    if (this.savingTrip()) return;
    const vehicleId = this.tVehicleId();
    const routeId = this.tRouteId();
    if (!vehicleId || !routeId) return this.toast.show('Select both a vehicle and a route.', 'error');

    const loadNum = this.tLoadKg().trim() ? Number(this.tLoadKg()) : null;
    this.savingTrip.set(true);
    this.feed.createTrip({
      vehicleId,
      routeId,
      tripDate: this.tDate() || undefined,
      startNow: this.tStartNow(),
      loadKg: loadNum !== null && Number.isFinite(loadNum) ? loadNum : null,
      it2TripRef: this.tRef().trim() || null,
    }).subscribe({
      next: () => {
        this.savingTrip.set(false);
        this.newOpen.set(false);
        this.tab.set(this.tStartNow() ? 'ongoing' : 'scheduled');
        // a leftover search, route or date filter would hide the trip that was just created
        this.q.set('');
        this.routeId.set('');
        this.dateRange.set({ from: '', to: '' });
        this.page.set(0);
        this.reload();
        this.toast.show(this.tStartNow() ? 'Trip started.' : 'Trip scheduled.', 'success');
      },
      error: () => {
        this.savingTrip.set(false);
        this.toast.show('Could not save trip.', 'error');
      },
    });
  }

  private runTripAction(t: DopTrip, act: 'start' | 'end'): void {
    if (this.actionBusyId() === t.id) return;
    this.actionBusyId.set(t.id);
    const req$ = act === 'start' ? this.feed.startTrip(t.id) : this.feed.endTrip(t.id);
    req$.subscribe({
      next: () => {
        this.actionBusyId.set(null);
        this.reload();
        this.toast.show(act === 'start' ? `Trip started for ${t.regNo}.` : `Trip ended for ${t.regNo}.`, 'success');
      },
      error: () => {
        this.actionBusyId.set(null);
        this.toast.show(`Could not ${act} trip.`, 'error');
      },
    });
  }
}
