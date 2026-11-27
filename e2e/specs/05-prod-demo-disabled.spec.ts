import { test, expect, Page } from '@playwright/test';

// BUG-06: in a PRODUCTION build demo sign-in must not exist. Run against a served `dist/cog-dop-web/browser`:
//   PROD_URL=http://localhost:4400 npx playwright test e2e/specs/05-prod-demo-disabled.spec.ts
// Every external host is mocked, so nothing reaches the real API or Boson.
const PROD_URL = process.env['PROD_URL'];
test.skip(!PROD_URL, 'set PROD_URL to a served production build');
test.use({ baseURL: PROD_URL });

const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (extra: object): string =>
  `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA', Roles: ['HQ_ADMIN'], exp: Math.floor(Date.now() / 1000) + 3600, ...extra })}.x`;
const FLEET = { serverTime: Date.now(), receivedAt: 0, vehicles: [], counts: { running: 0, idle: 0, halted: 0, offline: 0 }, alerts: { open: 0, critical: 0, unacknowledged: [] } };

interface Calls { login: string[]; api: string[]; ws: number }

async function mock(page: Page, loginStatus: number, token = ''): Promise<Calls> {
  const calls: Calls = { login: [], api: [], ws: 0 };
  await page.routeWebSocket(/boson\.cognecto\.in/, ws => { calls.ws++; void ws.close(); });
  await page.route('https://api.cognecto.com/**', route => {
    const url = route.request().url();
    calls.api.push(url);
    if (url.endsWith('/auth/login')) {
      calls.login.push(route.request().postData() ?? '');
      return loginStatus === 200 ? route.fulfill({ json: { token } }) : route.fulfill({ status: loginStatus, json: { message: 'no' } });
    }
    if (url.includes('/dop/fleet')) return route.fulfill({ json: FLEET });
    return route.fulfill({ json: {} });
  });
  return calls;
}

const signIn = async (page: Page, user: string, pass: string): Promise<void> => {
  await page.goto('/login');
  await page.locator('#user').fill(user);
  await page.locator('#pass').fill(pass);
  await page.locator('form button[type="submit"]').click();
};

test.describe('BUG-06 production build has no demo sign-in', () => {
  for (const user of ['demo', 'cro', 'circle', 'division', 'auditor', 'viewer']) {
    test(`${user}/1234 is sent to the server and refused, not signed in locally`, async ({ page }) => {
      const calls = await mock(page, 401);
      await signIn(page, user, '1234');
      await expect.poll(() => calls.login.length, { timeout: 10_000 }).toBe(1);
      await expect(page).toHaveURL(/login/);
      expect(await page.evaluate(() => localStorage.getItem('dop.token'))).toBeNull();
      await page.screenshot({ path: `qa-evidence/bug06-prod-${user}-refused.png` });
    });
  }

  test('a forged demo:true token does not switch the app to sample data', async ({ page }) => {
    const calls = await mock(page, 401);
    const forged = jwt({ demo: true, demoUser: 'demo', userName: 'Demo HQ Admin' });
    await page.addInitScript(t => localStorage.setItem('dop.token', t), forged);
    await page.goto('/dashboard');
    // sample mode makes zero API calls (spec 01); a real session asks the API for the fleet
    await expect.poll(() => calls.api.some(u => u.includes('/dop/fleet')), { timeout: 10_000 }).toBe(true);
    await page.screenshot({ path: 'qa-evidence/bug06-prod-forged-token.png' });
  });

  test('normal sign-in still works and uses the real API', async ({ page }) => {
    const calls = await mock(page, 200, jwt({}));
    await signIn(page, 'real.user', 'a-real-password');
    await page.waitForURL(/dashboard/);
    await expect.poll(() => calls.api.some(u => u.includes('/dop/fleet')), { timeout: 10_000 }).toBe(true);
    expect(calls.login).toHaveLength(1);
    await page.screenshot({ path: 'qa-evidence/bug06-prod-normal-login.png' });
  });
});
