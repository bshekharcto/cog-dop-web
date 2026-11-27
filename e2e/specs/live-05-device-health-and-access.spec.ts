import { expect, test } from '@playwright/test';
import { api, liveLogin, liveOnly, open } from '../fixtures/live.fixture';

// LIVE (real backend, real browser): Device Health / fleet figures from the real API (BUG-33: every vehicle used to show a red "Cut"), and the two OPEN
// access findings (BUG-34 / BUG-35) as documented expected-failures. A test.fail() reports as "passed" while the finding is open and turns RED the day
// it is fixed, which is the signal to turn it into a normal test. AUDIT_RAW=1 shows the raw failure instead.
liveOnly();

test.describe('Device Health on the real API', () => {
  test('all fake vehicles are listed, the summary adds up, and no healthy vehicle is shown as "Cut" (BUG-33)', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await open(page, '/devices');
    await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 25_000 });
    const server = (await api('zz_super', '/dop/health?page=0&size=1')).json;
    expect(server.total).toBeGreaterThanOrEqual(300);
    await expect(page.getByText(`${server.total} match`)).toBeVisible();
    const kpi = async (label: string) => Number(((await page.locator('ui-kpi', { hasText: label }).first().innerText()).match(/\d+/) ?? ['0'])[0]);
    const healthy = await kpi('HEALTHY'), warning = await kpi('WARNING'), critical = await kpi('CRITICAL');
    expect(healthy + warning + critical).toBe(server.total);
    const power = await page.locator('table tbody tr td:nth-child(4)').allInnerTexts();                       // "Vehicle power" column
    expect(power.length).toBeGreaterThan(0);
    expect(power.filter(t => /\bCut\b/.test(t)).length).toBe(0);                                                // the live API sends null for power: shown as "Not reported"
    expect(problems.list).toEqual([]);
  });

  test('the device drawer opens for a vehicle without crashing and shows "Not reported" for fields the server leaves out', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await open(page, '/devices');
    await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 25_000 });
    await page.locator('table tbody tr').first().getByRole('button').first().click();
    const drawer = page.locator('aside[role="dialog"]');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('Not reported');
    expect(problems.list).toEqual([]);
  });

  test('the Control Room list shows every vehicle the fleet snapshot has', async ({ page }) => {
    await liveLogin(page, 'zz_super');
    await open(page, '/control-room');
    const fleet = (await api('zz_super', '/dop/fleet')).json;
    await expect(page.getByText(new RegExp(`${fleet.vehicles.length} of ${fleet.vehicles.length} vehicles`))).toBeVisible({ timeout: 25_000 });
  });
});

test.describe('OPEN findings (documented expected-failures)', () => {
  test('BUG-34: a user with NO permissions should not be shown the operational screens', async ({ page }) => {
    test.fail(!process.env['AUDIT_RAW'], 'BUG-34 open: the frontend loads permissions from a route the backend does not have, so everyone sees every screen. Needs the CLR-01 decision.');
    await liveLogin(page, 'zz_noaccess', { ignore: [/^403 /] });
    const nav = (await page.locator('aside nav a').allInnerTexts()).map(s => s.trim());
    expect(nav).not.toContain('Device Health');
    expect(nav).not.toContain('Control Room');
  });

  test('BUG-35: a screen the server refuses (403) should say "no access", not "check the connection"', async ({ page }) => {
    test.fail(!process.env['AUDIT_RAW'], 'BUG-35 open: 403 is shown as "Could not load ... Check the connection and try again". Wording decision pending.');
    await liveLogin(page, 'zz_noaccess', { ignore: [/^403 /] });
    await open(page, '/devices');
    await expect(page.getByText(/could not load the devices/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/check the connection/i)).toHaveCount(0);
  });

  test('BUG-01 (live): the real DoP ROOT role should be able to open the alerts screen', async ({ page }) => {
    test.fail(!process.env['AUDIT_RAW'], 'BUG-01 / CLR-01 open: the ROOT role has DOP_* permissions but the DoP endpoints check Alert/Fleet/Map, so /dop/alerts answers 403.');
    await liveLogin(page, 'zz_admin', { ignore: [/^403 /] });
    expect((await api('zz_admin', '/dop/alerts?size=1')).status).toBe(200);
  });
});
