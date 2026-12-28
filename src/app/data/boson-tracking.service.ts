import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, NgZone, inject } from '@angular/core';
import { BehaviorSubject, EMPTY, Observable, Subject, Subscription, distinctUntilChanged } from 'rxjs';
import { environment } from '../../environments/environment';
import { LiveAlertEvent, LivePacket, LiveTrackingUpdate, livePacketsOf, parseFrame } from './boson-live-frames';
import { browserStore, pickBosonWsUrl } from './boson-ws-url';

export type { LiveAlertEvent, LivePacket, LiveTrackingUpdate } from './boson-live-frames';

interface HandshakeResponse {
  ticket: string;
  expiresInSeconds: number;
  /** This user's alert level (escalation): 0 = no alert pop-ups, 1 = every alert, n = alerts at level n or above. */
  alertNotifyLevel?: number;
}

/** Close codes emitted by Boson's `/ws/live` that require minting a fresh ticket. */
const REAUTH_IMMEDIATE_CODE = 4010;

/** The new live-stream host that fails to open this many times in a row is dropped for the rest of the session. */
const NEW_HOST_MAX_FAILURES = 3;
const REAUTH_JITTER_MS = 15_000;
const MAX_BACKOFF_MS = 30_000;
/** Packets are held this long and emitted as one batch holding only the newest packet per IMEI. */
const LIVE_FLUSH_MS = 1200;
/** A tab hidden this long closes its socket (frees a Boson connection); it reconnects the moment the tab is visible again. */
const HIDDEN_DISCONNECT_MS = 3 * 60_000;

/** 'all' = positions + alerts (Control Room); 'alerts' = alerts only (`&mode=alerts`, every other screen, no GPS traffic). */
export type LiveMode = 'all' | 'alerts';

@Injectable({ providedIn: 'root' })
export class BosonTrackingService {
  private readonly http = inject(HttpClient);
  private readonly zone = inject(NgZone);
  private readonly open$ = new BehaviorSubject(false);
  private readonly alertsSubject = new Subject<LiveAlertEvent>();
  private readonly packetsSubject = new Subject<LivePacket>();

  /** True while the fleet WebSocket is open. The fleet poll slows down while it is, since positions arrive live. */
  readonly liveOpen$: Observable<boolean> = this.open$.pipe(distinctUntilChanged());

  /**
   * Critical alert events (SOS / tamper / power cut: new, acknowledged, escalated, resolved) for vehicles this
   * user can see, while the fleet socket is open. Emitted at once and inside the Angular zone (a handful a
   * minute). After a reconnect the alert list must be re-fetched from Beta once: events sent while the socket
   * was down are not replayed.
   */
  readonly alertEvents$: Observable<LiveAlertEvent> = this.alertsSubject.asObservable();

  /**
   * Every device packet the fleet socket receives, one by one with all its fields (the position stream above keeps only
   * the newest per vehicle). Emitted outside the Angular zone: no screen work per packet, the subscriber batches. While
   * nobody subscribes, frames are not even parsed a second time. The socket itself is opened by the fleet stream.
   */
  readonly packets$: Observable<LivePacket> = this.packetsSubject.asObservable();

  private notifyLevel = 1;

  /**
   * This user's alert level, from the last tracking handshake (Beta works it out from the user's roles and the
   * client's escalation rules). Boson already filters new and escalated alerts by it; the feed checks it again.
   * 1 (every alert) until a handshake says otherwise, and for every client without escalation rules.
   */
  get alertNotifyLevel(): number {
    return this.notifyLevel;
  }

  // At most ONE socket per tab: the Control Room's 'all' stream replaces the alerts-only one while it is subscribed.
  private alertsWanted = false;
  /** This user's level is 0 (no alert pop-ups): no alerts-only socket is held open for them. */
  private alertsOff = false;
  private fleetSubs = 0;
  private alertsSub: Subscription | null = null;

  /** Keeps an alerts-only socket open on every screen (call once per authenticated, non-demo session). */
  startAlerts(): void {
    this.alertsWanted = true;
    this.syncAlerts();
  }

  /** The user changed their pop-up switch: re-run the handshake so the new level applies without a page reload. */
  refreshAlerts(): void {
    if (!this.alertsWanted) return;
    this.alertsOff = false;
    this.alertsSub?.unsubscribe();
    this.alertsSub = null;
    this.syncAlerts();
  }

