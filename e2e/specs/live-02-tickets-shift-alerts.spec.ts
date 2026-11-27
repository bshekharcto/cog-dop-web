import { expect, test } from '@playwright/test';
import { api, liveLogin, liveOnly, open, stamp, toast } from '../fixtures/live.fixture';

// LIVE (real backend, real browser): hardware tickets (TR-55/56), shift log and hand-over (TR-57), alert acknowledgement. Each test reads the result
// back from the server. Alert tests use up to 3 of the seeded open alerts per run; when fewer than 5 are left they skip with a message (re-run the seed).
liveOnly();

const ticketCount = async () => ((await api('zz_super', '/dop/tickets?size=200')).json.total as number);
const openAlerts = async () => ((await api('zz_super', '/dop/alerts?size=1&status=open')).json.counts.open as number);
const shiftEntries = async () => ((await api('zz_super', '/dop/shift-log')).json.entries as any[]);

async function ticketsTab(page: import('@playwright/test').Page) {
  await open(page, '/devices');
  await page.locator('ui-tabs button:has-text("Tickets")').click();
  await expect(page.locator('dop-tickets-tab table tbody tr').first()).toBeVisible({ timeout: 20_000 });
}

test.describe('Hardware tickets', () => {
  test('the list shows the tickets the server has, with the KPI strip', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await ticketsTab(page);
    expect(await page.locator('dop-tickets-tab table tbody tr').count()).toBeGreaterThan(0);
    const kpis = (await page.locator('dop-tickets-tab ui-kpi').allInnerTexts()).join(' ');
    expect(kpis).toMatch(/OPEN TICKETS\s+\d+/);
    expect(problems.list).toEqual([]);
  });

  test('lifecycle: raise (power cut, 4 h target) -> add note -> resolve -> reopen -> still there after a reload', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await ticketsTab(page);
    const before = await ticketCount();

    await page.getByRole('button', { name: 'Raise ticket' }).click();
    const dlg = page.locator('dop-text-dialog [role="dialog"]');
    await dlg.locator('ui-select button').nth(0).click();                                // vehicle
    await page.locator('.cdk-overlay-pane [role="option"]').first().click();
    await dlg.locator('ui-select button').nth(1).click();                                // fault
    await page.locator('.cdk-overlay-pane [role="option"]', { hasText: /Power cut/ }).click();
    await dlg.locator('button[type="submit"]').click();
    const drawer = page.locator('dop-tickets-tab ui-drawer aside[role="dialog"]');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('Target 4 h.');
    expect(await ticketCount()).toBe(before + 1);

    const note = `ZZ-TEST note ${stamp()}`;
    await drawer.locator('button:has-text("Add note")').click();
    await page.locator('dop-text-dialog [role="dialog"] textarea').fill(note);
    await page.locator('dop-text-dialog [role="dialog"] button[type="submit"]').click();
    await expect(drawer).toContainText(note);

    await drawer.getByRole('button', { name: 'Resolve' }).click();
    await page.locator('dop-text-dialog [role="dialog"] textarea').fill('ZZ-TEST fixed');
    await page.locator('dop-text-dialog [role="dialog"] button[type="submit"]').click();
    await toast(page, 'Ticket resolved');
    await expect(drawer).toContainText(/Fixed (late, )?in /);
    await drawer.getByRole('button', { name: 'Reopen' }).click();
    await page.locator('dop-text-dialog button[type="submit"]').click();
    await toast(page, 'Ticket reopened');

    await page.reload();
    await page.locator('ui-tabs button:has-text("Tickets")').click();
    await expect(page.locator('dop-tickets-tab table tbody tr').first()).toBeVisible({ timeout: 20_000 });
    expect(await ticketCount()).toBe(before + 1);
    expect(problems.list).toEqual([]);
  });
});

test.describe('Shift log and hand-over', () => {
  test('a note is added to the log and the server has it', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await open(page, '/alerts/shift-log');
    await page.locator('#log-text').waitFor({ timeout: 20_000 });
    const before = (await shiftEntries()).length;
    const text = `ZZ-TEST live shift note ${stamp()}`;
    await page.locator('#log-text').fill(text);
    await page.locator('form:has(#log-text) button[type="submit"]').click();
    await expect.poll(async () => (await shiftEntries()).length, { timeout: 10_000 }).toBe(before + 1);
    expect(JSON.stringify(await shiftEntries())).toContain(text);
    expect(problems.list).toEqual([]);
  });

  test('hand over asks for confirmation, then adds exactly one hand-over entry', async ({ page }) => {
    await liveLogin(page, 'zz_super');
    await open(page, '/alerts/shift-log');
    const handBtn = page.locator('button:has-text("Hand over the")');
    await handBtn.waitFor({ state: 'visible', timeout: 30_000 });
    const handovers = async () => (await shiftEntries()).filter(e => /hand/i.test(JSON.stringify(e))).length;
    const before = await handovers();
    await page.locator('#handover-note').fill('ZZ-TEST live hand-over');
    await handBtn.click();
    await expect(page.locator('dop-text-dialog')).toContainText('adds a hand-over entry');
    await page.locator('dop-text-dialog').getByRole('button', { name: 'Cancel' }).click();
    expect(await handovers()).toBe(before);                                               // cancelling logs nothing
    await handBtn.click();
    await page.locator('dop-text-dialog button:has-text("Hand over")').last().click();
    await toast(page, /Handed over/);
    await expect.poll(handovers, { timeout: 10_000 }).toBe(before + 1);
  });
});

test.describe('Alerts', () => {
  test.beforeEach(async () => {
    test.skip((await openAlerts()) < 5, 'fewer than 5 open alerts left - re-run the live seed (e2e/live-env/README.md)');
  });

  test('"Acknowledge" on one alert lowers the server open count by one and survives a reload', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await open(page, '/alerts');
    await page.getByRole('button', { name: 'Acknowledge', exact: true }).first().waitFor({ timeout: 25_000 });
    const before = await openAlerts();
    await page.getByRole('button', { name: 'Acknowledge', exact: true }).first().click();
    await expect.poll(openAlerts, { timeout: 10_000 }).toBe(before - 1);
    await page.reload();
    await expect(page.locator('ui-kpi').first()).toContainText(String(before - 1));
    expect(problems.list).toEqual([]);
  });

  test('two selected alerts are acknowledged together with "Acknowledge selected"', async ({ page }) => {
    await liveLogin(page, 'zz_super');
    await open(page, '/alerts');
    await page.getByRole('button', { name: 'Acknowledge', exact: true }).first().waitFor({ timeout: 25_000 });
    const before = await openAlerts();
    const boxes = page.locator('input[type="checkbox"][aria-label^="Select "]:not([aria-label^="Select all"])');
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await page.getByRole('button', { name: 'Acknowledge selected' }).click();
    await expect.poll(openAlerts, { timeout: 10_000 }).toBe(before - 2);
  });
});
