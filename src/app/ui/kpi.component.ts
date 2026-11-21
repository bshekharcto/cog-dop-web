import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { LucideAngularModule, LucideIconData } from 'lucide-angular';
import { TONE_CLASS, Tone } from './badge.component';

/** One headline number with its label. `tone` colours the icon chip, never the number. */
@Component({
  selector: 'ui-kpi',
  standalone: true,
  imports: [LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="flex h-full items-start gap-3 rounded-xl border border-line bg-surface p-4 shadow-card">
      @if (icon()) {
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" [class]="chip()">
          <lucide-icon [img]="icon()!" class="h-5 w-5" aria-hidden="true"></lucide-icon>
        </span>
      }
      <div class="min-w-0">
        <p class="line-clamp-2 text-sm text-ink-muted">{{ label() }}</p>
        <p class="mt-0.5 text-2xl font-semibold leading-tight text-ink">{{ value() }}</p>
        @if (hint()) { <p class="mt-1 text-xs text-ink-muted">{{ hint() }}</p> }
      </div>
    </div>
  `,
})
export class KpiComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string | number>();
  readonly hint = input('');
  readonly icon = input<LucideIconData | null>(null);
  readonly tone = input<Tone>('neutral');
  protected readonly chip = computed(() => TONE_CLASS[this.tone()]);
}