  /** Closes the alerts-only socket (logout, shell destroyed) and forgets this user's level. */
  stopAlerts(): void {
    this.alertsWanted = false;
    this.alertsOff = false;
    this.notifyLevel = 1;
    this.syncAlerts();
  }

  private syncAlerts(): void {
    const want = this.alertsWanted && !this.alertsOff && this.fleetSubs === 0;
    if (want && !this.alertsSub) {
      this.alertsSub = this.stream('alerts').subscribe({ complete: () => (this.alertsSub = null) });
    } else if (!want && this.alertsSub) {
      this.alertsSub.unsubscribe();
      this.alertsSub = null;
    }
  }

  /**
   * Opens one fleet-wide Boson WebSocket (positions + alerts) using short-lived Beta handshake tickets.
   * Emits batches: every LIVE_FLUSH_MS, the newest packet of each IMEI received since the last batch.
   * While subscribed it replaces the alerts-only socket; when the last subscriber leaves, that one comes back.
   */
  connectFleetTracking(): Observable<LiveTrackingUpdate[]> {
    return new Observable<LiveTrackingUpdate[]>((observer) => {
      this.fleetSubs++;
      this.syncAlerts(); // close the alerts-only socket before the full one opens
      const sub = this.stream('all').subscribe(observer);
      return () => {
        sub.unsubscribe();
        this.fleetSubs--;
        this.syncAlerts();
      };
    });
  }

