import { expect, Page, test } from '@playwright/test';
import { api, API, liveLogin, liveOnly, open, PASSWORD, stamp } from '../fixtures/live.fixture';

// LIVE (real backend, real browser): Users & roles. Uses zz_root2 (a ROOT user): the backend lists ALL users for ROOT, but only ROOT users for a SUPERUSER.
// Covers BUG-28 (reactivate), BUG-36 (roles/circles in the user list), BUG-37 (add user), BUG-38 (user/role actions are audited). Needs e2e/live-env/README.md.
liveOnly();

const ADMIN = 'zz_root2';
/** The real DoP ROOT role has no Alert/Fleet/Map permission, so its dashboard calls are refused (BUG-01 / CLR-01, open). Expected here, not a failure of these tests. */
const KNOWN_ROOT_403 = /^403 GET \/dop\//;
const roles = async () => { const j = (await api(ADMIN, '/role')).json; return (Array.isArray(j) ? j : j.rows ?? []) as any[]; };
const roleId = async (name: string) => (await roles()).find(r => (r.roleName ?? r.name) === name)?.roleId;
const users = async () => (await api(ADMIN, '/user/all?withMappings=true')).json as any[];
const userByName = async (u: string) => (await users()).find(x => x.userName === u);
const audit = async () => ((await api(ADMIN, '/dop/audit?page=0&size=200')).json.rows as any[]);
const canLogin = async (u: string) => (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u, password: PASSWORD }) })).status === 200;

async function usersTab(page: Page) {
  await open(page, '/settings/access-control');
  await page.getByRole('tab', { name: /Users/ }).click();
  await page.waitForTimeout(1500);
}

test.describe('User list (BUG-36: it used to show "No role / None assigned" for everyone)', () => {
  test('the API returns each user\'s roles and circles, and the screen shows them', async ({ page }) => {
    const all = await users();
    const viewer = all.find(u => u.userName === 'zz_viewer');
    expect(viewer.mappedRoles?.length).toBeGreaterThan(0);
    expect(viewer.mappedSites?.length).toBeGreaterThan(0);
    await liveLogin(page, ADMIN);
    await usersTab(page);
    const row = page.locator('table tbody tr', { hasText: 'zz_viewer' });
    await expect(row).toBeVisible();
    await expect(row).not.toContainText('No role');
    await expect(row).not.toContainText('None assigned');
  });
});

test.describe('Roles and the permission matrix', () => {
  test('create via API, then in the UI: change a permission and save, rename, refuse a duplicate, delete; the server and the audit log agree', async ({ page }) => {
    const problems = await liveLogin(page, ADMIN, { ignore: [KNOWN_ROOT_403] });
    const base = `ZZ-TEST Live Role ${stamp()}`;
    expect((await api(ADMIN, '/role', { method: 'POST', body: { roleName: base, roleDesc: 'live spec' } })).status).toBe(200);
    const id = await roleId(base);
    expect(id).toBeTruthy();

    await open(page, '/settings/access-control');
    await page.getByRole('button', { name: new RegExp(base) }).first().click();
    const group = page.locator('[role="group"][aria-label^="Permission for "]').first();
    await expect(group).toBeVisible({ timeout: 15_000 });
    await group.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('button', { name: 'Save permissions' }).click();
    await expect.poll(async () => JSON.stringify((await api(ADMIN, `/role/sub-modules/${id}`)).json), { timeout: 10_000 }).toMatch(/WRITE/);
    await page.reload();
    await page.getByRole('button', { name: new RegExp(base) }).first().click();
    await expect(page.locator('[role="group"][aria-label^="Permission for "]').first().locator('button[aria-pressed="true"]')).toHaveText(/Edit/);

    await page.getByRole('button', { name: `Edit role ${base}` }).click();
    await page.locator('#role-name').fill(base + ' 2');
    await page.locator('[role="dialog"] button[type="submit"]').click();
    await expect.poll(() => roleId(base + ' 2'), { timeout: 10_000 }).toBeTruthy();

    await page.getByRole('button', { name: 'New role' }).click();                                       // a second role with the same name is refused
    await page.locator('#role-name').fill(base + ' 2');
    await page.locator('[role="dialog"] button[type="submit"]').click();
    await page.waitForTimeout(1500);
    expect((await roles()).filter(r => (r.roleName ?? r.name) === base + ' 2').length).toBe(1);
    await page.locator('ui-drawer aside[role="dialog"]').getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('button', { name: `Delete role ${base} 2` }).click();
    await page.locator('dop-text-dialog button[type="submit"]').click();
    await expect.poll(() => roleId(base + ' 2'), { timeout: 10_000 }).toBeFalsy();

    const trail = await audit();                                                                         // BUG-38: role changes are audited
    for (const action of ['role-create', 'role-edit', 'role-delete']) expect(trail.some(r => r.action === action && String(r.object).includes(base))).toBe(true);
    expect(problems.list.filter(p => !/^400 POST \/role/.test(p))).toEqual([]);                           // the refused duplicate is the only expected 400
  });
});

