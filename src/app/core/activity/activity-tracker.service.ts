import { HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ActivityApi } from '../../data/activity.api';
import { ReportRequest, StartRequest, StartResponse } from '../../data/activity.models';
import { AuthService } from '../auth.service';
import { DeviceLocationService, Place } from '../device-location.service';
import { APP_KEY, modulePathOf, normalizeModulePath } from './module-key';
import { PageClock, PageDelta } from './page-clock';

export { APP_KEY };
const SESSION_KEY = 'dop.activity.session';
/** Clock key of screens with no module. */
const OTHER = '';
/** Time is added to the open page this often, so a sleeping laptop shows up as one big gap (which is capped). */
const TICK_MS = 15_000;
const DEFAULT_HEARTBEAT_S = 120;
/**
 * A report with no new time (idle or nothing counted) is not sent, except this often, so the server does not close
 * the session (activity.expire-seconds = 30 min) and the stored session id stays reusable (REUSE_MS = 20 min).
 */
const KEEPALIVE_MS = 10 * 60_000;
/** A stored session is reused by a new tab only if some tab reported within this time (the server keeps it 30 minutes). */
const REUSE_MS = 20 * 60_000;
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'];

export type { Place };

/** What the location screen shows. 'none' = no screen. */
export type LocationGate = 'none' | 'checking' | 'denied' | 'system' | 'unavailable' | 'timeout' | 'insecure';

interface Stored {
  id: number;
  user: string | undefined;
  /** End of the sign-in token: a new login never reuses the previous login's session. */
  tk: string;
  seen: number;
  /** The server said this user's role may open the User activity report. */
  view?: boolean;
}

/**
 * Tells cog-core-api which module the person has open and for how long, so Root / Admin can see the
 * User activity report. Started once by the shell after sign-in, stopped when it closes.
 *
 *  - POST /activity/start when the app opens (the server answers whether to track, the session id, how often to
 *    report and whether a location is required);
 *  - POST /activity/{id}/report every heartbeat, with the seconds per module since the last report;
 *  - time counts only while the tab is visible and the person is not idle (no mouse, key or touch for a few minutes);
 *  - one last report when the tab is hidden, closed, or the person signs out;
 *  - all tabs of one browser share ONE session (kept in localStorage), so two tabs are one sign-in, and only the tab
 *    being looked at adds time;
 *  - HTTP 410 = the session ended on the server (30 minutes without a report): the unsent seconds are kept and a new
 *    session is started (by one tab only);
 *  - HTTP 428 = this app may not be used without a location: {@link gate} tells the screen to block until it is given.
 *
 * It must never get in the way of the work itself: every failure is swallowed and the seconds are simply sent with the
 * next report. Reports use fetch with keepalive (not HttpClient) so they still go out while the page is being closed.
 * Nothing is sent for the sample (demo) build.
 */
