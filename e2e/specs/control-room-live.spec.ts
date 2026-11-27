import { test, expect } from '@playwright/test';

function makeLiveJwt(): string {
  const b64url = (obj: unknown): string =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const header = b64url({ alg: 'HS256', typ: 'JWT' });
  const payload = b64url({
    sub: '101',
    userName: 'Live CRO',
    Roles: ['CONTROL_ROOM_OPERATOR'],
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  return `${header}.${payload}.sig`;
}

function build300Vehicles(now: number) {
  const circles = ['Delhi', 'Maharashtra'];
  const vehicles = [];
  for (let i = 0; i < 300; i++) {
    const circle = circles[i % 2];
    const id = String(1000 + i);
    const imei = `86000000000${String(i + 1).padStart(4, '0')}`;
    const regNo = `${circle === 'Delhi' ? 'DL01' : 'MH01'}MA${String(1000 + i)}`;
    const status = i === 0 ? 'halted' : i % 4 === 0 ? 'idle' : i % 7 === 0 ? 'offline' : 'running';
    vehicles.push({
      id,
      regNo,
      routeId: circle === 'Delhi' ? '11' : '22',
      routeName: circle === 'Delhi' ? 'Delhi-Agra Mail' : 'Mumbai-Pune Express',
      circle,
      position: {
        lat: circle === 'Delhi' ? 28.6139 + (i % 20) * 0.01 : 19.076 + (i % 20) * 0.01,
        lng: circle === 'Delhi' ? 77.209 + (i % 15) * 0.01 : 72.8777 + (i % 15) * 0.01,
      },
      heading: (i * 15) % 360,
      speedKmph: status === 'running' ? 42 : 0,
      status,
      lastUpdate: now - 5_000,
      tripId: `T-${id}`,
      nextStop: circle === 'Delhi' ? 'Agra RMS' : 'Pune Hub',
      etaMin: 25,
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
      ignition: status !== 'halted' && status !== 'offline',
      altitudeM: 216,
      operator: 'BSNL',
      hdop: 0.9,
      capacityKg: 2500,
      loadKg: 1200,
    });
  }
  return vehicles;
}

function buildRoutes() {
  return [
    {
      id: '11',
      name: 'Delhi-Agra Mail',
      color: '#ff4500',
      circle: 'Delhi',
      kind: 'AIRTN',
      distanceKm: 210,
      avgSpeedKmph: 45,
      haltMin: 15,
      stops: [
        { name: 'Delhi Parcel Hub', lat: 28.6139, lng: 77.209, radiusM: 200 },
        { name: 'Agra RMS', lat: 27.1767, lng: 78.0081, radiusM: 200 },
      ],
    },
    {
      id: '22',
      name: 'Mumbai-Pune Express',
      color: '#1e90ff',
      circle: 'Maharashtra',
      kind: 'MMS',
      distanceKm: 150,
      avgSpeedKmph: 42,
      haltMin: 15,
      stops: [
        { name: 'Mumbai Parcel Hub', lat: 19.076, lng: 72.8777, radiusM: 200 },
        { name: 'Pune Hub', lat: 18.5204, lng: 73.8567, radiusM: 200 },
      ],
    },
  ];
}

function countsFor(vehicles: Array<{ status: string }>) {
  const counts: Record<string, number> = { running: 0, idle: 0, halted: 0, offline: 0 };
  for (const v of vehicles) counts[v.status] = (counts[v.status] ?? 0) + 1;
  return counts;
}

test.describe('Control Room Live Integration (300 assets + Boson WS)', () => {
  test('streams 300 assets over Boson WS, recovers from fleet poll 500, handles 4010 re-auth, and filters circles', async ({ page }) => {
    const now = Date.now();
    const allVehicles = build300Vehicles(now);
    const allRoutes = buildRoutes();
    const token = makeLiveJwt();

    let failFleetNext = false;
    let handshakeCount = 0;
    let tripFetchCount = 0;
    const fleetCirclesSeen: Array<string | null> = [];
    const routeCirclesSeen: Array<string | null> = [];
    const wsTicketsSeen: string[] = [];
    const sockets: Array<{ send: (data: string) => void; close: (opts?: { code?: number; reason?: string }) => void }> = [];

    await page.routeWebSocket(/ws:\/\/localhost:8092\/ws\/live/, (ws) => {
      const url = new URL(ws.url());
      wsTicketsSeen.push(url.searchParams.get('ticket') ?? '');
      sockets.push(ws);
    });

    await page.route('http://localhost:8080/api/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;

      if (path === '/api/auth/login') {
        return route.fulfill({ json: { body: { token } } });
      }
      if (path === '/api/auth/login-time') {
        return route.fulfill({ json: { body: {} } });
      }
      if (path === '/api/auth/modules') {
        return route.fulfill({ json: { body: { DOP: [{ moduleId: 1, moduleName: 'DOP' }] } } });
      }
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
        fleetCirclesSeen.push(circle);
        if (failFleetNext) {
          failFleetNext = false;
          return route.fulfill({ status: 500, json: { message: 'Simulated transient error' } });
        }
        const filtered = circle && circle !== 'all' ? allVehicles.filter((v) => v.circle === circle) : allVehicles;
        return route.fulfill({
          json: {
            body: {
              serverTime: Date.now(),
              receivedAt: Date.now(),
              vehicles: filtered,
              counts: countsFor(filtered),
              alerts: {
                open: 1,
                critical: 1,
                unacknowledged: [
                  {
                    id: '9001',
                    vehicleId: '1000',
                    regNo: allVehicles[0].regNo,
                    type: 'OVER_SPEED',
                    severity: 'critical',
                    raisedAt: now - 30_000,
                    ackDeadline: now + 270_000,
                    acknowledgedAt: null,
                  },
                ],
              },
            },
          },
        });
      }
      if (path === '/api/dop/routes') {
        const circle = url.searchParams.get('circle');
        routeCirclesSeen.push(circle);
        const filtered = circle && circle !== 'all' ? allRoutes.filter((r) => r.circle === circle) : allRoutes;
        return route.fulfill({ json: { body: filtered } });
      }
      if (path === '/api/map/tracking/handshake') {
        handshakeCount += 1;
        return route.fulfill({
          json: { body: { ticket: `ticket-${handshakeCount}`, expiresInSeconds: 60 } },
        });
      }
      if (path === '/api/dop/trips') {
        tripFetchCount += 1;
        return route.fulfill({
          json: {
            body: {
              rows: [
                {
                  id: 'T-1000',
                  vehicleId: '1000',
                  regNo: allVehicles[0].regNo,
                  routeId: '11',
                  routeName: 'Delhi-Agra Mail',
                  from: 'Delhi Parcel Hub',
                  to: 'Agra RMS',
                  state: 'running',
                  delayMin: 0,
                  distanceKm: 210,
                  stops: [],
                },
              ],
              total: 1,
              page: 0,
              size: 1,
              counts: { ongoing: 1, completedToday: 0, completed: 0, scheduled: 0, late: 0, deviating: 0, onTimePct: null },
            },
          },
        });
      }
      if (path.startsWith('/api/dop/health/') && path.endsWith('/packet')) {
        return route.fulfill({
          json: { body: [{ field: 'Speed', value: '68 km/h', meaning: 'Vehicle speed' }] },
        });
      }
      if (path === '/api/dop/analytics/kpis') {
        return route.fulfill({ json: { body: {} } });
      }
      return route.fulfill({ json: { body: {} } });
    });

    // Sign in via live login path (non-demo token)
    await page.goto('/login');
    await page.locator('#user').fill('livecro');
    await page.locator('#pass').fill('secret');
    await page.locator('form button[type="submit"]').click();
    await expect(page).toHaveURL(/\/dashboard/);

    // Reset counters before full navigation to /control-room so we track the Control Room session.
    handshakeCount = 0;
    tripFetchCount = 0;
    wsTicketsSeen.length = 0;
    sockets.length = 0;

    await page.goto('/control-room');
    await page.locator('app-vehicle-list button').first().waitFor({ state: 'visible' });

    // 1. Verify 300 assets loaded & virtual row height is 62px (BUG-16: row height and CDK itemSize are both ROW_PX = 62)
    await expect(page.locator('aside[aria-label="Vehicles"] [role="status"]')).toContainText('300 of 300 vehicles');
    const rowHeight = await page.locator('app-vehicle-list button').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(Math.abs(rowHeight - 62)).toBeLessThanOrEqual(0.5);

    // 2. Verify circles dropdown populated from live fleet snapshot
    const circleTrigger = page.locator('button[aria-label="Circle"]');
    await circleTrigger.click();
    await expect(page.locator('ul[role="listbox"] li[role="option"]')).toHaveCount(3); // All circles, Delhi, Maharashtra
    await page.keyboard.press('Escape');

    // 3. Verify Boson WebSocket connected with handshake ticket
    await expect.poll(() => sockets.length).toBeGreaterThanOrEqual(1);
    expect(wsTicketsSeen[0]).toBe('ticket-1');

    // 4. Send ping + live update for vehicle 1000 (initially halted, 0 km/h -> running, 68 km/h)
    sockets[0].send(JSON.stringify({ type: 'ping' }));
    sockets[0].send(
      JSON.stringify({
        imei: allVehicles[0].deviceImei,
        lat: 28.625,
        lon: 77.22,
        speed: 68,
        heading: 90,
        ts: new Date().toISOString(),
        ignition: true,
      })
    );

    const firstRow = page.locator('app-vehicle-list button').first();
    await expect(firstRow).toContainText('68 km/h');
    await expect(firstRow).toContainText('Running');

    // 5. Select vehicle 1000 -> opens VehicleDetail, fetches trip once
    await firstRow.click();
    const detail = page.locator('app-vehicle-detail');
    await expect(detail).toBeVisible();
    await expect.poll(() => tripFetchCount).toBe(1);

    // Subsequent 5s Boson WS position updates must NOT re-fetch /api/dop/trips
    sockets[0].send(
      JSON.stringify({
        imei: allVehicles[0].deviceImei,
        lat: 28.628,
        lon: 77.225,
        speed: 74,
        heading: 92,
        ts: new Date().toISOString(),
        ignition: true,
      })
    );
    await expect(detail).toContainText('74 km/h');
    await page.waitForTimeout(300);
    expect(tripFetchCount).toBe(1);

    // 6. Test Boson 4010 forced re-auth triggers immediate new handshake + reconnect
    sockets[0].close({ code: 4010, reason: 'reauth_required' });
    await expect.poll(() => handshakeCount).toBeGreaterThanOrEqual(2);
    await expect.poll(() => sockets.length).toBeGreaterThanOrEqual(2);
    expect(wsTicketsSeen[1]).toBe('ticket-2');

    // Close detail panel
    await page.keyboard.press('Escape');
    await expect(detail).toBeHidden();

    // 7. Test circle filter sends ?circle=Delhi to both /api/dop/fleet and /api/dop/routes
    await circleTrigger.click();
    await page.locator('ul[role="listbox"] li[role="option"]:has-text("Delhi")').click();
    await expect(page.locator('aside[aria-label="Vehicles"] [role="status"]')).toContainText('150 of 150 vehicles');
    expect(fleetCirclesSeen).toContain('Delhi');
    expect(routeCirclesSeen).toContain('Delhi');

    // 8. Test transient /api/dop/fleet 500 keeps cached vehicles + Boson WS alive, and Retry recovers
    failFleetNext = true;
    await circleTrigger.click();
    await page.locator('ul[role="listbox"] li[role="option"]:has-text("Maharashtra")').click();
    await expect(page.locator('[role="alert"]:has-text("Live stream interrupted")')).toBeVisible();
    await expect(page.locator('app-vehicle-list button').first()).toBeVisible();

    // Clicking Retry recovers cleanly
    await page.locator('[role="alert"] button:has-text("Retry")').click();
    await expect(page.locator('[role="alert"]:has-text("Live stream interrupted")')).toBeHidden();
    await expect(page.locator('aside[aria-label="Vehicles"] [role="status"]')).toContainText('150 of 150 vehicles');
  });

  test('fallback google.maps.Marker click selects vehicle when AdvancedMarkerElement is absent', async ({ page }) => {
    const now = Date.now();
    const vehicles = build300Vehicles(now).slice(0, 5);
    const token = makeLiveJwt();

    // Provide a minimal Google Maps stub without google.maps.marker.AdvancedMarkerElement
    // so the fallback google.maps.Marker path is exercised deterministically even without external Maps JS.
    await page.addInitScript(() => {
      class FakeLatLngBounds {
        extend() {}
      }
      class FakeMap {
        setMapTypeId() {}
        setOptions() {}
        panTo() {}
        getZoom() {
          return 10;
        }
        setZoom() {}
        fitBounds() {}
      }
      class FakeMarker {
        private listeners = new Map<string, Array<() => void>>();
        constructor(opts: { title?: string }) {
          (window as unknown as { __fallbackMarkers: Array<{ title: string; triggerClick: () => void }> }).__fallbackMarkers.push({
            title: opts.title ?? '',
            triggerClick: () => {
              for (const fn of this.listeners.get('click') ?? []) fn();
            },
          });
        }
        addListener(ev: string, fn: () => void) {
          const list = this.listeners.get(ev) ?? [];
          list.push(fn);
          this.listeners.set(ev, list);
          return { ev, fn };
        }
        setPosition() {}
        setIcon() {}
        setZIndex() {}
        setMap() {}
      }
      (window as unknown as { __fallbackMarkers: unknown[] }).__fallbackMarkers = [];
      (window as unknown as { google: unknown }).google = {
        maps: {
          Map: FakeMap,
          Marker: FakeMarker,
          Polyline: class {
            setMap() {}
          },
          Circle: class {
            setMap() {}
          },
          LatLngBounds: FakeLatLngBounds,
          SymbolPath: { CIRCLE: 0, FORWARD_CLOSED_ARROW: 1 },
          event: { trigger() {}, removeListener() {} },
        },
      };
    });

    await page.route('https://maps.googleapis.com/**', (route) => route.abort());
    await page.routeWebSocket(/ws:\/\/localhost:8092\/ws\/live/, () => {});
    await page.route('http://localhost:8080/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/auth/login') return route.fulfill({ json: { body: { token } } });
      if (path === '/api/auth/login-time') return route.fulfill({ json: { body: {} } });
      if (path === '/api/auth/modules') return route.fulfill({ json: { body: { DOP: [{ moduleId: 1, moduleName: 'DOP' }] } } });
      if (path === '/api/auth/modules/1/sub-modules') {
        return route.fulfill({
          json: {
            body: {
              DOP: [
                { subModuleParamName: 'Map', permissionLevel: 'READ' },
                { subModuleParamName: 'Fleet', permissionLevel: 'READ' },
              ],
            },
          },
        });
      }
      if (path === '/api/dop/fleet') {
        return route.fulfill({
          json: {
            body: {
              serverTime: now,
              receivedAt: now,
              vehicles,
              counts: countsFor(vehicles),
              alerts: { open: 0, critical: 0, unacknowledged: [] },
            },
          },
        });
      }
      if (path === '/api/dop/routes') return route.fulfill({ json: { body: [] } });
      if (path === '/api/map/tracking/handshake') return route.fulfill({ status: 404, json: {} });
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
    await expect.poll(() => page.evaluate(() => (window as unknown as { __fallbackMarkers: unknown[] }).__fallbackMarkers.length)).toBe(5);

    // Trigger click on the first fallback google.maps.Marker
    await page.evaluate(() => {
      (window as unknown as { __fallbackMarkers: Array<{ triggerClick: () => void }> }).__fallbackMarkers[0].triggerClick();
    });

    const detail = page.locator('app-vehicle-detail');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText(vehicles[0].regNo);
  });
});
