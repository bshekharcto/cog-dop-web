import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ArrowLeft, ArrowRight, Eye, EyeOff, LoaderCircle, Lock, LucideAngularModule, MapPin, MapPinOff, TriangleAlert, User } from 'lucide-angular';
import { AuthService } from '../../core/auth.service';
import { DEMO_ENABLED, DEMO_PASSWORD } from '../../core/demo-accounts';
import { DEMO_GUIDE } from '../../core/demo-guide';
import { DeviceLocationService, LocationProblem, locationHelp } from '../../core/device-location.service';
import { LangSwitchComponent } from '../../ui/lang-switch.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, LucideAngularModule, LangSwitchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block w-full min-h-[100dvh]' },
  template: `
    <div class="flex min-h-[100dvh] w-full flex-col bg-canvas lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <!-- Compact mobile branding header (single-column composition < lg) -->
      <header class="w-full border-b-2 border-gold bg-red-deep px-4 py-3 text-white lg:hidden" style="background: linear-gradient(135deg, #9b1a20 0%, #6e1015 100%);">
        <div class="flex w-full items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-3">
            <div class="flex h-10 shrink-0 items-center justify-center rounded-md bg-white px-2 shadow-sm">
              <img src="brand/india-post-logo.png" alt="India Post" class="h-7 w-auto" />
            </div>
            <div class="min-w-0 leading-tight">
              <p class="truncate font-deva text-lg font-bold tracking-tight" lang="hi">भारतीय डाक</p>
              <p class="truncate text-xs font-semibold uppercase tracking-wider text-gold" translate="no">India Post</p>
            </div>
          </div>
          <ui-lang-switch [onDark]="true" />
        </div>
      </header>

      <!-- Desktop left branding panel: maroon/gold identity with subtle telemetry route network -->
      <aside class="relative hidden overflow-hidden bg-red-deep text-white lg:sticky lg:top-0 lg:flex lg:h-[100dvh] lg:flex-col" style="background: linear-gradient(155deg, #9b1a20 0%, #6e1015 58%, #4d0a0e 100%);">
        <svg class="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 800 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <pattern id="login-route-grid" width="32" height="32" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1" fill="#ffffff" fill-opacity="0.08" />
            </pattern>
            <linearGradient id="login-route-gold" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stop-color="#f2b705" stop-opacity="0.05" />
              <stop offset="0.4" stop-color="#f2b705" stop-opacity="0.55" />
              <stop offset="1" stop-color="#f2b705" stop-opacity="0.8" />
            </linearGradient>
          </defs>
          <rect width="800" height="900" fill="url(#login-route-grid)" />
          <!-- Primary and secondary postal transit corridors -->
          <g fill="none" stroke-linecap="round">
            <path d="M-40 530 C 160 620, 320 640, 490 500 S 690 300, 860 220" stroke="url(#login-route-gold)" stroke-width="2.5" stroke-opacity="0.45" />
            <path d="M-40 605 C 180 700, 355 710, 520 570 S 715 375, 860 295" stroke="#f2b705" stroke-width="1.5" stroke-opacity="0.28" stroke-dasharray="6 8" />
            <path d="M-40 670 C 200 765, 390 770, 560 635 S 740 450, 860 375" stroke="#f2b705" stroke-width="1" stroke-opacity="0.16" />
          </g>
          <!-- Transit hub telemetry nodes -->
          <g>
            <circle cx="195" cy="596" r="10" fill="#f2b705" fill-opacity="0.12" />
            <circle cx="195" cy="596" r="3.5" fill="#f2b705" fill-opacity="0.7" />
            <circle cx="490" cy="500" r="13" fill="#f2b705" fill-opacity="0.15" />
            <circle cx="490" cy="500" r="4.5" fill="#f2b705" fill-opacity="0.9" />
            <circle cx="672" cy="336" r="10" fill="#f2b705" fill-opacity="0.12" />
            <circle cx="672" cy="336" r="3.5" fill="#f2b705" fill-opacity="0.7" />
            <circle cx="520" cy="570" r="9" fill="#ffffff" fill-opacity="0.12" />
            <circle cx="520" cy="570" r="3" fill="#ffffff" fill-opacity="0.65" />
          </g>
        </svg>
        <div class="absolute inset-y-0 right-0 w-[3px] bg-gold/80" aria-hidden="true"></div>

        <div class="relative flex h-full flex-col justify-between p-12 xl:p-16">
          <div class="flex items-center gap-4">
            <div class="flex h-12 shrink-0 items-center justify-center rounded-lg bg-white px-2.5 shadow-sm">
              <img src="brand/india-post-logo.png" alt="India Post" class="h-9 w-auto" />
            </div>
            <div class="min-w-0">
              <p class="font-deva text-3xl font-bold leading-none tracking-tight xl:text-4xl" lang="hi">भारतीय डाक</p>
              <div class="mt-1.5 flex items-center gap-2 text-xs">
                <span class="font-semibold uppercase tracking-wider text-gold" translate="no">India Post</span>
                <span class="text-white/40" aria-hidden="true">&middot;</span>
                <span class="text-white/75">Vehicle tracking</span>
              </div>
            </div>
          </div>

          <div class="my-auto max-w-lg py-10">
            <div class="mb-6 h-0.5 w-12 rounded-full bg-gold" aria-hidden="true"></div>
            <h1 class="text-3xl font-semibold leading-[1.2] tracking-tight text-white xl:text-[2.25rem]">
              Vehicle tracking and monitoring for the mail network
            </h1>
            <p class="mt-4 text-base leading-relaxed text-white/80">
              Follow every mail van, trip and alert from one control room.
            </p>
          </div>

          <div class="border-t border-white/15 pt-5">
            <p class="text-xs leading-relaxed text-white/75">
              Department of Posts, Ministry of Communications, Government of India
            </p>
            <div class="mt-3 flex items-center gap-2.5 text-xs text-white/65">
              <span>Powered by</span>
              <img src="brand/cognecto-white.svg" alt="Cognecto" class="h-4 w-auto opacity-95" />
            </div>
          </div>
        </div>
      </aside>

      <!-- Right authentication panel -->
      <main class="flex w-full flex-1 flex-col justify-between px-4 pt-5 pb-6 sm:px-8 lg:px-12 lg:py-8">
        <div class="hidden items-center justify-end lg:flex">
          <ui-lang-switch />
        </div>

        <div [class]="'mx-auto mt-2 w-full sm:mt-4 lg:my-auto ' + (demoOn && demoView() ? 'max-w-[540px]' : 'max-w-[416px]')">
          @if (!demoOn || !demoView()) {
            <section class="rounded-2xl border border-line bg-surface p-5 shadow-[0_4px_24px_rgba(28,31,38,0.06)] sm:p-8" aria-labelledby="login-heading">
              <h2 id="login-heading" class="text-2xl font-semibold tracking-tight text-ink">Sign in</h2>
              <p class="mt-1.5 text-sm text-ink-muted">Use your account username and password.</p>

              @if (returnUrl && !error()) {
                <p class="mt-4 rounded-lg border border-info/25 bg-info-wash px-3.5 py-2.5 text-sm font-medium text-info sm:mt-5">
                  Sign in to continue.
                </p>
              }

              @if (error()) {
                <div role="alert" class="mt-4 flex items-start gap-2.5 rounded-lg border border-bad/30 bg-bad-wash px-3.5 py-3 text-sm font-medium text-bad sm:mt-5">
                  <lucide-icon [img]="alertIcon" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"></lucide-icon>
                  <span>{{ error() }}</span>
                </div>
              }

              @if (locationProblem(); as problem) {
                <div role="alert" class="mt-5 rounded-xl border border-line bg-canvas p-4 sm:mt-6" data-testid="location-panel">
                  <div class="flex items-start gap-3">
                    <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-wash text-red">
                      <lucide-icon [img]="pinOffIcon" class="h-5 w-5" aria-hidden="true"></lucide-icon>
                    </span>
                    <div class="min-w-0">
                      <h3 class="text-base font-semibold text-ink">Turn on location to sign in</h3>
                      <p class="mt-1 text-sm text-ink-muted">{{ locationText(problem) }}</p>
                      <p class="mt-1 text-xs text-ink-muted">Your location is recorded with your sign-in and shown to your administrators.</p>
                    </div>
                  </div>
                  @if (problem === 'denied' || problem === 'system') {
                    <div class="mt-3 rounded-lg border border-line bg-surface p-3 text-sm">
                      <p class="font-semibold text-ink">
                        @if (problem === 'denied') { {{ help.browser }} is blocking location for this site. To turn it on: }
                        @else { This site is allowed, but {{ help.system }} is not letting {{ help.browser }} use your location. To turn it on: }
                      </p>
                      <ol class="mt-2 list-decimal space-y-1 pl-5 text-ink-2">
                        @for (step of problem === 'denied' ? help.siteSteps : help.systemSteps; track step) { <li>{{ step }}</li> }
                      </ol>
                    </div>
                  }
                  <div class="mt-4 flex flex-wrap gap-2">
                    <button type="button" class="btn btn-primary" (click)="retryLocation()" [disabled]="busy()">
                      <lucide-icon [img]="pinIcon" class="h-4 w-4" aria-hidden="true"></lucide-icon>
                      {{ busy() ? 'Checking…' : problem === 'denied' || problem === 'system' ? 'Reload and try again' : 'Turn on location' }}
                    </button>
                  </div>
                </div>
              }

              <form class="mt-5 space-y-4 sm:mt-6 sm:space-y-5" [class.hidden]="locationProblem()" (ngSubmit)="submit()" #f="ngForm" novalidate [attr.aria-busy]="busy()">
              <div>
                <label for="user" class="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-2">Username</label>
                <div class="relative">
                  <lucide-icon [img]="userIcon" class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true"></lucide-icon>
                  <input id="user" name="user" type="text" autocomplete="username" required
                    [(ngModel)]="username" [disabled]="busy()"
                    [attr.aria-invalid]="error() && !username.trim() ? 'true' : null"
                    [class.border-bad]="error() && !username.trim()"
                    [class.border-line-strong]="!(error() && !username.trim())"
                    class="h-11 w-full rounded-lg border bg-surface pl-10 pr-3.5 text-sm text-ink placeholder:text-ink-muted/70 transition-colors hover:border-ink-muted focus:border-red focus:outline-none focus:ring-2 focus:ring-red/20 disabled:cursor-not-allowed disabled:bg-canvas disabled:text-ink-muted" />
                </div>
              </div>

              <div>
                <label for="pass" class="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-2">Password</label>
                <div class="relative">
                  <lucide-icon [img]="lockIcon" class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true"></lucide-icon>
                  <input id="pass" name="pass" [type]="show() ? 'text' : 'password'" autocomplete="current-password" required
                    [(ngModel)]="password" [disabled]="busy()"
                    [attr.aria-invalid]="error() && !password ? 'true' : null"
                    [class.border-bad]="error() && !password"
                    [class.border-line-strong]="!(error() && !password)"
                    class="h-11 w-full rounded-lg border bg-surface pl-10 pr-11 text-sm text-ink transition-colors hover:border-ink-muted focus:border-red focus:outline-none focus:ring-2 focus:ring-red/20 disabled:cursor-not-allowed disabled:bg-canvas disabled:text-ink-muted" />
                  <button type="button" (click)="show.set(!show())" [disabled]="busy()"
                    class="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-line-soft hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red/30 disabled:cursor-not-allowed disabled:opacity-50"
                    [attr.aria-label]="show() ? 'Hide password' : 'Show password'" [attr.aria-pressed]="show()">
                    <lucide-icon [img]="show() ? eyeOff : eye" class="h-4 w-4"></lucide-icon>
                  </button>
                </div>
              </div>

              <button type="submit"
                class="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-red text-sm font-semibold text-white shadow-card transition-colors hover:bg-red-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-60"
                [disabled]="busy()">
                @if (busy()) {
                  <lucide-icon [img]="loaderIcon" class="h-4 w-4 animate-spin" aria-hidden="true"></lucide-icon>
                  <span>{{ checkingLocation() ? 'Checking location' : 'Signing in' }}</span>
                } @else {
                  <span>Sign in</span>
                  <lucide-icon [img]="arrowIcon" class="h-4 w-4" aria-hidden="true"></lucide-icon>
                }
              </button>
              </form>

              @if (demoOn) {
                <div class="mt-3 text-center">
                  <button type="button" (click)="openDemoView()"
                    class="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-xs font-medium text-red transition-colors hover:text-red-deep hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red/30">
                    <span>Sign in with a demo account</span>
                    <lucide-icon [img]="arrowIcon" class="h-3.5 w-3.5" aria-hidden="true"></lucide-icon>
                  </button>
                </div>
              }

              <p class="mt-5 border-t border-line-soft pt-4 text-xs leading-relaxed text-ink-muted sm:mt-6 sm:pt-5">
                Trouble signing in? Contact your MMS unit in-charge or the support desk.
              </p>
            </section>
          } @else {
            <section class="rounded-2xl border border-line bg-surface p-5 shadow-[0_4px_24px_rgba(28,31,38,0.06)] sm:p-6" aria-labelledby="demo-heading" data-testid="demo-guide">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 id="demo-heading" class="text-lg font-semibold tracking-tight text-ink">Demo accounts</h2>
                <button type="button" (click)="closeDemoView()"
                  class="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-ink-muted transition-colors hover:bg-line-soft hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red/30">
                  <lucide-icon [img]="arrowLeftIcon" class="h-3.5 w-3.5" aria-hidden="true"></lucide-icon>
                  <span>Back to sign in</span>
                </button>
              </div>
              <p class="mt-1 text-xs leading-relaxed text-ink-muted">
                Sample data inside the app &middot; Password: <span class="font-mono font-semibold text-ink">{{ demoPassword }}</span>. Choose a role to sign in.
              </p>
              <ul class="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                @for (g of demoGuide; track g.username) {
                  <li (click)="previewDemo(g.username)"
                    [class]="'flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 transition-colors ' + (selectedDemo() === g.username ? 'border-red/40 bg-red/5' : 'border-line-soft hover:border-line')">
                    <div class="min-w-0">
                      <p class="truncate text-xs font-semibold text-ink" [title]="g.title">{{ g.title }}</p>
                      <p class="truncate font-mono text-[11px] text-ink-muted">{{ g.username }}</p>
                    </div>
                    <button type="button" class="btn btn-secondary !h-7 shrink-0 !px-2 text-xs" (click)="$event.stopPropagation(); useDemo(g.username)"
                      [disabled]="busy()"
                      [attr.aria-label]="'Use demo user ' + g.username" [attr.aria-pressed]="selectedDemo() === g.username">
                      Use {{ g.username }}
                    </button>
                  </li>
                }
              </ul>
              @if (activeGuide(); as g) {
                <div class="mt-3 space-y-0.5 rounded-lg border border-line-soft bg-canvas/70 px-3 py-2 text-[11px] leading-snug text-ink-2">
                  <p class="font-semibold text-ink">{{ g.title }}</p>
                  <p><span class="font-medium">Sees:</span> {{ g.sees }}</p>
                  <p><span class="font-medium">Can:</span> {{ g.can }}</p>
                  <p class="text-ink-muted"><span class="font-medium">Try first:</span> {{ g.tryFirst }}</p>
                </div>
              }
            </section>
          }
        </div>

        <!-- Mobile footer attribution (< lg) -->
        <footer class="mt-auto w-full space-y-2 pt-6 text-center lg:hidden">
          <p class="text-[11px] leading-relaxed text-ink-muted">
            Department of Posts, Ministry of Communications, Government of India
          </p>
          <div class="flex items-center justify-center gap-2 text-xs text-ink-muted">
            <span>Powered by</span>
            <span class="inline-flex items-center rounded bg-red-deep px-2 py-0.5 shadow-sm">
              <img src="brand/cognecto-white.svg" alt="Cognecto" class="h-3.5 w-auto" />
            </span>
          </div>
        </footer>

        <div class="hidden h-4 lg:block" aria-hidden="true"></div>
      </main>
    </div>
  `,
})
export class LoginPage {
  protected readonly demoOn = DEMO_ENABLED;
  protected readonly demoGuide = DEMO_GUIDE;
  protected readonly demoPassword = DEMO_PASSWORD;
  protected username = '';
  protected password = '';
  protected readonly show = signal(false);
  protected readonly demoView = signal(false);
  protected readonly selectedDemo = signal(this.demoGuide[0]?.username ?? '');
  protected readonly activeGuide = computed(
    () => this.demoGuide.find((g) => g.username === this.selectedDemo()) ?? this.demoGuide[0] ?? null
  );

