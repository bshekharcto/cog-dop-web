import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, of, take } from 'rxjs';
import { CircleAlert, CircleCheck, LucideAngularModule, Search, Ticket, TriangleAlert, WifiOff } from 'lucide-angular';
import { CardComponent, EmptyStateComponent, KpiComponent, Opt, PagerComponent, SelectComponent, ToastService } from '../../ui';
import { DopFeed } from '../../data/dop-feed';
import { AuthService } from '../../core/auth.service';
import { DopScopeService } from '../../data/dop-scope.service';
import { agoText } from '../../data/dop-format';
import { suggestedTicketType } from '../../data/dop-device-rules';
import { DeviceQuery, DopDevice, TICKET_LABEL, TicketType } from '../../data/dop.models';
import { NOT_REPORTED } from './device-meta';
import { DeviceDrawerComponent } from './device-drawer.component';
import { HealthMeterComponent } from './health-meter.component';
import { LevelBadgeComponent } from './level-badge.component';
import { TextDialogComponent } from './text-dialog.component';
import { loadQuery } from './load-query';
import { errText } from '../../data/dop-format';

const SIZE = 25;

/** The device list: summary strip, filters, a server-paged table with the reasons, and the detail drawer. */
@Component({
  selector: 'dop-devices-tab',
  standalone: true,
  imports: [
    LucideAngularModule, CardComponent, EmptyStateComponent, KpiComponent, PagerComponent, SelectComponent,
    DeviceDrawerComponent, HealthMeterComponent, LevelBadgeComponent, TextDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './devices-tab.component.html',
})
export class DevicesTabComponent {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);
  protected readonly scope = inject(DopScopeService);
  protected readonly canWrite = inject(AuthService).canWriteOps;

  /** Ask the page to show a ticket (by its code) in the Tickets tab. */
  readonly showTicket = output<string>();

  protected readonly icons = { ok: CircleCheck, warn: TriangleAlert, bad: CircleAlert, offline: WifiOff, ticket: Ticket, search: Search };
  protected readonly notReported = NOT_REPORTED;

  // ---- filters ----
  protected readonly level = signal<DeviceQuery['level']>('all');
  protected readonly routeId = signal('');
  protected readonly search = signal('');
  protected readonly page = signal(1);
  protected readonly reload = signal(0);
  private readonly circle = toSignal(this.scope.circle$, { initialValue: this.scope.circle });

  protected readonly levels: { id: DeviceQuery['level']; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'critical', label: 'Critical' },
    { id: 'warning', label: 'Warning' },
    { id: 'ok', label: 'Healthy' },
    { id: 'unassigned', label: 'Not installed' },
    { id: 'no-ticket', label: 'Needs ticket' },
  ];

  protected readonly circleOptions = computed<Opt[]>(() => [
    ...(this.scope.canSeeAll ? [{ value: 'all', label: 'All circles' }] : []),
    ...this.scope.circles.map(c => ({ value: c, label: c })),
  ]);
  private readonly routes = toSignal(this.feed.routes().pipe(catchError(() => of([]))), { initialValue: [] });
  protected readonly routeOptions = computed<Opt[]>(() => this.routes().map(r => ({ value: r.id, label: r.name })));
  protected readonly typeOptions: Opt[] = (Object.keys(TICKET_LABEL) as TicketType[]).map(t => ({ value: t, label: TICKET_LABEL[t] }));

  private readonly query = computed<DeviceQuery & { circle: string }>(() => ({
    level: this.level(),
    routeId: this.routeId(),
    q: this.search().trim(),
    page: this.page() - 1,
    size: SIZE,
    circle: this.circle(),
  }));

  protected readonly state = loadQuery(this.query, this.reload, q => this.feed.devices(q), 250);
  protected readonly list = computed(() => this.state().data);
  protected readonly size = SIZE;

  // Offline is a status of the fleet feed, not a health level, so it comes from the fleet counts.
  private readonly fleet = toSignal(this.feed.fleetSnapshots$.pipe(take(1), catchError(() => of(null))), { initialValue: null });
  protected readonly offline = computed(() => {
    const f = this.fleet();
    return f ? f.vehicles.filter(v => v.status === 'offline' && !!v.deviceImei).length : null;
  });

  protected hasDevice(d: DopDevice): boolean {
    return !!d.imei && d.imei.trim() !== '' && d.imei.trim() !== '—';
  }

  // ---- drawer ----
  protected readonly selected = signal<DopDevice | null>(null);
  protected readonly drawerOpen = computed(() => this.selected() !== null);

  // ---- raise ticket ----
  protected readonly raising = signal<DopDevice | null>(null);
  protected readonly raiseType = signal<TicketType>('OTHER');
  protected readonly raiseNote = signal('');
  protected readonly busy = signal(false);

  protected setLevel(l: DeviceQuery['level']): void {
    this.level.set(l);
    this.page.set(1);
  }
  protected setRoute(v: string): void {
    this.routeId.set(v);
    this.page.set(1);
  }
  protected setCircle(v: string): void {
    this.page.set(1);
    this.scope.set(v || 'all');
  }
  protected onSearch(e: Event): void {
    this.search.set((e.target as HTMLInputElement).value);
    this.page.set(1);
  }
  protected clearFilters(): void {
    this.level.set('all');
    this.routeId.set('');
    this.search.set('');
    this.page.set(1);
  }
  protected get filtered(): boolean {
    return this.level() !== 'all' || this.routeId() !== '' || this.search().trim() !== '';
  }

  protected open(d: DopDevice): void {
    this.selected.set(d);
  }
  protected setDrawer(open: boolean): void {
    if (!open) this.selected.set(null);
  }

  protected startRaise(d: DopDevice): void {
    this.raiseNote.set('');
    this.raiseType.set(suggestedTicketType(d.issues));
    this.raising.set(d);
  }
  protected submitRaise(): void {
    const d = this.raising();
    if (!d || this.busy()) return;
    this.busy.set(true);
    this.feed.raiseTicket({ vehicleId: d.vehicleId, type: this.raiseType(), note: this.raiseNote().trim() }).subscribe({
      next: t => {
        this.busy.set(false);
        this.raising.set(null);
        this.selected.set(null);
        this.toast.success(`Ticket raised: ${t.code}`);
        this.reload.update(n => n + 1);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.toast.error(`Could not raise the ticket. ${errText(e)} Nothing was changed; try again.`.replace('  ', ' '));
      },
    });
  }

  protected ago(epoch: number): string {
    return agoText(epoch, this.feed.now());
  }
  protected volts(v: number | undefined): string {
    return v === undefined ? NOT_REPORTED : `${v.toFixed(1)} V`;
  }
  protected retry(): void {
    this.reload.update(n => n + 1);
  }
}
