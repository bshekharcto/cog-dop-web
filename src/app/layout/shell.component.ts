import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map, scan, skip } from 'rxjs';
import { Bell, ChevronDown, CircleHelp, LogOut, LucideAngularModule, Menu, Moon, PanelLeftClose, PanelLeftOpen, ShieldCheck, Sun, User, X } from 'lucide-angular';
import { ActivityTrackerService } from '../core/activity/activity-tracker.service';
import { LocationGateComponent } from '../core/activity/location-gate.component';
import { AuthService } from '../core/auth.service';
import { AlertPreferencesService, AlertPref, ALL_OFF } from '../data/alert-preferences.service';
import { BosonTrackingService } from '../data/boson-tracking.service';
import { DopFeed } from '../data/dop-feed';
import { DopScopeService } from '../data/dop-scope.service';
import { ThemeService } from '../core/theme.service';
import { NAV, titleFor } from '../core/nav';
import { AlertPopupsComponent } from '../shared/alert-popups/alert-popups.component';
import { ShiftReviewPromptComponent } from '../shared/shift-review-prompt/shift-review-prompt.component';
import { LangSwitchComponent } from '../ui/lang-switch.component';
import { ToastService } from '../ui/toast';
import { TooltipDirective } from '../ui/tooltip.directive';
import { Opt, SelectComponent } from '../ui/select.component';

/** Screens whose data follows the circle. Settings, Help, one trip's replay and report schedules do not. */
const CIRCLE_SCOPED = /^\/(dashboard|control-room|trips|alerts|devices|reports)\b(?!\/(replay|schedules))/;

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, LucideAngularModule, AlertPopupsComponent, LocationGateComponent, ShiftReviewPromptComponent, LangSwitchComponent, TooltipDirective, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'menuOpen.set(false)',
  },
  templateUrl: './shell.component.html',
})
export class ShellComponent {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly user = this.auth.user;
  protected readonly initials = computed(() => {
    const n = this.user()?.userName?.trim() ?? '';
    const parts = n.split(/[\s._-]+/).filter(Boolean);
    return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  });

  protected readonly nav = computed(() =>
    NAV.map(g => ({ ...g, items: g.items.filter(i => this.auth.canAccessPath(i.path)) }))
      .filter(g => g.items.length > 0)
  );
  /** On a tablet the menu starts as icons only, so the screen keeps its width. */
  protected readonly collapsed = signal(typeof window !== 'undefined' && window.innerWidth < 1280);
  protected readonly drawer = signal(false);

  /** True on a desktop-size screen (the sidebar is then a fixed column, not a phone drawer). */
  private readonly desktop = signal(typeof matchMedia === 'function' && matchMedia('(min-width: 1024px)').matches);
  /** Icons only: collapsed AND desktop. On a phone the opened drawer always shows the names. */
  protected readonly compact = computed(() => this.collapsed() && this.desktop());

