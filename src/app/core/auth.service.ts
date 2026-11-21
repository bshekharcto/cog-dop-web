import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, map, Observable, of, tap } from 'rxjs';
import { environment } from '../../environments/environment';

const TOKEN_KEY = 'dop.token';

export interface AuthUser {
  userId: string;
  userName: string;
  roles: string[];
}

interface Claims {
  sub?: string;
  userName?: string;
  Roles?: string[];
  exp?: number;
}

/** What /auth/login answers (after the envelope is removed). Only the token is needed: the rest is read from it. */
interface LoginResponse {
  token: string;
}

/** Reads the claims of a JWT. The signature is checked by the server on every call, not here. */
function decode(token: string): Claims | null {
  try {
    const part = token.split('.')[1];
    const json = decodeURIComponent(
      atob(part.replace(/-/g, '+').replace(/_/g, '/'))
        .split('')
        .map(c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
        .join('')
    );
    return JSON.parse(json) as Claims;
  } catch {
    return null;
  }
}

function load(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null; // storage blocked: the sign-in lasts until the page is reloaded
  }
}

/** Why a sign-in failed, in words the person can act on. */
export class LoginError extends Error {
  constructor(
    message: string,
    readonly kind: 'credentials' | 'network' | 'server'
  ) {
    super(message);
  }
}

/**
 * Sign-in against cog-core-api (POST /auth/login) with the same JWT the Beta app uses.
 * The token is kept in this app's own localStorage (key dop.token); every API call carries it
 * (see auth.interceptor.ts). It signs the person out when it expires.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private timer: ReturnType<typeof setTimeout> | null = null;

  private readonly tokenSig = signal<string | null>(load());

  /** The valid token, or null when there is none or it has expired. */
  readonly token = computed(() => {
    const t = this.tokenSig();
    const c = t ? decode(t) : null;
    return t && c?.exp && c.exp * 1000 > Date.now() ? t : null;
  });
  readonly isAuthenticated = computed(() => this.token() !== null);
  readonly user = computed<AuthUser | null>(() => {
    const t = this.token();
    const c = t ? decode(t) : null;
    return c ? { userId: String(c.sub ?? ''), userName: c.userName ?? '', roles: c.Roles ?? [] } : null;
  });

  constructor() {
    this.armExpiry();
  }

  login(username: string, password: string): Observable<AuthUser> {
    return this.http.post<LoginResponse>(`${environment.apiUrl}/auth/login`, { username, password }).pipe(
      tap(r => {
        if (!r?.token || !decode(r.token)) throw new LoginError('The server sent an unexpected answer.', 'server');
        this.setToken(r.token);
        // the Beta app records the sign-in time for its login history; keep that the same
        this.http.post(`${environment.apiUrl}/auth/login-time`, null).pipe(catchError(() => of(null))).subscribe();
      }),
      map(() => this.user()!),
      catchError(e => {
        if (e instanceof LoginError) throw e;
        const status = (e as { status?: number }).status ?? 0;
        if (status === 0) throw new LoginError('Cannot reach the server. Check your connection and try again.', 'network');
        if (status === 400 || status === 401 || status === 403) {
          throw new LoginError('The username or password is wrong. Check them and try again.', 'credentials');
        }
        throw new LoginError('The server could not sign you in. Try again in a moment.', 'server');
      })
    );
  }

  /** Signs out and goes to the sign-in page. `returnUrl` brings the person back to where they were. */
  logout(returnUrl?: string): void {
    if (this.isAuthenticated()) {
      this.http.post(`${environment.apiUrl}/auth/logout-time`, null).pipe(catchError(() => of(null))).subscribe();
    }
    this.setToken(null);
    void this.router.navigate(['/login'], returnUrl ? { queryParams: { returnUrl } } : undefined);
  }

  private setToken(token: string | null): void {
    try {
      token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* the sign-in lasts until the page is reloaded */
    }
    this.tokenSig.set(token);
    this.armExpiry();
  }

  /** Signs the person out at the moment the token expires, even if they leave the page open. */
  private armExpiry(): void {
    if (this.timer) clearTimeout(this.timer);
    const c = this.tokenSig() ? decode(this.tokenSig()!) : null;
    if (!c?.exp) return;
    const ms = c.exp * 1000 - Date.now();
    if (ms <= 0) return;
    // setTimeout cannot wait longer than about 24 days
    this.timer = setTimeout(() => this.logout(this.router.url), Math.min(ms, 2_000_000_000));
  }
}
