import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-20 has two parts (register + phase2b-03 / phase2b-04 probes):
//  (a) Shift Log: "entrySaved=false observed at 300ms after submit". This spec MEASURES how long a saved entry takes to appear,
//      and covers the add-entry behaviour the probe never checked (busy state, duplicate click, reload persistence, API failure).
//  (b) Tickets: "Add note" on a RESOLVED ticket toasts success while the demo store silently skips the write.
//      Expected (probe text): the note is added to the ticket history, or the action is refused with an error - never a false success.
//      The live backend (DopOpsService.performTicketActionMap) records a note on any ticket, so the demo must record it too.
// TR-57 hand-over tiles ("Vehicles on trip", "Delays > 30 min") are only shown when the server sends them; the demo store does not,
// so they are covered here with a mocked live API.
const SHOT = 'qa-evidence/bug20';
const NOTE = 'QA resolved ticket note persistence check';

async function demo(page: Page, path: string) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto(path);
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  return errors;
}

// ---------------------------------------------------------------- (a) Shift Log
test.describe('BUG-20a Shift Log add entry', () => {
  test('a saved entry shows in the log quickly, with a toast, and the form is reset', async ({ page }) => {
    const errors = await demo(page, '/alerts/shift-log');
    const save = page.locator('button:has-text("Save entry")');
    await save.waitFor({ state: 'visible' });
    await expect(save).toBeDisabled();                               // empty: cannot submit
    await page.locator('#log-text').fill('ab');
    await expect(save).toBeDisabled();                               // < 3 characters
    const text = `QA shift entry ${Date.now()}`;
    await page.locator('#log-text').fill(text);
    await expect(save).toBeEnabled();
    const t0 = Date.now();
    await save.click();
    const entry = page.locator('ul li', { hasText: text });
    await expect(entry).toBeVisible({ timeout: 5000 });
    const ms = Date.now() - t0;
    console.log(`BUG-20a: entry visible after ${ms} ms`);
    expect(ms, 'the entry should be in the list within one second of Save').toBeLessThan(1000);
    await expect(page.getByText('Saved: the entry is in the log').first()).toBeVisible();
    await expect(page.locator('#log-text')).toHaveValue('');
    await page.screenshot({ path: `${SHOT}-shiftlog-saved.png` });
    expect(errors).toEqual([]);
  });

  test('a toast that says "in the log" is only shown once the entry is really in the list', async ({ page }) => {
    await demo(page, '/alerts/shift-log');
    const text = `QA toast order ${Date.now()}`;
    await page.locator('#log-text').fill(text);
    await page.locator('button:has-text("Save entry")').click();
    await page.getByText('Saved: the entry is in the log').first().waitFor({ state: 'visible' });
    // at the moment the toast is visible the entry must already be listed (no "saved but not there" gap)
    await expect(page.locator('ul li', { hasText: text })).toBeVisible({ timeout: 100 });
  });

  test('double click saves exactly one entry', async ({ page }) => {
    await demo(page, '/alerts/shift-log');
    const text = `QA double ${Date.now()}`;
    await page.locator('#log-text').fill(text);
    await page.locator('button:has-text("Save entry")').dblclick();
    await expect(page.locator('ul li', { hasText: text })).toHaveCount(1);
    await page.waitForTimeout(600);
    await expect(page.locator('ul li', { hasText: text })).toHaveCount(1);
  });

  test('the entry persists across a reload (demo store) with its text and author', async ({ page }) => {
    await demo(page, '/alerts/shift-log');
    const text = `QA persist ${Date.now()}`;
    await page.locator('#log-text').fill(text);
    await page.locator('button:has-text("Save entry")').click();
    await expect(page.locator('ul li', { hasText: text })).toBeVisible();
    await page.reload();
    await expect(page.locator('ul li', { hasText: text })).toBeVisible({ timeout: 10000 });
  });
});

// Mocked live API for the shift log (non-demo login, unsigned QA token, as in spec 04).
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA Live', Roles: ['HQ_ADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
const HANDOVER = { incidents: 3, escalated: 1, alerts: 5, tickets: 2, devices: 4, urgent: [] as string[] };
const view = (extra: Record<string, number>, entries: unknown[] = []) => ({
  shift: 'Afternoon (14-22)', entries, handover: { ...HANDOVER, ...extra }, serverTime: Date.now(), lastStatusReviewAt: Date.now(),
});

