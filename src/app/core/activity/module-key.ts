/** Name of this web app in User activity (sent to /activity/start, login-time and logout-time). */
export const APP_KEY = 'DOP_WEB';

/**
 * Which Beta module a DOP screen belongs to, as the module's `path` in Beta's `module` table (the same path that
 * GET /auth/modules returns as `modulePath`). The tracker turns this path into the module's id and name from that
 * response, so ids are never written in the app (they can differ between databases) and the server stores ids.
 * Sub-routes count under their parent (/trips/replay/123 -> dop-trips) and the query string is ignored.
 * null = a screen with no module (help, sign-in...): reported as "Other".
 */
const ROUTES: [prefix: string, modulePath: string][] = [
  ['dashboard', 'dop-dashboard'],
  ['control-room', 'dop-live-map'],
  ['live-packets', 'dop-live-map'],
  ['trips', 'dop-trips'],
  ['alerts', 'dop-incidents'],
  ['devices', 'dop-devices'],
  ['reports', 'report/home'],
  ['settings', 'configuration/home'],
  ['user-activity', 'user-activity/home'],
];

export function modulePathOf(url: string): string | null {
  const path = (url || '').split('?')[0].split('#')[0].replace(/^\//, '');
  for (const [prefix, modulePath] of ROUTES) if (path === prefix || path.startsWith(prefix + '/')) return modulePath;
  return null;
}

/** A module path as compared with the server's: trimmed, lower case, no slashes at either end. */
export function normalizeModulePath(p: string | null | undefined): string {
  return (p ?? '').trim().toLowerCase().replace(/^\/+|\/+$/g, '');
}
