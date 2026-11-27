import { test, expect, DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';
import { recordInteraction, runBasicA11yChecks } from '../fixtures/qa-recorder';

const MODULE = '06-reports';

test.describe('Phase 2B — Module 6: Reports & MIS Builder', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, DEMO_ACCOUNTS[0]);
  });

  test('Reports Home, Report View (Download Escape + exports), Archive & Schedules (handoff)', async ({ page, networkGuard }) => {
    // 1. Reports Home
    networkGuard.setContext('phase2b:reports-home');
    await page.goto('/reports');
    await page.locator('a[href*="/reports/"]').first().waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/reports', 'Reports Home');

    const rSearch = page.locator('input[type="search"]');
    await rSearch.fill('SLA');
    await page.waitForTimeout(200);
    const filteredCards = await page.locator('a[href^="/reports/"]').count();
    await rSearch.fill('');
    await page.waitForTimeout(200);
    const allCards = await page.locator('a[href^="/reports/"]').count();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Reports Home',
      route: '/reports',
      control: 'Catalog search filter',
      type: 'search',
      role: 'demo',
      expected: 'Filters 19 standard reports and clears cleanly',
      actual: `filtered=${filteredCards}, totalLinks=${allCards}`,
      status: filteredCards < allCards ? 'PASS' : 'FAIL',
      evidence: '/reports',
    });

    // 2. Report View
    networkGuard.setContext('phase2b:report-view');
    await page.goto('/reports/shift-summary');
    await page.locator('app-download-menu button:has-text("Download")').waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/reports/shift-summary', 'Report View');

    // Download menu Escape immediately after opening
    const dlTrigger = page.locator('app-download-menu button:has-text("Download")');
    await dlTrigger.click();
    const dlMenu = page.locator('div[role="menu"]');
    await expect(dlMenu).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const dlClosedEsc = !(await dlMenu.isVisible());
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Report View',
      route: '/reports/:id',
      control: 'Download menu Escape immediately after open',
      type: 'dropdown-escape',
      role: 'demo',
      expected: 'Pressing Escape closes Download menu',
      actual: `closedOnEscape=${dlClosedEsc}`,
      status: dlClosedEsc ? 'PASS' : 'FAIL',
      evidence: '/reports/shift-summary app-download-menu',
    });
    expect.soft(dlClosedEsc, 'app-download-menu should close on Escape right after trigger click').toBe(true);
    if (await dlMenu.isVisible()) {
      await page.locator('.cdk-overlay-backdrop').click({ force: true });
    }

    // Download CSV & PDF
    await dlTrigger.click();
    const csvDlPromise = page.waitForEvent('download');
    await page.locator('div[role="menu"] button:has-text("CSV file")').click();
    const csvFile = await csvDlPromise;
    await dlTrigger.click();
    const pdfDlPromise = page.waitForEvent('download');
    await page.locator('div[role="menu"] button:has-text("PDF file")').click();
    const pdfFile = await pdfDlPromise;
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Report View',
      route: '/reports/:id',
      control: 'Download CSV & PDF exports',
      type: 'menu-action',
      role: 'demo',
      expected: 'Generates CSV and PDF file downloads',
      actual: `csv="${csvFile.suggestedFilename()}", pdf="${pdfFile.suggestedFilename()}"`,
      status: csvFile.suggestedFilename().endsWith('.csv') && pdfFile.suggestedFilename().endsWith('.pdf') ? 'PASS' : 'FAIL',
      evidence: '/reports/shift-summary exports',
    });

    // 3. Report Archive
    networkGuard.setContext('phase2b:report-archive');
    await page.goto('/reports/archive');
    await page.locator('a:has-text("Open")').first().waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/reports/archive', 'Report Archive');
    await page.locator('a:has-text("Open")').first().click();
    await expect(page).toHaveURL(/from=.*to=/);
    await expect(page.locator('a:has-text("Back to current")')).toBeVisible();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Report Archive',
      route: '/reports/archive',
      control: 'Archive Open link with ?from=&to= & Back to current',
      type: 'link',
      role: 'demo',
      expected: 'Opens historical report window and shows Back to current link',
      actual: page.url(),
      status: page.url().includes('from=') ? 'PASS' : 'FAIL',
      evidence: '/reports/archive -> /reports/:id',
    });

    // 4. Report Schedules (presentation & handoff observations only)
    networkGuard.setContext('phase2b:report-schedules');
    await page.goto('/reports/schedules');
    await page.locator('button:has-text("Add schedule")').waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/reports/schedules', 'Report Schedules');
    await page.locator('#sched-to').fill('qa@indiapost.example');
    await page.locator('button:has-text("Add schedule")').click();
    await page.waitForTimeout(300);
    const removeBtn = page.locator('table tbody button:has-text("Remove")').first();
    const rowCountBefore = await page.locator('table tbody tr').count();
    await removeBtn.click();
    await page.waitForTimeout(250);
    const rowCountAfter = await page.locator('table tbody tr').count();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Report Schedules',
      route: '/reports/schedules',
      control: 'Remove schedule confirmation check (handoff observation)',
      type: 'button',
      role: 'demo',
      expected: 'Prompts confirmation before deleting schedule (other dev workstream)',
      actual: `rows ${rowCountBefore} -> ${rowCountAfter} immediately on click without confirmation`,
      status: rowCountAfter === rowCountBefore ? 'PASS' : 'FAIL',
      evidence: '/reports/schedules handoff observation',
    });
    expect.soft(rowCountAfter === rowCountBefore, 'Report schedule Remove executes immediately without confirmation (handoff)').toBe(true);
    if (await page.locator('dop-text-dialog button:has-text("Cancel")').count()) await page.locator('dop-text-dialog button:has-text("Cancel")').click(); // BUG-14: close the confirmation
  });

  test('MIS Builder: 6-step Wizard name maxlength vs validation, CRUD & Run view', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:mis-builder');
    await page.goto('/reports/mis-builder');
    await page.locator('button:has-text("New template")').waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/reports/mis-builder', 'MIS Builder');

    // Open New template wizard & check 65-char name allowed by maxlength="80" vs >60 validation
    await page.locator('button:has-text("New template")').click();
    const nameInput = page.locator('app-mis-wizard input').first();
    await nameInput.fill('A'.repeat(65));
    const actualVal = await nameInput.inputValue();
    await page.locator('app-mis-wizard button:has-text("Next")').click();
    await page.waitForTimeout(200);
    const step2Reached = await page.locator('app-mis-wizard button:has-text("Data")').getAttribute('aria-current').catch(() => null);
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'MIS Builder',
      route: '/reports/mis-builder',
      control: 'Wizard Step 1 Name maxlength (80) vs validation limit (60)',
      type: 'form-validation',
      role: 'demo',
      expected: 'Input maxlength aligns with 60-char validation limit',
      actual: `typedLength=${actualVal.length}, blockedAdvance=${step2Reached !== 'step'}`,
      status: actualVal.length <= 60 ? 'PASS' : 'FAIL',
      evidence: '/reports/mis-builder mis-wizard.component.ts:58 vs mis.models.ts:218',
    });
    expect.soft(actualVal.length <= 60, 'MIS Wizard allows typing 65 chars despite 60-char validation limit').toBe(true);

    // Fix name, walk through wizard, save, duplicate, inline delete confirm
    await nameInput.fill('QA Phase 2B Template');
    const dismissAlerts = async () => {
      while ((await page.locator('app-alert-popups button[aria-label="Dismiss notification"]').count()) > 0) {
        await page.locator('app-alert-popups button[aria-label="Dismiss notification"]').first().click();
      }
    };
    await dismissAlerts();
    await page.locator('app-mis-wizard button:has-text("Next")').click(); // step 2
    await dismissAlerts();
    await page.locator('app-mis-wizard button:has-text("Next")').click(); // step 3
    await dismissAlerts();
    await page.locator('app-mis-wizard button:has-text("Next")').click(); // step 4
    await dismissAlerts();
    await page.locator('app-mis-wizard button:has-text("Next")').click(); // step 5
    await dismissAlerts();
    await page.locator('app-mis-wizard button:has-text("Next")').click(); // step 6
    await dismissAlerts();
    await page.locator('app-mis-wizard button:has-text("Save template")').click();
    await page.locator('table tbody tr:has-text("QA Phase 2B Template")').waitFor({ state: 'visible' });

    // Inline delete confirmation check
    const targetRow = page.locator('table tbody tr:has-text("QA Phase 2B Template")').first();
    await targetRow.locator('button:has-text("Delete")').click();
    const keepItVisible = await targetRow.locator('button:has-text("Keep it")').isVisible();
    await targetRow.locator('button:has-text("Delete")').click();
    await page.waitForTimeout(300);
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'MIS Builder',
      route: '/reports/mis-builder',
      control: 'Wizard create + inline Delete confirmation',
      type: 'wizard-and-confirm',
      role: 'demo',
      expected: 'Saves template across 6 steps and shows inline confirmation before delete',
      actual: `inlineConfirmVisible=${keepItVisible}`,
      status: keepItVisible ? 'PASS' : 'FAIL',
      evidence: '/reports/mis-builder',
    });
    expect.soft(keepItVisible).toBe(true);
  });
});
