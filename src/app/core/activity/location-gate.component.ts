import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LucideAngularModule, MapPin } from 'lucide-angular';
import { AuthService } from '../auth.service';
import { DeviceLocationService } from '../device-location.service';
import { ActivityTrackerService } from './activity-tracker.service';

/**
 * Full-screen block shown while the server requires a location and the browser has not given one. The person can only
 * try again (after allowing location in the browser) or sign out.
 */
@Component({
  selector: 'dop-location-gate',
  standalone: true,
  imports: [LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (tracker.gate() !== 'none') {
      <div class="fixed inset-0 z-[200] flex items-center justify-center bg-canvas p-4" role="alertdialog" aria-modal="true" aria-labelledby="loc-title">
        <div class="w-full max-w-md rounded-xl border border-line bg-surface p-6 text-center shadow-pop">
          <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-wash text-red">
            <lucide-icon [img]="pin" class="h-6 w-6" aria-hidden="true"></lucide-icon>
          </span>
          <h1 id="loc-title" class="mt-4 text-lg font-semibold text-ink">Location is needed to continue</h1>
          @if (tracker.gate() === 'checking') {
            <p class="mt-2 text-sm text-ink-muted" role="status">Checking your location. If your browser asks, choose Allow.</p>
          } @else {
            <p class="mt-2 text-sm text-ink-muted">{{ message() }}</p>
            <p class="mt-2 text-xs text-ink-muted">Your location at sign-in is recorded for security and shown to your administrators.</p>
            <div class="mt-5 flex flex-wrap justify-center gap-2">
              <button type="button" class="btn btn-primary" (click)="tryAgain()">{{ tracker.gate() === 'denied' || tracker.gate() === 'system' ? 'Reload and try again' : 'Try again' }}</button>
              <button type="button" class="btn btn-secondary" (click)="auth.logout()">Sign out</button>
            </div>
          }
        </div>
      </div>
    }
  `,
})
export class LocationGateComponent {
  protected readonly tracker = inject(ActivityTrackerService);
  protected readonly auth = inject(AuthService);
  private readonly location = inject(DeviceLocationService);
  protected readonly pin = MapPin;

  /** A blocked permission only changes after the page is reloaded, so for that case reload instead of asking again. */
  protected tryAgain(): void {
    if (this.tracker.gate() === 'denied' || this.tracker.gate() === 'system') this.location.reload();
    else this.tracker.retryLocation();
  }

  protected message(): string {
    switch (this.tracker.gate()) {
      case 'denied':
        return 'Location is switched off for this site. Click the lock icon next to the address, set Location to Allow, then press Reload and try again.';
      case 'system':
        return 'Location is allowed for this site, but your computer is not letting the browser use it. Turn on Location Services for your browser in the system settings, then press Reload and try again.';
      case 'timeout':
        return 'Your device took too long to find its location. Check that location services are on, then press Try again.';
      case 'insecure':
        return 'Location only works on a secure (https) connection. Open the app from its https address.';
      default:
        return 'Your device could not find its location. Turn on location services for the browser, then press Try again.';
    }
  }
}
