import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { LucideAngularModule, RefreshCw } from 'lucide-angular';
import { EmptyStateComponent } from '../../ui';

/**
 * Loading, error and empty states around a block of content. While a refresh runs and there is data,
 * the old content stays (dimmed). An error with old data shows a banner above it.
 */
@Component({
  selector: 'dash-state',
  standalone: true,
  imports: [LucideAngularModule, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (status() === 'error') {
      <div role="alert" class="m-4 flex flex-wrap items-center gap-3 rounded-lg border border-bad/30 bg-bad-wash px-4 py-3">
        <div class="min-w-0 flex-1">
          <p class="font-semibold text-bad">{{ errorTitle() }}</p>
          <p class="text-sm text-ink-2">{{ error() || 'The server did not answer.' }} @if (!error().startsWith('You do not have permission')) { Check the connection and try again. }</p>
        </div>
        <button type="button" class="btn btn-secondary" (click)="retry.emit()"><lucide-icon [img]="refresh" class="h-4 w-4" aria-hidden="true" />Try again</button>
      </div>
    }
    @if (!hasData() && status() === 'loading') {
      <div class="space-y-3 p-5 motion-safe:animate-pulse" aria-busy="true" aria-label="Loading">
        @for (i of rows; track i) { <div class="h-7 rounded bg-line-soft"></div> }
      </div>
    } @else if (hasData()) {
      @if (empty()) {
        <ui-empty [title]="emptyTitle()" [text]="emptyText()" />
      } @else {
        <div [class.opacity-60]="status() === 'loading'" [attr.aria-busy]="status() === 'loading'"><ng-content /></div>
      }
    }
  `,
})
export class DashStateComponent {
  readonly status = input.required<'loading' | 'ready' | 'error'>();
  readonly hasData = input.required<boolean>();
  readonly empty = input(false);
  readonly error = input('');
  readonly errorTitle = input('This could not be loaded');
  readonly emptyTitle = input('Nothing to show');
  readonly emptyText = input('');
  readonly retry = output<void>();
  protected readonly refresh = RefreshCw;
  protected readonly rows = [0, 1, 2, 3, 4];
}
