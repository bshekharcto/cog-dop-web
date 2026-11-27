import { ChangeDetectionStrategy, Component, input, booleanAttribute } from '@angular/core';

/**
 * A panel. Optional title and subtitle; put buttons or filters for the card inside an element with
 * the attribute `actions`. `flush` removes the body padding (for tables and maps).
 */
@Component({
  selector: 'ui-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section class="flex h-full flex-col rounded-xl border border-line bg-surface shadow-card transition-shadow hover:shadow-[0_2px_8px_rgba(28,31,38,0.06)]">
      @if (title()) {
        <header class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-soft px-5 py-3.5">
          <div class="min-w-0 flex-1">
            <h2 class="truncate text-base font-semibold tracking-tight text-ink">{{ title() }}</h2>
            @if (subtitle()) { <p class="mt-0.5 text-xs text-ink-muted">{{ subtitle() }}</p> }
          </div>
          <div class="flex flex-wrap items-center gap-2"><ng-content select="[actions]" /></div>
        </header>
      }
      <div class="min-h-0 flex-1" [class.p-5]="!flush()"><ng-content /></div>
    </section>
  `,
})
export class CardComponent {
  readonly title = input('');
  readonly subtitle = input('');
  readonly flush = input(false, { transform: booleanAttribute });
}
