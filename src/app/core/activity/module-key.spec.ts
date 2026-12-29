import { moduleKey } from './module-key';

describe('moduleKey', () => {
  it('files each menu screen under its module', () => {
    expect(moduleKey('/dashboard')).toBe('DASHBOARD');
    expect(moduleKey('/control-room')).toBe('CONTROL_ROOM');
    expect(moduleKey('/live-packets')).toBe('CONTROL_ROOM');
    expect(moduleKey('/trips')).toBe('TRIPS');
    expect(moduleKey('/alerts?tab=active')).toBe('INCIDENTS');
    expect(moduleKey('/devices')).toBe('DEVICES');
    expect(moduleKey('/reports')).toBe('REPORTS');
  });

  it('settings screens and the activity page are Configurator', () => {
    expect(moduleKey('/settings/access-control')).toBe('CONFIGURATOR');
    expect(moduleKey('/settings/audit-log')).toBe('CONFIGURATOR');
    expect(moduleKey('/user-activity')).toBe('CONFIGURATOR');
  });

  it('sub-routes count under their parent, and anything else is OTHER', () => {
    expect(moduleKey('/trips/replay/123')).toBe('TRIPS');
    expect(moduleKey('/tripsx')).toBe('OTHER');
    expect(moduleKey('/help')).toBe('OTHER');
    expect(moduleKey('')).toBe('OTHER');
  });
});
