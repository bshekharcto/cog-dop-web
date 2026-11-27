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
      <circle cx="50" cy="50" r="41" fill="none" stroke="var(--line-soft)" stroke-width="9" />
      <circle cx="50" cy="50" r="41" fill="none" [attr.stroke]="color()" stroke-width="9" stroke-linecap="round"
        pathLength="100" [attr.stroke-dasharray]="clamped() + ' 100'" transform="rotate(-90 50 50)" class="transition-all duration-500 ease-out" />
      <text x="50" y="50" text-anchor="middle" dominant-baseline="central" font-size="20" font-weight="700" style="fill: var(--ink); font-family: 'IBM Plex Sans', system-ui, sans-serif; font-feature-settings: 'tnum' 1;">{{ value() }}%</text>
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
    <ol class="space-y-1.5">
      @for (r of rows(); track r.label) {
        <li class="group rounded-lg border border-transparent px-2.5 py-2 -mx-2.5 transition-colors hover:border-line-soft hover:bg-canvas/70">
          <div class="flex items-baseline justify-between gap-3 text-sm">
            <span class="min-w-0 truncate font-medium text-ink group-hover:text-red transition-colors">{{ r.label }}</span>
            <span class="shrink-0 tabular-nums font-semibold text-ink-2">{{ r.text }}</span>
          </div>
          <div class="mt-1.5 h-2 overflow-hidden rounded-full bg-line-soft" aria-hidden="true">
            <div class="h-full rounded-full transition-all duration-300" [class]="r.bar || 'bg-info'" [style.width.%]="r.pct"></div>
          </div>
          @if (r.hint) { <p class="mt-1 text-xs text-ink-muted">{{ r.hint }}</p> }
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
  host: { class: 'block h-full' },
  template: `
    <section class="flex h-full flex-col rounded-xl border border-line bg-surface p-5 shadow-card transition-all hover:shadow-[0_2px_10px_rgba(28,31,38,0.06)]" [attr.aria-label]="title()">
      <header class="mb-3.5 shrink-0">
        <div class="flex items-start justify-between gap-2">
          <h2 class="text-base font-semibold tracking-tight text-ink">
            @if (link()) {
              <a [routerLink]="link()" class="group inline-flex items-center gap-1.5 hover:text-red transition-colors" [attr.aria-label]="title() + ': open the details'">
                {{ title() }}
                <lucide-icon [img]="arrow" class="h-4 w-4 text-ink-muted transition-transform group-hover:translate-x-1 group-hover:text-red" aria-hidden="true" />
              </a>
            } @else { {{ title() }} }
          </h2>
          @if (tag()) { <span class="shrink-0 rounded-full border border-info/20 bg-info-wash px-2.5 py-0.5 text-xs font-semibold text-info">{{ tag() }}</span> }
        </div>
        <p class="mt-0.5 text-xs text-ink-muted">{{ about() }}</p>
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
  host: { class: 'block' },
  template: `
    <section id="customize-panel" class="rounded-xl border border-line bg-surface p-5 shadow-card" aria-label="Customize the dashboard">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft pb-3.5">
        <div>
          <h2 class="text-base font-semibold tracking-tight text-ink">Customize Dashboard Widgets</h2>
          <p class="mt-0.5 text-xs text-ink-muted">Toggle visibility and reorder KPI widgets. Preferences are saved automatically in your browser.</p>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" class="btn btn-secondary !h-8 px-3 text-xs" (click)="reset.emit()">
            <lucide-icon [img]="icons.reset" class="h-3.5 w-3.5" aria-hidden="true" /> Reset defaults
          </button>
          <button type="button" class="btn btn-primary !h-8 px-3 text-xs" (click)="done.emit()">Done</button>
        </div>
      </div>
      <ol class="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        @for (w of layout(); track w.id) {
          <li class="flex items-center justify-between gap-2.5 rounded-lg border border-line bg-canvas/50 px-3 py-2 transition-colors hover:border-line-strong hover:bg-canvas">
            <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-xs font-medium text-ink">
              <input type="checkbox" class="h-4 w-4 rounded border-line-strong text-red focus:ring-red/25" [checked]="!w.hidden" (change)="toggle.emit(w.id)" />
              <span class="truncate">{{ meta[w.id].title }}</span>
            </label>
            @if (w.id === 'maintenance') {
              <span class="shrink-0 pr-1 text-[11px] font-medium text-ink-muted">Full width</span>
            } @else {
              <div class="flex shrink-0 items-center gap-0.5">
                <button type="button" class="btn btn-ghost !h-7 !w-7 !p-0 rounded text-ink-muted hover:text-ink disabled:opacity-25" [disabled]="isFirst(w.id)" (click)="move.emit({ id: w.id, by: -1 })" [attr.aria-label]="'Move ' + meta[w.id].title + ' up'">
                  <lucide-icon [img]="icons.up" class="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button type="button" class="btn btn-ghost !h-7 !w-7 !p-0 rounded text-ink-muted hover:text-ink disabled:opacity-25" [disabled]="isLast(w.id)" (click)="move.emit({ id: w.id, by: 1 })" [attr.aria-label]="'Move ' + meta[w.id].title + ' down'">
                  <lucide-icon [img]="icons.down" class="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            }
          </li>
        }
      </ol>
    </section>
  `,
})
export class DashCustomizeComponent {
  readonly layout = input.required<WidgetLayout[]>();
  readonly toggle = output<WidgetId>();
  readonly move = output<{ id: WidgetId; by: -1 | 1 }>();
  readonly reset = output<void>();
  readonly done = output<void>();
  protected readonly meta = WIDGETS;
  protected readonly icons = { up: ArrowUp, down: ArrowDown, reset: RotateCcw };
  private readonly reorderableIds = computed(() => this.layout().filter(w => w.id !== 'maintenance').map(w => w.id));

  protected isFirst(id: WidgetId): boolean {
    return this.reorderableIds().indexOf(id) <= 0;
  }

  protected isLast(id: WidgetId): boolean {
    const ids = this.reorderableIds();
    const idx = ids.indexOf(id);
    return idx === -1 || idx >= ids.length - 1;
  }
}
