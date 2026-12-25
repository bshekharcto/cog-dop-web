import { test, expect, Page } from '@playwright/test';

const picker = (page: Page) => page.locator('header button[aria-label="Circle"]');

async function login(page: Page, user = 'demo') {
  await page.goto('/login');
  await page.locator('input[autocomplete="username"]').fill(user);
  await page.locator('input[autocomplete="current-password"]').fill('1234');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/dashboard/);
}

async function go(page: Page, label: string) {
  await page.locator(`aside[aria-label="Main navigation"] a:has-text("${label}"), aside[aria-label="Main navigation"] a[aria-label="${label}"]`).first().click();
}

async function choose(page: Page, circle: string) {
  await picker(page).click();
  await page.locator('[role="option"]', { hasText: circle }).first().click();
  await expect(picker(page)).toContainText(circle);
}

const count = (page: Page) => page.locator('aside[aria-label="Vehicles"] [role="status"]').first().innerText();

test('one circle picker in the header, kept across screens and applied to the Control Room', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', e => errors.push(e.message));
  await login(page);

  await go(page, 'Control Room');
  await expect.poll(() => count(page)).toMatch(/of [1-9]\d* vehicles/);
  const all = await count(page);
  await choose(page, 'Delhi');
  await expect.poll(() => count(page)).not.toBe(all);
  const delhi = await count(page);

  for (const screen of ['Dashboard', 'Hub & Trips', 'Alerts & Incidents', 'Device Health', 'Reports']) {
    await go(page, screen);
    await expect(picker(page)).toContainText('Delhi');
    await expect(page.locator('ui-select button[aria-label="Circle"]')).toHaveCount(1); // no second, page-level picker
  }

  // changed on another screen, the Control Room follows
  await choose(page, 'All circles');
  await go(page, 'Control Room');
  await expect.poll(() => count(page)).toBe(all);
  expect(delhi).not.toBe(all);
  expect(errors).toEqual([]);
});

test('an open page is rebuilt for the new circle; Settings and Help have no picker', async ({ page }) => {
  await login(page);
  await go(page, 'Device Health');
  const rows = () => page.locator('main tbody tr').count();
  await expect.poll(rows).toBeGreaterThan(0);
  const before = await page.locator('main').innerText();
  await choose(page, 'Delhi');
  await expect.poll(() => page.locator('main').innerText()).not.toBe(before);
  await expect.poll(rows).toBeGreaterThan(0);

  await go(page, 'Alert rules');
  await expect(picker(page)).toHaveCount(0);
  await page.goto('/help');
  await expect(picker(page)).toHaveCount(0);
});
