import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';

export interface SegOption<T extends string | number> {
  value: T;
  label: string;
}

/** A small segmented control: one choice of a few. */
@Component({
  selector: 'dash-seg',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-block' },
  template: `
    <div role="group" [attr.aria-label]="label()" class="inline-flex rounded-lg border border-line bg-surface p-0.5">
      @for (o of options(); track o.value) {
        <button type="button" class="h-8 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors"
          [class]="value() === o.value ? 'bg-red text-white' : 'text-ink-2 hover:bg-line-soft'"
          [attr.aria-pressed]="value() === o.value" (click)="value.set(o.value)">{{ o.label }}</button>
      }
    </div>
  `,
})
export class DashSegComponent<T extends string | number> {
  readonly options = input.required<SegOption<T>[]>();
  readonly label = input('');
  readonly value = model.required<T>();
}
