import { test, expect, Page } from '@playwright/test';

// BUG-33 (found 2026-11-26 in the first real-browser walk against the local QA backend): GET /dop/health sends JSON null for fields the
// device has not reported (powerConnected, ignition, mainVoltage ...). The DopDevice model says "missing = not reported" (undefined), so the
// Device Health table showed a red "Cut" for every vehicle and the drawer could crash on null.toFixed(). MOCKED-API test: the payload below is
// the exact shape the real backend returned for a healthy device, so it checks the FRONTEND against the real contract.
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA Live', Roles: ['HQ_ADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;

const row = (id: string, reg: string, over: Record<string, unknown>) => ({
  vehicleId: id, regNo: reg, routeName: '', circle: 'QA Circle', imei: '99000000000000' + id, lastPacketAt: Date.now() - 5000, level: 'ok', issues: [],
  gpsFix: true, satellites: 16, powerConnected: null, mainVoltage: 12.1, internalBatteryV: 4.0, gsmSignal: 24, firmware: 'V3.1.1', ignition: null,
  ticketId: null, ticketCode: null, canRaiseTicket: false, ...over,
});
const ROWS = [
  row('1', 'QA-NULL-0001', {}),                                                                    // as the real backend sends it
  row('2', 'QA-CONN-0002', { powerConnected: true, ignition: true }),                              // reported connected
  row('3', 'QA-CUT-0003', { powerConnected: false, ignition: false, mainVoltage: 0 }),             // reported cut
  row('4', 'QA-NOVOLT-0004', { mainVoltage: null, internalBatteryV: null, gsmSignal: null, gpsFix: null, satellites: null, firmware: null }),
];

async function live(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
  // Angular reports template errors through console.error; the mock's 404 fallback logs "Failed to load resource", which is not an app error.
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text().slice(0, 160)); });
  await page.addInitScript(() => { try { localStorage.setItem('dop.alertPopupMode', 'off'); } catch { /* ignore */ } });
  await page.route('http://localhost:8080/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/auth/login')) return route.fulfill({ json: { token } });
    if (url.pathname.endsWith('/dop/health')) {
      return route.fulfill({ json: { rows: ROWS, total: 4, page: 0, size: 20, counts: { total: 4, ok: 4, warning: 0, critical: 0, noTicket: 0 } } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/dashboard/);
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  await page.goto('/devices');
  await expect(page.locator('table tbody tr').first()).toBeVisible();
  return errors;
}
const tr = (page: Page, reg: string) => page.locator('table tbody tr', { hasText: reg });

test.describe('BUG-33 null device fields from the live API', () => {
  test('a device whose power was not reported shows "Not reported", not a red "Cut"; reported values still show', async ({ page }) => {
    const errors = await live(page);
    await expect(tr(page, 'QA-NULL-0001')).toContainText('Not reported');
    await expect(tr(page, 'QA-NULL-0001')).not.toContainText('Off, on backup battery');
    await expect(tr(page, 'QA-CONN-0002')).toContainText('On');
    await expect(tr(page, 'QA-CUT-0003')).toContainText('Off, on backup battery');
    await page.screenshot({ path: 'qa-evidence/bug33-null-power.png' });
    expect(errors).toEqual([]);
  });

  test('the device drawer opens for a device with null fields without an error and shows "Not reported" for them', async ({ page }) => {
    const errors = await live(page);
    await page.getByRole('button', { name: 'QA-NOVOLT-0004' }).click();
    const drawer = page.locator('aside[role="dialog"]');
    await page.waitForTimeout(800);
    expect(errors, 'opening the drawer must not throw').toEqual([]);
    await expect(drawer).toContainText('QA-NOVOLT-0004');
    await expect(drawer.locator('dt:has-text("Ignition") + dd')).toHaveText('Not reported');
    await expect(drawer.locator('dt:has-text("Vehicle battery")')).toHaveCount(0);
    await page.screenshot({ path: 'qa-evidence/bug33-null-drawer.png' });
    expect(errors).toEqual([]);
  });
});
