import { ChangeDetectionStrategy, Component, computed, input, booleanAttribute } from '@angular/core';

export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'neutral' | 'brand';

/** Class pairs (background + text) for each tone. Written out in full so Tailwind keeps them. */
export const TONE_CLASS: Record<Tone, string> = {
  good: 'bg-good-wash text-good',
  warn: 'bg-warn-wash text-warn',
  bad: 'bg-bad-wash text-bad',
  info: 'bg-info-wash text-info',
  neutral: 'bg-line-soft text-ink-2',
  brand: 'bg-red-wash text-red',
};

/** Solid colour for dots and bars of a tone. */
export const TONE_SOLID: Record<Tone, string> = {
  good: 'bg-good',
  warn: 'bg-warn',
  bad: 'bg-bad',
  info: 'bg-info',
  neutral: 'bg-ink-muted',
  brand: 'bg-red',
};

/** A small status pill: a colour, a dot and a word. Never colour alone. */
@Component({
  selector: 'ui-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium" [class]="cls()">
    @if (dot()) { <span class="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true"></span> }
    <ng-content />
  </span>`,
})
export class BadgeComponent {
  readonly tone = input<Tone>('neutral');
  readonly dot = input(true, { transform: booleanAttribute });
  protected readonly cls = computed(() => TONE_CLASS[this.tone()]);
}
