import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ArrowDown, ArrowRight, ArrowUp, LucideAngularModule, RotateCcw } from 'lucide-angular';
import { WidgetId, WidgetLayout } from '../../../data/dashboard.models';
import { DOP_CHART_COLORS } from '../../../data/dop-palette';
import { WIDGETS } from './widgets';

/** A percentage as a ring with the number inside, so colour is never the only signal. */
@Component({
  selector: 'dash-ring',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-block' },
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 100 100" role="img" [attr.aria-label]="label() + ': ' + value() + ' percent'">
      <circle cx="50" cy="50" r="42" fill="none" stroke="var(--line-soft)" stroke-width="10" />
      <circle cx="50" cy="50" r="42" fill="none" [attr.stroke]="color()" stroke-width="10" stroke-linecap="round"
        pathLength="100" [attr.stroke-dasharray]="clamped() + ' 100'" transform="rotate(-90 50 50)" />
      <text x="50" y="50" text-anchor="middle" dominant-baseline="central" font-size="19" font-weight="600" style="fill: var(--ink)">{{ value() }}%</text>
    </svg>
  `,
})
export class DashRingComponent {
  readonly value = input.required<number>();
  readonly label = input('Value');
  readonly size = input(112);
  readonly color = input(DOP_CHART_COLORS[0]);
  protected readonly clamped = computed(() => Math.max(0, Math.min(100, this.value())));
}

export interface RankRow {
  label: string;
  /** Bar length, 0 to 100. */
  pct: number;
  /** The value printed at the right. */
  text: string;
  hint?: string;
  /** Bar colour class (a Tailwind background). */
  bar?: string;
}

/** A ranked list with an inline bar behind each row; the value is always printed. */
@Component({
  selector: 'dash-rank-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="space-y-2.5">
      @for (r of rows(); track r.label) {
        <li>
          <div class="flex items-baseline justify-between gap-3 text-sm">
            <span class="min-w-0 truncate font-medium text-ink">{{ r.label }}</span>
            <span class="shrink-0 tabular-nums text-ink-2">{{ r.text }}</span>
          </div>
          <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-line-soft" aria-hidden="true">
            <div class="h-full rounded-full" [class]="r.bar || 'bg-info'" [style.width.%]="r.pct"></div>
          </div>
          @if (r.hint) { <p class="mt-0.5 text-xs text-ink-muted">{{ r.hint }}</p> }
        </li>
      }
    </ol>
  `,
})
export class DashRankListComponent {
  readonly rows = input.required<RankRow[]>();
}

/** The frame of one widget: a linked title, one line about it, the body. */
@Component({
  selector: 'dash-widget',
  standalone: true,
  imports: [RouterLink, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section class="flex h-full flex-col rounded-xl border border-line bg-surface p-5 shadow-card" [attr.aria-label]="title()">
      <header class="mb-3">
        <div class="flex items-start justify-between gap-2">
          <h2 class="text-base font-semibold text-ink">
            @if (link()) {
              <a [routerLink]="link()" class="group inline-flex items-center gap-1.5 hover:text-red" [attr.aria-label]="title() + ': open the details'">
                {{ title() }}
                <lucide-icon [img]="arrow" class="h-4 w-4 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-red" aria-hidden="true" />
              </a>
            } @else { {{ title() }} }
          </h2>
          @if (tag()) { <span class="shrink-0 rounded-full bg-info-wash px-2 py-0.5 text-xs font-medium text-info">{{ tag() }}</span> }
        </div>
        <p class="mt-0.5 text-sm text-ink-muted">{{ about() }}</p>
      </header>
      <div class="flex min-h-0 flex-1 flex-col"><ng-content /></div>
    </section>
  `,
})
export class DashWidgetComponent {
  readonly title = input.required<string>();
  readonly about = input('');
  readonly link = input<string | null>(null);
  readonly tag = input("");
  protected readonly arrow = ArrowRight;
}

/** Show, hide and reorder the widgets. */
@Component({
  selector: 'dash-customize',
  standalone: true,
  imports: [LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="customize-panel" class="rounded-xl border border-line bg-surface p-5 shadow-card" aria-label="Customize the dashboard">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink">Customize</h2>
          <p class="mt-0.5 text-sm text-ink-muted">Choose which widgets you see and put them in the order you like. Saved in this browser.</p>
        </div>
        <button type="button" class="btn btn-secondary" (click)="reset.emit()">
          <lucide-icon [img]="icons.reset" class="h-4 w-4" aria-hidden="true" /> Reset to default
        </button>
      </div>
      <ol class="mt-4 grid gap-x-6 gap-y-1 md:grid-cols-2">
        @for (w of layout(); track w.id; let i = $index) {
          <li class="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-canvas">
            <label class="flex min-w-0 cursor-pointer items-center gap-2.5 text-sm text-ink">
              <input type="checkbox" class="h-4 w-4 accent-[#A91D22]" [checked]="!w.hidden" (change)="toggle.emit(w.id)" />
              <span class="truncate">{{ meta[w.id].title }}</span>
            </label>
            <span class="flex shrink-0 gap-1">
              <button type="button" class="btn btn-ghost !h-8 !px-2" [disabled]="i === 0" (click)="move.emit({ index: i, by: -1 })" [attr.aria-label]="'Move ' + meta[w.id].title + ' up'">
                <lucide-icon [img]="icons.up" class="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" class="btn btn-ghost !h-8 !px-2" [disabled]="i === layout().length - 1" (click)="move.emit({ index: i, by: 1 })" [attr.aria-label]="'Move ' + meta[w.id].title + ' down'">
                <lucide-icon [img]="icons.down" class="h-4 w-4" aria-hidden="true" />
              </button>
            </span>
          </li>
        }
      </ol>
    </section>
  `,
})
export class DashCustomizeComponent {
  readonly layout = input.required<WidgetLayout[]>();
  readonly toggle = output<WidgetId>();
  readonly move = output<{ index: number; by: -1 | 1 }>();
  readonly reset = output<void>();
  protected readonly meta = WIDGETS;
  protected readonly icons = { up: ArrowUp, down: ArrowDown, reset: RotateCcw };
}
