import { test, expect } from '@playwright/test';

// BUG-02: one failed /dop/fleet poll must not kill the poll stream (live mode, API mocked; no backend needed).
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA Live', Roles: ['HQ_ADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
const FLEET = { serverTime: Date.now(), receivedAt: 0, vehicles: [], counts: { running: 0, idle: 0, halted: 0, offline: 0 }, alerts: { open: 0, critical: 0, unacknowledged: [] } };

test('fleet polling survives one HTTP 500 and recovers on the next ticks', async ({ page }) => {
  test.setTimeout(90_000);
  const statuses: number[] = [];
  let failNext = false;
  let sockets = 0;
  page.on('websocket', () => sockets++);
  await page.route('http://localhost:8080/**', route => {
    const url = route.request().url();
    if (url.endsWith('/auth/login')) return route.fulfill({ json: { token: TOKEN } });
    if (url.includes('/dop/fleet')) {
      const status = failNext ? 500 : 200;
      failNext = false;
      statuses.push(status);
      return status === 500 ? route.fulfill({ status, json: { message: 'boom' } }) : route.fulfill({ json: FLEET });
    }
    return route.fulfill({ json: {} });
  });

  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/dashboard/);

  // Reload with a fake clock so the 15 s poll timer can be stepped without waiting.
  await page.clock.install();
  await page.goto('/dashboard');
  await expect.poll(() => statuses.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  await page.waitForTimeout(2_000); // let the start-up requests settle

  // Steady state: fail exactly the next timer poll, then expect two more polls.
  const base = statuses.length;
  const socketsBefore = sockets;
  failNext = true;
  for (const n of [1, 2, 3]) {
    await page.clock.runFor(16_000);
    await expect.poll(() => statuses.length, { message: `poll #${n} after arming never happened`, timeout: 10_000 }).toBeGreaterThanOrEqual(base + n);
  }
  expect(statuses.slice(base, base + 3)).toEqual([500, 200, 200]);
  expect(sockets, 'a failed poll must not reopen the Boson WebSocket').toBe(socketsBefore);
});
