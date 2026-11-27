import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-18 (re-scoped from evidence, 2026-11-26): the old report counted 14 "containerOverflow" cases, but nothing was ever unreachable:
// the document never overflows sideways and every control can be scrolled to. What users actually hit is that the right-most column of a
// wide table (the row actions) is cut off or hidden until they find the sideways scroll bar, e.g. "Acknowledge" on /alerts at 1366x768.
// Criterion tested here: before any scrolling, no button, link or input is cut off by a horizontally scrolling or clipping ancestor.
// One test per page (independent); each test loops over the four reported viewports with soft assertions so every failure is listed.
// Alert pop-ups are switched off: they are a separate, transient overlay (BUG-17 note) and would hide controls unpredictably.
const VIEWPORTS = [[1366, 768], [1280, 720], [1024, 768], [768, 1024]] as const;
const PAGES: { name: string; path: string; tab?: string; waitFor: string }[] = [
  { name: 'alerts', path: '/alerts', waitFor: 'cdk-virtual-scroll-viewport div[style]' },
  { name: 'alerts-register', path: '/alerts/register', waitFor: 'table tbody tr' },
  { name: 'alerts-sla', path: '/alerts/sla', waitFor: 'table' },
  { name: 'alerts-shift-log', path: '/alerts/shift-log', waitFor: '#log-text' },
  { name: 'alerts-contacts', path: '/alerts/contacts', waitFor: 'main' },
  { name: 'devices', path: '/devices', waitFor: 'dop-devices-tab table tbody tr' },
  { name: 'devices-tickets', path: '/devices', tab: 'Tickets', waitFor: 'dop-tickets-tab table tbody tr' },
  { name: 'devices-installs', path: '/devices', tab: 'Installations', waitFor: 'dop-installs-tab table tbody tr' },
  { name: 'dashboard-heatmaps', path: '/dashboard/heatmaps', waitFor: 'main' },
  { name: 'dashboard-zones', path: '/dashboard/zones', waitFor: 'main' },
  { name: 'reports-schedules', path: '/reports/schedules', waitFor: 'main' },
  { name: 'reports-mis-builder', path: '/reports/mis-builder', waitFor: 'main' },
  { name: 'reports-home', path: '/reports', waitFor: 'main' },
  { name: 'settings-access-control', path: '/settings/access-control', waitFor: 'ul[aria-label="Roles list"] li' },
  { name: 'settings-privacy', path: '/settings/privacy', waitFor: 'main' },
  { name: 'settings-alert-rules', path: '/settings/alert-rules', waitFor: 'main' },
];

/** Controls inside <main> that are cut off sideways (by a scrolling/clipping ancestor) before any scrolling. */
const clipped = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const els = Array.from(document.querySelectorAll<HTMLElement>('main a[href], main button, main input, main select, main textarea, main [role="button"], main [role="tab"]'));
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
    let left = 0, right = innerWidth;
    for (let p: HTMLElement | null = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowX !== 'visible') { const pr = p.getBoundingClientRect(); left = Math.max(left, pr.left); right = Math.min(right, pr.right); }
    }
    const hidden = Math.max(0, left - r.left) + Math.max(0, r.right - right);
    if (hidden > 1) out.push(`${(el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.textContent ?? el.tagName).trim().slice(0, 28)} (${Math.round(hidden)}px of ${Math.round(r.width)})`);
  }
  return out;
});

for (const p of PAGES) {
  test(`BUG-18 ${p.name}: no control is cut off sideways at 1366, 1280, 1024 or 768 wide`, async ({ page }) => {
    test.setTimeout(150000);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
    await page.addInitScript(() => { try { localStorage.setItem('dop.alertPopupMode', 'off'); } catch { /* ignore */ } });
    await loginAs(page, DEMO_ACCOUNTS[0]);
    await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
    // /alerts needs about 968px for its seven columns: it fits at 1366 and 1280 and scrolls sideways (by design, all actions reachable,
    // see the real-pointer tests below) at 1024 and 768. Every other page must have no cut-off control at any of the four sizes.
    const sizes = p.name === 'alerts' ? VIEWPORTS.slice(0, 2) : VIEWPORTS;
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(p.path, { waitUntil: 'domcontentloaded' });
      if (p.tab) await page.locator(`ui-tabs button:has-text("${p.tab}")`).click();
      await page.locator(p.waitFor).first().waitFor({ state: 'visible', timeout: 20000 });
      await page.waitForTimeout(600);
      const cut = await clipped(page);
      expect.soft(cut, `${p.name} @${w}x${h}: controls cut off sideways`).toEqual([]);
      if (cut.length) await page.screenshot({ path: `qa-evidence/bug18-${p.name}-${w}x${h}-before.png` });
    }
    expect(errors).toEqual([]);
  });
}

