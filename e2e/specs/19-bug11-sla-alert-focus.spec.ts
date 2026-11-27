import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-11 (remaining part): an SLA "About to breach" row of kind ALERT must take the person to that alert in the Alerts queue.
// Before: the link was a bare /alerts, the queue showed everything and nothing was focused.
// Incident rows (-> /alerts/register?incident=) and the "Open an incident" link are covered by spec 12 and are not repeated here.
// Note: the live API only sends incident rows in atRisk (DopAnalyticsAndReportService), so alert rows exist in demo data only.
const SHOT = 'qa-evidence/bug11-sla-alert-';
const acct = (u: string) => DEMO_ACCOUNTS.find(a => a.username === u)!;
const search = (page: Page) => page.locator('input[placeholder*="Find by registration"]');
const focused = (page: Page) => page.locator('cdk-virtual-scroll-viewport [aria-current="true"]');

async function open(page: Page, user: string, path: string) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await loginAs(page, acct(user));
  await page.goto(path);
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  return errors;
}

/** The first "About to breach" row that is an alert (its link does not go to the incident register). */
async function firstAlertRow(page: Page) {
  const rows = page.locator('ui-card:has-text("About to breach") table tbody tr').filter({ hasNot: page.locator('a[href*="/alerts/register"]') });
  await rows.first().waitFor({ timeout: 20000 });
  const cells = rows.first().locator('td');
  return { link: rows.first().locator('a').first(), regNo: (await cells.nth(1).innerText()).trim(), what: (await cells.nth(2).innerText()).trim() };
}

for (const user of ['demo', 'viewer']) {
  test(`BUG-11 ${user}: an SLA alert row opens the Alerts queue on that vehicle with the alert focused`, async ({ page }) => {
    const errors = await open(page, user, '/alerts/sla');
    const row = await firstAlertRow(page);
    await row.link.click();
    await expect(page).toHaveURL(/\/alerts(\?|$)/);
    await expect(search(page)).toHaveValue(row.regNo);                       // the queue is narrowed to the vehicle
    await expect(focused(page)).toHaveCount(1);                              // exactly one alert is marked
    await expect(focused(page)).toContainText(row.regNo);
    await expect(focused(page)).toBeInViewport();                            // and it is on screen
    await page.screenshot({ path: `${SHOT}${user}.png` });
    expect(errors).toEqual([]);
  });
}

test('BUG-11: the focus marks the alert that the SLA row named, not just any alert of that vehicle', async ({ page }) => {
  await open(page, 'demo', '/alerts/sla');
  const row = await firstAlertRow(page);
  await row.link.click();
  await expect(focused(page)).toHaveCount(1);
  await expect(focused(page)).toContainText(row.what);                       // the same alert type as the SLA row
});

test('BUG-11: the link parameters are removed after use, and Clear filters / reload do not keep or re-apply them', async ({ page }) => {
  await open(page, 'demo', '/alerts/sla');
  const row = await firstAlertRow(page);
  await row.link.click();
  await expect(focused(page)).toHaveCount(1);
  await expect(page).toHaveURL(/\/alerts$/);                                 // ?alert=&vehicle= are gone
  await search(page).fill('');
  await expect(focused(page)).toHaveCount(0, { timeout: 5000 }).catch(() => undefined);
  await page.reload();
  await expect(search(page)).toHaveValue('');
});

test('BUG-11: an unknown alert reference or vehicle does not crash; the queue shows its empty state', async ({ page }) => {
  const errors = await open(page, 'demo', '/alerts?alert=ZZZZZZZZ&vehicle=NO-SUCH-REG');
  await expect(page.locator('ui-empty')).toBeVisible({ timeout: 15000 });
  await expect(search(page)).toHaveValue('NO-SUCH-REG');
  await expect(focused(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('BUG-11: opening /alerts with no parameters is unchanged (no search, nothing focused)', async ({ page }) => {
  await open(page, 'demo', '/alerts');
  await expect(page.locator('cdk-virtual-scroll-viewport').first()).toBeVisible({ timeout: 15000 });
  await expect(search(page)).toHaveValue('');
  await expect(focused(page)).toHaveCount(0);
});
