import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TabItem, TabsComponent } from '../../ui';

/** The tab bar of Hub & Trips. The tab pages are lazy child routes. */
@Component({
  selector: 'app-trips-layout',
  standalone: true,
  imports: [RouterOutlet, TabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <ui-tabs [items]="tabs" />
      <router-outlet />
    </div>
  `,
})
export class TripsLayoutComponent {
  protected readonly tabs: TabItem[] = [
    { id: 'hub', label: 'Hub board', link: '/trips' },
    { id: 'list', label: 'Trips', link: '/trips/list' },
    { id: 'routes', label: 'Routes & schedules', link: '/trips/routes' },
    { id: 'available', label: 'Available vehicles', link: '/trips/available' },
  ];
}