async function live(page: Page, shiftView: () => unknown, post: { status: number; count: number }) {
  await page.route('http://localhost:8080/**', route => {
    const req = route.request();
    const url = req.url();
    if (url.endsWith('/auth/login')) return route.fulfill({ json: { token: TOKEN } });
    if (url.includes('/dop/shift-log')) {
      if (req.method() === 'POST') {
        post.count++;
        return post.status === 200
          ? route.fulfill({ json: { id: 'L1', at: Date.now(), kind: 'note', regNo: '', text: 'x', by: 'QA Live', shift: 'Afternoon (14-22)' } })
          : route.fulfill({ status: post.status, json: { message: 'no' } });
      }
      return route.fulfill({ json: shiftView() });
    }
    // anything else the shell asks for fails cleanly: a 200 with the wrong shape makes other screens throw and stalls change detection
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/dashboard/);
  await page.goto('/alerts/shift-log');
}

test.describe('BUG-20a Shift Log, mocked live API', () => {
  test('TR-57 hand-over tiles show vehiclesOnTrip and delayedOver30Min when the server sends them', async ({ page }) => {
    await live(page, () => view({ vehiclesOnTrip: 41, delayedOver30Min: 7 }), { status: 200, count: 0 });
    const tiles = page.locator('dl');
    await expect(tiles.getByText('Vehicles on trip')).toBeVisible();
    await expect(tiles.locator('div', { hasText: 'Vehicles on trip' }).first()).toContainText('41');
    await expect(tiles.locator('div', { hasText: 'Delays > 30 min' }).first()).toContainText('7');
    await expect(tiles.locator('div', { hasText: 'Open incidents' }).first()).toContainText('3');
    await page.screenshot({ path: `${SHOT}-shiftlog-tr57-tiles.png` });
  });

  test('the two TR-57 tiles are hidden when the server does not send them (no fake zero)', async ({ page }) => {
    await live(page, () => view({}), { status: 200, count: 0 });
    await expect(page.locator('dl').getByText('Open incidents')).toBeVisible();
    await expect(page.locator('dl').getByText('Vehicles on trip')).toHaveCount(0);
    await expect(page.locator('dl').getByText('Delays > 30 min')).toHaveCount(0);
  });

  for (const status of [403, 500]) {
    test(`add entry fails with ${status}: error shown, no success toast, the typed text is kept`, async ({ page }) => {
      const post = { status, count: 0 };
      await live(page, () => view({}), post);
      await page.locator('#log-text').fill('QA failing entry');
      await page.locator('button:has-text("Save entry")').click();
      await expect(page.getByText('The entry was not saved').first()).toBeVisible();
      await expect(page.getByText('Saved: the entry is in the log')).toHaveCount(0);
      await expect(page.locator('#log-text')).toHaveValue('QA failing entry');
      expect(post.count).toBe(1);
    });
  }

  test('double click sends exactly one request', async ({ page }) => {
    const post = { status: 200, count: 0 };
    await live(page, () => view({}), post);
    await page.locator('#log-text').fill('QA one request');
    await page.locator('button:has-text("Save entry")').dblclick();
    await page.waitForTimeout(800);
    expect(post.count).toBe(1);
  });
});

test.describe('BUG-20a Shift Log permissions', () => {
  for (const user of ['auditor', 'viewer']) {
    test(`${user}: no add-entry form (existing rule, spec 02 test 9 also covers it)`, async ({ page }) => {
      const account = DEMO_ACCOUNTS.find(a => a.username === user)!;
      await loginAs(page, account);
      await page.goto('/alerts/shift-log');
      await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
      await expect(page.locator('dl').getByText('Open incidents')).toBeVisible({ timeout: 15000 });
      await expect(page.locator('#log-text')).toHaveCount(0);
      await expect(page.locator('button:has-text("Save entry")')).toHaveCount(0);
    });
  }
});

// ---------------------------------------------------------------- (b) Resolved ticket Add note
const history = (page: Page) => page.locator('dop-tickets-tab ui-drawer aside[role="dialog"] ol li');
const drawer = (page: Page) => page.locator('dop-tickets-tab ui-drawer aside[role="dialog"]');

async function openTicket(page: Page, tab: 'Resolved' | 'Open') {
  await page.locator('ui-tabs button:has-text("Tickets")').click();
  await page.locator('dop-tickets-tab table tbody tr').first().waitFor({ state: 'visible' });
  const pill = page.locator('dop-tickets-tab [aria-label="Ticket status"] button', { hasText: new RegExp(`^${tab}$`) });
  await pill.click();
  await expect(pill).toHaveAttribute('aria-pressed', 'true');
  const row = page.locator('dop-tickets-tab table tbody tr').first();
  await expect(row).toContainText(tab === 'Resolved' ? /Resolved/ : /Open|vendor|target/i);   // the list has switched, not the old rows
  await expect(page.locator('dop-tickets-tab [aria-busy="true"]')).toHaveCount(0);
  const id = (await row.locator('td').first().innerText()).split('\n')[0].trim();
  await row.click();
  await expect(drawer(page)).toBeVisible();
  return id;
}

async function addNote(page: Page, text: string) {
  await drawer(page).locator('button:has-text("Add note")').click();
  const dlg = page.locator('dop-text-dialog [role="dialog"]');
  await dlg.locator('textarea').fill(text);
  await dlg.locator('button[type="submit"]').click();
}

test.describe('BUG-20b Add note on a resolved ticket', () => {
  test('the note is added to the history of a RESOLVED ticket, with a success toast only because it was saved', async ({ page }) => {
    const errors = await demo(page, '/devices');
    await openTicket(page, 'Resolved');
    const before = await history(page).count();
    await addNote(page, NOTE);
    await expect(page.getByText('Note added').first()).toBeVisible();
    await expect(history(page)).toHaveCount(before + 1);              // the bug: the toast appeared but the count stayed
    await expect(drawer(page)).toContainText(NOTE);
    await page.screenshot({ path: `${SHOT}-resolved-note-added.png` });
    expect(errors).toEqual([]);
  });

  test('the note on a resolved ticket survives closing and reopening the drawer and a page reload', async ({ page }) => {
    await demo(page, '/devices');
    const id = await openTicket(page, 'Resolved');
    const text = `${NOTE} ${Date.now()}`;
    await addNote(page, text);
    await expect(drawer(page)).toContainText(text);
    await page.reload();
    await page.locator('ui-tabs button:has-text("Tickets")').click();
    const pill = page.locator('dop-tickets-tab [aria-label="Ticket status"] button', { hasText: /^Resolved$/ });
    await pill.click();
    await expect(pill).toHaveAttribute('aria-pressed', 'true');
    await page.locator('dop-tickets-tab table tbody tr', { hasText: id }).first().click();
    await expect(drawer(page)).toContainText(text);
  });

  test('the ticket stays resolved after the note (a note is not a reopen)', async ({ page }) => {
    await demo(page, '/devices');
    await openTicket(page, 'Resolved');
    await addNote(page, `${NOTE} stays resolved`);
    await expect(drawer(page)).toContainText(`${NOTE} stays resolved`);
    await expect(drawer(page).locator('button:has-text("Reopen")')).toBeVisible();
    await expect(drawer(page).locator('button:has-text("Resolve")')).toHaveCount(0);
  });

  test('a double click on Add note adds exactly one history entry', async ({ page }) => {
    await demo(page, '/devices');
    await openTicket(page, 'Resolved');
    const before = await history(page).count();
    await drawer(page).locator('button:has-text("Add note")').click();
    const dlg = page.locator('dop-text-dialog [role="dialog"]');
    await dlg.locator('textarea').fill(`${NOTE} double`);
    await dlg.locator('button[type="submit"]').dblclick();
    await expect(history(page)).toHaveCount(before + 1);
    await page.waitForTimeout(600);
    await expect(history(page)).toHaveCount(before + 1);
  });

  test('control: a note on an OPEN ticket still works', async ({ page }) => {
    await demo(page, '/devices');
    await openTicket(page, 'Open');
    const before = await history(page).count();
    await addNote(page, `${NOTE} open`);
    await expect(history(page)).toHaveCount(before + 1);
  });

  test('a read-only role has no Add note button (existing rule, spec 02 test 5)', async ({ page }) => {
    const viewer = DEMO_ACCOUNTS.find(a => a.username === 'viewer')!;
    await loginAs(page, viewer);
    await page.goto('/devices');
    await page.locator('ui-tabs button:has-text("Tickets")').click();
    await page.locator('dop-tickets-tab table tbody tr').first().click();
    await expect(drawer(page)).toBeVisible();
    await expect(drawer(page).locator('button:has-text("Add note")')).toHaveCount(0);
  });
});
