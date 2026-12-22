import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { of } from 'rxjs';
import { DrawerComponent, EmptyStateComponent } from '../../ui';
import { AuthService } from '../../core/auth.service';
import { DopFeed } from '../../data/dop-feed';
import { agoText } from '../../data/dop-format';
import { LATEST_FIRMWARE, MAX_SIGNAL } from '../../data/dop-device-rules';
import { DopDevice } from '../../data/dop.models';
import { NOT_REPORTED } from './device-meta';
import { HealthMeterComponent } from './health-meter.component';
import { LevelBadgeComponent } from './level-badge.component';
import { loadQuery } from './load-query';
import { VehiclePhotosComponent } from '../../shared/vehicle-photos/vehicle-photos.component';

/** One device: why it is flagged, its readings, and the last packet field by field. */
@Component({
  selector: 'dop-device-drawer',
  standalone: true,
  imports: [DrawerComponent, EmptyStateComponent, HealthMeterComponent, LevelBadgeComponent, VehiclePhotosComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-drawer [open]="device() !== null" (openChange)="!$event && closed.emit()" [title]="device()?.regNo ?? ''" width="560px">
      @if (device(); as d) {
        <div class="space-y-5">
          <section>
            <div class="flex flex-wrap items-center gap-2">
              <dop-level [level]="d.level" />
              <span class="text-sm text-ink-muted">{{ d.routeName || 'No active trip' }} · {{ d.circle }}</span>
            </div>
            @if (d.issues.length) {
              <ul class="mt-3 divide-y divide-line-soft rounded-lg border border-line">
                @for (i of d.issues; track i.type) {
                  <li class="px-3 py-2 text-sm">
                    <span class="font-semibold" [class]="i.level === 'critical' ? 'text-bad' : 'text-warn'">{{ i.label }}</span>
                    <span class="block text-ink-2">{{ i.detail }}</span>
                  </li>
                }
              </ul>
            } @else {
              <p class="mt-2 text-sm text-ink-2">Nothing wrong with this device right now.</p>
            }
          </section>

          <section>
            <h3 class="mb-2 text-sm font-semibold text-ink">Readings</h3>
            <dl class="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-line p-3 text-sm">
              <div><dt class="text-xs text-ink-muted">Internal battery</dt><dd class="mt-1"><dop-meter kind="battery" [value]="d.internalBatteryV" /></dd></div>
              <div><dt class="text-xs text-ink-muted">Network signal</dt><dd class="mt-1"><dop-meter kind="signal" [value]="d.gsmSignal" /></dd></div>
              <div><dt class="text-xs text-ink-muted">Vehicle power</dt><dd class="mt-1 text-ink">{{ power(d) }}</dd></div>
              <div><dt class="text-xs text-ink-muted">GPS</dt><dd class="mt-1 text-ink">{{ gps(d) }}</dd></div>
              <div><dt class="text-xs text-ink-muted">Ignition</dt><dd class="mt-1 text-ink">{{ d.ignition === undefined ? none : d.ignition ? 'On' : 'Off' }}</dd></div>
              <div><dt class="text-xs text-ink-muted">Tamper</dt><dd class="mt-1 text-ink">{{ tamper(d) ? 'Alert raised' : 'No alert' }}</dd></div>
              <div><dt class="text-xs text-ink-muted">Firmware</dt><dd class="mt-1 text-ink">{{ d.firmware || none }}@if (d.firmware && d.firmware !== latest) { <span class="text-warn"> (expected {{ latest }})</span> }</dd></div>
              <div><dt class="text-xs text-ink-muted">Device IMEI</dt><dd class="mt-1 text-ink">{{ d.imei || none }}</dd></div>
              <div><dt class="text-xs text-ink-muted">Last packet</dt><dd class="mt-1 text-ink">{{ ago(d.lastPacketAt) }}</dd></div>
            </dl>
            <p class="mt-1 text-xs text-ink-muted">Signal is on a 0 to {{ max }} scale. Battery is the device's own backup battery, in volts.</p>
          </section>

          <app-vehicle-photos [vehicleId]="d.vehicleId" [editable]="canWrite()" />

          <section>
            <h3 class="mb-2 text-sm font-semibold text-ink">Latest packet</h3>
            @if (packet().status === 'error') {
              <p class="rounded-lg bg-bad-wash px-3 py-2 text-sm text-bad" role="alert">
                The packet could not be loaded. <button type="button" class="font-medium underline" (click)="reload.set(reload() + 1)">Try again</button>
              </p>
            } @else if (packet().status === 'loading') {
              <div class="space-y-2" aria-busy="true">@for (i of [1, 2, 3, 4, 5]; track i) { <div class="h-8 animate-pulse rounded bg-line-soft"></div> }</div>
            } @else if (packet().data?.length) {
              <div class="overflow-x-auto rounded-lg border border-line">
                <table class="w-full text-sm">
                  <thead><tr class="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                    <th scope="col" class="px-3 py-2 font-medium">Field</th><th scope="col" class="px-3 py-2 font-medium">Value</th><th scope="col" class="px-3 py-2 font-medium">Meaning</th>
                  </tr></thead>
                  <tbody>
                    @for (r of packet().data; track r.field) {
                      <tr class="border-b border-line-soft last:border-0 align-top">
                        <td class="px-3 py-2 font-mono text-xs text-ink-2">{{ r.field }}</td>
                        <td class="whitespace-nowrap px-3 py-2 text-ink">{{ r.value }}</td>
                        <td class="px-3 py-2 text-ink-muted">{{ r.meaning }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <ui-empty title="No packet yet" text="This device has not sent a location packet." />
            }
          </section>

          <div class="flex flex-wrap gap-2 border-t border-line pt-4">
            @if (d.ticketCode) {
              <button type="button" class="btn btn-secondary" (click)="showTicket.emit(d.ticketCode)">Open ticket {{ d.ticketCode }}</button>
            } @else if (d.canRaiseTicket && canWrite()) {
              <button type="button" class="btn btn-primary" (click)="raise.emit(d)">Raise ticket</button>
            }
          </div>
        </div>
      }
    </ui-drawer>
  `,
})
export class DeviceDrawerComponent {
  private readonly feed = inject(DopFeed);
  protected readonly canWrite = inject(AuthService).canWriteOps;

  readonly device = input<DopDevice | null>(null);
  readonly closed = output<void>();
  readonly raise = output<DopDevice>();
  readonly showTicket = output<string>();

  protected readonly none = NOT_REPORTED;
  protected readonly latest = LATEST_FIRMWARE;
  protected readonly max = MAX_SIGNAL;
  protected readonly reload = signal(0);
  private readonly id = computed(() => this.device()?.vehicleId ?? '');
  protected readonly packet = loadQuery(this.id, this.reload, id => (id ? this.feed.devicePacket(id) : of([])));

  protected ago(epoch: number): string {
    return agoText(epoch, this.feed.now());
  }
  protected power(d: DopDevice): string {
    return d.powerConnected === undefined ? NOT_REPORTED : d.powerConnected ? 'On' : 'Off, on backup battery';
  }
  protected gps(d: DopDevice): string {
    if (d.gpsFix === undefined) return NOT_REPORTED;
    return (d.gpsFix ? 'Fix' : 'No fix') + (d.satellites === undefined ? '' : `, ${d.satellites} satellites`);
  }
  protected tamper(d: DopDevice): boolean {
    return d.issues.some(i => i.type === 'TAMPER');
  }
}
