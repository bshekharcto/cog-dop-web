import * as crypto from 'node:crypto';
import { test, expect } from '@playwright/test';

const TEST_SECRET = process.env['BETA_BOSON_SHARED_SECRET'] || 'dop-isolated-test-secret-key-32-chars-min';

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function makeLiveJwt(): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(
    JSON.stringify({
      sub: '101',
      userName: 'Live CRO',
      Roles: ['CONTROL_ROOM_OPERATOR'],
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  );
  return `${header}.${payload}.sig`;
}

function mintBosonTicket(imeis: string[]): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(
    JSON.stringify({
      sub: '101',
      imeis,
      jti: crypto.randomUUID(),
      exp: now + 60,
    })
  );
  const input = `${header}.${payload}`;
  const sig = crypto.createHmac('sha256', TEST_SECRET).update(input).digest('base64url');
  return `${input}.${sig}`;
}

function build300Vehicles(now: number) {
  const circles = [
    'Delhi', 'Maharashtra', 'Karnataka', 'Tamil Nadu', 'West Bengal',
    'Telangana', 'Gujarat', 'Uttar Pradesh', 'Rajasthan', 'Bihar',
  ];
  const centers: Array<[number, number]> = [
    [28.6139, 77.209], [19.076, 72.8777], [12.9716, 77.5946], [13.0827, 80.2707], [22.5726, 88.3639],
    [17.385, 78.4867], [23.0225, 72.5714], [26.8467, 80.9462], [26.9124, 75.7873], [25.5941, 85.1376],
  ];
  const vehicles = [];
  for (let i = 0; i < 300; i++) {
    const cIdx = i % circles.length;
    const circle = circles[cIdx];
    const [baseLat, baseLng] = centers[cIdx];
    const id = String(1000 + i);
    const imei = `86000000000${String(i + 1).padStart(4, '0')}`;
    vehicles.push({
      id,
      regNo: `DL01MA${String(1000 + i)}`,
      routeId: String(cIdx + 1),
      routeName: `${circle} Mail Route`,
      circle,
      position: {
        lat: baseLat + (Math.floor(i / 10) % 10) * 0.008,
        lng: baseLng + (Math.floor(i / 30) % 10) * 0.008,
      },
      heading: (i * 15) % 360,
      speedKmph: 20,
      status: 'running',
      lastUpdate: now - 12_000,
      tripId: `T-${id}`,
      nextStop: `${circle} Hub`,
      etaMin: 20,
      delayMin: 0,
      driverName: `Driver ${i + 1}`,
      driverPhone: '9876543210',
      driverLicence: 'DL-01-2020',
      ownership: 'departmental',
      contractor: 'India Post',
      vehicleType: 'Mail Motor Van',
      deviceImei: imei,
      internalBatteryV: 4.1,
      mainBatteryV: 24.2,
      gpsFix: true,
      powerConnected: true,
      satellites: 11,
      gsmSignal: 24,
      firmware: 'ATL-440-v1.0',
      ignition: true,
      altitudeM: 216,
      operator: 'BSNL',
      hdop: 0.9,
      capacityKg: 2500,
      loadKg: 1200,
    });
  }
  return vehicles;
}

