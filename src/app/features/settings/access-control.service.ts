import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, forkJoin, map, Observable, of, switchMap, throwError } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { createDemoAccessStore, DemoAccessStore } from '../../data/demo-data';
import { environment } from '../../../environments/environment';

export type AccessLevel = 'NONE' | 'READ' | 'WRITE' | 'DELETE';

export interface AccessRole {
  roleId: number;
  roleName: string;
  roleDesc: string;
  managedBy: string;
  createdBy?: string;
}

export interface SubModuleAccessRow {
  mappingId: number | null;
  subModuleId: number;
  subModuleName: string;
  category: string;
  description: string;
  rolePermission: AccessLevel;
  userPermission?: AccessLevel | null;
}

export interface AccessSite {
  id: number;
  name: string;
  type: string;
  parentSite?: number;
}

export interface AccessUser {
  id: number;
  userName: string;
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
  isActive: boolean;
  mappedRoles: number[];
  mappedSites: AccessSite[];
  primaryRoleName?: string;
  lastLoggedIn?: string | null;
}

export interface CreateUserInput {
  userName: string;
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
  password: string;
  mappedRoles: number[];
  mappedSites: number[];
}

@Injectable({ providedIn: 'root' })
export class AccessControlService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly api = environment.apiUrl;
  private demoStore: DemoAccessStore | null = null;

  private demo(): DemoAccessStore {
    return (this.demoStore ??= createDemoAccessStore());
  }

  getRoles(): Observable<AccessRole[]> {
    if (this.auth.isDemoSession()) return of([...this.demo().roles]);
    return this.http.get<AccessRole[]>(`${this.api}/role`);
  }

  createRole(roleName: string, roleDesc: string): Observable<AccessRole> {
    if (this.auth.isDemoSession()) {
      const store = this.demo();
      const nextId = Math.max(0, ...store.roles.map(r => r.roleId)) + 1;
      const created: AccessRole = { roleId: nextId, roleName: roleName.trim(), roleDesc: roleDesc.trim(), managedBy: 'India Post', createdBy: 'hq.admin' };
      store.roles = [...store.roles, created];
      store.permsByRole[nextId] = { Fleet: 'READ', Map: 'READ', Alert: 'READ', Asset: 'READ', Shift: 'NONE', User: 'NONE', Role: 'NONE' };
      return of(created);
    }
    return this.http.post<AccessRole>(`${this.api}/role`, { roleName: roleName.trim(), roleDesc: roleDesc.trim() });
  }

  updateRole(roleId: number, roleName: string, roleDesc: string): Observable<AccessRole> {
    if (this.auth.isDemoSession()) {
      const store = this.demo();
      store.roles = store.roles.map(r => r.roleId === roleId ? { ...r, roleName: roleName.trim(), roleDesc: roleDesc.trim() } : r);
      return of(store.roles.find(r => r.roleId === roleId)!);
    }
    return this.http.put<AccessRole>(`${this.api}/role`, { roleId, roleName: roleName.trim(), roleDesc: roleDesc.trim() });
  }

  deleteRole(roleId: number): Observable<void> {
    if (this.auth.isDemoSession()) {
      const store = this.demo();
      if (store.users.some(u => u.mappedRoles.includes(roleId))) {
        return throwError(() => new Error('Unassign users from this role before deleting it.'));
      }
      store.roles = store.roles.filter(r => r.roleId !== roleId);
      return of(undefined);
    }
    return this.http.delete<void>(`${this.api}/role/${roleId}`);
  }

  getRoleSubModules(roleId: number): Observable<SubModuleAccessRow[]> {
    if (this.auth.isDemoSession()) {
      const store = this.demo();
      const p = store.permsByRole[roleId] ?? {};
      return of(store.catalog.map(m => {
        const perm = p[m.name] ?? 'NONE';
        return {
          mappingId: perm === 'NONE' ? null : m.id * 100 + roleId,
          subModuleId: m.id,
          subModuleName: m.name,
          category: m.category,
          description: m.desc,
          rolePermission: perm,
        };
      }));
    }
    return this.http.get<Record<string, Array<{
      id?: number | null;
      subModuleId: number;
      subModuleName: string;
      description?: string;
      rolePermission?: 'READ' | 'WRITE' | 'DELETE' | null;
      userPermission?: 'READ' | 'WRITE' | 'DELETE' | null;
    }>>>(`${this.api}/role/sub-modules/${roleId}`).pipe(
      map(grouped => {
        const out: SubModuleAccessRow[] = [];
        for (const [category, list] of Object.entries(grouped ?? {})) {
          for (const item of list ?? []) {
            out.push({
              mappingId: item.id ?? null,
              subModuleId: item.subModuleId,
              subModuleName: item.subModuleName,
              category,
              description: item.description ?? '',
              rolePermission: item.rolePermission ?? 'NONE',
              userPermission: item.userPermission ?? null,
            });
          }
        }
        return out.sort((a, b) => a.category.localeCompare(b.category) || a.subModuleName.localeCompare(b.subModuleName));
      })
    );
  }

  saveRoleSubModules(roleId: number, rows: SubModuleAccessRow[]): Observable<void> {
    if (this.auth.isDemoSession()) {
      const next: Record<string, AccessLevel> = {};
      for (const r of rows) next[r.subModuleName] = r.rolePermission;
      this.demo().permsByRole[roleId] = next;
      return of(undefined);
    }
    const toUpsert = rows
      .filter(r => r.rolePermission !== 'NONE')
      .map(r => ({
        id: r.mappingId,
        subModuleId: r.subModuleId,
        subModuleName: r.subModuleName,
        rolePermission: r.rolePermission,
      }));
    const toDeleteIds = rows
      .filter(r => r.rolePermission === 'NONE' && r.mappingId != null)
      .map(r => r.mappingId as number);

    const calls: Observable<unknown>[] = [];
    if (toUpsert.length > 0) {
      calls.push(this.http.post(`${this.api}/role/sub-modules/${roleId}`, toUpsert));
    }
    if (toDeleteIds.length > 0) {
      const qs = toDeleteIds.map(id => `subModuleIds=${id}`).join('&');
      calls.push(this.http.delete(`${this.api}/role/sub-modules?${qs}`));
    }
    if (calls.length === 0) return of(undefined);
    return forkJoin(calls).pipe(map(() => undefined));
  }

  getUsers(): Observable<AccessUser[]> {
    if (this.auth.isDemoSession()) return of([...this.demo().users]);
    return this.http.get<Array<{
      id: number;
      userName?: string;
      firstName?: string;
      lastName?: string;
      email?: string;
      mobile?: string;
      isActive?: boolean;
      mappedRoles?: number[];
      mappedSites?: Array<{ id: number; name?: string; type?: string; parentSite?: number }>;
      primaryRole?: { roleName?: string };
      lastLoggedIn?: string | null;
    }>>(`${this.api}/user/all?withMappings=true`).pipe(
      map(list => (list ?? []).map(u => ({
        id: u.id,
        userName: u.userName ?? '',
        firstName: u.firstName ?? '',
        lastName: u.lastName ?? '',
        email: u.email ?? '',
        mobile: u.mobile ?? '',
        isActive: u.isActive !== false,
        mappedRoles: u.mappedRoles ?? [],
        mappedSites: (u.mappedSites ?? []).map(s => ({ id: s.id, name: s.name ?? `Site ${s.id}`, type: s.type ?? 'Site', parentSite: s.parentSite })),
        primaryRoleName: u.primaryRole?.roleName,
        lastLoggedIn: u.lastLoggedIn ?? null,
      })))
    );
  }

  getSites(): Observable<AccessSite[]> {
    if (this.auth.isDemoSession()) return of([...this.demo().sites]);
    return this.http.get<Array<{ id: number; name?: string; type?: string; parentSite?: number }>>(`${this.api}/site/?allSites=true`).pipe(
      catchError(() => of([])),
      map(list => (list ?? []).map(s => ({ id: s.id, name: s.name ?? `Site ${s.id}`, type: s.type ?? 'Site', parentSite: s.parentSite })))
    );
  }

  createUser(input: CreateUserInput): Observable<void> {
    if (this.auth.isDemoSession()) {
      const store = this.demo();
      const nextId = Math.max(0, ...store.users.map(u => u.id)) + 1;
      const role = store.roles.find(r => r.roleId === input.mappedRoles[0]);
      const sites = store.sites.filter(s => input.mappedSites.includes(s.id));
      store.users = [
        {
          id: nextId,
          userName: input.userName.trim(),
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          email: input.email.trim(),
          mobile: input.mobile.trim(),
          isActive: true,
          mappedRoles: [...input.mappedRoles],
          mappedSites: sites,
          primaryRoleName: role?.roleName,
          lastLoggedIn: null,
        },
        ...store.users,
      ];
      return of(undefined);
    }
    // The server needs a country code (user.country_code is not null; DoP numbers are Indian) and its register call ignores the
    // roles and circles, so they are saved with the mappings call right after (BUG-37).
    return this.http.post<{ id?: number }>(`${this.api}/auth/register`, {
      userName: input.userName.trim(),
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      email: input.email.trim(),
      mobile: input.mobile.trim(),
      countryCode: '+91',
      password: input.password,
      mappedRoles: input.mappedRoles,
      mappedSites: input.mappedSites,
      isActive: true,
    }).pipe(
      switchMap(created => created?.id == null
        ? throwError(() => new Error('The user was created but the server did not return its id, so the access was not saved. Open Edit access to set it.'))
        : this.updateUserMappings(created.id, input.mappedRoles, input.mappedSites).pipe(
            catchError(() => throwError(() => new Error('The user was created but their access could not be saved. Open Edit access to set the role and circle.')))
          )),
    );
  }

  updateUserMappings(userId: number, mappedRoles: number[], mappedSites: number[]): Observable<void> {
    if (this.auth.isDemoSession()) {
      const store = this.demo();
      const role = store.roles.find(r => r.roleId === mappedRoles[0]);
      const sites = store.sites.filter(s => mappedSites.includes(s.id));
      store.users = store.users.map(u => u.id === userId ? { ...u, mappedRoles: [...mappedRoles], mappedSites: sites, primaryRoleName: role?.roleName } : u);
      return of(undefined);
    }
    return this.http.put(`${this.api}/user/${userId}/mappings`, { mappedRoles, mappedSites }).pipe(map(() => undefined));
  }

  /** Disable (DELETE disables a user that has access) or, for a disabled user, reactivate (PUT .../activate; a second DELETE is refused by the server, BUG-28). */
  toggleUserActive(userId: number, isActive: boolean): Observable<void> {
    if (this.auth.isDemoSession()) {
      const store = this.demo();
      store.users = store.users.map(u => u.id === userId ? { ...u, isActive: !u.isActive } : u);
      return of(undefined);
    }
    const call = isActive
      ? this.http.delete(`${this.api}/user/${userId}`)
      : this.http.put(`${this.api}/user/${userId}/activate`, {});
    return call.pipe(map(() => undefined));
  }
}