// ---------------------------------------------------------------------------------------------------------------------------
// /alerts was worse than the other pages: a real pointer could not click the row actions at all ("<div class=ui-scroll
// overflow-x-auto> intercepts pointer events", also the reason the old phase2b-03 probe timed out on "Open an incident").
// Cause: the virtual list scrolled sideways inside a wrapper whose min-width (1000px) was smaller than the columns' real minimum.
// Playwright's trial click uses the same hit test as a real click, without performing it.
async function alertsPage(page: Page, user: string, w: number, h: number) {
  await page.addInitScript(() => { try { localStorage.setItem('dop.alertPopupMode', 'off'); } catch { /* ignore */ } });
  await page.setViewportSize({ width: w, height: h });
  await loginAs(page, DEMO_ACCOUNTS.find(a => a.username === user)!);
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  await page.goto('/alerts');
  await page.locator('a[aria-label^="View "]').first().waitFor({ timeout: 20000 });
}

for (const [w, h] of VIEWPORTS) {
  test(`BUG-18 alerts @${w}x${h}: a real pointer can reach Acknowledge, View on the map and Open an incident (admin)`, async ({ page }) => {
    await alertsPage(page, 'demo', w, h);
    const row = page.locator('cdk-virtual-scroll-viewport div[style*="height"]').first();
    for (const target of [row.getByRole('button', { name: 'Acknowledge' }), row.locator('a[aria-label^="View "]'), row.locator('a[title="Open an incident"]')]) {
      await target.click({ trial: true, timeout: 8000 });
    }
  });
}

test('BUG-18 alerts @1024x768: viewer can reach View on the map (read-only role, no write actions)', async ({ page }) => {
  await alertsPage(page, 'viewer', 1024, 768);
  const row = page.locator('cdk-virtual-scroll-viewport div[style*="height"]').first();
  await row.locator('a[aria-label^="View "]').click({ trial: true, timeout: 8000 });
  await expect(row.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0);
  await expect(row.locator('a[title="Open an incident"]')).toHaveCount(0);
});

test('BUG-18 alerts @1024x768: the header and the rows scroll sideways together (one scroller)', async ({ page }) => {
  await alertsPage(page, 'demo', 1024, 768);
  const { head, rowEnd } = await page.evaluate(() => {
    const wrap = document.querySelector('div.ui-scroll.overflow-x-auto') as HTMLElement;
    wrap.scrollLeft = wrap.scrollWidth;                       // far right
    const header = Array.from(wrap.querySelectorAll('span')).find(s => s.textContent?.trim() === 'Actions') as HTMLElement;
    const cell = document.querySelector('cdk-virtual-scroll-viewport div[style*="height"] > span:last-child') as HTMLElement; // same grid column as the header
    return { head: header.getBoundingClientRect().right, rowEnd: cell.getBoundingClientRect().right };
  });
  expect(Math.abs(head - rowEnd), 'header "Actions" and the last row action end at the same x').toBeLessThanOrEqual(2);
});

test('BUG-18 alerts @1366x768: all row actions are fully visible without any sideways scrolling', async ({ page }) => {
  await alertsPage(page, 'demo', 1366, 768);
  const sideways = await page.evaluate(() => Array.from(document.querySelectorAll('main *')).some(e => {
    const cs = getComputedStyle(e);
    return /(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 300 && e.closest('cdk-virtual-scroll-viewport, div.ui-scroll.overflow-x-auto');
  }));
  expect(sideways, 'the alerts table needs no sideways scroll at 1366 wide').toBe(false);
});
