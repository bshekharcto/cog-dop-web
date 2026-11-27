import { A11yModule } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';

/**
 * A small modal for one written entry (a note, a resolution). Extra fields go inside as content.
 * `valid` lets the parent add its own rules on top of the required text.
 */
@Component({
  selector: 'dop-text-dialog',
  standalone: true,
  imports: [A11yModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="fixed inset-0 z-[55] bg-ink/40" (click)="cancel.emit()" aria-hidden="true"></div>
    <form role="dialog" aria-modal="true" [attr.aria-label]="title()" cdkTrapFocus [cdkTrapFocusAutoCapture]="true"
      (keydown.escape)="cancel.emit()" (submit)="$event.preventDefault(); $event.stopPropagation(); canSend() && submit.emit()"
      class="fixed left-1/2 top-1/2 z-[56] max-h-[90vh] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-line bg-surface p-5 shadow-pop">
      <h3 class="text-lg font-semibold text-ink">{{ title() }}</h3>
      @if (hint()) { <p class="mt-1 text-sm text-ink-muted">{{ hint() }}</p> }
      <div class="mt-4 space-y-3"><ng-content /></div>
      @if (withText()) {
        <label class="label mt-3 block" for="dlg-text">{{ required() ? 'Details' : 'Details (optional)' }}</label>
        <textarea id="dlg-text" class="input min-h-[96px] w-full" [value]="text()" (input)="onInput($event)" maxlength="500"></textarea>
      }
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn btn-secondary" (click)="cancel.emit()" [disabled]="busy()">{{ cancelLabel() }}</button>
        <button type="submit" class="btn btn-primary" [disabled]="!canSend()">{{ busy() ? busyLabel() : action() }}</button>
      </div>
    </form>
  `,
})
export class TextDialogComponent {
  readonly title = input.required<string>();
  readonly hint = input('');
  readonly action = input.required<string>();
  readonly required = input(false);
  readonly withText = input(true);
  readonly valid = input(true);
  readonly busy = input(false);
  /** Label of the dismiss button; say what it keeps when "Cancel" is not clear enough. */
  readonly cancelLabel = input('Cancel');
  /** Label of the confirm button while the parent is working. */
  readonly busyLabel = input('Saving');
  readonly text = model('');
  readonly submit = output<void>();
  readonly cancel = output<void>();

  protected canSend(): boolean {
    return !this.busy() && this.valid() && (!this.withText() || !this.required() || this.text().trim().length > 0);
  }
  protected onInput(e: Event): void {
    this.text.set((e.target as HTMLTextAreaElement).value);
  }
}
