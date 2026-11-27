import { test, expect, DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';
import {
  measurePageVisuals,
  OverlapFinding,
  runBasicA11yChecks,
} from '../fixtures/qa-recorder';

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
];

const PUBLIC_ROUTES = [
  { route: '/landing', screen: 'Landing', slug: 'landing', waitFor: 'h1' },
  { route: '/login', screen: 'Login', slug: 'login', waitFor: '#user' },
];

const AUTH_ROUTES = [
  { route: '/dashboard', screen: 'Dashboard Overview', slug: 'dashboard-overview', waitFor: 'section[aria-label="Executive KPI Scorecards"]' },
  { route: '/dashboard/heatmaps', screen: 'Dashboard Heatmaps', slug: 'dashboard-heatmaps', waitFor: 'button:has-text("Click to inspect")' },
  { route: '/dashboard/zones', screen: 'Dashboard Zones', slug: 'dashboard-zones', waitFor: 'section[aria-label="Zone KPI summary"]' },
  { route: '/control-room', screen: 'Control Room', slug: 'control-room', waitFor: 'button:has-text("Full View")' },
  { route: '/trips', screen: 'Hub Board', slug: 'trips-hub-board', waitFor: 'h2:has-text("Arrivals")' },
  { route: '/trips/list', screen: 'Trips List', slug: 'trips-list', waitFor: '.ag-root-wrapper' },
  { route: '/trips/available', screen: 'Available Vehicles / 3PL', slug: 'trips-available', waitFor: '.ag-root-wrapper' },
  { route: '/alerts', screen: 'Alerts Queue', slug: 'alerts-queue', waitFor: 'section[aria-label="Alerts"]' },
  { route: '/alerts/register', screen: 'Incident Register', slug: 'alerts-register', waitFor: 'section[aria-label="Incident register"]' },
  { route: '/alerts/sla', screen: 'Incident SLA', slug: 'alerts-sla', waitFor: 'h2:has-text("Weekly trend")' },
  { route: '/alerts/shift-log', screen: 'Shift Log', slug: 'alerts-shift-log', waitFor: 'section[aria-label="Log entries"]' },
  { route: '/alerts/contacts', screen: 'Contacts', slug: 'alerts-contacts', waitFor: 'section[aria-label="Contacts"]' },
  { route: '/devices', screen: 'Device Health (Devices)', slug: 'devices-tab', waitFor: 'dop-devices-tab table' },
  { route: '/reports', screen: 'Reports Home', slug: 'reports-home', waitFor: 'a[href^="/reports/"]' },
  { route: '/reports/shift-summary', screen: 'Report View', slug: 'report-view', waitFor: 'app-download-menu button' },
  { route: '/reports/archive', screen: 'Report Archive', slug: 'report-archive', waitFor: 'a:has-text("Open")' },
  { route: '/reports/schedules', screen: 'Report Schedules', slug: 'report-schedules', waitFor: 'button:has-text("Add schedule")' },
  { route: '/reports/mis-builder', screen: 'MIS Builder', slug: 'reports-mis-builder', waitFor: 'button:has-text("New template")' },
  { route: '/settings/access-control', screen: 'Users & Roles', slug: 'settings-access-control', waitFor: 'ul[aria-label="Roles list"]' },
  { route: '/settings/alert-rules', screen: 'Alert Rules', slug: 'settings-alert-rules', waitFor: 'h2:has-text("Driving behaviour")' },
  { route: '/settings/audit-log', screen: 'Audit Log', slug: 'settings-audit-log', waitFor: '.ag-root-wrapper' },
  { route: '/settings/privacy', screen: 'Privacy & Consent', slug: 'settings-privacy', waitFor: 'input[role="switch"]' },
  { route: '/help', screen: 'Help', slug: 'help', waitFor: '#help-q' },
];

const DARK_MODE_ROUTES = [
  { route: '/dashboard', screen: 'Dashboard Overview', slug: 'dashboard-overview', waitFor: 'section[aria-label="Executive KPI Scorecards"]' },
  { route: '/control-room', screen: 'Control Room', slug: 'control-room', waitFor: 'button:has-text("Full View")' },
  { route: '/alerts', screen: 'Alerts Queue', slug: 'alerts-queue', waitFor: 'section[aria-label="Alerts"]' },
  { route: '/devices', screen: 'Device Health (Devices)', slug: 'devices-tab', waitFor: 'dop-devices-tab table' },
  { route: '/reports/shift-summary', screen: 'Report View', slug: 'report-view', waitFor: 'app-download-menu button' },
  { route: '/settings/access-control', screen: 'Users & Roles', slug: 'settings-access-control', waitFor: 'ul[aria-label="Roles list"]' },
];