  private stream(mode: LiveMode): Observable<LiveTrackingUpdate[]> {
    if (!environment.bosonWsUrl) return EMPTY;
    // Only the full stream drives liveOpen$ (it slows the fleet poll, which an alerts-only socket must not do).
    const setOpen = (v: boolean) => {
      if (mode === 'all') this.open$.next(v);
    };
    return new Observable<LiveTrackingUpdate[]>((observer) => {
      let stopped = false;
      let ws: WebSocket | null = null;
      let handshakeSub: Subscription | null = null;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      let backoffMs = 1_000;
      // If the new host will not open, this session goes back to the original host (the other one is known to work).
      let newHostFailures = 0;
      let forceOriginalHost = false;
      let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
      let pausedForHidden = false;

      const pending = new Map<string, LiveTrackingUpdate>();
      let flushTimer: ReturnType<typeof setTimeout> | null = null;

      const flush = () => {
        flushTimer = null;
        if (stopped || pending.size === 0) return;
        if (document.hidden) return; // the REST poll is paused too; onVisible flushes
        const batch = [...pending.values()];
        pending.clear();
        this.zone.run(() => observer.next(batch));
      };

      const enqueue = (u: LiveTrackingUpdate) => {
        const prev = pending.get(u.imei);
        if (prev && prev.ts && u.ts && Date.parse(u.ts) < Date.parse(prev.ts)) return;
        pending.set(u.imei, u);
        if (flushTimer === null) flushTimer = setTimeout(flush, LIVE_FLUSH_MS);
      };

      const clearRetry = () => {
        if (retryTimer !== null) {
          clearTimeout(retryTimer);
          retryTimer = null;
        }
      };

      /** Closes the socket without triggering the backoff reconnect (handlers are detached first). */
      const closeSocketQuietly = () => {
        if (!ws) return;
        const s = ws;
        ws = null;
        s.onclose = null;
        s.onerror = null;
        s.onmessage = null;
        s.close();
      };

      const onVisible = () => {
        if (document.hidden) {
          if (hiddenTimer === null) {
            hiddenTimer = setTimeout(() => {
              hiddenTimer = null;
              if (stopped || !document.hidden) return;
              pausedForHidden = true;
              clearRetry();
              handshakeSub?.unsubscribe();
              handshakeSub = null;
              closeSocketQuietly();
              setOpen(false);
            }, HIDDEN_DISCONNECT_MS);
          }
          return;
        }
        if (hiddenTimer !== null) {
          clearTimeout(hiddenTimer);
          hiddenTimer = null;
        }
        if (pausedForHidden) {
          pausedForHidden = false;
          backoffMs = 1_000;
          connect();
        }
        if (flushTimer === null) flush();
      };
      document.addEventListener('visibilitychange', onVisible);

      const scheduleReconnect = (delayMs: number) => {
        if (stopped) return;
        clearRetry();
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (!stopped) connect();
        }, delayMs);
      };

      const connect = () => {
        if (stopped || pausedForHidden) return;
        handshakeSub?.unsubscribe();
        handshakeSub = this.http
          .get<HandshakeResponse>(`${environment.apiUrl}/map/tracking/handshake`)
          .subscribe({
            next: (res) => {
              if (stopped || !res?.ticket) return;
              const level = res.alertNotifyLevel;
              this.notifyLevel = typeof level === 'number' && Number.isInteger(level) && level >= 0 ? level : 1;
              if (mode === 'alerts' && this.notifyLevel === 0) {
                this.alertsOff = true; // nothing to show this user: do not hold a socket open
                observer.complete();
                return;
              }
              // Ticket is a small, constant-size JWT ({sub, jti, exp}) — the IMEI
              // list is registered with Boson out-of-band by Beta, keyed by jti,
              // so it never has to ride along in this URL. See boson's
              // routers/live_tracking.py module docstring ("Ticket size").
              // Created outside the Angular zone so per-packet handlers trigger no change detection;
              // flush() re-enters the zone once per batch.
              const target = forceOriginalHost
                ? { url: environment.bosonWsUrl, isNew: false }
                : pickBosonWsUrl(environment, browserStore());
              let opened = false;
              const socket = this.zone.runOutsideAngular(
                () => new WebSocket(`${target.url}?ticket=${encodeURIComponent(res.ticket)}${mode === 'alerts' ? '&mode=alerts' : ''}`)
              );
              ws = socket;

              socket.onopen = () => {
                opened = true;
                if (target.isNew) newHostFailures = 0;
                backoffMs = 1_000;
                if (ws === socket) setOpen(true);
              };

              socket.onmessage = (event) => {
                if (stopped || typeof event.data !== 'string') return;
                try {
                  const frame = parseFrame(event.data);
                  if (mode === 'all' && this.packetsSubject.observed) for (const p of livePacketsOf(event.data)) this.packetsSubject.next(p);
                  if (mode === 'all') for (const u of frame.updates) enqueue(u); // an older Boson ignores mode=alerts and still sends positions
                  // Alerts skip the position batching: a pop-up must not wait for the next flush.
                  if (frame.alerts.length) this.zone.run(() => frame.alerts.forEach((a) => this.alertsSubject.next(a)));
                } catch {
                  // Ignore malformed frames so one bad packet never kills the stream.
                }
              };

              socket.onerror = () => {
                // Browser always follows onerror with onclose; let onclose handle backoff.
              };

              socket.onclose = (ev) => {
                if (ws === socket) {
                  ws = null;
                  setOpen(false);
                }
                if (stopped) return;
                if (!opened && target.isNew && ++newHostFailures >= NEW_HOST_MAX_FAILURES) forceOriginalHost = true;
                if (ev.code === REAUTH_IMMEDIATE_CODE) {
                  backoffMs = 1_000;
                  // Spread 4010 reconnects across browsers so a shared token expiry/restart does not spike Beta.
                  scheduleReconnect(Math.floor(Math.random() * REAUTH_JITTER_MS));
                } else {
                  const delay = backoffMs;
                  backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
                  scheduleReconnect(delay);
                }
              };
            },
            error: (err: unknown) => {
              if (stopped) return;
              if (err instanceof HttpErrorResponse && err.status === 404) {
                observer.complete();
                return;
              }
              const delay = backoffMs;
              backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
              scheduleReconnect(delay);
            },
          });
      };

      let sawOffline = false;
      const onOffline = () => {
        sawOffline = true;
      };
      const onOnline = () => {
        if (stopped || pausedForHidden) return;
        // Replace sockets that survived a network drop half-open once connectivity returns.
        if (ws && (sawOffline || ws.readyState !== WebSocket.OPEN)) {
          closeSocketQuietly();
          setOpen(false);
        }
        sawOffline = false;
        if (ws?.readyState === WebSocket.OPEN || ws?.readyState === WebSocket.CONNECTING) return;
        backoffMs = 1_000;
        scheduleReconnect(0);
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('offline', onOffline);
        window.addEventListener('online', onOnline);
      }

      connect();

      return () => {
        stopped = true;
        if (typeof window !== 'undefined') {
          window.removeEventListener('offline', onOffline);
          window.removeEventListener('online', onOnline);
        }
        document.removeEventListener('visibilitychange', onVisible);
        if (flushTimer !== null) clearTimeout(flushTimer);
        flushTimer = null;
        if (hiddenTimer !== null) clearTimeout(hiddenTimer);
        hiddenTimer = null;
        pending.clear();
        clearRetry();
        handshakeSub?.unsubscribe();
        handshakeSub = null;
        closeSocketQuietly();
        setOpen(false);
      };
    });
  }
}
