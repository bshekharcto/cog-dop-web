import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { TONE_CLASS } from '../../ui';
import { HealthLevel } from '../../data/dop.models';
import { LEVEL } from './device-meta';

/** Health level as icon + word + colour. */
@Component({
  selector: 'dop-level',
  standalone: true,
  imports: [LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold" [class]="cls()">
    <lucide-icon [img]="meta().icon" class="h-3.5 w-3.5" aria-hidden="true"></lucide-icon>{{ meta().label }}
  </span>`,
})
export class LevelBadgeComponent {
  readonly level = input.required<HealthLevel>();
  protected readonly meta = computed(() => LEVEL[this.level()]);
  protected readonly cls = computed(() => TONE_CLASS[this.meta().tone]);
}
