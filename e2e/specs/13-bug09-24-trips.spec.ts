import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-09: reopening the request form / share detail must start clean. BUG-24: a Scheduled trip row must explain why it does not open.
// Demo session: data is the in-browser demo store.
const SHOT = 'qa-evidence/bug';
const acct = (u: string) => DEMO_ACCOUNTS.find(a => a.username === u)!;
const reqDrawer = (p: Page) => p.locator('app-request-form aside[role="dialog"]');
const shDrawer = (p: Page) => p.locator('app-share-detail aside[role="dialog"]');
const toast = (p: Page) => p.locator('[aria-live="polite"] [role="status"]');

async function open(page: Page, user: string, url: string) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await loginAs(page, acct(user));
  await page.goto(url);
  await page.locator('ui-grid .ag-center-cols-container .ag-row').first().waitFor({ state: 'visible' });
  return errors;
}
const vehRow = (p: Page) => p.locator('app-available-page ui-grid').first().locator('.ag-center-cols-container .ag-row').first();
const shareRow = (p: Page) => p.locator('app-available-page ui-grid').nth(1).locator('.ag-center-cols-container .ag-row').first();

for (const user of ['demo', 'cro']) {
  test.describe(`BUG-09 stale drawers (${user})`, () => {
    test('request form: Cancel then reopen same vehicle is empty; header close too, validation resets', async ({ page }) => {
      const errors = await open(page, user, '/trips/available');
      await vehRow(page).click();
      await expect(reqDrawer(page)).toBeVisible();
      await page.locator('#rq-customer').fill('QA Stale Customer');
      await page.locator('#rq-note').fill('stale note');
      await page.locator('#rq-load').fill('10');
      await page.screenshot({ path: `${SHOT}09-${user}-form-filled.png` });
      await reqDrawer(page).locator('button:has-text("Cancel")').click();
      await expect(reqDrawer(page)).toBeHidden();
      await vehRow(page).click();
      await expect(reqDrawer(page)).toBeVisible();
      await expect(page.locator('#rq-customer')).toHaveValue('');
      await expect(page.locator('#rq-note')).toHaveValue('');
      await expect(page.locator('#rq-load')).toHaveValue('');
      await page.screenshot({ path: `${SHOT}09-${user}-form-reopened.png` });
      await reqDrawer(page).locator('button:has-text("Send request")').click();
      await expect(reqDrawer(page).locator('.text-bad').first()).toBeVisible();
      await reqDrawer(page).locator('button[aria-label="Close"]').click();
      await vehRow(page).click();
      await expect(reqDrawer(page)).toBeVisible();
      await expect(reqDrawer(page).locator('.text-bad')).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test('share detail: open Add note form, close, reopen -> action buttons, no inline form, no old text', async ({ page }) => {
      const errors = await open(page, user, '/trips/available');
      await shareRow(page).click();
      await expect(shDrawer(page)).toBeVisible();
      await shDrawer(page).locator('button:has-text("Add note")').click();
      await shDrawer(page).locator('#sh-note').fill('old note text');
      await page.screenshot({ path: `${SHOT}09-${user}-share-note-open.png` });
      await shDrawer(page).locator('button[aria-label="Close"]').click();
      await expect(shDrawer(page)).toBeHidden();
      await shareRow(page).click();
      await expect(shDrawer(page)).toBeVisible();
      await expect(shDrawer(page).locator('#sh-note')).toHaveCount(0);
      await expect(shDrawer(page).locator('button:has-text("Add note")')).toBeVisible();
      await shDrawer(page).locator('button:has-text("Add note")').click();
      await expect(shDrawer(page).locator('#sh-note')).toHaveValue('');
      await page.screenshot({ path: `${SHOT}09-${user}-share-reopened.png` });
      expect(errors).toEqual([]);
    });
  });
}

test.describe('BUG-09 still works: submitting, and read-only roles', () => {
  test('a valid request still sends and opens its detail', async ({ page }) => {
    // The demo vehicle is free only until the end of the demo day, so "now + 1 hour" is invalid near midnight.
    // Pin the browser clock to mid-morning (time still flows) so the result does not depend on when the suite runs.
    await page.clock.install({ time: new Date(2026, 10, 25, 10, 0, 0) });
    await page.clock.resume();
    const errors = await open(page, 'demo', '/trips/available');
    await vehRow(page).click();
    await page.locator('#rq-customer').fill('Reg Customer');
    await page.locator('#rq-contactPerson').fill('Ravi');
    await page.locator('#rq-phone').fill('9876543210');
    await page.locator('#rq-load').fill('1');
    await page.locator('#rq-pickup').fill('A');
    await page.locator('#rq-drop').fill('B');
    // computed in the page, so it uses the pinned browser clock and not the machine's real time
    const need = await page.evaluate(() => {
      const d = new Date(Date.now() + 3600_000);
      d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
      return d.toISOString().slice(0, 16);
    });
    await page.locator('#rq-need').fill(need);
    await reqDrawer(page).locator('button:has-text("Send request")').click();
    await expect(shDrawer(page)).toBeVisible();
    await expect(shDrawer(page)).toContainText('Reg Customer');
    expect(errors).toEqual([]);
  });

  for (const user of ['auditor', 'viewer']) {
    test(`${user}: no request form, no action buttons (BUG-01 preserved)`, async ({ page }) => {
      await open(page, user, '/trips/available');
      await vehRow(page).click();
      await expect(reqDrawer(page)).toHaveCount(0);
      await shareRow(page).click();
      await expect(shDrawer(page)).toBeVisible();
      await expect(shDrawer(page).locator('button:has-text("Add note"), button:has-text("Approve"), button:has-text("Reject")')).toHaveCount(0);
    });
  }
});

test.describe('BUG-24 Scheduled trip row', () => {
  for (const user of ['demo', 'viewer']) {
    test(`${user}: clicking a Scheduled row explains why it does not open; stays on list`, async ({ page }) => {
      const errors = await open(page, user, '/trips/list');
      await page.locator('ui-tabs button:has-text("Scheduled")').click();
      await page.waitForTimeout(400);
      const row = page.locator('ui-grid .ag-center-cols-container .ag-row').first();
      await row.waitFor({ state: 'visible' });
      await row.click();
      await expect(toast(page)).toContainText(/not started/i);
      await expect(page).toHaveURL(/\/trips\/list/);
      await page.screenshot({ path: `${SHOT}24-${user}-scheduled-click.png` });
      expect(errors).toEqual([]);
    });
  }

  test('a started trip still opens replay with no toast', async ({ page }) => {
    await open(page, 'demo', '/trips/list');
    await page.locator('ui-tabs button:has-text("Completed")').click();
    await page.waitForTimeout(400);
    await page.locator('ui-grid .ag-center-cols-container .ag-row').first().click();
    await expect(page).toHaveURL(/\/trips\/replay\//);
    await expect(toast(page)).toHaveCount(0);
  });

  test('responsive 1024x768: toast visible on scheduled click', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await open(page, 'demo', '/trips/list');
    await page.locator('ui-tabs button:has-text("Scheduled")').click();
    await page.waitForTimeout(400);
    await page.locator('ui-grid .ag-center-cols-container .ag-row').first().click();
    await expect(toast(page)).toBeVisible();
    await page.screenshot({ path: `${SHOT}24-1024-toast.png` });
  });
});
