import { modulePathOf, normalizeModulePath } from './module-key';

describe('modulePathOf', () => {
  it('files each menu screen under its Beta module path', () => {
    expect(modulePathOf('/dashboard')).toBe('dop-dashboard');
    expect(modulePathOf('/control-room')).toBe('dop-live-map');
    expect(modulePathOf('/live-packets')).toBe('dop-live-map');
    expect(modulePathOf('/trips')).toBe('dop-trips');
    expect(modulePathOf('/alerts?tab=active')).toBe('dop-incidents');
    expect(modulePathOf('/devices')).toBe('dop-devices');
    expect(modulePathOf('/reports')).toBe('report/home');
  });

  it('settings screens and the activity page are Configurator', () => {
    expect(modulePathOf('/settings/access-control')).toBe('configuration/home');
    expect(modulePathOf('/user-activity')).toBe('configuration/home');
  });

  it('sub-routes count under their parent, and other screens have no module', () => {
    expect(modulePathOf('/trips/replay/123')).toBe('dop-trips');
    expect(modulePathOf('/tripsx')).toBeNull();
    expect(modulePathOf('/help')).toBeNull();
    expect(modulePathOf('')).toBeNull();
  });

  it('compares paths the way the server stores them', () => {
    expect(normalizeModulePath(' Report/Home/ ')).toBe('report/home');
    expect(normalizeModulePath('/home_page')).toBe('home_page');
    expect(normalizeModulePath(null)).toBe('');
  });
});
