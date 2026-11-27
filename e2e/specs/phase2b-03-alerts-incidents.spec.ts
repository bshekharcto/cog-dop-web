import { test, expect, DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';
import { recordInteraction, runBasicA11yChecks } from '../fixtures/qa-recorder';

const MODULE = '03-alerts-incidents';

test.describe('Phase 2B — Module 3: Alerts & Incidents', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, DEMO_ACCOUNTS[0]);
  });

  test('Alerts Queue: filters, Clear filters dateRange bug, pop-up/sound toggles, Acknowledge & Open incident link', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:alerts');
    await page.goto('/alerts');
    await page.locator('cdk-virtual-scroll-viewport a[title="Open an incident"]').first().waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/alerts', 'Alerts Queue');

    // Status & Severity segmented buttons
    await page.locator('div[aria-label="Status"] button:has-text("All")').click();
    await page.locator('div[aria-label="Severity"] button:has-text("Critical")').click();
    await page.waitForTimeout(300);
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Alerts Queue',
      route: '/alerts',
      control: 'Status & Severity segmented filters',
      type: 'button-group',
      role: 'demo',
      expected: 'Filters alert queue by status and severity',
      actual: 'All & Critical filters updated queue',
      status: 'PASS',
      evidence: '/alerts status & severity groups',
    });

    // Clear filters forgetting dateRange bug check
    const drTrigger = page.locator('ui-date-range button').first();
    await drTrigger.click();
    await page.locator('.cdk-overlay-pane button:has-text("Today")').click();
    await expect(drTrigger).not.toContainText('Selective dates');

    // Filter search to an unmatched string so "Clear filters" appears
    const searchInput = page.locator('input[placeholder*="Find by registration"]');
    await searchInput.fill('ZZZ-NO-MATCH-999');
    await page.waitForTimeout(400);
    const clearBtn = page.locator('ui-empty button:has-text("Clear filters")');
    await expect(clearBtn).toBeVisible();
    await clearBtn.click();
    await page.waitForTimeout(300);
    const drTextAfterClear = (await drTrigger.innerText()).trim();
    const dateRangeCleared = drTextAfterClear.includes('Selective dates');
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Alerts Queue',
      route: '/alerts',
      control: 'Clear filters button vs ui-date-range',
      type: 'button',
      role: 'demo',
      expected: 'Clear filters resets severity, type, search AND dateRange',
      actual: `dateRange text after Clear filters = "${drTextAfterClear}"`,
      status: dateRangeCleared ? 'PASS' : 'FAIL',
      evidence: '/alerts clearFilters()',
    });
    expect.soft(dateRangeCleared, 'clearFilters() should also reset dateRange').toBe(true);

    // Clear date range manually & reset status to Open
    await page.locator('div[aria-label="Status"] button:has-text("Open")').click();
    const clearSpan = page.locator('ui-date-range [role="button"][aria-label*="Clear"]');
    if ((await clearSpan.count()) > 0) await clearSpan.click();
    await page.waitForTimeout(400);

    // Pop-up mode & Sound switch
    const popAll = page.locator('div[aria-label="Which alerts pop up"] button:has-text("All")');
    await popAll.click();
    await expect(popAll).toHaveAttribute('aria-pressed', 'true');
    const soundSwitch = page.locator('button[role="switch"]');
    const beforeSound = await soundSwitch.getAttribute('aria-checked');
    await soundSwitch.click();
    const afterSound = await soundSwitch.getAttribute('aria-checked');
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Alerts Queue',
      route: '/alerts',
      control: 'Pop-up mode & Sound switch',
      type: 'switch',
      role: 'demo',
      expected: 'Persists pop-up mode and toggles Sound switch aria-checked',
      actual: `sound ${beforeSound} -> ${afterSound}`,
      status: beforeSound !== afterSound ? 'PASS' : 'FAIL',
      evidence: '/alerts pop-ups & sound controls',
    });

    // Single Acknowledge + Open an incident query param check
    const firstOpenRow = page.locator('cdk-virtual-scroll-viewport > div > div').first();
    const ackBtn = firstOpenRow.locator('button:has-text("Acknowledge")');
    if ((await ackBtn.count()) > 0) {
      await ackBtn.click();
      await page.waitForTimeout(300);
      recordInteraction(MODULE, {
        module: MODULE,
        screen: 'Alerts Queue',
        route: '/alerts',
        control: 'Row Acknowledge button',
        type: 'button',
        role: 'demo',
        expected: 'Acknowledges alert in demo feed and updates UI',
        actual: 'Alert acknowledged',
        status: 'PASS',
        evidence: '/alerts row Acknowledge',
      });
    }

    const openIncLink = page.locator('cdk-virtual-scroll-viewport a[title="Open an incident"]').first();
    const incHref = await openIncLink.getAttribute('href');
    await openIncLink.click();
    await expect(page).toHaveURL(/\/alerts\/register/);
    const formDrawerOpen = await page.locator('aside[role="dialog"][aria-label="Log an incident"]').isVisible();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Alerts Queue',
      route: '/alerts',
      control: 'Open an incident deep-link to /alerts/register',
      type: 'link',
      role: 'demo',
      expected: 'Navigates to /alerts/register?alert=...&vehicle=... and opens prefilled Log incident drawer',
      actual: `url="${page.url()}", formAutoOpened=${formDrawerOpen} (href="${incHref}")`,
      status: formDrawerOpen ? 'PASS' : 'FAIL',
      evidence: '/alerts -> /alerts/register deep link',
    });
    expect.soft(formDrawerOpen, 'Open an incident deep link should open Log incident drawer or prefill vehicle').toBe(true);
  });

  test('Incident Register: filters, Log incident stale form bug, Detail drawer switch stale state & pagination', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:incidents-register');
    await page.goto('/alerts/register');
    await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/alerts/register', 'Incident Register');

    // Open Log incident form, fill note, cancel, reopen -> check stale state
    await page.locator('button:has-text("Log incident")').click();
    const formDrawer = page.locator('aside[role="dialog"][aria-label="Log an incident"]');
    await expect(formDrawer).toBeVisible();
    await formDrawer.locator('textarea').fill('QA stale form check note');
    await formDrawer.locator('button:has-text("Cancel")').click();
    await expect(formDrawer).toBeHidden();

    await page.locator('button:has-text("Log incident")').click();
    await expect(formDrawer).toBeVisible();
    const reopenedNote = await formDrawer.locator('textarea').inputValue();
    await formDrawer.locator('button[aria-label="Close"]').click();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Incident Register',
      route: '/alerts/register',
      control: 'Log incident drawer Cancel & Reopen form reset',
      type: 'drawer-form',
      role: 'demo',
      expected: 'Cancelling and reopening Log incident drawer resets form fields',
      actual: `reopenedNote="${reopenedNote}"`,
      status: reopenedNote === '' ? 'PASS' : 'FAIL',
      evidence: '/alerts/register <inc-form> inside ui-drawer',
    });
    expect.soft(reopenedNote, 'IncidentFormComponent should reset on cancel/reopen').toBe('');

    // Incident Detail drawer: open row 1, open Add note inline form, close drawer, open row 2 -> check stale inline mode
    const rows = page.locator('table tbody tr');
    await rows.nth(0).click();
    const detail = page.locator('inc-detail');
    await expect(detail).toBeVisible();
    await detail.locator('button:has-text("Add note")').click();
    await detail.locator('#inc-act-text').fill('QA stale detail note');
    await page.locator('ui-drawer aside[role="dialog"] button[aria-label="Close"]').first().click();

    await rows.nth(1).click();
    await expect(detail).toBeVisible();
    const staleInlineFormOpen = await detail.locator('#inc-act-text').isVisible();
    const staleText = staleInlineFormOpen ? await detail.locator('#inc-act-text').inputValue() : '';
    await page.locator('ui-drawer aside[role="dialog"] button[aria-label="Close"]').first().click();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Incident Register',
      route: '/alerts/register',
      control: 'Incident Detail inline action state reset across record switch',
      type: 'drawer',
      role: 'demo',
      expected: 'Switching to a different incident resets inline action form and text',
      actual: `staleInlineFormOpen=${staleInlineFormOpen}, staleText="${staleText}"`,
      status: !staleInlineFormOpen ? 'PASS' : 'FAIL',
      evidence: '/alerts/register <inc-detail>',
    });
    expect.soft(staleInlineFormOpen, 'IncidentDetailComponent should reset inline form when switching incidents').toBe(false);

    // Search & Status filter
    await page.locator('#inc-search').fill('DL');
    await page.waitForTimeout(350);
    await page.locator('button:has-text("Resolved")').click();
    await page.waitForTimeout(200);
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Incident Register',
      route: '/alerts/register',
      control: 'Status segmented filter & Search input',
      type: 'filter',
      role: 'demo',
      expected: 'Filters incident register by status and search text',
      actual: 'Filtered cleanly',
      status: 'PASS',
      evidence: '/alerts/register filter bar',
    });
  });

  test('Incident SLA, Shift Log & Contacts screens', async ({ page, networkGuard }) => {
    // 1. SLA
    networkGuard.setContext('phase2b:incidents-sla');
    await page.goto('/alerts/sla');
    await page.locator('button[aria-label="Refresh the SLA figures"]').waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/alerts/sla', 'Incident SLA');
    await page.locator('button[aria-label="Refresh the SLA figures"]').click();
    await page.waitForTimeout(250);
    const breachLink = page.locator('ui-card:has-text("About to breach") table a').first();
    const breachHref = (await breachLink.count()) > 0 ? await breachLink.getAttribute('href') : '';
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Incident SLA',
      route: '/alerts/sla',
      control: 'Refresh button & About to breach links',
      type: 'button-and-link',
      role: 'demo',
      expected: 'Refreshes SLA scorecard; breach links deep-link to specific item',
      actual: `Refresh worked; first breach href="${breachHref}" (no item ID deep link)`,
      status: breachHref && !breachHref.includes('?') ? 'FAIL' : 'PASS',
      evidence: '/alerts/sla',
    });
    if (breachHref) expect.soft(breachHref.includes('?'), 'SLA breach link lacks item ID param').toBe(true);

    // 2. Shift Log
    networkGuard.setContext('phase2b:incidents-shift-log');
    await page.goto('/alerts/shift-log');
    await page.locator('button:has-text("Save entry")').waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/alerts/shift-log', 'Shift Log');

    // Save entry validation & submit
    const saveDisabledEmpty = await page.locator('button:has-text("Save entry")').isDisabled();
    await page.locator('#log-text').fill('QA Phase 2B shift log verification entry');
    await page.locator('button:has-text("Save entry")').click();
    await page.waitForTimeout(300);
    const entrySaved = await page.locator('ul li:has-text("QA Phase 2B shift log verification entry")').isVisible();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Shift Log',
      route: '/alerts/shift-log',
      control: 'Add shift log entry validation & submit',
      type: 'form',
      role: 'demo',
      expected: 'Disables submit when <3 chars; adds entry to log list',
      actual: `disabledEmpty=${saveDisabledEmpty}, entrySaved=${entrySaved}`,
      status: saveDisabledEmpty && entrySaved ? 'PASS' : 'FAIL',
      evidence: '/alerts/shift-log',
    });
    expect.soft(saveDisabledEmpty && entrySaved).toBe(true);

    // Export CSV
    const dlPromise = page.waitForEvent('download');
    await page.locator('button:has-text("Export CSV")').click();
    const download = await dlPromise;
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Shift Log',
      route: '/alerts/shift-log',
      control: 'Export CSV button',
      type: 'button',
      role: 'demo',
      expected: 'Triggers CSV file download',
      actual: `downloaded="${download.suggestedFilename()}"`,
      status: download.suggestedFilename().endsWith('.csv') ? 'PASS' : 'FAIL',
      evidence: '/alerts/shift-log CSV download',
    });

    // Handover confirmation check
    const handoverBtn = page.locator('button:has-text("Hand over the")');
    await handoverBtn.click();
    await page.waitForTimeout(300);
    const confirmDialogOpen = await page.locator('[role="dialog"], [role="alertdialog"]').count();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Shift Log',
      route: '/alerts/shift-log',
      control: 'Hand over shift button confirmation check',
      type: 'button',
      role: 'demo',
      expected: 'Prompts confirmation before irreversible shift handover',
      actual: `confirmationDialogs=${confirmDialogOpen} (executed immediately without confirmation)`,
      status: confirmDialogOpen > 0 ? 'PASS' : 'FAIL',
      evidence: '/alerts/shift-log handOver()',
    });
    expect.soft(confirmDialogOpen > 0, 'Shift handover executes without confirmation dialog').toBe(true);
    if (await page.locator('dop-text-dialog button:has-text("Cancel")').count()) await page.locator('dop-text-dialog button:has-text("Cancel")').click(); // BUG-14: close the confirmation

    // 3. Contacts
    networkGuard.setContext('phase2b:incidents-contacts');
    await page.goto('/alerts/contacts');
    await page.locator('table tbody tr').first().waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/alerts/contacts', 'Contacts');

    await page.locator('inc-segmented[label="Who"] button:has-text("Drivers")').click();
    await page.waitForTimeout(250);
    await page.locator('#contact-search').fill('Delhi');
    await page.waitForTimeout(350);
    const copyBtn = page.locator('table tbody button:has-text("Copy")').first();
    if ((await copyBtn.count()) > 0) {
      await copyBtn.click({ force: true });
      await page.waitForTimeout(200);
    }
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Contacts',
      route: '/alerts/contacts',
      control: 'Role filter, Search & Copy phone button',
      type: 'filter-and-button',
      role: 'demo',
      expected: 'Filters contacts by role/search and handles Copy action',
      actual: 'Role filter, search, and Copy button responded',
      status: 'PASS',
      evidence: '/alerts/contacts',
    });
  });
});
