import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DOP_HEAT_RAMP } from '../../../data/dop-palette';

/** The colour scale of a heat-map: seven steps from low to high, with the end values named. */
@Component({
  selector: 'dash-heat-legend',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted" role="img" aria-label="Colour scale from low to high. Darker means worse.">
      <span>{{ low() }}</span>
      <span class="flex overflow-hidden rounded">
        @for (s of ramp; track s.bg) { <span class="h-3 w-7" [style.background]="s.bg"></span> }
      </span>
      <span>{{ high() }}</span>
      @if (noneLabel()) {
        <span class="ml-3 flex items-center gap-1.5"><span class="h-3 w-5 rounded border border-line bg-canvas"></span>{{ noneLabel() }}</span>
      }
      <span class="ml-auto hidden sm:inline">Darker means worse. The number is printed in every cell.</span>
    </div>
  `,
})
export class DashHeatLegendComponent {
  readonly low = input('0');
  readonly high = input('High');
  readonly noneLabel = input('');
  protected readonly ramp = DOP_HEAT_RAMP;
}
