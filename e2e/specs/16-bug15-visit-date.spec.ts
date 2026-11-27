import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-15: "Schedule visit" must not accept a past date typed by hand (the picker's min attribute does not stop typing).
const SHOT = 'qa-evidence/bug15';
const dialog = (page: Page) => page.locator('dop-text-dialog [role="dialog"]');
const save = (page: Page) => dialog(page).getByRole('button', { name: 'Save visit' });

const iso = (offsetDays: number) => {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString('en-CA');
};

async function openSchedule(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto('/devices');
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  await page.locator('ui-tabs button:has-text("Installations")').click();
  const btn = page.locator('dop-installs-tab table tbody button:has-text("Schedule visit")').first();
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(dialog(page)).toBeVisible();
  return errors;
}

test.describe('BUG-15 Schedule visit rejects past dates', () => {
  test('a typed past date disables Save visit and says why', async ({ page }) => {
    const errors = await openSchedule(page);
    await page.locator('#in-date').fill('2020-01-01');
    await expect(save(page)).toBeDisabled();
    await expect(dialog(page)).toContainText(/today or later|in the past|past date/i);
    await page.screenshot({ path: `${SHOT}-past-date.png` });
    expect(errors).toEqual([]);
  });

  test('yesterday is rejected, today and a future date are accepted, empty stays disabled', async ({ page }) => {
    await openSchedule(page);
    await expect(save(page)).toBeDisabled();                       // empty
    await page.locator('#in-date').fill(iso(-1));
    await expect(save(page)).toBeDisabled();
    await page.locator('#in-date').fill(iso(0));
    await expect(save(page)).toBeEnabled();
    await expect(dialog(page)).not.toContainText(/today or later/i);
    await page.locator('#in-date').fill(iso(7));
    await expect(save(page)).toBeEnabled();
  });

  test('a valid future date saves once and the table shows it; the past date never reaches the list', async ({ page }) => {
    await openSchedule(page);
    await page.locator('#in-date').fill('2020-01-01');
    await expect(save(page)).toBeDisabled();
    await page.locator('#in-date').fill(iso(3));
    await save(page).dblclick();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText('Visit scheduled').first()).toBeVisible();
    await expect(page.locator('dop-installs-tab table tbody')).not.toContainText('01 Jan 2020');
    await page.screenshot({ path: `${SHOT}-scheduled.png` });
  });

  test('Escape closes the dialog without scheduling anything', async ({ page }) => {
    await openSchedule(page);
    const scheduled = () => page.locator('dop-installs-tab table tbody').getByText('Visit scheduled').count();
    const before = await scheduled();
    await page.locator('#in-date').fill(iso(2));
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    expect(await scheduled()).toBe(before);
  });
});