test.describe('Users: add (BUG-37), disable and reactivate (BUG-28)', () => {
  test('add user in the UI -> has role and circle -> can log in -> Disable -> Reactivate -> can log in again', async ({ page }) => {
    const problems = await liveLogin(page, ADMIN, { ignore: [KNOWN_ROOT_403] });
    const uname = `zz_live_${stamp().toLowerCase()}`;
    await usersTab(page);

    await page.getByRole('button', { name: 'Add user' }).click();
    await page.locator('#u-first').fill('ZZ-TEST');
    await page.locator('#u-last').fill('LiveUser');
    await page.locator('#u-uname').fill(uname);
    await page.locator('#u-pass').fill(PASSWORD);
    await page.locator('#u-email').fill(`${uname}@example.invalid`);
    await page.locator('#u-mobile').fill('9000000099');
    await page.locator('[role="dialog"] label:has-text("ZZ-TEST Viewer") input[type="checkbox"]').check();
    await page.locator('[role="dialog"] label:has-text("ZZ-TEST Delhi Circle") input[type="checkbox"]').check();
    await page.locator('[role="dialog"] button[type="submit"]').click();
    await expect(page.locator('table tbody tr', { hasText: uname })).toBeVisible({ timeout: 15_000 });

    const created = await userByName(uname);                                                              // BUG-37: server has the role and circle, not just the user
    expect(created.countryCode).toBeTruthy();
    expect(created.mappedRoles.length).toBe(1);
    expect(created.mappedSites.map((x: any) => x.name)).toContain('ZZ-TEST Delhi Circle');   // the server may add the parent site too
    expect(await canLogin(uname)).toBe(true);

    const row = page.locator('table tbody tr', { hasText: uname });
    await row.getByRole('button', { name: 'Disable' }).click();
    await page.locator('dop-text-dialog button[type="submit"]').click();
    await expect.poll(async () => (await userByName(uname)).isActive, { timeout: 10_000 }).toBe(false);
    await expect(row).toContainText('Disabled');

    await row.getByRole('button', { name: 'Reactivate' }).click();                                        // BUG-28: used to fail with 422
    await expect.poll(async () => (await userByName(uname)).isActive, { timeout: 10_000 }).toBe(true);
    await expect(row).toContainText('Active');
    expect(await canLogin(uname)).toBe(true);

    const trail = await audit();                                                                          // BUG-38
    for (const action of ['user-create', 'user-delete', 'user-edit']) expect(trail.some(r => r.action === action && String(r.object).startsWith('USER'))).toBe(true);
    expect(problems.list).toEqual([]);
  });

  test('Edit access changes the role and circle on the server', async ({ page }) => {
    const problems = await liveLogin(page, ADMIN, { ignore: [KNOWN_ROOT_403] });
    const uname = `zz_live_${stamp().toLowerCase()}`;
    const viewer = await roleId('ZZ-TEST Viewer');
    const reg = await api(ADMIN, '/auth/register', { method: 'POST', body: { userName: uname, firstName: 'ZZ-TEST', lastName: 'Edit', email: `${uname}@example.invalid`, mobile: '9000000098', countryCode: '+91', password: PASSWORD, mappedRoles: [viewer], mappedSites: [] , isActive: true } });
    expect(reg.status).toBe(200);
    await usersTab(page);
    const row = page.locator('table tbody tr', { hasText: uname });
    await row.getByRole('button', { name: 'Edit access' }).click();
    await page.locator('[role="dialog"] label:has-text("ZZ-TEST Viewer") input[type="checkbox"]').check();
    await page.locator('[role="dialog"] label:has-text("ZZ-TEST Delhi Circle") input[type="checkbox"]').check();
    await page.locator('[role="dialog"] button[type="submit"]').click();
    await expect.poll(async () => ((await userByName(uname))?.mappedSites ?? []).map((x: any) => x.name), { timeout: 10_000 }).toContain('ZZ-TEST Delhi Circle');
    expect((await userByName(uname)).mappedRoles).toContain(viewer);
    expect(problems.list).toEqual([]);
  });
});
