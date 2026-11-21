import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** Sticky bar that appears while a form has changes that are not saved yet. */
@Component({
  selector: 'app-unsaved-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (show()) {
      <div class="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-pop" role="region" aria-label="Unsaved changes">
        <p class="text-sm text-ink">
          <span class="mr-2 inline-block h-2 w-2 rounded-full bg-gold align-middle"></span>
          @if (invalid()) { Fix the highlighted fields before saving. } @else { You have unsaved changes. }
        </p>
        <div class="flex gap-2">
          <button type="button" class="btn btn-secondary" [disabled]="saving()" (click)="discard.emit()">Discard</button>
          <button type="button" class="btn btn-primary" [disabled]="saving() || invalid()" (click)="save.emit()">
            {{ saving() ? 'Saving…' : 'Save changes' }}
          </button>
        </div>
      </div>
    }
  `,
})
export class UnsavedBarComponent {
  readonly show = input(false);
  readonly invalid = input(false);
  readonly saving = input(false);
  readonly save = output<void>();
  readonly discard = output<void>();
}
