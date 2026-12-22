import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, input, output, untracked, viewChild } from '@angular/core';
import { DopVehicle, STATUS_LABEL, VehicleStatus } from '../../data/dop.models';
import { AlertLevel } from './fleet-map.component';

/** One value for the rendered row height and the CDK itemSize, so the scroll maths cannot drift. */
const ROW_PX = 62;

/** Status dot classes; the word beside it carries the meaning too. */
export const STATUS_DOT: Record<VehicleStatus, string> = {
  running: 'bg-good',
  idle: 'bg-warn',
  halted: 'bg-info',
  offline: 'bg-ink-muted',
};

/**
 * The vehicle list beside the map. Virtual scroll: only the rows in view exist in the DOM, so 300
 * vehicles (or 3000) cost the same.
 */
@Component({
  selector: 'app-vehicle-list',
  standalone: true,
  imports: [ScrollingModule, DatePipe, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block h-full min-h-0' },
  template: `
    <cdk-virtual-scroll-viewport [itemSize]="rowPx" minBufferPx="240" maxBufferPx="480" class="h-full overflow-x-hidden" aria-label="Vehicles">
      <button *cdkVirtualFor="let v of vehicles(); trackBy: track" type="button"
        [style.height.px]="rowPx" class="group flex w-full items-center gap-3 border-b border-line/50 px-3.5 text-left transition-all hover:bg-canvas/80"
        [class.bg-red-wash]="v.id === selectedId()"
        [class.border-l-4]="v.id === selectedId()"
        [class.border-l-red-deep]="v.id === selectedId()"
        [attr.aria-current]="v.id === selectedId() ? 'true' : null"
        (click)="select.emit(v.id)">
        <div class="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface border border-line shadow-xs">
          <span class="h-2.5 w-2.5 rounded-full" [class]="dot[v.status]" aria-hidden="true"></span>
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <strong class="truncate text-xs font-bold text-ink tracking-tight">{{ v.regNo }}</strong>
            @if (alerts().get(v.id); as level) {
              <span class="rounded px-1.5 py-0.2 text-[10px] font-bold uppercase tracking-wider" [class]="level === 'critical' ? 'bg-bad text-white' : 'bg-warn text-white'">{{ level === 'critical' ? 'Crit' : 'Alert' }}</span>
            }
          </div>
          <span class="block truncate text-[11px] text-ink-muted/90">{{ v.routeName }} · {{ v.driverName || 'Unassigned driver' }}</span>
        </div>
        <div class="shrink-0 text-right">
          <span class="inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
            [class]="v.status === 'running' ? 'bg-good-wash text-good' : v.status === 'idle' ? 'bg-warn-wash text-warn' : v.status === 'halted' ? 'bg-info-wash text-info' : 'bg-line-soft text-ink-muted'">
            {{ label[v.status] }}
          </span>
          <span class="block mt-0.5 text-[11px] font-semibold text-ink-2">{{ v.status === 'offline' ? (v.lastUpdate > 0 ? (v.lastUpdate | date: 'HH:mm') : '—') : (v.speedKmph | number: '1.0-0') + ' km/h' }}</span>
        </div>
      </button>
    </cdk-virtual-scroll-viewport>
  `,
})
export class VehicleListComponent {
  readonly vehicles = input.required<DopVehicle[]>();
  readonly alerts = input<ReadonlyMap<string, AlertLevel>>(new Map());
  readonly selectedId = input<string | null>(null);
  readonly select = output<string>();

  protected readonly rowPx = ROW_PX;
  protected readonly dot = STATUS_DOT;
  protected readonly label = STATUS_LABEL;
  private readonly viewport = viewChild(CdkVirtualScrollViewport);

  constructor() {
    // A vehicle picked on the map is scrolled into view in the list.
    effect(() => {
      const id = this.selectedId();
      const vp = this.viewport();
      if (!id || !vp) return;
      const list = untracked(() => this.vehicles());
      const i = list.findIndex(v => v.id === id);
      if (i < 0) return;
      const top = vp.measureScrollOffset('top');
      const h = vp.getViewportSize();
      if (i * ROW_PX < top || (i + 1) * ROW_PX > top + h) vp.scrollToIndex(Math.max(0, i - 1), 'smooth');
    });
  }

  protected track = (_: number, v: DopVehicle): string => v.id;
}
