/**
 * The module a screen is filed under in User activity. cog-core-api knows these keys (ActivityModules) and turns them
 * into names; it files anything else under OTHER. Sub-routes count under their parent (/trips/replay/123 -> TRIPS)
 * and the query string is ignored.
 */
export type ModuleKey = 'DASHBOARD' | 'CONTROL_ROOM' | 'TRIPS' | 'INCIDENTS' | 'DEVICES' | 'REPORTS' | 'CONFIGURATOR' | 'OTHER';

const ROUTES: [prefix: string, key: ModuleKey][] = [
  ['dashboard', 'DASHBOARD'],
  ['control-room', 'CONTROL_ROOM'],
  ['live-packets', 'CONTROL_ROOM'],
  ['trips', 'TRIPS'],
  ['alerts', 'INCIDENTS'],
  ['devices', 'DEVICES'],
  ['reports', 'REPORTS'],
  ['settings', 'CONFIGURATOR'],
  ['user-activity', 'CONFIGURATOR'],
];

export function moduleKey(url: string): ModuleKey {
  const path = (url || '').split('?')[0].split('#')[0].replace(/^\//, '');
  for (const [prefix, key] of ROUTES) if (path === prefix || path.startsWith(prefix + '/')) return key;
  return 'OTHER';
}
