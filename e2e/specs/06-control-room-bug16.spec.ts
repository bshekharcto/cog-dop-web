import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-16: (a) vehicle list row height must equal the CDK itemSize (no cumulative scroll drift);
//         (b) Escape must leave Full View (and still clear a selected vehicle).
const SHOT = 'qa-evidence/bug16';

async function open(page: Page): Promise<{ errors: string[] }> {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 200)}`));
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto('/control-room');
  await page.locator('app-vehicle-list button').first().waitFor({ state: 'visible' });
  return { errors };
}

const fullBtn = (page: Page) => page.locator('button:has-text("Full View")');
const exitBtn = (page: Page) => page.locator('button:has-text("Exit Full")');
const selected = (page: Page) => page.evaluate(() => new URL(location.href).searchParams.get('vehicle'));

test.describe('BUG-16a vehicle list row height = itemSize', () => {
  test('rows are 62px apart and the list ends exactly where the scroll space ends', async ({ page }) => {
    const { errors } = await open(page);
    const vp = page.locator('app-vehicle-list cdk-virtual-scroll-viewport');
    const rows = page.locator('app-vehicle-list button');

    const geo = () => rows.evaluateAll(els => els.map(e => e.getBoundingClientRect()).slice(0, 6).map((r, i, a) => (i ? r.top - a[i - 1].top : null)).slice(1));
    expect((await geo()).every(s => s === 62)).toBe(true);
    expect(await rows.first().evaluate(e => e.getBoundingClientRect().height)).toBe(62);

    // top -> bottom: the spacer is itemSize * N; with a 60/62 mismatch the last row misses the bottom by ~2px per row.
    const bottomGap = async () => vp.evaluate(el => {
      const v = el.getBoundingClientRect();
      const last = [...el.querySelectorAll('button')].pop()!.getBoundingClientRect();
      return Math.round(v.bottom - last.bottom);
    });
    const total = await vp.evaluate(el => el.scrollHeight);
    const n = total / 62;
    expect(Number.isInteger(n), `scrollHeight ${total} must be a whole number of 62px rows`).toBe(true);
    expect(n).toBeGreaterThan(100);

    await vp.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.waitForTimeout(400);
    expect(Math.abs(await bottomGap())).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${SHOT}-list-bottom.png` });

    // middle: the first rendered row must sit on a 62px grid line
    await vp.evaluate(el => { el.scrollTop = 62 * 150; });
    await page.waitForTimeout(400);
    const off = await vp.evaluate(el => {
      const v = el.getBoundingClientRect();
      const first = el.querySelector('button')!.getBoundingClientRect();
      return Math.round((first.top - v.top + el.scrollTop) % 62);
    });
    expect([0, 61, 1]).toContain(off);

    // and back to the top
    await vp.evaluate(el => { el.scrollTop = 0; });
    await page.waitForTimeout(400);
    expect(await rows.first().evaluate(e => Math.round(e.getBoundingClientRect().top - (e.closest('cdk-virtual-scroll-viewport') as HTMLElement).getBoundingClientRect().top))).toBe(0);
    expect(errors.filter(e => e.startsWith('pageerror'))).toEqual([]);
  });
});

test.describe('BUG-16b Escape and Full View', () => {
  test('existing controls still enter and leave Full View', async ({ page }) => {
    await open(page);
    await fullBtn(page).click();
    await expect(exitBtn(page)).toBeVisible();
    await page.screenshot({ path: `${SHOT}-full-view.png` });
    await exitBtn(page).click();
    await expect(fullBtn(page)).toBeVisible();
  });

  test('Escape in Full View with no vehicle selected leaves Full View', async ({ page }) => {
    await open(page);
    await fullBtn(page).click();
    await expect(exitBtn(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(fullBtn(page)).toBeVisible();
    await expect(exitBtn(page)).toHaveCount(0);
    await page.screenshot({ path: `${SHOT}-escape-full-only.png` });
  });

  test('Escape in Full View with a vehicle selected leaves Full View and clears the selection', async ({ page }) => {
    await open(page);
    await page.locator('app-vehicle-list button').first().click();
    await page.locator('app-vehicle-detail').waitFor({ state: 'visible' });
    expect(await selected(page)).not.toBeNull();
    await fullBtn(page).click();
    await expect(exitBtn(page)).toBeVisible();
    await page.screenshot({ path: `${SHOT}-full-with-selection-before.png` });
    await page.keyboard.press('Escape');
    await expect(fullBtn(page)).toBeVisible();
    await expect.poll(() => selected(page)).toBeNull();
    await expect(page.locator('app-vehicle-detail')).toHaveCount(0);
    await page.screenshot({ path: `${SHOT}-full-with-selection-after.png` });
  });

  test('Escape without Full View still just clears a selected vehicle', async ({ page }) => {
    await open(page);
    await page.locator('app-vehicle-list button').first().click();
    await page.locator('app-vehicle-detail').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await expect.poll(() => selected(page)).toBeNull();
    await expect(fullBtn(page)).toBeVisible();
    await expect(exitBtn(page)).toHaveCount(0);
  });
});