test.describe('Phase 2B — Module 8: Visual & Responsive DOM Audit (5 Viewports + Dark Mode)', () => {
  test('Public routes (/landing, /login) across all 5 viewports', async ({ page }) => {
    test.setTimeout(120_000);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      for (const r of PUBLIC_ROUTES) {
        await page.goto(r.route, { waitUntil: 'domcontentloaded' });
        await page.locator(r.waitFor).first().waitFor({ state: 'visible' });
        await page.waitForTimeout(250);
        await measurePageVisuals(page, r.route, r.screen, vp, 'light', r.slug);
      }
    }
  });

  for (const vp of VIEWPORTS) {
    test(`Authenticated routes visual & overflow check at ${vp.width}x${vp.height}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize(vp);
      await loginAs(page, DEMO_ACCOUNTS[0]);

      for (const r of AUTH_ROUTES) {
        await page.goto(r.route, { waitUntil: 'domcontentloaded' });
        await page.locator(r.waitFor).first().waitFor({ state: 'visible' });
        await page.waitForTimeout(350);
        await measurePageVisuals(page, r.route, r.screen, vp, 'light', r.slug);
      }

      // Also check Trip Replay via Trips List Completed tab
      await page.goto('/trips/list', { waitUntil: 'domcontentloaded' });
      await page.locator('ui-tabs button:has-text("Completed")').click();
      await page.waitForTimeout(300);
      await page.locator('ui-grid .ag-center-cols-container .ag-row').first().click();
      await page.locator('app-replay-controls').waitFor({ state: 'visible' });
      await page.waitForTimeout(400);
      await measurePageVisuals(page, '/trips/replay/:tripId', 'Trip Replay', vp, 'light', 'trips-replay');

      // Check Devices -> Tickets & Installations tabs too
      await page.goto('/devices', { waitUntil: 'domcontentloaded' });
      await page.locator('ui-tabs button:has-text("Tickets")').click();
      await page.locator('dop-tickets-tab table').waitFor({ state: 'visible' });
      await page.waitForTimeout(250);
      await measurePageVisuals(page, '/devices#tickets', 'Device Health (Tickets)', vp, 'light', 'devices-tickets');

      await page.locator('ui-tabs button:has-text("Installations")').click();
      await page.locator('dop-installs-tab table').waitFor({ state: 'visible' });
      await page.waitForTimeout(250);
      await measurePageVisuals(page, '/devices#installs', 'Device Health (Installations)', vp, 'light', 'devices-installs');
    });
  }

  test('Control Room floating overlay bounding-box overlap check at 1024x768 with VehicleDetail open', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await loginAs(page, DEMO_ACCOUNTS[0]);
    await page.goto('/control-room');
    await page.locator('app-vehicle-list button').first().waitFor({ state: 'visible' });
    await page.locator('app-vehicle-list button').first().click();
    await page.locator('app-vehicle-detail').waitFor({ state: 'visible' });
    await page.waitForTimeout(350);

    const measurement = await measurePageVisuals(
      page,
      '/control-room?detail=open',
      'Control Room (Detail Open)',
      { width: 1024, height: 768 },
      'light',
      'control-room-detail-overlap',
      async (): Promise<OverlapFinding[]> => {
        return page.evaluate(() => {
          const leftPanel = document.querySelector('app-fleet-map')?.parentElement?.querySelector('.w-52');
          const rightCapsules = Array.from(
            document.querySelectorAll('app-fleet-map ~ div')
          ).filter(el => el.className.includes('right-3') && el.className.includes('top-3'));
          const rightPanel = rightCapsules[0];
          if (!leftPanel || !rightPanel) return [];
          const a = leftPanel.getBoundingClientRect();
          const b = rightPanel.getBoundingClientRect();
          const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
          const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
          if (xOverlap > 0 && yOverlap > 0) {
            return [{
              elementA: 'Top-left Map/Satellite & Layer panel (.w-52)',
              elementB: 'Top-right Fleet/Fit/Live actions capsule',
              intersectionWidth: Math.round(xOverlap),
              intersectionHeight: Math.round(yOverlap),
            }];
          }
          return [];
        });
      }
    );

    expect.soft(measurement.overlaps.length, 'Control Room floating controls overlap at 1024x768 with VehicleDetail open').toBe(0);
  });

  test('Dark theme visual & replay chart gridline inspection at 1366x768', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await loginAs(page, DEMO_ACCOUNTS[0]);
    await page.locator('header button[aria-label="Switch to dark mode"]').click();
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset['theme'])).toBe('dark');

    for (const r of DARK_MODE_ROUTES) {
      await page.goto(r.route, { waitUntil: 'domcontentloaded' });
      await page.locator(r.waitFor).first().waitFor({ state: 'visible' });
      await page.waitForTimeout(350);
      await measurePageVisuals(page, r.route, r.screen, { width: 1366, height: 768 }, 'dark', r.slug);
    }

    // Trip Replay dark mode screenshot
    await page.goto('/trips/list', { waitUntil: 'domcontentloaded' });
    await page.locator('ui-tabs button:has-text("Completed")').click();
    await page.waitForTimeout(300);
    await page.locator('ui-grid .ag-center-cols-container .ag-row').first().click();
    await page.locator('app-replay-controls').waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    await measurePageVisuals(page, '/trips/replay/:tripId', 'Trip Replay', { width: 1366, height: 768 }, 'dark', 'trips-replay');
    await runBasicA11yChecks(page, '/trips/replay/:tripId', 'Trip Replay (Dark)');
  });
});
