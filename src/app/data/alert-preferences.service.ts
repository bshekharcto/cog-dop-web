import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, Observable, of } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { environment } from '../../environments/environment';

export interface AlertPref {
  emailEnabled: boolean;
  smsEnabled: boolean;
  whatsappEnabled: boolean;
  /** Live pop-ups, bell badge and the alerts socket (core-api applies it only to clients with escalation rules). */
  popupEnabled: boolean;
}
export interface UserAlertPref extends AlertPref {
  userId: number;
}

/** Opt-in: a user without a saved row gets no channel (same rule as cog-core-api and cog-cortex). */
export const ALL_OFF: AlertPref = { emailEnabled: false, smsEnabled: false, whatsappEnabled: false, popupEnabled: false };

const KEY = 'dop.alertPreferences';
interface DemoStore { me?: AlertPref; users?: Record<string, AlertPref> }

/** Per-user Email / SMS / WhatsApp / Pop-ups alert switches. cog-core-api answers are already unwrapped by envelopeInterceptor. */
@Injectable({ providedIn: 'root' })
export class AlertPreferencesService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly api = `${environment.apiUrl}/alert-preferences`;

  getMine(): Observable<AlertPref> {
    if (this.auth.isDemoSession()) return of(this.demo().me ?? ALL_OFF);
    // endpoint not deployed / failing: show every switch off instead of breaking the shell
    return this.http.get<AlertPref>(`${this.api}/me`).pipe(catchError(() => of(ALL_OFF)));
  }

  saveMine(pref: AlertPref): Observable<AlertPref> {
    if (this.auth.isDemoSession()) return of(this.saveDemo(s => (s.me = pref), pref));
    return this.http.put<AlertPref>(`${this.api}/me`, pref);
  }

  /** Users of the caller's client; a user missing from the list has all OFF. */
  getUsers(): Observable<UserAlertPref[]> {
    if (this.auth.isDemoSession()) {
      return of(Object.entries(this.demo().users ?? {}).map(([id, p]) => ({ userId: Number(id), ...p })));
    }
    return this.http.get<UserAlertPref[]>(`${this.api}/users`).pipe(catchError(() => of([] as UserAlertPref[])));
  }

  saveUser(userId: number, pref: AlertPref): Observable<UserAlertPref> {
    if (this.auth.isDemoSession()) {
      return of(this.saveDemo(s => ((s.users ??= {})[userId] = pref), { userId, ...pref }));
    }
    return this.http.put<UserAlertPref>(`${this.api}/users/${userId}`, pref);
  }

  private demo(): DemoStore {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}') as DemoStore;
    } catch {
      return {};
    }
  }

  private saveDemo<T>(change: (s: DemoStore) => void, result: T): T {
    const s = this.demo();
    change(s);
    localStorage.setItem(KEY, JSON.stringify(s));
    return result;
  }
}