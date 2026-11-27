import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Subject, catchError, combineLatest, EMPTY, map, merge, switchMap, tap } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { DopFeed } from './dop-feed';
import { LogEntry } from './dop.models';

export const STATUS_REVIEW_INTERVAL_MS = 30 * 60_000;

@Injectable({ providedIn: 'root' })
export class ShiftReviewService {
  private readonly feed = inject(DopFeed);
  private readonly auth = inject(AuthService);

  private readonly refresh$ = new Subject<void>();
  private readonly canReadShift = computed(() => this.auth.isAuthenticated() && this.auth.hasPermission('Shift', 'READ'));

  readonly now = signal(this.feed.now());
  readonly shift = signal('');
  readonly lastReviewAt = signal<number | null>(null);
  readonly loaded = signal(false);

  readonly due = computed(() => {
    if (!this.canReadShift() || !this.loaded()) {
      return false;
    }
    const last = this.lastReviewAt();
    return last == null || this.now() - last >= STATUS_REVIEW_INTERVAL_MS;
  });

  readonly minutesOverdueOrRemaining = computed(() => {
    const last = this.lastReviewAt();
    if (last == null) return 0;
    return Math.round((last + STATUS_REVIEW_INTERVAL_MS - this.now()) / 60_000);
  });

  constructor() {
    const session$ = combineLatest([
      toObservable(this.canReadShift),
      toObservable(this.auth.user).pipe(map((u) => u?.userId ?? '')),
      toObservable(this.auth.isDemoSession),
    ]);

    merge(
      session$,
      this.refresh$.pipe(map(() => [this.canReadShift(), this.auth.user()?.userId ?? '', this.auth.isDemoSession()] as const))
    )
      .pipe(
        tap(([allowed]) => {
          this.now.set(this.feed.now());
          if (!allowed) {
            this.loaded.set(false);
            this.lastReviewAt.set(null);
            this.shift.set('');
          }
        }),
        switchMap(([allowed]) => (allowed ? this.feed.shiftLog('shift').pipe(catchError(() => EMPTY)) : EMPTY)),
        takeUntilDestroyed()
      )
      .subscribe((view) => {
        this.now.set(this.feed.now());
        this.shift.set(view.shift);
        const latestInShift =
          view.lastStatusReviewAt !== undefined
            ? view.lastStatusReviewAt
            : view.entries
                .filter((e) => e.kind === 'status-review' && (!e.shift || e.shift === view.shift))
                .reduce<number | null>((max, e) => (max === null || e.at > max ? e.at : max), null);
        this.lastReviewAt.set(latestInShift);
        this.loaded.set(true);
      });

    const timer = setInterval(() => {
      this.now.set(this.feed.now());
    }, 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  refresh(): void {
    this.now.set(this.feed.now());
    if (this.canReadShift()) {
      this.refresh$.next();
    }
  }

  markSubmitted(entry: LogEntry): void {
    this.now.set(this.feed.now());
    if (entry.shift) this.shift.set(entry.shift);
    this.lastReviewAt.set(entry.at);
    this.loaded.set(true);
  }
}
