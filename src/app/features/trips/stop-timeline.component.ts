import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { BadgeComponent } from '../../ui';
import { delayText, delayTone } from '../../data/dop-format';
import { DopTrip } from '../../data/dop.models';
import { DELAY_BADGE } from './trip-ui';

type StopState = 'done' | 'next' | 'todo';

interface Item {
  name: string;
  state: StopState;
  arrivePlan: number | null;
  arriveAt: number | null;
  arriveActual: boolean;
  leavePlan: number | null;
  leaveAt: number | null;
  leaveActual: boolean;
  delayMin: number | null;
}

/** Vertical list of the stops of a trip: timetable against what has happened. */
@Component({
  selector: 'app-stop-timeline',
  standalone: true,
  imports: [DatePipe, BadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="relative">
      @for (s of items(); track $index; let last = $last) {
        <li class="relative flex gap-3 pb-4 last:pb-0">
          @if (!last) { <span class="absolute left-[7px] top-4 h-full w-px" [class]="s.state === 'done' ? 'bg-good' : 'bg-line'" aria-hidden="true"></span> }
          <span class="relative z-10 mt-1 h-[15px] w-[15px] shrink-0 rounded-full border-2"
            [class]="s.state === 'done' ? 'border-good bg-good' : s.state === 'next' ? 'border-red bg-surface' : 'border-line bg-surface'" aria-hidden="true"></span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="font-medium text-ink">{{ s.name }}</span>
              @if (s.state === 'next') { <ui-badge tone="brand">Next stop</ui-badge> }
              @if (s.delayMin !== null) { <ui-badge [tone]="tone(s.delayMin)">{{ text(s.delayMin) }}</ui-badge> }
              <span class="sr-only">{{ s.state === 'done' ? 'reached' : s.state === 'next' ? 'next stop' : 'not reached yet' }}</span>
            </div>
            <div class="mt-0.5 flex flex-wrap gap-x-4 text-xs text-ink-muted">
              @if (s.arrivePlan !== null) {
                <span>Arrive {{ (s.arriveAt ?? s.arrivePlan) | date: 'HH:mm' }} <span class="text-ink-muted">{{ s.arriveActual ? '' : '(expected)' }} · plan {{ s.arrivePlan | date: 'HH:mm' }}</span></span>
              }
              @if (s.leavePlan !== null) {
                <span>Leave {{ (s.leaveAt ?? s.leavePlan) | date: 'HH:mm' }} <span>{{ s.leaveActual ? '' : '(expected)' }} · plan {{ s.leavePlan | date: 'HH:mm' }}</span></span>
              }
            </div>
          </div>
        </li>
      }
    </ol>
  `,
})
export class StopTimelineComponent {
  readonly trip = input.required<DopTrip>();

  protected readonly items = computed<Item[]>(() => {
    const stops = this.trip().stops;
    const nextIdx = stops.findIndex((s, i) => (i === 0 ? s.departedAt === null : s.arrivedAt === null));
    return stops.map((s, i) => {
      const reached = i === 0 ? s.departedAt !== null : s.arrivedAt !== null;
      const ref = s.arrivedAt ?? s.expectedArrival;
      return {
        name: s.name,
        state: reached ? 'done' : i === nextIdx ? 'next' : 'todo',
        arrivePlan: s.scheduledArrival,
        arriveAt: ref,
        arriveActual: s.arrivedAt !== null,
        leavePlan: s.scheduledDeparture,
        leaveAt: s.departedAt ?? s.expectedDeparture,
        leaveActual: s.departedAt !== null,
        delayMin: s.scheduledArrival !== null && ref !== null ? Math.round((ref - s.scheduledArrival) / 60_000) : null,
      };
    });
  });

  protected tone(m: number) {
    return DELAY_BADGE[delayTone(m)];
  }
  protected text(m: number): string {
    return delayText(m);
  }
}
