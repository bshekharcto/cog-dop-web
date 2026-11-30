import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, Subscription } from 'rxjs';
import { environment } from '../../environments/environment';

export interface LiveTrackingUpdate {
  imei: string;
  lat: number;
  lon: number;
  speed: number | null;
  heading: number | null;
  ts: string | null;
  ignition: boolean;
}

interface HandshakeResponse {
  ticket: string;
  expiresInSeconds: number;
}

/** Close codes emitted by Boson's `/ws/live` that require minting a fresh ticket. */
const REAUTH_IMMEDIATE_CODE = 4010;
const MAX_BACKOFF_MS = 30_000;

@Injectable({ providedIn: 'root' })
export class BosonTrackingService {
  private readonly http = inject(HttpClient);

  /** Opens one fleet-wide Boson WebSocket using short-lived Beta handshake tickets. */
  connectFleetTracking(): Observable<LiveTrackingUpdate> {
    if (!environment.bosonWsUrl) return EMPTY;
    return new Observable<LiveTrackingUpdate>((observer) => {
      let stopped = false;
      let ws: WebSocket | null = null;
      let handshakeSub: Subscription | null = null;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      let backoffMs = 1_000;

      const clearRetry = () => {
        if (retryTimer !== null) {
          clearTimeout(retryTimer);
          retryTimer = null;
        }
      };

      const scheduleReconnect = (delayMs: number) => {
        if (stopped) return;
        clearRetry();
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (!stopped) connect();
        }, delayMs);
      };

      const connect = () => {
        if (stopped) return;
        handshakeSub?.unsubscribe();
        handshakeSub = this.http
          .get<HandshakeResponse>(`${environment.apiUrl}/map/tracking/handshake`)
          .subscribe({
            next: (res) => {
              if (stopped || !res?.ticket) return;
              const socket = new WebSocket(
                `${environment.bosonWsUrl}?ticket=${encodeURIComponent(res.ticket)}`
              );
              ws = socket;

              socket.onopen = () => {
                backoffMs = 1_000;
              };

              socket.onmessage = (event) => {
                if (stopped || typeof event.data !== 'string') return;
                try {
                  const msg = JSON.parse(event.data);
                  if (msg?.type === 'ping') return;
                  if (
                    typeof msg?.imei !== 'string' ||
                    typeof msg?.lat !== 'number' ||
                    !Number.isFinite(msg.lat) ||
                    typeof msg?.lon !== 'number' ||
                    !Number.isFinite(msg.lon)
                  ) {
                    return;
                  }
                  observer.next({
                    imei: msg.imei,
                    lat: msg.lat,
                    lon: msg.lon,
                    speed: typeof msg.speed === 'number' && Number.isFinite(msg.speed) ? msg.speed : null,
                    heading: typeof msg.heading === 'number' && Number.isFinite(msg.heading) ? msg.heading : null,
                    ts: typeof msg.ts === 'string' ? msg.ts : null,
                    ignition: Boolean(msg.ignition),
                  });
                } catch {
                  // Ignore malformed frames so one bad packet never kills the stream.
                }
              };

              socket.onerror = () => {
                // Browser always follows onerror with onclose; let onclose handle backoff.
              };

              socket.onclose = (ev) => {
                if (ws === socket) ws = null;
                if (stopped) return;
                if (ev.code === REAUTH_IMMEDIATE_CODE) {
                  backoffMs = 1_000;
                  scheduleReconnect(0);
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
        if (stopped) return;
        // Replace sockets that survived a network drop half-open once connectivity returns.
        if (ws && (sawOffline || ws.readyState !== WebSocket.OPEN)) {
          const stale = ws;
          ws = null;
          stale.onclose = null;
          stale.onerror = null;
          stale.onmessage = null;
          stale.close();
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
        clearRetry();
        handshakeSub?.unsubscribe();
        handshakeSub = null;
        if (ws) {
          ws.onclose = null;
          ws.onerror = null;
          ws.onmessage = null;
          ws.close();
          ws = null;
        }
      };
    });
  }
}
