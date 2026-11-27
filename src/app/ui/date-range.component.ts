import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, LucideAngularModule, X } from 'lucide-angular';

export interface DateRange {
  /** First day, as YYYY-MM-DD. Empty = any date. */
  from: string;
  /** Last day, as YYYY-MM-DD. */
  to: string;
}

interface Cell {
  iso: string;
  day: number;
  inMonth: boolean;
  today: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Date -> YYYY-MM-DD in local time (never UTC, so the day does not slip). */
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => new Date(`${s}T00:00:00`);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * One control for a period: quick choices on the left (Today, Last 7 days ...) and a calendar on
 * the right. Click the first day, then the last day. Binds as `[from] [to] (rangeChange)`.
 */
@Component({
  selector: 'ui-date-range',
  standalone: true,
  imports: [CdkConnectedOverlay, CdkOverlayOrigin, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <button type="button" cdkOverlayOrigin #origin="cdkOverlayOrigin" (click)="toggle()"
      class="flex w-full items-center gap-2 rounded-lg border bg-surface text-left text-ink transition-colors hover:border-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red/25"
      [class.h-8]="compact()"
      [class.px-2.5]="compact()"
      [class.text-xs]="compact()"
      [class.h-10]="!compact()"
      [class.px-3]="!compact()"
      [class.text-sm]="!compact()"
      [class.border-red]="open()"
      [class.ring-2]="open()"
      [class.ring-red]="open()"
      [class.border-transparent]="flush() && !open()"
      [class.border-line-strong]="!flush() && !open()"
      aria-haspopup="dialog" [attr.aria-expanded]="open()" [attr.aria-label]="label()">
      <lucide-icon [img]="icons.cal" class="h-4 w-4 shrink-0 text-ink-muted"></lucide-icon>
      <span class="min-w-0 flex-1 truncate" [class.text-ink-muted]="!hasValue()">{{ shown() }}</span>
      @if (hasValue()) {
        <span role="button" tabindex="-1" class="flex h-5 w-5 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-line-soft hover:text-ink" aria-label="Clear the dates" (click)="clear($event)">
          <lucide-icon [img]="icons.x" class="h-3.5 w-3.5"></lucide-icon>
        </span>
      }
      <lucide-icon [img]="icons.down" class="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform" [class.rotate-180]="open()"></lucide-icon>
    </button>

    <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin" [cdkConnectedOverlayOpen]="open()"
      [cdkConnectedOverlayPositions]="positions" cdkConnectedOverlayHasBackdrop
      cdkConnectedOverlayBackdropClass="cdk-overlay-transparent-backdrop" (backdropClick)="close()" (detach)="close()">
      <div role="dialog" [attr.aria-label]="label()" (keydown.escape)="close()"
        class="mt-1.5 flex w-[min(34rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-pop sm:flex-row">
        <!-- quick choices -->
        <ul class="flex shrink-0 flex-row gap-1 overflow-x-auto border-b border-line-soft p-2 sm:w-44 sm:flex-col sm:overflow-visible sm:border-b-0 sm:border-r">
          @for (p of presets; track p.id) {
            <li>
              <button type="button" (click)="applyPreset(p.id)"
                class="w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-line-soft"
                [class.bg-red-wash]="activePreset() === p.id" [class.font-medium]="activePreset() === p.id">{{ p.label }}</button>
            </li>
          }
        </ul>

        <!-- calendar -->
        <div class="flex-1 p-3">
          <div class="mb-2 flex items-center justify-between">
            <button type="button" class="rounded-lg p-1.5 text-ink-2 hover:bg-line-soft" (click)="moveMonth(-1)" aria-label="Previous month">
              <lucide-icon [img]="icons.prev" class="h-4 w-4"></lucide-icon>
            </button>
            <span class="text-sm font-semibold text-ink" aria-live="polite">{{ monthTitle() }}</span>
            <button type="button" class="rounded-lg p-1.5 text-ink-2 hover:bg-line-soft" (click)="moveMonth(1)" aria-label="Next month">
              <lucide-icon [img]="icons.next" class="h-4 w-4"></lucide-icon>
            </button>
          </div>
          <div class="grid grid-cols-7 text-center text-xs text-ink-muted" aria-hidden="true">
            @for (w of weekdays; track w) { <span class="py-1">{{ w }}</span> }
          </div>
          <div class="grid grid-cols-7" role="grid">
            @for (c of cells(); track c.iso) {
              <button type="button" role="gridcell" (click)="pick(c.iso)" (mouseenter)="hover.set(c.iso)" (mouseleave)="hover.set('')"
                class="relative h-9 text-sm"
                [class]="dayClass(c)" [attr.aria-label]="longDate(c.iso)" [attr.aria-selected]="isEdge(c.iso)">
                {{ c.day }}
              </button>
            }
          </div>
          <p class="mt-2 min-h-[1.25rem] text-xs text-ink-muted">
            @if (pending()) { Now pick the last day. } @else { Pick the first day, then the last day. }
          </p>
        </div>
      </div>
    </ng-template>
  `,
})
export class DateRangeComponent {
  readonly from = input('');
  readonly to = input('');
  readonly label = input('Date range');
  readonly placeholder = input('Any date');
  readonly compact = input(false);
  readonly flush = input(false);
  readonly rangeChange = output<DateRange>();

  protected readonly icons = { cal: CalendarDays, down: ChevronDown, prev: ChevronLeft, next: ChevronRight, x: X };
  protected readonly weekdays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  protected readonly presets = [
    { id: 'any', label: 'Any date' },
    { id: 'today', label: 'Today' },
    { id: 'yesterday', label: 'Yesterday' },
    { id: '7', label: 'Last 7 days' },
    { id: '30', label: 'Last 30 days' },
    { id: 'month', label: 'This month' },
  ];
  protected readonly positions = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top' },
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top' },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom' },
  ] as never;

  protected readonly open = signal(false);
  /** First day clicked while the last day is still to be chosen. */
  protected readonly pending = signal('');
  protected readonly hover = signal('');
  private readonly view = signal(new Date(new Date().getFullYear(), new Date().getMonth(), 1));

  protected readonly hasValue = computed(() => !!this.from() && !!this.to());
  protected readonly shown = computed(() => {
    if (!this.hasValue()) return this.placeholder();
    const f = parse(this.from());
    const t = parse(this.to());
    const sameYear = f.getFullYear() === t.getFullYear() && f.getFullYear() === new Date().getFullYear();
    const fmt = (d: Date) => d.toLocaleDateString('en-GB', sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
    return this.from() === this.to() ? fmt(f) : `${fmt(f)} – ${fmt(t)}`;
  });
  protected readonly monthTitle = computed(() => `${MONTHS[this.view().getMonth()]} ${this.view().getFullYear()}`);

  protected readonly cells = computed<Cell[]>(() => {
    const v = this.view();
    const first = new Date(v.getFullYear(), v.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7; // Monday first
    const todayIso = iso(new Date());
    return Array.from({ length: 42 }, (_, i) => {
      const d = addDays(first, i - offset);
      return { iso: iso(d), day: d.getDate(), inMonth: d.getMonth() === v.getMonth(), today: iso(d) === todayIso };
    });
  });

  protected readonly activePreset = computed(() => {
    if (!this.hasValue()) return 'any';
    const t = new Date();
    const f = this.from();
    const e = this.to();
    for (const p of this.presets) {
      if (p.id === 'any') continue;
      const r = this.rangeOf(p.id, t);
      if (r.from === f && r.to === e) return p.id;
    }
    return '';
  });

  protected toggle(): void {
    if (this.open()) return this.close();
    this.pending.set('');
    const base = this.from() ? parse(this.from()) : new Date();
    this.view.set(new Date(base.getFullYear(), base.getMonth(), 1));
    this.open.set(true);
  }

  protected close(): void {
    this.open.set(false);
    this.pending.set('');
    this.hover.set('');
  }

  protected clear(e: Event): void {
    e.stopPropagation();
    this.rangeChange.emit({ from: '', to: '' });
  }

  protected moveMonth(n: number): void {
    const v = this.view();
    this.view.set(new Date(v.getFullYear(), v.getMonth() + n, 1));
  }

  protected applyPreset(id: string): void {
    this.rangeChange.emit(id === 'any' ? { from: '', to: '' } : this.rangeOf(id, new Date()));
    this.close();
  }

  protected pick(day: string): void {
    const p = this.pending();
    if (!p) {
      this.pending.set(day);
      return;
    }
    const [a, b] = p <= day ? [p, day] : [day, p];
    this.rangeChange.emit({ from: a, to: b });
    this.close();
  }

  protected isEdge(day: string): boolean {
    const { a, b } = this.shownRange();
    return day === a || day === b;
  }

  protected longDate(day: string): string {
    return parse(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  /** The range to paint: the one being picked (with hover preview), or the saved one. */
  private shownRange(): { a: string; b: string } {
    const p = this.pending();
    if (p) {
      const h = this.hover() || p;
      return p <= h ? { a: p, b: h } : { a: h, b: p };
    }
    return this.hasValue() ? { a: this.from(), b: this.to() } : { a: '', b: '' };
  }

  protected dayClass(c: Cell): string {
    const { a, b } = this.shownRange();
    const edge = c.iso === a || c.iso === b;
    const inside = !!a && !!b && c.iso > a && c.iso < b;
    if (edge) return 'bg-red font-semibold text-white ' + (c.iso === a && c.iso !== b ? 'rounded-l-lg' : c.iso === b && c.iso !== a ? 'rounded-r-lg' : 'rounded-lg');
    if (inside) return 'bg-red-wash text-ink';
    return (c.inMonth ? 'text-ink hover:bg-line-soft ' : 'text-ink-muted/60 hover:bg-line-soft ') + 'rounded-lg ' + (c.today ? 'font-semibold ring-1 ring-inset ring-ink-muted' : '');
  }

  private rangeOf(id: string, now: Date): DateRange {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    switch (id) {
      case 'today': return { from: iso(today), to: iso(today) };
      case 'yesterday': { const y = addDays(today, -1); return { from: iso(y), to: iso(y) }; }
      case '7': return { from: iso(addDays(today, -6)), to: iso(today) };
      case '30': return { from: iso(addDays(today, -29)), to: iso(today) };
      case 'month': return { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(today) };
      default: return { from: '', to: '' };
    }
  }
}
