import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-14: destructive / consequential actions must ask first: Disable user, Delete role, Shift hand-over, Remove schedule.
// Demo session (in-memory data, no API calls) except the last test, which mocks the live API to count real requests.
const SHOT = 'qa-evidence/bug14';
const admin = DEMO_ACCOUNTS[0];
const viewer = DEMO_ACCOUNTS[5];

const dialog = (page: Page) => page.locator('dop-text-dialog [role="dialog"]');
const hidePrompt = (page: Page) => page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' }); // BUG-25 overlay, unrelated

async function start(page: Page, route: string, who = admin) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await loginAs(page, who);
  await page.goto(route);
  await hidePrompt(page);
  return errors;
}

/** Two clicks in the same tick: the second must not start a second operation. */
const doubleClick = (page: Page, text: string) => dialog(page).locator(`button:has-text("${text}")`).evaluate(b => { (b as HTMLButtonElement).click(); (b as HTMLButtonElement).click(); });

test.describe('BUG-14 confirmations — Disable user', () => {
  const usersTab = (page: Page) => page.locator('button:has-text("Users & circle scope")');
  const row = (page: Page, name: string) => page.locator('table tbody tr', { hasText: name });

  async function open(page: Page) {
    const errors = await start(page, '/settings/access-control');
    await usersTab(page).click();
    await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
    const target = page.locator('table tbody tr').filter({ has: page.locator('button:has-text("Disable")') }).last();
    const name = (await target.locator('td').first().innerText()).split('\n')[0].trim();
    return { errors, name };
  }

  test('opening the dialog does nothing; Cancel leaves the user active', async ({ page }) => {
    const { name, errors } = await open(page);
    await row(page, name).locator('button:has-text("Disable")').click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText('will no longer be able to sign in');
    await expect(row(page, name)).toContainText('Active');           // nothing happened yet
    await page.screenshot({ path: `${SHOT}-disable-user-dialog.png` });
    await dialog(page).locator('button:has-text("Cancel")').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(row(page, name)).toContainText('Active');
    expect(errors).toEqual([]);
  });

  test('Confirm disables exactly once even when clicked twice in one tick', async ({ page }) => {
    const { name } = await open(page);
    await row(page, name).locator('button:has-text("Disable")').click();
    await doubleClick(page, 'Disable user');
    await expect(dialog(page)).toHaveCount(0);
    await expect(row(page, name)).toContainText('Disabled');          // a second toggle would have re-activated it
    await expect(page.getByText(/^Disabled .+\.$/)).toHaveCount(1);
    await page.screenshot({ path: `${SHOT}-disable-user-done.png` });
    // Reactivate is not destructive: no dialog
    await row(page, name).locator('button:has-text("Reactivate")').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(row(page, name)).toContainText('Active');
  });
});

