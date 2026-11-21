import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { ChevronsLeft, ChevronsRight, LucideAngularModule, Navigation, Pause, Play, SkipBack, SkipForward } from 'lucide-angular';
import { TrackEvent, TrackEventType } from '../../data/dop.models';
import { Opt, SelectComponent } from '../../ui';

export const EVENT_COLOR_CLASS: Record<TrackEventType, string> = {
  stop: 'bg-info',
  halt: 'bg-warn',
  overspeed: 'bg-bad',
  harsh: 'bg-warn',
  deviation: 'bg-ink-muted',
  alert: 'bg-bad',
};

export const SPEEDS: Opt[] = [10, 30, 60, 120, 300, 600].map(s => ({ value: String(s), label: `Speed ${s}×` }));

/** Time slider with event ticks, play / pause, 5-minute steps, event jumps, speed and follow. */
@Component({
  selector: 'app-replay-controls',
  standalone: true,
  imports: [DatePipe, LucideAngularModule, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-3 border-t border-line bg-surface px-4 py-3">
      <div class="relative">
        <div class="pointer-events-none absolute inset-x-[7px] top-0 h-3" aria-hidden="true">
          @for (e of events(); track e.id) {
            <span class="absolute top-0 h-2.5 w-1 -translate-x-1/2 rounded-sm" [class]="tickClass(e)" [style.left.%]="pct(e.start)"></span>
          }
        </div>
        <input type="range" class="mt-3 h-2 w-full cursor-pointer accent-[#A91D22]" aria-label="Replay time"
          [min]="start()" [max]="end()" step="1000" [value]="playhead()" (input)="seek.emit(+$any($event.target).value)" />
      </div>

      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div class="flex items-center gap-1">
          <button type="button" class="btn btn-ghost !h-9 !px-2" (click)="jump.emit(-1)" aria-label="Previous event" title="Previous event">
            <lucide-icon [img]="icons.prev" class="h-4 w-4"></lucide-icon>
          </button>
          <button type="button" class="btn btn-ghost !h-9 !px-2" (click)="step.emit(-1)" aria-label="Back 5 minutes" title="Back 5 minutes (left arrow)">
            <lucide-icon [img]="icons.back" class="h-4 w-4"></lucide-icon><span class="text-xs">5 min</span>
          </button>
          <button type="button" class="btn btn-primary !h-9 min-w-[6.5rem]" (click)="toggle.emit()" [attr.aria-label]="playing() ? 'Pause' : 'Play'" title="Play or pause (space bar)">
            <lucide-icon [img]="playing() ? icons.pause : icons.play" class="h-4 w-4"></lucide-icon>{{ playing() ? 'Pause' : 'Play' }}
          </button>
          <button type="button" class="btn btn-ghost !h-9 !px-2" (click)="step.emit(1)" aria-label="Forward 5 minutes" title="Forward 5 minutes (right arrow)">
            <span class="text-xs">5 min</span><lucide-icon [img]="icons.fwd" class="h-4 w-4"></lucide-icon>
          </button>
          <button type="button" class="btn btn-ghost !h-9 !px-2" (click)="jump.emit(1)" aria-label="Next event" title="Next event">
            <lucide-icon [img]="icons.next" class="h-4 w-4"></lucide-icon>
          </button>
        </div>
        <div class="text-sm">
          <strong class="text-base text-ink">{{ playhead() | date: 'HH:mm:ss' }}</strong>
          <span class="ml-2 text-ink-muted">{{ start() | date: 'HH:mm' }} to {{ end() | date: 'HH:mm' }}</span>
        </div>
        <div class="ml-auto flex items-center gap-2">
          <div class="w-36"><ui-select label="Replay speed" [options]="speeds" [value]="speedText()" (valueChange)="speed.set(+$event)" /></div>
          <button type="button" class="btn !h-10" [class]="follow() ? 'btn-primary' : 'btn-secondary'" [attr.aria-pressed]="follow()" (click)="follow.set(!follow())">
            <lucide-icon [img]="icons.follow" class="h-4 w-4"></lucide-icon>Follow vehicle
          </button>
        </div>
      </div>
    </div>
  `,
})
export class ReplayControlsComponent {
  readonly start = input.required<number>();
  readonly end = input.required<number>();
  readonly playhead = input.required<number>();
  readonly playing = input(false);
  readonly events = input<TrackEvent[]>([]);
  readonly speed = model(120);
  readonly follow = model(true);
  readonly seek = output<number>();
  readonly step = output<1 | -1>();
  readonly jump = output<1 | -1>();
  readonly toggle = output<void>();

  protected readonly speeds = SPEEDS;
  protected readonly speedText = computed(() => String(this.speed()));
  protected readonly icons = { prev: SkipBack, next: SkipForward, back: ChevronsLeft, fwd: ChevronsRight, play: Play, pause: Pause, follow: Navigation };

  protected pct(t: number): number {
    return this.end() > this.start() ? ((t - this.start()) / (this.end() - this.start())) * 100 : 0;
  }
  protected tickClass(e: TrackEvent): string {
    return EVENT_COLOR_CLASS[e.type];
  }
}
