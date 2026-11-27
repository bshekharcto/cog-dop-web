import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, forkJoin, map, Observable, of, switchMap, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { DEMO_ACCOUNTS, DEMO_ENABLED, DEMO_PASSWORD, makeDemoToken } from './demo-accounts';

const TOKEN_KEY = 'dop.token';

export type PermissionLevel = 'READ' | 'WRITE' | 'DELETE';

const PERM_RANK: Record<PermissionLevel, number> = { READ: 1, WRITE: 2, DELETE: 3 };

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
  demo?: boolean;
  demoUser?: string;
  /** Circles the user is limited to (demo accounts). Absent = no limit. */
  circles?: string[];
}

interface ModuleDto {
  moduleId: number;
  moduleName: string;
}

interface SubModuleDto {
  subModuleParamName?: string;
  permissionLevel?: PermissionLevel | null;
  childSubModules?: SubModuleDto[] | null;
}

interface LoginResponse {
  token: string;
}

const normalizeRole = (r: string): string => r.trim().toUpperCase().replace(/[\s-]+/g, '_');

const ADMIN_ROLES = ['ROOT', 'SUPERUSER', 'ADMIN', 'DOPADMIN', 'DOP_ADMIN', 'FLOOR_MANAGER', 'HQ_ADMIN'];
const VIEWER_ROLES = ['VIEWER', 'READ_ONLY', 'READONLY', 'AUDITOR', 'GUEST'];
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
 * Loads dynamic RoleSubModuleMapping permissions from GET /api/auth/modules in live mode,
 * and falls back to JWT Roles claims when in demo mock mode.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private timer: ReturnType<typeof setTimeout> | null = null;

  private readonly tokenSig = signal<string | null>(load());
  private readonly modulePerms = signal<Map<string, PermissionLevel> | null>(null);

  /** The valid token, or null when there is none or it has expired. */
  readonly token = computed(() => {
    const t = this.tokenSig();
    const c = t ? decode(t) : null;
    return t && c?.exp && c.exp * 1000 > Date.now() ? t : null;
  });
  private readonly claims = computed(() => {
    const t = this.token();
    return t ? decode(t) : null;
  });
  readonly isAuthenticated = computed(() => this.token() !== null);
  // An unsigned token that merely says demo:true must never switch a production build to sample data.
  readonly isDemoSession = computed(() => DEMO_ENABLED && Boolean(this.claims()?.demo));
  readonly user = computed<AuthUser | null>(() => {
    const c = this.claims();
    return c ? { userId: String(c.sub ?? ''), userName: c.userName ?? '', roles: c.Roles ?? [] } : null;
  });

  private readonly roleSet = computed(() => new Set((this.user()?.roles ?? []).map(normalizeRole)));
  /** The circles this user is limited to, or null for no limit. */
  readonly assignedCircles = computed<string[] | null>(() => {
    const c = this.claims()?.circles;
    return Array.isArray(c) && c.length > 0 ? c : null;
  });
  readonly isAdmin = computed(() => ADMIN_ROLES.some(r => this.roleSet().has(r)));
  readonly isAuditor = computed(() => this.roleSet().has('AUDITOR'));
  readonly isViewer = computed(() => !this.isAdmin() && VIEWER_ROLES.some(r => this.roleSet().has(r)));

  readonly canViewSettings = computed(() => {
    const perms = this.modulePerms();
    return perms ? this.hasPermission('Role', 'WRITE') : this.isAdmin();
  });
  readonly canViewAudit = computed(() => {
    const perms = this.modulePerms();
    return perms ? this.hasPermission('Role', 'READ') : (this.isAdmin() || this.isAuditor());
  });
  readonly canWriteOps = computed(() => {
    const perms = this.modulePerms();
    if (perms) {
      return this.hasPermission('Alert', 'WRITE') || this.hasPermission('Fleet', 'WRITE') || this.hasPermission('Shift', 'WRITE');
    }
    return !this.isViewer();
  });

  constructor() {
    this.armExpiry();
    if (this.isAuthenticated()) {
      if (this.isDemoSession()) {
        const key = this.claims()?.demoUser;
        const acct = key ? DEMO_ACCOUNTS[key] : undefined;
        if (acct) this.modulePerms.set(new Map(Object.entries(acct.perms)));
      } else {
        queueMicrotask(() => this.loadModulePermissions());
      }
    }
  }

  hasPermission(subModule: string, required: PermissionLevel = 'READ'): boolean {
    if (this.isAdmin()) return true;
    const perms = this.modulePerms();
    if (!perms) {
      if (subModule.toLowerCase() === 'role') return required === 'READ' ? this.canViewAudit() : this.isAdmin();
      return required === 'READ' ? true : !this.isViewer();
    }
    const level = perms.get(subModule.trim().toLowerCase());
    return level ? PERM_RANK[level] >= PERM_RANK[required] : false;
  }

  canAccessPath(path: string): boolean {
    if (path === 'dashboard' || path.startsWith('dashboard/')) return this.hasPermission('Fleet', 'READ');
    if (path === 'control-room' || path.startsWith('control-room/')) return this.hasPermission('Map', 'READ');
    if (path === 'trips' || path.startsWith('trips/')) return this.hasPermission('Fleet', 'READ');
    if (path === 'alerts' || path.startsWith('alerts/')) return this.hasPermission('Alert', 'READ');
    if (path === 'devices' || path.startsWith('devices/')) return this.hasPermission('Asset', 'READ');
    if (path === 'reports' || path.startsWith('reports/')) return this.hasPermission('Fleet', 'READ');
    if (path === 'settings/audit-log') return this.canViewAudit();
    if (path === 'settings' || path.startsWith('settings/')) return this.canViewSettings();
    return true;
  }

  loadModulePermissions(): void {
    if (!this.isAuthenticated() || this.isDemoSession()) return;
    this.http.get<Record<string, ModuleDto[]>>(`${environment.apiUrl}/auth/modules`).pipe(
      switchMap(res => {
        const ids = [...new Set(
          Object.values(res ?? {})
            .flat()
            .filter(m => m && typeof m.moduleId === 'number')
            .map(m => m.moduleId)
        )];
        if (ids.length === 0) return of([] as Record<string, SubModuleDto[]>[]);
        return forkJoin(
          ids.map(id =>
            this.http.get<Record<string, SubModuleDto[]>>(`${environment.apiUrl}/auth/modules/${id}/sub-modules`)
              .pipe(catchError(() => of({} as Record<string, SubModuleDto[]>)))
          )
        );
      }),
      catchError(() => of(null))
    ).subscribe(subMaps => {
      if (!subMaps) return;
      const permMap = new Map<string, PermissionLevel>();
      const record = (name: string | undefined, level: PermissionLevel | null | undefined) => {
        if (!name || !level || !(level in PERM_RANK)) return;
        const key = name.trim().toLowerCase();
        const prev = permMap.get(key);
        if (!prev || PERM_RANK[level] > PERM_RANK[prev]) permMap.set(key, level);
      };
      const walk = (items: SubModuleDto[]) => {
        for (const s of items) {
          record(s.subModuleParamName, s.permissionLevel);
          if (s.childSubModules?.length) walk(s.childSubModules);
        }
      };
      for (const m of subMaps) walk(Object.values(m ?? {}).flat());
      if (permMap.size > 0) this.modulePerms.set(permMap);
    });
  }

  login(username: string, password: string): Observable<AuthUser> {
    const demoKey = username.trim().toLowerCase();
    const demoAccount = DEMO_ACCOUNTS[demoKey];
    if (DEMO_ENABLED && demoAccount && password === DEMO_PASSWORD) {
      this.modulePerms.set(new Map(Object.entries(demoAccount.perms)));
      this.setToken(makeDemoToken(demoKey, demoAccount));
      return of(this.user()!);
    }
    return this.http.post<LoginResponse>(`${environment.apiUrl}/auth/login`, { username, password }).pipe(
      tap(r => {
        if (!r?.token || !decode(r.token)) throw new LoginError('The server sent an unexpected answer.', 'server');
        this.setToken(r.token);
        this.loadModulePermissions();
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

  logout(returnUrl?: string): void {
    if (this.isAuthenticated() && !this.isDemoSession()) {
      this.http.post(`${environment.apiUrl}/auth/logout-time`, null).pipe(catchError(() => of(null))).subscribe();
    }
    this.modulePerms.set(null);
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