  protected readonly canViewPrivacy = computed(() => this.auth.canAccessPath('settings/privacy'));
  protected readonly menuOpen = signal(false);
  private readonly alertPrefs = inject(AlertPreferencesService);
  private readonly toast = inject(ToastService);
  /** Own Email / SMS / WhatsApp / Pop-ups switches. Loaded once, the first time the menu opens (null until then or if it failed). */
  protected readonly alertPref = signal<AlertPref>(ALL_OFF);
  private alertPrefLoaded = false;
  private readonly boson = inject(BosonTrackingService);
  protected readonly alertChannels = [
    { key: 'emailEnabled', label: 'Email' }, { key: 'smsEnabled', label: 'SMS' }, { key: 'whatsappEnabled', label: 'WhatsApp' }, { key: 'popupEnabled', label: 'Pop-ups' },
  ] as const;
  private readonly profileMenu = viewChild<ElementRef<HTMLElement>>('profileMenu');
  protected readonly icons = { sun: Sun, moon: Moon, bell: Bell, help: CircleHelp, privacy: ShieldCheck, logout: LogOut, menu: Menu, close: X, collapse: PanelLeftClose, expand: PanelLeftOpen, user: User, chevron: ChevronDown };

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(e => e.urlAfterRedirects)
    ),
    { initialValue: this.router.url }
  );
  protected readonly title = computed(() => titleFor(this.url()));
  protected readonly isControlRoom = computed(() => (this.url() || '').includes('control-room'));

  protected readonly scope = inject(DopScopeService);
  protected readonly circle = toSignal(this.scope.circle$, { initialValue: this.scope.circle });
  protected readonly circleOptions = computed<Opt[]>(() => [
    ...(this.scope.canSeeAll ? [{ value: 'all', label: 'All circles' }] : []),
    ...this.scope.circles.map(c => ({ value: c, label: c })),
  ]);
  protected readonly circleScoped = computed(() => CIRCLE_SCOPED.test(this.url()));

  /**
   * A new circle rebuilds the open page, so no screen keeps the old circle's rows, page number or route filter.
   * The Control Room is left alone: it follows the circle live and must stay in Full View.
   */
  protected readonly pageKey = toSignal(
    this.scope.circle$.pipe(
      skip(1),
      filter(() => !this.isControlRoom()),
      scan(n => n + 1, 0)
    ),
    { initialValue: 0 }
  );

  /**
   * Bell count: open alerts (not yet acknowledged) in the newest fleet picture any screen already fetched, kept
   * current by live alert events in the Control Room. Passive: never makes a request of its own.
   */
  private readonly latestFleet = toSignal(inject(DopFeed).fleetLatest$, { initialValue: null });
  protected readonly bell = computed(() => {
    const a = this.latestFleet()?.alerts;
    return { open: a?.open ?? 0, critical: a?.critical ?? 0 };
  });

  constructor() {
    // Live alerts (pop-ups, bell, Alerts table) on every screen: one alerts-only socket, no positions. The Control Room
    // swaps it for the full stream while open. Not for the demo; logout or leaving the shell closes it.
    effect(onCleanup => {
      if (!this.auth.isAuthenticated() || this.auth.isDemoSession()) return;
      this.boson.startAlerts();
      onCleanup(() => this.boson.stopAlerts());
    });
    // User activity: tells the server which screen is open and for how long (see ActivityTrackerService). Never for the demo.
    const tracker = inject(ActivityTrackerService);
    effect(onCleanup => {
      if (!this.auth.isAuthenticated() || this.auth.isDemoSession()) return;
      tracker.start();
      onCleanup(() => tracker.stop());
    });
    const mq = typeof matchMedia === 'function' ? matchMedia('(min-width: 1024px)') : null;
    if (mq) {
      const on = (e: MediaQueryListEvent) => this.desktop.set(e.matches);
      mq.addEventListener('change', on);
      inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', on));
    }
    // close the phone drawer and profile menu after every navigation
    this.router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(() => {
      this.drawer.set(false);
      this.menuOpen.set(false);
    });
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.menuOpen()) return;
    const host = this.profileMenu()?.nativeElement;
    if (!host || !(event.target instanceof Node) || !host.contains(event.target)) {
      this.menuOpen.set(false);
    }
  }

  protected toggleMenu(): void {
    this.menuOpen.update(o => !o);
    if (this.menuOpen() && !this.alertPrefLoaded) {
      this.alertPrefLoaded = true;
      this.alertPrefs.getMine().subscribe(p => this.alertPref.set(p)); // a failed load already arrives as all-off
    }
  }

  /** Saves at once; a failed save puts the switch back. */
  protected setChannel(key: keyof AlertPref, on: boolean): void {
    const before = this.alertPref();
    this.alertPref.set({ ...before, [key]: on });
    this.alertPrefs.saveMine({ ...before, [key]: on }).subscribe({
      next: () => {
        this.toast.success('Alert notifications saved.');
        if (key === 'popupEnabled') this.boson.refreshAlerts();
      },
      error: () => { this.alertPref.set(before); this.toast.error('Could not save alert notifications.'); },
    });
  }

  protected signOut(): void {
    this.menuOpen.set(false);
    this.auth.logout();
  }
}
