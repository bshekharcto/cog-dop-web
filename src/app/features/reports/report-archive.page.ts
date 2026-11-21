import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DopFeed } from '../../data/dop-feed';
import { REPORTS, ReportDef, dayText, reportById } from '../../data/report-defs';
import { CardComponent, Opt, SelectComponent, ToastService } from '../../ui';
import { ReportTabsComponent } from './report-parts';
import { downloadCsv, downloadPdf } from './report-file';
import { addDays, periodText, startOfDay } from './report-util';

interface Entry {
  label: string;
  from: number;
  to: number;
}

/** Archive: open or download a report for any past day, week (Monday to Sunday) or month, for all routes. */
@Component({
  selector: 'app-report-archive',
  standalone: true,
  imports: [RouterLink, CardComponent, SelectComponent, ReportTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-report-tabs />
      <div class="flex flex-wrap items-end gap-4">
        <div class="w-full max-w-sm">
          <span class="label">Report</span>
          <ui-select label="Report" [options]="options" [value]="reportId()" (valueChange)="reportId.set($event || first)" />
        </div>
        <p class="pb-2 text-sm text-ink-muted">Past periods, for all circles and routes. The PDF is the one e-mailed to the control room.</p>
      </div>

      @for (g of groups; track g.title) {
        <ui-card [title]="g.title" flush>
          <ul>
            @for (e of g.items; track e.from) {
              <li class="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-5 py-3 first:border-t-0">
                <span class="text-sm text-ink">{{ e.label }}</span>
                <span class="flex gap-2">
                  <a class="btn btn-secondary" [routerLink]="['/reports', reportId()]" [queryParams]="{ from: e.from, to: e.to }" [attr.aria-label]="'Open ' + def().title + ' for ' + e.label">Open</a>
                  @for (k of kinds; track k) {
                    <button type="button" class="btn btn-ghost" [disabled]="!!busy()" (click)="save(e, k)" [attr.aria-label]="'Download ' + k.toUpperCase() + ' for ' + e.label">
                      {{ busy() === key(e, k) ? 'Preparing' : k.toUpperCase() }}
                    </button>
                  }
                </span>
              </li>
            }
          </ul>
        </ui-card>
      }
    </div>
  `,
})
export class ReportArchivePage {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);
  protected readonly options: Opt[] = REPORTS.map(r => ({ value: r.id, label: r.title, hint: r.group }));
  protected readonly first = REPORTS[0].id;
  protected readonly reportId = signal(this.first);
  protected readonly def = computed<ReportDef>(() => reportById(this.reportId()) ?? REPORTS[0]);
  protected readonly kinds = ['csv', 'pdf'] as const;
  /** The file being made ("<from>-<kind>"), so only that button waits. */
  protected readonly busy = signal('');
  protected readonly groups = buildGroups();

  protected key(e: Entry, k: string): string {
    return `${e.from}-${k}`;
  }

  protected save(e: Entry, kind: 'csv' | 'pdf'): void {
    if (this.busy()) return;
    const def = this.def();
    this.busy.set(this.key(e, kind));
    this.feed.report(def.id, { from: e.from, to: e.to, routeId: '' }).subscribe({
      next: res => {
        const ctx = { period: periodText(e.from, e.to), filters: [] };
        if (kind === 'pdf') downloadPdf(def, res, ctx);
        else downloadCsv(def, res, ctx);
        this.busy.set('');
        this.toast.success(`${kind.toUpperCase()} downloaded`);
      },
      error: () => {
        this.busy.set('');
        this.toast.error(`${def.title} for ${e.label} could not be prepared. Try again.`);
      },
    });
  }
}

function buildGroups(): { title: string; items: Entry[] }[] {
  const today = startOfDay(Date.now());
  const daily: Entry[] = [];
  for (let i = 1; i <= 7; i++) {
    const d = addDays(today, -i);
    daily.push({ label: periodText(d, addDays(d, 1)), from: d, to: addDays(d, 1) });
  }
  const weekly: Entry[] = [];
  const monday = addDays(today, -((new Date(today).getDay() + 6) % 7));
  for (let i = 1; i <= 4; i++) {
    const s = addDays(monday, -7 * i);
    weekly.push({ label: `${dayText(s)} to ${dayText(addDays(s, 6))}`, from: s, to: addDays(s, 7) });
  }
  const monthly: Entry[] = [];
  const now = new Date(today);
  for (let i = 1; i <= 3; i++) {
    const s = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const e = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    monthly.push({ label: s.toLocaleString('en-GB', { month: 'long', year: 'numeric' }), from: s.getTime(), to: e.getTime() });
  }
  return [
    { title: 'Daily (ready before 09:00 each day)', items: daily },
    { title: 'Weekly (Monday to Sunday)', items: weekly },
    { title: 'Monthly', items: monthly },
  ];
}
