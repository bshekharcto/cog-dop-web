import { test, expect, DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';
import { recordInteraction, runBasicA11yChecks } from '../fixtures/qa-recorder';

const MODULE = '04-devices';

test.describe('Phase 2B — Module 4: Device Health (Devices, Tickets, Installations)', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, DEMO_ACCOUNTS[0]);
    await page.goto('/devices');
    await page.locator('dop-devices-tab table tbody tr').first().waitFor({ state: 'visible' });
  });

  test('Devices Tab: filters, DeviceDrawer, RaiseTicket ui-select Escape leak & sticky focusCode', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:devices-tab');
    await runBasicA11yChecks(page, '/devices', 'Device Health - Devices');

    // Filter Needs ticket and open drawer
    const matchLabel = page.locator('dop-devices-tab ui-card p:has-text("match")');
    const initialMatch = await matchLabel.innerText();
    await page.locator('dop-devices-tab button:has-text("Needs ticket")').click();
    await expect(matchLabel).not.toHaveText(initialMatch);

    await page.locator('dop-devices-tab table tbody tr').first().click();
    const drawer = page.locator('dop-device-drawer [role="dialog"]');
    await expect(drawer).toBeVisible();

    // Open Raise ticket dialog from drawer and test ui-select Escape leak bug
    await drawer.locator('button:has-text("Raise ticket")').click();
    const textDialog = page.locator('dop-text-dialog [role="dialog"]');
    await expect(textDialog).toBeVisible();

    const faultSelect = textDialog.locator('ui-select button').first();
    await faultSelect.click();
    await expect(page.locator('.cdk-overlay-pane [role="listbox"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const parentDialogStillOpen = await textDialog.isVisible();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Devices Tab',
      route: '/devices',
      control: 'ui-select Escape inside Raise ticket dop-text-dialog',
      type: 'dropdown-escape',
      role: 'demo',
      expected: 'Pressing Escape closes ONLY the Fault ui-select dropdown, leaving Raise ticket dialog open',
      actual: `parentDialogStillOpen=${parentDialogStillOpen}`,
      status: parentDialogStillOpen ? 'PASS' : 'FAIL',
      evidence: '/devices ui-select inside dop-text-dialog',
    });
    expect.soft(parentDialogStillOpen, 'Escape on ui-select (<=8 options) must not close parent dop-text-dialog').toBe(true);

    if (await textDialog.isVisible()) {
      await textDialog.locator('button:has-text("Cancel")').click();
    }
    if (await drawer.isVisible()) {
      await drawer.locator('button[aria-label="Close"]').click();
    }

    // Check sticky focusCode across tab switches
    await page.locator('dop-devices-tab button:has-text("All")').first().click();
    const ticketLink = page.locator('dop-devices-tab table tbody button:has-text("TK-")').first();
    if ((await ticketLink.count()) > 0) {
      await ticketLink.click();
      await expect(page.locator('dop-tickets-tab')).toBeVisible();
      const firstJumpSearch = await page.locator('#tk-search').inputValue();
      await page.locator('ui-tabs button:has-text("Devices")').click();
      await page.locator('ui-tabs button:has-text("Tickets")').click();
      const secondVisitSearch = await page.locator('#tk-search').inputValue();
      recordInteraction(MODULE, {
        module: MODULE,
        screen: 'Devices Tab',
        route: '/devices',
        control: 'Ticket jump sticky focusCode across tab switch',
        type: 'tab-navigation',
        role: 'demo',
        expected: 'Returning manually to Tickets tab clears prior one-time focusCode filter',
        actual: `firstJump="${firstJumpSearch}", afterManualTabSwitch="${secondVisitSearch}"`,
        status: secondVisitSearch === '' ? 'PASS' : 'FAIL',
        evidence: '/devices DevicesPage.ticketCode',
      });
      expect.soft(secondVisitSearch, 'DevicesPage focusCode should not stick across manual tab switches').toBe('');
    }
  });

  test('Tickets Tab: filters, Export CSV, Raise/Resolve/Add note on resolved ticket silent no-op', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:devices-tickets');
    await page.locator('ui-tabs button:has-text("Tickets")').click();
    await page.locator('dop-tickets-tab table tbody tr').first().waitFor({ state: 'visible' });

    // Export CSV
    const dlPromise = page.waitForEvent('download');
    await page.locator('dop-tickets-tab button:has-text("Export CSV")').click();
    const download = await dlPromise;
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Tickets Tab',
      route: '/devices',
      control: 'Tickets Export CSV button',
      type: 'button',
      role: 'demo',
      expected: 'Downloads CSV of tickets (current page <= 25 rows)',
      actual: `downloaded="${download.suggestedFilename()}"`,
      status: download.suggestedFilename().endsWith('.csv') ? 'PASS' : 'FAIL',
      evidence: '/devices Tickets CSV download',
    });

    // Switch to Resolved tab, open ticket, click Add note -> verify silent no-op in demo-data.ts
    await page.locator('dop-tickets-tab button:has-text("Resolved")').click();
    await page.waitForTimeout(350);
    const resolvedRow = page.locator('dop-tickets-tab table tbody tr').first();
    if ((await resolvedRow.count()) > 0) {
      await resolvedRow.click();
      const drawer = page.locator('dop-tickets-tab ui-drawer aside[role="dialog"]');
      await expect(drawer).toBeVisible();
      const beforeHistoryCount = await drawer.locator('ol li').count();
      await drawer.locator('button:has-text("Add note")').click();
      const dlg = page.locator('dop-text-dialog [role="dialog"]');
      await dlg.locator('textarea').fill('QA resolved ticket note persistence check');
      await dlg.locator('button[type="submit"]').click();
      await page.waitForTimeout(400);
      const afterHistoryCount = await drawer.locator('ol li').count();
      const notePersisted = afterHistoryCount > beforeHistoryCount;
      recordInteraction(MODULE, {
        module: MODULE,
        screen: 'Tickets Tab',
        route: '/devices',
        control: 'Add note on Resolved ticket',
        type: 'drawer-action',
        role: 'demo',
        expected: 'Either adds note to ticket history or disallows action with error (no false success)',
        actual: `beforeHistory=${beforeHistoryCount}, afterHistory=${afterHistoryCount} (demo-data early returns while UI toasts success)`,
        status: notePersisted ? 'PASS' : 'FAIL',
        evidence: '/devices TicketsTabComponent + demo-data.ts:2083',
      });
      expect.soft(notePersisted, 'Add note on resolved ticket silently drops note in demo mode').toBe(true);
      await drawer.locator('button[aria-label="Close"]').click();
    }
  });

  test('Installations Tab: stage filters, Request installation & Schedule past date validation bug', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:devices-installs');
    await page.locator('ui-tabs button:has-text("Installations")').click();
    await page.locator('dop-installs-tab table tbody tr').first().waitFor({ state: 'visible' });

    // Stage filter
    await page.locator('dop-installs-tab button:has-text("1. Requested")').click();
    await page.waitForTimeout(200);
    const scheduleBtn = page.locator('dop-installs-tab table tbody button:has-text("Schedule visit")').first();
    if ((await scheduleBtn.count()) > 0) {
      await scheduleBtn.click();
      const dlg = page.locator('dop-text-dialog [role="dialog"]');
      await expect(dlg).toBeVisible();
      await dlg.locator('input[type="date"]').fill('2020-01-01');
      const submitEnabledOnPastDate = await dlg.locator('button[type="submit"]').isEnabled();
      await dlg.locator('button:has-text("Cancel")').click();
      recordInteraction(MODULE, {
        module: MODULE,
        screen: 'Installations Tab',
        route: '/devices',
        control: 'Schedule visit date validation (past date 2020-01-01)',
        type: 'modal-form',
        role: 'demo',
        expected: 'Rejects manually entered past date 2020-01-01',
        actual: `submitEnabledOnPastDate=${submitEnabledOnPastDate}`,
        status: !submitEnabledOnPastDate ? 'PASS' : 'FAIL',
        evidence: '/devices InstallsTabComponent valid()',
      });
      expect.soft(submitEnabledOnPastDate, 'Schedule visit should reject past dates').toBe(false);
    }

    // Request installation form validation
    await page.locator('dop-installs-tab button:has-text("Request installation")').click();
    const newDlg = page.locator('dop-text-dialog [role="dialog"]');
    const disabledInitially = await newDlg.locator('button[type="submit"]').isDisabled();
    await newDlg.locator('button:has-text("Cancel")').click();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Installations Tab',
      route: '/devices',
      control: 'Request installation mandatory validation',
      type: 'modal-form',
      role: 'demo',
      expected: 'Submit disabled until vehicle reg and circle are filled',
      actual: `disabledInitially=${disabledInitially}`,
      status: disabledInitially ? 'PASS' : 'FAIL',
      evidence: '/devices Request installation dialog',
    });
  });
});
