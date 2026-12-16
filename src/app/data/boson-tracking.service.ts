import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, NgZone, inject } from '@angular/core';
import { BehaviorSubject, EMPTY, Observable, Subscription, distinctUntilChanged } from 'rxjs';
import { environment } from '../../environments/environment';
import { browserStore, pickBosonWsUrl } from './boson-ws-url';

export interface LiveTrackingUpdate {
  imei: string;
  /** null when the packet carried no GPS fix: the device is alive, but its position is unchanged. */
  lat: number | null;
  lon: number | null;
  speed: number | null;
  heading: number | null;
  ts: string | null;
  ignition: boolean;
  /** running / idle / halted as decided by Boson with Beta's rule. Absent on older packets and when the packet had no speed. */
  status?: 'running' | 'idle' | 'halted';
  /** Boson announced this vehicle went quiet (no packet for 15 minutes). Position, speed and ignition are not meaningful. */
  offline?: boolean;
}

interface HandshakeResponse {
  ticket: string;
  expiresInSeconds: number;
}

/** Close codes emitted by Boson's `/ws/live` that require minting a fresh ticket. */
const REAUTH_IMMEDIATE_CODE = 4010;

/** The new live-stream host that fails to open this many times in a row is dropped for the rest of the session. */
const NEW_HOST_MAX_FAILURES = 3;
const REAUTH_JITTER_MS = 15_000;
const MAX_BACKOFF_MS = 30_000;
/** Packets are held this long and emitted as one batch holding only the newest packet per IMEI. */
const LIVE_FLUSH_MS = 500;
/** A tab hidden this long closes its socket (frees a Boson connection); it reconnects the moment the tab is visible again. */
const HIDDEN_DISCONNECT_MS = 3 * 60_000;

function parseUpdate(msg: unknown): LiveTrackingUpdate | null {
  const m = msg as Record<string, unknown> | null;
  if (typeof m?.['imei'] !== 'string') return null;
  if (m['type'] === 'offline') {
    return { imei: m['imei'], lat: null, lon: null, speed: null, heading: null, ts: typeof m['ts'] === 'string' ? m['ts'] : null, ignition: false, offline: true };
  }
  // A packet without a usable fix still proves the device is online: keep it, with no position.
  const hasFix =
    typeof m['lat'] === 'number' && Number.isFinite(m['lat']) && typeof m['lon'] === 'number' && Number.isFinite(m['lon']);
  return {
    imei: m['imei'],
    lat: hasFix ? (m['lat'] as number) : null,
    lon: hasFix ? (m['lon'] as number) : null,
    speed: typeof m['speed'] === 'number' && Number.isFinite(m['speed']) ? m['speed'] : null,
    heading: typeof m['heading'] === 'number' && Number.isFinite(m['heading']) ? m['heading'] : null,
    ts: typeof m['ts'] === 'string' ? m['ts'] : null,
    ignition: Boolean(m['ignition']),
    ...(m['status'] === 'running' || m['status'] === 'idle' || m['status'] === 'halted' ? { status: m['status'] } : {}),
  };
}

/** A frame is one update object, or an array of them. Pings and malformed entries yield nothing. */
function parseFrame(data: string): LiveTrackingUpdate[] {
  const msg = JSON.parse(data);
  if (Array.isArray(msg)) {
    return msg.map(parseUpdate).filter((u): u is LiveTrackingUpdate => u !== null);
  }
  if (msg?.type === 'ping') return [];
  const u = parseUpdate(msg);
  return u ? [u] : [];
}

@Injectable({ providedIn: 'root' })
export class BosonTrackingService {
  private readonly http = inject(HttpClient);
  private readonly zone = inject(NgZone);
  private readonly open$ = new BehaviorSubject(false);

  /** True while the fleet WebSocket is open. The fleet poll slows down while it is, since positions arrive live. */
  readonly liveOpen$: Observable<boolean> = this.open$.pipe(distinctUntilChanged());

  /**
   * Opens one fleet-wide Boson WebSocket using short-lived Beta handshake tickets.
   * Emits batches: every LIVE_FLUSH_MS, the newest packet of each IMEI received since the last batch.
   */
  connectFleetTracking(): Observable<LiveTrackingUpdate[]> {
    if (!environment.bosonWsUrl) return EMPTY;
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
              this.open$.next(false);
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
                () => new WebSocket(`${target.url}?ticket=${encodeURIComponent(res.ticket)}`)
              );
              ws = socket;

              socket.onopen = () => {
                opened = true;
                if (target.isNew) newHostFailures = 0;
                backoffMs = 1_000;
                if (ws === socket) this.open$.next(true);
              };

              socket.onmessage = (event) => {
                if (stopped || typeof event.data !== 'string') return;
                try {
                  for (const u of parseFrame(event.data)) enqueue(u);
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
                  this.open$.next(false);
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
          this.open$.next(false);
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
        this.open$.next(false);
      };
    });
  }
}
