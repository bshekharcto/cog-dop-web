import { test, expect, DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';
import { recordInteraction, runBasicA11yChecks } from '../fixtures/qa-recorder';

const MODULE = '07-settings-help';

test.describe('Phase 2B — Module 7: Settings & Help', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, DEMO_ACCOUNTS[0]);
  });

  test('Settings entry redirect, Access Control (Roles, Users, confirmations & dirty matrix switch)', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:settings-entry');
    await page.goto('/settings');
    await expect(page).toHaveURL(/\/settings\/alert-rules/);
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Settings Entry',
      route: '/settings',
      control: 'settingsEntryGuard redirect',
      type: 'route-guard',
      role: 'demo',
      expected: 'Redirects admin to /settings/alert-rules',
      actual: page.url(),
      status: page.url().includes('/settings/alert-rules') ? 'PASS' : 'FAIL',
      evidence: '/settings -> /settings/alert-rules',
    });

    // Access Control
    networkGuard.setContext('phase2b:access-control');
    await page.goto('/settings/access-control');
    await page.locator('ul[aria-label="Roles list"] li').first().waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/settings/access-control', 'Access Control');

    // Modify module permission in role 1 -> switch to role 2 -> check silent discard bug
    const firstPermGroup = page.locator('tbody [role="group"]').first();
    const editBtn = firstPermGroup.locator('button:has-text("Edit")');
    const viewBtn = firstPermGroup.locator('button:has-text("View")');
    const wasView = (await viewBtn.getAttribute('aria-pressed')) === 'true';
    await (wasView ? editBtn : viewBtn).click();
    await expect(page.locator('button:has-text("Discard")')).toBeVisible();

    await page.locator('ul[aria-label="Roles list"] li').nth(1).locator('button').first().click();
    await page.waitForTimeout(200);
    // BUG-05 fix: a confirmation must appear and the edits (the matrix Discard button) must still be there
    const warned = await page.locator('dop-text-dialog [role="dialog"]').isVisible();
    const discardStillShown = warned && (await page.getByRole('button', { name: 'Discard', exact: true }).isVisible());
    if (warned) await page.locator('dop-text-dialog button:has-text("Stay on this role")').click();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Users & Roles',
      route: '/settings/access-control',
      control: 'Switching roles with dirty permission matrix',
      type: 'list-selection',
      role: 'demo',
      expected: 'Warns user before discarding unsaved permission matrix edits',
      actual: `silentlyDiscarded=${!discardStillShown}`,
      status: discardStillShown ? 'PASS' : 'FAIL',
      evidence: '/settings/access-control selectRole()',
    });
    expect.soft(discardStillShown, 'Switching role silently discards unsaved matrix edits').toBe(true);

    // Role delete confirmation check
    const delRoleBtn = page.locator('ul[aria-label="Roles list"] button[title="Delete role"]').last();
    const rolesBefore = await page.locator('ul[aria-label="Roles list"] li').count();
    await delRoleBtn.click();
    await page.waitForTimeout(250);
    const rolesAfter = await page.locator('ul[aria-label="Roles list"] li').count();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Users & Roles',
      route: '/settings/access-control',
      control: 'Delete role immediate action without confirmation',
      type: 'button',
      role: 'demo',
      expected: 'Prompts confirmation before deleting a role',
      actual: `roles ${rolesBefore} -> ${rolesAfter} immediately without confirmation`,
      status: rolesAfter === rolesBefore ? 'PASS' : 'FAIL',
      evidence: '/settings/access-control removeRole()',
    });
    expect.soft(rolesAfter === rolesBefore, 'Role delete executes without confirmation').toBe(true);
    if (await page.locator('dop-text-dialog button:has-text("Cancel")').count()) await page.locator('dop-text-dialog button:has-text("Cancel")').click(); // BUG-14: close the confirmation

    // Users tab: disable user confirmation check + Add user validation
    await page.locator('button[role="tab"]:has-text("Users")').click();
    await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
    const disableBtn = page.locator('table tbody button:has-text("Disable")').first();
    if ((await disableBtn.count()) > 0) {
      await disableBtn.click();
      await page.waitForTimeout(250);
      const reactivateVisible = await page.locator('table tbody button:has-text("Reactivate")').first().isVisible();
      recordInteraction(MODULE, {
        module: MODULE,
        screen: 'Users & Roles',
        route: '/settings/access-control',
        control: 'Disable user immediate action without confirmation',
        type: 'button',
        role: 'demo',
        expected: 'Prompts confirmation before disabling user account',
        actual: `toggledImmediatelyWithoutConfirm=${reactivateVisible}`,
        status: !reactivateVisible ? 'PASS' : 'FAIL',
        evidence: '/settings/access-control toggleUser()',
      });
      expect.soft(!reactivateVisible, 'Disable user executes without confirmation').toBe(true);
      if (await page.locator('dop-text-dialog button:has-text("Cancel")').count()) await page.locator('dop-text-dialog button:has-text("Cancel")').click(); // BUG-14: close the confirmation
    }

    // Add user drawer validation check (omits first/last name in submit disabled check)
    await page.locator('button:has-text("Add user")').click();
    const userDrawer = page.locator('ui-drawer aside[role="dialog"]');
    await expect(userDrawer).toBeVisible();
    await userDrawer.locator('input').nth(2).fill('qauser1'); // username
    await userDrawer.locator('input[type="password"]').fill('1234');
    const createEnabledWithoutNames = await userDrawer.locator('button:has-text("Create user")').isEnabled();
    await userDrawer.locator('button:has-text("Cancel")').click();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Users & Roles',
      route: '/settings/access-control',
      control: 'Create user validation (missing First/Last name)',
      type: 'drawer-form',
      role: 'demo',
      expected: 'Disables Create user when required First/Last name are empty',
      actual: `createEnabledWithoutNames=${createEnabledWithoutNames}`,
      status: !createEnabledWithoutNames ? 'PASS' : 'FAIL',
      evidence: '/settings/access-control Create user button',
    });
    expect.soft(createEnabledWithoutNames, 'Create user submit enabled despite empty required First/Last name').toBe(false);
  });

  test('Alert Rules, Audit Log, Privacy & Consent, and Help', async ({ page, networkGuard }) => {
    // 1. Alert Rules
    networkGuard.setContext('phase2b:alert-rules');
    await page.goto('/settings/alert-rules');
    await page.locator('h2:has-text("Driving behaviour")').waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/settings/alert-rules', 'Alert Rules');

    // Check escalation timer max validation (level2AfterMin max=600)
    const l2Input = page.locator('ui-card:has-text("Who is told, and how") input[type="number"]').first();
    await l2Input.fill('9999');
    await page.waitForTimeout(200);
    const saveDisabled = await page.locator('app-unsaved-bar button:has-text("Save changes")').isDisabled();
    await page.locator('app-unsaved-bar button:has-text("Discard")').click();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Alert Rules',
      route: '/settings/alert-rules',
      control: 'Level 2 escalation timer max=600 validation (9999)',
      type: 'form-validation',
      role: 'demo',
      expected: 'Disables Save changes when level2AfterMin > 600',
      actual: `saveDisabled=${saveDisabled}`,
      status: saveDisabled ? 'PASS' : 'FAIL',
      evidence: '/settings/alert-rules deliveryErrors()',
    });
    expect.soft(saveDisabled, 'Alert rules deliveryErrors() ignores max=600 on escalation timer').toBe(true);

    // 2. Audit Log
    networkGuard.setContext('phase2b:audit-log');
    await page.goto('/settings/audit-log');
    await page.locator('ui-grid .ag-center-cols-container .ag-row').first().waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/settings/audit-log', 'Audit Log');

    const dlPromise = page.waitForEvent('download');
    await page.locator('button:has-text("Export CSV")').click();
    const auditCsv = await dlPromise;
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Audit Log',
      route: '/settings/audit-log',
      control: 'Export CSV button',
      type: 'button',
      role: 'demo',
      expected: 'Downloads audit log CSV',
      actual: `downloaded="${auditCsv.suggestedFilename()}"`,
      status: auditCsv.suggestedFilename().endsWith('.csv') ? 'PASS' : 'FAIL',
      evidence: '/settings/audit-log CSV export',
    });

    // 3. Privacy & Consent
    networkGuard.setContext('phase2b:privacy');
    await page.goto('/settings/privacy');
    await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/settings/privacy', 'Privacy & Consent');

    const sw = page.locator('input[role="switch"]').first();
    await sw.click();
    await expect(page.locator('app-unsaved-bar button:has-text("Save changes")')).toBeVisible();
    await page.locator('app-unsaved-bar button:has-text("Discard")').click();
    const hasDataRequestsUi = (await page.locator('main:has-text("data request"), main:has-text("Erasure")').count()) > 0;
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Privacy & Consent',
      route: '/settings/privacy',
      control: 'Privacy switches & missing Data Requests UI',
      type: 'form-and-feature',
      role: 'demo',
      expected: 'Switches show UnsavedBar; Data Requests (access/erasure) implemented if backed by API',
      actual: `switchesWork=true, dataRequestsUiPresent=${hasDataRequestsUi}`,
      status: hasDataRequestsUi ? 'PASS' : 'FAIL',
      evidence: '/settings/privacy',
    });
    expect.soft(hasDataRequestsUi, 'Privacy page lacks Data Requests UI despite feed.dataRequests()').toBe(true);

    // 4. Help
    networkGuard.setContext('phase2b:help');
    await page.goto('/help');
    await page.locator('#help-q').waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/help', 'Help');
    await page.locator('#help-q').fill('alert');
    await page.waitForTimeout(200);
    const firstArticle = page.locator('main button:has-text("alert")').first();
    if ((await firstArticle.count()) > 0) await firstArticle.click();
    const mainCount = await page.evaluate(() => document.querySelectorAll('main').length);
    const helpText = await page.locator('main').last().innerText();
    const hasGoLivePlaceholder = helpText.includes('Added at go-live');
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Help',
      route: '/help',
      control: 'Search, Article open, Duplicate <main> & Go-live placeholders',
      type: 'page',
      role: 'demo',
      expected: 'Single <main> landmark; real manuals/videos or clear blocked status',
      actual: `mainCount=${mainCount}, goLivePlaceholder=${hasGoLivePlaceholder}`,
      status: mainCount === 1 && !hasGoLivePlaceholder ? 'PASS' : 'FAIL',
      evidence: '/help',
    });
    expect.soft(mainCount, 'Help page renders duplicate <main> inside ShellComponent').toBe(1);
  });
});
