import { test, expect, Page } from '@playwright/test';

// BUG-03: in live mode a failed schedule load/save/delete must be shown as an error, never faked as success.
// API is mocked (no backend needed); tokens are unsigned QA tokens.
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA Live', Roles: ['HQ_ADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
const SEED = { id: 7, reportCode: 'punctuality', routeFilter: null, frequency: 'DAILY', timeOfDay: '07:00:00', recipients: 'a@example.in', active: true };

interface Server { rows: typeof SEED[]; get: number; post: number; del: number }

async function setup(page: Page, srv: Server): Promise<void> {
  await page.route('http://localhost:8080/**', route => {
    const req = route.request();
    const url = req.url();
    const m = req.method();
    if (url.endsWith('/auth/login')) return route.fulfill({ json: { token: TOKEN } });
    if (url.includes('/dop/reports/schedules')) {
      if (m === 'GET') {
        return srv.get === 500 ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: srv.rows });
      }
      if (m === 'POST') {
        if (srv.post !== 200) return route.fulfill({ status: srv.post, json: { message: 'no' } });
        const row = { ...SEED, id: 100 + srv.rows.length, ...JSON.parse(req.postData() ?? '{}') };
        srv.rows.push(row);
        return route.fulfill({ json: row });
      }
      if (m === 'DELETE') {
        if (srv.del !== 200) return route.fulfill({ status: srv.del, json: { message: 'no' } });
        srv.rows = srv.rows.filter(r => !url.endsWith('/' + r.id));
        return route.fulfill({ status: 200, body: '' });
      }
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/dashboard/);
  await page.goto('/reports/schedules');
}

const rows = (page: Page) => page.locator('table tbody tr');
const add = async (page: Page, to: string) => {
  await page.locator('#sched-to').fill(to);
  await page.locator('button:has-text("Add schedule")').click();
};
const cache = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('dop.reportSchedules') ?? '[]').length);

test.describe('BUG-03 report schedule error handling (live mode, mocked API)', () => {
  test('create/delete succeed and persist on the server', async ({ page }) => {
    const srv: Server = { rows: [{ ...SEED }], get: 200, post: 200, del: 200 };
    await setup(page, srv);
    await expect(rows(page)).toHaveCount(1);
    await add(page, 'b@example.in');
    await expect(page.getByText('Schedule added')).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
    expect(srv.rows).toHaveLength(2);
    await page.locator('table tbody button:has-text("Remove")').first().click();
    await page.locator('dop-text-dialog button:has-text("Remove schedule")').click(); // BUG-14 confirmation
    await expect(page.getByText('Schedule removed')).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    expect(srv.rows).toHaveLength(1);
  });

  for (const status of [500, 403]) {
    test(`create fails with ${status}: error toast, no fake row, cache untouched`, async ({ page }) => {
      const srv: Server = { rows: [{ ...SEED }], get: 200, post: status, del: 200 };
      await setup(page, srv);
      await expect(rows(page)).toHaveCount(1);
      const before = await cache(page);
      await add(page, 'b@example.in');
      await expect(page.getByText(status === 403 ? 'You do not have permission to save the schedule.' : 'Could not save the schedule. Try again.')).toBeVisible();
      await page.screenshot({ path: `qa-evidence/bug03-create-${status}-toast.png` });
      await expect(page.getByText('Schedule added')).toHaveCount(0);
      await expect(rows(page)).toHaveCount(1);
      expect(await cache(page)).toBe(before);
      expect(srv.rows).toHaveLength(1);
    });

    test(`delete fails with ${status}: error toast, row stays`, async ({ page }) => {
      const srv: Server = { rows: [{ ...SEED }], get: 200, post: 200, del: status };
      await setup(page, srv);
      await expect(rows(page)).toHaveCount(1);
      await page.locator('table tbody button:has-text("Remove")').first().click();
      await page.locator('dop-text-dialog button:has-text("Remove schedule")').click(); // BUG-14 confirmation
      await expect(page.getByText(status === 403 ? 'You do not have permission to remove the schedule.' : 'Could not remove the schedule. Try again.')).toBeVisible();
      await page.screenshot({ path: `qa-evidence/bug03-delete-${status}-toast.png` });
      await expect(page.getByText('Schedule removed')).toHaveCount(0);
      await expect(rows(page)).toHaveCount(1);
      expect(await cache(page)).toBe(1);
    });
  }

  test('load fails with 500: user is told the list is a saved copy', async ({ page }) => {
    const srv: Server = { rows: [{ ...SEED }], get: 200, post: 200, del: 200 };
    await setup(page, srv); // first load fine -> fills the local mirror
    await expect(rows(page)).toHaveCount(1);
    srv.get = 500;
    await page.goto('/reports/schedules');
    await expect(page.getByText('Could not load schedules from the server. The list below is the last saved copy.')).toBeVisible();
    await page.screenshot({ path: 'qa-evidence/bug03-load-500-toast.png' });
  });
});
