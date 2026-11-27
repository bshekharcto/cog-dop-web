import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DOP_HEAT_RAMP } from '../../../data/dop-palette';

/** The colour scale of a heat-map: seven steps from low to high, with the end values named. */
@Component({
  selector: 'dash-heat-legend',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-ink-2" role="img" aria-label="Colour scale from low to high. Darker means worse.">
      <span class="font-medium">{{ low() }}</span>
      <span class="flex overflow-hidden rounded border border-line-soft">
        @for (s of ramp; track s.bg) { <span class="h-3 w-7" [style.background]="s.bg"></span> }
      </span>
      <span class="font-medium">{{ high() }}</span>
      @if (noneLabel()) {
        <span class="ml-3 flex items-center gap-1.5 text-ink-muted"><span class="h-3 w-5 rounded border border-line bg-canvas text-center leading-[10px]">·</span>{{ noneLabel() }}</span>
      }
      <span class="ml-auto hidden sm:inline text-ink-muted">Darker means higher risk · Click any cell to inspect</span>
    </div>
  `,
})
export class DashHeatLegendComponent {
  readonly low = input('0');
  readonly high = input('High');
  readonly noneLabel = input('');
  protected readonly ramp = DOP_HEAT_RAMP;
}
