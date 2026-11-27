import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { I18nService, Lang } from '../core/i18n/i18n.service';

/** English / Hindi switch. `onDark` for the red sign-in panel. */
@Component({
  selector: 'ui-lang-switch',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="group" aria-label="Language" translate="no"
      class="inline-flex h-9 items-center rounded-lg border p-0.5 text-xs font-medium"
      [class]="onDark() ? 'border-white/30 bg-white/10' : 'border-line bg-canvas/70'">
      @for (o of options; track o.id) {
        <button type="button" (click)="i18n.set(o.id)" [attr.aria-pressed]="i18n.lang() === o.id" [attr.lang]="o.id"
          class="h-7 rounded-md px-2.5 transition-colors"
          [class]="i18n.lang() === o.id ? (onDark() ? 'bg-white font-semibold text-red-deep shadow-card' : 'bg-red font-semibold text-white shadow-card') : (onDark() ? 'text-white/85 hover:bg-white/10' : 'text-ink-2 hover:bg-surface hover:text-ink')">
          {{ o.label }}
        </button>
      }
    </div>
  `,
})
export class LangSwitchComponent {
  protected readonly i18n = inject(I18nService);
  readonly onDark = input(false);
  protected readonly options: { id: Lang; label: string }[] = [
    { id: 'en', label: 'English' },
    { id: 'hi', label: 'हिन्दी' },
  ];
}
