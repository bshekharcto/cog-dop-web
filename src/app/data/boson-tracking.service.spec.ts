import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { BosonTrackingService } from './boson-tracking.service';

class FakeWs {
  static all: FakeWs[] = [];
  static readonly OPEN = 1;
  static readonly CONNECTING = 0;
  readyState = FakeWs.CONNECTING;
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeWs.all.push(this);
  }
  close() {
    this.closed = true;
  }
}

describe('BosonTrackingService live modes', () => {
  const realWs = window.WebSocket;
  let svc: BosonTrackingService;
  let http: HttpTestingController;
  const handshakeUrl = `${environment.apiUrl}/map/tracking/handshake`;
  const openSockets = () => FakeWs.all.filter(s => !s.closed);
  const handshake = (level?: number) => http.expectOne(handshakeUrl).flush({ ticket: 't1', expiresInSeconds: 60, alertNotifyLevel: level });

  beforeEach(() => {
    FakeWs.all = [];
    (window as unknown as { WebSocket: unknown }).WebSocket = FakeWs;
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(BosonTrackingService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    svc.stopAlerts();
    window.WebSocket = realWs;
  });

  it('alerts mode adds &mode=alerts; the Control Room stream keeps the default URL', () => {
    svc.startAlerts();
    handshake(1);
    expect(FakeWs.all[0].url).toContain('?ticket=t1&mode=alerts');
    const sub = svc.connectFleetTracking().subscribe();
    expect(FakeWs.all[0].closed).toBeTrue();
    handshake(1);
    expect(FakeWs.all[1].url).not.toContain('mode=');
    sub.unsubscribe();
  });

  it('upgrade and downgrade keep at most one socket open', () => {
    svc.startAlerts();
    handshake(1);
    expect(openSockets().length).toBe(1);
    const sub = svc.connectFleetTracking().subscribe();
    handshake(1);
    expect(openSockets().length).toBe(1);
    sub.unsubscribe();
    expect(openSockets().length).toBe(0);
    handshake(1);
    expect(openSockets().length).toBe(1);
    expect(openSockets()[0].url).toContain('mode=alerts');
  });

  it('level 0 (Auditor) holds no alerts-only socket, and the Control Room still gets one', () => {
    svc.startAlerts();
    handshake(0);
    expect(FakeWs.all.length).toBe(0);
    const sub = svc.connectFleetTracking().subscribe();
    handshake(0);
    expect(openSockets().length).toBe(1);
    sub.unsubscribe();
    http.expectNone(handshakeUrl);
    expect(openSockets().length).toBe(0);
  });

  it('ignores positions on an alerts-only socket (older Boson) but still emits alerts', () => {
    const alerts: unknown[] = [];
    svc.alertEvents$.subscribe(a => alerts.push(a));
    svc.startAlerts();
    handshake(1);
    const frame = JSON.stringify({ type: 'tracking', updates: [{ imei: '1', lat: 1, lng: 2 }] });
    FakeWs.all[0].onmessage?.({ data: frame });
    expect(alerts.length).toBe(0); // and no throw
  });

  it('refreshAlerts re-runs the handshake: Pop-ups ON opens the socket, OFF closes it', () => {
    svc.startAlerts();
    handshake(0);
    expect(FakeWs.all.length).toBe(0);
    svc.refreshAlerts();
    handshake(1);
    expect(openSockets().length).toBe(1);
    svc.refreshAlerts();
    expect(openSockets().length).toBe(0);
    handshake(0);
    expect(openSockets().length).toBe(0);
  });

  it('refreshAlerts does nothing when alerts were never started (demo)', () => {
    svc.refreshAlerts();
    http.expectNone(handshakeUrl);
  });

  it('stopAlerts closes the socket and resets the level', () => {
    svc.startAlerts();
    handshake(3);
    expect(svc.alertNotifyLevel).toBe(3);
    svc.stopAlerts();
    expect(openSockets().length).toBe(0);
    expect(svc.alertNotifyLevel).toBe(1);
  });
});
