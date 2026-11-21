import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { delayText, delayTone, DelayTone } from '../../data/dop-format';
import { DopTrip } from '../../data/dop.models';

type StopState = 'done' | 'here' | 'next' | 'ahead';

interface Row {
  name: string;
  state: StopState;
  planned: number | null;
  actual: number | null;
  isActual: boolean;
  delay: number | null;
  tone: DelayTone;
  delayLabel: string;
  label: string;
}

const DOT: Record<StopState, string> = {
  done: 'bg-good border-good',
  here: 'bg-info border-info ring-4 ring-info-wash',
  next: 'bg-surface border-red border-2',
  ahead: 'bg-surface border-line',
};
const DELAY_CLASS: Record<DelayTone, string> = { ok: 'text-good', warn: 'text-warn', bad: 'text-bad' };

/** Every stop of a trip with the planned time next to the real (or expected) one. */
@Component({
  selector: 'app-stop-timeline',
  standalone: true,
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rows().length > 0) {
      <div class="mb-2 flex items-center justify-between text-xs text-ink-muted">
        <span class="font-medium uppercase tracking-wide">Stops</span>
        <span>{{ reached() }} of {{ rows().length }} reached</span>
      </div>
      <ol class="m-0 list-none p-0">
        @for (r of rows(); track r.name + $index; let last = $last) {
          <li class="relative flex gap-3 pb-3 last:pb-0">
            @if (!last) {
              <span class="absolute left-[6px] top-4 h-full w-px" [class]="r.state === 'done' ? 'bg-good' : 'bg-line'" aria-hidden="true"></span>
            }
            <span class="relative z-[1] mt-1 h-3.5 w-3.5 shrink-0 rounded-full border" [class]="dot[r.state]" aria-hidden="true"></span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5 text-sm" [class]="r.state === 'ahead' ? 'text-ink-2' : 'font-medium text-ink'">
                {{ r.name }}
                @if (r.state === 'here') { <span class="rounded bg-info-wash px-1.5 text-xs font-medium text-info">At stop</span> }
                @if (r.state === 'next') { <span class="rounded bg-red-wash px-1.5 text-xs font-medium text-red">Next</span> }
              </div>
              <div class="flex flex-wrap gap-x-1.5 text-xs text-ink-muted">
                @if (r.planned !== null) { <span>Plan {{ r.planned | date: 'HH:mm' }}</span> }
                @if (r.actual !== null) { <span>· {{ r.label }} <strong class="font-semibold text-ink-2">{{ r.actual | date: 'HH:mm' }}</strong></span> }
                @if (r.delay !== null && r.isActual) { <span class="font-medium" [class]="delayClass[r.tone]">{{ r.delayLabel }}</span> }
              </div>
            </div>
          </li>
        }
      </ol>
    }
  `,
})
export class StopTimelineComponent {
  readonly trip = input<DopTrip | null>(null);

  protected readonly dot = DOT;
  protected readonly delayClass = DELAY_CLASS;

  protected readonly rows = computed<Row[]>(() => {
    const stops = this.trip()?.stops ?? [];
    let nextFound = false;
    return stops.map((s, i) => {
      const isFirst = i === 0;
      const planned = isFirst ? s.scheduledDeparture : s.scheduledArrival;
      const done = isFirst ? s.departedAt !== null : s.arrivedAt !== null;
      const here = !isFirst && s.arrivedAt !== null && s.departedAt === null && i < stops.length - 1;
      const actual = isFirst ? (s.departedAt ?? s.expectedDeparture) : (s.arrivedAt ?? s.expectedArrival);
      const isActual = isFirst ? s.departedAt !== null : s.arrivedAt !== null;
      let state: StopState = 'ahead';
      if (here) state = 'here';
      else if (done) state = 'done';
      else if (!nextFound) {
        state = 'next';
        nextFound = true;
      }
      const delay = planned !== null && actual !== null ? Math.round((actual - planned) / 60_000) : null;
      return {
        name: s.name,
        state,
        planned,
        actual,
        isActual,
        delay,
        tone: delay === null ? 'ok' : delayTone(delay),
        delayLabel: delay === null ? '' : delayText(delay),
        label: isFirst ? (isActual ? 'Left' : 'Leaves') : isActual ? 'Arrived' : 'Expected',
      };
    });
  });

  protected readonly reached = computed(() => this.rows().filter(r => r.state === 'done' || r.state === 'here').length);
}