  protected openDemoView(): void {
    this.error.set('');
    this.demoView.set(true);
  }

  protected closeDemoView(): void {
    this.demoView.set(false);
  }

  protected previewDemo(user: string): void {
    this.selectedDemo.set(user);
  }

  /** Demo site only: sign in immediately as a demo user. */
  protected useDemo(user: string): void {
    this.selectedDemo.set(user);
    this.username = user;
    this.password = this.demoPassword;
    this.error.set('');
    void this.submit(true);
  }
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  /** Set while the browser would not give a location: the password is not sent until it does. */
  protected readonly locationProblem = signal<LocationProblem | null>(null);
  protected readonly checkingLocation = signal(false);
  protected readonly help = locationHelp();
  protected readonly pinIcon = MapPin;
  protected readonly pinOffIcon = MapPinOff;

  protected readonly eye = Eye;
  protected readonly eyeOff = EyeOff;
  protected readonly alertIcon = TriangleAlert;
  protected readonly userIcon = User;
  protected readonly lockIcon = Lock;
  protected readonly arrowIcon = ArrowRight;
  protected readonly arrowLeftIcon = ArrowLeft;
  protected readonly loaderIcon = LoaderCircle;

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly location = inject(DeviceLocationService);
  /** Where to go after signing in: only a path inside this app. */
  protected readonly returnUrl = this.safeUrl(inject(ActivatedRoute).snapshot.queryParamMap.get('returnUrl'));

