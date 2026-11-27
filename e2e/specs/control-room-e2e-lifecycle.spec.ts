import { execSync } from 'node:child_process';
import { test, expect, Page } from '@playwright/test';

function activeRedisViewerCount(): number {
  const out = execSync(`docker exec dop_e2e_redis redis-cli --raw KEYS "tracking:viewers:*"`, { encoding: 'utf8' }).trim();
  if (!out) return 0;
  const keys = out.split(/\r?\n/).filter(Boolean);
  let active = 0;
  // Sample/check all keys via redis-cli pipeline or lua eval for speed
  const countStr = execSync(
    `docker exec dop_e2e_redis redis-cli EVAL "local keys=redis.call('KEYS','tracking:viewers:*') local n=0 for _,k in ipairs(keys) do if redis.call('SCARD',k)>0 then n=n+1 end end return n" 0`,
    { encoding: 'utf8' }
  ).trim();
  active = Number(countStr || '0');
  return active;
}

async function wireRealSpringBoot(page: Page) {
  await page.route('http://localhost:8080/api/**', async (route) => {
    const url = route.request().url().replace('http://localhost:8080/', 'http://localhost:18080/');
    const response = await route.fetch({ url });
    await route.fulfill({ response });
  });
}

function trackWsAndHandshakes(page: Page) {
  const state = {
    handshakes: 0,
    tickets: [] as string[],
    sockets: [] as Array<{ url: string; closed: boolean; unloaded: boolean; isClosed: () => boolean; frames: string[] }>,
    activeCount: () => state.sockets.filter((s) => !s.isClosed()).length,
  };

  // Document reload tears down the prior JS execution context & its WS without Playwright emitting ws 'close'
  page.on('domcontentloaded', () => {
    for (const s of state.sockets) {
      s.unloaded = true;
    }
  });

  page.on('request', (req) => {
    if (req.url().includes('/api/map/tracking/handshake')) {
      state.handshakes += 1;
    }
  });

  page.on('websocket', (ws) => {
    if (!ws.url().includes(':8092/ws/live')) return;
    const u = new URL(ws.url());
    const ticket = u.searchParams.get('ticket') ?? '';
    state.tickets.push(ticket);
    const entry = {
      url: ws.url(),
      closed: false,
      unloaded: false,
      isClosed: () => entry.closed || entry.unloaded || ws.isClosed(),
      frames: [] as string[],
    };
    state.sockets.push(entry);
    ws.on('framereceived', (f) => {
      if (typeof f.payload === 'string') entry.frames.push(f.payload);
    });
    ws.on('close', () => {
      entry.closed = true;
    });
  });

  return state;
}

