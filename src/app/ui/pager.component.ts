import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ChevronLeft, ChevronRight, LucideAngularModule } from 'lucide-angular';

/** Pager for lists the server sends one page at a time. Pages start at 1. */
@Component({
  selector: 'ui-pager',
  standalone: true,
  imports: [LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink-2">
      <span>{{ from() }}–{{ to() }} of {{ total() }}</span>
      <div class="flex items-center gap-1">
        <button type="button" class="btn btn-ghost !h-9 !px-2" [disabled]="page() <= 1" (click)="pageChange.emit(page() - 1)" aria-label="Previous page">
          <lucide-icon [img]="icons.prev" class="h-4 w-4"></lucide-icon>
        </button>
        <span class="min-w-[5.5rem] text-center">Page {{ page() }} of {{ pages() }}</span>
        <button type="button" class="btn btn-ghost !h-9 !px-2" [disabled]="page() >= pages()" (click)="pageChange.emit(page() + 1)" aria-label="Next page">
          <lucide-icon [img]="icons.next" class="h-4 w-4"></lucide-icon>
        </button>
      </div>
    </div>
  `,
})
export class PagerComponent {
  readonly page = input(1);
  readonly pageSize = input(25);
  readonly total = input(0);
  readonly pageChange = output<number>();

  protected readonly icons = { prev: ChevronLeft, next: ChevronRight };
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
  protected readonly from = computed(() => (this.total() ? (this.page() - 1) * this.pageSize() + 1 : 0));
  protected readonly to = computed(() => Math.min(this.total(), this.page() * this.pageSize()));
}
