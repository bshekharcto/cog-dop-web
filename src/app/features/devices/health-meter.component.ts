import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TONE_SOLID } from '../../ui';
import { MAX_SIGNAL } from '../../data/dop-device-rules';
import { NOT_REPORTED, batteryPct, batteryTone, signalBars, signalTone } from './device-meta';

/** A small meter for a device reading: signal as five bars, battery as a bar with volts. The number is always shown too. */
@Component({
  selector: 'dop-meter',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (value() === undefined) {
      <span class="text-xs text-ink-muted">{{ none }}</span>
    } @else if (kind() === 'signal') {
      <span class="inline-flex items-center gap-2" [attr.title]="text()">
        <span class="inline-flex h-4 items-end gap-0.5" aria-hidden="true">
          @for (i of steps; track i) {
            <span class="w-1 rounded-sm" [style.height.px]="4 + i * 3" [class]="i < bars() ? solid() : 'bg-line'"></span>
          }
        </span>
        <span class="text-xs text-ink-2">{{ text() }}</span>
      </span>
    } @else {
      <span class="inline-flex items-center gap-2" [attr.title]="text()">
        <span class="h-2 w-14 overflow-hidden rounded-full bg-line" aria-hidden="true">
          <span class="block h-full rounded-full" [class]="solid()" [style.width.%]="pct()"></span>
        </span>
        <span class="text-xs text-ink-2">{{ text() }}</span>
      </span>
    }
  `,
})
export class HealthMeterComponent {
  readonly kind = input.required<'signal' | 'battery'>();
  readonly value = input<number | undefined>(undefined);
  protected readonly none = NOT_REPORTED;
  protected readonly steps = [0, 1, 2, 3, 4];

  protected readonly bars = computed(() => signalBars(this.value() ?? 0));
  protected readonly pct = computed(() => batteryPct(this.value() ?? 0));
  protected readonly solid = computed(() => {
    const v = this.value() ?? 0;
    return TONE_SOLID[this.kind() === 'signal' ? signalTone(v) : batteryTone(v)];
  });
  protected readonly text = computed(() => {
    const v = this.value();
    if (v === undefined) return NOT_REPORTED;
    return this.kind() === 'signal' ? `${v} of ${MAX_SIGNAL}` : `${v.toFixed(2)} V`;
  });
}