test.describe('BUG-14 confirmations — Delete role', () => {
  const li = (page: Page, name: string) => page.locator('ul[aria-label="Roles list"] li', { has: page.locator('p', { hasText: new RegExp(`^${name}$`) }) });
  const count = (page: Page) => page.locator('ul[aria-label="Roles list"] li').count();
  async function open(page: Page) {
    const errors = await start(page, '/settings/access-control');
    await page.locator('ul[aria-label="Roles list"] li').first().waitFor({ state: 'visible' });
    await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
    return errors;
  }

  test('dialog names the role; Cancel keeps it', async ({ page }) => {
    const errors = await open(page);
    const before = await count(page);
    await li(page, 'Division Officer').locator('button[title="Delete role"]').click();
    await expect(dialog(page)).toContainText('Delete the role Division Officer?');
    await expect(dialog(page)).toContainText('cannot be undone');
    await expect(await count(page)).toBe(before);
    await page.screenshot({ path: `${SHOT}-delete-role-dialog.png` });
    await dialog(page).locator('button:has-text("Cancel")').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await count(page)).toBe(before);
    expect(errors).toEqual([]);
  });

  test('Confirm deletes exactly once (double click)', async ({ page }) => {
    await open(page);
    const before = await count(page);
    await li(page, 'Division Officer').locator('button[title="Delete role"]').click();
    await doubleClick(page, 'Delete role');
    await expect(dialog(page)).toHaveCount(0);
    await expect(li(page, 'Division Officer')).toHaveCount(0);
    expect(await count(page)).toBe(before - 1);
    await expect(page.getByText('Deleted Division Officer.')).toHaveCount(1);
  });

  test('a role with users is explained and the refusal is shown, never a false success', async ({ page }) => {
    await open(page);
    const before = await count(page);
    await li(page, 'Circle Officer').locator('button[title="Delete role"]').click();
    await expect(dialog(page)).toContainText('assigned to this role');
    await dialog(page).locator('button:has-text("Delete role")').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText('Unassign users from this role before deleting it.')).toBeVisible();
    await expect(page.getByText('Deleted Circle Officer.')).toHaveCount(0);
    expect(await count(page)).toBe(before);
  });

  test('BUG-05 interplay: a refused delete keeps edits; deleting the edited role warns first, Cancel keeps them', async ({ page }) => {
    await open(page);
    const levels = () => page.locator('table tbody tr').evaluateAll(r => r.map(x => x.querySelector('button[aria-pressed="true"]')?.textContent?.trim()).join(','));
    const edit = async () => {
      const row0 = page.locator('table tbody tr').first();
      const t = row0.locator('button[aria-pressed="false"]').last();
      const label = (await t.textContent())!.trim();
      await t.click();
      await expect(row0.locator('button[aria-pressed="true"]')).toHaveText(label);
    };
    // 1. edits on HQ Admin (selected); a delete attempt on another role must not touch them
    await edit();
    const hqEdited = await levels();
    await li(page, 'Circle Officer').locator('button[title="Delete role"]').click();
    await expect(dialog(page)).not.toContainText('unsaved permission changes');
    await dialog(page).locator('button:has-text("Delete role")').click();   // refused: it has a user
    await expect(page.getByText('Unassign users from this role before deleting it.')).toBeVisible();
    expect(await levels()).toBe(hqEdited);
    await expect(page.locator('button:has-text("Save permissions")')).toBeEnabled();

    // 2. switch to Division Officer (asks, BUG-05), discard HQ edits, edit Division Officer, then delete it
    await li(page, 'Division Officer').locator('button').first().click();
    await dialog(page).locator('button:has-text("Discard and switch")').click();
    await expect(page.locator('ui-card', { hasText: 'Division Officer — module access' }).first()).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await edit();
    const divEdited = await levels();
    await li(page, 'Division Officer').locator('button[title="Delete role"]').click();
    await expect(dialog(page)).toContainText('unsaved permission changes for this role will be lost');
    await page.screenshot({ path: `${SHOT}-delete-role-with-edits.png` });
    await dialog(page).locator('button:has-text("Cancel")').click();
    expect(await levels()).toBe(divEdited);                           // Cancel kept everything
    await li(page, 'Division Officer').locator('button[title="Delete role"]').click();
    await dialog(page).locator('button:has-text("Delete role")').click();
    await expect(li(page, 'Division Officer')).toHaveCount(0);        // confirmed: gone, and the warning said the edits go with it
    await expect(page.locator('button:has-text("Save permissions")')).toBeDisabled();
  });
});

test.describe('BUG-14 confirmations — Shift hand-over', () => {
  const handBtn = (page: Page) => page.locator('button:has-text("Hand over the")');
  const handoverCount = async (page: Page) => {
    const t = await page.locator('button:has-text("Hand-overs")').first().innerText();
    return Number(t.replace(/\D/g, ''));
  };
  async function open(page: Page) {
    const errors = await start(page, '/alerts/shift-log');
    await handBtn(page).waitFor({ state: 'visible', timeout: 45_000 }); // the demo shift log can be slow to build on a busy machine
    return errors;
  }

  test('opening the dialog logs nothing; wording is accurate; Cancel logs nothing', async ({ page }) => {
    const errors = await open(page);
    const before = await handoverCount(page);
    await handBtn(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText('adds a hand-over entry to the shift log');
    await expect(dialog(page)).toContainText('cannot be edited or removed');
    await expect(dialog(page)).toContainText('You have not written a note');
    expect(await handoverCount(page)).toBe(before);
    await page.screenshot({ path: `${SHOT}-handover-dialog.png` });
    await dialog(page).locator('button:has-text("Cancel")').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await handoverCount(page)).toBe(before);
    await expect(page.getByText(/Handed over/)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Confirm hands over exactly once (double click) and keeps the note', async ({ page }) => {
    await open(page);
    const before = await handoverCount(page);
    await page.locator('#handover-note').fill('QA hand-over note');
    await handBtn(page).click();
    await expect(dialog(page)).toContainText('Your note is included');
    await doubleClick(page, 'Hand over');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText(/Handed over: the .+ shift is in the log/)).toHaveCount(1);
    await expect.poll(() => handoverCount(page)).toBe(before + 1);   // one entry, not two
    await page.screenshot({ path: `${SHOT}-handover-done.png` });
  });
});

