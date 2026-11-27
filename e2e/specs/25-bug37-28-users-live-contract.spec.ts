import { test, expect, Page } from '@playwright/test';

// BUG-37 and BUG-28 (found 2026-11-26 against the local QA backend). MOCKED-API tests: the fake server follows the REAL backend contract
// (verified live): POST /auth/register needs countryCode and ignores mappedRoles/mappedSites; PUT /user/{id}/mappings saves them;
// DELETE /user/{id} only disables; PUT /user/{id}/activate turns a user back on.
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA Live', Roles: ['HQ_ADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;

interface U { id: number; userName: string; firstName: string; lastName: string; email: string; mobile: string; isActive: boolean; mappedRoles: number[]; mappedSites: unknown[] }
interface Srv { users: U[]; calls: string[]; registerBody: Record<string, unknown> | null; mappingBody: Record<string, unknown> | null; mappingStatus: number }

const newSrv = (): Srv => ({
  users: [{ id: 5, userName: 'off.user', firstName: 'Off', lastName: 'User', email: 'off@example.in', mobile: '9000000001', isActive: false, mappedRoles: [7], mappedSites: [{ id: 1, name: 'Delhi Circle', type: 'Circle' }] }],
  calls: [], registerBody: null, mappingBody: null, mappingStatus: 200,
});

