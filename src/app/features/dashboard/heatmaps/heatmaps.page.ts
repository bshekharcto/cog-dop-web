import { ChangeDetectionStrategy, Component } from '@angular/core';
import { DelayHeatmapComponent } from './delay-heatmap.component';
import { ViolationHeatmapComponent } from './violation-heatmap.component';

/** Dashboard, Heat-maps: delays by route, and violation density by zone, vehicle or route. */
@Component({
  selector: 'app-dashboard-heatmaps',
  standalone: true,
  imports: [DelayHeatmapComponent, ViolationHeatmapComponent],
  host: { class: 'block space-y-5' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dash-delay-heatmap />
    <dash-violation-heatmap />
  `,
})
export class HeatmapsPage {}
