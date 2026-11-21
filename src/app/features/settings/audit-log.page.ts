import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ColDef } from 'ag-grid-community';
import { Download, Search } from 'lucide-angular';
import { LucideAngularModule } from 'lucide-angular';
import { catchError, firstValueFrom, of, switchMap, tap } from 'rxjs';
import { downloadCsv, toCsv } from '../../data/csv';
import { DopFeed } from '../../data/dop-feed';
import { AUDIT_ACTION_LABEL, AuditAction, AuditEntry, AuditList, AuditQuery } from '../../data/settings.models';
import { CardComponent, DataGridComponent, DateRange, DateRangeComponent, EmptyStateComponent, Opt, PagerComponent, SelectComponent, TONE_CLASS, ToastService } from '../../ui';

const PAGE_SIZE = 25;
const ACTION_OPTS: Opt[] = (Object.keys(AUDIT_ACTION_LABEL) as AuditAction[]).map(a => ({ value: a, label: AUDIT_ACTION_LABEL[a] }));
const RESULT_OPTS: Opt[] = [
  { value: 'success', label: 'Success' },
  { value: 'denied', label: 'Denied' },
];
const stamp = (at: number): string => {
  const d = new Date(at);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${p(d.getDate())} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}`;
};

@Component({
  selector: 'app-audit-log-page',
  standalone: true,
  imports: [CardComponent, DataGridComponent, DateRangeComponent, EmptyStateComponent, PagerComponent, SelectComponent, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <ui-card>
        <!-- two rows: what to look for, then which result and when -->
        <div class="grid items-center gap-3 lg:grid-cols-12">
          <div class="relative lg:col-span-5">
            <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"></lucide-icon>
            <input id="audit-q" class="input !pl-9" type="search" placeholder="Search user, object or source" aria-label="Search user, object or source" [value]="q()" (input)="setQ($event)" />
          </div>
          <div class="lg:col-span-3"><ui-select label="User" placeholder="All users" [options]="userOpts()" [value]="user()" (valueChange)="set(user, $event)" [clearable]="true" /></div>
          <div class="lg:col-span-4"><ui-select label="Action" placeholder="All actions" [options]="actionOpts" [value]="action()" (valueChange)="set(action, $event)" [clearable]="true" /></div>

          <div class="lg:col-span-3"><ui-select label="Result" placeholder="Any result" [options]="resultOpts" [value]="result()" (valueChange)="set(result, $event)" [clearable]="true" /></div>
          <div class="lg:col-span-4"><ui-date-range label="Date range" [from]="from()" [to]="to()" (rangeChange)="setRange($event)" /></div>
          <div class="flex items-center justify-end gap-2 lg:col-span-5">
            @if (filtered()) { <button type="button" class="btn btn-ghost" (click)="clear()">Clear filters</button> }
            <button type="button" class="btn btn-secondary" [disabled]="exporting() || !res()?.total" (click)="exportCsv()">
              <lucide-icon [img]="icons.download" class="h-4 w-4"></lucide-icon>
              {{ exporting() ? 'Preparing…' : 'Export CSV' }}
            </button>
          </div>
        </div>
      </ui-card>

      <ui-card flush>
        @if (error()) {
          <ui-empty title="The audit log could not be loaded" text="Check your connection and change a filter to try again." />
        } @else if (res()) {
@let r = res()!;
          @if (r.total === 0) {
            <ui-empty title="No entries match" text="Widen the date range or clear a filter." />
          } @else {
            <ui-grid [rows]="r.rows" [columns]="cols" paging="none" [autoHeight]="true" [rowId]="rowId" />
            <ui-pager [page]="page() + 1" [pageSize]="size" [total]="r.total" (pageChange)="page.set($event - 1)" />
          }
        } @else {
          <p class="p-6 text-sm text-ink-muted" role="status">Loading the audit log…</p>
        }
      </ui-card>
    </div>
  `,
})
export class AuditLogPage {
  private readonly feed = inject(DopFeed);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly icons = { download: Download, search: Search };
  readonly actionOpts = ACTION_OPTS;
  readonly resultOpts = RESULT_OPTS;
  readonly size = PAGE_SIZE;

