import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CircleCheck, ClipboardPlus, LucideAngularModule, MapPin, OctagonAlert, RefreshCw, Search, TriangleAlert, Volume2, VolumeX } from 'lucide-angular';
import { combineLatest, debounceTime, distinctUntilChanged, catchError, from, map, mergeMap, of, startWith, Subject, switchMap, toArray } from 'rxjs';
import { DopAlertPopups, PopupMode } from '../../../data/dop-alert-popups.service';
import { DopAlertSound } from '../../../data/dop-alert-sound.service';
import { DopFeed } from '../../../data/dop-feed';
import { AuthService } from '../../../core/auth.service';
import { agoText, countdownText } from '../../../data/dop-format';
import { Loadable, loadable } from '../../../data/dop-load';
import { DopScopeService } from '../../../data/dop-scope.service';
import { ALERT_LABEL, AlertList, AlertQuery, AlertSeverity, AlertType, DopAlert } from '../../../data/dop.models';
import { BadgeComponent, DateRange, DateRangeComponent, EmptyStateComponent, KpiComponent, Opt, SelectComponent, ToastService } from '../../../ui';

const ROW_H = 60;
/** The list asks for this many rows at once; the table only draws the ones on screen. */
const FETCH_SIZE = 200; // highest-priority rows first (server sorts open+critical on top); the footer says when more exist
/** Bulk acknowledge sends this many requests at a time. */
const ACK_CONCURRENCY = 5;
/** A visible tab re-reads the queue this often. */
const POPUP_MODES: { id: PopupMode; label: string }[] = [
  { id: 'critical', label: 'Critical only' },
  { id: 'all', label: 'All' },
  { id: 'off', label: 'Off' },
];
const STATUS_OPTIONS: { id: AlertQuery['status']; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'acknowledged', label: 'Acknowledged' },
  { id: 'all', label: 'All' },
];
const SEVERITY_OPTIONS: { id: AlertQuery['severity']; label: string }[] = [
  { id: 'all', label: 'Any severity' },
  { id: 'critical', label: 'Critical' },
  { id: 'warning', label: 'Warning' },
];

