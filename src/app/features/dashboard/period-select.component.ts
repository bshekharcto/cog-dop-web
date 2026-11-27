import { ChangeDetectionStrategy, Component, input, OnInit, output, signal } from '@angular/core';
import { CalendarClock, CalendarDays, LucideAngularModule } from 'lucide-angular';
import { DateRange, DateRangeComponent } from '../../ui';

export interface PeriodPreset {
  days: number;
  label: string;
}

export interface PeriodSelection {
  days: number;
  from: string;
  to: string;
  custom: boolean;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const toIso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function periodPreset(days: number, now = new Date()): PeriodSelection {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - Math.max(0, days - 1));
  return { days, from: toIso(start), to: toIso(end), custom: false };
}

/**
 * Fixed-width period bar matching cog-web-app TimePeriodSelectComponent:
 * swaps in place between [ 3D | 7D | 14D | 30D ] and an inline date-range picker via the calendar button,
 * keeping synced dates and constant width across switches.
 */
@Component({
  selector: 'dash-period-select',
  standalone: true,
  imports: [DateRangeComponent, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-block max-w-full' },
  template: `
    <div role="group" aria-label="Period"
      class="inline-flex w-[272px] max-w-full items-center rounded-lg border border-line bg-surface p-0.5 shadow-card">
      @if (!customMode()) {
        <div class="flex min-w-0 flex-1 items-center">
          @for (o of presets(); track o.days) {
            <button type="button"
              class="h-8 flex-1 whitespace-nowrap rounded-md px-2 text-xs transition-colors"
              [class]="selectedDays() === o.days ? 'bg-red text-white font-semibold' : 'font-medium text-ink-2 hover:bg-line-soft hover:text-ink'"
              [attr.aria-pressed]="selectedDays() === o.days"
              (click)="selectPreset(o.days)">{{ o.label }}</button>
          }
        </div>
      } @else {
        <div class="min-w-0 flex-1">
          <ui-date-range [from]="range().from" [to]="range().to" [compact]="true" [flush]="true"
            placeholder="Custom date range" (rangeChange)="onCustomRange($event)" />
        </div>
      }
      <span class="mx-0.5 h-4 w-px shrink-0 bg-line-soft" aria-hidden="true"></span>
      <button type="button" (click)="toggleMode()"
        class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors"
        [class]="customMode() ? 'bg-red text-white' : 'text-ink-2 hover:bg-line-soft hover:text-ink'"
        [attr.aria-label]="customMode() ? 'Switch back to preset days' : 'Switch to custom date range'"
        [attr.aria-pressed]="customMode()">
        <lucide-icon [img]="customMode() ? icons.clock : icons.cal" class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  `,
})
export class DashPeriodSelectComponent implements OnInit {
  readonly defaultDays = input(7);
  readonly presets = input<readonly PeriodPreset[]>([
    { days: 3, label: '3D' },
    { days: 7, label: '7D' },
    { days: 14, label: '14D' },
    { days: 30, label: '30D' },
  ]);
  readonly periodChange = output<PeriodSelection>();

  protected readonly icons = { cal: CalendarDays, clock: CalendarClock };

  protected readonly customMode = signal(false);
  protected readonly selectedDays = signal(7);
  protected readonly range = signal<DateRange>({ from: '', to: '' });

  ngOnInit(): void {
    const p = periodPreset(this.defaultDays());
    this.selectedDays.set(p.days);
    this.range.set({ from: p.from, to: p.to });
  }

  protected toggleMode(): void {
    this.customMode.update(v => !v);
  }

  protected selectPreset(days: number): void {
    const p = periodPreset(days);
    this.selectedDays.set(days);
    this.range.set({ from: p.from, to: p.to });
    this.periodChange.emit(p);
  }

  protected onCustomRange(r: DateRange): void {
    if (!r.from || !r.to) {
      this.selectPreset(this.defaultDays());
      return;
    }
    this.range.set(r);
    const matching = this.presets().find(pr => {
      const p = periodPreset(pr.days);
      return p.from === r.from && p.to === r.to;
    });
    const a = new Date(`${r.from}T00:00:00`).getTime();
    const b = new Date(`${r.to}T00:00:00`).getTime();
    const span = Math.max(1, Math.round(Math.abs(b - a) / 86_400_000) + 1);
    this.selectedDays.set(matching ? matching.days : 0);
    this.periodChange.emit({ days: span, from: r.from, to: r.to, custom: !matching });
  }
}