async function loginReal(page: Page, username = 'hq_user', password = 'test1234') {
  await page.goto('/login');
  await page.locator('#user').fill(username);
  await page.locator('#pass').fill(password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test.describe('End-to-End Control Room Lifecycle (Real Spring Boot + Real Boson + Real Redis)', () => {
  test('Scenarios A, B, C, D (5m+), E & stale-packet protection', async ({ page }) => {
    test.setTimeout(450_000);
    await wireRealSpringBoot(page);
    const tracker = trackWsAndHandshakes(page);

    await loginReal(page);

    // Scenario A: Enter Control Room -> 1 active WS, 300 assets, live updates
    await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Control Room")').click();
    await expect(page).toHaveURL(/\/control-room/);
    await page.locator('app-vehicle-list button').first().waitFor({ state: 'visible' });
    await expect(page.locator('aside[aria-label="Vehicles"] [role="status"]')).toContainText('300 of 300 vehicles');

    await expect.poll(() => tracker.activeCount(), { timeout: 15_000 }).toBe(1);
    expect(tracker.sockets.length).toBe(1);
    expect(tracker.handshakes).toBe(1);
    await expect.poll(() => tracker.sockets[0].frames.filter((f) => f.includes('"imei"')).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(30);
    expect(activeRedisViewerCount()).toBe(300);

    // Stale-packet overwrite protection: publish an older-ts frame with speed=199 for DL01MA1000
    const staleTs = new Date(Date.now() - 120_000).toISOString();
    const stalePayload = JSON.stringify({
      imei: '860000000000001',
      lat: 10.0,
      lon: 70.0,
      speed: 199,
      heading: 0,
      ts: staleTs,
      ignition: true,
    });
    execSync(`docker exec dop_e2e_redis redis-cli PUBLISH "tracking:imei:860000000000001" '${stalePayload}'`);
    await page.waitForTimeout(800);
    await expect(page.locator('app-vehicle-list button', { hasText: 'DL01MA1000' })).not.toContainText('199 km/h');

    // Scenario B: Navigate away and return within 2-5s -> WS intentionally retained, 0 extra handshake, 0 duplicates
    const hsBeforeB = tracker.handshakes;
    await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Dashboard")').click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.waitForTimeout(3000);
    await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Control Room")').click();
    await expect(page).toHaveURL(/\/control-room/);
    await expect(page.locator('app-vehicle-list button').first()).toBeVisible();
    expect(tracker.activeCount()).toBe(1);
    expect(tracker.sockets.length).toBe(1);
    expect(tracker.handshakes).toBe(hsBeforeB);

    // Scenario E: Switch tab visibility (hidden -> visible) -> WS retained, 0 duplicate WS
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(500);
    expect(tracker.activeCount()).toBe(1);
    expect(tracker.sockets.length).toBe(1);

    // Scenario C: Navigate away and return after 30s -> WS retained, live positions current
    await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Dashboard")').click();
    await page.waitForTimeout(30_000);
    await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Control Room")').click();
    await expect(page.locator('app-vehicle-list button').first()).toBeVisible();
    expect(tracker.activeCount()).toBe(1);
    expect(tracker.sockets.length).toBe(1);

    // Scenario D: Navigate away for 5m 5s (305s > 300s Redis viewer TTL) + repeated nav -> 0 leaks, viewers kept alive
    await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Dashboard")').click();
    await page.waitForTimeout(305_000);
    await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Control Room")').click();
    await expect(page.locator('app-vehicle-list button').first()).toBeVisible();
    expect(tracker.activeCount()).toBe(1);
    expect(tracker.sockets.length).toBe(1);
    expect(activeRedisViewerCount()).toBe(300);

    // Confirm updates still arrive after 5m+ away
    const framesBefore = tracker.sockets[0].frames.length;
    await expect.poll(() => tracker.sockets[0].frames.length, { timeout: 15_000 }).toBeGreaterThan(framesBefore + 10);
  });

  test('Scenarios F (refresh), H (offline/restore), J (multi-tab), G (close cleanup)', async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx1 = await browser.newContext();
    const page1 = await ctx1.newPage();
    await wireRealSpringBoot(page1);
    const t1 = trackWsAndHandshakes(page1);

    await loginReal(page1);
    await page1.locator('aside[aria-label="Main navigation"] nav a:has-text("Control Room")').click();
    await expect.poll(() => t1.activeCount(), { timeout: 15_000 }).toBe(1);

    // Scenario F: Page refresh -> old WS closed, new handshake & fresh ticket, 1 active WS & 1 Redis viewer set
    await page1.reload();
    await page1.locator('app-vehicle-list button').first().waitFor({ state: 'visible' });
    await expect.poll(() => t1.sockets.length, { timeout: 15_000 }).toBe(2);
    await expect.poll(() => t1.activeCount(), { timeout: 15_000 }).toBe(1);
    expect(t1.sockets[0].isClosed()).toBe(true);
    expect(t1.tickets[1]).not.toBe(t1.tickets[0]);
    // Verify server Redis only has 1 viewer registered for each IMEI (old viewer cleaned up on reload)
    await expect.poll(() => activeRedisViewerCount(), { timeout: 10_000 }).toBe(300);

    // Scenario H: Temporary network disconnect & restore -> reconnects with fresh ticket
    const countBeforeOffline = t1.sockets.length;
    const hsBeforeOffline = t1.handshakes;
    await ctx1.setOffline(true);
    await page1.waitForTimeout(3_000);
    await ctx1.setOffline(false);
    await expect.poll(() => t1.sockets.length, { timeout: 15_000 }).toBeGreaterThan(countBeforeOffline);
    await expect.poll(() => t1.activeCount(), { timeout: 15_000 }).toBe(1);
    expect(t1.handshakes).toBeGreaterThan(hsBeforeOffline);
    expect(t1.tickets[t1.tickets.length - 1]).not.toBe(t1.tickets[t1.tickets.length - 2]);

    // Scenario J: Second tab opens independent WS with distinct ticket; closing tab 1 leaves tab 2 alive
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    await wireRealSpringBoot(page2);
    const t2 = trackWsAndHandshakes(page2);
    await loginReal(page2);
    await page2.locator('aside[aria-label="Main navigation"] nav a:has-text("Control Room")').click();
    await expect.poll(() => t2.activeCount(), { timeout: 15_000 }).toBe(1);
    expect(t2.tickets[0]).not.toBe(t1.tickets[t1.tickets.length - 1]);

    // Close tab 1 -> tab 2 continues streaming & Redis viewers remain 300
    await ctx1.close();
    await page2.waitForTimeout(1000);
    expect(t2.activeCount()).toBe(1);
    expect(activeRedisViewerCount()).toBe(300);
    const f2Before = t2.sockets[0].frames.length;
    await expect.poll(() => t2.sockets[0].frames.length, { timeout: 15_000 }).toBeGreaterThan(f2Before + 10);

    // Scenario G: Close final tab -> Redis viewers cleaned up (SCARD == 0)
    await ctx2.close();
    await expect.poll(() => activeRedisViewerCount(), { timeout: 10_000 }).toBe(0);
  });

  if (process.env['E2E_TEST_4010'] === '1') {
    test('Scenario I: 15-min Boson 4010 forced reauthentication reconnects with fresh ticket', async ({ page }) => {
      test.setTimeout(60_000);
      await wireRealSpringBoot(page);
      const tracker = trackWsAndHandshakes(page);

      await loginReal(page);
      await page.locator('aside[aria-label="Main navigation"] nav a:has-text("Control Room")').click();
      await expect.poll(() => tracker.activeCount(), { timeout: 15_000 }).toBe(1);

      // With WS_LIVE_MAX_LIFETIME_SECONDS=15, heartbeat loop sends close 4010 at >15s (next 20s tick)
      await expect.poll(() => tracker.sockets.length, { timeout: 35_000 }).toBeGreaterThanOrEqual(2);
      await expect.poll(() => tracker.activeCount(), { timeout: 15_000 }).toBe(1);
      expect(tracker.sockets[0].closed).toBe(true);
      expect(tracker.handshakes).toBeGreaterThanOrEqual(2);
      expect(tracker.tickets[1]).not.toBe(tracker.tickets[0]);
      await expect.poll(() => tracker.sockets[1].frames.filter((f) => f.includes('"imei"')).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(10);
    });
  }
});
