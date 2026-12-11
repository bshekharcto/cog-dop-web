import { ChangeDetectionStrategy, Component, computed, ElementRef, HostListener, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Clock, LucideAngularModule, X } from 'lucide-angular';
import { catchError, of, take } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { DopFeed } from '../../data/dop-feed';
import { ShiftReviewService } from '../../data/shift-review.service';
import { ToastService } from '../../ui';
import { errText } from '../../data/dop-format';

@Component({
  selector: 'app-shift-review-prompt',
  standalone: true,
  imports: [FormsModule, RouterLink, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible()) {
      <!-- A header button, not a floating card: nothing on the page is ever covered until the person opens it. -->
      <div class="relative" role="status" aria-label="30-minute vehicle status review due" (keydown.escape)="open.set(false)">
        <button type="button" class="btn btn-secondary !h-9 !px-2.5 border-warn text-xs font-semibold text-warn sm:!px-3"
          aria-haspopup="dialog" [attr.aria-expanded]="open()" (click)="toggle()">
          <lucide-icon [img]="icons.clock" class="h-4 w-4 shrink-0" aria-hidden="true"></lucide-icon>
          <span class="hidden md:inline">Status review due</span><span class="md:hidden">Review</span>
        </button>
        @if (open()) {
          <div class="fixed right-4 top-[4.5rem] z-50 w-[min(25rem,calc(100vw-2rem))] rounded-xl border border-warn bg-surface p-3.5 shadow-pop" role="group" aria-label="30-minute status review">
            <div class="flex items-start justify-between gap-2">
              <div>
                <p class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-warn">
                  <lucide-icon [img]="icons.clock" class="h-3.5 w-3.5 shrink-0" aria-hidden="true"></lucide-icon>
                  30-minute status review due
                </p>
                <p class="mt-0.5 text-xs text-ink-muted">
                  Shift: <strong class="text-ink">{{ shiftReview.shift() || 'Current' }}</strong>
                  @if (fleetStats(); as st) {
                    · {{ st.offline }} offline ({{ st.undocumented }} undocumented)
                  }
                </p>
              </div>
              <button type="button" class="rounded p-1 text-ink-muted hover:bg-line-soft hover:text-ink" aria-label="Close review prompt" (click)="open.set(false)">
                <lucide-icon [img]="icons.close" class="h-4 w-4" aria-hidden="true"></lucide-icon>
              </button>
            </div>

          <form class="mt-2.5 space-y-2" (ngSubmit)="submit()">
            <input
              type="text"
              class="input !h-8 text-xs"
              maxlength="400"
              placeholder="Status review summary (e.g. checked offline vans, called drivers)"
              [ngModel]="summary()"
              (ngModelChange)="summary.set($event)"
              name="reviewPromptSummary"
            />
            <div class="flex items-center justify-between gap-2">
              <a routerLink="/alerts/shift-log" (click)="open.set(false)" class="text-xs font-medium text-red underline-offset-2 hover:underline">
                Open shift register
              </a>
              <button type="submit" class="btn btn-primary !h-8 !px-3 text-xs" [disabled]="summary().trim().length < 3 || busy()">
                {{ busy() ? 'Saving...' : 'Submit review' }}
              </button>
            </div>
          </form>
          </div>
        }
      </div>
    }
  `,
})
export class ShiftReviewPromptComponent {
  private readonly feed = inject(DopFeed);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  protected readonly shiftReview = inject(ShiftReviewService);

  protected readonly icons = { clock: Clock, close: X };
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly open = signal(false);

  @HostListener('document:click', ['$event'])
  protected closeOnOutsideClick(e: Event): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }
  /** Opening the review loads the offline count once if no screen has fetched a fleet picture lately. */
  protected toggle(): void {
    const opening = !this.open();
    this.open.set(opening);
    const f = this.fleet();
    if (opening && (!f || this.feed.now() - f.serverTime > 60_000)) this.feed.fleetSnapshots$.pipe(take(1), catchError(() => of(null))).subscribe();
  }
  protected readonly summary = signal('');
  protected readonly busy = signal(false);

  private readonly fleet = toSignal(this.feed.fleetLatest$.pipe(catchError(() => of(null))), { initialValue: null }); // passive, no request of its own
  protected readonly fleetStats = computed(() => {
    const f = this.fleet();
    if (!f) return null;
    const now = this.feed.now();
    const offline = f.vehicles.filter(
      (v) => v.status === 'offline' && (v.lastUpdate === 0 || now - v.lastUpdate > 15 * 60_000)
    );
    return {
      offline: offline.length,
      undocumented: offline.filter((v) => !v.offlineReason).length,
    };
  });

  protected readonly visible = computed(
    () => this.auth.hasPermission('Shift', 'WRITE') && this.shiftReview.due()
  );

  protected submit(): void {
    const text = this.summary().trim();
    if (text.length < 3 || this.busy()) return;
    this.busy.set(true);
    this.feed.addLogEntry('status-review', '', text).subscribe({
      next: (entry) => {
        this.busy.set(false);
        this.summary.set('');
        this.shiftReview.markSubmitted(entry);
        this.toast.success('30-minute status review saved to shift register');
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.toast.error(`Review not saved. ${errText(e) ? errText(e) : 'Try again.'}`);
      },
    });
  }
}
