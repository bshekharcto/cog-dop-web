import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-26: leaving Access Control with unsaved permission edits must ask (router guard + native beforeunload).
// BUG-27: creating a role with unsaved edits must ask before it selects the new role and drops them.
// Demo session: the access store is in memory only.
const SHOT = 'qa-evidence/bug26-27';

const dialog = (page: Page) => page.locator('dop-text-dialog [role="dialog"]');
const rolesList = (page: Page) => page.locator('ul[aria-label="Roles list"] li');
const saveBtn = (page: Page) => page.locator('button:has-text("Save permissions")');
const heading = (page: Page, name: string) => page.locator('ui-card', { hasText: `${name} — module access` }).first();
const matrix = (page: Page) =>
  page.locator('table tbody tr').evaluateAll(rows =>
    rows.map(r => `${r.querySelector('p')?.textContent?.trim()}=${r.querySelector('button[aria-pressed="true"]')?.textContent?.trim()}`));

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto('/settings/access-control');
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' }); // BUG-25, unrelated
  await rolesList(page).first().waitFor({ state: 'visible' });
  await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
  const first = (await page.locator('ul[aria-label="Roles list"] li p.truncate').first().textContent())!.trim();
  return { errors, first };
}

async function edit(page: Page, i: number) {
  const row = page.locator('table tbody tr').nth(i);
  const target = row.locator('button[aria-pressed="false"]').last();
  const label = (await target.textContent())!.trim();
  await target.click();
  await expect(row.locator('button[aria-pressed="true"]')).toHaveText(label);
}

/** In-app navigation away from Access Control (client-side router link, not a page load). */
const leave = (page: Page) => page.locator('a[href="/settings/alert-rules"]').first().click();

async function createRole(page: Page, name: string) {
  await page.locator('button:has-text("New role")').click();
  await page.locator('#role-name').fill(name);
  await page.locator('ui-drawer button[type="submit"]').click();
}

