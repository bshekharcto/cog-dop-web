import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TabItem, TabsComponent } from '../../ui';

/** The tab bar of the Dashboard (Overview, Heat-maps, Zones) (the circle filter is in the app header). */
@Component({
  selector: 'app-dashboard-layout',
  standalone: true,
  imports: [RouterOutlet, TabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-2 mb-1">
        <ui-tabs class="min-w-0 flex-1 basis-72" [items]="tabs" />
      </div>
      <router-outlet />
    </div>
  `,
})
export class DashboardLayoutComponent {
  protected readonly tabs: TabItem[] = [
    { id: 'overview', label: 'Overview', link: '/dashboard' },
    { id: 'heatmaps', label: 'Heat-maps', link: '/dashboard/heatmaps' },
    { id: 'zones', label: 'Zones', link: '/dashboard/zones' },
  ];
}
