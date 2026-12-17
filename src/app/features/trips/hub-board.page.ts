import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  Clock,
  LogIn,
  LogOut,
  LucideAngularModule,
  RefreshCw,
  Truck,
  TriangleAlert,
} from 'lucide-angular';
import { scan, switchMap } from 'rxjs';
import { DopFeed } from '../../data/dop-feed';
import { Loadable, loadable } from '../../data/dop-load';
import { lateMin } from '../../data/dop-format';
import { HubBoardData } from '../../data/dop.models';
import {
  EmptyStateComponent,
  KpiComponent,
  Opt,
  SelectComponent,
} from '../../ui';
import { HubSideComponent } from './hub-side.component';

type Load = Loadable<HubBoardData>;
const START: Load = { status: 'loading', data: null, error: '' };
const AUTO_REFRESH_MS = 45_000;

/**
 * Hub board: for one hub, who is there now, who is due next, who is late and who has left.
 * The board reloads by itself every minute while the tab is visible, and when the user presses Refresh.
 */
@Component({
  selector: 'app-hub-board-page',
  standalone: true,
  imports: [
    DatePipe,
    LucideAngularModule,
    EmptyStateComponent,
    KpiComponent,
    SelectComponent,
    HubSideComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-3">
      <div class="flex flex-wrap items-end gap-3">
        <div class="w-64 max-w-full">
          <ui-select
            label="Hub"
            [options]="hubOptions()"
            [value]="data()?.hub ?? ''"
            (valueChange)="setHub($event)"
            placeholder="Choose a hub"
            [disabled]="!data()"
          />
        </div>
        <div class="ml-auto flex items-center gap-3">
          @if (loadedAt()) {
            <span class="text-sm text-ink-muted"
              >Loaded at {{ loadedAt() | date: 'HH:mm:ss' }}</span
            >
          }
          <button
            type="button"
            class="btn btn-secondary"
            [disabled]="state().status === 'loading'"
            (click)="refresh()"
          >
            <lucide-icon
              [img]="icons.refresh"
              class="h-4 w-4"
              aria-hidden="true"
            ></lucide-icon>
            Refresh
          </button>
        </div>
      </div>

      @if (state().status === 'error' && !data()) {
        <div class="rounded-xl border border-line bg-surface shadow-card">
          <ui-empty
            title="The hub board could not be loaded"
            [text]="state().error.startsWith('You do not have permission') ? state().error : 'The board could not reach the data source. Check the connection and try again.'"
            [icon]="icons.alert"
          >
            <button type="button" class="btn btn-primary" (click)="refresh()">
              Try again
            </button>
          </ui-empty>
        </div>
      } @else if (!data()) {
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-busy="true">
          @for (i of [1, 2, 3, 4, 5]; track i) {
            <div class="h-[5.5rem] animate-pulse rounded-xl bg-line-soft"></div>
          }
        </div>
      } @else {
        @if (state().status === 'error') {
          <p
            class="rounded-lg bg-bad-wash px-3 py-2 text-sm text-bad"
            role="alert"
          >
            The refresh failed, so this is the last board that loaded. Press
            Refresh to try again.
          </p>
        }
        <div
          class="space-y-3 transition-opacity"
          [class.opacity-60]="state().status === 'loading'"
        >
          <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <ui-kpi
              label="At the hub now"
              [value]="d().counts.atHub"
              [icon]="icons.truck"
              tone="info"
            />
            <ui-kpi
              label="Arriving in 2 hours"
              [value]="d().counts.arrivingSoon"
              [icon]="icons.clock"
            />
            <ui-kpi
              [label]="'Running ' + lateMin + '+ min late'"
              [value]="d().counts.late"
              [icon]="icons.alert"
              [tone]="d().counts.late > 0 ? 'bad' : 'neutral'"
            />
            <ui-kpi
              label="Arrived today"
              [value]="d().counts.arrivedToday"
              [icon]="icons.arrived"
            />
            <ui-kpi
              label="Left today"
              [value]="d().counts.departedToday"
              [icon]="icons.left"
            />
          </div>

          @if (total() === 0) {
            <div class="rounded-xl border border-line bg-surface shadow-card">
              <ui-empty
                [title]="'No movements at ' + d().hub"
                text="Nothing is due here in the next hours and nothing has arrived or left recently. Choose another hub."
              />
            </div>
          } @else {
            <div class="grid items-stretch gap-3 min-[1280px]:grid-cols-2">
              <app-hub-side
                title="Arrivals"
                kind="arrival"
                [rows]="d().arrivals"
                [now]="now()"
              />
              <app-hub-side
                title="Departures"
                kind="departure"
                [rows]="d().departures"
                [now]="now()"
              />
            </div>
          }
          <p class="text-xs text-ink-muted">
            Timetable times, routes and drivers are master data. Expected times
            are live estimates from each vehicle's last reported position. The board
            refreshes by itself about every 45 seconds while this tab is open.
          </p>
        </div>
      }
    </div>
  `,
})
export class HubBoardPage {
  private readonly feed = inject(DopFeed);
  protected readonly icons = {
    refresh: RefreshCw,
    clock: Clock,
    alert: TriangleAlert,
    truck: Truck,
    arrived: LogIn,
    left: LogOut,
  };
  protected readonly lateMin = lateMin();

  /** Changes on every Refresh press so the same hub loads again. */
  private readonly request = signal({ hub: '', n: 0 });
  protected readonly loadedAt = signal<number | null>(null);
  protected readonly now = signal(this.feed.now());

  protected readonly state = toSignal(
    toObservable(this.request).pipe(
      switchMap((r) => loadable(this.feed.hubBoard(r.hub))),
      scan((prev: Load, r: Load): Load => {
        if (r.status === 'ready') {
          this.loadedAt.set(this.feed.now());
          this.now.set(this.feed.now());
        }
        // keep the last good board on screen while reloading or after a failed refresh
        return { ...r, data: r.data ?? prev.data };
      }, START),
    ),
    { initialValue: START },
  );

  protected readonly data = computed(() => this.state().data);
  protected readonly d = computed(() => this.state().data as HubBoardData);
  protected readonly hubOptions = computed<Opt[]>(() =>
    (this.data()?.hubs ?? []).map((h) => ({ value: h, label: h })),
  );
  protected readonly total = computed(() =>
    this.data() ? this.d().arrivals.length + this.d().departures.length : 0,
  );

  constructor() {
    // Poll only while the tab is visible; coming back to the tab refreshes at once.
    const tick = (): void => {
      if (!document.hidden && this.state().status !== 'loading') this.refresh();
    };
    const timer = setInterval(tick, AUTO_REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    });
  }

  protected setHub(h: string): void {
    this.request.update((r) => ({ hub: h, n: r.n + 1 }));
  }

  protected refresh(): void {
    this.request.update((r) => ({ hub: r.hub, n: r.n + 1 }));
  }
}
