import { expect, test } from '@playwright/test';
import { api, liveLogin, liveOnly, open, stamp, toast } from '../fixtures/live.fixture';

// LIVE (real backend, real browser): Contacts directory and Breakdown dispatch (TR-56). Every test makes its own uniquely named data and reads the result
// back from the server, so repeated runs do not collide. Needs the local QA stack: e2e/live-env/README.md.
liveOnly();

const rows = async (path: string) => { const r = await api('zz_super', path); return (r.json?.rows ?? r.json) as any[]; };
const findContact = async (name: string) => (await rows('/dop/contacts?size=500')).find(c => c.name === name);
const makeContact = async (name: string) => api('zz_super', '/dop/contacts', { method: 'POST', body: { name, role: 'driver', circle: 'ZZ-TEST Delhi Circle', phone: '9810012345', email: 'ui@example.invalid', detail: 'live spec' } });

test.describe('Contacts directory', () => {
  test('an empty form is refused and nothing is created', async ({ page }) => {
    await liveLogin(page, 'zz_super');
    await open(page, '/alerts/contacts');
    const before = (await rows('/dop/contacts?size=500')).length;
    await page.getByRole('button', { name: 'Add contact' }).click();
    await page.getByRole('button', { name: 'Save contact' }).click();
    await expect(page.locator('#c-name')).toBeVisible();                       // the form stays open
    expect((await rows('/dop/contacts?size=500')).length).toBe(before);
  });

  test('add: the contact is saved on the server and still listed after a reload', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await open(page, '/alerts/contacts');
    const name = `ZZ-TEST Live Added ${stamp()}`;
    await page.getByRole('button', { name: 'Add contact' }).click();
    await page.locator('#c-name').fill(name);
    await page.locator('#c-phone').fill('+91 98100 12345');
    await page.locator('#c-email').fill('live-added@example.invalid');
    await page.locator('#c-circle').fill('ZZ-TEST Delhi Circle');
    await page.locator('#c-detail').fill('added by the live spec');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await toast(page, 'Contact added');
    expect(await findContact(name)).toBeTruthy();
    await page.reload();
    await page.locator('#contact-search').fill(name);
    await expect(page.getByText(name).first()).toBeVisible();
    expect(problems.list).toEqual([]);
    await api('zz_super', `/dop/contacts/${(await findContact(name)).id}`, { method: 'DELETE' });   // clean up
  });

  test('edit: the form is filled from the row and the change reaches the server', async ({ page }) => {
    await liveLogin(page, 'zz_super');
    const name = `ZZ-TEST Live Edit ${stamp()}`;
    await makeContact(name);
    await open(page, '/alerts/contacts');
    await page.locator('#contact-search').fill(name);
    await page.getByRole('button', { name: `Edit ${name}` }).click();
    await expect(page.locator('#c-name')).toHaveValue(name);
    await page.locator('#c-name').fill(name + ' EDITED');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await toast(page, 'Contact updated');
    expect(await findContact(name + ' EDITED')).toBeTruthy();
    await api('zz_super', `/dop/contacts/${(await findContact(name + ' EDITED')).id}`, { method: 'DELETE' });
  });

  test('delete asks first: "Keep contact" keeps it, "Delete contact" removes it from the server', async ({ page }) => {
    await liveLogin(page, 'zz_super');
    const name = `ZZ-TEST Live Delete ${stamp()}`;
    await makeContact(name);
    await open(page, '/alerts/contacts');
    await page.locator('#contact-search').fill(name);
    await page.getByRole('button', { name: `Delete ${name}` }).click();
    await page.locator('dop-text-dialog').getByRole('button', { name: 'Keep contact' }).click();
    expect(await findContact(name)).toBeTruthy();
    await page.getByRole('button', { name: `Delete ${name}` }).click();
    await page.locator('dop-text-dialog').getByRole('button', { name: 'Delete contact' }).click();
    await toast(page, `Removed: ${name}`);
    expect(await findContact(name)).toBeFalsy();
  });
});

test.describe('Breakdown dispatch', () => {
  test('report needs a vehicle, then saves; the server has the row', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await open(page, '/alerts/contacts');
    await page.getByText(/Breakdown & Alternate Dispatch/).first().click();
    const before = (await rows('/dop/breakdowns')).length;
    const reason = `ZZ-TEST live breakdown ${stamp()}`;
    await page.getByRole('button', { name: 'Report breakdown' }).click();
    await page.locator('#b-reason').fill(reason);
    await page.getByRole('button', { name: 'Save dispatch' }).click();
    await expect(page.getByText('Vehicle and breakdown reason are required.')).toBeVisible();      // vehicle missing -> refused
    expect((await rows('/dop/breakdowns')).length).toBe(before);
    await page.locator('[role="dialog"] ui-select button').first().click();
    await page.locator('.cdk-overlay-pane [role="option"]').first().click();
    await page.locator('#b-loc').fill('ZZ-TEST NH-44');
    await page.getByRole('button', { name: 'Save dispatch' }).click();
    await toast(page, 'Breakdown dispatch saved');
    const after = await rows('/dop/breakdowns');
    expect(after.length).toBe(before + 1);
    expect(after.some(b => b.reason === reason && b.status === 'reported')).toBe(true);
    expect(problems.list).toEqual([]);
  });

  test('update: adding an alternate vehicle is saved and recorded in the history', async ({ page }) => {
    await liveLogin(page, 'zz_super');
    const created = await api('zz_super', '/dop/breakdowns', { method: 'POST', body: { vehicleId: '90001', reason: `ZZ-TEST live update ${stamp()}`, location: 'ZZ-TEST' } });
    expect(created.status).toBe(200);
    await open(page, '/alerts/contacts');
    await page.getByText(/Breakdown & Alternate Dispatch/).first().click();
    await page.getByRole('button', { name: 'Update' }).first().click();
    await page.locator('#b-altreg').fill('ZZ-ALT-0001');
    await page.locator('#b-note').fill('replacement sent');
    await page.locator('[role="dialog"]').last().getByRole('button', { name: 'Save dispatch' }).click();
    await toast(page, 'Dispatch updated');
    const row = (await rows('/dop/breakdowns')).find(b => b.alternateRegNo === 'ZZ-ALT-0001');
    expect(row).toBeTruthy();
    expect(row.actions.length).toBeGreaterThanOrEqual(2);
  });
});
