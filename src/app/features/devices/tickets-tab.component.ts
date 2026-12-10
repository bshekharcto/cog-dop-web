import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Observable, catchError, of, take } from 'rxjs';
import { Clock, Download, LucideAngularModule, Search, TicketCheck, TicketPlus, TriangleAlert } from 'lucide-angular';
import {
  BadgeComponent, CardComponent, DrawerComponent, EmptyStateComponent, KpiComponent, Opt, PagerComponent, SelectComponent, TONE_SOLID, Tone, ToastService,
} from '../../ui';
import { DopFeed } from '../../data/dop-feed';
import { AuthService } from '../../core/auth.service';
import { downloadCsv, toCsv } from '../../data/csv';
import { TICKET_TARGET_HOURS, TicketTimers, spanText, ticketTimers } from '../../data/dop-device-rules';
import { DopTicket, TICKET_LABEL, TicketActionKind, TicketQuery, TicketType } from '../../data/dop.models';
import { DopScopeService } from '../../data/dop-scope.service';
import { TICKET_STATUS } from './device-meta';
import { TextDialogComponent } from './text-dialog.component';
import { loadQuery } from './load-query';
import { errText } from '../../data/dop-format';

type DialogKind = Exclude<TicketActionKind, 'opened'> | 'raise';
interface DialogInfo { title: string; hint: string; action: string; required: boolean; done: string }

const SIZE = 25;
const DIALOG: Record<DialogKind, DialogInfo> = {
  raise: { title: 'Raise a vendor ticket', hint: 'Say what is wrong and what the vendor should check, so they can act on it.', action: 'Raise ticket', required: false, done: 'Ticket raised' },
  note: { title: 'Add a note', hint: 'Anything the next person should know: a call with the vendor, a visit date.', action: 'Add note', required: true, done: 'Note added' },
  'vendor-ref': { title: 'Vendor ticket number', hint: 'Type the number the vendor gave for this ticket, for example PMU-4021.', action: 'Save number', required: true, done: 'Number saved' },
  resolve: { title: 'Resolve this ticket', hint: 'What did the vendor do, and did the data come back? This is saved on the ticket.', action: 'Resolve', required: true, done: 'Ticket resolved' },
  reopen: { title: 'Reopen this ticket', hint: 'Why is it being reopened? (optional)', action: 'Reopen', required: false, done: 'Ticket reopened' },
};