@Injectable({ providedIn: 'root' })
export class ActivityTrackerService {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ActivityApi);
  private readonly router = inject(Router);
  private readonly deviceLocation = inject(DeviceLocationService);

  /** The location screen: anything but 'none' blocks the app until the person allows location (or signs out). */
  readonly gate = signal<LocationGate>('none');

  private clock: PageClock | null = null;
  private running = false;
  private sessionId: number | null = null;
  private starting: Promise<boolean> | null = null;
  /** The server said not to track this user (or this build): stop asking. */
  private disabled = false;
  /** Location is mandatory for this app (told by the server) and has not been given yet: no calls until retried. */
  private blocked = false;
  private locationRequired = false;
  private idleMs = 0;
  private lastInput = Date.now();
  private beat: ReturnType<typeof setInterval> | null = null;
  private heartbeatMs = DEFAULT_HEARTBEAT_S * 1000;
  private timers: ReturnType<typeof setInterval>[] = [];
  private offs: (() => void)[] = [];

  start(): void {
    if (this.running || !this.auth.isAuthenticated() || this.auth.isDemoSession() || typeof document === 'undefined') return;
    this.running = true;
    this.disabled = false;
    this.blocked = false;
    this.lastInput = Date.now();
    const clock = new PageClock();
    this.clock = clock;
    clock.setVisible(document.visibilityState === 'visible');
    clock.setPage(modulePathOf(this.router.url) ?? OTHER);
    this.auth.loadModuleCatalog();

    const sub = this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)).subscribe(e => clock.setPage(modulePathOf(e.urlAfterRedirects) ?? OTHER));
    this.offs.push(() => sub.unsubscribe());
    this.listen(document, 'visibilitychange', () => this.onVisibility());
    this.listen(window, 'pagehide', () => void this.flush(false, true));
    for (const type of INPUT_EVENTS) this.listen(window, type, () => this.onInput(), true);
    this.offs.push(this.auth.registerLogoutHook(() => this.signOut()));

    this.timers.push(setInterval(() => this.onTick(), TICK_MS));
    this.setHeartbeat(this.heartbeatMs);
    void this.ensureSession(false);
  }

  stop(): void {
    this.running = false;
    this.timers.forEach(clearInterval);
    this.timers = [];
    if (this.beat) clearInterval(this.beat);
    this.beat = null;
    this.offs.forEach(off => off());
    this.offs = [];
    this.clock = null;
    this.sessionId = null;
    this.starting = null;
    this.gate.set('none');
  }

  /** The "Try again" button of the location screen. */
  retryLocation(): void {
    this.blocked = false;
    this.starting = null;
    void this.ensureSession(false);
  }

  // ------------------------------------------------------------------ idle / focus

  private onInput(): void {
    this.lastInput = Date.now();
    if (this.clock?.isIdle) this.clock.setIdle(false);
  }

  private onTick(): void {
    const clock = this.clock;
    if (!clock) return;
    if (this.idleMs > 0 && Date.now() - this.lastInput > this.idleMs && !clock.isIdle) clock.setIdle(true);
    clock.tick();
  }

  // ------------------------------------------------------------------ session

  /** (Re)starts the report timer. The server decides how often (see StartResponse.heartbeatSeconds). */
  private setHeartbeat(ms: number): void {
    this.heartbeatMs = ms;
    if (this.beat) clearInterval(this.beat);
    this.beat = setInterval(() => void this.flush(false, false), ms);
  }

  /**
   * Makes sure this tab has a session id. `dead` is the id the server just refused: it is never reused, so exactly one
   * of several tabs starts the new session and the others pick it up from storage.
   */
  private ensureSession(resumed: boolean, dead: number | null = null): Promise<boolean> {
    if (this.disabled || this.blocked) return Promise.resolve(false);
    if (this.sessionId !== null) return Promise.resolve(true);
    this.starting ??= this.exclusively(async () => {
      const stored = this.readStored();
      if (stored !== null && stored !== dead) {
        this.sessionId = stored;
        this.auth.activityViewerRole.set(this.readStoredView());
        return true;
      }
      return this.startOnServer(resumed);
    }).finally(() => (this.starting = null));
    return this.starting;
  }

  /** Runs `work` in one tab at a time (Web Locks), so two tabs opening together do not each start a session. */
  private exclusively<T>(work: () => Promise<T>): Promise<T> {
    const locks = (navigator as Navigator & { locks?: { request: <R>(name: string, cb: () => Promise<R>) => Promise<R> } }).locks;
    return locks ? locks.request('dop-activity-session', work) : work();
  }

  private async startOnServer(resumed: boolean): Promise<boolean> {
    try {
      const body: StartRequest = { app: APP_KEY, screen: `${screen.width}x${screen.height}`, resumed };
      if (this.locationRequired) {
        const place = await this.readLocation(false);
        if (typeof place === 'string') return this.block(place);
        body.location = place;
      } else {
        // The sign-in screen already read the position; record it with the sign-in even when the server does not insist.
        const known = this.deviceLocation.fresh();
        if (known) body.location = known;
      }
      let res = await this.callStart(body);
      if (res === 'need-location') {
        // The server wants a location and none was sent: ask the browser, then try once more.
        this.locationRequired = true;
        const place = await this.readLocation(true);
        if (typeof place === 'string') return this.block(place);
        body.location = place;
        res = await this.callStart(body);
        if (res === 'need-location') return this.block('unavailable');
      }
      if (!res) return false; // server not reachable: the next report tries again
      // Whether this person may open the report, also when their own sign-ins are not recorded (e.g. a superuser).
      this.auth.activityViewerRole.set(res.canView === true);
      if (!res.tracked || res.sessionId == null) {
        this.disabled = true; // tracking is off for this user: stop asking
        return false;
      }
      this.gate.set('none');
      this.locationRequired = res.locationRequired === true;
      this.idleMs = Math.max(0, res.idleSeconds ?? 0) * 1000;
      this.sessionId = res.sessionId;
      const ms = Math.max(15, res.heartbeatSeconds || DEFAULT_HEARTBEAT_S) * 1000;
      if (ms !== this.heartbeatMs && this.running) this.setHeartbeat(ms);
      this.store(res.sessionId);
      return true;
    } catch {
      return false;
    }
  }

  private callStart(body: StartRequest): Promise<StartResponse | 'need-location' | null> {
    return new Promise(resolve =>
      this.api.start(body).subscribe({
        next: r => resolve(r),
        error: (e: unknown) => resolve(e instanceof HttpErrorResponse && e.status === 428 ? 'need-location' : null),
      })
    );
  }

  /** Location is required but could not be read: show the screen and stop calling the server until "Try again". */
  private block(reason: Exclude<LocationGate, 'none' | 'checking'>): false {
    this.blocked = true;
    this.gate.set(reason);
    return false;
  }

  /** Asks the browser for the position (it prompts the first time). A string is the reason it could not be read. */
  private async readLocation(show: boolean): Promise<Place | Exclude<LocationGate, 'none' | 'checking'>> {
    if (show) this.gate.set('checking');
    const r = await this.deviceLocation.get();
    return r === 'unsupported' ? 'unavailable' : r;
  }

  // ------------------------------------------------------------------ reporting

  private onVisibility(): void {
    const clock = this.clock;
    if (!clock) return;
    if (document.visibilityState === 'hidden') {
      clock.setVisible(false);
      void this.flush(false, true); // may be the last thing this page ever does
    } else {
      clock.setVisible(true);
      void this.flush(false, false); // tells the server the person is back (starts a new session if it expired meanwhile)
    }
  }

  /** Sign-out: the last report; the caller waits for it so it arrives before the server closes the sign-in. */
  private signOut(): Promise<void> {
    const sent = this.flush(true, true);
    this.clearStored(null);
    return sent;
  }

  /** When the last report reached the server (0 = none yet in this tab). */
  private lastSentAt = 0;

  /**
   * Sends what has been counted. While the tab is hidden nothing is sent unless there is time still to report,
   * so a forgotten tab does not look "active".
   */
  private async flush(end: boolean, keepalive: boolean): Promise<void> {
    const clock = this.clock;
    if (!clock || !this.running || this.blocked) return;
    const token = this.auth.token(); // read now: on sign-out the token is gone a moment later
    const pages = clock.drain();
    // Nothing new to report: skip it (fewer calls to the backend). Hidden tabs never send empty reports; visible
    // ones only as a keep-alive every KEEPALIVE_MS. The last report on sign-out (end) always goes.
    if (pages.length === 0 && !end) {
      if (document.visibilityState === 'hidden' || Date.now() - this.lastSentAt < KEEPALIVE_MS) return;
    }
    if (!(await this.ensureSession(false))) {
      clock.restore(pages);
      return;
    }
    const sent = await this.post(token, pages, clock.current, end, keepalive);
    if (sent === 'gone') {
      // The server closed this session (30 minutes without a report). Keep the seconds for the new one.
      clock.restore(pages);
      const dead = this.sessionId;
      this.clearStored(dead);
      this.sessionId = null;
      if (!end && (await this.ensureSession(true, dead)) && this.running) await this.flush(false, keepalive);
    } else if (sent === 'failed') {
      clock.restore(pages);
    } else {
      this.lastSentAt = Date.now();
      if (this.sessionId !== null) this.touchStored(this.sessionId);
    }
  }

  /** The module id and name for a clock key (a module path), from the modules GET /auth/modules returned. */
  private moduleOf(path: string | null): { moduleId: number | null; moduleName: string | null } {
    const m = path ? this.auth.moduleCatalog().get(normalizeModulePath(path)) : undefined;
    return m ? { moduleId: m.id, moduleName: m.name } : { moduleId: null, moduleName: null };
  }

  private async post(token: string | null, pages: PageDelta[], page: string | null, end: boolean, keepalive: boolean): Promise<'ok' | 'gone' | 'failed'> {
    const id = this.sessionId;
    if (!token || id === null) return 'failed';
    try {
      const body: ReportRequest = {
        pages: pages.map(p => ({ ...this.moduleOf(p.page), seconds: p.seconds, visits: p.visits })),
        ...this.moduleOf(page),
        end: end || undefined,
      };
      const res = await fetch(`${environment.apiUrl}/activity/${id}/report`, {
        method: 'POST',
        keepalive,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      if (res.status === 410 || res.status === 404) return 'gone';
      return res.ok ? 'ok' : 'failed';
    } catch {
      return 'failed';
    }
  }

  // ------------------------------------------------------------------ small helpers

  private listen(target: Document | Window, type: string, fn: () => void, passive = false): void {
    target.addEventListener(type, fn, passive ? { passive: true, capture: true } : undefined);
    this.offs.push(() => target.removeEventListener(type, fn, passive ? { capture: true } : undefined));
  }

  private tokenTail(): string {
    return (this.auth.token() ?? '').slice(-16);
  }

  /**
   * The session id is kept per browser (all tabs share it), with the user and this login's token, and the last time
   * a tab reported. It is reused only for the same login and only while it is likely still open on the server.
   */
  private readStored(): number | null {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const v = JSON.parse(raw) as Partial<Stored>;
      const fresh = typeof v.seen === 'number' && Date.now() - v.seen < REUSE_MS;
      return typeof v.id === 'number' && fresh && v.user === this.auth.user()?.userId && v.tk === this.tokenTail() ? v.id : null;
    } catch {
      return null;
    }
  }

  /** Whether the tab that started the session was told the user may open the report (a reload skips /start). */
  private readStoredView(): boolean {
    try {
      return (JSON.parse(localStorage.getItem(SESSION_KEY) ?? '{}') as Partial<Stored>).view === true;
    } catch {
      return false;
    }
  }

  private store(id: number): void {
    try {
      const v: Stored = { id, user: this.auth.user()?.userId, tk: this.tokenTail(), seen: Date.now(), view: this.auth.activityViewerRole() };
      localStorage.setItem(SESSION_KEY, JSON.stringify(v));
    } catch {
      /* storage blocked: each tab then keeps its own session */
    }
  }

  private touchStored(id: number): void {
    if (this.readStored() === id) this.store(id);
  }

  /** Forgets the stored session, but only if it is `id` (another tab may already have stored a newer one). */
  private clearStored(id: number | null): void {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return;
      if (id === null || (JSON.parse(raw) as Partial<Stored>).id === id) localStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
  }
}
