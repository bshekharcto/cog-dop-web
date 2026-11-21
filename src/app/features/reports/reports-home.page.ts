import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ChevronRight, LucideAngularModule, Search } from 'lucide-angular';
import { REPORTS, REPORT_GROUPS, ReportDef } from '../../data/report-defs';
import { CardComponent, EmptyStateComponent } from '../../ui';
import { ReportTabsComponent } from './report-parts';

/** The report list: every standard report, grouped, with a search box. */
@Component({
  selector: 'app-reports-home',
  standalone: true,
  imports: [RouterLink, LucideAngularModule, CardComponent, EmptyStateComponent, ReportTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-report-tabs />
      <div class="flex flex-wrap items-center gap-3">
        <div class="relative w-full max-w-md">
          <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true"></lucide-icon>
          <input type="search" class="input pl-9" placeholder="Search reports" aria-label="Search reports" autocomplete="off"
            [value]="query()" (input)="query.set($any($event.target).value)" />
        </div>
        <p class="text-sm text-ink-muted">{{ count() }} of {{ total }} reports.</p>
      </div>

      @for (g of groups(); track g.title) {
        <ui-card [title]="g.title" [subtitle]="g.items.length + (g.items.length === 1 ? ' report' : ' reports')" flush>
          <ul class="grid md:grid-cols-2">
            @for (r of g.items; track r.id) {
              <li class="border-t border-line-soft first:border-t-0 md:[&:nth-child(2)]:border-t-0">
                <a [routerLink]="['/reports', r.id]" class="group flex items-center gap-3 px-5 py-3.5 hover:bg-line-soft">
                  <span class="min-w-0 flex-1">
                    <span class="block text-sm font-semibold text-ink group-hover:text-red">{{ r.title }}</span>
                    <span class="mt-0.5 block text-sm text-ink-muted">{{ r.about }}</span>
                  </span>
                  <lucide-icon [img]="icons.go" class="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true"></lucide-icon>
                </a>
              </li>
            }
          </ul>
        </ui-card>
      } @empty {
        <ui-card>
          <ui-empty title="No report matches" text="Try a shorter word, for example delay, alert or device.">
            <button type="button" class="btn btn-secondary" (click)="query.set('')">Clear search</button>
          </ui-empty>
        </ui-card>
      }
    </div>
  `,
})
export class ReportsHomePage {
  protected readonly icons = { search: Search, go: ChevronRight };
  protected readonly total = REPORTS.length;
  protected readonly query = signal('');
  protected readonly groups = computed(() => {
    const q = this.query().trim().toLowerCase();
    const hit = (r: ReportDef): boolean => !q || `${r.title} ${r.about} ${r.group}`.toLowerCase().includes(q);
    return REPORT_GROUPS.map(title => ({ title, items: REPORTS.filter(r => r.group === title && hit(r)) })).filter(g => g.items.length > 0);
  });
  protected readonly count = computed(() => this.groups().reduce((n, g) => n + g.items.length, 0));
}
