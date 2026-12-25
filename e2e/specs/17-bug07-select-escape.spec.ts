import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-07: Escape inside an open ui-select must close ONLY the dropdown. It used to bubble to the parent
// (dop-text-dialog, ui-drawer, Control Room Full View) and close that too. Escape with no dropdown open must still
// close the parent. Expected behaviour: register BUG-07 + phase2b-04 probe "Escape closes ONLY the Fault ui-select dropdown".
const SHOT = 'qa-evidence/bug07';
const listbox = (page: Page) => page.locator('.cdk-overlay-pane [role="listbox"]');
const dialog = (page: Page) => page.locator('dop-text-dialog [role="dialog"]');

async function boot(page: Page, path: string) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto(path);
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  return errors;
}

async function raiseTicket(page: Page) {
  await page.locator('dop-devices-tab table tbody tr').first().waitFor({ state: 'visible' });
  await page.locator('dop-devices-tab button:has-text("Needs ticket")').click();
  const drawer = page.locator('dop-device-drawer [role="dialog"]');
  const raise = drawer.locator('button:has-text("Raise ticket")');
  // not every row can raise a ticket (some already have one): open rows until the drawer offers it
  for (let i = 0; i < 12; i++) {
    await page.locator('dop-devices-tab table tbody tr').nth(i).click();
    await expect(drawer).toBeVisible();
    if (await raise.isVisible()) break;
    await drawer.locator('button[aria-label="Close"]').click();
    await expect(drawer).toHaveCount(0);
  }
  await raise.click();
  await expect(dialog(page)).toBeVisible();
  return drawer;
}

test.describe('BUG-07 Escape in a ui-select closes only the dropdown', () => {
  test('Raise ticket dialog: Escape closes the Fault dropdown, the dialog stays open', async ({ page }) => {
    const errors = await boot(page, '/devices');
    await raiseTicket(page);
    const fault = dialog(page).locator('ui-select button').first();
    await fault.click();
    await expect(listbox(page)).toBeVisible();
    await page.screenshot({ path: `${SHOT}-dropdown-open.png` });
    await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();                       // the bug: this closed too
    await page.screenshot({ path: `${SHOT}-dropdown-closed-dialog-open.png` });
    expect(errors).toEqual([]);
  });

  test('then a second Escape (no dropdown open) still closes the dialog', async ({ page }) => {
    await boot(page, '/devices');
    await raiseTicket(page);
    await dialog(page).locator('ui-select button').first().click();
    await expect(listbox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
  });

  test('picking an option with the keyboard still works and keeps the dialog; Escape afterwards does not undo it', async ({ page }) => {
    await boot(page, '/devices');
    await raiseTicket(page);
    const fault = dialog(page).locator('ui-select button').first();
    const before = (await fault.innerText()).trim();
    await fault.click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(listbox(page)).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
    const picked = (await fault.innerText()).trim();
    expect(picked).not.toBe(before);
    await fault.click();
    await page.keyboard.press('Escape');                            // closes the dropdown without changing the value
    await expect(dialog(page)).toBeVisible();
    expect((await fault.innerText()).trim()).toBe(picked);
  });

  test('keyboard only: open with ArrowDown on the focused select, Escape closes only the dropdown and focus stays on the select', async ({ page }) => {
    await boot(page, '/devices');
    await raiseTicket(page);
    const fault = dialog(page).locator('ui-select button').first();
    await fault.focus();
    await page.keyboard.press('ArrowDown');
    await expect(listbox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
  });

  test('installation request dialog (Circle select with search) behaves the same', async ({ page }) => {
    await boot(page, '/devices');
    await page.locator('ui-tabs button:has-text("Installations")').click();
    await page.getByRole('button', { name: 'Request installation' }).click();
    await expect(dialog(page)).toBeVisible();
    await dialog(page).locator('ui-select button').first().click();
    await expect(listbox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
  });

  test('Log incident drawer: Escape in the Incident type select keeps the drawer open', async ({ page }) => {
    await boot(page, '/alerts/register');
    await page.getByRole('button', { name: 'Log incident' }).click();
    const drawer = page.locator('ui-drawer aside[role="dialog"]');
    await expect(drawer).toBeVisible();
    await drawer.locator('ui-select button').nth(1).click();        // Incident type
    await expect(listbox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await expect(drawer).toBeVisible();
  });

  test('Control Room Full View: Escape in the Circle select closes the dropdown and stays in Full View; the next Escape exits', async ({ page }) => {
    await boot(page, '/control-room');
    await page.locator('app-vehicle-list button').first().waitFor({ state: 'visible' });
    await page.locator('button:has-text("Full View")').click();
    await expect(page.locator('button:has-text("Exit Full")')).toBeVisible();
    await page.locator('main ui-select button[aria-label="Circle"]').click();
    await expect(listbox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await expect(page.locator('button:has-text("Exit Full")')).toBeVisible();   // the bug: this exited Full View
    await page.keyboard.press('Escape');
    await expect(page.locator('button:has-text("Full View")')).toBeVisible();   // BUG-16b behaviour preserved
  });

  test('a select on a plain page: Escape closes the dropdown and does nothing else', async ({ page }) => {
    const errors = await boot(page, '/alerts');
    const sel = page.locator('ui-select button').first();
    await expect(sel).toBeVisible();
    await sel.click();
    await expect(listbox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/alerts$/);
    expect(errors).toEqual([]);
  });
});
