import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { LangSwitchComponent } from '../../ui/lang-switch.component';
import { Eye, EyeOff, LucideAngularModule, TriangleAlert } from 'lucide-angular';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, LucideAngularModule, LangSwitchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid min-h-screen lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <!-- Brand side: the gold curves of the India Post mark, drawn large -->
      <aside class="relative hidden overflow-hidden bg-red-deep text-white lg:block">
        <svg class="absolute inset-0 h-full w-full" viewBox="0 0 800 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <linearGradient id="g" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stop-color="#f2b705" stop-opacity="0" />
              <stop offset=".35" stop-color="#f2b705" stop-opacity=".95" />
              <stop offset="1" stop-color="#f2b705" stop-opacity=".9" />
            </linearGradient>
          </defs>
          <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#a91d22" />
            <stop offset="1" stop-color="#6e1015" />
          </linearGradient>
          <rect width="800" height="900" fill="url(#bg)" />
          <g fill="none" stroke="url(#g)" stroke-linecap="round">
            <path d="M-40 470 C 140 640, 330 690, 470 560 S 720 360, 880 250" stroke-width="16" />
            <path d="M-40 540 C 150 710, 350 760, 500 630 S 740 440, 880 330" stroke-width="12" />
            <path d="M-40 605 C 160 770, 370 825, 525 700 S 760 520, 880 410" stroke-width="8" />
          </g>
        </svg>

        <div class="relative flex h-full flex-col justify-between p-12 xl:p-16">
          <div>
            <p class="font-deva text-5xl font-semibold leading-tight xl:text-6xl" lang="hi">भारतीय डाक</p>
            <p class="mt-2 text-xl font-medium text-white/90" translate="no">India Post</p>
          </div>
          <div class="max-w-md">
            <h1 class="text-3xl font-semibold leading-tight xl:text-4xl">Vehicle tracking and monitoring for the mail network</h1>
            <p class="mt-4 text-base text-white/80">Follow every mail van, trip and alert from one control room.</p>
          </div>
          <div>
            <p class="text-sm text-white/70">Department of Posts, Ministry of Communications, Government of India</p>
            <div class="mt-4 flex items-center gap-2.5 text-xs text-white/60">
              <span>Powered by</span>
              <img src="brand/cognecto-white.svg" alt="Cognecto" class="h-5 w-auto opacity-90" />
            </div>
          </div>
        </div>
      </aside>

      <!-- Form side -->
      <main class="relative flex items-center justify-center bg-surface px-6 py-12">
        <ui-lang-switch class="absolute right-4 top-4" />
        <div class="w-full max-w-sm">
          <div class="mb-8 flex items-center gap-3 lg:hidden">
            <img src="brand/india-post-logo.png" alt="India Post" class="h-12 w-auto" />
          </div>

          <h2 class="text-2xl font-semibold text-ink">Sign in</h2>
          <p class="mt-1 text-sm text-ink-muted">Use your account username and password.</p>

          @if (returnUrl && !error()) {
            <p class="mt-5 rounded-lg bg-info-wash px-3 py-2.5 text-sm text-info">Sign in to continue.</p>
          }

          @if (error()) {
            <div role="alert" class="mt-5 flex items-start gap-2 rounded-lg border border-bad/30 bg-bad-wash px-3 py-2.5 text-sm text-bad">
              <lucide-icon [img]="alertIcon" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"></lucide-icon>
              <span>{{ error() }}</span>
            </div>
          }

          <form class="mt-6 space-y-5" (ngSubmit)="submit()" #f="ngForm" novalidate [attr.aria-busy]="busy()">
            <div>
              <label for="user" class="mb-1.5 block text-sm font-medium text-ink-2">Username</label>
              <input id="user" name="user" type="text" autocomplete="username" required
                [(ngModel)]="username" [disabled]="busy()"
                class="h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-ink-muted/70 transition-colors hover:border-ink-muted focus:border-red focus:outline-none focus:ring-2 focus:ring-red/25" />
            </div>

            <div>
              <label for="pass" class="mb-1.5 block text-sm font-medium text-ink-2">Password</label>
              <div class="relative">
                <input id="pass" name="pass" [type]="show() ? 'text' : 'password'" autocomplete="current-password" required
                  [(ngModel)]="password" [disabled]="busy()"
                  class="h-11 w-full rounded-lg border border-line-strong bg-surface pl-3 pr-11 text-base text-ink transition-colors hover:border-ink-muted focus:border-red focus:outline-none focus:ring-2 focus:ring-red/25" />
                <button type="button" (click)="show.set(!show())"
                  class="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-ink-muted hover:text-ink"
                  [attr.aria-label]="show() ? 'Hide password' : 'Show password'" [attr.aria-pressed]="show()">
                  <lucide-icon [img]="show() ? eyeOff : eye" class="h-5 w-5"></lucide-icon>
                </button>
              </div>
            </div>

            <button type="submit"
              class="h-11 w-full rounded-lg bg-red text-base font-semibold text-white shadow-card transition-colors hover:bg-red-deep focus-visible:outline-offset-2 disabled:opacity-60"
              [disabled]="busy()">
              {{ busy() ? 'Signing in' : 'Sign in' }}
            </button>
          </form>

          <p class="mt-8 text-xs text-ink-muted">Trouble signing in? Contact your MMS unit in-charge or the support desk.</p>
        </div>
      </main>
    </div>
  `,
})
export class LoginPage {
  protected username = '';
  protected password = '';
  protected readonly show = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly eye = Eye;
  protected readonly eyeOff = EyeOff;
  protected readonly alertIcon = TriangleAlert;

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  /** Where to go after signing in: only a path inside this app. */
  protected readonly returnUrl = this.safeUrl(inject(ActivatedRoute).snapshot.queryParamMap.get('returnUrl'));

  protected submit(): void {
    if (this.busy()) return;
    if (!this.username.trim() || !this.password) {
      this.error.set('Enter your username and password.');
      return;
    }
    this.error.set('');
    this.busy.set(true);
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
