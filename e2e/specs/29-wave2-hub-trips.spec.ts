import { test, expect, Page } from '@playwright/test';

// Wave 2 (Hub & Trips): replay noTelemetry / null coordinates, hub board refresh + offline + at-hub + unclosedOverdue,
// trips it2TripRef / PUT edit / IST default date / new scheduled trip visible, routes UTC label + radius edit + no Delhi/120 defaults.
// MOCKED-API (same pattern as spec 28): a live (non-demo) session against http://localhost:8080.
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA Live', Roles: ['HQ_ADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;

type Handler = (req: { method: string; path: string; search: URLSearchParams; body: any }) => unknown | undefined;
interface Api { calls: { method: string; path: string; search: string; body: any }[]; errors: string[] }

const fleet = { serverTime: Date.now(), vehicles: [{ id: '9', regNo: 'KA01QA0001', deviceImei: '863917000000009', circle: 'Karnataka', routeId: '5', routeName: 'QA Route', status: 'running', position: null, heading: 0, speedKmph: 0, lastUpdate: Date.now(), tripId: '', nextStop: '', etaMin: null, delayMin: 0, driverName: 'QA', driverPhone: null }], counts: { running: 1, idle: 0, halted: 0, offline: 0 }, alerts: { open: 0, critical: 0, unacknowledged: [] } };
const counts = { ongoing: 1, completedToday: 0, completed: 0, scheduled: 0, late: 0, deviating: 0, onTimePct: null };
const stop = (name: string, o: object = {}) => ({ name, scheduledArrival: null, scheduledDeparture: null, arrivedAt: null, departedAt: null, expectedArrival: null, expectedDeparture: null, ...o });
const trip = (id: string, o: object = {}) => ({ id, vehicleId: '9', regNo: 'KA01QA0001', routeId: '5', routeName: 'QA Route', from: 'Bengaluru', to: 'Mysuru', state: 'running', delayMin: 0, distanceKm: 140, deviationKm: null, loadKg: null, capacityKg: 2000, driverName: 'QA', stops: [stop('Bengaluru', { departedAt: Date.now() - 3_600_000 }), stop('Mysuru')], ...o });
const emptyTrack = (id: string, o: object = {}) => ({ tripId: id, points: [], events: [], plannedPath: [], distanceKm: 0, maxSpeedKmph: 0, avgSpeedKmph: 0, movingMin: 0, haltMin: 0, ...o });

async function live(page: Page, handler: Handler): Promise<Api> {
  const api: Api = { calls: [], errors: [] };
  page.on('pageerror', e => api.errors.push(e.message));
  await page.addInitScript(() => { try { localStorage.setItem('dop.alertPopupMode', 'off'); } catch { /* ignore */ } });
  await page.routeWebSocket(/ws:\/\/localhost:8092\/ws\/live/, () => {});
  await page.route('http://localhost:8080/**', route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api/, '');
    let body: any = null;
    try { body = req.postDataJSON(); } catch { /* no body */ }
    api.calls.push({ method: req.method(), path, search: url.search, body });
    if (path === '/auth/login') return route.fulfill({ json: { token } });
    const custom = handler({ method: req.method(), path, search: url.searchParams, body });
    if (custom !== undefined) return route.fulfill({ json: custom as object });
    if (path === '/dop/fleet') return route.fulfill({ json: { ...fleet, serverTime: Date.now() } });
    if (path === '/dop/scope' || path.startsWith('/site')) return route.fulfill({ json: [] });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/dashboard/);
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  return api;
}
const hits = (api: Api, method: string, path: string) => api.calls.filter(c => c.method === method && c.path === path);

