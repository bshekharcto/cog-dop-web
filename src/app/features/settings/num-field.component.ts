import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

/** A labelled number input with a unit, helper text and an error line. */
@Component({
  selector: 'app-num-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div>
      <label class="label" [attr.for]="id()">{{ label() }}</label>
      <div class="relative">
        <input [id]="id()" type="number" inputmode="decimal" class="input pr-14 tabular-nums" [class.!border-bad]="!!error()"
          [value]="value()" [min]="min()" [max]="max()" [step]="step()"
          [attr.aria-invalid]="error() ? 'true' : null" [attr.aria-describedby]="id() + '-d'"
          (input)="changed.emit(num($event))" />
        <span class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-muted">{{ unit() }}</span>
      </div>
      <p [id]="id() + '-d'" class="mt-1 text-xs" [class.text-bad]="!!error()" [class.text-ink-muted]="!error()">{{ error() || help() }}</p>
    </div>
  `,
})
export class NumFieldComponent {
  readonly label = input.required<string>();
  readonly unit = input('');
  readonly help = input('');
  readonly value = input.required<number>();
  readonly min = input(0);
  readonly max = input(1000);
  readonly step = input(1);
  readonly error = input('');
  readonly changed = output<number>();
  readonly id = computed(() => 'f-' + this.label().toLowerCase().replace(/[^a-z0-9]+/g, '-'));

  num(e: Event): number {
    const v = (e.target as HTMLInputElement).value;
    return v === '' ? NaN : Number(v);
  }
}
