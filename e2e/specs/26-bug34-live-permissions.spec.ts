import { test, expect, Page } from '@playwright/test';

// BUG-34: live mode loads permissions from Beta's GET /api/auth/modules and GET /api/auth/modules/{id}
// (matching cog-web-app) so sidebar, independent module visibility (e.g. hiding Reports/Hub & Trips),
// route guards, and write buttons match RoleSubModuleMapping in MySQL.
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const makeToken = (roles: string[]): string =>
  `${b64({ alg: 'none' })}.${b64({ sub: '42', userName: 'QA Live', Roles: roles, exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;

interface MockModule {
  moduleId: number;
  moduleName: string;
  modulePath: string;
  subModules: Array<{
    subModuleParamName: string;
    subModulePath?: string;
    permissionLevel: 'READ' | 'WRITE' | 'DELETE';
  }>;
}

const EMPTY_KPI = {
  period: 'today',
  periodLabel: 'Today',
  fleet: { total: 0, active: 0, inactive: 0, onTrip: 0, offTrip: 0, utilizationPct: 0 },
  fleetUtilization: { pct: 0, used: 0, total: 0 },
  capacityUse: { pct: 0, trips: 0 },
  onTime: { pct: 0, trips: 0, series: [] },
  deviations: { count: 0, pct: 0, trips: 0, byRoute: [] },
  delay: { avgMin: 0, series: [] },
  stoppage: { count: 0, totalMin: 0, rows: [] },
  alerts: { total: 0, byType: [], bySeverity: { critical: 0, warning: 0 } },
  deviceUptime: { avgPct: 0, rows: [] },
  fuel: { available: false, reason: 'No fuel sensor' },
  safety: { avgScore: 0, drivers: [] },
  maintenance: { due: 0, overdue: 0, rows: [], source: 'India Post' },
};

async function setupLiveSession(
  page: Page,
  opts: { roles: string[]; modules: MockModule[] | '500' }
): Promise<{ pageErrors: string[]; consoleErrors: string[] }> {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  const token = makeToken(opts.roles);
  const now = Date.now();

  await page.routeWebSocket(/ws:\/\/localhost:8092\/ws\/live/, () => {});
  await page.route('http://localhost:8080/api/**', route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/auth/login') return route.fulfill({ json: { body: { token } } });
    if (path === '/api/auth/login-time' || path === '/api/auth/logout-time') return route.fulfill({ json: { body: {} } });
    if (path === '/api/auth/modules') {
      if (opts.modules === '500') return route.fulfill({ status: 500, json: { message: 'Server error' } });
      const sidebar = opts.modules.map(({ moduleId, moduleName, modulePath }) => ({
        moduleId,
        moduleName,
        modulePath,
      }));
      return route.fulfill({ json: { body: sidebar.length ? { sidebar } : {} } });
    }
    const modMatch = path.match(/^\/api\/auth\/modules\/(\d+)$/);
    if (modMatch && opts.modules !== '500') {
      const id = Number(modMatch[1]);
      const found = opts.modules.find(m => m.moduleId === id);
      return route.fulfill({ json: { body: found ? { sidebar: found.subModules } : {} } });
    }
    if (path === '/api/map/tracking/handshake') {
      return route.fulfill({ json: { body: { ticket: 'qa-ticket', expiresInSeconds: 60 } } });
    }
    if (path === '/api/dop/scope') return route.fulfill({ json: { body: [] } });
    if (path === '/api/dop/fleet') {
      return route.fulfill({
        json: {
          body: {
            vehicles: [],
            counts: { running: 0, idle: 0, halted: 0, offline: 0 },
            alerts: { open: 0, critical: 0, unacknowledged: [] },
            serverTime: now,
          },
        },
      });
    }
    if (path === '/api/dop/shift-log') {
      return route.fulfill({ json: { body: { entries: [], handover: null, serverTime: now } } });
    }
    if (path === '/api/dop/analytics/kpis') return route.fulfill({ json: { body: EMPTY_KPI } });
    if (path === '/api/dop/alerts') {
      return route.fulfill({
        json: {
          body: {
            rows: [{
              id: 'alert-1',
              vehicleId: 'v-1',
              regNo: 'DL01AB1234',
              type: 'POWER_CUT',
              severity: 'critical',
              raisedAt: now - 60_000,
              ackDeadline: now + 240_000,
              acknowledgedAt: null,
              routeName: 'Delhi - Jaipur',
              driverName: 'Ravi Kumar',
              driverPhone: null,
            }],
            total: 1,
            page: 0,
            size: 1000,
            counts: { open: 1, critical: 1, ackLate: 0, acknowledgedToday: 0 },
          },
        },
      });
    }
    if (path === '/api/dop/routes') return route.fulfill({ json: { body: [] } });
    if (path === '/api/dop/trips') {
      return route.fulfill({ json: { body: { items: [], total: 0, counts: { scheduled: 0, running: 0, completed: 0, late: 0 } } } });
    }
    return route.fulfill({ json: { body: [] } });
  });

  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/dashboard/);
  return { pageErrors, consoleErrors };
}

test.describe('BUG-34 live RBAC via Beta /auth/modules (mocked API)', () => {
  test('1. Zero modules ({}): hides operational nav links and blocks /devices', async ({ page }) => {
    const errs = await setupLiveSession(page, { roles: ['OPERATOR'], modules: [] });
    await expect(page.locator('aside nav a')).toHaveCount(0);

    await page.goto('/devices');
    await expect(page).toHaveURL(/\/dashboard/);
    expect(errs.pageErrors).toEqual([]);
    expect(errs.consoleErrors).toEqual([]);
  });

  test('2. Hides Reports and Hub & Trips independently while showing Control Room & Alerts (READ only)', async ({ page }) => {
    const errs = await setupLiveSession(page, {
      roles: ['OPERATOR'],
      modules: [
        {
          moduleId: 31,
          moduleName: 'Dashboard',
          modulePath: 'dop-dashboard',
          subModules: [{ subModuleParamName: 'Dashboard', subModulePath: '', permissionLevel: 'READ' }],
        },
        {
          moduleId: 21,
          moduleName: 'Control Room',
          modulePath: 'dop-live-map',
          subModules: [{ subModuleParamName: 'Control Room', subModulePath: '', permissionLevel: 'READ' }],
        },
        {
          moduleId: 26,
          moduleName: 'Alerts & Incidents',
          modulePath: 'dop-incidents',
          subModules: [{ subModuleParamName: 'Alerts & Incidents', subModulePath: '', permissionLevel: 'READ' }],
        },
      ],
    });
    const nav = page.locator('aside nav');
    await expect(nav.getByText('Dashboard')).toBeVisible();
    await expect(nav.getByText('Control Room')).toBeVisible();
    await expect(nav.getByText('Alerts & Incidents')).toBeVisible();
    await expect(nav.getByText('Hub & Trips')).toHaveCount(0);
    await expect(nav.getByText('Reports')).toHaveCount(0);
    await expect(nav.getByText('Device Health')).toHaveCount(0);
    await expect(nav.getByText('Users & roles')).toHaveCount(0);

    await nav.getByText('Alerts & Incidents').click();
    await expect(page).toHaveURL(/\/alerts/);
    await expect(page.getByText('DL01AB1234')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Acknowledge', exact: true })).toHaveCount(0);

    await page.goto('/reports');
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto('/trips');
    await expect(page).toHaveURL(/\/dashboard/);

    expect(errs.pageErrors).toEqual([]);
    expect(errs.consoleErrors).toEqual([]);
  });

  test('3. Superuser (Roles: SUPERUSER, {} from /auth/modules): shows all screens and Settings', async ({ page }) => {
    const errs = await setupLiveSession(page, { roles: ['SUPERUSER'], modules: [] });
    const nav = page.locator('aside nav');
    for (const label of ['Dashboard', 'Control Room', 'Hub & Trips', 'Alerts & Incidents', 'Device Health', 'Reports', 'Users & roles', 'Alert rules', 'Audit log']) {
      await expect(nav.getByText(label)).toBeVisible();
    }
    expect(errs.pageErrors).toEqual([]);
    expect(errs.consoleErrors).toEqual([]);
  });

  test('4. Graceful fallback when /api/auth/modules returns 500', async ({ page }) => {
    const errs = await setupLiveSession(page, { roles: ['OPERATOR'], modules: '500' });
    await expect(page.locator('aside nav').getByText('Control Room')).toBeVisible();
    expect(errs.pageErrors).toEqual([]);
    expect(errs.consoleErrors.filter(c => !c.includes('500'))).toEqual([]);
  });

  // Prod ROOT (role 184) is mapped to the legacy sub-modules only (Fleet, Map, "Alerts", Asset, Role, User), not to any DOP_* one.
  test('5. Prod ROOT with only legacy module names keeps every screen and Settings', async ({ page }) => {
    const rwd = (name: string, path = ''): MockModule['subModules'][number] => ({ subModuleParamName: name, subModulePath: path, permissionLevel: 'DELETE' });
    const errs = await setupLiveSession(page, {
      roles: ['ROOT'],
      modules: [
        { moduleId: 2, moduleName: 'Fleet', modulePath: 'fleet/home', subModules: [rwd('Fleet Home', '/fleet'), rwd('Critical Alerts')] },
        { moduleId: 7, moduleName: 'Utility', modulePath: '/utility_page', subModules: [rwd('Map', '/utility_map')] },
        { moduleId: 10, moduleName: 'Side Bar Menu', modulePath: '', subModules: [rwd('Alerts', 'alerts_page')] },
        { moduleId: 5, moduleName: 'Configurator', modulePath: 'configuration/home', subModules: [rwd('Asset', 'assets'), rwd('Role', 'role/_'), rwd('User', 'user')] },
      ],
    });
    const nav = page.locator('aside nav');
    for (const label of ['Dashboard', 'Control Room', 'Hub & Trips', 'Alerts & Incidents', 'Device Health', 'Reports', 'Users & roles', 'Alert rules', 'Audit log']) {
      await expect(nav.getByText(label)).toBeVisible();
    }
    await page.goto('/alerts');
    await expect(page).toHaveURL(/\/alerts/);
    await page.goto('/devices');
    await expect(page).toHaveURL(/\/devices/);
    expect(errs.pageErrors).toEqual([]);
    expect(errs.consoleErrors).toEqual([]);
  });
});
