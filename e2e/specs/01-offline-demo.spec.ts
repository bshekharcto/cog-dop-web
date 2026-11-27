import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, DEMO_ACCOUNTS, loginAs, logout, getSidebarLabels } from '../fixtures/auth.fixture';

const EVIDENCE_PATH = path.resolve(process.cwd(), 'test-results', 'network-isolation-evidence.json');

const OPERATIONAL_ROUTES = [
  '/dashboard',
  '/dashboard/heatmaps',
  '/dashboard/zones',
  '/control-room',
  '/trips',
  '/trips/list',
  '/trips/available',
  '/alerts',
  '/alerts/register',
  '/alerts/sla',
  '/alerts/shift-log',
  '/alerts/contacts',
  '/devices',
  '/reports',
  '/reports/archive',
  '/reports/schedules',
  '/reports/mis-builder',
  '/help',
];

const ADMIN_ROUTES = [
  '/settings/access-control',
  '/settings/alert-rules',
  '/settings/audit-log',
  '/settings/privacy',
];

test.describe('Phase 2A — Demo Accounts, Route Guards & Network Isolation', () => {
  for (const account of DEMO_ACCOUNTS) {
    test(`Account lifecycle, sidebar, guards & offline check: ${account.username}`, async ({ page, networkGuard }) => {
      networkGuard.setContext(`login:${account.username}`);
      await loginAs(page, account);

      // Verify local demo JWT token
      const token = await page.evaluate(() => localStorage.getItem('dop.token'));
      expect(token, 'Demo token should be stored in localStorage').toBeTruthy();
      const claims = JSON.parse(Buffer.from(token!.split('.')[1], 'base64url').toString('utf8'));
      expect(claims.demo).toBe(true);
      expect(claims.demoUser).toBe(account.username);

      // Verify sidebar matches permissions
      const sidebar = await getSidebarLabels(page);
      expect(sidebar).toEqual(account.expectedSidebar);

      // Verify profile dropdown Privacy & consent visibility
      await page.locator('header button[aria-haspopup="true"]').click();
      const privacyLink = page.locator('div[role="menu"] a:has-text("Privacy & consent")');
      await expect(privacyLink).toHaveCount(account.canSeePrivacyMenu ? 1 : 0);
      await page.keyboard.press('Escape');

      // Verify allowed settings routes stay accessible
      for (const route of account.allowedSettingsRoutes) {
        networkGuard.setContext(`${account.username}:allow:${route}`);
        await page.goto(route);
        await expect(page).toHaveURL(new RegExp(route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      }

      // Verify denied settings routes redirect to /dashboard
      for (const route of account.deniedSettingsRoutes) {
        networkGuard.setContext(`${account.username}:deny:${route}`);
        await page.goto(route);
        await expect(page).toHaveURL(/\/dashboard/);
      }

      // Verify logout clears session
      networkGuard.setContext(`logout:${account.username}`);
      await logout(page);
      const tokenAfterLogout = await page.evaluate(() => localStorage.getItem('dop.token'));
      expect(tokenAfterLogout).toBeNull();

      const evidence = networkGuard.snapshot();
      expect(evidence.backendApiRequests, `Unexpected backend API calls for ${account.username}`).toEqual([]);
      expect(evidence.bosonWebSockets, `Unexpected Boson WS connections for ${account.username}`).toEqual([]);
    });
  }

  test('Account switching clears previous permissions and user identity', async ({ page, networkGuard }) => {
    const hq = DEMO_ACCOUNTS.find(a => a.username === 'demo')!;
    const viewer = DEMO_ACCOUNTS.find(a => a.username === 'viewer')!;
    const auditor = DEMO_ACCOUNTS.find(a => a.username === 'auditor')!;
    const cro = DEMO_ACCOUNTS.find(a => a.username === 'cro')!;

    // 1. Login as HQ Admin -> verify access to alert-rules
    await loginAs(page, hq);
    await page.goto('/settings/alert-rules');
    await expect(page).toHaveURL(/\/settings\/alert-rules/);
    await logout(page);

    // 2. Switch to Viewer -> verify admin UI & routes immediately revoked
    await loginAs(page, viewer);
    expect(await getSidebarLabels(page)).toEqual(viewer.expectedSidebar);
    await page.goto('/settings/alert-rules');
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto('/settings/audit-log');
    await expect(page).toHaveURL(/\/dashboard/);
    await logout(page);

    // 3. Switch to Auditor -> Audit log allowed, Alert rules denied
    await loginAs(page, auditor);
    expect(await getSidebarLabels(page)).toEqual(auditor.expectedSidebar);
    await page.goto('/settings/audit-log');
    await expect(page).toHaveURL(/\/settings\/audit-log/);
    await page.goto('/settings/alert-rules');
    await expect(page).toHaveURL(/\/dashboard/);
    await logout(page);

    // 4. Switch to CRO -> Audit log revoked
    await loginAs(page, cro);
    expect(await getSidebarLabels(page)).toEqual(cro.expectedSidebar);
    await page.goto('/settings/audit-log');
    await expect(page).toHaveURL(/\/dashboard/);
    await logout(page);

    const evidence = networkGuard.snapshot();
    expect(evidence.backendApiRequests).toEqual([]);
    expect(evidence.bosonWebSockets).toEqual([]);
  });

  test('Full route sweep network isolation audit (zero backend API & Boson WS)', async ({ page, networkGuard }) => {
    const demo = DEMO_ACCOUNTS.find(a => a.username === 'demo')!;
    const viewer = DEMO_ACCOUNTS.find(a => a.username === 'viewer')!;

    await loginAs(page, demo);
    for (const route of [...OPERATIONAL_ROUTES, ...ADMIN_ROUTES]) {
      networkGuard.setContext(`sweep:demo:${route}`);
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(800);
    }
    await logout(page);

    await loginAs(page, viewer);
    for (const route of OPERATIONAL_ROUTES) {
      networkGuard.setContext(`sweep:viewer:${route}`);
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(600);
    }
    await logout(page);

    const evidence = networkGuard.snapshot();
    fs.mkdirSync(path.dirname(EVIDENCE_PATH), { recursive: true });
    fs.writeFileSync(EVIDENCE_PATH, JSON.stringify(evidence, null, 2), 'utf8');

    expect(evidence.backendApiRequests, 'Demo sweep must make 0 backend /api/* calls').toEqual([]);
    expect(evidence.bosonWebSockets, 'Demo sweep must open 0 Boson WebSockets').toEqual([]);
  });
});
