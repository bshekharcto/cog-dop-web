import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, forkJoin, map, Observable, of, shareReplay, switchMap, tap } from 'rxjs';
import { APP_KEY, normalizeModulePath } from './activity/module-key';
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
  modulePath?: string | null;
  moduleType?: string | null;
}

interface SubModuleDto {
  subModuleParamName?: string | null;
  subModulePath?: string | null;
  permissionLevel?: PermissionLevel | null;
  childSubModules?: SubModuleDto[] | null;
}

interface LoginResponse {
  token: string;
}

const PERM_ALIASES: Record<string, string[]> = {
  map: ['map', 'dop-live-map', 'control room'],
  fleet: ['fleet', 'dop-trips', 'hub & trips', 'dop-dashboard', 'dashboard', 'dop-reports', 'reports'],
  alert: ['alert', 'alerts', 'dop-incidents', 'alerts & incidents'],
  asset: ['asset', 'dop-devices', 'device health'],
  role: ['role', 'roles', 'role management', 'users & roles', 'dop-alert-rules', 'alert rules'],
  shift: ['shift', 'shift log', 'dop-incidents', 'alerts & incidents'],
  user: ['user', 'users', 'user management', 'contacts'],
};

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
 * Loads dynamic RoleSubModuleMapping permissions from GET /api/auth/modules and /api/auth/modules/{id} in live mode,
 * and falls back to JWT Roles claims when in demo mock mode.
 */
