import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TabItem, TabsComponent } from '../../ui';

@Component({
  selector: 'app-settings-tabs',
  standalone: true,
  imports: [TabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ui-tabs [items]="items" />`,
})
export class SettingsTabsComponent {
  readonly items: TabItem[] = [
    { id: 'rules', label: 'Alert rules', link: '/settings/alert-rules' },
    { id: 'audit', label: 'Audit log', link: '/settings/audit-log' },
    { id: 'privacy', label: 'Privacy and consent', link: '/settings/privacy' },
  ];
}
