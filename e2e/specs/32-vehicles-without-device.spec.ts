import { test, expect } from '@playwright/test';

// A vehicle with no GPS device yet is listed only in Device Health, never in the Control Room (mocked API).
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = `${b64({ alg: 'none' })}.${b64({ sub: '42', userName: 'QA Admin', Roles: ['DOPADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;

const vehicle = (id: string, regNo: string, deviceImei: string, status: string) => ({
  id, regNo, routeId: '', routeName: '', circle: 'Delhi', position: deviceImei ? { lat: 28.62, lng: 77.1 } : null, heading: 0,
  speedKmph: 0, status, lastUpdate: deviceImei ? Date.now() - 30_000 : 0, tripId: '', nextStop: '', etaMin: null, delayMin: 0,
  driverName: '', driverPhone: null, driverLicence: '', ownership: '', contractor: '', vehicleType: 'Light vehicle', deviceImei,
  powerConnected: true, ignition: false, firmware: '', altitudeM: null, operator: '', hdop: null, capacityKg: null, loadKg: null,
  offlineReason: null, internalBatteryV: null, mainBatteryV: null, gpsFix: null, satellites: null, gsmSignal: null,
});
const device = (vehicleId: string, regNo: string, imei: string, level: string) => ({
  vehicleId, regNo, routeName: '', circle: 'Delhi', imei, firmware: '', lastPacket: 0, level, issues: [], canRaiseTicket: false,
  gpsFix: null, satellites: null, gsmSignal: null, internalBatteryV: null, mainBatteryV: null, powerConnected: null,
});

test('a vehicle without a device is hidden in the Control Room and listed in Device Health', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.routeWebSocket(/ws:\/\/localhost:8092\/ws\/live/, () => {});
  await page.route('http://localhost:8080/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    const body = (b: unknown) => route.fulfill({ json: { body: b } });
    if (path === '/api/auth/login') return body({ token });
    if (path === '/api/auth/modules') return body({});
    if (path === '/api/map/tracking/handshake') return body({ ticket: 't', expiresInSeconds: 60 });
    if (path === '/api/dop/fleet') {
      return body({
        vehicles: [vehicle('1', 'HR55AP1522', '863917087590403', 'halted'), vehicle('2', 'GJ01NODEV1', '', 'offline')],
        counts: { running: 0, idle: 0, halted: 1, offline: 1 }, alerts: { open: 0, critical: 0, unacknowledged: [] }, serverTime: Date.now(),
      });
    }
    if (path === '/api/dop/health') {
      // Mirrors the server: 'installed' leaves out vehicles with no device.
      const installed = new URL(route.request().url()).searchParams.get('level') === 'installed';
      return body({
        rows: [device('1', 'HR55AP1522', '863917087590403', 'ok'), ...(installed ? [] : [device('2', 'GJ01NODEV1', '', 'unassigned')])],
        total: 2, page: 0, size: 25, counts: { total: 2, ok: 1, warning: 0, critical: 0, noTicket: 0 },
      });
    }
    if (path === '/api/dop/shift-log') return body({ entries: [], handover: null, serverTime: Date.now() });
    return body([]);
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-admin');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/dashboard/);

  await page.goto('/control-room');
  const list = page.locator('aside[aria-label="Vehicles"]');
  await expect(list.getByText('HR55AP1522')).toBeVisible();
  await expect(list.locator('[role="status"]').first()).toHaveText(/1 of 1 vehicles/);
  await expect(page.getByText('GJ01NODEV1')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/32-control-room.png' });

  await page.goto('/devices');
  const row = page.locator('dop-devices-tab tbody tr', { hasText: 'GJ01NODEV1' });
  await expect(row).toContainText('Not installed');
  await page.screenshot({ path: 'test-results/32-devices.png' });

  await page.getByRole('button', { name: 'Installed', exact: true }).or(page.getByRole('tab', { name: 'Installed', exact: true })).click();
  await expect(row).toHaveCount(0);
  await expect(page.locator('dop-devices-tab tbody tr', { hasText: 'HR55AP1522' })).toBeVisible();
  await page.screenshot({ path: 'test-results/32-devices-installed.png' });
  expect(errors).toEqual([]);
});
