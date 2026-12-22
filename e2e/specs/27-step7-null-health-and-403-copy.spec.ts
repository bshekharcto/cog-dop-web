import { test, expect, Page } from '@playwright/test';

// Control Room vehicle health must never turn "not reported" into 0.00 V / "GSM 0 of 31 (weak)" or crash on null,
// and a 403 must read as a permission problem, not a connection problem (BUG-35).
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = `${b64({ alg: 'none' })}.${b64({ sub: '42', userName: 'QA Admin', Roles: ['DOPADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;

const vehicle = (over: Record<string, unknown>) => ({
  id: '56909', regNo: 'HR55AP1522', routeId: '', routeName: '', circle: 'Delhi',
  position: { lat: 28.62, lng: 77.1 }, heading: 0, speedKmph: 0, status: 'halted', lastUpdate: Date.now() - 30_000,
  tripId: '', nextStop: '', etaMin: null, delayMin: 0, driverName: '', driverPhone: null, driverLicence: '', ownership: '',
  contractor: '', vehicleType: 'Light vehicle', deviceImei: '863917087590403', powerConnected: true, ignition: false,
  firmware: 'V3.1.1', altitudeM: null, operator: '', hdop: null, capacityKg: null, loadKg: null, offlineReason: null,
  ...over,
});

async function open(page: Page, v: Record<string, unknown>, devices403 = false): Promise<{ pageErrors: string[] }> {
  const pageErrors: string[] = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  const now = Date.now();
  await page.routeWebSocket(/ws:\/\/localhost:8092\/ws\/live/, () => {});
  await page.route('http://localhost:8080/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/login') return route.fulfill({ json: { body: { token } } });
    if (path === '/api/auth/modules') return route.fulfill({ json: { body: {} } });
    if (path === '/api/map/tracking/handshake') return route.fulfill({ json: { body: { ticket: 't', expiresInSeconds: 60 } } });
    if (path === '/api/dop/fleet') {
      return route.fulfill({ json: { body: { vehicles: [v], counts: { running: 0, idle: 0, halted: 1, offline: 0 },
        alerts: { open: 0, critical: 0, unacknowledged: [] }, serverTime: now } } });
    }
    if (path === '/api/dop/health' && devices403) return route.fulfill({ status: 403, json: { message: 'Forbidden' } });
    if (path === '/api/dop/shift-log') return route.fulfill({ json: { body: { entries: [], handover: null, serverTime: now } } });
    return route.fulfill({ json: { body: [] } });
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-admin');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/dashboard/);
  return { pageErrors };
}

const SIGNAL_FIELDS = { internalBatteryV: null, mainBatteryV: null, gpsFix: null, satellites: null, gsmSignal: null };

test.describe('Step 7: null-safe vehicle health and 403 copy (mocked API)', () => {
  test('unreported health shows "Not reported", never 0.00 V or a weak-signal warning', async ({ page }) => {
    const errs = await open(page, vehicle(SIGNAL_FIELDS));
    await page.goto('/control-room');
    await page.getByText('HR55AP1522').first().click();
    const drawer = page.locator('body');
    await expect(drawer.getByText('Vehicle voltage')).toHaveCount(0);
    await expect(drawer.getByText('0.00 V')).toHaveCount(0);
    await expect(drawer.getByText('0.0 V')).toHaveCount(0);
    await expect(drawer.getByText(/\(weak\)/)).toHaveCount(0);
    await expect(drawer.getByText('Not reported').first()).toBeVisible();
    expect(errs.pageErrors).toEqual([]);
  });

  test('zero internal battery and zero GSM from a live packet are also "Not reported"', async ({ page }) => {
    const errs = await open(page, vehicle({ internalBatteryV: 0, mainBatteryV: 13.1, gpsFix: true, satellites: 12, gsmSignal: 0 }));
    await page.goto('/control-room');
    await page.getByText('HR55AP1522').first().click();
    await expect(page.getByText('13.1 V')).toHaveCount(0);
    await expect(page.getByText('Fix, 12 satellites')).toBeVisible();
    await expect(page.getByText('0.00 V')).toHaveCount(0);
    await expect(page.getByText(/0 of 31/)).toHaveCount(0);
    expect(errs.pageErrors).toEqual([]);
  });

  test('real weak signal and low battery are still reported', async ({ page }) => {
    const errs = await open(page, vehicle({ internalBatteryV: 3.1, mainBatteryV: 12.4, gpsFix: true, satellites: 9, gsmSignal: 5 }));
    await page.goto('/control-room');
    await page.getByText('HR55AP1522').first().click();
    await expect(page.getByText('5 of 31 (weak)')).toBeVisible();
    await expect(page.getByText('3.10 V')).toBeVisible();
    expect(errs.pageErrors).toEqual([]);
  });

  test('403 on Device Health reads as a permission problem, not a connection problem', async ({ page }) => {
    await open(page, vehicle({ internalBatteryV: 4.1, mainBatteryV: 13, gpsFix: true, satellites: 9, gsmSignal: 20 }), true);
    await page.goto('/devices');
    await expect(page.getByText('You do not have permission to view this section.').first()).toBeVisible();
    await expect(page.getByText(/Check the connection/)).toHaveCount(0);
  });
});