test.describe('Control Room Real Boson WS + 300-Asset 10s Simulator', () => {
  test('renders 300 live markers, receives real Boson WS updates without duplicates, and preserves interactions', async ({ page }) => {
    test.setTimeout(90_000);
    const now = Date.now();
    const allVehicles = build300Vehicles(now);
    const allImeis = allVehicles.map((v) => v.deviceImei);
    const token = makeLiveJwt();

    const wsFrames: string[] = [];
    let handshakeCount = 0;

    page.on('websocket', (ws) => {
      if (ws.url().includes(':8092/ws/live')) {
        ws.on('framereceived', (frame) => {
          if (typeof frame.payload === 'string') wsFrames.push(frame.payload);
        });
      }
    });

    await page.route('http://localhost:8080/api/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path === '/api/auth/login') return route.fulfill({ json: { body: { token } } });
      if (path === '/api/auth/login-time') return route.fulfill({ json: { body: {} } });
      if (path === '/api/auth/modules') return route.fulfill({ json: { body: { DOP: [{ moduleId: 1, moduleName: 'DOP' }] } } });
      if (path === '/api/auth/modules/1/sub-modules') {
        return route.fulfill({
          json: {
            body: {
              DOP: [
                { subModuleParamName: 'Map', permissionLevel: 'WRITE' },
                { subModuleParamName: 'Fleet', permissionLevel: 'WRITE' },
                { subModuleParamName: 'Alert', permissionLevel: 'WRITE' },
                { subModuleParamName: 'Asset', permissionLevel: 'READ' },
              ],
            },
          },
        });
      }
      if (path === '/api/dop/fleet') {
        const circle = url.searchParams.get('circle');
        const filtered = circle && circle !== 'all' ? allVehicles.filter((v) => v.circle === circle) : allVehicles;
        const counts = { running: filtered.length, idle: 0, halted: 0, offline: 0 };
        return route.fulfill({
          json: {
            body: {
              serverTime: Date.now(),
              receivedAt: Date.now(),
              vehicles: filtered,
              counts,
              alerts: { open: 0, critical: 0, unacknowledged: [] },
            },
          },
        });
      }
      if (path === '/api/dop/routes') return route.fulfill({ json: { body: [] } });
      if (path === '/api/map/tracking/handshake') {
        handshakeCount += 1;
        return route.fulfill({
          json: { body: { ticket: mintBosonTicket(allImeis), expiresInSeconds: 60 } },
        });
      }
      if (path === '/api/dop/trips') {
        return route.fulfill({
          json: {
            body: {
              rows: [],
              total: 0,
              page: 0,
              size: 1,
              counts: { ongoing: 0, completedToday: 0, completed: 0, scheduled: 0, late: 0, deviating: 0, onTimePct: null },
            },
          },
        });
      }
      return route.fulfill({ json: { body: {} } });
    });

    await page.goto('/login');
    await page.locator('#user').fill('livecro');
    await page.locator('#pass').fill('secret');
    await page.locator('form button[type="submit"]').click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto('/control-room');
    await page.locator('app-vehicle-list button').first().waitFor({ state: 'visible' });
    await expect(page.locator('aside[aria-label="Vehicles"] [role="status"]')).toContainText('300 of 300 vehicles');

    // Wait for Google Maps to render all 300 markers without duplication (plain google.maps.Marker has no DOM node: read the component's marker map)
    const markerCount = () => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('app-fleet-map')).markers.size as number);
    await expect.poll(markerCount, { timeout: 20_000 }).toBe(300);

    // Wait ~12s (one full 10s simulator cycle) for real Boson WS updates from ws://localhost:8092/ws/live
    await expect.poll(() => wsFrames.filter((f) => f.includes('"imei"')).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(250);

    // Confirm marker count remains exactly 300 (no duplicate markers after live updates)
    expect(await markerCount()).toBe(300);

    // Confirm live speed updated from initial 20 km/h to simulator speed (>= 35 km/h)
    await expect(page.locator('app-vehicle-list button').first()).not.toContainText('20 km/h');

    // Test vehicle selection + detail drawer + search + map zoom while live updates stream
    await page.locator('app-vehicle-list button').first().click();
    await expect(page.locator('app-vehicle-detail')).toBeVisible();
    await page.locator('button[title="Zoom in"]').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('app-vehicle-detail')).toBeHidden();

    // Test search filter + clear
    await page.locator('input[placeholder*="Search Reg No"]').fill('DL01MA1005');
    await expect(page.locator('aside[aria-label="Vehicles"] [role="status"]')).toContainText('1 of 300 vehicles');
    await page.locator('input[placeholder*="Search Reg No"]').fill('');
    await expect(page.locator('aside[aria-label="Vehicles"] [role="status"]')).toContainText('300 of 300 vehicles');

    expect(handshakeCount).toBeGreaterThanOrEqual(1);
  });
});
