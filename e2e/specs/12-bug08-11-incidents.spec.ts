import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-08: Log incident form and incident detail inline form must not keep stale text.
// BUG-11: "Open an incident" link opens the form with the vehicle; SLA "About to breach" incident links focus the incident.
const SHOT = 'qa-evidence/bug';
const form = (page: Page) => page.locator('aside[role="dialog"][aria-label="Log an incident"]');
const detail = (page: Page) => page.locator('inc-detail');
const closeDrawer = (page: Page) => page.locator('ui-drawer aside[role="dialog"] button[aria-label="Close"]').first().click();
const acct = (u: string) => DEMO_ACCOUNTS.find(a => a.username === u)!;

async function open(page: Page, user: string, path: string, w = 1366, h = 768) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await page.setViewportSize({ width: w, height: h });
  await loginAs(page, acct(user));
  await page.goto(path);
  return errors;
}

for (const user of ['demo', 'cro']) {
  test(`BUG-08 ${user}: Log incident form resets after Cancel and after Close`, async ({ page }) => {
    const errors = await open(page, user, '/alerts/register');
    await page.locator('table tbody tr').first().waitFor();
    for (const closer of ['Cancel', 'Close']) {
      await page.getByRole('button', { name: 'Log incident' }).first().click();
      await expect(form(page)).toBeVisible();
      await expect(form(page).locator('textarea')).toHaveValue('');
      await form(page).locator('textarea').fill('QA stale form check note');
      await page.screenshot({ path: `${SHOT}08-form-filled-${user}-${closer}.png` });
      if (closer === 'Cancel') await form(page).getByRole('button', { name: 'Cancel' }).click(); else await closeDrawer(page);
      await expect(form(page)).toBeHidden();
    }
    await page.getByRole('button', { name: 'Log incident' }).first().click();
    await expect(form(page).locator('textarea')).toHaveValue('');
    await expect(form(page).locator('ui-select button').first()).toContainText('Choose a vehicle');
    expect(errors).toEqual([]);
  });

  test(`BUG-08 ${user}: switching incident records closes the inline action form`, async ({ page }) => {
    const errors = await open(page, user, '/alerts/register');
    const rows = page.locator('table tbody tr');
    await rows.first().waitFor();
    await rows.nth(0).click();
    await detail(page).getByRole('button', { name: 'Add note' }).click();
    await detail(page).locator('#inc-act-text').fill('QA stale detail note');
    await closeDrawer(page);
    await rows.nth(1).click();
    await expect(detail(page)).toBeVisible();
    await expect(detail(page).locator('#inc-act-text')).toHaveCount(0);
    await page.screenshot({ path: `${SHOT}08-detail-switched-${user}.png` });
    // same incident reopened also starts clean
    await detail(page).getByRole('button', { name: 'Add note' }).click();
    await detail(page).locator('#inc-act-text').fill('again');
    await closeDrawer(page);
    await rows.nth(1).click();
    await expect(detail(page).locator('#inc-act-text')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('BUG-11 demo: Open an incident link opens the form with the vehicle preselected', async ({ page }) => {
  const errors = await open(page, 'demo', '/alerts');
  const link = page.locator('a[title="Open an incident"]').first();
  await link.waitFor({ timeout: 20000 });
  const reg = (await link.getAttribute('aria-label'))!.replace('Open an incident for ', '');
  await link.dispatchEvent('click'); // a real click is intercepted by the table scroll wrapper (BUG-18, out of scope)
  await expect(page).toHaveURL(/\/alerts\/register/);
  await expect(form(page)).toBeVisible();
  await expect(form(page).locator('ui-select button').first()).toContainText(reg);
  await page.screenshot({ path: `${SHOT}11-open-incident-form.png` });
  // after cancel the form stays closed on refresh (params consumed) and no stale vehicle remains
  await form(page).getByRole('button', { name: 'Cancel' }).click();
  await page.reload();
  await page.locator('table tbody tr').first().waitFor();
  await expect(form(page)).toBeHidden();
  expect(errors).toEqual([]);
});

for (const user of ['viewer', 'auditor']) {
  test(`BUG-11 ${user}: read-only role has no link and deep link does not open the form`, async ({ page }) => {
    const errors = await open(page, user, '/alerts');
    await page.locator('app-alerts-tab').waitFor();
    await expect(page.locator('a[title="Open an incident"]')).toHaveCount(0);
    await page.goto('/alerts/register?alert=x&vehicle=DL01');
    await page.locator('table tbody tr').first().waitFor();
    await expect(form(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Log incident' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('BUG-11 demo: SLA About-to-breach incident link opens that incident', async ({ page }) => {
  const errors = await open(page, 'demo', '/alerts/sla');
  const link = page.locator('ui-card:has-text("About to breach") table a[href*="/alerts/register"]').first();
  await link.waitFor({ timeout: 20000 });
  const code = (await link.innerText()).trim();
  expect(await link.getAttribute('href')).toContain('incident=');
  await link.click();
  await expect(page).toHaveURL(/\/alerts\/register/);
  await expect(page.locator('aside[role="dialog"]')).toContainText(code);
  await expect(detail(page)).toBeVisible();
  await page.screenshot({ path: `${SHOT}11-sla-incident-focus.png` });
  expect(errors).toEqual([]);
});

test('BUG-11 demo: unknown incident code does not crash or open a drawer', async ({ page }) => {
  const errors = await open(page, 'demo', '/alerts/register?incident=NOPE-000');
  await page.waitForTimeout(1500);
  await expect(page.locator('aside[role="dialog"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('BUG-11 responsive 1024x768: link opens the form', async ({ page }) => {
  await open(page, 'demo', '/alerts', 1024, 768);
  const link = page.locator('a[title="Open an incident"]').first();
  await link.waitFor({ timeout: 20000 });
  await link.dispatchEvent('click'); // see BUG-18 note above
  await expect(form(page)).toBeVisible();
  await page.screenshot({ path: `${SHOT}11-1024.png` });
});