async function live(page: Page, srv: Srv) {
  await page.addInitScript(() => { try { localStorage.setItem('dop.alertPopupMode', 'off'); } catch { /* ignore */ } });
  await page.route('http://localhost:8080/**', route => {
    const req = route.request(); const url = new URL(req.url()); const m = req.method(); const p = url.pathname.replace(/^\/api/, '');
    srv.calls.push(`${m} ${p}`);
    if (p === '/auth/login') return route.fulfill({ json: { token } });
    if (p === '/user/all') return route.fulfill({ json: srv.users });
    if (p === '/role' && m === 'GET') return route.fulfill({ json: [{ roleId: 1, roleName: 'ROOT', roleDesc: '', managedBy: 'India Post', createdBy: 'x' }, { roleId: 7, roleName: 'Viewer', roleDesc: '', managedBy: 'India Post', createdBy: 'x' }] });
    if (/^\/role\/sub-modules\/\d+$/.test(p)) return route.fulfill({ json: {} });
    if (p.startsWith('/site')) return route.fulfill({ json: [{ id: 1, name: 'Delhi Circle', type: 'Circle' }] });
    if (p === '/auth/register' && m === 'POST') {
      srv.registerBody = req.postDataJSON();
      if (!srv.registerBody?.['countryCode']) return route.fulfill({ status: 500, json: { message: "Column 'country_code' cannot be null" } });   // what the real backend does
      const b = srv.registerBody as Record<string, string>;
      const u: U = { id: 77, userName: b['userName'], firstName: b['firstName'], lastName: b['lastName'], email: b['email'], mobile: b['mobile'], isActive: true, mappedRoles: [], mappedSites: [] };   // register ignores roles and sites
      srv.users = [...srv.users, u]; return route.fulfill({ json: u });
    }
    let mm = /^\/user\/(\d+)\/mappings$/.exec(p);
    if (mm && m === 'PUT') {
      srv.mappingBody = req.postDataJSON();
      if (srv.mappingStatus !== 200) return route.fulfill({ status: srv.mappingStatus, json: { message: 'no' } });
      srv.users = srv.users.map(u => u.id === Number(mm![1]) ? { ...u, mappedRoles: (srv.mappingBody!['mappedRoles'] as number[]), mappedSites: (srv.mappingBody!['mappedSites'] as number[]).map(id => ({ id, name: 'Delhi Circle', type: 'Circle' })) } : u);
      return route.fulfill({ json: { success: 'User Updated Successfully' } });
    }
    mm = /^\/user\/(\d+)\/activate$/.exec(p);
    if (mm && m === 'PUT') { srv.users = srv.users.map(u => u.id === Number(mm![1]) ? { ...u, isActive: true } : u); return route.fulfill({ json: {} }); }
    mm = /^\/user\/(\d+)$/.exec(p);
    if (mm && m === 'DELETE') {
      const u = srv.users.find(x => x.id === Number(mm![1]));
      if (u && !u.isActive) return route.fulfill({ status: 422, json: { message: 'mappings exist' } });   // what the real backend does for a user that is already disabled
      srv.users = srv.users.map(x => x.id === Number(mm![1]) ? { ...x, isActive: false } : x); return route.fulfill({ json: {} });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/dashboard/);
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  await page.goto('/settings/access-control');
  await page.getByRole('tab', { name: /Users/ }).click();
  await expect(page.locator('table tbody tr').first()).toBeVisible();
}

test.describe('BUG-28 reactivate a disabled user (live contract)', () => {
  test('Reactivate calls the activate endpoint, not the delete one, and the user becomes Active', async ({ page }) => {
    const srv = newSrv();
    await live(page, srv);
    const row = page.locator('table tbody tr', { hasText: 'off.user' });
    await expect(row).toContainText('Disabled');
    await row.getByRole('button', { name: 'Reactivate' }).click();
    await expect(row).toContainText('Active');
    expect(srv.calls).toContain('PUT /user/5/activate');
    expect(srv.calls).not.toContain('DELETE /user/5');
    await page.screenshot({ path: 'qa-evidence/bug28-reactivate-fixed.png' });
  });
});

test.describe('BUG-37 add a user (live contract)', () => {
  async function fill(page: Page) {
    await page.getByRole('button', { name: 'Add user' }).click();
    await page.locator('#u-first').fill('Ann'); await page.locator('#u-last').fill('Lee'); await page.locator('#u-uname').fill('ann.lee');
    await page.locator('#u-pass').fill('Secret#123'); await page.locator('#u-email').fill('ann@example.in'); await page.locator('#u-mobile').fill('9000000002');
    await page.locator('[role="dialog"] label:has-text("Viewer") input[type="checkbox"]').check();
    await page.locator('[role="dialog"] label:has-text("Delhi Circle") input[type="checkbox"]').check();
  }

  test('the form opens with NO role ticked (the first role in the list is the most powerful one) and cannot be saved until one is chosen', async ({ page }) => {
    const srv = newSrv();
    await live(page, srv);
    await page.getByRole('button', { name: 'Add user' }).click();
    await expect(page.locator('[role="dialog"] label input[type="checkbox"]:checked')).toHaveCount(0);
    await page.locator('#u-first').fill('Ann'); await page.locator('#u-last').fill('Lee'); await page.locator('#u-uname').fill('ann.lee');
    await page.locator('#u-pass').fill('Secret#123'); await page.locator('#u-email').fill('ann@example.in');
    await expect(page.locator('[role="dialog"] button[type="submit"]')).toBeDisabled();
    await page.locator('[role="dialog"] label:has-text("Viewer") input[type="checkbox"]').check();
    await expect(page.locator('[role="dialog"] button[type="submit"]')).toBeEnabled();
  });

  test('the request carries a country code, and the chosen role and circle are saved with the mappings call', async ({ page }) => {
    const srv = newSrv();
    await live(page, srv);
    await fill(page);
    await page.locator('[role="dialog"] button[type="submit"]').click();
    const row = page.locator('table tbody tr', { hasText: 'ann.lee' });
    await expect(row).toBeVisible();
    expect(srv.registerBody?.['countryCode']).toBeTruthy();
    expect(srv.mappingBody).toEqual({ mappedRoles: [7], mappedSites: [1] });
    await expect(row).toContainText('Viewer');                       // the list shows the role, so the access really was saved
    await page.screenshot({ path: 'qa-evidence/bug37-add-user-fixed.png' });
  });

  test('if the access cannot be saved after the user is created, the screen says so and does not claim success', async ({ page }) => {
    const srv = newSrv(); srv.mappingStatus = 500;
    await live(page, srv);
    await fill(page);
    await page.locator('[role="dialog"] button[type="submit"]').click();
    await expect(page.getByText(/access could not be saved|could not be saved/i).first()).toBeVisible();
    await expect(page.getByText('User created').first()).toHaveCount(0);
  });
});
