import { test, expect, Page, Route } from '@playwright/test';
import { csvCell, toCsv } from '../../src/app/data/csv';

// Wave 3 (Alerts, Incidents, Shift Log & Contacts) frontend fixes. Mocked-API tests: they check the frontend against the API contract,
// they do NOT prove the real backend.
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const makeToken = (roles: string[]): string =>
  `${b64({ alg: 'none' })}.${b64({ sub: '42', userName: 'QA Live', Roles: roles, exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;

interface MockModule {
  moduleId: number; moduleName: string; modulePath: string;
  subModules: Array<{ subModuleParamName: string; subModulePath?: string; permissionLevel: 'READ' | 'WRITE' | 'DELETE' }>;
}
type Handler = (url: URL, method: string, route: Route) => Promise<boolean> | boolean;

async function session(page: Page, opts: { roles: string[]; modules?: MockModule[]; handler?: Handler; fleet?: () => unknown[] }): Promise<void> {
  const token = makeToken(opts.roles);
  await page.routeWebSocket(/ws:\/\/localhost:8092\/ws\/live/, () => {});
  await page.route('http://localhost:8080/api/**', async route => {
    const url = new URL(route.request().url());
    const m = route.request().method();
    const path = url.pathname;
    if (opts.handler && (await opts.handler(url, m, route))) return;
    if (path === '/api/auth/login') return route.fulfill({ json: { body: { token } } });
    if (path === '/api/auth/login-time' || path === '/api/auth/logout-time') return route.fulfill({ json: { body: {} } });
    if (path === '/api/auth/modules') {
      const sidebar = (opts.modules ?? []).map(({ moduleId, moduleName, modulePath }) => ({ moduleId, moduleName, modulePath }));
      return route.fulfill({ json: { body: sidebar.length ? { sidebar } : {} } });
    }
    const mod = path.match(/^\/api\/auth\/modules\/(\d+)$/);
    if (mod) return route.fulfill({ json: { body: { sidebar: opts.modules?.find(x => x.moduleId === Number(mod[1]))?.subModules ?? [] } } });
    if (path === '/api/map/tracking/handshake') return route.fulfill({ json: { body: { ticket: 'qa', expiresInSeconds: 60 } } });
    if (path === '/api/dop/scope') return route.fulfill({ json: { body: [] } });
    if (path === '/api/dop/fleet') {
      return route.fulfill({ json: { body: { vehicles: opts.fleet?.() ?? [], counts: { running: 0, idle: 0, halted: 0, offline: 0 }, alerts: { open: 0, critical: 0, unacknowledged: [] }, serverTime: Date.now() } } });
    }
    return route.fulfill({ json: { body: [] } });
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/dashboard/);
}

const NOW = Date.now();
const vehicle = (id: string, reg: string, extra: Record<string, unknown> = {}) => ({
  id, regNo: reg, routeId: 'R1', routeName: 'Delhi - Jaipur', circle: 'Delhi', position: null, heading: 0, speedKmph: 0, status: 'offline',
  lastUpdate: NOW - 30 * 60_000, tripId: '', nextStop: '', etaMin: null, delayMin: 0, driverName: 'Ravi', driverPhone: null, driverLicence: '',
  ownership: 'owned', contractor: '', vehicleType: 'Van', deviceImei: '1', internalBatteryV: 4, mainBatteryV: 12, gpsFix: false, powerConnected: true,
  satellites: 0, gsmSignal: 10, firmware: '1', ignition: false, altitudeM: null, ...extra,
});

// ================================================================ CSV formula injection
test.describe('Wave 3: CSV formula injection', () => {
  test('cells starting with = + - @ tab or CR (also after leading spaces) get an apostrophe; plain cells are untouched', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(csvCell('-2+3')).toBe("'-2+3");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('\tcmd')).toBe("'\tcmd");
    expect(csvCell('\rcmd')).toBe('"\'\rcmd"');
    expect(csvCell('  =HYPERLINK("x")')).toBe(`"'  =HYPERLINK(""x"")"`);
    expect(csvCell('plain text')).toBe('plain text');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell(null)).toBe('');
    expect(toCsv(['Entry'], [['=1+1'], ['ok']])).toBe("Entry\r\n'=1+1\r\nok");
  });
});

// ================================================================ IST formatting
test.describe('Wave 3: IST time formatting outside India', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('a breakdown reported at 08:30 UTC shows 14:00 (IST) even when the browser is in Los Angeles', async ({ page }) => {
    const reportedAt = Date.UTC(2026, 0, 15, 8, 30);
    await session(page, {
      roles: ['HQ_ADMIN'],
      handler: (url, m, route) => {
        if (url.pathname === '/api/dop/breakdowns' && m === 'GET') {
          route.fulfill({ json: { rows: [{ id: 'B1', vehicleId: 'V1', regNo: 'DL01 AB 1234', circle: 'Delhi', reason: 'Engine failure', status: 'reported', reportedBy: 'QA', reportedAt, actions: [] }], total: 1 } });
          return true;
        }
        if (url.pathname === '/api/dop/contacts' && m === 'GET') {
          route.fulfill({ json: { rows: [], total: 0, page: 1, size: 25, counts: { all: 0, driver: 0, contractor: 0, mms: 0, circle: 0, vendor: 0 } } });
          return true;
        }
        return false;
      },
    });
    await page.goto('/alerts/contacts');
    await page.locator('[aria-label="Section"] button', { hasText: /Breakdown/ }).click();
    const cell = page.locator('table tbody tr').first().locator('td').nth(5);
    await expect(cell).toContainText(/15 Jan,? 14:00/);
  });
});

// ================================================================ Contacts: errors and MMS reload
interface ContactsSrv { failBreakdowns: boolean; failMms: boolean; mmsGets: number; contacts: Record<string, unknown>[] }
function contactsHandler(srv: ContactsSrv): Handler {
  return (url, m, route) => {
    const p = url.pathname;
    if (p === '/api/dop/breakdowns' && m === 'GET') {
      if (srv.failBreakdowns) route.fulfill({ status: 500, json: { message: 'boom' } });
      else route.fulfill({ json: { rows: [], total: 0 } });
      return true;
    }
    if (p === '/api/dop/contacts' && m === 'GET') {
      const role = url.searchParams.get('role');
      if (role === 'mms') {
        srv.mmsGets++;
        if (srv.failMms) { route.fulfill({ status: 500, json: { message: 'boom' } }); return true; }
      }
      const rows = srv.contacts.filter(c => !role || role === 'all' || c['role'] === role);
      route.fulfill({ json: { rows, total: rows.length, page: 1, size: 25, counts: { all: srv.contacts.length, driver: 0, contractor: 0, mms: 0, circle: 0, vendor: 0 } } });
      return true;
    }
    if (p === '/api/dop/contacts' && m === 'POST') {
      const body = JSON.parse(route.request().postData() ?? '{}');
      const c = { id: 'C' + (srv.contacts.length + 100), phone: null, email: null, detail: '', editable: true, ...body };
      srv.contacts.unshift(c);
      route.fulfill({ json: c });
      return true;
    }
    return false;
  };
}

test.describe('Wave 3: Contacts shows load errors and reloads the MMS list', () => {
  test('a failed breakdown load shows an error with Try again (not "No breakdown dispatches"); Try again recovers', async ({ page }) => {
    const srv: ContactsSrv = { failBreakdowns: true, failMms: false, mmsGets: 0, contacts: [] };
    await session(page, { roles: ['HQ_ADMIN'], handler: contactsHandler(srv) });
    await page.goto('/alerts/contacts');
    await page.locator('[aria-label="Section"] button', { hasText: /Breakdown/ }).click();
    await expect(page.getByText('The breakdown dispatches could not be loaded')).toBeVisible();
    await expect(page.getByText('No breakdown dispatches')).toHaveCount(0);
    srv.failBreakdowns = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('No breakdown dispatches')).toBeVisible();
    await expect(page.getByText('The breakdown dispatches could not be loaded')).toHaveCount(0);
  });

  test('a failed MMS look-up shows a banner with Try again that clears once the server answers', async ({ page }) => {
    const srv: ContactsSrv = { failBreakdowns: false, failMms: true, mmsGets: 0, contacts: [] };
    await session(page, { roles: ['HQ_ADMIN'], handler: contactsHandler(srv) });
    await page.goto('/alerts/contacts');
    const banner = page.getByTestId('lookup-error');
    await expect(banner).toContainText('MMS in-charge list could not be loaded');
    srv.failMms = false;
    await banner.getByRole('button', { name: 'Try again' }).click();
    await expect(banner).toHaveCount(0);
  });

  test('adding a contact reloads the MMS fallback list', async ({ page }) => {
    const srv: ContactsSrv = { failBreakdowns: false, failMms: false, mmsGets: 0, contacts: [] };
    await session(page, { roles: ['HQ_ADMIN'], handler: contactsHandler(srv) });
    await page.goto('/alerts/contacts');
    await expect.poll(() => srv.mmsGets).toBeGreaterThan(0);
    const before = srv.mmsGets;
    await page.getByRole('button', { name: 'Add contact' }).click();
    await page.locator('#c-name').fill('QA MMS In-charge');
    await page.locator('#c-phone').fill('+91 98100 55555');
    await page.locator('#c-circle').fill('Kerala');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await expect(page.getByText('Contact added').first()).toBeVisible();
    await expect.poll(() => srv.mmsGets).toBeGreaterThan(before);
  });
});

// ================================================================ Shift log: live offline reasons, error badge, handover counts
interface ShiftSrv { vehicles: Record<string, unknown>[]; shiftFail: boolean; shiftGets: number; incidents: number }
function shiftHandler(srv: ShiftSrv): Handler {
  return (url, m, route) => {
    if (url.pathname !== '/api/dop/shift-log') return false;
    if (m === 'POST') {
      const body = JSON.parse(route.request().postData() ?? '{}');
      const at = Date.now();
      const entry = { id: 'L' + at, kind: body.kind, regNo: body.regNo, text: body.text, by: 'QA', at, shift: 'Morning', reasonCategory: body.reasonCategory };
      const v = srv.vehicles.find(x => x['regNo'] === body.regNo);
      if (v && body.kind === 'offline-reason') v['offlineReason'] = { category: body.reasonCategory, text: body.text, by: 'QA', at };
      route.fulfill({ json: entry });
      return true;
    }
    srv.shiftGets++;
    if (srv.shiftFail) { route.fulfill({ status: 500, json: { message: 'boom' } }); return true; }
    route.fulfill({ json: { shift: 'Morning', serverTime: Date.now(), entries: [], lastStatusReviewAt: Date.now(), handover: { incidents: srv.incidents, escalated: 0, alerts: 1, tickets: 0, devices: 0, urgent: [] } } });
    return true;
  };
}

test.describe('Wave 3: Shift log (TR-54, TR-57)', () => {
  test('saving an offline reason updates the row at once and a newly offline vehicle appears live', async ({ page }) => {
    const srv: ShiftSrv = { vehicles: [vehicle('V1', 'DL01AA1111')], shiftFail: false, shiftGets: 0, incidents: 2 };
    await session(page, { roles: ['HQ_ADMIN'], handler: shiftHandler(srv), fleet: () => srv.vehicles });
    await page.goto('/alerts/shift-log');
    const row = (reg: string) => page.locator('ui-card[title="Vehicles offline > 15 minutes"] li', { hasText: reg });
    await expect(row('DL01AA1111')).toContainText('Undocumented — reason required');

    srv.vehicles.push(vehicle('V2', 'DL01BB2222')); // goes offline while the page is open; the post-save fleet refresh must show it
    await row('DL01AA1111').getByLabel('Offline reason for DL01AA1111').fill('QA dead zone at sorting yard');
    await row('DL01AA1111').getByRole('button', { name: 'Save reason' }).click();

    await expect(row('DL01AA1111')).toContainText('Documented');
    await expect(row('DL01AA1111')).toContainText('QA dead zone at sorting yard');
    await expect(row('DL01BB2222')).toContainText('Undocumented — reason required');
  });

  test('a failed review-status load is shown with Retry instead of silently hiding the prompt', async ({ page }) => {
    const srv: ShiftSrv = { vehicles: [], shiftFail: true, shiftGets: 0, incidents: 2 };
    await session(page, { roles: ['HQ_ADMIN'], handler: shiftHandler(srv) });
    await page.goto('/alerts/shift-log');
    await expect(page.getByText('Review status could not be loaded')).toBeVisible();
    srv.shiftFail = false;
    await page.getByRole('button', { name: 'Retry', exact: true }).first().click();
    await expect(page.getByText('Review status could not be loaded')).toHaveCount(0);
  });

  test('opening the hand-over dialog re-reads the shift so its counts match the server', async ({ page }) => {
    const srv: ShiftSrv = { vehicles: [], shiftFail: false, shiftGets: 0, incidents: 2 };
    await session(page, { roles: ['HQ_ADMIN'], handler: shiftHandler(srv) });
    await page.goto('/alerts/shift-log');
    const open = page.getByRole('button', { name: /^Hand over the .* shift$/ });
    await expect(open).toBeVisible();
    const before = srv.shiftGets;
    srv.incidents = 7; // changed on the server since the page loaded
    await open.click();
    await expect.poll(() => srv.shiftGets).toBeGreaterThan(before);
    await expect(page.getByText(/7 open incidents/)).toBeVisible();
  });
});

// ================================================================ Alerts: chunked bulk ack, poll, RBAC
const alertRow = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `a-${i}`, vehicleId: `v-${i}`, regNo: `DL01AB${1000 + i}`, type: 'POWER_CUT', severity: 'critical', raisedAt: NOW - 60_000, ackDeadline: NOW + 240_000,
  acknowledgedAt: null, routeName: null, driverName: null, driverPhone: null, ...extra,
});
interface AlertSrv { n: number; alertGets: number; ackIds: string[]; inflight: number; maxInflight: number; failId: string }
function alertsHandler(srv: AlertSrv): Handler {
  return async (url, m, route) => {
    if (url.pathname === '/api/dop/alerts' && m === 'GET') {
      srv.alertGets++;
      const rows = Array.from({ length: srv.n }, (_, i) => alertRow(i + 1));
      await route.fulfill({ json: { rows, total: rows.length, page: 0, size: 1000, counts: { open: rows.length, critical: rows.length, ackLate: 0, acknowledgedToday: 0 } } });
      return true;
    }
    const ack = url.pathname.match(/^\/api\/dop\/alerts\/([^/]+)\/ack$/);
    if (ack && m === 'POST') {
      srv.ackIds.push(ack[1]);
      srv.inflight++;
      srv.maxInflight = Math.max(srv.maxInflight, srv.inflight);
      await new Promise(r => setTimeout(r, 120));
      srv.inflight--;
      if (ack[1] === srv.failId) await route.fulfill({ status: 500, json: { message: 'boom' } });
      else await route.fulfill({ json: {} });
      return true;
    }
    return false;
  };
}

test.describe('Wave 3: Alerts queue', () => {
  test('bulk acknowledge sends at most 5 requests at a time, finishes the rest after a failure and reports the partial result; null route/driver/phone render', async ({ page }) => {
    const srv: AlertSrv = { n: 12, alertGets: 0, ackIds: [], inflight: 0, maxInflight: 0, failId: 'a-7' };
    await session(page, { roles: ['HQ_ADMIN'], handler: alertsHandler(srv) });
    await page.goto('/alerts');
    await expect(page.getByText('DL01AB1001')).toBeVisible();
    await expect(page.getByText('Route not on file').first()).toBeVisible();   // null routeName / driverName / driverPhone are handled
    await expect(page.getByText('No phone on file').first()).toBeVisible();
    await page.getByLabel('Select all open alerts').check();
    await expect(page.getByText('12 selected')).toBeVisible();
    await page.getByRole('button', { name: 'Acknowledge selected' }).click();
    await expect(page.getByText('11 acknowledged, 1 failed').first()).toBeVisible();
    expect(srv.ackIds).toHaveLength(12);                // one failure did not stop the other 11
    expect(srv.maxInflight).toBeLessThanOrEqual(5);
    expect(srv.maxInflight).toBeGreaterThan(1);         // and it really ran in parallel batches, not one by one
  });

  test('the queue never re-reads by itself (idle or tab visibility); Refresh does', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __hid: boolean }).__hid = false;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => (window as unknown as { __hid: boolean }).__hid });
    });
    await page.clock.install();
    const srv: AlertSrv = { n: 2, alertGets: 0, ackIds: [], inflight: 0, maxInflight: 0, failId: '' };
    await session(page, { roles: ['HQ_ADMIN'], handler: alertsHandler(srv) });
    await page.goto('/alerts');
    await expect(page.getByText('DL01AB1001')).toBeVisible();
    const first = srv.alertGets;
    await page.clock.fastForward(5 * 60_000);
    await page.waitForTimeout(300);
    expect(srv.alertGets).toBe(first); // no 60 s background poll any more

    await page.evaluate(() => { (window as unknown as { __hid: boolean }).__hid = true; document.dispatchEvent(new Event('visibilitychange')); });
    await page.evaluate(() => { (window as unknown as { __hid: boolean }).__hid = false; document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(300);
    expect(srv.alertGets).toBe(first); // coming back to the tab does not refetch

    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect.poll(() => srv.alertGets).toBeGreaterThan(first);
  });
});

test.describe('Wave 3: alert actions follow Alert WRITE, not Fleet or Shift WRITE', () => {
  const modules = (alertLevel: 'READ' | 'WRITE'): MockModule[] => [
    { moduleId: 1, moduleName: 'Dashboard', modulePath: 'dop-dashboard', subModules: [{ subModuleParamName: 'Dashboard', permissionLevel: 'READ' }] },
    { moduleId: 2, moduleName: 'Incidents', modulePath: 'dop-incidents', subModules: [{ subModuleParamName: 'Alert', permissionLevel: alertLevel }] },
    { moduleId: 3, moduleName: 'Trips', modulePath: 'dop-trips', subModules: [{ subModuleParamName: 'Fleet', permissionLevel: 'WRITE' }] },
    { moduleId: 4, moduleName: 'ShiftLog', modulePath: 'shift-log', subModules: [{ subModuleParamName: 'Shift', permissionLevel: 'WRITE' }] },
  ];
  const srv = (): AlertSrv => ({ n: 2, alertGets: 0, ackIds: [], inflight: 0, maxInflight: 0, failId: '' });

  test('Fleet WRITE + Shift WRITE but Alert READ: no Acknowledge, select or Open-an-incident controls', async ({ page }) => {
    await session(page, { roles: ['OPERATOR'], modules: modules('READ'), handler: alertsHandler(srv()) });
    await page.goto('/alerts');
    await expect(page.getByText('DL01AB1001')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Acknowledge', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Select all open alerts')).toHaveCount(0);
    await expect(page.locator('a[title="Open an incident"]')).toHaveCount(0);
  });

  test('Alert WRITE: the same controls are shown', async ({ page }) => {
    await session(page, { roles: ['OPERATOR'], modules: modules('WRITE'), handler: alertsHandler(srv()) });
    await page.goto('/alerts');
    await expect(page.getByText('DL01AB1001')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Acknowledge', exact: true }).first()).toBeVisible();
    await expect(page.getByLabel('Select all open alerts')).toBeVisible();
    await expect(page.locator('a[title="Open an incident"]').first()).toBeVisible();
  });
});
