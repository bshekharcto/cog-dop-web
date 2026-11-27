import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// TR-57 browser audit (2026-11-26): scheduled reports, Run & send, Recent runs, and the shift hand-over summary tiles
// ("Vehicles on trip", "Delays > 30 min"). DEMO tests use the offline demo store. MOCKED-API tests use a non-demo login with an in-memory fake
// of /dop/reports/schedules, /dop/reports/runs and /dop/shift-log: they check the FRONTEND against the API contract and do NOT prove the real
// backend, the real numbers or that an e-mail is sent (BLK-01). Already covered elsewhere and not repeated: schedule create/delete errors (spec 04),
// remove confirmation (spec 08), schedule write RBAC (spec 02 test 7), the two tiles with server numbers (spec 18), shift hand-over confirmation (spec 08).
// A test marked test.fail() documents a CONFIRMED finding (reports as an expected failure while it is open).
const SHOT = 'qa-evidence/tr57-';
const acct = (u: string) => DEMO_ACCOUNTS.find(a => a.username === u)!;

async function demo(page: Page, user: string, path: string) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
  await page.addInitScript(() => { try { localStorage.setItem('dop.alertPopupMode', 'off'); } catch { /* ignore */ } });
  await loginAs(page, acct(user));
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  await page.goto(path);
  await page.locator('main').waitFor();
  return errors;
}
const sched = (page: Page) => page.locator('ui-card:has-text("Scheduled reports") table tbody tr, ui-card:has(table):has(th:has-text("Send to")) table tbody tr');
const runsCard = (page: Page) => page.locator('ui-card', { hasText: 'Recent scheduled runs' });