test.describe('BUG-14 confirmations — Remove schedule', () => {
  const rows = (page: Page) => page.locator('table tbody tr');
  async function open(page: Page) {
    const errors = await start(page, '/reports/schedules');
    await rows(page).first().waitFor({ state: 'visible' });
    return errors;
  }

  test('dialog names the schedule; Cancel keeps it', async ({ page }) => {
    const errors = await open(page);
    const before = await rows(page).count();
    const name = (await rows(page).first().locator('td').first().innerText()).trim();
    await rows(page).first().locator('button:has-text("Remove")').click();
    await expect(dialog(page)).toContainText('Remove this schedule?');
    await expect(dialog(page)).toContainText(name);
    await expect(dialog(page)).toContainText('no more reports will be sent');
    expect(await rows(page).count()).toBe(before);
    await page.screenshot({ path: `${SHOT}-remove-schedule-dialog.png` });
    await dialog(page).locator('button:has-text("Cancel")').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await rows(page).count()).toBe(before);
    expect(errors).toEqual([]);
  });

  test('Confirm removes exactly one schedule (double click)', async ({ page }) => {
    await open(page);
    const before = await rows(page).count();
    await rows(page).first().locator('button:has-text("Remove")').click();
    await doubleClick(page, 'Remove schedule');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText('Schedule removed')).toHaveCount(1);
    expect(await rows(page).count()).toBe(before - 1);
  });
});

test.describe('BUG-14 RBAC is unchanged', () => {
  test('viewer sees no Remove schedule, no hand-over, and cannot open Access Control', async ({ page }) => {
    await start(page, '/reports/schedules', viewer);
    await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
    await expect(page.locator('table tbody button:has-text("Remove")')).toHaveCount(0);
    await page.goto('/alerts/shift-log');
    await page.waitForTimeout(800);
    await expect(page.locator('button:has-text("Hand over the")')).toHaveCount(0);
    await page.goto('/settings/access-control');
    await page.waitForTimeout(800);
    await expect(page.locator('button:has-text("Disable")')).toHaveCount(0);
    await expect(dialog(page)).toHaveCount(0);
  });
});

// ---- live mode (API mocked): real request counts and real error handling for Remove schedule
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA Live', Roles: ['HQ_ADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
const SEED = { id: 7, reportCode: 'punctuality', routeFilter: null, frequency: 'DAILY', timeOfDay: '07:00:00', recipients: 'a@example.in', active: true };

test.describe('BUG-14 Remove schedule against the live API (mocked)', () => {
  async function live(page: Page, delStatus: number) {
    const deletes: string[] = [];
    await page.route('http://localhost:8080/**', route => {
      const url = route.request().url();
      const m = route.request().method();
      if (url.endsWith('/auth/login')) return route.fulfill({ json: { token: TOKEN } });
      if (url.includes('/dop/reports/schedules')) {
        if (m === 'DELETE') { deletes.push(url); return delStatus === 200 ? route.fulfill({ status: 200, body: '' }) : route.fulfill({ status: delStatus, json: { message: 'no' } }); }
        if (m === 'GET') return route.fulfill({ json: [SEED] });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto('/login');
    await page.locator('#user').fill('qa-live');
    await page.locator('#pass').fill('whatever');
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL(/dashboard/);
    await page.goto('/reports/schedules');
    await hidePrompt(page);
    await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
    return deletes;
  }

  test('success: exactly one DELETE request even with a double click', async ({ page }) => {
    const deletes = await live(page, 200);
    await page.locator('table tbody button:has-text("Remove")').first().click();
    expect(deletes).toHaveLength(0);                                  // opening the dialog sent nothing
    await doubleClick(page, 'Remove schedule');
    await expect(page.getByText('Schedule removed')).toBeVisible();
    expect(deletes).toHaveLength(1);
  });

  for (const status of [500, 403]) {
    test(`failure ${status}: error shown, no false success, row stays`, async ({ page }) => {
      const deletes = await live(page, status);
      await page.locator('table tbody button:has-text("Remove")').first().click();
      await doubleClick(page, 'Remove schedule');
      await expect(page.getByText(status === 403 ? 'You do not have permission to remove the schedule.' : 'Could not remove the schedule. Try again.')).toBeVisible();
      await expect(page.getByText('Schedule removed')).toHaveCount(0);
      await expect(page.locator('table tbody tr')).toHaveCount(1);
      expect(deletes).toHaveLength(1);
      await page.screenshot({ path: `${SHOT}-remove-schedule-error-${status}.png` });
    });
  }
});
