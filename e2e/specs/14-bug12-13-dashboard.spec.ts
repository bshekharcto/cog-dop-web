import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-12: the "Critical / Unauthorised" KPI count must equal the event list it opens.
// BUG-13: "Refresh" must also refresh the Dispatch Attention Deck, not only the KPIs.
const SHOT = 'qa-evidence';
const watch = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  return errors;
};
// Demo data keeps only the newest 150 events, which hides the non-critical unauthorised ones for scope 'all'; a single circle shows all 5.
const scopeKerala = (page: Page) => page.addInitScript(() => localStorage.setItem('dop.circle', 'Kerala'));
const num = async (t: Promise<string | null>) => Number(((await t) ?? '').replace(/\D/g, ''));

for (const [w, h] of [[1366, 768], [1024, 768]] as const) {
  test(`BUG-12 KPI count matches opened list @${w}`, async ({ page }) => {
    const errors = watch(page);
    await page.setViewportSize({ width: w, height: h });
    await loginAs(page, DEMO_ACCOUNTS[0]);
    await scopeKerala(page);
    await page.goto('/dashboard/zones');
    const kpi = page.getByRole('button', { name: /Critical \/ Unauthorised/ });
    await expect(kpi).toBeVisible();
    const n = await num(kpi.locator('span.text-2xl').textContent());
    expect(n).toBeGreaterThan(0);
    await kpi.click();
    const tab = page.getByRole('tab', { name: /Zone events/ });
    await expect(tab.locator('.ui-tab-count')).toHaveText(String(n)); // tab count = rows in the list
    // every row is critical or unauthorised, and the grid really lists them all
    const info = await page.locator('ui-grid .ag-center-cols-container .ag-row').evaluateAll(r => r.map(x => x.textContent ?? ''));
    expect(info.length).toBe(Math.min(n, 10));
    for (const t of info) expect(/Critical|Unauthorised/.test(t)).toBe(true);
    await page.screenshot({ path: `${SHOT}/bug12-${w}-after.png` });
    expect(errors).toEqual([]);
  });
}

test('BUG-12 changing a pill after the KPI click leaves the combined view', async ({ page }) => {
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await scopeKerala(page);
  await page.goto('/dashboard/zones');
  const kpi = page.getByRole('button', { name: /Critical \/ Unauthorised/ });
  const n = await num(kpi.locator('span.text-2xl').textContent());
  await kpi.click();
  await page.getByRole('radio', { name: 'Delayed' }).or(page.getByRole('button', { name: 'Delayed' })).first().click();
  const count = page.getByRole("tab", { name: /Zone events/ }).locator(".ui-tab-count");
  await expect(page.locator("ui-grid .ag-center-cols-container")).not.toContainText("Unauthorised entry");
  await page.getByRole('radio', { name: 'All events' }).or(page.getByRole('button', { name: 'All events' })).first().click();
  await expect(count).not.toHaveText(String(n)); // unfiltered again: more events than the KPI
});

test('BUG-13 Refresh also refreshes the Attention Deck', async ({ page }) => {
  const errors = watch(page);
  await page.clock.install({ time: new Date() });
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto('/dashboard');
  const deck = page.getByRole('navigation', { name: 'Dispatch attention deck' });
  const read = () => deck.locator('a[aria-label]').evaluateAll(a => a.map(x => x.getAttribute('aria-label')));
  await expect(deck.locator('a[aria-label]')).toHaveCount(5);
  const before = await read();
  await page.clock.fastForward('30:00'); // the demo feed moves on while the page sits open
  await page.getByRole('button', { name: 'Refresh dashboard data' }).click();
  await expect.poll(read, { message: 'deck must change after Refresh' }).not.toEqual(before);
  await page.screenshot({ path: `${SHOT}/bug13-after.png` });
  expect(errors).toEqual([]);
});