// ---------------------------------------------------------------------------------------------------------------- Replay
test.describe('replay', () => {
  test('noTelemetry says so; an unstarted trip still says it has not started', async ({ page }) => {
    const api = await live(page, ({ path }) => {
      if (path === '/dop/trips/77') return trip('77');
      if (path === '/dop/trips/77/track') return emptyTrack('77', { noTelemetry: true });
      if (path === '/dop/trips/78') return trip('78', { state: 'scheduled' });
      if (path === '/dop/trips/78/track') return emptyTrack('78');
      return undefined;
    });
    await page.goto('/trips/replay/77');
    await expect(page.getByText('No GPS telemetry available for this trip')).toBeVisible();
    await expect(page.getByText('This trip has not started')).toHaveCount(0);

    await page.goto('/trips/replay/78');
    await expect(page.getByText('This trip has not started')).toBeVisible();
    await expect(page.getByText('No GPS telemetry available for this trip')).toHaveCount(0);
    expect(api.errors).toEqual([]);
  });

  test('events with null coordinates are listed (not plotted) and nothing crashes', async ({ page }) => {
    const t0 = Date.now() - 3_600_000;
    const points = [0, 1, 2, 3].map(i => ({ t: t0 + i * 600_000, lat: 12.9 + i * 0.05, lng: 77.5 + i * 0.05, speedKmph: 40, heading: 90 }));
    const ev = (id: string, type: string, o: object) => ({ id, type, start: t0 + 900_000, end: t0 + 900_000, lat: null, lng: null, title: id, detail: 'detail', severity: 'warning', ...o });
    const api = await live(page, ({ path }) => {
      if (path === '/dop/trips/79') return trip('79');
      if (path === '/dop/trips/79/track') return emptyTrack('79', { points, plannedPath: points.map(p => ({ lat: p.lat, lng: p.lng })), distanceKm: 20, events: [ev('Halt without fix', 'halt', {}), ev('Alert without fix', 'alert', {}), ev('Stop with fix', 'stop', { lat: 12.95, lng: 77.55 })] });
      return undefined;
    });
    await page.goto('/trips/replay/79');
    await expect(page.getByText('Halt without fix')).toBeVisible();
    await expect(page.getByText('Alert without fix')).toBeVisible();
    await expect(page.getByText('position not recorded')).toHaveCount(2);
    // selecting an event with no position seeks the playhead but must not throw
    await page.getByText('Halt without fix').click();
    await expect(page.getByText('recorded over-speed alerts', { exact: false }).or(page.getByText('Over-speed events are the over-speed alerts recorded'))).toBeVisible();
    expect(api.errors).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------------------ Hub board
test.describe('hub board', () => {
  const row = (key: string, o: object) => ({ key, kind: 'arrival', state: 'en-route', vehicleId: '9', regNo: key, routeName: 'QA Route', other: 'Mysuru', scheduledAt: null, expectedAt: Date.now() + 600_000, actual: false, delayMin: 0, driverName: 'QA', vehicleStatus: 'running', ...o });
  const board = () => ({
    hubs: ['Bengaluru'], hub: 'Bengaluru',
    arrivals: [row('KA-AT-HUB', { state: 'at-hub', expectedAt: Date.now() - 60_000 }), row('KA-OFFLINE', { vehicleStatus: 'offline' }), row('KA-UNCLOSED', { unclosedOverdue: true, expectedAt: Date.now() - 3_600_000 }), row('KA-OK', { unclosedOverdue: false })],
    departures: [],
    counts: { arrivingSoon: 2, atHub: 1, late: 1, arrivedToday: 0, departedToday: 0 },
  });

  test('at-hub group, Device offline, Not closed from the server flag, scheduledAt null', async ({ page }) => {
    const api = await live(page, ({ path }) => (path === '/dop/hubs/board' ? board() : undefined));
    await page.goto('/trips');
    await expect(page.getByRole('columnheader', { name: /At the hub now/ })).toBeVisible();
    await expect(page.getByText('Device offline')).toHaveCount(1);
    await expect(page.getByText('Not closed')).toHaveCount(1); // only KA-UNCLOSED; KA-OK has the flag false
    await expect(page.locator('tr', { hasText: 'KA-UNCLOSED' }).getByText('Not closed')).toBeVisible();
    await expect(page.getByText('Plan –').first()).toBeVisible();
    await expect(page.getByText('updates when you open it or press Refresh')).toBeVisible();
    await expect(page.getByText('refreshes by itself')).toHaveCount(0);
    expect(api.errors).toEqual([]);
  });

  test('no background or tab-switch requests; tab switches reuse the cache and Refresh hits the server', async ({ page }) => {
    const api = await live(page, ({ path }) => (path === '/dop/hubs/board' ? board() : path === '/dop/routes' ? [] : undefined));
    await page.clock.install();
    await page.goto('/trips');
    await expect(page.getByRole('columnheader', { name: /At the hub now/ })).toBeVisible();
    const boardGets = () => hits(api, 'GET', '/dop/hubs/board').length;
    expect(boardGets()).toBe(1);

    // Switching to another Hub & Trips tab and back within the cache window does not refetch the board.
    await page.locator('a[href="/trips/routes"]').first().click();
    await expect(page).toHaveURL(/\/trips\/routes/);
    await page.locator('a[href="/trips"]').first().click();
    await expect(page.getByRole('columnheader', { name: /At the hub now/ })).toBeVisible();
    expect(boardGets()).toBe(1);

    // Idle for 10 minutes, and the browser tab going hidden then visible: nothing fires on its own.
    const total = api.calls.length;
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.clock.runFor(5 * 60_000);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.clock.runFor(5 * 60_000);
    await page.waitForTimeout(300);
    expect(api.calls.length).toBe(total);

    // Explicit Refresh always asks the server.
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect.poll(boardGets).toBe(2);
  });
});

// ------------------------------------------------------------------------------------------------------------ Trips list
test.describe('trips list', () => {
  test.use({ viewport: { width: 1920, height: 1080 } }); // the Action column is far right; AG Grid only renders visible columns
  const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  function tripsApi(state: { created: boolean }): Handler {
    return ({ method, path, search, body }) => {
      if (path === '/dop/routes') return [{ id: '5', name: 'QA Route', color: '#c00', circle: 'Karnataka', kind: 'MMS', distanceKm: 140, avgSpeedKmph: 40, haltMin: 10, stops: [] }];
      if (path === '/dop/trips' && method === 'POST') { state.created = true; return trip('new-1', { state: 'scheduled', regNo: 'KA01NEW0001', it2TripRef: body?.it2TripRef ?? null }); }
      if (path === '/dop/trips/21' && method === 'PUT') return trip('21', { ...body, it2TripRef: body.it2TripRef });
      if (path === '/dop/trips') {
        const tab = search.get('state');
        if (search.get('q')) return { rows: [], total: 0, page: 0, size: 25, counts };
        if (tab === 'scheduled') return { rows: state.created ? [trip('new-1', { state: 'scheduled', regNo: 'KA01NEW0001' })] : [], total: state.created ? 1 : 0, page: 0, size: 25, counts: { ...counts, scheduled: state.created ? 1 : 0 } };
        return { rows: [trip('21', { it2TripRef: 'IT2-ABC-1', loadKg: 800, unclosedOverdue: true }), trip('22', { regNo: 'KA01QA0002', unclosedOverdue: false, stops: [stop('Bengaluru', { departedAt: 1 }), stop('Mysuru', { scheduledArrival: 1, expectedArrival: 1 })] })], total: 2, page: 0, size: 25, counts };
      }
      return undefined;
    };
  }

  test('shows it2TripRef and the server Not-closed flag; edit sends PUT /dop/trips/{id}; KPI states the fixed limits', async ({ page }) => {
    const api = await live(page, tripsApi({ created: false }));
    await page.goto('/trips/list');
    await expect(page.getByText('IT2 IT2-ABC-1')).toBeVisible();
    // trip 22 is long past its ETA by its times, but the server flag is false: no pill. Trip 21 has the flag: one pill.
    await expect(page.getByText('Not closed')).toHaveCount(1);
    await expect(page.getByText('Running 30+ min late')).toBeVisible();

    await page.locator('#trip-q').fill('IT2-ABC');
    await expect.poll(() => api.calls.some(c => c.path === '/dop/trips' && c.search.includes('q=IT2-ABC'))).toBe(true);
    await page.locator('#trip-q').fill('');

    await page.locator('[data-trip-action="edit"]').first().click();
    await page.locator('#e-load').fill('1500');
    await page.locator('#e-ref').fill('IT2-NEW-9');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => hits(api, 'PUT', '/dop/trips/21').length).toBe(1);
    expect(hits(api, 'PUT', '/dop/trips/21')[0].body).toEqual({ loadKg: 1500, it2TripRef: 'IT2-NEW-9' });
    expect(api.errors).toEqual([]);
  });

  test('new trip: date defaults to today in IST; a scheduled trip appears at once even if a filter was active', async ({ page }) => {
    const api = await live(page, tripsApi({ created: false }));
    await page.goto('/trips/list');
    await page.locator('#trip-q').fill('zzz'); // a leftover search would hide the new trip
    await expect(page.getByText('No trips to show')).toBeVisible();

    await page.getByRole('button', { name: 'New trip' }).click();
    await expect(page.locator('#t-date')).toHaveValue(istToday());
    await page.locator('#t-ref').fill('IT2-FUT-1');
    await page.getByRole('button', { name: 'Schedule trip' }).click();

    await expect(page.getByText('KA01NEW0001')).toBeVisible();
    await expect(page.locator('#trip-q')).toHaveValue('');
    expect(hits(api, 'POST', '/dop/trips')[0].body).toMatchObject({ vehicleId: '9', routeId: '5', startNow: false, it2TripRef: 'IT2-FUT-1' });
  });
});

// ----------------------------------------------------------------------------------------------------------- Routes setup
test.describe('routes setup', () => {
  const route = { id: '5', name: 'Mysuru Mail', color: '#c00', circle: 'Karnataka', kind: 'MMS', distanceKm: null, avgSpeedKmph: null, haltMin: null, stops: [
    { geofenceId: '11', name: 'Bengaluru HPO', lat: 12.97, lng: 77.59, radiusM: 200, plannedArrival: '19:30', plannedDeparture: '19:45', day: 1 },
    { geofenceId: '12', name: 'Mysuru HPO', lat: 12.3, lng: 76.65, radiusM: null, plannedArrival: null, plannedDeparture: null, day: 1 },
  ] };
  const handler: Handler = ({ path }) => {
    if (path === '/dop/routes') return [route];
    if (path === '/dop/analytics/zones') return { now: Date.now(), zones: [], vehicles: [], events: [], skipped: [], touchpoints: [] };
    if (path === '/dop/routes/5/settings') return { message: 'ok' };
    return undefined;
  };

  test('UTC label, dashes for null, radius edit 50-5000 m, no Delhi / 250 / 120 defaults', async ({ page }) => {
    const api = await live(page, handler);
    await page.goto('/trips/routes');
    await expect(page.getByText('Karnataka · –')).toBeVisible(); // distance null: a dash, not "null km"
    await expect(page.getByText('19:30 / 19:45 UTC')).toBeVisible();
    await expect(page.getByText('Timetable times are in UTC')).toBeVisible();

    await page.getByRole('button', { name: 'Geofence radius' }).click();
    const first = page.locator('#rad-0');
    const second = page.locator('#rad-1');
    await expect(first).toHaveValue('200');
    await expect(second).toHaveValue(''); // null radius: empty, not 150 or 200
    await first.fill('20');
    await page.getByRole('button', { name: 'Save radius' }).click();
    // below 50 m: the browser's own min/max validation stops the submit, nothing is sent
    expect(await first.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
    expect(hits(api, 'PUT', '/dop/routes/5/settings')).toHaveLength(0);
    await first.fill('6000');
    await page.getByRole('button', { name: 'Save radius' }).click();
    expect(await first.evaluate((el: HTMLInputElement) => el.validity.rangeOverflow)).toBe(true);
    expect(hits(api, 'PUT', '/dop/routes/5/settings')).toHaveLength(0);

    await first.fill('350');
    await page.getByRole('button', { name: 'Save radius' }).click();
    await expect.poll(() => hits(api, 'PUT', '/dop/routes/5/settings').length).toBe(1);
    expect(hits(api, 'PUT', '/dop/routes/5/settings')[0].body).toMatchObject({ routeId: '5', stopRadii: { '11': 350 } });

    await page.getByRole('button', { name: 'New route' }).click();
    await expect(page.locator('#r-dist')).toHaveValue('');
    const drawer = page.locator('aside[role="dialog"]').last();
    await expect(drawer).not.toContainText('Delhi');
    expect(api.errors).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------- 1366x768 density / alignment
test.describe('layout at 1366x768', () => {
  test.use({ viewport: { width: 1366, height: 768 } });
  const now = Date.now();
  const hrow = (key: string, kind: string, state: string, o: object = {}) => ({
    key, kind, state, vehicleId: '9', regNo: key, driverName: 'Rajkumar Singh Chauhan', routeName: 'Delhi - Ambala - Chandigarh - Parwanoo (AIRTN)',
    other: 'MMS Kashmere Gate Depot, New Delhi - 110006 (Install: 04.12.2026 14:00)', scheduledAt: now - 3_600_000, expectedAt: now - 3_000_000, actual: true, delayMin: 10, vehicleStatus: 'running', ...o,
  });
  const board = {
    hubs: ['Delhi Kashmere Gate Hub'], hub: 'Delhi Kashmere Gate Hub',
    arrivals: [hrow('HR55AP1522', 'arrival', 'arrived', { vehicleStatus: 'offline' }), hrow('HR55AX7262', 'arrival', 'arrived')],
    departures: [hrow('HR55AP1522', 'departure', 'departed'), hrow('HR55AX7262', 'departure', 'departed', { other: 'Delhi Kashmere Gate Hub' })],
    counts: { arrivingSoon: 0, atHub: 0, late: 0, arrivedToday: 2, departedToday: 2 },
  };
  const handler: Handler = ({ path }) => {
    if (path === '/dop/hubs/board') return board;
    if (path === '/dop/routes') return [{ id: '5', name: 'Delhi - Ambala - Chandigarh - Parwanoo (AIRTN)', color: '#c00', circle: 'Delhi', kind: 'MMS', distanceKm: 300, avgSpeedKmph: 40, haltMin: 10, stops: [] }];
    if (path === '/dop/trips') return { rows: [trip('21', { regNo: 'HR55AP1522', routeName: board.arrivals[0].routeName, driverName: 'Rajkumar Singh Chauhan', state: 'scheduled' })], total: 1, page: 0, size: 25, counts };
    return undefined;
  };
  const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  test('Arrived and Left headers share one baseline; no page overflow on any tab', async ({ page }) => {
    const api = await live(page, handler);
    await page.goto('/trips');
    const arrived = page.getByRole('columnheader', { name: /^Arrived \(/ });
    const left = page.getByRole('columnheader', { name: /^Left \(/ });
    await expect(arrived).toBeVisible();
    await expect(left).toBeVisible();
    const [a, l] = [await arrived.boundingBox(), await left.boundingBox()];
    expect(Math.abs(a!.y - l!.y)).toBeLessThanOrEqual(2);
    for (const url of ['/trips', '/trips/list', '/trips/routes', '/trips/available']) {
      await page.goto(url);
      await page.waitForTimeout(400);
      expect(await noOverflow(page), url).toBe(true);
    }
    expect(api.errors).toEqual([]);
  });

  test('dark mode: Hub Board, Trips, Routes, Available and Replay stay inside the viewport with no errors', async ({ page }) => {
    const consoleErrors: string[] = [];
    // The mock answers unknown endpoints with 404, which the browser logs as a resource error; only real script errors count.
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
    const api = await live(page, ({ path, method }) => {
      if (path === '/dop/trips/77') return trip('77');
      if (path === '/dop/trips/77/track') return emptyTrack('77', { noTelemetry: true });
      return handler({ path, method, search: new URLSearchParams(), body: null });
    });
    await page.locator('header button[aria-label="Switch to dark mode"]').click();
    for (const url of ['/trips', '/trips/list', '/trips/routes', '/trips/available', '/trips/replay/77']) {
      await page.goto(url);
      await page.waitForTimeout(400);
      expect(await page.evaluate(() => document.documentElement.dataset['theme']), url).toBe('dark');
      expect(await noOverflow(page), url).toBe(true);
    }
    expect(api.errors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('trips table action buttons are inside the viewport', async ({ page }) => {
    await live(page, handler);
    await page.goto('/trips/list');
    await page.getByRole('tab', { name: /Scheduled/ }).click().catch(() => page.getByText('Scheduled').first().click());
    const start = page.locator('[data-trip-action="start"]').first();
    await expect(start).toBeVisible();
    const box = (await start.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(1366);
    expect(box.x).toBeGreaterThanOrEqual(0);
  });
});
