import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Download, LucideAngularModule, RefreshCw } from 'lucide-angular';
import { combineLatest, map, switchMap } from 'rxjs';
import { downloadCsv, toCsv } from '../../../data/csv';
import { DopFeed } from '../../../data/dop-feed';
import { loadable, Loadable } from '../../../data/dop-load';
import { LogEntry, ShiftView } from '../../../data/dop.models';
import { BadgeComponent, CardComponent, EmptyStateComponent, ToastService } from '../../../ui';
import { fmtTime, LOG_LABEL, LOG_TONE } from './shared/incident-ui';
import { LoadStateComponent } from './shared/load-state.component';
import { SegmentedComponent, SegItem } from './shared/segmented.component';

type Period = 'shift' | 'today' | '7d';
type EntryKind = Exclude<LogEntry['kind'], 'handover'>;

const SHIFTS = [
  { id: 'Morning', hours: '06-14' },
  { id: 'Afternoon', hours: '14-22' },
  { id: 'Night', hours: '22-06' },
];

/** Shift log (tender 9.2.1 D, 9.3 C): what the operators did, and the hand-over to the next shift. */
@Component({
  selector: 'app-incident-shift-log',
  standalone: true,
  imports: [FormsModule, LucideAngularModule, BadgeComponent, CardComponent, EmptyStateComponent, LoadStateComponent, SegmentedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div class="min-w-0 space-y-4">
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
                </dl>
                @if (d.handover.urgent.length) {
                  <div>
                    <p class="mb-1 text-sm font-medium text-ink">Most urgent</p>
                    <ul class="ui-scroll max-h-44 list-disc space-y-1 overflow-y-auto pl-5 pr-1 text-sm text-ink-2">@for (u of d.handover.urgent; track u) { <li>{{ u }}</li> }</ul>
                  </div>
                }
                <div>
                  <label class="label" for="handover-note">Your note for the next shift (optional)</label>
                  <textarea id="handover-note" class="input min-h-[4.5rem]" rows="3" maxlength="400" [ngModel]="note()" (ngModelChange)="note.set($event)" name="note"></textarea>
                </div>
                <button type="button" class="btn btn-primary w-full" [disabled]="busy()" (click)="handOver(d.shift)">Hand over the {{ d.shift }} shift</button>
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
  private readonly toast = inject(ToastService);

  protected readonly icons = { refresh: RefreshCw, download: Download };
  protected readonly label = LOG_LABEL;
  protected readonly tone = LOG_TONE;
  protected readonly fmt = fmtTime;
  protected readonly shifts = SHIFTS;
  protected readonly kindItems: SegItem[] = (['note', 'issue', 'call'] as EntryKind[]).map(k => ({ id: k, label: LOG_LABEL[k] }));
  protected readonly periodItems: SegItem[] = [
    { id: 'shift', label: 'Last 8 hours' },
    { id: 'today', label: 'Today' },
    { id: '7d', label: 'Last 7 days' },
  ];

  protected readonly period = signal<Period>('shift');
  protected readonly filter = signal('all');
  protected readonly reload = signal(0);
  protected readonly busy = signal(false);
  protected readonly entryKind = signal<EntryKind>('note');
  protected readonly entryReg = signal('');
  protected readonly entryText = signal('');
  protected readonly note = signal('');
  protected readonly canAdd = computed(() => this.entryText().trim().length >= 3);

  protected readonly vehicles = toSignal(this.feed.fleet$.pipe(map(f => f.vehicles.map(v => v.regNo).sort())), { initialValue: [] as string[] });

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

  protected readonly entries = computed(() => this.state().data?.entries ?? []);
  protected readonly shown = computed(() => (this.filter() === 'all' ? this.entries() : this.entries().filter(e => e.kind === this.filter())));
  protected readonly filterItems = computed<SegItem[]>(() => {
    const all = this.entries();
    const n = (k: LogEntry['kind']): number => all.filter(e => e.kind === k).length;
    return [
      { id: 'all', label: 'All', count: all.length },
      { id: 'note', label: 'Notes', count: n('note') },
      { id: 'issue', label: 'Issues', count: n('issue') },
      { id: 'call', label: 'Calls', count: n('call') },
      { id: 'handover', label: 'Hand-overs', count: n('handover') },
    ];
  });

  protected addEntry(): void {
    if (!this.canAdd() || this.busy()) return;
    this.busy.set(true);
    this.feed.addLogEntry(this.entryKind(), this.entryReg().trim(), this.entryText().trim()).subscribe({
      next: () => {
        this.busy.set(false);
        this.entryText.set('');
        this.entryReg.set('');
        this.reload.update(n => n + 1);
        this.toast.success('Saved: the entry is in the log');
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.toast.error(`The entry was not saved. ${e instanceof Error && e.message ? e.message : 'Nothing was changed; try again.'}`);
      },
    });
  }

  protected handOver(shift: string): void {
    this.busy.set(true);
    this.feed.handOver(this.note().trim()).subscribe({
      next: () => {
        this.busy.set(false);
        this.note.set('');
        this.reload.update(n => n + 1);
        this.toast.success(`Handed over: the ${shift} shift is in the log`);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.toast.error(`The hand-over was not saved. ${e instanceof Error && e.message ? e.message : 'Try again.'}`);
      },
    });
  }

  protected exportCsv(): void {
    const rows = this.shown();
    if (rows.length === 0) {
      this.toast.show('Nothing to export: the log is empty for this view', 'info');
      return;
    }
    const csv = toCsv(['Time', 'By', 'Kind', 'Vehicle', 'Entry'], rows.map(e => [fmtTime(e.at), e.by, LOG_LABEL[e.kind], e.regNo, e.text]));
    downloadCsv(`shift-log-${new Date(this.feed.now()).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`, csv);
    this.toast.success(`Exported: ${rows.length} entries`);
  }
}
