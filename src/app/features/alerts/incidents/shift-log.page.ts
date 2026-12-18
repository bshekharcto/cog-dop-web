import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TextDialogComponent } from '../../devices/text-dialog.component';
import { Download, LucideAngularModule, RefreshCw } from 'lucide-angular';
import { Subject, catchError, combineLatest, map, of, startWith, switchMap, take } from 'rxjs';
import { downloadCsv, toCsv } from '../../../data/csv';
import { DopFeed } from '../../../data/dop-feed';
import { AuthService } from '../../../core/auth.service';
import { loadable, Loadable } from '../../../data/dop-load';
import { DopVehicle, LogEntry, OFFLINE_REASON_CATEGORIES, ShiftView } from '../../../data/dop.models';
import { ShiftReviewService } from '../../../data/shift-review.service';
import { BadgeComponent, CardComponent, EmptyStateComponent, ToastService } from '../../../ui';
import { fmtTime, injectNow, LOG_LABEL, LOG_TONE } from './shared/incident-ui';
import { LoadStateComponent } from './shared/load-state.component';
import { SegmentedComponent, SegItem } from './shared/segmented.component';
import { errText } from '../../../data/dop-format';

type Period = 'shift' | 'today' | '7d';
type EntryKind = 'note' | 'issue' | 'call';

const SHIFTS = [
  { id: 'Morning', hours: '06-14' },
  { id: 'Afternoon', hours: '14-22' },
  { id: 'Night', hours: '22-06' },
];

