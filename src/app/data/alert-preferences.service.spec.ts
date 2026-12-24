import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { AuthService } from '../core/auth.service';
import { envelopeInterceptor } from '../core/auth.interceptor';
import { AlertPreferencesService, ALL_OFF } from './alert-preferences.service';

describe('AlertPreferencesService', () => {
  const base = `${environment.apiUrl}/alert-preferences`;
  const demo = signal(false);
  let svc: AlertPreferencesService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem('dop.alertPreferences');
    demo.set(false);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([envelopeInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isDemoSession: demo } },
      ],
    });
    svc = TestBed.inject(AlertPreferencesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.removeItem('dop.alertPreferences');
  });

  it('hands the screen the inside of the { body } envelope', () => {
    let got: unknown;
    svc.getMine().subscribe(p => (got = p));
    http.expectOne(`${base}/me`).flush({ body: { userId: 7, emailEnabled: true, smsEnabled: false, whatsappEnabled: true, popupEnabled: true } });
    expect(got).toEqual({ userId: 7, emailEnabled: true, smsEnabled: false, whatsappEnabled: true, popupEnabled: true });
  });

  it('sends a whole preference to the own and the per-user endpoints', () => {
    const pref = { emailEnabled: false, smsEnabled: true, whatsappEnabled: true, popupEnabled: true };
    svc.saveMine(pref).subscribe();
    const mine = http.expectOne(`${base}/me`);
    expect(mine.request.method).toBe('PUT');
    expect(mine.request.body).toEqual(pref);
    mine.flush({ body: { userId: 1, ...pref } });
    svc.saveUser(9, pref).subscribe();
    const other = http.expectOne(`${base}/users/9`);
    expect(other.request.method).toBe('PUT');
    other.flush({ body: { userId: 9, ...pref } });
  });

  it('passes a failed save on to the caller', () => {
    let status = 0;
    svc.saveMine(ALL_OFF).subscribe({ error: e => (status = e.status) });
    http.expectOne(`${base}/me`).flush({ message: 'nope' }, { status: 403, statusText: 'Forbidden' });
    expect(status).toBe(403);
  });

  it('a failed load falls back to every switch off (Beta not deployed yet)', () => {
    let mine: unknown;
    let users: unknown;
    svc.getMine().subscribe(p => (mine = p));
    http.expectOne(`${base}/me`).flush('x', { status: 404, statusText: 'Not Found' });
    svc.getUsers().subscribe(l => (users = l));
    http.expectOne(`${base}/users`).flush('x', { status: 500, statusText: 'Server Error' });
    expect(mine).toEqual(ALL_OFF);
    expect(users).toEqual([]);
  });

  it('demo session: reads and writes localStorage and makes no HTTP call', () => {
    demo.set(true);
    let mine: unknown;
    let users: unknown;
    svc.getMine().subscribe(p => (mine = p));
    expect(mine).toEqual(ALL_OFF);
    svc.saveMine({ ...ALL_OFF, smsEnabled: true }).subscribe();
    svc.saveUser(4, { ...ALL_OFF, whatsappEnabled: true }).subscribe();
    svc.getMine().subscribe(p => (mine = p));
    svc.getUsers().subscribe(l => (users = l));
    expect(mine).toEqual({ ...ALL_OFF, smsEnabled: true });
    expect(users).toEqual([{ userId: 4, ...ALL_OFF, whatsappEnabled: true }]);
    http.expectNone(() => true);
  });
});