// ================================================================ DEMO: schedules
test.describe('TR-57 scheduled reports (demo)', () => {
  test('the form offers Daily, Weekly and Monthly and rejects a missing or malformed e-mail with a clear reason', async ({ page }) => {
    const errors = await demo(page, 'demo', '/reports/schedules');
    await expect(page.locator('#sched-to')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add schedule' })).toBeDisabled();
    await page.locator('button[aria-label="How often"]').click();
    const freq = (await page.locator('.cdk-overlay-pane [role="option"]').allInnerTexts()).map(t => t.trim());
    expect(freq).toEqual(['Every day', 'Every Monday', 'First day of the month']);   // UI wording: weekly = Monday, monthly = the 1st (backend semantics not verified)
    await page.keyboard.press('Escape');
    await page.locator('#sched-to').fill('not-an-email');
    await expect(page.getByText('"not-an-email" is not a valid e-mail address')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add schedule' })).toBeDisabled();
    await page.locator('#sched-to').fill('a@example.in, b@example.in');
    await expect(page.getByRole('button', { name: 'Add schedule' })).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test('a weekly schedule is added, listed with its frequency, time and recipients, and survives a reload', async ({ page }) => {
    await demo(page, 'demo', '/reports/schedules');
    const before = await page.locator('table tbody tr').count();
    await page.locator('button[aria-label="How often"]').click();
    await page.locator('.cdk-overlay-pane [role="option"]', { hasText: /^\s*Every Monday\s*$/ }).click();
    await page.locator('#sched-to').fill('qa.weekly@example.in');
    await page.getByRole('button', { name: 'Add schedule' }).click();
    await expect(page.getByText('Schedule added').first()).toBeVisible();
    const row = page.locator('table tbody tr', { hasText: 'qa.weekly@example.in' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Every Monday');
    await expect(row).toContainText('09:00');
    await page.screenshot({ path: `${SHOT}schedule-added.png` });
    await page.reload();
    await expect(page.locator('table tbody tr')).toHaveCount(before + 1);
    await expect(page.locator('table tbody tr', { hasText: 'qa.weekly@example.in' })).toHaveCount(1);
  });

  test('"Make now (PDF)" downloads a PDF for the last full period', async ({ page }) => {
    await demo(page, 'demo', '/reports/schedules');
    const dl = page.waitForEvent('download', { timeout: 30000 });
    await page.locator('table tbody tr').first().getByRole('button', { name: /Make now/ }).click();
    expect((await dl).suggestedFilename()).toMatch(/^dop-.+\.pdf$/);
    await expect(page.getByText('PDF downloaded').first()).toBeVisible();
  });

  test('in the demo "Run & send" says honestly that it needs a live session, sends nothing, and the runs list stays empty', async ({ page }) => {
    await demo(page, 'demo', '/reports/schedules');
    await expect(runsCard(page)).toContainText('No runs logged yet');
    await page.locator('table tbody tr').first().getByRole('button', { name: 'Run & send' }).click();
    await expect(page.getByText('Server run requires live session').first()).toBeVisible();
    await expect(runsCard(page)).toContainText('No runs logged yet');
    await expect(runsCard(page)).toContainText('0 runs logged');
    await page.screenshot({ path: `${SHOT}run-and-send-demo.png` });
  });
});

// ================================================================ MOCKED API: schedules, Run & send, Recent runs
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const tokenFor = (role: string): string => `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA Live', Roles: [role], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
interface Run { id: number; scheduleId: number | null; reportCode: string; periodFrom: string; periodTo: string; recipients: string; sentAt: string | null; status: string }
interface Srv {
  runs: Run[]; runsGet: number; runsStatus: number; runPost: number; runPostStatus: number; runPostBody: Run | null; handover: Record<string, number>;
}
const SCHEDULE = { id: 7, reportCode: 'punctuality', routeFilter: null, frequency: 'WEEKLY', timeOfDay: '07:30:00', recipients: 'ops@example.in', active: true };
const newSrv = (): Srv => ({
  runs: [
    { id: 2, scheduleId: 7, reportCode: 'punctuality', periodFrom: '2026-11-16', periodTo: '2026-11-22', recipients: 'ops@example.in', sentAt: '2026-11-23T02:00:05', status: 'SENT' },
    { id: 1, scheduleId: 7, reportCode: 'punctuality', periodFrom: '2026-11-09', periodTo: '2026-11-15', recipients: 'ops@example.in', sentAt: null, status: 'FAILED' },
  ],
  runsGet: 0, runsStatus: 200, runPost: 0, runPostStatus: 200, runPostBody: null, handover: {},
});

async function live(page: Page, srv: Srv, path: string, role = 'HQ_ADMIN') {
  await page.route('http://localhost:8080/**', route => {
    const req = route.request();
    const url = new URL(req.url());
    const m = req.method();
    if (url.pathname.endsWith('/auth/login')) return route.fulfill({ json: { token: tokenFor(role) } });
    if (url.pathname.endsWith('/dop/reports/schedules') && m === 'GET') return route.fulfill({ json: [SCHEDULE] });
    if (url.pathname.endsWith('/dop/reports/runs') && m === 'GET') {
      srv.runsGet++;
      return srv.runsStatus === 200 ? route.fulfill({ json: srv.runs }) : route.fulfill({ status: srv.runsStatus, json: { message: 'no' } });
    }
    if (/\/dop\/reports\/schedules\/7\/run$/.test(url.pathname) && m === 'POST') {
      srv.runPost++;
      if (srv.runPostStatus !== 200) return route.fulfill({ status: srv.runPostStatus, json: { message: 'no' } });
      const run: Run = srv.runPostBody ?? { id: 3, scheduleId: 7, reportCode: 'punctuality', periodFrom: '2026-11-23', periodTo: '2026-11-29', recipients: 'ops@example.in', sentAt: '2026-11-26T10:00:00', status: 'SENT' };
      srv.runs = [run, ...srv.runs];
      return route.fulfill({ json: run });
    }
    if (url.pathname.endsWith('/dop/shift-log') && m === 'GET') {
      return route.fulfill({ json: { shift: 'Afternoon (14-22)', entries: [], handover: { incidents: 3, escalated: 1, alerts: 5, tickets: 2, devices: 4, urgent: [], ...srv.handover }, serverTime: Date.now(), lastStatusReviewAt: Date.now() } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/dashboard/);
  await page.goto(path);
}

test.describe('TR-57 Run & send and Recent runs (mocked API contract)', () => {
  test('a server schedule is shown with its frequency, time and recipients, and the runs table shows report, period, recipients, time and status', async ({ page }) => {
    const srv = newSrv();
    await live(page, srv, '/reports/schedules');
    const row = page.locator('table tbody tr', { hasText: 'ops@example.in' }).first();   // the page also keeps a saved local copy of the list
    await expect(row).toContainText('Every Monday');
    await expect(row).toContainText('07:30');
    await expect(row).toContainText('ops@example.in');
    await expect(runsCard(page)).toContainText('2 runs logged');
    const first = runsCard(page).locator('table tbody tr').first();
    await expect(first).toContainText('2026-11-16 – 2026-11-22');
    await expect(first).toContainText('ops@example.in');
    await expect(first).toContainText('2026-11-23 02:00');
    await expect(first).toContainText('SENT');
    await expect(runsCard(page).locator('table tbody tr').nth(1)).toContainText('FAILED');
    await expect(runsCard(page).locator('table tbody tr').nth(1)).toContainText('—');           // a failed run has no sent time
    await page.screenshot({ path: `${SHOT}runs-table-mocked.png` });
  });

  test('Run & send posts to the schedule\'s run endpoint once (even on a double click), logs the result and refreshes the runs table', async ({ page }) => {
    const srv = newSrv();
    await live(page, srv, '/reports/schedules');
    await expect(runsCard(page)).toContainText('2 runs logged');
    const getsBefore = srv.runsGet;
    await page.locator('table tbody tr').first().getByRole('button', { name: 'Run & send' }).dblclick();
    await expect(page.getByText('Report logged (SENT)').first()).toBeVisible();
    expect(srv.runPost).toBe(1);
    await expect(runsCard(page)).toContainText('3 runs logged');
    expect(srv.runsGet).toBeGreaterThan(getsBefore);                                           // the table re-read the server
    await expect(runsCard(page).locator('table tbody tr').first()).toContainText('2026-11-23 – 2026-11-29');
    await page.screenshot({ path: `${SHOT}run-and-send-mocked.png` });
  });

  test('a run that fails on the server shows an error, adds no run, and the button works again', async ({ page }) => {
    const srv = newSrv(); srv.runPostStatus = 500;
    await live(page, srv, '/reports/schedules');
    const btn = page.locator('table tbody tr').first().getByRole('button', { name: 'Run & send' });
    await btn.click();
    await expect(page.getByText(/could not run on server/).first()).toBeVisible();
    await expect(runsCard(page)).toContainText('2 runs logged');
    await expect(btn).toBeEnabled();
    expect(srv.runPost).toBe(1);
  });

  test('the server saying the run was not sent (status FAILED) is shown as logged with that status, not as a plain success', async ({ page }) => {
    const srv = newSrv();
    srv.runPostBody = { id: 9, scheduleId: 7, reportCode: 'punctuality', periodFrom: '2026-11-23', periodTo: '2026-11-29', recipients: 'ops@example.in', sentAt: null, status: 'FAILED' };
    await live(page, srv, '/reports/schedules');
    await page.locator('table tbody tr').first().getByRole('button', { name: 'Run & send' }).click();
    await expect(page.getByText('Report logged (FAILED)').first()).toBeVisible();
    await expect(runsCard(page).locator('table tbody tr').first()).toContainText('FAILED');
  });

  test('a viewer sees the schedules and the runs, can make a PDF, but has no Run & send and no Remove', async ({ page }) => {
    const srv = newSrv();
    await live(page, srv, '/reports/schedules', 'VIEWER');
    const row = page.locator('table tbody tr').first();
    await expect(row.getByRole('button', { name: /Make now/ })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Run & send' })).toHaveCount(0);
    await expect(row.getByRole('button', { name: /Remove schedule/ })).toHaveCount(0);
    await expect(runsCard(page)).toContainText('2 runs logged');
  });

  test('no runs yet shows the empty state', async ({ page }) => {
    const srv = newSrv(); srv.runs = [];
    await live(page, srv, '/reports/schedules');
    await expect(runsCard(page)).toContainText('No runs logged yet');
    await expect(runsCard(page)).toContainText('0 runs logged');
  });

  // BUG-32 (was finding TR57-F1): a failed load of the runs used to be shown as "No runs logged yet" (refreshRuns swallowed the error).
  test('BUG-32: when the runs cannot be loaded the card says so, offers Try again, and never claims there are no runs', async ({ page }) => {
    const srv = newSrv(); srv.runsStatus = 500;
    await live(page, srv, '/reports/schedules');
    await expect(runsCard(page)).toContainText('The run history could not be loaded');
    await expect(runsCard(page)).not.toContainText('No runs logged yet');
    await expect(runsCard(page)).not.toContainText('0 runs logged');                    // the subtitle must not state a count it does not know
    await expect(runsCard(page).getByRole('button', { name: 'Try again' })).toBeVisible();
    await runsCard(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOT}bug32-runs-error.png` });
  });

  test('BUG-32: Try again reads the server again and shows the runs once it answers', async ({ page }) => {
    const srv = newSrv(); srv.runsStatus = 500;
    await live(page, srv, '/reports/schedules');
    await expect(runsCard(page)).toContainText('The run history could not be loaded');
    const before = srv.runsGet;
    srv.runsStatus = 200;
    await runsCard(page).getByRole('button', { name: 'Try again' }).click();
    await expect(runsCard(page)).toContainText('2 runs logged');
    await expect(runsCard(page)).not.toContainText('could not be loaded');
    await expect(runsCard(page).locator('table tbody tr')).toHaveCount(2);
    expect(srv.runsGet).toBe(before + 1);                                              // one request per click
  });

  test('BUG-32: Try again that fails again keeps the error and does not show a false empty list', async ({ page }) => {
    const srv = newSrv(); srv.runsStatus = 500;
    await live(page, srv, '/reports/schedules');
    await runsCard(page).getByRole('button', { name: 'Try again' }).click();
    await expect(runsCard(page)).toContainText('The run history could not be loaded');
    await expect(runsCard(page)).not.toContainText('No runs logged yet');
  });

  test('BUG-32: runs that were loaded stay on screen when a later refresh fails, with a warning that they may be out of date', async ({ page }) => {
    const srv = newSrv();
    await live(page, srv, '/reports/schedules');
    await expect(runsCard(page)).toContainText('2 runs logged');
    srv.runsStatus = 500;                                                               // the next re-read of the runs fails
    await page.locator('table tbody tr', { hasText: 'ops@example.in' }).first().getByRole('button', { name: 'Run & send' }).click();
    await expect(page.getByText('Report logged (SENT)').first()).toBeVisible();         // the run itself worked
    await expect(runsCard(page)).toContainText('could not be refreshed');
    await expect(runsCard(page).locator('table tbody tr')).toHaveCount(2);              // the last loaded runs are still shown
    await expect(runsCard(page)).not.toContainText('The run history could not be loaded');
  });
});

