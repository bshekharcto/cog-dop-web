import { expect, test } from '@playwright/test';
import { api, liveLogin, liveOnly, open, stamp, toast } from '../fixtures/live.fixture';

// LIVE (real backend, real browser): report schedules and runs (TR-57), report archive downloads, MIS builder (BUG-39), alert rules, privacy settings
// and the audit-log labels (BUG-38). Needs the local QA stack: e2e/live-env/README.md.
liveOnly();

test.describe('Report schedules (TR-57)', () => {
  test('add -> Run & send makes a run -> remove asks first and removes; the server agrees at each step', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await open(page, '/reports/schedules');
    await page.locator('#sched-to').waitFor();
    const to = `zz-sched-${stamp().toLowerCase()}@example.invalid`;
    const mine = async () => ((await api('zz_super', '/dop/reports/schedules')).json as any[]).find(s => s.recipients === to);

    await page.locator('#sched-to').fill(to);
    await page.getByRole('button', { name: 'Add schedule' }).click();
    await toast(page, 'Schedule added');
    const created = await mine();
    expect(created).toBeTruthy();

    const row = page.locator('table tbody tr', { hasText: to });
    await row.getByRole('button', { name: 'Run & send' }).click();
    await expect.poll(async () => ((await api('zz_super', '/dop/reports/runs')).json as any[]).some(r => r.recipients === to), { timeout: 20_000 }).toBe(true);
    await expect(page.locator('ui-card', { hasText: 'Recent scheduled runs' })).toContainText(to);    // the run history shows it too

    await row.getByRole('button', { name: /^Remove schedule for/ }).click();
    await page.locator('dop-text-dialog').getByRole('button', { name: 'Remove schedule' }).click();
    await expect.poll(mine, { timeout: 10_000 }).toBeFalsy();
    expect(problems.list).toEqual([]);
  });
});

test.describe('Report archive', () => {
  test('Shift Summary downloads as CSV and as PDF', async ({ page }) => {
    await liveLogin(page, 'zz_super');
    await open(page, '/reports/archive');
    await page.getByRole('button', { name: 'CSV' }).first().waitFor({ timeout: 20_000 });
    const csv = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByRole('button', { name: 'CSV' }).first().click();
    expect((await csv).suggestedFilename()).toMatch(/\.csv$/);
    const pdf = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByRole('button', { name: 'PDF' }).first().click();
    expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
  });
});

