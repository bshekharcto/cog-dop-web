import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// Wave 1 (Dashboard): no redundant GET /dop/fleet or /dop/analytics/kpis, zones map follows the list filters, heat-map drill-down to /alerts.
// The live test is MOCKED-API (same pattern as spec 25); the demo tests run against the offline demo data.
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA Live', Roles: ['HQ_ADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;

const series = [{ label: 'Mon', value: 90 }, { label: 'Tue', value: 80 }];
const kpis = {
  period: '7d', periodLabel: 'Last 7 days',
  fleet: { total: 4, active: 3, inactive: 1, onTrip: 2, offTrip: 1, utilizationPct: 50 },
  fleetUtilization: { pct: 50, used: 2, total: 4 }, capacityUse: { pct: 40, trips: 2 },
  onTime: { pct: 85, trips: 10, series }, deviations: { count: 1, pct: 10, trips: 10, byRoute: [{ label: 'Route A', value: 1 }] },
  delay: { avgMin: 12, series }, stoppage: { count: 1, totalMin: 30, rows: [{ regNo: 'DL01AB1234', stops: 1, totalMin: 30 }] },
  alerts: { total: 2, byType: [{ label: 'Over-speed', value: 2 }], bySeverity: { critical: 0, warning: 2, info: 0 } },
  deviceUptime: { avgPct: 95, rows: [{ regNo: 'DL01AB1234', uptimePct: 95, silentMin: 0 }] },
  fuel: { available: false, reason: 'No fuel sensor' },
  safety: { avgScore: 80, drivers: [{ name: 'A Driver', score: 80, speeding: 1, harsh: 0, idlingMin: 5 }] },
  maintenance: { due: 0, overdue: 0, rows: [], source: 'none' },
};
const fleet = { serverTime: Date.now(), vehicles: [], counts: { running: 0, idle: 0, halted: 0, offline: 0 }, alerts: { open: 0, critical: 0, unacknowledged: [] } };
const trips = { items: [], total: 0, page: 0, size: 1, counts: { ongoing: 0, completedToday: 0, completed: 0, scheduled: 0, late: 0, deviating: 0, onTimePct: null } };
const incidents = { items: [], total: 0, page: 0, size: 1, counts: { active: 0, resolved: 0, escalated: 0, ackLate: 0, pastDeadline: 0, resolvedToday: 0, avgResolveMin: null } };