// ================================================================ hand-over tiles and summary
test.describe('TR-57 shift summary and dashboard tiles', () => {
  // TR-57.2: the hand-over summary carries vehicles on trip and delays > 30 min (backend definition: RUNNING trips, and RUNNING trips with delay > 30 min).
  const tile = (page: Page, label: string) => page.locator('dl > div', { hasText: label }).first().locator('dd').first();
  const tileNumber = async (page: Page, label: string) => Number((await tile(page, label).innerText()).trim());

  test('demo: the hand-over panel shows all six tiles and Vehicles on trip is the same number as Ongoing trips on the Trips screen', async ({ page }) => {
    await demo(page, 'demo', '/alerts/shift-log');
    const dl = page.locator('dl');
    await expect(dl.getByText('Open incidents')).toBeVisible({ timeout: 20000 });
    for (const label of ['Alerts not acknowledged', 'Open vendor tickets', 'Devices critical', 'Vehicles on trip', 'Delays > 30 min']) await expect(dl.getByText(label)).toBeVisible();
    const onTrip = await tileNumber(page, 'Vehicles on trip');
    const delayed = await tileNumber(page, 'Delays > 30 min');
    expect(Number.isInteger(onTrip) && onTrip >= 0).toBe(true);
    expect(Number.isInteger(delayed) && delayed >= 0).toBe(true);
    expect(delayed).toBeLessThanOrEqual(onTrip);                                     // a delayed trip is a running trip
    await page.screenshot({ path: `${SHOT}handover-tiles-demo.png` });
    await page.goto('/trips/list');
    const ongoing = page.locator('ui-kpi', { hasText: 'Ongoing trips' });
    await expect(ongoing).toContainText(String(onTrip), { timeout: 20000 });            // same trips, same count on the other screen
    expect(Number(((await ongoing.innerText()).match(/\d+/) ?? ['-1'])[0])).toBe(onTrip);
  });

  test('demo: the confirmation shows the same two figures as the tiles, and the saved hand-over entry keeps them across a reload', async ({ page }) => {
    await demo(page, 'demo', '/alerts/shift-log');
    await expect(page.locator('dl').getByText('Vehicles on trip')).toBeVisible({ timeout: 20000 });
    const onTrip = await tileNumber(page, 'Vehicles on trip');
    const delayed = await tileNumber(page, 'Delays > 30 min');
    await page.getByRole('button', { name: /Hand over the/ }).click();
    const dialog = page.locator('dop-text-dialog');
    await expect(dialog).toContainText(`${onTrip} vehicles on trip`);
    await expect(dialog).toContainText(`${delayed} delayed over 30 min`);
    await expect(dialog).toContainText(/\d+ open incidents/);                           // the existing figures are still listed
    await page.screenshot({ path: `${SHOT}handover-confirmation-demo.png` });
    await dialog.locator('button[type="submit"]').click();
    const entry = page.locator('ul li', { hasText: /Handover from the/ }).first();
    await expect(entry).toBeVisible({ timeout: 10000 });
    await expect(entry).toContainText(/Open incidents: \d+/);
    await expect(entry).toContainText(/Open alerts: \d+/);
    await expect(entry).toContainText(/Open vendor tickets: \d+/);
    await expect(entry).toContainText(`Vehicles on trip: ${onTrip}.`);
    await expect(entry).toContainText(`Delayed over 30 min: ${delayed}.`);
    await page.reload();
    const again = page.locator('ul li', { hasText: /Handover from the/ }).first();
    await expect(again).toContainText(`Vehicles on trip: ${onTrip}.`, { timeout: 20000 });   // the saved entry is stored, not recomputed
    await expect(again).toContainText(`Delayed over 30 min: ${delayed}.`);
  });

  test('mocked API: the confirmation lists vehicles on trip and delays > 30 min when the server provides them', async ({ page }) => {
    const srv = newSrv(); srv.handover = { vehiclesOnTrip: 41, delayedOver30Min: 7 };
    await live(page, srv, '/alerts/shift-log');
    await expect(page.locator('dl').getByText('Vehicles on trip')).toBeVisible();   // the tiles themselves do show (spec 18)
    await page.getByRole('button', { name: /Hand over the/ }).click();
    const dialog = page.locator('dop-text-dialog');
    await expect(dialog).toContainText('41 vehicles on trip');
    await expect(dialog).toContainText('7 delayed over 30 min');
    await expect(dialog).toContainText('3 open incidents');                          // existing figures unchanged
  });

  test('mocked API: zero is a real value; the tiles and the confirmation show 0, they do not hide it', async ({ page }) => {
    const srv = newSrv(); srv.handover = { vehiclesOnTrip: 0, delayedOver30Min: 0 };
    await live(page, srv, '/alerts/shift-log');
    await expect(page.locator('dl').getByText('Vehicles on trip')).toBeVisible();
    expect(await tileNumber(page, 'Vehicles on trip')).toBe(0);
    expect(await tileNumber(page, 'Delays > 30 min')).toBe(0);
    await page.getByRole('button', { name: /Hand over the/ }).click();
    await expect(page.locator('dop-text-dialog')).toContainText('0 vehicles on trip');
    await expect(page.locator('dop-text-dialog')).toContainText('0 delayed over 30 min');
    await page.screenshot({ path: `${SHOT}handover-zero-mocked.png` });
  });

  test('mocked API: a server that does not send the two figures gets no made-up numbers in the confirmation', async ({ page }) => {
    const srv = newSrv();                                                            // handover has neither field
    await live(page, srv, '/alerts/shift-log');
    await expect(page.locator('dl').getByText('Open incidents')).toBeVisible();
    await page.getByRole('button', { name: /Hand over the/ }).click();
    const text = await page.locator('dop-text-dialog').innerText();
    expect(text).toContain('3 open incidents');
    expect(text).not.toMatch(/on trip|delayed over|undefined|NaN/i);
  });

  test('the Dashboard shows how many vehicles are on trip (fleet breakdown); it has no "Delays > 30 min" tile', async ({ page }) => {
    await demo(page, 'demo', '/dashboard');
    const fleet = page.locator('[aria-label*=" on trip, "]').first();
    await expect(fleet).toBeVisible({ timeout: 20000 });
    expect(await fleet.getAttribute('aria-label')).toMatch(/\d+ on trip, \d+ off trip/);
    await expect(page.getByText('Delays > 30 min')).toHaveCount(0);       // classification: not implemented on the Dashboard; the tender text places it in the shift summary
    await page.screenshot({ path: `${SHOT}dashboard-on-trip.png` });
  });
});
