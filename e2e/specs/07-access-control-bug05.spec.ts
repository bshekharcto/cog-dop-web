import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-05: switching role with unsaved permission edits must ask first, never discard silently.
// Demo session: the access store is in memory, so saving here leaves nothing behind after a reload.
const SHOT = 'qa-evidence/bug05';

const roleBtn = (page: Page, name: string) => page.locator('ul[aria-label="Roles list"] li button', { has: page.locator('p', { hasText: new RegExp(`^${name}$`) }) });
const dialog = (page: Page) => page.locator('dop-text-dialog [role="dialog"]');
const title = (page: Page) => page.locator('ui-card', { hasText: 'module access' }).first().locator('h2, h3').first();

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto('/settings/access-control');
  // BUG-25: the 30-minute status-review prompt can cover the roles list and swallow clicks; it is unrelated to this screen.
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  await page.locator('ul[aria-label="Roles list"] li').first().waitFor({ state: 'visible' });
  await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
  const names = await page.locator('ul[aria-label="Roles list"] li p.truncate').allTextContents();
  return { errors, names };
}

/** Click a role and wait until its matrix has finished loading. */
async function go(page: Page, name: string) {
  await roleBtn(page, name).click();
  await expect(page.locator('ui-card', { hasText: `${name} — module access` }).first()).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
}

/** "Module -> pressed level" for every matrix row. */
const matrix = (page: Page) =>
  page.locator('table tbody tr').evaluateAll(rows =>
    rows.map(r => `${r.querySelector('p')?.textContent?.trim()}=${r.querySelector('button[aria-pressed="true"]')?.textContent?.trim()}`));

/** Move row `i` to a level it is not at now; returns nothing, changes the draft. */
async function edit(page: Page, i: number) {
  const row = page.locator('table tbody tr').nth(i);
  const target = row.locator('button[aria-pressed="false"]').last();
  const label = (await target.textContent())!.trim();
  await target.click();
  await expect(row.locator('button[aria-pressed="true"]')).toHaveText(label); // wait for the re-render before anyone reads the matrix
}

test.describe('BUG-05 unsaved permission edits are not lost silently', () => {
  test('switching with no edits switches at once, no dialog', async ({ page }) => {
    const { names, errors } = await open(page);
    expect(names.length).toBeGreaterThan(1);
    await roleBtn(page, names[1]).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('ui-card', { hasText: `${names[1]} — module access` }).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('edit -> switch asks; Stay keeps every edit; Escape also stays', async ({ page }) => {
    const { names } = await open(page);
    const original = await matrix(page);
    await edit(page, 0); await edit(page, 1); await edit(page, 2); // several edits
    const edited = await matrix(page);
    expect(edited).not.toEqual(original);

    await roleBtn(page, names[1]).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText('Discard unsaved changes?');
    await expect(dialog(page)).toContainText(names[1]);
    await page.screenshot({ path: `${SHOT}-dialog.png` });

    await dialog(page).locator('button:has-text("Stay on this role")').click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await matrix(page)).toEqual(edited);                       // all edits kept
    await expect(page.locator('ui-card', { hasText: `${names[0]} — module access` }).first()).toBeVisible();
    await expect(page.locator('button:has-text("Save permissions")')).toBeEnabled(); // still dirty, nothing saved

    await roleBtn(page, names[1]).click();                            // ask again, dismiss with Escape
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    expect(await matrix(page)).toEqual(edited);
    await page.screenshot({ path: `${SHOT}-after-stay.png` });
  });

  test('Discard and switch loads the other role\'s saved permissions and drops the edits', async ({ page }) => {
    const { names, errors } = await open(page);
    const aOriginal = await matrix(page);
    await go(page, names[1]);
    const bOriginal = await matrix(page);
    expect(bOriginal, 'the two roles must differ for this test to mean anything').not.toEqual(aOriginal);
    await go(page, names[0]);                                         // back to A (clean: no dialog)
    await expect(dialog(page)).toHaveCount(0);

    await edit(page, 0); await edit(page, 3);
    await roleBtn(page, names[1]).click();
    await dialog(page).locator('button:has-text("Discard and switch")').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('ui-card', { hasText: `${names[1]} — module access` }).first()).toBeVisible();
    await expect.poll(() => matrix(page)).toEqual(bOriginal);         // B's saved permissions, not A's edits
    await expect(page.locator('button:has-text("Save permissions")')).toBeDisabled();
    await page.screenshot({ path: `${SHOT}-after-discard.png` });

    await go(page, names[0]);
    expect(await matrix(page)).toEqual(aOriginal);         // A was never saved with the edits
    expect(errors).toEqual([]);
  });

  test('Save, then switch: no dialog, and the saved change is what loads next time', async ({ page }) => {
    const { names } = await open(page);
    await edit(page, 0);
    const edited = await matrix(page);
    await page.locator('button:has-text("Save permissions")').click();
    await expect(page.getByText('Module permissions saved.')).toBeVisible();
    await expect(page.locator('button:has-text("Save permissions")')).toBeDisabled();
    await roleBtn(page, names[1]).click();
    await expect(dialog(page)).toHaveCount(0);
    await roleBtn(page, names[0]).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => matrix(page)).toEqual(edited);
  });

  test('every demo role: edit then switch asks, Stay keeps the edit', async ({ page }) => {
    const { names } = await open(page);
    for (const n of names) {
      if (n !== names[0]) await go(page, n);                          // clean switch (the first role is already open)
      await expect(dialog(page)).toHaveCount(0);
      await edit(page, 0);
      const edited = await matrix(page);
      const other = names.find(x => x !== n)!;
      await roleBtn(page, other).click();
      await expect(dialog(page)).toBeVisible();
      await dialog(page).locator('button:has-text("Stay on this role")').click();
      expect(await matrix(page)).toEqual(edited);
      await page.locator('button:has-text("Discard")').first().click(); // existing Discard (reset) so the next role switches cleanly
    }
  });
});