async function liveDashboard(page: Page, kpiBody: unknown = kpis): Promise<string[]> {
  const calls: string[] = [];
  await page.addInitScript(() => { try { localStorage.setItem('dop.alertPopupMode', 'off'); } catch { /* ignore */ } });
  await page.route('http://localhost:8080/**', route => {
    const req = route.request(); const url = new URL(req.url()); const p = url.pathname.replace(/^\/api/, '');
    calls.push(`${req.method()} ${p}${url.search}`);
    if (p === '/auth/login') return route.fulfill({ json: { token } });
    if (p === '/dop/analytics/kpis') return route.fulfill({ json: kpiBody });
    if (p === '/dop/fleet') return route.fulfill({ json: { ...fleet, serverTime: Date.now() } });
    if (p === '/dop/trips') return route.fulfill({ json: trips });
    if (p === '/dop/incidents') return route.fulfill({ json: incidents });
    if (p === '/dop/analytics/delay-heatmap') return route.fulfill({ json: { columns: ['Mon'], rows: [], lateMin: 30 } });
    if (p === '/dop/analytics/violation-heatmap') return route.fulfill({ json: { types: ['Over-speed'], rows: [] } });
    if (p === '/dop/analytics/zones') return route.fulfill({ json: { now: Date.now(), zones: [], vehicles: [], events: [], skipped: [], touchpoints: [] } });
    if (p.startsWith('/site')) return route.fulfill({ json: [] });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/dashboard/);
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  return calls;
}

const count = (calls: string[], path: string) => calls.filter(c => c.startsWith(`GET ${path}`)).length;
const settle = (page: Page) => page.waitForTimeout(600);

test('live: tab round-trip reuses cached KPIs and fleet; Refresh refetches both', async ({ page }) => {
  const calls = await liveDashboard(page);
  await expect.poll(() => count(calls, '/dop/analytics/kpis')).toBe(1);
  await expect.poll(() => count(calls, '/dop/fleet')).toBe(1);

  await page.getByRole('tab', { name: 'Heat-maps' }).or(page.getByRole('link', { name: 'Heat-maps' })).first().click();
  await expect(page).toHaveURL(/dashboard\/heatmaps/);
  await expect.poll(() => count(calls, '/dop/analytics/delay-heatmap')).toBeGreaterThan(0);
  await page.getByRole('tab', { name: 'Overview' }).or(page.getByRole('link', { name: 'Overview' })).first().click();
  await expect(page.getByRole('button', { name: 'Refresh dashboard data' })).toBeVisible();
  await settle(page);
  expect(count(calls, '/dop/analytics/kpis')).toBe(1);
  expect(count(calls, '/dop/fleet')).toBe(1);

  await page.getByRole('button', { name: 'Refresh dashboard data' }).click();
  await expect.poll(() => count(calls, '/dop/analytics/kpis')).toBe(2);
  await expect.poll(() => count(calls, '/dop/fleet')).toBe(2);
});

test('live: changing period fires exactly one KPI request; the already-active preset fires none', async ({ page }) => {
  const calls = await liveDashboard(page);
  await expect.poll(() => count(calls, '/dop/analytics/kpis')).toBe(1);
  const d30 = page.getByRole('button', { name: '30D', exact: true });
  await d30.click();
  await expect.poll(() => count(calls, '/dop/analytics/kpis')).toBe(2);
  await settle(page);
  expect(count(calls, '/dop/analytics/kpis')).toBe(2);
  expect(calls.filter(c => c.includes('/dop/analytics/kpis') && c.includes('period=30d'))).toHaveLength(1);
  await d30.click(); // already active
  await settle(page);
  expect(count(calls, '/dop/analytics/kpis')).toBe(2);
});

test('live: empty /site and zones show no invented circles, and no hardcoded grace text', async ({ page }) => {
  await liveDashboard(page);
  await expect(page.getByRole('button', { name: 'Refresh dashboard data' })).toBeVisible();
  await expect(page.getByText(/grace:/)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Zones' }).or(page.getByRole('link', { name: 'Zones' })).first().click();
  await expect(page.getByText('No zones yet')).toBeVisible();
  await page.getByRole('button', { name: /New geofence/ }).first().click();
  await expect(page.getByRole('dialog', { name: 'New geofence' })).toBeVisible();
  await expect(page.locator('#z-lat')).toHaveValue('');
  await expect(page.locator('#z-lng')).toHaveValue('');
  await expect(page.getByText(/Maharashtra|Gujarat|Karnataka|Tamil Nadu|Punjab|Delhi/)).toHaveCount(0);
  await expect(page.getByText('No circles available')).toBeVisible();
});

test('live: zero trips/devices/drivers show "No data" instead of 0% / 100% / 100', async ({ page }) => {
  const empty = {
    ...kpis,
    onTime: { pct: 0, trips: 0, series: [] },
    deviceUptime: { avgPct: 100, rows: [] },
    safety: { avgScore: 100, drivers: [] },
  };
  await liveDashboard(page, empty);
  await expect(page.getByTestId('kpi-ontime')).toHaveText('—');
  await expect(page.getByText('No data').first()).toBeVisible();
  await expect(page.getByText('0%', { exact: true })).toHaveCount(0);
  await expect(page.getByText('100%', { exact: true })).toHaveCount(0);
});

test('live: trips list never sends routeId=all', async ({ page }) => {
  const calls = await liveDashboard(page);
  await page.goto('/trips/list');
  await expect.poll(() => count(calls, '/dop/trips')).toBeGreaterThan(0);
  expect(calls.filter(c => c.includes('/dop/trips') && c.includes('routeId='))).toEqual([]);
});

test('demo: zones search and type filter narrow the list without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto('/dashboard/zones');
  const title = page.getByText(/Zones \(\d+\/\d+\)/).first();
  await expect(title).toBeVisible();
  const total = (await title.textContent())!.match(/\/(\d+)\)/)![1];
  await expect(title).toHaveText(new RegExp(`\\(${total}/${total}\\)`));
  await page.getByLabel('Search zones by name or circle').fill('zzz-no-such-zone');
  await expect(title).toHaveText(new RegExp(`\\(0/${total}\\)`));
  await page.getByLabel('Clear zone search').click();
  await expect(title).toHaveText(new RegExp(`\\(${total}/${total}\\)`));
  await page.getByRole('radio', { name: 'Toll' }).or(page.getByRole('button', { name: 'Toll', exact: true })).first().click();
  await expect(title).not.toHaveText(new RegExp(`\\(${total}/${total}\\)`));
  expect(errors).toEqual([]);
});

test('demo: violation heat-map "Open alerts" narrows /alerts to the picked vehicle', async ({ page }) => {
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto('/dashboard/heatmaps');
  await page.getByRole('radio', { name: 'Vehicle' }).or(page.getByRole('button', { name: 'Vehicle', exact: true })).first().click();
  await page.getByRole('button', { name: /Top offender \(vehicle\)/ }).click();
  const bar = page.locator('aside[aria-live="polite"]').filter({ hasText: 'violation' });
  await expect(bar).toBeVisible();
  const key = (await bar.locator('span.font-semibold').first().textContent())!.trim();
  await bar.getByRole('link', { name: /Open alerts/ }).click();
  await expect(page).toHaveURL(/\/alerts/);
  await expect(page.getByPlaceholder('Find by registration, driver or route')).toHaveValue(key);
});