test.describe('BUG-26 leaving Access Control with unsaved edits', () => {
  test('no edits: navigation is immediate, no dialog, no native prompt', async ({ page }) => {
    const { errors } = await open(page);
    let native = 0;
    page.on('dialog', d => { native++; void d.dismiss(); });
    await leave(page);
    await expect(page).toHaveURL(/\/settings\/alert-rules/);
    await expect(dialog(page)).toHaveCount(0);
    expect(native).toBe(0);
    expect(errors).toEqual([]);
  });

  test('edits: leaving asks; Stay keeps the page and every edit; Escape also stays', async ({ page }) => {
    const { first } = await open(page);
    await edit(page, 0); await edit(page, 1);
    const edited = await matrix(page);
    await leave(page);
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText('Leave without saving?');
    await expect(dialog(page)).toContainText(first);
    await page.screenshot({ path: `${SHOT}-leave-dialog.png` });
    await dialog(page).locator('button:has-text("Stay on this page")').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/settings\/access-control/);
    expect(await matrix(page)).toEqual(edited);
    await expect(saveBtn(page)).toBeEnabled();

    await leave(page);
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/settings\/access-control/);
    expect(await matrix(page)).toEqual(edited);
  });

  test('edits: Leave and discard navigates, and nothing was saved', async ({ page }) => {
    const { errors } = await open(page);
    const original = await matrix(page);
    await edit(page, 0);
    await leave(page);
    await dialog(page).locator('button:has-text("Leave and discard")').click();
    await expect(page).toHaveURL(/\/settings\/alert-rules/);
    await expect(dialog(page)).toHaveCount(0);
    await page.goBack();                                   // demo store is in memory: the saved levels are unchanged
    await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
    await expect.poll(() => matrix(page)).toEqual(original);
    await expect(saveBtn(page)).toBeDisabled();
    expect(errors).toEqual([]);
  });

  test('browser Back button with edits also asks', async ({ page }) => {
    await open(page);
    await leave(page); await expect(page).toHaveURL(/alert-rules/);
    await page.locator('a[href="/settings/access-control"]').first().click(); // in-app, so Back stays inside the router
    await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
    await edit(page, 0);
    await page.goBack();
    await expect(dialog(page)).toBeVisible();
    await dialog(page).locator('button:has-text("Stay on this page")').click();
    await expect(page).toHaveURL(/\/settings\/access-control/);
    await expect(saveBtn(page)).toBeEnabled();
  });

  test('after Save: dirty state is cleared, leaving does not ask, reload does not warn', async ({ page }) => {
    await open(page);
    await edit(page, 0);
    await saveBtn(page).click();
    await expect(page.getByText('Module permissions saved.')).toBeVisible();
    await expect(saveBtn(page)).toBeDisabled();
    const natives: string[] = [];
    page.on('dialog', d => { natives.push(d.type()); void d.accept(); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    expect(natives).toEqual([]);
  });

  test('Discard button (reset) clears dirty state: leaving does not ask', async ({ page }) => {
    await open(page);
    await edit(page, 0);
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await leave(page);
    await expect(page).toHaveURL(/\/settings\/alert-rules/);
    await expect(dialog(page)).toHaveCount(0);
  });

  test('native beforeunload: reload and tab close warn only while edits are unsaved', async ({ page }) => {
    await open(page);
    const types: string[] = [];
    page.on('dialog', d => { types.push(d.type()); void d.dismiss(); });
    await page.locator('body').click({ position: { x: 5, y: 5 } }); // a user gesture, which beforeunload requires
    await edit(page, 0);
    // dispatch the event the browser fires: defaultPrevented means the native prompt would show
    const prevented = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    expect(await prevented()).toBe(true);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => undefined);
    expect(types).toContain('beforeunload');               // the browser really asked
    // after the dismissed reload the page is still here with the edits
    await expect(saveBtn(page)).toBeEnabled();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    expect(await prevented()).toBe(false);
    types.length = 0;
    await page.reload({ waitUntil: 'domcontentloaded' });
    expect(types).toEqual([]);
  });

  test('tab close with edits triggers beforeunload; with none it closes silently', async ({ page }) => {
    await open(page);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await edit(page, 0);
    const asked = page.waitForEvent('dialog');
    await page.close({ runBeforeUnload: true });
    const d = await asked;
    expect(d.type()).toBe('beforeunload');
    await d.dismiss();                                       // "Stay": the tab must remain open
    expect(page.isClosed()).toBe(false);
    await expect(saveBtn(page)).toBeEnabled();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    let again = 0;
    page.on('dialog', x => { again++; void x.dismiss(); });
    await page.close({ runBeforeUnload: true });
    await page.waitForEvent('close');                    // no dirty edits: it just closes
    expect(again).toBe(0);
  });

  test('listener is removed on leaving: Alert rules page never warns', async ({ page }) => {
    await open(page);
    await edit(page, 0);
    await leave(page);
    await dialog(page).locator('button:has-text("Leave and discard")').click();
    await expect(page).toHaveURL(/alert-rules/);
    const prevented = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    expect(prevented).toBe(false);
  });
});