  constructor() {
    // The person switched location on in the browser settings while the panel was open: carry on by themselves.
    const stop = this.location.onPermissionChange(() => {
      if (this.locationProblem() && !this.busy()) void this.location.state().then(st => st === 'granted' && void this.submit());
    });
    inject(DestroyRef).onDestroy(stop);
  }

  /** "Try again" on the location panel: ask again and, once allowed, sign in with what was typed. */
  protected retryLocation(): void {
    // A browser that blocked location keeps saying no until the page is reloaded, even after the setting was changed.
    if (this.locationProblem() === 'denied' || this.locationProblem() === 'system') {
      this.location.reload();
      return;
    }
    void this.submit();
  }

  protected locationText(problem: LocationProblem): string {
    switch (problem) {
      case 'denied': return 'Location is switched off for this site, so you cannot sign in yet.';
      case 'system': return 'Location is allowed for this site, but your computer is not letting the browser use it, so you cannot sign in yet.';
      case 'timeout': return 'Your device took too long to find its location. Check that location services are on, then try again.';
      case 'insecure': return 'Location only works on a secure (https) connection. Open the app from its https address.';
      case 'unsupported': return 'This browser cannot share a location. Please use an up-to-date Chrome, Edge, Firefox or Safari.';
      default: return 'Your device could not find its location. Turn on location services for this computer and browser, then try again.';
    }
  }

  /**
   * The location is checked FIRST (the browser shows its Allow / Block popup); only with a position is the password
   * sent. Demo accounts (sample data, nothing recorded) skip it.
   */
  protected async submit(skipLocation = false): Promise<void> {
    if (this.busy()) return;
    if (!this.username.trim() || !this.password) {
      this.error.set('Enter your username and password.');
      return;
    }
    this.error.set('');
    this.busy.set(true);
    if (!skipLocation) {
      this.checkingLocation.set(true);
      const place = await this.location.get();
      this.checkingLocation.set(false);
      if (typeof place === 'string') {
        this.locationProblem.set(place);
        this.busy.set(false);
        return;
      }
      this.locationProblem.set(null);
    }
    this.auth.login(this.username.trim(), this.password).subscribe({
      next: () => void this.router.navigateByUrl(this.returnUrl ?? '/dashboard'),
      error: (e: Error) => {
        this.password = '';
        this.error.set(e.message);
        this.busy.set(false);
      },
    });
  }

  private safeUrl(u: string | null): string | null {
    return u && u.startsWith('/') && !u.startsWith('//') && !u.startsWith('/login') ? u : null;
  }
}
