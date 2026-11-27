import type { PermissionLevel } from './auth.service';
import { environment } from '../../environments/environment';

/** Demo sign-in (sample accounts with a shared password, unsigned tokens) exists only outside production.
 *  The production build also swaps this whole file for demo-accounts.prod.ts, so none of this ships. */
export const DEMO_ENABLED = !environment.production || (environment as { demo?: boolean }).demo === true;   // `demo: true` only in the showcase build

export const DEMO_PASSWORD = '1234';

export interface DemoAccount {
  userName: string;
  roles: string[];
  perms: Record<string, PermissionLevel>;
  /** Circles this user may see. Absent = every circle (HQ, floor manager, control room, auditor, viewer). */
  circles?: string[];
}

export const DEMO_ACCOUNTS: Record<string, DemoAccount> = {
  demo: {
    userName: 'Demo HQ Admin',
    roles: ['HQ_ADMIN'],
    perms: { fleet: 'DELETE', map: 'DELETE', alert: 'DELETE', asset: 'DELETE', shift: 'DELETE', user: 'DELETE', role: 'DELETE' },
  },
  cro: {
    userName: 'Demo CRO',
    roles: ['CONTROL_ROOM_OPERATOR'],
    perms: { fleet: 'WRITE', map: 'WRITE', alert: 'WRITE', asset: 'WRITE', shift: 'WRITE', user: 'READ' },
  },
  circle: {
    userName: 'Demo Circle Officer',
    roles: ['CIRCLE_OFFICER'],
    perms: { fleet: 'READ', map: 'READ', alert: 'WRITE', asset: 'READ', shift: 'READ', user: 'READ' },
    circles: ['Delhi'],
  },
  division: {
    userName: 'Demo Division Officer',
    roles: ['DIVISION_OFFICER'],
    perms: { fleet: 'READ', map: 'READ', alert: 'WRITE', asset: 'READ', shift: 'READ' },
    circles: ['Maharashtra'],   // the sample routes carry a circle only: a division is shown as a slice of one circle until India Post's division data exists
  },
  auditor: {
    userName: 'Demo Auditor',
    roles: ['AUDITOR'],
    perms: { fleet: 'READ', map: 'READ', alert: 'READ', asset: 'READ', shift: 'READ', user: 'READ', role: 'READ' },
  },
  rms: {
    userName: 'Demo RMS In-charge',
    roles: ['RMS_INCHARGE'],
    perms: { fleet: 'READ', map: 'READ', alert: 'WRITE', asset: 'WRITE', shift: 'READ', user: 'READ' },
    circles: ['Karnataka'],
  },
  fm: {
    userName: 'Demo Floor Manager',
    roles: ['FLOOR_MGR'],   // NOT 'FLOOR_MANAGER': the app treats that name as a full administrator
    perms: { fleet: 'WRITE', map: 'WRITE', alert: 'WRITE', asset: 'WRITE', shift: 'WRITE', user: 'WRITE' },
  },
  viewer: {
    userName: 'Demo Viewer',
    roles: ['VIEWER'],
    perms: { fleet: 'READ', map: 'READ', alert: 'READ', asset: 'READ', shift: 'READ' },
  },
};

export function makeDemoToken(key: string, account: DemoAccount): string {
  const b64url = (obj: unknown): string => {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const header = b64url({ alg: 'none', typ: 'JWT' });
  const payload = b64url({
    sub: '0',
    userName: account.userName,
    Roles: account.roles,
    demo: true,
    demoUser: key,
    circles: account.circles,
    exp: Math.floor(Date.now() / 1000) + 86_400,
  });
  return `${header}.${payload}.demo`;
}
