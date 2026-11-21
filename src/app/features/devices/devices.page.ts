import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TabItem, TabsComponent } from '../../ui';
import { DevicesTabComponent } from './devices-tab.component';
import { InstallsTabComponent } from './installs-tab.component';
import { TicketsTabComponent } from './tickets-tab.component';

/** Device health: Devices, vendor Tickets and Installations as local tabs. A tab loads its data only while it is open. */
@Component({
  selector: 'dop-devices-page',
  standalone: true,
  imports: [TabsComponent, DevicesTabComponent, TicketsTabComponent, InstallsTabComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <ui-tabs [items]="tabs" [(active)]="active" />
      <div role="tabpanel">
        @switch (active()) {
          @case ('tickets') { <dop-tickets-tab [focusCode]="ticketCode()" /> }
          @case ('installs') { <dop-installs-tab /> }
          @default { <dop-devices-tab (showTicket)="gotoTicket($event)" /> }
        }
      </div>
    </div>
  `,
})
export class DevicesPage {
  protected readonly tabs: TabItem[] = [
    { id: 'devices', label: 'Devices' },
    { id: 'tickets', label: 'Tickets' },
    { id: 'installs', label: 'Installations' },
  ];
  protected readonly active = signal('devices');
  protected readonly ticketCode = signal('');

  protected gotoTicket(code: string): void {
    this.ticketCode.set(code);
    this.active.set('tickets');
  }
}
