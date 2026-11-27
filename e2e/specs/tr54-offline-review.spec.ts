import { test, expect, Page } from '@playwright/test';

const MIN = 60_000;

async function demoLogin(page: Page, username: string) {
  await page.goto('/login');
  await page.locator('#user').fill(username);
  await page.locator('#pass').fill('1234');
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/(dashboard|control-room)/);
}

test.describe('TR-54: Offline Vehicle Reason (>15m) & 30-Minute Shift Review', () => {
  test('15-min threshold, multi-vehicle reasons, 30-min review due/submit, shift persistence & RBAC', async ({ page }) => {
    test.setTimeout(120_000);

    // Log in as CRO (Shift: WRITE) in isolated demo mode
    await demoLogin(page, 'cro');

    // 1. 30-minute review prompt becomes due when no review exists in the active shift
    const prompt = page.locator('[aria-label="30-minute vehicle status review due"]');
    await expect(prompt).toBeVisible({ timeout: 15_000 });
    await prompt.getByRole('button').first().click(); // BUG-25: the review prompt is a header button; the shift name is in its panel
    await expect(prompt).toContainText(/Morning|Afternoon|Night/);
    await prompt.getByRole('button', { name: 'Close review prompt' }).click();

    // 2. Navigate to Shift Register and verify multiple offline vehicles (> 15 min) appear as Undocumented
    await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Alerts & Incidents")').click();
    await page.locator('ui-tabs a[href="/alerts/shift-log"]').click();
    await expect(page).toHaveURL(/\/alerts\/shift-log/);

    const offlineCard = page.locator('ui-card[title="Vehicles offline > 15 minutes"]');
    await expect(offlineCard).toBeVisible();
    const offlineRows = offlineCard.locator('ul > li');
    await expect.poll(() => offlineRows.count(), { timeout: 15_000 }).toBeGreaterThanOrEqual(2);

    const firstRow = offlineRows.nth(0);
    const secondRow = offlineRows.nth(1);
    const firstReg = (await firstRow.locator('span.font-semibold').first().innerText()).trim();
    const secondReg = (await secondRow.locator('span.font-semibold').first().innerText()).trim();
    expect(firstReg).not.toBe(secondReg);

    // Undocumented vehicles must clearly indicate missing reason and disable blank submission
    await expect(firstRow).toContainText('Undocumented — reason required');
    await expect(secondRow).toContainText('Undocumented — reason required');
    const saveFirstBtn = firstRow.locator('button[type="submit"]');
    await expect(saveFirstBtn).toBeDisabled();

    // Record a reason ONLY on the first offline vehicle; second must remain Undocumented
    await firstRow.locator('select').selectOption('Network shadow / weak GSM');
    await firstRow.locator('input[type="text"]').fill('TR-54 test: dead zone at sorting yard');
    await expect(saveFirstBtn).toBeEnabled();
    await saveFirstBtn.click();

    await expect(firstRow).toContainText('Documented');
    await expect(firstRow).toContainText('Network shadow / weak GSM: TR-54 test: dead zone at sorting yard');
    await expect(secondRow).toContainText('Undocumented — reason required');

    // 3. Submit 30-minute status review & confirm prompt clears and entry persists with active shift
    const reviewSubmit = page.locator('ui-card[title="30-minute vehicle status review"] button[type="submit"]');
    await expect(reviewSubmit).toBeDisabled();
    await page.locator('#status-review-text').fill('TR-54 half-hour review: verified offline vehicles');
    await reviewSubmit.click();

    await expect(prompt).toBeHidden({ timeout: 10_000 });
    await expect(page.locator('ui-card[title="30-minute vehicle status review"]')).toContainText('Reviewed');

    // Filter log entries to 30-min reviews and Offline reasons
    const entriesSection = page.locator('section[aria-label="Log entries"]');
    await expect(entriesSection).toContainText('TR-54 half-hour review: verified offline vehicles');
    await expect(entriesSection).toContainText('TR-54 test: dead zone at sorting yard');

    // 4. Reload page -> verify offline reason and 30-minute status review history persist across reload
    await page.reload();
    await expect(offlineCard.locator('ul > li').filter({ hasText: firstReg })).toContainText('Documented');
    await expect(offlineCard.locator('ul > li').filter({ hasText: firstReg })).toContainText('TR-54 test: dead zone at sorting yard');
    await expect(entriesSection).toContainText('TR-54 half-hour review: verified offline vehicles');
    await expect(prompt).toBeHidden();

    // 5. Open Control Room detail drawer for the documented vehicle AND test 15-min threshold boundary via live clock
    await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Control Room")').click();
    await expect(page).toHaveURL(/\/control-room/);
    await page.locator('aside[aria-label="Vehicles"] input[type="search"]').fill(firstReg);
    await page.locator('app-vehicle-list button').filter({ hasText: firstReg }).first().click();

    const detailOffline = page.locator('app-vehicle-detail section[aria-label="Offline reason"]');
    await expect(detailOffline).toBeVisible();
    await expect(detailOffline).toContainText('Documented');
    await expect(detailOffline).toContainText('TR-54 test: dead zone at sorting yard');

    // Also verify second undocumented vehicle in Control Room requires reason
    await page.locator('app-vehicle-detail button[aria-label="Close vehicle details"]').click();
    await page.locator('aside[aria-label="Vehicles"] input[type="search"]').fill(secondReg);
    await page.locator('app-vehicle-list button').filter({ hasText: secondReg }).first().click();
    await expect(detailOffline).toContainText('Undocumented — reason required');

    // 6. RBAC: log out and log in as Viewer (Shift: READ only) -> sees history & documented/undocumented status, no write forms
    await page.evaluate(() => localStorage.removeItem('dop.token'));
    await demoLogin(page, 'viewer');
    await expect(prompt).toBeHidden();
    await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Alerts & Incidents")').click();
    await page.locator('ui-tabs a[href="/alerts/shift-log"]').click();
    await expect(offlineCard.locator('ul > li').filter({ hasText: firstReg })).toContainText('Documented');
    await expect(offlineCard.locator('form')).toHaveCount(0);
    await expect(page.locator('#status-review-text')).toHaveCount(0);
    await expect(entriesSection).toContainText('TR-54 half-hour review: verified offline vehicles');
  });

  test('crossing the 15-minute threshold triggers undocumented reason requirement', async ({ page }) => {
    const initialNow = Date.now();
    await page.clock.install({ time: initialNow });
    const fixedLastUpdate = initialNow - 10 * MIN;
    let crossedThreshold = false;

    const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const liveJwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
      sub: '101',
      userName: 'Live CRO',
      Roles: ['CONTROL_ROOM_OPERATOR'],
      exp: Math.floor(initialNow / 1000) + 3600,
    })}.sig`;

    await page.route('**/api/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/api/auth/modules')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: url.includes('sub-modules')
            ? JSON.stringify({ DOP: [{ subModuleParamName: 'Shift', permissionLevel: 'WRITE' }, { subModuleParamName: 'Map', permissionLevel: 'READ' }] })
            : JSON.stringify({ DOP: [{ moduleId: 1, moduleName: 'DOP' }] }),
        });
      }
      if (url.includes('/api/dop/shift-log')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            shift: 'Morning (06-14)',
            lastStatusReviewAt: initialNow,
            entries: [],
            handover: { incidents: 0, escalated: 0, alerts: 0, tickets: 0, devices: 0, urgent: [] },
          }),
        });
      }
      if (url.includes('/api/dop/fleet')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            serverTime: crossedThreshold ? initialNow + 6 * MIN : initialNow,
            receivedAt: crossedThreshold ? initialNow + 6 * MIN : initialNow,
            vehicles: [
              {
                id: '999',
                regNo: 'DL01TR0054',
                routeId: '1',
                routeName: 'Route 1',
                circle: 'Delhi',
                position: { lat: 28.6139, lng: 77.209 },
                heading: 0,
                speedKmph: 0,
                status: crossedThreshold ? 'offline' : 'halted',
                lastUpdate: fixedLastUpdate,
                tripId: '',
                nextStop: '',
                etaMin: null,
                delayMin: 0,
                driverName: 'Test Driver',
                driverPhone: null,
                driverLicence: 'DL-1',
                ownership: 'departmental',
                contractor: 'India Post',
                vehicleType: 'Mail Motor Van',
                deviceImei: '860000000000999',
                internalBatteryV: 4.0,
                mainBatteryV: 12.1,
                gpsFix: true,
                powerConnected: true,
                satellites: 9,
                gsmSignal: 20,
                firmware: 'V3.1.1',
                ignition: false,
                altitudeM: 210,
                operator: 'BSNL',
                hdop: 1.0,
                capacityKg: 2500,
                loadKg: null,
                offlineReason: null,
              },
            ],
            counts: {
              running: 0,
              idle: 0,
              halted: crossedThreshold ? 0 : 1,
              offline: crossedThreshold ? 1 : 0,
            },
            alerts: { open: 0, critical: 0, unacknowledged: [] },
          }),
        });
      }
      if (url.includes('/api/dop/routes') || url.includes('/api/dop/trips')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: url.includes('/trips') ? JSON.stringify({ rows: [], total: 0, page: 0, size: 1 }) : JSON.stringify([]),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.addInitScript((tok) => {
      localStorage.setItem('dop.token', tok);
    }, liveJwt);

    await page.goto('/control-room?vehicle=999');
    await expect(page.locator('app-vehicle-detail h2')).toContainText('DL01TR0054');
    // At 10 minutes silence, vehicle is NOT past the 15-minute threshold
    await expect(page.locator('app-vehicle-detail section[aria-label="Offline reason"]')).toHaveCount(0);

    // Advance 6 minutes (total 16 min silence) -> crosses 15-minute threshold
    crossedThreshold = true;
    await page.clock.fastForward(6 * MIN);
    await expect(page.locator('app-vehicle-detail section[aria-label="Offline reason"]')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('app-vehicle-detail section[aria-label="Offline reason"]')).toContainText('16 min');
    await expect(page.locator('app-vehicle-detail section[aria-label="Offline reason"]')).toContainText('Undocumented — reason required');
  });

  test('server clock sync prevents skewed browser clock from false offline or false review-due', async ({ page }) => {
    const serverNow = Date.now();
    // Skew browser clock +25 minutes ahead of server clock
    await page.clock.install({ time: serverNow + 25 * MIN });

    const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const liveJwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
      sub: '101',
      userName: 'Live CRO',
      Roles: ['CONTROL_ROOM_OPERATOR'],
      exp: Math.floor(serverNow / 1000) + 7200,
    })}.sig`;

    let lastStatusReviewAt: number | null = serverNow - 10 * MIN; // 10m ago on server, 35m ago on skewed browser clock

    await page.route('**/api/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/api/auth/modules')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: url.includes('sub-modules')
            ? JSON.stringify({ DOP: [{ subModuleParamName: 'Shift', permissionLevel: 'WRITE' }, { subModuleParamName: 'Map', permissionLevel: 'READ' }] })
            : JSON.stringify({ DOP: [{ moduleId: 1, moduleName: 'DOP' }] }),
        });
      }
      if (url.includes('/api/dop/shift-log')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            shift: 'Morning (06-14)',
            serverTime: serverNow,
            lastStatusReviewAt,
            entries: [
              // Yesterday's same-named Morning review in history must not clear current shift when server returns null
              {
                id: 'SL-YEST',
                at: serverNow - 24 * 60 * MIN,
                by: 'prev_op',
                kind: 'status-review',
                regNo: '',
                text: 'Yesterday Morning review',
                shift: 'Morning (06-14)',
              },
            ],
            handover: { incidents: 0, escalated: 0, alerts: 0, tickets: 0, devices: 0, urgent: [] },
          }),
        });
      }
      if (url.includes('/api/dop/fleet')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            serverTime: serverNow,
            receivedAt: serverNow,
            vehicles: [
              {
                id: '998',
                regNo: 'DL01TR9998',
                routeId: '1',
                routeName: 'Route 1',
                circle: 'Delhi',
                position: { lat: 28.6139, lng: 77.209 },
                heading: 0,
                speedKmph: 0,
                status: 'halted',
                lastUpdate: serverNow - 5 * MIN, // 5m ago on server, 30m ago on skewed browser clock
                tripId: '',
                nextStop: '',
                etaMin: null,
                delayMin: 0,
                driverName: 'Test Driver',
                driverPhone: null,
                driverLicence: 'DL-1',
                ownership: 'departmental',
                contractor: 'India Post',
                vehicleType: 'Mail Motor Van',
                deviceImei: '860000000000998',
                internalBatteryV: 4.0,
                mainBatteryV: 12.1,
                gpsFix: true,
                powerConnected: true,
                satellites: 9,
                gsmSignal: 20,
                firmware: 'V3.1.1',
                ignition: false,
                altitudeM: 210,
                operator: 'BSNL',
                hdop: 1.0,
                capacityKg: 2500,
                loadKg: null,
                offlineReason: null,
              },
            ],
            counts: { running: 0, idle: 0, halted: 1, offline: 0 },
            alerts: { open: 0, critical: 0, unacknowledged: [] },
          }),
        });
      }
      if (url.includes('/api/dop/routes') || url.includes('/api/dop/trips')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: url.includes('/trips') ? JSON.stringify({ rows: [], total: 0, page: 0, size: 1 }) : JSON.stringify([]),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.addInitScript((tok) => {
      localStorage.setItem('dop.token', tok);
    }, liveJwt);

    await page.goto('/control-room?vehicle=998');
    await expect(page.locator('app-vehicle-detail h2')).toContainText('DL01TR9998');
    await page.clock.fastForward(2000);

    // Despite +25m skewed browser clock, server clock sync keeps vehicle non-offline and review NOT due
    await expect(page.locator('app-vehicle-detail section[aria-label="Offline reason"]')).toHaveCount(0);
    await expect(page.locator('[aria-label="30-minute vehicle status review due"]')).toHaveCount(0);

    // When server returns lastStatusReviewAt: null (only yesterday's review in entries), prompt MUST become due
    lastStatusReviewAt = null;
    await page.goto('/alerts/shift-log');
    await expect(page.locator('[aria-label="30-minute vehicle status review due"]')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('ui-card[title="30-minute vehicle status review"]')).toContainText('Review due now');
  });
});