  readonly q = signal('');
  readonly user = signal('');
  readonly action = signal('');
  readonly result = signal('');
  readonly from = signal('');
  readonly to = signal('');
  readonly page = signal(0);

  readonly res = signal<AuditList | null>(null);
  readonly error = signal(false);
  readonly exporting = signal(false);
  private readonly users = signal<string[]>([]);
  readonly userOpts = computed<Opt[]>(() => this.users().map(u => ({ value: u, label: u })));
  readonly filtered = computed(() => !!(this.q() || this.user() || this.action() || this.result() || this.from() || this.to()));

  private readonly query = computed<AuditQuery>(() => ({
    page: this.page(),
    size: PAGE_SIZE,
    q: this.q(),
    user: this.user(),
    action: this.action() as AuditAction | '',
    result: this.result() as AuditQuery['result'],
    from: this.from(),
    to: this.to(),
  }));

  readonly rowId = (p: { data: AuditEntry }): string => p.data.id;
  readonly cols: ColDef<AuditEntry>[] = [
    { headerName: 'Time', field: 'at', width: 170, valueFormatter: p => stamp(p.value as number) },
    { headerName: 'User', field: 'user', width: 170 },
    { headerName: 'Role', field: 'role', width: 150 },
    { headerName: 'Action', field: 'action', width: 200, valueFormatter: p => AUDIT_ACTION_LABEL[p.value as AuditAction] },
    { headerName: 'Object', field: 'object', flex: 1, minWidth: 220 },
    {
      headerName: 'Result', field: 'result', width: 130,
      cellRenderer: (p: { value: string }) => {
        const ok = p.value === 'success';
        return `<span class="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${ok ? TONE_CLASS.good : TONE_CLASS.bad}"><span class="h-1.5 w-1.5 rounded-full bg-current"></span>${ok ? 'Success' : 'Denied'}</span>`;
      },
    },
    { headerName: 'Source', field: 'source', width: 190 },
  ];

  constructor() {
    toObservable(this.query)
      .pipe(
        tap(() => this.error.set(false)),
        switchMap(q =>
          this.feed.auditLog(q).pipe(
            catchError(() => {
              this.error.set(true);
              return of(null);
            })
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(r => {
        if (!r) return;
        this.res.set(r);
        if (r.users.length) this.users.set(r.users);
      });
  }

  /** Changing a filter goes back to the first page. */
  set(s: { set(v: string): void }, v: string): void {
    s.set(v);
    this.page.set(0);
  }
  setQ(e: Event): void { this.set(this.q, (e.target as HTMLInputElement).value); }
  setRange(r: DateRange): void {
    this.from.set(r.from);
    this.to.set(r.to);
    this.page.set(0);
  }
  clear(): void {
    [this.q, this.user, this.action, this.result, this.from, this.to].forEach(s => s.set(''));
    this.page.set(0);
  }

  /** Every row of the current filter, page by page, then one file. */
  async exportCsv(): Promise<void> {
    this.exporting.set(true);
    try {
      const rows: AuditEntry[] = [];
      for (let page = 0; page < 50; page++) {
        const part = await firstValueFrom(this.feed.auditLog({ ...this.query(), page, size: 100 }));
        rows.push(...part.rows);
        if (rows.length >= part.total || !part.rows.length) break;
      }
      downloadCsv(
        'audit-log.csv',
        toCsv(
          ['Time', 'User', 'Role', 'Action', 'Object', 'Result', 'Source'],
          rows.map(r => [new Date(r.at).toISOString(), r.user, r.role, AUDIT_ACTION_LABEL[r.action], r.object, r.result, r.source])
        )
      );
      this.toast.success(`Exported ${rows.length} entries`);
    } catch {
      this.toast.error('Not exported. The log could not be read. Try again.');
    } finally {
      this.exporting.set(false);
    }
  }
}