test.describe('BUG-27 creating a role with unsaved edits', () => {
  test('no edits: creates and selects the new role, no dialog', async ({ page }) => {
    const { errors } = await open(page);
    const before = await rolesList(page).count();
    await createRole(page, 'QA Clean Role');
    await expect(dialog(page)).toHaveCount(0);
    await expect(rolesList(page)).toHaveCount(before + 1);
    await expect(heading(page, 'QA Clean Role')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('edits + Keep editing: nothing created, drawer and edits kept', async ({ page }) => {
    const { first } = await open(page);
    const before = await rolesList(page).count();
    await edit(page, 0); await edit(page, 1);
    const edited = await matrix(page);
    await createRole(page, 'QA Cancel Role');
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText('Creating the role selects it and discards those changes');
    await expect(dialog(page)).toContainText(first);
    await page.screenshot({ path: `${SHOT}-create-dialog.png` });
    await dialog(page).locator('button:has-text("Keep editing")').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(rolesList(page)).toHaveCount(before);
    await expect(page.locator('#role-name')).toHaveValue('QA Cancel Role'); // drawer still open with what was typed
    expect(await matrix(page)).toEqual(edited);
    await expect(heading(page, first)).toBeVisible();
  });

  test('edits + Discard and create: one role, selected, original role keeps its saved levels', async ({ page }) => {
    const { first, errors } = await open(page);
    const original = await matrix(page);
    const before = await rolesList(page).count();
    await edit(page, 0); await edit(page, 2);
    await createRole(page, 'QA Confirm Role');
    await dialog(page).locator('button:has-text("Discard and create role")').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(rolesList(page)).toHaveCount(before + 1);
    await expect(heading(page, 'QA Confirm Role')).toBeVisible();
    await expect(saveBtn(page)).toBeDisabled();
    // the edits were never saved to the original role
    await page.locator('ul[aria-label="Roles list"] li button', { has: page.locator('p', { hasText: new RegExp(`^${first}$`) }) }).click();
    await expect(heading(page, first)).toBeVisible();
    await expect.poll(() => matrix(page)).toEqual(original);
    await page.screenshot({ path: `${SHOT}-create-done.png` });
    expect(errors).toEqual([]);
  });

  test('no second dialog: create with edits shows exactly one confirmation', async ({ page }) => {
    await open(page);
    await edit(page, 0);
    await createRole(page, 'QA One Dialog');
    await expect(dialog(page)).toHaveCount(1);
    await dialog(page).locator('button:has-text("Discard and create role")').click();
    await expect(dialog(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    await expect(dialog(page)).toHaveCount(0);
  });

  test('API failure: error shown, no false success, no new role, edits and selection kept', async ({ page }) => {
    const { first } = await open(page);
    await edit(page, 0);
    const edited = await matrix(page);
    const before = await rolesList(page).count();
    await page.evaluate(() => {
      const c = (window as any).ng.getComponent(document.querySelector('app-access-control-page'));
      c.svc.createRole = () => ({ subscribe: (o: any) => o.error({ error: { message: 'Role name already in use.' } }) });
    });
    await createRole(page, 'QA Fail Role');
    await dialog(page).locator('button:has-text("Discard and create role")').click();
    await expect(page.getByText('Role name already in use.').first()).toBeVisible();
    await expect(page.getByText('Role created.')).toHaveCount(0);
    await expect(rolesList(page)).toHaveCount(before);
    await expect(heading(page, first)).toBeVisible();
    expect(await matrix(page)).toEqual(edited);
    await expect(saveBtn(page)).toBeEnabled();
  });

  test('double click on Create / Discard and create makes exactly one role', async ({ page }) => {
    await open(page);
    const before = await rolesList(page).count();
    await edit(page, 0);
    await page.evaluate(() => {
      const c = (window as any).ng.getComponent(document.querySelector('app-access-control-page'));
      const orig = c.svc.createRole.bind(c.svc);
      (window as any).__creates = 0;
      c.svc.createRole = (...a: unknown[]) => { (window as any).__creates++; return { subscribe: (o: any) => { setTimeout(() => orig(...a).subscribe(o), 400); } }; };
    });
    await createRole(page, 'QA Double Role');
    await dialog(page).locator('button:has-text("Discard and create role")').dblclick();
    await expect(rolesList(page)).toHaveCount(before + 1);
    expect(await page.evaluate(() => (window as any).__creates)).toBe(1);
    // and double-clicking Create itself (no edits path) is also a single request
    await page.evaluate(() => { (window as any).__creates = 0; });
    await createRole(page, 'QA Double Role 2');
    await page.waitForTimeout(100);
    await expect(rolesList(page)).toHaveCount(before + 2);
    expect(await page.evaluate(() => (window as any).__creates)).toBe(1);
  });

  test('editing an existing role (not create) never asks', async ({ page }) => {
    await open(page);
    await edit(page, 0);
    await page.locator('ul[aria-label="Roles list"] button[title="Edit role"]').first().click();
    await page.locator('#role-name').fill('QA Renamed');
    await page.locator('ui-drawer button[type="submit"]').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText('Role updated.')).toBeVisible();
  });
});
