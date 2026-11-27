import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-17 MIS name limit (60) agrees between input and validation, with a hint.
// BUG-21 Help renders exactly one <main>. BUG-22 landing preview tabs follow the WAI-ARIA arrow-key pattern.
const SHOT = 'qa-evidence/';
const errs = (page: Page) => {
  const e: string[] = [];
  page.on('pageerror', x => e.push(x.message));
  page.on('console', m => m.type() === 'error' && e.push(m.text().slice(0, 200)));
  return e;
};

test.describe('BUG-17 MIS name limit', () => {
  test('input limit equals validation limit, hint visible, advance works at 60', async ({ page }) => {
    const e = errs(page);
    await loginAs(page, DEMO_ACCOUNTS[0]);
    await page.goto('/reports/mis-builder');
    await page.locator('button:has-text("New template")').click();
    await page.locator('app-mis-wizard').waitFor();
    const name = page.locator('#mis-name');
    await expect(name).toHaveAttribute('maxlength', '60');
    await expect(page.locator('#mis-name-hint')).toContainText('60');
    await name.fill('x'.repeat(65));
    expect(await name.inputValue()).toHaveLength(60);
    await expect(page.locator('app-mis-wizard [role="alert"]')).toHaveCount(0);
    await page.locator('app-mis-wizard button:has-text("Next")').click();
    await expect(page.locator('app-mis-wizard button:has-text("Data")')).toHaveAttribute('aria-current', 'step');
    await page.screenshot({ path: SHOT + 'bug17-step2.png' });
    expect(e).toEqual([]);
  });
  test('pop-up overlay check on footer Next (report only)', async ({ page }) => {
    await loginAs(page, DEMO_ACCOUNTS[0]);
    await page.goto('/reports/mis-builder');
    await page.locator('button:has-text("New template")').click();
    await page.locator('#mis-name').fill('Probe');
    const box = await page.locator('app-mis-wizard button:has-text("Next")').boundingBox();
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('app-alert-popups') ? 'popup' : 'ok', { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 });
    console.log('BUG-17 footer overlay probe:', hit);
  });
});

test('BUG-21 help has one main and #help-main still exists', async ({ page }) => {
  const e = errs(page);
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto('/help');
  await page.locator('#help-main').waitFor();
  expect(await page.locator('main').count()).toBe(1);
  await page.screenshot({ path: SHOT + 'bug21-help.png' });
  expect(e).toEqual([]);
});

test('BUG-22 landing tabs keyboard pattern', async ({ page }) => {
  const e = errs(page);
  await page.goto('/landing');
  const tabs = page.locator('[role="tablist"] [role="tab"]');
  await tabs.first().scrollIntoViewIfNeeded();
  await tabs.first().focus();
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toHaveAttribute('tabindex', '0');
  await expect(tabs.first()).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('End');
  await expect(tabs.last()).toBeFocused();
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight'); // wraps
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tabs.first()).toBeFocused();
  await page.screenshot({ path: SHOT + 'bug22-landing.png' });
  expect(e).toEqual([]);
});
