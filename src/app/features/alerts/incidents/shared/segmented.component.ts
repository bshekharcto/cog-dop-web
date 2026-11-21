import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';

export interface SegItem {
  id: string;
  label: string;
  count?: number | null;
}

/** A row of exclusive choices (status, period, role). Real buttons, selected state is also announced. */
@Component({
  selector: 'inc-segmented',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="inline-flex flex-wrap gap-0.5 rounded-lg bg-line-soft p-0.5" role="group" [attr.aria-label]="label()">
      @for (it of items(); track it.id) {
        <button type="button" [attr.aria-pressed]="value() === it.id" (click)="value.set(it.id)"
          class="h-8 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors"
          [class]="value() === it.id ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:text-ink'">
          {{ it.label }}@if (it.count != null) { <span class="ml-1.5 text-xs text-ink-muted">{{ it.count }}</span> }
        </button>
      }
    </div>
  `,
})
export class SegmentedComponent {
  readonly items = input.required<SegItem[]>();
  readonly label = input('');
  readonly value = model('');
}
