import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { DopFeed } from '../../data/dop-feed';
import { REPORTS, reportById } from '../../data/report-defs';
import { Frequency, ReportSchedule, ReportScheduleService } from '../../data/report-schedule.service';
import { CardComponent, EmptyStateComponent, Opt, SelectComponent, ToastService } from '../../ui';
import { ReportTabsComponent } from './report-parts';
import { downloadPdf } from './report-file';
import { lastPeriod, periodText } from './report-util';

const FREQ_LABEL: Record<Frequency, string> = { daily: 'Every day', weekly: 'Every Monday', monthly: 'First day of the month' };

/**
 * Scheduled reports (tender 9.2.1 D): the reports that should be made by themselves. Sample: the
 * list stays in this browser and nothing is e-mailed; "Make now" does use the sample feed.
 */
@Component({
  selector: 'app-report-schedules',
  standalone: true,
  imports: [CardComponent, EmptyStateComponent, SelectComponent, ReportTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-report-tabs />
      <ui-card title="New schedule" subtitle="Saved on the server; automatic e-mail dispatch starts once report scheduler jobs are enabled.">
        <form class="grid gap-4 md:grid-cols-2 xl:grid-cols-4" (submit)="$event.preventDefault(); add()">
          <div><span class="label">Report</span><ui-select label="Report" [options]="reportOptions" [value]="reportId()" (valueChange)="reportId.set($event || first)" /></div>
          <div><span class="label">Route</span><ui-select label="Route" placeholder="All routes" [clearable]="true" [options]="routeOptions()" [value]="routeId()" (valueChange)="routeId.set($event)" /></div>
          <div><span class="label">How often</span><ui-select label="How often" [options]="freqOptions" [value]="frequency()" (valueChange)="setFrequency($event)" /></div>
          <div>
            <label class="label" for="sched-time">Ready by</label>
            <input id="sched-time" type="time" class="input" [value]="time()" (input)="time.set($any($event.target).value)" />
          </div>
          <div class="md:col-span-2 xl:col-span-4">
            <label class="label" for="sched-to">Send to (e-mail addresses, separated by commas)</label>
            <input id="sched-to" type="text" class="input" autocomplete="off" placeholder="manager@example.com, circle@example.com"
              [value]="recipients()" (input)="recipients.set($any($event.target).value)" [attr.aria-describedby]="problem() ? 'sched-why' : null" />
          </div>
          <div class="flex flex-wrap items-center gap-3 md:col-span-2 xl:col-span-4">
            <button type="submit" class="btn btn-primary" [disabled]="!!problem()">Add schedule</button>
            @if (problem() && recipients().length) { <span id="sched-why" class="text-sm text-ink-muted">{{ problem() }}</span> }
          </div>
        </form>
      </ui-card>

      <ui-card title="Saved schedules" [subtitle]="schedules().length + (schedules().length === 1 ? ' schedule' : ' schedules')" flush>
        @if (schedules().length) {
          <div class="overflow-x-auto">
            <table class="w-full min-w-[44rem] text-sm">
              <thead>
                <tr class="bg-canvas text-left">
                  <th scope="col" class="th-muted px-5 py-2.5">Report</th>
                  <th scope="col" class="th-muted px-3 py-2.5">Route</th>
                  <th scope="col" class="th-muted px-3 py-2.5">How often</th>
                  <th scope="col" class="th-muted px-3 py-2.5">Ready by</th>
                  <th scope="col" class="th-muted px-3 py-2.5">Send to</th>
                  <th scope="col" class="px-5 py-2.5"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (s of schedules(); track s.id) {
                  <tr class="border-t border-line-soft">
                    <td class="px-5 py-3 font-medium text-ink">{{ nameOf(s.reportId) }}</td>
                    <td class="px-3 py-3">{{ routeLabel(s.routeId) }}</td>
                    <td class="px-3 py-3">{{ freqLabel[s.frequency] }}</td>
                    <td class="px-3 py-3">{{ s.time }}</td>
                    <td class="max-w-64 truncate px-3 py-3" [title]="s.recipients">{{ s.recipients }}</td>
                    <td class="whitespace-nowrap px-5 py-3 text-right">
                      <button type="button" class="btn btn-secondary" [disabled]="!!busy()" (click)="runNow(s)">{{ busy() === s.id ? 'Preparing' : 'Make now (PDF)' }}</button>
                      <button type="button" class="btn btn-ghost" (click)="remove(s)" [attr.aria-label]="'Remove schedule for ' + nameOf(s.reportId)">Remove</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <ui-empty title="No schedules yet" text="Fill in the form above and press Add schedule." />
        }
      </ui-card>
    </div>
  `,
})
export class ReportSchedulesPage {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);
  private readonly store = inject(ReportScheduleService);

  protected readonly freqLabel = FREQ_LABEL;
  protected readonly first = REPORTS[0].id;
  protected readonly reportOptions: Opt[] = REPORTS.map(r => ({ value: r.id, label: r.title, hint: r.group }));
  protected readonly freqOptions: Opt[] = (Object.keys(FREQ_LABEL) as Frequency[]).map(f => ({ value: f, label: FREQ_LABEL[f] }));
  private readonly routes = toSignal(this.feed.routes().pipe(catchError(() => of([]))), { initialValue: [] });
  protected readonly routeOptions = computed<Opt[]>(() => this.routes().map(r => ({ value: r.id, label: r.name })));

  protected readonly schedules = signal<ReportSchedule[]>(this.store.list());
  protected readonly busy = signal('');
  protected readonly reportId = signal(this.first);
  protected readonly routeId = signal('');
  protected readonly frequency = signal<Frequency>('daily');
  protected readonly time = signal('09:00');
  protected readonly recipients = signal('');

  constructor() {
    this.store.load().subscribe(rows => this.schedules.set(rows));
  }

  /** Why "Add schedule" is switched off, or '' when the form is fine. */
  protected readonly problem = computed(() => {
    const list = this.recipients().split(/[,;]/).map(a => a.trim()).filter(a => a.length > 0);
    if (!list.length) return 'Type at least one e-mail address in "Send to".';
    const bad = list.find(a => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(a));
    if (bad) return `"${bad}" is not a valid e-mail address. Separate addresses with commas.`;
    return /^\d\d:\d\d$/.test(this.time()) ? '' : 'Set the time in "Ready by".';
  });

  protected setFrequency(v: string): void {
    this.frequency.set((v || 'daily') as Frequency);
  }

  protected nameOf(id: string): string {
    return reportById(id)?.title ?? id;
  }

  protected routeLabel(id: string): string {
    return this.routes().find(r => r.id === id)?.name ?? 'All routes';
  }

  protected add(): void {
    if (this.problem()) return;
    this.store.create({ reportId: this.reportId(), routeId: this.routeId(), frequency: this.frequency(), time: this.time(), recipients: this.recipients().trim() }).subscribe({
      next: created => {
        this.schedules.update(list => [...list.filter(x => x.id !== created.id), created]);
        this.recipients.set('');
        this.toast.success('Schedule added');
      },
      error: () => this.toast.error('Could not save schedule. Try again.'),
    });
  }

  protected remove(s: ReportSchedule): void {
    this.store.delete(s.id).subscribe({
      next: () => {
        this.schedules.update(list => list.filter(x => x.id !== s.id));
        this.toast.success('Schedule removed');
      },
      error: () => this.toast.error('Could not remove schedule. Try again.'),
    });
  }

  /** Makes the report this schedule would send: the last full day, week or month. */
  protected runNow(s: ReportSchedule): void {
    const def = reportById(s.reportId);
    if (!def || this.busy()) return;
    const { from, to } = lastPeriod(s.frequency);
    this.busy.set(s.id);
    this.feed.report(def.id, { from, to, routeId: s.routeId }).subscribe({
      next: res => {
        downloadPdf(def, res, { period: periodText(from, to), filters: s.routeId ? ['Route: ' + this.routeLabel(s.routeId)] : [] });
        this.busy.set('');
        this.toast.success('PDF downloaded');
      },
      error: () => {
        this.busy.set('');
        this.toast.error(`${def.title} could not be prepared. Try again.`);
      },
    });
  }
}
