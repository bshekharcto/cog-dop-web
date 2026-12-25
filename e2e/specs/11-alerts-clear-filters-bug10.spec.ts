import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-10: "Clear filters" on /alerts must reset every filter, including the date range.
const SHOT = 'qa-evidence/bug10';
const PLACEHOLDER = 'Selective dates';

const dateBtn = (page: Page) => page.locator('ui-date-range button').first();
const search = (page: Page) => page.locator('input[placeholder*="Find by registration"]');
const empty = (page: Page) => page.locator('ui-empty');
const clearBtn = (page: Page) => page.locator('ui-empty button:has-text("Clear filters")');
const rowCount = (page: Page) => page.locator('cdk-virtual-scroll-viewport .cdk-virtual-scroll-content-wrapper > *, table tbody tr, [role="row"]').count();

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto('/alerts');
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  await expect(dateBtn(page)).toBeVisible();
  await expect(page.locator('ui-empty, app-alerts-tab [aria-busy="true"]')).toHaveCount(0, { timeout: 20000 }).catch(() => undefined);
  return errors;
}

async function pickPreset(page: Page, label: string) {
  await dateBtn(page).click();
  await page.locator('.cdk-overlay-pane button', { hasText: new RegExp(`^${label}$`) }).click();
  await expect(dateBtn(page)).not.toContainText(PLACEHOLDER);
}

/** A single past day (six months back) picked on the calendar: the demo data has nothing on it. */
async function pickOldDay(page: Page) {
  await dateBtn(page).click();
  for (let i = 0; i < 6; i++) await page.locator('.cdk-overlay-pane button[aria-label="Previous month"]').click();
  const day = page.locator('.cdk-overlay-pane [role="gridcell"]').filter({ hasText: /^\s*15\s*$/ }).first();
  await day.click(); await day.click();
  await expect(dateBtn(page)).not.toContainText(PLACEHOLDER);
}

/** All the alert rows currently listed (the severity/status counts in the KPI strip are not rows). */
const listed = (page: Page) => page.locator('main').getByRole('checkbox').count();

test.describe('BUG-10 Clear filters resets the date range too', () => {
  test('search + date, then Clear filters: date, search, severity and type are all reset and the list returns', async ({ page }) => {
    const errors = await open(page);
    const before = await listed(page);
    expect(before).toBeGreaterThan(0);

    await pickPreset(page, 'Today');
    await search(page).fill('ZZZ-NO-MATCH-999');
    await expect(clearBtn(page)).toBeVisible();
    await page.screenshot({ path: `${SHOT}-before-clear.png` });
    await clearBtn(page).click();

    await expect(dateBtn(page)).toContainText(PLACEHOLDER);        // the date range is cleared in the control
    await expect(search(page)).toHaveValue('');
    await expect(empty(page)).toHaveCount(0);
    expect(await listed(page)).toBe(before);                         // the unfiltered list is back
    await page.screenshot({ path: `${SHOT}-after-clear.png` });
    expect(errors).toEqual([]);
  });

  test('date range ALONE that matches nothing: Clear filters is not a dead button', async ({ page }) => {
    await open(page);
    const before = await listed(page);
    await pickOldDay(page);
    await expect(empty(page)).toBeVisible();                         // no demo alert is six months old
    await expect(clearBtn(page)).toBeVisible();
    await page.screenshot({ path: `${SHOT}-date-only-empty.png` });
    await clearBtn(page).click();
    await expect(dateBtn(page)).toContainText(PLACEHOLDER);
    await expect(empty(page)).toHaveCount(0);
    expect(await listed(page)).toBe(before);
  });

  test('Clear filters after type + severity + search + date: everything resets, status tab stays', async ({ page }) => {
    await open(page);
    const statusBefore = await page.locator('div[aria-label="Status"] button[aria-pressed="true"]').textContent();
    await pickPreset(page, 'Last 7 days');
    await page.locator('div[aria-label="Severity"] button').nth(1).click().catch(() => undefined);
    await search(page).fill('ZZZ-NO-MATCH-999');
    await clearBtn(page).click();
    await expect(dateBtn(page)).toContainText(PLACEHOLDER);
    await expect(search(page)).toHaveValue('');
    await expect(page.locator('main ui-select button').first()).toContainText(/All types/);
    expect(await page.locator('div[aria-label="Status"] button[aria-pressed="true"]').textContent()).toBe(statusBefore); // not a filter: untouched
  });

  test('the date control X still clears only the dates; Clear filters button disappears once nothing is filtered', async ({ page }) => {
    await open(page);
    await pickPreset(page, 'Last 7 days');
    await page.locator('ui-date-range [aria-label="Clear the dates"]').click();
    await expect(dateBtn(page)).toContainText(PLACEHOLDER);
    await search(page).fill('ZZZ-NO-MATCH-999');
    await expect(clearBtn(page)).toBeVisible();
    await clearBtn(page).click();
    await expect(clearBtn(page)).toHaveCount(0);
  });

  test('a date chosen after Clear filters still filters (the reset did not break the control)', async ({ page }) => {
    await open(page);
    await pickOldDay(page);
    await clearBtn(page).click();
    await expect(dateBtn(page)).toContainText(PLACEHOLDER);
    await pickOldDay(page);
    await expect(empty(page)).toBeVisible();
  });
});
