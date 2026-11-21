import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TabItem, TabsComponent } from '../../ui';

/** The tab bar of Alerts & Incidents. The tab pages are lazy child routes. */
@Component({
  selector: 'app-alerts-layout',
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
export class AlertsLayoutComponent {
  protected readonly tabs: TabItem[] = [
    { id: 'alerts', label: 'Alerts', link: '/alerts' },
    { id: 'register', label: 'Incident register', link: '/alerts/register' },
    { id: 'sla', label: 'SLA', link: '/alerts/sla' },
    { id: 'shift-log', label: 'Shift log', link: '/alerts/shift-log' },
    { id: 'contacts', label: 'Contacts', link: '/alerts/contacts' },
  ];
}