test.describe('MIS builder (BUG-39: running a template used to return 500)', () => {
  const template = (source: string) => ({ id: 'x', name: 't', description: '', source, columns: [], filters: { periodDays: 7, routeId: '', regNo: '', zone: '', type: '', severity: '' }, groupBy: '', measure: 'count', chart: 'table', createdBy: '', updatedAt: 0 });

  for (const source of ['trips', 'alerts', 'incidents', 'halts', 'vehicles']) {
    test(`the "${source}" source runs and answers with KPIs`, async () => {
      const r = await api('zz_super', '/dop/mis/run', { method: 'POST', body: { template: template(source), from: '2026-11-01', to: '2026-12-31' } });
      expect(r.status).toBe(200);
      expect(r.json.kpis?.length).toBeGreaterThan(0);
    });
  }

  test('wizard: six steps, the preview loads (no "Try again"), save, run from the list, delete', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await open(page, '/reports/mis-builder');
    await page.getByRole('button', { name: 'New template' }).first().click();
    const name = `ZZ-TEST MIS ${stamp()}`;
    await page.locator('#mis-name').fill(name);
    for (let step = 1; step < 6; step++) await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('button', { name: 'Save template' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);                   // the preview ran
    await page.getByRole('button', { name: 'Save template' }).click();
    await expect(page.getByRole('button', { name: `Run ${name}` })).toBeVisible({ timeout: 15_000 });
    const saved = ((await api('zz_super', '/dop/mis/templates')).json as any[]).find(t => t.name === name);
    expect(saved).toBeTruthy();

    await page.getByRole('button', { name: `Run ${name}` }).click();
    await expect(page.getByText('Total rows').first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Back to all templates' }).click().catch(() => undefined);
    await open(page, '/reports/mis-builder');
    await page.getByRole('button', { name: `Delete ${name}` }).click();
    await page.locator('button.btn-danger').click();
    await expect.poll(async () => ((await api('zz_super', '/dop/mis/templates')).json as any[]).some(t => t.name === name), { timeout: 10_000 }).toBe(false);
    expect(problems.list).toEqual([]);
  });
});

test.describe('Alert rules', () => {
  const speed = async () => (await api('zz_super', '/dop/settings/alert-rules')).json.speedLimitKmph as number;

  test('an invalid value blocks Save; a valid change saves, survives a reload, and is restored afterwards', async ({ page }) => {
    const problems = await liveLogin(page, 'zz_super');
    await open(page, '/settings/alert-rules');
    await page.locator('#f-speed-limit').waitFor({ timeout: 20_000 });
    const original = await speed();
    try {
      await page.locator('#f-speed-limit').fill('0');
      await page.locator('#f-speed-limit').blur();
      await expect(page.getByRole('button', { name: /Save changes/ })).toBeDisabled();
      await page.locator('#f-speed-limit').fill('55');
      await page.locator('#f-speed-limit').blur();
      await page.getByRole('button', { name: /Save changes/ }).click();
      await toast(page, /saved/i);
      await expect.poll(speed, { timeout: 10_000 }).toBe(55);
      await page.reload();
      await expect(page.locator('#f-speed-limit')).toHaveValue('55');
    } finally {
      const all = (await api('zz_super', '/dop/settings/alert-rules')).json;
      await api('zz_super', '/dop/settings/alert-rules', { method: 'PUT', body: { ...all, speedLimitKmph: original } });
    }
    expect(await speed()).toBe(original);
    expect(problems.list).toEqual([]);
  });
});

test.describe('Privacy settings', () => {
  test('a switch is saved, survives a reload, and is switched back', async ({ page }) => {
    await liveLogin(page, 'zz_super');
    await open(page, '/settings/privacy');
    const sw = page.locator('input[role="switch"]').first();
    await sw.waitFor({ timeout: 20_000 });
    const was = await sw.isChecked();
    await sw.click();
    await page.getByRole('button', { name: /Save changes/ }).click();
    await toast(page, 'Changes saved');
    await page.reload();
    await expect(page.locator('input[role="switch"]').first()).toBeChecked({ checked: !was });
    await page.locator('input[role="switch"]').first().click();                                       // restore
    await page.getByRole('button', { name: /Save changes/ }).click();
    await toast(page, 'Changes saved');
  });
});

test.describe('Audit log (BUG-38: most actions used to be labelled "Change alert rule")', () => {
  test('a contact change is recorded as "contact-change" and shown as "Change contact"', async ({ page }) => {
    const name = `ZZ-TEST audit ${stamp()}`;
    const made = await api('zz_super', '/dop/contacts', { method: 'POST', body: { name, role: 'driver', circle: 'ZZ-TEST Delhi Circle', phone: '9810012345' } });
    expect(made.status).toBe(200);
    const audit = (await api('zz_super', '/dop/audit?page=0&size=50')).json.rows as any[];
    expect(audit.some(r => r.action === 'contact-change')).toBe(true);
    expect(audit.filter(r => r.action === 'change-alert-rule' && !/RULES/.test(r.object)).length).toBe(0);   // nothing unrelated filed as an alert-rule change
    await liveLogin(page, 'zz_super');
    await open(page, '/settings/audit-log');
    await expect(page.getByText('Change contact').first()).toBeVisible({ timeout: 20_000 });
    await api('zz_super', `/dop/contacts/${made.json.id}`, { method: 'DELETE' });
  });

  test('Export CSV downloads the log', async ({ page }) => {
    await liveLogin(page, 'zz_super');
    await open(page, '/settings/audit-log');
    await page.locator('#audit-q').waitFor({ timeout: 20_000 });
    const dl = page.waitForEvent('download', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Export CSV' }).click();
    expect((await dl).suggestedFilename()).toBe('audit-log.csv');
  });
});