/** How long a sign-out waits for the activity tracker's last report before it signs out anyway. */
const LOGOUT_HOOK_WAIT_MS = 2000;

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private timer: ReturnType<typeof setTimeout> | null = null;

  private readonly tokenSig = signal<string | null>(load());
  private readonly modulePerms = signal<Map<string, PermissionLevel> | null>(null);
  private permsLoad$: Observable<boolean> | null = null;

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
  private readonly isSuperuser = computed(() => !this.isDemoSession() && this.roleSet().has('SUPERUSER'));
  readonly isAuditor = computed(() => this.roleSet().has('AUDITOR'));
  readonly isViewer = computed(() => !this.isAdmin() && VIEWER_ROLES.some(r => this.roleSet().has(r)));

  readonly canViewSettings = computed(() => {
    if (this.isSuperuser()) return true;
    const perms = this.modulePerms();
    return perms
      ? this.hasAnyPerm(['role', 'roles', 'role management', 'users & roles', 'dop-alert-rules', 'alert rules'], 'WRITE')
      : this.isAdmin();
  });
  readonly canViewAudit = computed(() => {
    if (this.isSuperuser()) return true;
    const perms = this.modulePerms();
    return perms ? this.hasAnyPerm(['dop-audit-log', 'audit log', 'role'], 'READ') : (this.isAdmin() || this.isAuditor());
  });
  readonly canWriteOps = computed(() => {
    if (this.isSuperuser()) return true;
    const perms = this.modulePerms();
    if (perms) {
      return this.hasPermission('Alert', 'WRITE') || this.hasPermission('Fleet', 'WRITE') || this.hasPermission('Shift', 'WRITE');
    }
    return !this.isViewer();
  });

  /** Beta says this user's role may open the report (told by POST /activity/start, see ActivityTrackerService). */
  readonly activityViewerRole = signal(false);

  /**
   * The User activity report. Unlike most screens, an admin role does NOT open it by being an admin: the server only
   * answers people whose role has READ on the "User Activity" sub-module (SUPERUSER always), so the menu entry and the
   * route follow that same grant. Never in the sample (demo) build.
   */
  readonly canViewActivity = computed(() => {
    if (this.isDemoSession()) return false;
    if (this.isSuperuser()) return true;
    if (!this.activityViewerRole()) return false; // Beta's activity.viewer-roles does not include this user's role
    const perms = this.modulePerms();
    return perms !== null && ['user activity', 'user-activity'].some(k => {
      const level = perms.get(k);
      return Boolean(level && PERM_RANK[level] >= PERM_RANK.READ);
    });
  });

  /** Alert/incident/dispatch actions: the BE needs Alert WRITE, so Fleet- or Shift-only users must not see these buttons (they would get 403). */
  readonly canWriteAlerts = computed(() => {
    if (this.isSuperuser()) return true;
    return this.modulePerms() ? this.hasPermission('Alert', 'WRITE') : !this.isViewer();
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

  private hasAnyPerm(keys: string[], required: PermissionLevel): boolean {
    // Admin roles (e.g. prod ROOT) keep full access: their role is not mapped to the DOP_* sub-modules, so the matrix cannot lock them out.
    if (this.isSuperuser() || this.isAdmin()) return true;
    const perms = this.modulePerms();
    if (perms !== null) {
      return keys.some(k => {
        const level = perms.get(k);
        return Boolean(level && PERM_RANK[level] >= PERM_RANK[required]);
      });
    }
    if (this.isAdmin()) return true;
    if (keys.includes('role')) return required === 'READ' ? this.canViewAudit() : this.isAdmin();
    return required === 'READ' ? true : !this.isViewer();
  }

  hasPermission(subModule: string, required: PermissionLevel = 'READ'): boolean {
    const key = subModule.trim().toLowerCase();
    return this.hasAnyPerm(PERM_ALIASES[key] ?? [key], required);
  }

  canAccessPath(path: string): boolean {
    if (path === 'dashboard' || path.startsWith('dashboard/')) {
      return this.hasAnyPerm(['dop-dashboard', 'dashboard', 'fleet'], 'READ');
    }
    if (path === 'control-room' || path.startsWith('control-room/') || path === 'live-packets' || path.startsWith('live-packets/')) {
      return this.hasAnyPerm(['dop-live-map', 'control room', 'map'], 'READ');
    }
    if (path === 'trips' || path.startsWith('trips/')) {
      return this.hasAnyPerm(['dop-trips', 'hub & trips', 'fleet'], 'READ');
    }
    if (path === 'alerts' || path.startsWith('alerts/')) {
      return this.hasAnyPerm(['dop-incidents', 'alerts & incidents', 'alert', 'alerts'], 'READ');
    }
    if (path === 'devices' || path.startsWith('devices/')) {
      return this.hasAnyPerm(['dop-devices', 'device health', 'asset'], 'READ');
    }
    if (path === 'reports' || path.startsWith('reports/')) {
      return this.hasAnyPerm(['reports', 'report', 'dop-report-archive', 'dop-report-schedules', 'dop-mis-builder', 'fleet'], 'READ');
    }
    if (path === 'user-activity' || path.startsWith('user-activity/')) return this.canViewActivity();
    if (path === 'settings/audit-log') return this.canViewAudit();
    if (path === 'settings/privacy') return this.hasAnyPerm(['dop-privacy', 'privacy & consent', 'role'], 'WRITE');
    if (path === 'settings/alert-rules') return this.hasAnyPerm(['dop-alert-rules', 'alert rules', 'role'], 'WRITE');
    if (path === 'settings' || path.startsWith('settings/')) return this.canViewSettings();
    return true;
  }

  /**
   * The Beta modules this user can open, by normalised module path, with their id and name (from GET /auth/modules).
   * The User activity tracker reports module ids and names from it. Filled by the permission load, or by
   * {@link loadModuleCatalog} for a superuser (who skips the permission load).
   */
  readonly moduleCatalog = signal<ReadonlyMap<string, { id: number; name: string }>>(new Map());
  private catalogLoad$: Observable<unknown> | null = null;

  private fillCatalog(res: Record<string, ModuleDto[]> | null | undefined): void {
    if (!res || typeof res !== 'object' || Array.isArray(res)) return;
    const cat = new Map<string, { id: number; name: string }>();
    for (const m of Object.values(res).flat()) {
      const key = normalizeModulePath(m?.modulePath);
      if (m && typeof m.moduleId === 'number' && key && !cat.has(key)) cat.set(key, { id: m.moduleId, name: m.moduleName });
    }
    this.moduleCatalog.set(cat);
  }

  /** Makes sure {@link moduleCatalog} is filled (one /auth/modules call per sign-in). Never fails. */
  loadModuleCatalog(): void {
    if (!this.isAuthenticated() || this.isDemoSession() || this.moduleCatalog().size > 0) return;
    if (!this.isSuperuser()) {
      this.ensurePermissionsLoaded().subscribe();
      return;
    }
    this.catalogLoad$ ??= this.http.get<Record<string, ModuleDto[]>>(`${environment.apiUrl}/auth/modules`).pipe(
      tap(res => this.fillCatalog(res)),
      catchError(() => {
        this.catalogLoad$ = null;
        return of(null);
      }),
      shareReplay(1)
    );
    this.catalogLoad$.subscribe();
  }

  ensurePermissionsLoaded(): Observable<boolean> {
    if (!this.isAuthenticated() || this.isDemoSession() || this.isSuperuser() || this.modulePerms() !== null) {
      return of(true);
    }
    if (!this.permsLoad$) {
      this.permsLoad$ = this.http.get<Record<string, ModuleDto[]>>(`${environment.apiUrl}/auth/modules`).pipe(
        switchMap(res => {
          if (!res || typeof res !== 'object' || Array.isArray(res)) return of(null);
          this.fillCatalog(res);
          const uniqueModules = new Map<number, ModuleDto>();
          for (const m of Object.values(res).flat()) {
            if (m && typeof m.moduleId === 'number' && !uniqueModules.has(m.moduleId)) {
              uniqueModules.set(m.moduleId, m);
            }
          }
          const modules = [...uniqueModules.values()];
          if (modules.length === 0) {
            this.modulePerms.set(new Map());
            return of(null);
          }
          return forkJoin(
            modules.map(m =>
              this.http.get<Record<string, SubModuleDto[]>>(`${environment.apiUrl}/auth/modules/${m.moduleId}`).pipe(
                catchError(() => of({} as Record<string, SubModuleDto[]>)),
                map(subMap => ({ module: m, subMap }))
              )
            )
          );
        }),
        tap(loaded => {
          if (!loaded) return;
          const permMap = new Map<string, PermissionLevel>();
          const record = (name: string | null | undefined, level: PermissionLevel) => {
            const k = name?.trim().toLowerCase();
            if (!k) return;
            const prev = permMap.get(k);
            if (!prev || PERM_RANK[level] > PERM_RANK[prev]) permMap.set(k, level);
          };
          for (const { module, subMap } of loaded) {
            let modLevel: PermissionLevel | null = null;
            const walk = (items: SubModuleDto[]) => {
              for (const s of items) {
                const lvl: PermissionLevel =
                  s.permissionLevel && s.permissionLevel in PERM_RANK ? s.permissionLevel : 'READ';
                if (!modLevel || PERM_RANK[lvl] > PERM_RANK[modLevel]) modLevel = lvl;
                record(s.subModuleParamName, lvl);
                record(s.subModulePath, lvl);
                if (s.childSubModules?.length) walk(s.childSubModules);
              }
            };
            walk(Object.values(subMap ?? {}).flat());
            const effectiveModLevel = modLevel ?? 'READ';
            record(module.modulePath, effectiveModLevel);
            record(module.moduleName, effectiveModLevel);
          }
          this.modulePerms.set(permMap);
        }),
        catchError(() => of(null)),
        map(() => true),
        shareReplay(1)
      );
    }
    return this.permsLoad$;
  }

  loadModulePermissions(force = false): void {
    if (force && this.isAuthenticated() && !this.isDemoSession() && !this.isSuperuser()) {
      this.permsLoad$ = null;
      this.modulePerms.set(null);
    }
    this.ensurePermissionsLoaded().subscribe();
  }

  login(username: string, password: string): Observable<AuthUser> {
    const demoKey = username.trim().toLowerCase();
    const demoAccount = DEMO_ACCOUNTS[demoKey];
    if (DEMO_ENABLED && demoAccount && password === DEMO_PASSWORD) {
      this.permsLoad$ = null;
      this.modulePerms.set(new Map(Object.entries(demoAccount.perms)));
      this.setToken(makeDemoToken(demoKey, demoAccount));
      return of(this.user()!);
    }
    return this.http.post<LoginResponse>(`${environment.apiUrl}/auth/login`, { username, password }).pipe(
      tap(r => {
        if (!r?.token || !decode(r.token)) throw new LoginError('The server sent an unexpected answer.', 'server');
        this.permsLoad$ = null;
        this.modulePerms.set(null);
        this.setToken(r.token);
        this.loadModulePermissions();
        this.http.post(`${environment.apiUrl}/auth/login-time`, null, { params: { app: APP_KEY } }).pipe(catchError(() => of(null))).subscribe();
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

  private readonly logoutHooks = new Set<() => void | Promise<void>>();

  /**
   * Runs `fn` just before a sign-out (the User activity tracker sends its last report). It may return a promise:
   * the sign-out waits for it (at most {@link LOGOUT_HOOK_WAIT_MS}) before telling the server, so the last report
   * reaches the server while the sign-in is still open. Returns the way to unregister.
   */
  registerLogoutHook(fn: () => void | Promise<void>): () => void {
    this.logoutHooks.add(fn);
    return () => this.logoutHooks.delete(fn);
  }

  logout(returnUrl?: string): void {
    const pending: Promise<unknown>[] = [];
    this.logoutHooks.forEach(fn => {
      try {
        const r = fn();
        if (r) pending.push(r.catch(() => undefined));
      } catch {
        /* never block a sign-out */
      }
    });
    const wait = pending.length ? Promise.race([Promise.all(pending), new Promise(r => setTimeout(r, LOGOUT_HOOK_WAIT_MS))]) : Promise.resolve();
    // The token is still needed for the last report and for logout-time, so it is cleared only after both were sent.
    void wait.then(() => {
      if (this.isAuthenticated() && !this.isDemoSession()) {
        this.http.post(`${environment.apiUrl}/auth/logout-time`, null, { params: { app: APP_KEY } }).pipe(catchError(() => of(null))).subscribe();
      }
      this.permsLoad$ = null;
      this.modulePerms.set(null);
      this.setToken(null);
      void this.router.navigate(['/login'], returnUrl ? { queryParams: { returnUrl } } : undefined);
    });
  }

  private setToken(token: string | null): void {
    if (!token) {
      this.activityViewerRole.set(false);
      this.moduleCatalog.set(new Map());
      this.catalogLoad$ = null;
    } // signed out (or session ended): the next user is told again by /activity/start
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