/** The operator's alert queue: open critical first, then open warnings, then acknowledged. */
@Component({
  selector: 'app-alerts-tab',
  standalone: true,
  imports: [DatePipe, RouterLink, ScrollingModule, LucideAngularModule, BadgeComponent, DateRangeComponent, EmptyStateComponent, KpiComponent, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './alerts-tab.page.html',
})
export class AlertsTabPage {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);
  private readonly scope = inject(DopScopeService);
  private readonly popups = inject(DopAlertPopups);
  private readonly sound = inject(DopAlertSound);
  protected readonly canWrite = inject(AuthService).canWriteAlerts;
  private readonly reload$ = new Subject<void>();

  protected readonly rowH = ROW_H;
  protected readonly noneSelected: ReadonlySet<string> = new Set();
  protected readonly label = ALERT_LABEL;
  protected readonly icons = { crit: OctagonAlert, warn: TriangleAlert, search: Search, map: MapPin, incident: ClipboardPlus, on: Volume2, off: VolumeX, done: CircleCheck, refresh: RefreshCw };
  protected readonly popupModes = POPUP_MODES;
  protected readonly statusOptions = STATUS_OPTIONS;
  protected readonly severityOptions = SEVERITY_OPTIONS;
  protected readonly typeOptions: Opt[] = (Object.keys(ALERT_LABEL) as AlertType[]).map(t => ({ value: t, label: ALERT_LABEL[t] }));

  // filters
  protected readonly status = signal<AlertQuery['status']>('open');
  protected readonly severity = signal<AlertQuery['severity']>('all');
  protected readonly type = signal('');
  protected readonly search = signal('');
  protected readonly dateRange = signal<DateRange>({ from: '', to: '' });
  protected readonly circle = toSignal(this.scope.circle$, { initialValue: this.scope.circle });
  protected readonly circleOptions = computed<Opt[]>(() => {
    this.circle();
    return this.scope.circles.map(c => ({ value: c, label: c }));
  });

  // pop-up and sound controls
  protected readonly popupMode = toSignal(this.popups.mode$, { initialValue: this.popups.mode });
  protected readonly soundOn = signal(this.sound.enabled);

  /** Server time, once a second: drives the countdowns and "ago". */
  protected readonly now = signal(this.feed.now());

  protected readonly state = signal<Loadable<AlertList>>({ status: 'loading', data: null, error: '' });
  protected readonly busy = signal<ReadonlySet<string>>(new Set());
  protected readonly selected = signal<ReadonlySet<string>>(new Set());

  protected readonly rows = computed<DopAlert[]>(() => {
    const data = this.state().data;
    if (!data) return [];
    const rank = (a: DopAlert): number => (a.acknowledgedAt !== null ? 2 : a.severity === 'critical' ? 0 : 1);
    return [...data.rows].sort((x, y) => rank(x) - rank(y) || y.raisedAt - x.raisedAt);
  });
  protected readonly counts = computed(() => this.state().data?.counts ?? null);
  protected readonly total = computed(() => this.state().data?.total ?? 0);
  protected readonly filtered = computed(() => this.severity() !== 'all' || this.type() !== '' || this.search() !== '' || !!this.dateRange().from || !!this.dateRange().to);
  protected readonly openRows = computed(() => this.rows().filter(a => a.acknowledgedAt === null));
  protected readonly allSelected = computed(() => this.openRows().length > 0 && this.openRows().every(a => this.selected().has(a.id)));
  protected readonly selectedCount = computed(() => this.selected().size);

  /** Alert named by an SLA "About to breach" link (the last 8 characters of its id); marked in the list until Clear filters. */
  protected readonly focusRef = signal('');
  protected readonly focusId = computed(() => {
    const ref = this.focusRef();
    return ref ? this.rows().find(a => a.id.endsWith(ref))?.id ?? null : null;
  });
  private readonly viewport = viewChild(CdkVirtualScrollViewport);

  constructor() {
    // Deep link from the SLA page: ?vehicle=<regNo> narrows the queue, ?alert=<ref> marks that alert.
    const route = inject(ActivatedRoute);
    const params = route.snapshot.queryParamMap;
    if (params.has('vehicle') || params.has('alert')) {
      this.search.set(params.get('vehicle') ?? '');
      this.focusRef.set(params.get('alert') ?? '');
      void inject(Router).navigate([], { relativeTo: route, queryParams: {}, replaceUrl: true });
    }
    effect(() => {
      const id = this.focusId();
      const vp = this.viewport();
      const i = id ? this.rows().findIndex(a => a.id === id) : -1;
      if (vp && i >= 0) queueMicrotask(() => vp.scrollToIndex(i));
    });

    const clock = setInterval(() => this.now.set(this.feed.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(clock));

    const search$ = toObservable(this.search).pipe(debounceTime(250), distinctUntilChanged());
    const query$ = combineLatest([toObservable(this.status), toObservable(this.severity), toObservable(this.type), search$, toObservable(this.dateRange), this.scope.circle$]).pipe(
      map(([status, severity, type, q, range]): AlertQuery => ({
        status,
        severity,
        type: (type || 'all') as AlertQuery['type'],
        q: q.trim(),
        from: range.from || undefined,
        to: range.to || undefined,
        page: 0,
        size: FETCH_SIZE
      }))
    );

    // Alerts load when this page opens, when a filter changes and on Refresh. No background polling.
    combineLatest([query$, this.reload$.pipe(startWith(undefined))])
      .pipe(
        switchMap(([q]) => loadable(this.feed.alerts(q), this.state().data)),
        takeUntilDestroyed()
      )
      .subscribe(s => {
        this.state.set(s);
        if (s.data) {
          // forget selections of rows that are gone or already acknowledged
          const open = new Set(s.data.rows.filter(a => a.acknowledgedAt === null).map(a => a.id));
          this.selected.update(sel => new Set([...sel].filter(id => open.has(id))));
        }
      });
  }

  protected readonly trackAlert = (_: number, a: DopAlert): string => a.id;

  protected reload(): void {
    this.reload$.next();
  }

  protected setSearch(e: Event): void {
    this.search.set((e.target as HTMLInputElement).value);
  }

  protected clearFilters(): void {
    this.severity.set('all');
    this.type.set('');
    this.search.set('');
    this.focusRef.set('');
    this.dateRange.set({ from: '', to: '' }); // filtered() counts the dates, so the button must clear them too
  }

  protected setCircle(v: string): void {
    this.scope.set(v || 'all');
  }

  protected setPopups(m: PopupMode): void {
    this.popups.set(m);
  }

  protected toggleSound(): void {
    this.sound.toggle();
    this.soundOn.set(this.sound.enabled);
  }

  protected isOpen(a: DopAlert): boolean {
    return a.acknowledgedAt === null;
  }

  protected ago(a: DopAlert): string {
    return agoText(a.raisedAt, this.now());
  }

  protected countdown(a: DopAlert): string {
    return countdownText(a.ackDeadline, this.now());
  }

  protected overdue(a: DopAlert): boolean {
    return this.now() > a.ackDeadline;
  }

  protected sevTone(s: AlertSeverity): 'bad' | 'warn' {
    return s === 'critical' ? 'bad' : 'warn';
  }

  protected toggleRow(a: DopAlert): void {
    this.selected.update(sel => {
      const next = new Set(sel);
      if (!next.delete(a.id)) next.add(a.id);
      return next;
    });
  }

  protected toggleAll(): void {
    this.selected.set(this.allSelected() ? new Set() : new Set(this.openRows().map(a => a.id)));
  }

  protected acknowledge(a: DopAlert): void {
    this.busy.update(b => new Set(b).add(a.id));
    this.feed.acknowledge(a.id).subscribe({
      next: res => {
        this.done([a.id]);
        if (res.alreadyAcknowledged) this.toast.show(`Already acknowledged${res.acknowledgedBy ? ` by ${res.acknowledgedBy}` : ''}`, 'info');
        else this.toast.success('Acknowledged');
        this.reload();
      },
      error: () => {
        this.done([a.id]);
        this.toast.error(`The ${ALERT_LABEL[a.type]} alert of ${a.regNo} was not acknowledged. Try again.`);
      },
    });
  }

  protected acknowledgeSelected(): void {
    const ids = [...this.selected()];
    if (!ids.length) return;
    this.busy.update(b => new Set([...b, ...ids]));
    from(ids).pipe(
      mergeMap(id => this.feed.acknowledge(id).pipe(map(() => true), catchError(() => of(false))), ACK_CONCURRENCY),
      toArray()
    ).subscribe(results => {
      const ok = results.filter(Boolean).length;
      const failed = results.length - ok;
      this.done(ids);
      this.selected.set(new Set());
      if (failed === 0) this.toast.success(`Acknowledged ${ok} alert${ok === 1 ? '' : 's'}`);
      else this.toast.error(`${ok} acknowledged, ${failed} failed. Check the list and try again.`);
      this.reload();
    });
  }

  private done(ids: string[]): void {
    this.busy.update(b => new Set([...b].filter(id => !ids.includes(id))));
  }
}
