import { A11yModule } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { LucideAngularModule, X } from 'lucide-angular';

/** A panel that slides in from the right (vehicle details, an incident, a ticket). Esc or the backdrop closes it. */
@Component({
  selector: 'ui-drawer',
  standalone: true,
  imports: [A11yModule, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <div class="fixed inset-0 z-50 bg-ink/40" (click)="open.set(false)" aria-hidden="true"></div>
      <aside role="dialog" aria-modal="true" [attr.aria-label]="title()" cdkTrapFocus [cdkTrapFocusAutoCapture]="true"
        (keydown.escape)="open.set(false)"
        class="drawer fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-surface shadow-pop" [style.maxWidth]="width()">
        <header class="flex items-center gap-3 border-b border-line px-5 py-4">
          <h2 class="min-w-0 flex-1 truncate text-lg font-semibold text-ink">{{ title() }}</h2>
          <button type="button" class="btn btn-ghost !h-9 !px-2" (click)="open.set(false)" aria-label="Close">
            <lucide-icon [img]="close" class="h-5 w-5"></lucide-icon>
          </button>
        </header>
        <div class="min-h-0 flex-1 overflow-y-auto p-5"><ng-content /></div>
      </aside>
    }
  `,
  styles: [
    `
      .drawer { animation: slide 0.18s ease-out; }
      @keyframes slide { from { transform: translateX(24px); opacity: 0; } to { transform: none; opacity: 1; } }
    `,
  ],
})
export class DrawerComponent {
  readonly open = model(false);
  readonly title = input('');
  readonly width = input('520px');
  protected readonly close = X;
}
