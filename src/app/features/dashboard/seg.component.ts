import { booleanAttribute, ChangeDetectionStrategy, Component, input, model } from '@angular/core';

export interface SegOption<T extends string | number> {
  value: T;
  label: string;
}

/** A small segmented control matching Overview's period bar: uniform h-8, surface border, brand-red active pill. */
@Component({
  selector: 'dash-seg',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-block max-w-full' },
  template: `
    <div role="group" [attr.aria-label]="label()" class="inline-flex max-w-full flex-wrap items-center rounded-lg border border-line bg-surface p-0.5 shadow-card">
      @for (o of options(); track o.value) {
        <button type="button"
          [class]="(compact() ? 'h-8 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors ' : 'h-8 whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition-colors ') + (value() === o.value ? 'bg-red text-white font-semibold' : 'text-ink-2 hover:bg-line-soft hover:text-ink')"
          [attr.aria-pressed]="value() === o.value" (click)="value.set(o.value)">{{ o.label }}</button>
      }
    </div>
  `,
})
export class DashSegComponent<T extends string | number> {
  readonly options = input.required<SegOption<T>[]>();
  readonly label = input('');
  readonly compact = input(false, { transform: booleanAttribute });
  readonly value = model.required<T>();
}