/** Shift log (tender 9.2.1 A/D, 9.3 C): offline reasons, 30-min reviews, operator log and shift handover. */
@Component({
  selector: 'app-incident-shift-log',
  standalone: true,
  imports: [FormsModule, LucideAngularModule, BadgeComponent, CardComponent, EmptyStateComponent, LoadStateComponent, SegmentedComponent, TextDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div class="min-w-0 space-y-4">
        <ui-card title="30-minute vehicle status review" subtitle="Mandatory half-hourly shift check of fleet and offline vehicles (TR-54)">
          <div class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-medium text-ink">Shift: {{ activeShiftLabel() }}</span>
                @if (shiftReview.loadError()) {
                  <ui-badge tone="bad" [dot]="false">Review status could not be loaded</ui-badge>
                  <button type="button" class="btn btn-ghost !h-7 !px-2 text-xs" (click)="shiftReview.refresh()">Retry</button>
                } @else if (shiftReview.due()) {
                  <ui-badge tone="warn" [dot]="false">Review due now</ui-badge>
                } @else if (lastReviewAt()) {
                  <ui-badge tone="good" [dot]="false">Reviewed {{ fmt(lastReviewAt()!) }}</ui-badge>
                } @else {
                  <ui-badge tone="neutral" [dot]="false">Pending</ui-badge>
                }
              </div>
              <span class="text-xs text-ink-muted">
                Offline &gt; 15 min: <strong class="text-ink">{{ offlineOver15().length }}</strong>
                ({{ undocumentedCount() }} undocumented)
              </span>
            </div>
            @if (canWriteShift()) {
              <form class="space-y-2.5" (ngSubmit)="submitStatusReview()">
                <label class="label" for="status-review-text">Review summary</label>
                <textarea
                  id="status-review-text"
                  class="input min-h-[3.75rem]"
                  rows="2"
                  maxlength="400"
                  placeholder="Summary of current vehicle statuses and actions taken..."
                  [ngModel]="reviewText()"
                  (ngModelChange)="reviewText.set($event)"
                  name="reviewText"
                ></textarea>
                <div class="flex justify-end">
                  <button type="submit" class="btn btn-primary" [disabled]="reviewText().trim().length < 3 || busy()">
                    Submit 30-min review
                  </button>
                </div>
              </form>
            }
          </div>
        </ui-card>

        <ui-card title="Vehicles offline > 15 minutes" subtitle="Every vehicle offline past 15 minutes requires a documented reason">
          @if (offlineOver15().length === 0) {
            <p class="text-sm text-ink-muted">No vehicles are currently offline for more than 15 minutes.</p>
          } @else {
            <ul class="divide-y divide-line-soft">
              @for (item of offlineOver15(); track item.v.id) {
                <li class="py-3 first:pt-0 last:pb-0">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-2 text-sm">
                      <span class="font-semibold text-ink">{{ item.v.regNo }}</span>
                      <span class="text-xs text-ink-muted">{{ item.v.routeName || item.v.circle }}</span>
                      <span class="text-xs font-medium text-bad">{{ item.min !== null ? item.min + ' min offline' : 'Offline' }}</span>
                    </div>
                    @if (item.reason) {
                      <ui-badge tone="good" [dot]="false">Documented</ui-badge>
                    } @else {
                      <ui-badge tone="bad" [dot]="false">Undocumented — reason required</ui-badge>
                    }
                  </div>
                  @if (item.reason; as r) {
                    <p class="mt-1 text-sm text-ink-2">{{ r.category }}: {{ r.text }} <span class="text-xs text-ink-muted">— {{ r.by }}, {{ fmt(r.at) }}</span></p>
                  }
                  @if (canWriteShift()) {
                    <form class="mt-2 flex flex-wrap items-center gap-2" (ngSubmit)="saveOfflineReasonFor(item.v)">
                      <select
                        class="input !h-8 w-full text-xs sm:w-52"
                        [attr.aria-label]="'Reason category for ' + item.v.regNo"
                        [ngModel]="draftCategory(item.v.id)"
                        (ngModelChange)="setDraftCategory(item.v.id, $event)"
                        [name]="'cat-' + item.v.id"
                      >
                        @for (c of reasonCategories; track c) { <option [value]="c">{{ c }}</option> }
                      </select>
                      <input
                        type="text"
                        class="input !h-8 min-w-[12rem] flex-1 text-xs"
                        maxlength="300"
                        placeholder="Record reason..."
                        [attr.aria-label]="'Offline reason for ' + item.v.regNo"
                        [ngModel]="draftText(item.v.id)"
                        (ngModelChange)="setDraftText(item.v.id, $event)"
                        [name]="'txt-' + item.v.id"
                      />
                      <button type="submit" class="btn btn-secondary !h-8 !px-3 text-xs" [disabled]="draftText(item.v.id).trim().length < 2 || reasonBusyId() === item.v.id">
                        {{ reasonBusyId() === item.v.id ? 'Saving...' : (item.reason ? 'Update reason' : 'Save reason') }}
                      </button>
                    </form>
                  }
                </li>
              }
            </ul>
          }
        </ui-card>

        @if (canWriteShift()) {
          <ui-card title="Add an entry" subtitle="Notes, issues and calls the next shift should see">
            <form class="space-y-3" (ngSubmit)="addEntry()">
              <div class="flex flex-wrap items-end gap-4">
                <div>
                  <span class="label">Kind</span>
                  <inc-segmented label="Kind of entry" [items]="kindItems" [value]="entryKind()" (valueChange)="entryKind.set($any($event))" />
                </div>
                <div class="w-full sm:w-56">
                  <label class="label" for="log-reg">Vehicle (optional)</label>
                  <input id="log-reg" class="input" list="log-vehicles" maxlength="20" placeholder="Registration no." [ngModel]="entryReg()" (ngModelChange)="entryReg.set($event)" name="reg" />
                  <datalist id="log-vehicles">@for (v of vehicles(); track v) { <option [value]="v"></option> }</datalist>
                </div>
              </div>
              <div>
                <label class="label" for="log-text">Entry</label>
                <textarea id="log-text" class="input min-h-[4.5rem]" rows="3" maxlength="400" [ngModel]="entryText()" (ngModelChange)="entryText.set($event)" name="text"></textarea>
              </div>
              <div class="flex justify-end">
                <button type="submit" class="btn btn-primary" [disabled]="!canAdd() || busy()">Save entry</button>
              </div>
            </form>
          </ui-card>
        }

        <section class="overflow-hidden rounded-xl border border-line bg-surface shadow-card" aria-label="Log entries">
          <div class="space-y-2.5 border-b border-line-soft p-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <inc-segmented label="Period" [items]="periodItems" [value]="period()" (valueChange)="period.set($any($event))" />
              <div class="flex shrink-0 items-center gap-2">
                <button type="button" class="btn btn-secondary !h-9 !px-2.5" (click)="reload.set(reload() + 1)" aria-label="Refresh the log">
                  <lucide-icon [img]="icons.refresh" class="h-4 w-4" aria-hidden="true"></lucide-icon>
                </button>
                <button type="button" class="btn btn-secondary !h-9 !px-3" (click)="exportCsv()">
                  <lucide-icon [img]="icons.download" class="h-4 w-4" aria-hidden="true"></lucide-icon> Export CSV
                </button>
              </div>
            </div>
            <div>
              <inc-segmented label="Kind" [items]="filterItems()" [value]="filter()" (valueChange)="filter.set($event)" />
            </div>
          </div>
          <inc-state [status]="state().status" [hasData]="!!state().data" [error]="state().error" title="The shift log could not be loaded" [rowCount]="6" (retry)="reload.set(reload() + 1)">
            @if (shown().length === 0) {
              <ui-empty title="No entries" text="Nothing was logged in this period. Add an entry above." />
            } @else {
              <ul class="ui-scroll max-h-[min(32rem,55vh)] divide-y divide-line-soft overflow-y-auto">
                @for (e of shown(); track e.id) {
                  <li class="flex gap-4 px-4 py-3" [class.bg-red-wash]="e.kind === 'handover'">
                    <div class="w-24 shrink-0 text-xs text-ink-muted"><p class="font-medium text-ink-2">{{ fmt(e.at) }}</p></div>
                    <div class="min-w-0 flex-1">
                      <p class="flex flex-wrap items-center gap-2 text-sm">
                        <ui-badge [tone]="tone[e.kind]" [dot]="false">{{ label[e.kind] }}</ui-badge>
                        @if (e.regNo) { <span class="font-medium text-ink">{{ e.regNo }}</span> }
                        @if (e.reasonCategory) { <span class="rounded bg-canvas px-1.5 py-0.5 text-xs text-ink-2">{{ e.reasonCategory }}</span> }
                        @if (e.shift) { <span class="text-xs text-ink-muted">{{ e.shift }}</span> }
                        <span class="text-ink-muted">{{ e.by }}</span>
                      </p>
                      <p class="mt-1 text-sm text-ink-2">{{ e.text }}</p>
                    </div>
                  </li>
                }
              </ul>
              <p class="border-t border-line-soft px-4 py-2 text-xs text-ink-muted">
                Showing {{ shown().length }} {{ shown().length === 1 ? 'entry' : 'entries' }}
              </p>
            }
          </inc-state>
        </section>
      </div>

      <div class="xl:sticky xl:top-20">
        <ui-card title="Hand over to the next shift" subtitle="A summary of what is open now">
          <inc-state [status]="state().status" [hasData]="!!state().data" [error]="state().error" title="The hand-over summary could not be loaded" [rowCount]="4" (retry)="reload.set(reload() + 1)">
            @if (state().data; as d) {
              <div class="space-y-4">
                <ol class="grid grid-cols-3 gap-2" aria-label="Shifts">
                  @for (s of shifts; track s.id) {
                    <li class="rounded-lg border px-2 py-1.5 text-center text-xs" [class]="d.shift.startsWith(s.id) ? 'border-ink bg-surface font-semibold text-ink' : 'border-line text-ink-muted'">
                      {{ s.id }}<br />{{ s.hours }}@if (d.shift.startsWith(s.id)) { <span class="sr-only"> (current shift)</span> }
                    </li>
                  }
                </ol>
                <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div><dt class="text-ink-muted">Open incidents</dt><dd class="text-xl font-semibold text-ink">{{ d.handover.incidents }}</dd><dd class="text-xs text-ink-muted">{{ d.handover.escalated }} escalated</dd></div>
                  <div><dt class="text-ink-muted">Alerts not acknowledged</dt><dd class="text-xl font-semibold text-ink">{{ d.handover.alerts }}</dd></div>
                  <div><dt class="text-ink-muted">Open vendor tickets</dt><dd class="text-xl font-semibold text-ink">{{ d.handover.tickets }}</dd></div>
                  <div><dt class="text-ink-muted">Devices critical</dt><dd class="text-xl font-semibold text-ink">{{ d.handover.devices }}</dd></div>
                  @if (d.handover.vehiclesOnTrip !== undefined) {
                    <div><dt class="text-ink-muted">Vehicles on trip</dt><dd class="text-xl font-semibold text-ink">{{ d.handover.vehiclesOnTrip }}</dd></div>
                  }
                  @if (d.handover.delayedOver30Min !== undefined) {
                    <div><dt class="text-ink-muted">Delays &gt; 30 min</dt><dd class="text-xl font-semibold text-ink">{{ d.handover.delayedOver30Min }}</dd></div>
                  }
                </dl>
                @if (d.handover.urgent.length) {
                  <div>
                    <p class="mb-1 text-sm font-medium text-ink">Most urgent</p>
                    <ul class="ui-scroll max-h-44 list-disc space-y-1 overflow-y-auto pl-5 pr-1 text-sm text-ink-2">@for (u of d.handover.urgent; track u) { <li>{{ u }}</li> }</ul>
                  </div>
                }
                @if (canWriteShift()) {
                  <div>
                    <label class="label" for="handover-note">Your note for the next shift (optional)</label>
                    <textarea id="handover-note" class="input min-h-[4.5rem]" rows="3" maxlength="400" [ngModel]="note()" (ngModelChange)="note.set($event)" name="note"></textarea>
                  </div>
                  <button type="button" class="btn btn-primary w-full" [disabled]="busy()" (click)="openHandover()">Hand over the {{ d.shift }} shift</button>
                  @if (confirmHandover()) {
                    <dop-text-dialog [title]="'Hand over the ' + d.shift + ' shift?'" [hint]="handoverHint(d.handover)" action="Hand over" busyLabel="Handing over" [withText]="false" [busy]="busy()"
                      (submit)="handOver(d.shift)" (cancel)="busy() || confirmHandover.set(false)" />
                  }
                }
              </div>
            }
          </inc-state>
        </ui-card>
      </div>
    </div>
  `,
})
export class IncidentShiftLogPage {
  private readonly feed = inject(DopFeed);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  protected readonly shiftReview = inject(ShiftReviewService);
  protected readonly canWriteShift = computed(() => this.auth.hasPermission('Shift', 'WRITE'));

  protected readonly icons = { refresh: RefreshCw, download: Download };
  protected readonly label = LOG_LABEL;
  protected readonly tone = LOG_TONE;
  protected readonly fmt = fmtTime;
  protected readonly shifts = SHIFTS;
  protected readonly reasonCategories = OFFLINE_REASON_CATEGORIES;
  protected readonly kindItems: SegItem[] = (['note', 'issue', 'call'] as EntryKind[]).map(k => ({ id: k, label: LOG_LABEL[k] }));
  protected readonly periodItems: SegItem[] = [
    { id: 'shift', label: 'Last 8 hours' },
    { id: 'today', label: 'Today' },
    { id: '7d', label: 'Last 7 days' },
  ];

  protected readonly now = injectNow(30_000);
  protected readonly period = signal<Period>('shift');
  protected readonly filter = signal('all');
  protected readonly reload = signal(0);
  protected readonly busy = signal(false);
  protected readonly entryKind = signal<EntryKind>('note');
  protected readonly entryReg = signal('');
  protected readonly entryText = signal('');
  protected readonly reviewText = signal('');
  protected readonly note = signal('');
  protected readonly reasonBusyId = signal<string | null>(null);
  private readonly draftCats = signal<Record<string, string>>({});
  private readonly draftTexts = signal<Record<string, string>>({});
  protected readonly canAdd = computed(() => this.entryText().trim().length >= 3);

  // One fetch per open and after saving an offline reason: holding fleetSnapshots$ open would keep a background poll running.
  private readonly fleetReload$ = new Subject<void>();
  private readonly fleet = toSignal(
    this.fleetReload$.pipe(startWith(undefined), switchMap(() => this.feed.fleetSnapshots$.pipe(take(1), catchError(() => of(null))))),
    { initialValue: null }
  );
  protected readonly vehicles = computed(() => (this.fleet()?.vehicles ?? []).map(v => v.regNo).sort());

  private last: ShiftView | null = null;
  protected readonly state = toSignal(
    combineLatest([toObservable(this.period), toObservable(this.reload)]).pipe(
      switchMap(([p]) =>
        loadable(this.feed.shiftLog(p), this.last).pipe(
          map(l => {
            if (l.status === 'ready') this.last = l.data;
            return l;
          })
        )
      )
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<ShiftView> }
  );

  /** Entries saved from this form, shown at once; the list refresh that follows brings the same ids back from the server. */
  private readonly added = signal<LogEntry[]>([]);
  protected readonly entries = computed(() => {
    const server = this.state().data?.entries ?? [];
    const ids = new Set(server.map(e => e.id));
    return [...this.added().filter(e => !ids.has(e.id)), ...server];
  });
  protected readonly activeShiftLabel = computed(() => this.state().data?.shift || this.shiftReview.shift() || 'Active shift');
  protected readonly lastReviewAt = computed(() => this.shiftReview.lastReviewAt() ?? this.state().data?.lastStatusReviewAt ?? null);
  protected readonly offlineOver15 = computed(() => {
    const f = this.fleet();
    const now = this.now();
    if (!f) return [];
    return f.vehicles
      .filter(v => (v.status === 'offline' && v.lastUpdate === 0) || (v.lastUpdate > 0 && now - v.lastUpdate > 15 * 60_000))
      .map(v => ({
        v,
        min: v.lastUpdate > 0 ? Math.max(0, Math.floor((now - v.lastUpdate) / 60_000)) : null,
        reason: v.offlineReason ?? null,
      }));
  });
  protected readonly undocumentedCount = computed(() => this.offlineOver15().filter(x => !x.reason).length);

  protected readonly shown = computed(() => (this.filter() === 'all' ? this.entries() : this.entries().filter(e => e.kind === this.filter())));
  protected readonly filterItems = computed<SegItem[]>(() => {
    const all = this.entries();
    const n = (k: LogEntry['kind']): number => all.filter(e => e.kind === k).length;
    return [
      { id: 'all', label: 'All', count: all.length },
      { id: 'note', label: 'Notes', count: n('note') },
      { id: 'issue', label: 'Issues', count: n('issue') },
      { id: 'call', label: 'Calls', count: n('call') },
      { id: 'offline-reason', label: 'Offline reasons', count: n('offline-reason') },
      { id: 'status-review', label: '30-min reviews', count: n('status-review') },
      { id: 'handover', label: 'Hand-overs', count: n('handover') },
    ];
  });

  protected draftCategory(id: string): string {
    return this.draftCats()[id] ?? OFFLINE_REASON_CATEGORIES[0];
  }
  protected setDraftCategory(id: string, val: string): void {
    this.draftCats.update(m => ({ ...m, [id]: val }));
  }
  protected draftText(id: string): string {
    return this.draftTexts()[id] ?? '';
  }
  protected setDraftText(id: string, val: string): void {
    this.draftTexts.update(m => ({ ...m, [id]: val }));
  }

  protected submitStatusReview(): void {
    const text = this.reviewText().trim();
    if (text.length < 3 || this.busy() || !this.canWriteShift()) return;
    this.busy.set(true);
    this.feed.addLogEntry('status-review', '', text).subscribe({
      next: (entry) => {
        this.busy.set(false);
        this.reviewText.set('');
        this.shiftReview.markSubmitted(entry); // updates the prompt locally; the reload below is the only shift GET
        this.reload.update(n => n + 1);
        this.toast.success('Saved: 30-minute status review logged');
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.toast.error(`The review was not saved. ${errText(e) ? errText(e) : 'Try again.'}`);
      },
    });
  }

  protected saveOfflineReasonFor(v: DopVehicle): void {
    const text = this.draftText(v.id).trim();
    if (text.length < 2 || this.reasonBusyId() || !this.canWriteShift()) return;
    const category = this.draftCategory(v.id);
    this.reasonBusyId.set(v.id);
    this.feed.addLogEntry('offline-reason', v.regNo, text, {
      reasonCategory: category,
      offlineSince: v.lastUpdate || undefined,
    }).subscribe({
      next: () => {
        this.reasonBusyId.set(null);
        this.setDraftText(v.id, '');
        this.fleetReload$.next();
        this.reload.update(n => n + 1);
        this.toast.success(`Offline reason recorded for ${v.regNo}`);
      },
      error: (e: unknown) => {
        this.reasonBusyId.set(null);
        this.toast.error(`Offline reason was not saved. ${errText(e) ? errText(e) : 'Try again.'}`);
      },
    });
  }

  protected addEntry(): void {
    if (!this.canAdd() || this.busy()) return;
    this.busy.set(true);
    this.feed.addLogEntry(this.entryKind(), this.entryReg().trim(), this.entryText().trim()).subscribe({
      next: e => {
        this.added.update(a => [e, ...a]);
        this.busy.set(false);
        this.entryText.set('');
        this.entryReg.set('');
        this.reload.update(n => n + 1);
        this.toast.success('Saved: the entry is in the log');
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.toast.error(`The entry was not saved. ${errText(e) ? errText(e) : 'Nothing was changed; try again.'}`);
      },
    });
  }

  protected readonly confirmHandover = signal(false);

  /** The server recounts on confirm, so re-read the view now to show the same counts in the dialog. */
  protected openHandover(): void {
    this.reload.update(n => n + 1);
    this.confirmHandover.set(true);
  }

  /** What the person is about to put in the log; the log has no way to edit or remove an entry. */
  protected handoverHint(h: { incidents: number; alerts: number; tickets: number; vehiclesOnTrip?: number; delayedOver30Min?: number }): string {
    const note = this.note().trim() ? 'Your note is included.' : 'You have not written a note.';
    // the two trip figures come from the same summary as the tiles; 0 is a real value, a missing one (a server that does not send it) is left out
    const trips = [
      ...(h.vehiclesOnTrip === undefined ? [] : [`${h.vehiclesOnTrip} vehicles on trip`]),
      ...(h.delayedOver30Min === undefined ? [] : [`${h.delayedOver30Min} delayed over 30 min`]),
    ];
    const counts = [`${h.incidents} open incidents`, `${h.alerts} alerts not acknowledged`, `${h.tickets} open vendor tickets`, ...trips].join(', ');
    return `This adds a hand-over entry to the shift log with your name, the time and the summary shown here (${counts}). ${note} An entry cannot be edited or removed afterwards.`;
  }

  protected handOver(shift: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.feed.handOver(this.note().trim()).subscribe({
      next: () => {
        this.busy.set(false);
        this.confirmHandover.set(false);
        this.note.set('');
        this.reload.update(n => n + 1);
        this.shiftReview.refresh();
        this.toast.success(`Handed over: the ${shift} shift is in the log`);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.confirmHandover.set(false);
        this.toast.error(`The hand-over was not saved. ${errText(e) ? errText(e) : 'Try again.'}`);
      },
    });
  }

  protected exportCsv(): void {
    const rows = this.shown();
    if (rows.length === 0) {
      this.toast.show('Nothing to export: the log is empty for this view', 'info');
      return;
    }
    const csv = toCsv(['Time', 'Shift', 'By', 'Kind', 'Vehicle', 'Category', 'Entry'], rows.map(e => [fmtTime(e.at), e.shift ?? '', e.by, LOG_LABEL[e.kind], e.regNo, e.reasonCategory ?? '', e.text]));
    downloadCsv(`shift-log-${new Date(this.feed.now()).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`, csv);
    this.toast.success(`Exported: ${rows.length} entries`);
  }
}
