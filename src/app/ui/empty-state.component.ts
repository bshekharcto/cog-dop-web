import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Inbox, LucideAngularModule, LucideIconData } from 'lucide-angular';

/** Shown when a list has nothing in it. Say what is missing and what to do; put a button inside. */
@Component({
  selector: 'ui-empty',
  standalone: true,
  imports: [LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-col items-center justify-center px-6 py-12 text-center">
      <span class="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-line-soft text-ink-muted">
        <lucide-icon [img]="icon()" class="h-6 w-6" aria-hidden="true"></lucide-icon>
      </span>
      <p class="text-base font-medium text-ink">{{ title() }}</p>
      @if (text()) { <p class="mt-1 max-w-sm text-sm text-ink-muted">{{ text() }}</p> }
      <div class="mt-4"><ng-content /></div>
    </div>
  `,
})
export class EmptyStateComponent {
  readonly title = input('Nothing to show');
  readonly text = input('');
  readonly icon = input<LucideIconData>(Inbox);
}
