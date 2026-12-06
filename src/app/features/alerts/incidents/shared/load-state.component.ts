import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { LucideAngularModule, TriangleAlert } from 'lucide-angular';

/** Wraps a block of content: skeleton while the first load runs, an error with Retry when it failed. */
@Component({
  selector: 'inc-state',
  standalone: true,
  imports: [LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (status() === 'error' && !hasData()) {
      <div class="flex flex-col items-center gap-2 px-6 py-10 text-center" role="alert">
        <lucide-icon [img]="warn" class="h-6 w-6 text-bad" aria-hidden="true"></lucide-icon>
        <p class="font-medium text-ink">{{ title() }}</p>
        <p class="max-w-md text-sm text-ink-muted">{{ error() || 'The service did not answer.' }} @if (!error().startsWith('You do not have permission')) { Check the connection, then try again. }</p>
        <button type="button" class="btn btn-secondary" (click)="retry.emit()">Try again</button>
      </div>
    } @else if (status() === 'loading' && !hasData()) {
      <div class="space-y-3 p-5" aria-busy="true" aria-label="Loading">
        @for (n of rows(); track n) { <div class="h-9 animate-pulse rounded-lg bg-line-soft"></div> }
      </div>
    } @else {
      @if (status() === 'error') {
        <div class="mx-5 mt-4 flex items-center gap-3 rounded-lg bg-warn-wash px-3 py-2 text-sm text-warn" role="alert">
          <span class="flex-1">{{ title() }}. Showing the last data.</span>
          <button type="button" class="font-medium underline" (click)="retry.emit()">Try again</button>
        </div>
      }
      <ng-content />
    }
  `,
})
export class LoadStateComponent {
  readonly status = input<'loading' | 'ready' | 'error'>('loading');
  readonly hasData = input(false);
  readonly error = input('');
  readonly title = input('This could not be loaded');
  readonly rowCount = input(5);
  readonly retry = output<void>();
  protected readonly warn = TriangleAlert;
  protected rows(): number[] {
    return Array.from({ length: this.rowCount() }, (_, i) => i);
  }
}
