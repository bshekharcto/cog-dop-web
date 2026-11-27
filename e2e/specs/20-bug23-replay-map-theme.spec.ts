import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PNG } = require('playwright-core/lib/utilsBundle'); // PNG decoder that ships with Playwright

// BUG-23 (reported): "MapLibre canvas renders solid black in the dark theme screenshot".
//   Investigation (headed AND headless Chromium, real network): NOT a defect. The old screenshot was taken ~400 ms after the
//   replay controls appeared, before the map style and tiles had loaded (the light screenshot was equally blank); the dark style's
//   plain background is #0c0c0c. Once loaded (< 2 s) both themes draw tiles, the planned route, the trail and the event markers.
//   The first two tests below are a GUARD for that conclusion (they pass on the original code) and check pixels, not just "page loaded".
// BUG-29 (new, found while investigating): switching theme while a replay is open rebuilds the map but the vehicle marker was
//   left on the destroyed map, so it vanished. The BUG-29 tests fail on the original code.
// Needs internet for the OpenFreeMap tiles (the style is remote); the demo data itself is offline.
const SHOT = 'qa-evidence/bug23-';
const MARKER = '[aria-label="Vehicle position"]';

async function openReplay(page: Page, theme: 'light' | 'dark') {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 160)));
  await page.setViewportSize({ width: 1366, height: 768 });
  await loginAs(page, DEMO_ACCOUNTS[0]);
  if (theme === 'dark') await page.locator('header button[aria-label="Switch to dark mode"]').click();
  await page.goto('/trips/list', { waitUntil: 'domcontentloaded' });
  await page.locator('ui-tabs button:has-text("Completed")').click();
  await page.waitForTimeout(300);
  await page.locator('ui-grid .ag-center-cols-container .ag-row').first().click();
  await page.locator('app-replay-controls').waitFor({ state: 'visible' });
  return errors;
}

/** MapLibre state of the replay map, read from the component (the map is created outside Angular). */
const mapState = (page: Page) => page.evaluate(() => {
  const el = document.querySelector('ui-map') as Element;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const m = (window as any).ng.getComponent(el).map();
  if (!m) return { ready: false as const };
  return {
    ready: true as const, loaded: !!m.loaded(), tiles: !!m.areTilesLoaded(), layers: (m.getStyle()?.layers ?? []).length,
    planned: !!m.getLayer('planned'), trail: !!m.getLayer('trail'),
    events: m.getLayer('events') ? (m.queryRenderedFeatures({ layers: ['events'] }) as unknown[]).length : -1,
    markers: el.querySelectorAll('[aria-label="Vehicle position"]').length,
  };
});
type Ready = Extract<Awaited<ReturnType<typeof mapState>>, { ready: true }>;
const loaded = async (page: Page): Promise<Ready> => {
  await expect.poll(async () => { const s = await mapState(page); return s.ready && s.loaded && s.tiles; }, { timeout: 30000, intervals: [250] }).toBe(true);
  return (await mapState(page)) as Ready;
};

/** How many colours the map uses and how much of it is one flat colour: a blank canvas is ~100% one colour. */
async function flatness(page: Page) {
  const png = PNG.sync.read(await page.locator('ui-map').screenshot());
  const seen = new Map<number, number>();
  for (let i = 0; i < png.data.length; i += 4) {
    const k = (png.data[i] << 16) | (png.data[i + 1] << 8) | png.data[i + 2];
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return { colours: seen.size, topShare: Math.max(...seen.values()) / (png.data.length / 4) };
}

for (const theme of ['light', 'dark'] as const) {
  test(`BUG-23 guard: the replay map draws tiles, route, events and the vehicle in the ${theme} theme once loaded`, async ({ page }) => {
    const errors = await openReplay(page, theme);
    const s = await loaded(page);
    expect(s.planned && s.trail).toBe(true);
    expect(s.events).toBeGreaterThan(0);
    await expect(page.locator(MARKER)).toHaveCount(1);
    const f = await flatness(page);
    expect(f.colours, 'a loaded map has many colours (tiles, labels, route)').toBeGreaterThan(400);
    expect(f.topShare, 'the map is not one flat colour').toBeLessThan(0.93);
    await page.screenshot({ path: `${SHOT}replay-${theme}-loaded.png` });
    expect(errors).toEqual([]);
  });
}

test('BUG-29: switching theme while a replay is open keeps the vehicle marker, in both directions, exactly once', async ({ page }) => {
  const errors = await openReplay(page, 'light');
  await loaded(page);
  await expect(page.locator(MARKER)).toHaveCount(1);
  await page.locator('header button[aria-label="Switch to dark mode"]').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset['theme'])).toBe('dark');
  const dark = await loaded(page);
  expect(dark.planned && dark.trail && dark.events > 0).toBe(true);        // these were already re-added
  await expect(page.locator(MARKER)).toHaveCount(1);                       // the bug: 0
  await page.screenshot({ path: `${SHOT}replay-switched-to-dark.png` });
  await page.locator('header button[aria-label="Switch to light mode"]').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset['theme'])).toBe('light');
  await loaded(page);
  await expect(page.locator(MARKER)).toHaveCount(1);
  await page.screenshot({ path: `${SHOT}replay-switched-back-light.png` });
  expect(errors).toEqual([]);
});

test('BUG-29: after a theme switch the vehicle still follows the playback position', async ({ page }) => {
  await openReplay(page, 'light');
  await loaded(page);
  await page.locator('header button[aria-label="Switch to dark mode"]').click();
  await loaded(page);
  await expect(page.locator(MARKER)).toHaveCount(1);
  const clock = page.locator('app-replay-controls').getByText(/^\d\d:\d\d:\d\d$/).first();
  const before = (await clock.innerText()).trim();
  await page.getByRole('button', { name: /^Play$/ }).click();
  await expect.poll(async () => (await clock.innerText()).trim(), { timeout: 15000 }).not.toBe(before);
  await page.getByRole('button', { name: /Pause/ }).click();
  await expect(page.locator(MARKER)).toHaveCount(1);
  const box = await page.locator(MARKER).boundingBox();
  const map = await page.locator('ui-map').boundingBox();
  expect(box && map && box.x >= map.x && box.x + box.width <= map.x + map.width && box.y >= map.y && box.y + box.height <= map.y + map.height).toBe(true);
});

test('BUG-29 control: opening the replay already in the dark theme shows the vehicle (unchanged behaviour)', async ({ page }) => {
  await openReplay(page, 'dark');
  await loaded(page);
  await expect(page.locator(MARKER)).toHaveCount(1);
});