/** Vendor tickets: list, SLA clock (8 h for offline, 4 h for tamper and power cut, 24 h otherwise), create and actions. */
@Component({
  selector: 'dop-tickets-tab',
  standalone: true,
  imports: [
    DatePipe, LucideAngularModule, BadgeComponent, CardComponent, DrawerComponent, EmptyStateComponent, KpiComponent, PagerComponent,
    SelectComponent, TextDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tickets-tab.component.html',
})
export class TicketsTabComponent {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);
  private readonly scope = inject(DopScopeService);
  protected readonly canWrite = inject(AuthService).canWriteOps;

  /** A ticket code to search for (set when the Devices tab jumps here). */
  readonly focusCode = input('');

  protected readonly icons = { search: Search, download: Download, clock: Clock, late: TriangleAlert, open: TicketPlus, done: TicketCheck };
  protected readonly targets = TICKET_TARGET_HOURS;
  protected readonly label = TICKET_LABEL;
  protected readonly statusMeta = TICKET_STATUS;
  protected readonly spanText = spanText;

  protected readonly tab = signal<TicketQuery['tab']>('open');
  protected readonly type = signal('');
  protected readonly search = signal('');
  protected readonly page = signal(1);
  protected readonly reload = signal(0);
  private readonly circle = toSignal(this.scope.circle$, { initialValue: this.scope.circle });

  protected readonly tabs: { id: TicketQuery['tab']; label: string }[] = [
    { id: 'open', label: 'Open' },
    { id: 'resolved', label: 'Resolved' },
    { id: 'all', label: 'All' },
  ];
  protected readonly typeOptions: Opt[] = (Object.keys(TICKET_LABEL) as TicketType[]).map(t => ({ value: t, label: TICKET_LABEL[t] }));

  private readonly query = computed<TicketQuery & { circle: string }>(() => ({
    tab: this.tab(),
    type: (this.type() || 'all') as TicketQuery['type'],
    q: this.search().trim(),
    page: this.page() - 1,
    size: SIZE,
    circle: this.circle(),
  }));
  protected readonly state = loadQuery(this.query, this.reload, q => this.feed.tickets(q), 250);
  protected readonly list = computed(() => this.state().data);
  protected readonly size = SIZE;

  // ---- selection ----
  private readonly selectedId = signal<string | null>(null);
  /** The open ticket, always the freshest copy from the list. */
  protected readonly selected = computed(() => {
    const id = this.selectedId();
    return id ? (this.list()?.rows.find(t => t.id === id) ?? this.picked()) : null;
  });
  private readonly picked = signal<DopTicket | null>(null);

  // ---- dialog ----
  protected readonly dialog = signal<{ kind: DialogKind; ticket: DopTicket | null } | null>(null);
  protected readonly info = computed(() => {
    const d = this.dialog();
    return d ? DIALOG[d.kind] : null;
  });
  protected readonly text = signal('');
  protected readonly busy = signal(false);
  protected readonly newVehicle = signal('');
  protected readonly newType = signal<TicketType>('OTHER');

  private readonly fleet = toSignal(this.feed.fleetSnapshots$.pipe(take(1), catchError(() => of(null))), { initialValue: null });
  protected readonly vehicleOptions = computed<Opt[]>(() =>
    (this.fleet()?.vehicles ?? []).map(v => ({ value: v.id, label: v.regNo, hint: v.routeName }))
  );
  protected readonly dialogValid = computed(() => this.dialog()?.kind !== 'raise' || this.newVehicle() !== '');

  constructor() {
    effect(() => {
      const code = this.focusCode();
      if (code) {
        this.tab.set('all');
        this.type.set('');
        this.search.set(code);
        this.page.set(1);
      }
    });
  }

  protected setTab(t: TicketQuery['tab']): void {
    this.tab.set(t);
    this.page.set(1);
  }
  protected setType(v: string): void {
    this.type.set(v);
    this.page.set(1);
  }
  protected onSearch(e: Event): void {
    this.search.set((e.target as HTMLInputElement).value);
    this.page.set(1);
  }
  protected clearFilters(): void {
    this.tab.set('open');
    this.type.set('');
    this.search.set('');
    this.page.set(1);
  }
  protected get filtered(): boolean {
    return this.type() !== '' || this.search().trim() !== '';
  }
  protected retry(): void {
    this.reload.update(n => n + 1);
  }

  protected open(t: DopTicket): void {
    this.picked.set(t);
    this.selectedId.set(t.id);
  }
  protected setDrawer(open: boolean): void {
    if (!open) this.selectedId.set(null);
  }

  // ---- clock ----
  protected timers(t: DopTicket): TicketTimers {
    return ticketTimers(t, this.feed.now());
  }
  protected clockText(k: TicketTimers): string {
    if (k.closed) return `${k.lateClose ? 'Fixed late, in' : 'Fixed in'} ${spanText(k.ageMs)}`;
    const left = k.leftMs ?? 0;
    return left < 0 ? `${spanText(-left)} past target` : `${spanText(left)} left`;
  }
  protected clockTone(k: TicketTimers): Tone {
    if (k.closed) return k.lateClose ? 'warn' : 'good';
    return k.overdue ? 'bad' : k.usedPct >= 75 ? 'warn' : 'good';
  }
  protected solid(t: Tone): string {
    return TONE_SOLID[t];
  }
  protected textTone(t: Tone): string {
    return t === 'bad' ? 'text-bad' : t === 'warn' ? 'text-warn' : 'text-ink-2';
  }

  // ---- dialogs ----
  protected startRaise(): void {
    this.text.set('');
    this.newVehicle.set('');
    this.newType.set('OTHER');
    this.dialog.set({ kind: 'raise', ticket: null });
  }
  protected ask(kind: Exclude<DialogKind, 'raise'>, ticket: DopTicket): void {
    this.text.set('');
    this.dialog.set({ kind, ticket });
  }
  protected cancel(): void {
    if (!this.busy()) this.dialog.set(null);
  }
  protected submit(): void {
    const d = this.dialog();
    const info = this.info();
    if (!d || !info || this.busy()) return;
    const text = this.text().trim();
    const call: Observable<DopTicket> =
      d.kind === 'raise'
        ? this.feed.raiseTicket({ vehicleId: this.newVehicle(), type: this.newType(), note: text })
        : this.feed.ticketAction(d.ticket?.id ?? '', d.kind, text);
    this.busy.set(true);
    call.subscribe({
      next: t => {
        this.busy.set(false);
        this.dialog.set(null);
        this.picked.set(t);
        this.selectedId.set(t.id);
        this.toast.success(d.kind === 'raise' ? `${info.done}: ${t.code}` : info.done);
        this.reload.update(n => n + 1);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.toast.error(`Could not save. ${errText(e)} Nothing was changed; try again.`);
      },
    });
  }

  protected exportCsv(rows: DopTicket[]): void {
    const now = this.feed.now();
    const when = (ms: number | null): string => (ms === null ? '' : new Date(ms).toLocaleString('en-GB', { hour12: false }));
    const body = rows.map(t => {
      const k = ticketTimers(t, now);
      return [
        t.code, t.regNo, t.routeName, t.deviceImei, TICKET_LABEL[t.type], TICKET_STATUS[t.status].label, t.vendorRef ?? '',
        when(t.openedAt), k.targetHours, when(k.dueAt), when(t.resolvedAt), t.detail,
      ];
    });
    const head = ['Ticket', 'Vehicle', 'Route', 'Device IMEI', 'Fault', 'Status', 'Vendor number', 'Opened', 'Target (hours)', 'Due', 'Resolved', 'Detail'];
    downloadCsv(`vendor-tickets-${new Date(now).toISOString().slice(0, 10)}.csv`, toCsv(head, body));
    this.toast.success('Exported');
  }
}
