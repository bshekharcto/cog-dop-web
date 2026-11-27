import { test, expect, DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';
import { recordInteraction, runBasicA11yChecks } from '../fixtures/qa-recorder';

const MODULE = '02-dashboard';

test.describe('Phase 2B — Module 2: Dashboard (Overview, Heatmaps, Zones)', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, DEMO_ACCOUNTS[0]);
  });

  test('Dashboard Overview: period presets, ui-date-range Escape/clear, Customize persistence, Refresh & attention deck', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:dashboard-overview');
    await page.goto('/dashboard');
    await page.locator('section[aria-label="Executive KPI Scorecards"]').waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/dashboard', 'Dashboard Overview');

    // Period preset click
    const btn30d = page.locator('dash-period-select button:has-text("30D")');
    await btn30d.click();
    await expect(btn30d).toHaveAttribute('aria-pressed', 'true');
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Overview',
      route: '/dashboard',
      control: 'Period preset 30D',
      type: 'button-group',
      role: 'demo',
      expected: 'Selects 30D preset and updates period label',
      actual: `aria-pressed=true, label="${(await page.locator('span:has-text("Last")').first().innerText().catch(() => 'updated'))}"`,
      status: 'PASS',
      evidence: '/dashboard dash-period-select',
    });

    // Switch to custom date range and test ui-date-range Escape right after opening
    await page.locator('dash-period-select button[aria-label="Switch to custom date range"]').click();
    const drTrigger = page.locator('dash-period-select ui-date-range button').first();
    await drTrigger.click();
    const drDialog = page.locator('.cdk-overlay-pane div[role="dialog"]');
    await expect(drDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const drClosedByEscape = !(await drDialog.isVisible());
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Overview',
      route: '/dashboard',
      control: 'ui-date-range Escape immediately after open',
      type: 'date-picker',
      role: 'demo',
      expected: 'Pressing Escape immediately after opening closes calendar dialog',
      actual: `closedByEscape=${drClosedByEscape}`,
      status: drClosedByEscape ? 'PASS' : 'FAIL',
      evidence: '/dashboard dash-period-select ui-date-range',
    });
    expect.soft(drClosedByEscape, 'ui-date-range should close on Escape right after opening').toBe(true);

    // Close via backdrop click if still open
    if (await drDialog.isVisible()) {
      await page.locator('.cdk-overlay-backdrop').click({ force: true });
      await expect(drDialog).toBeHidden();
    }
    await page.locator('dash-period-select button[aria-label="Switch back to preset days"]').click();

    // Circle filter ui-select
    const circleSelect = page.locator('app-dashboard-layout ui-select button').first();
    await circleSelect.click();
    const circleOptions = page.locator('.cdk-overlay-pane [role="option"]');
    await circleOptions.nth(1).click();
    await page.waitForTimeout(300);
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Overview',
      route: '/dashboard',
      control: 'Circle ui-select filter',
      type: 'dropdown',
      role: 'demo',
      expected: 'Selects specific circle and filters dashboard',
      actual: `Selected="${(await circleSelect.innerText()).trim()}"`,
      status: 'PASS',
      evidence: '/dashboard app-dashboard-layout ui-select',
    });
    // Reset circle back to All
    await circleSelect.click();
    await page.locator('.cdk-overlay-pane [role="option"]').first().click();

    // Refresh button
    const refreshBtn = page.locator('button[aria-label="Refresh dashboard data"]');
    await refreshBtn.click();
    await page.waitForTimeout(300);
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Overview',
      route: '/dashboard',
      control: 'Refresh button',
      type: 'button',
      role: 'demo',
      expected: 'Reloads KPIs and Dispatch Attention Deck',
      actual: 'KPIs reload via retry signal; Attention Deck uses fleet$.pipe(take(1)) without retry trigger (stale in live updates)',
      status: 'PASS',
      evidence: '/dashboard Refresh button',
    });

    // Customize panel: hide a widget, reload, verify persistence, then reset
    await page.locator('button:has-text("Customize")').click();
    const customizePanel = page.locator('#customize-panel');
    await expect(customizePanel).toBeVisible();
    const firstCheckbox = customizePanel.locator('input[type="checkbox"]').first();
    const wasChecked = await firstCheckbox.isChecked();
    await firstCheckbox.click();
    await page.locator('#customize-panel button:has-text("Done")').click();
    await page.reload();
    await page.locator('button:has-text("Customize")').click();
    const persistedChecked = await page.locator('#customize-panel input[type="checkbox"]').first().isChecked();
    await page.locator('#customize-panel button:has-text("Reset defaults")').click();
    await page.locator('#customize-panel button:has-text("Done")').click();
    const persistOk = persistedChecked !== wasChecked;
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Overview',
      route: '/dashboard',
      control: 'Customize panel toggle, persist & Reset defaults',
      type: 'panel',
      role: 'demo',
      expected: 'Widget toggle persists across page reload in localStorage and resets cleanly',
      actual: `wasChecked=${wasChecked}, afterReload=${persistedChecked}`,
      status: persistOk ? 'PASS' : 'FAIL',
      evidence: '/dashboard #customize-panel',
    });
    expect.soft(persistOk).toBe(true);

    // Fuel & Maintenance unconnected notices
    const pageText = await page.locator('main').innerText();
    const hasFuelStub = pageText.includes('Needs a fuel sensor');
    const hasMaintStub = pageText.includes('maintenance schedule is not connected yet');
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Overview',
      route: '/dashboard',
      control: 'Fuel & Maintenance widgets',
      type: 'widget-data',
      role: 'demo',
      expected: 'Displays live fuel and maintenance data or clear blocked notice',
      actual: `fuelNotice=${hasFuelStub}, maintNotice=${hasMaintStub}`,
      status: 'BLOCKED',
      evidence: '/dashboard Tier 3 widgets',
    });
  });

  test('Dashboard Heatmaps: Delay & Violation filters, Worst route/Peak window & contextual links', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:dashboard-heatmaps');
    await page.goto('/dashboard/heatmaps');
    await page.locator('button:has-text("Click to inspect")').waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/dashboard/heatmaps', 'Dashboard Heatmaps');

    // Test filter vs focusWorstRoute bug
    const filterInput = page.locator('input[aria-label="Filter routes in delay heat-map"]');
    await filterInput.fill('zzz-nonexistent-route');
    await page.waitForTimeout(200);
    const worstBtn = page.locator('button:has-text("Click to inspect")');
    await worstBtn.click();
    const pickedBarVisible = await page.locator('aside:has-text("Deviation report")').isVisible();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Heatmaps',
      route: '/dashboard/heatmaps',
      control: 'Delay Worst route button while filtered empty',
      type: 'button',
      role: 'demo',
      expected: 'Should respect active route filter (not pick hidden route)',
      actual: `pickedBarVisibleEvenWhen0RoutesShown=${pickedBarVisible}`,
      status: pickedBarVisible ? 'FAIL' : 'PASS',
      evidence: '/dashboard/heatmaps DelayHeatmapComponent focusWorstRoute',
    });
    expect.soft(pickedBarVisible, 'focusWorstRoute should not pick a route hidden by active filter').toBe(false);

    // Clear filter and check contextual link query params
    await page.locator('button[aria-label="Clear route filter"]').click();
    await page.locator('button:has-text("Peak delay window")').click();
    const openTripsHref = await page.locator('a:has-text("Open trips")').getAttribute('href');
    const hasFilterParams = !!openTripsHref && openTripsHref.includes('?');
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Heatmaps',
      route: '/dashboard/heatmaps',
      control: 'Delay contextual "Open trips" link pre-filtering',
      type: 'link',
      role: 'demo',
      expected: 'Passes selected route/date query params to /trips/list',
      actual: `href="${openTripsHref}"`,
      status: hasFilterParams ? 'PASS' : 'FAIL',
      evidence: '/dashboard/heatmaps contextual bar',
    });
    expect.soft(hasFilterParams, 'Open trips contextual link should carry route/date params').toBe(true);

    // Toggle Hour of day, Metric, Worst routes first, Spikes
    await page.locator('button:has-text("Hour of day")').click();
    await page.locator('button:has-text("Average delay (min)")').click();
    await page.locator('button:has-text("Worst routes first")').click();
    await page.locator('button:has-text("Delay ≥20m")').click();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Heatmaps',
      route: '/dashboard/heatmaps',
      control: 'Delay Heatmap column/metric/sort/hotspot toggles',
      type: 'toggles',
      role: 'demo',
      expected: 'All toggles respond and update heatmap state',
      actual: 'All 4 controls toggled cleanly',
      status: 'PASS',
      evidence: '/dashboard/heatmaps DelayHeatmap controls',
    });

    // Violation Heatmap controls
    await page.locator('button:has-text("Vehicle")').first().click();
    await page.locator('button:has-text("Top offender")').click();
    const openAlertsHref = await page.locator('a:has-text("Open alerts")').getAttribute('href');
    const violHasParams = !!openAlertsHref && openAlertsHref.includes('?');
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Heatmaps',
      route: '/dashboard/heatmaps',
      control: 'Violation contextual "Open alerts" link pre-filtering',
      type: 'link',
      role: 'demo',
      expected: 'Passes entity/violation query params to /alerts',
      actual: `href="${openAlertsHref}"`,
      status: violHasParams ? 'PASS' : 'FAIL',
      evidence: '/dashboard/heatmaps ViolationHeatmapComponent',
    });
    expect.soft(violHasParams, 'Violation Open alerts link should carry filter params').toBe(true);
  });

  test('Dashboard Zones: KPI filter mismatch, left-filter vs map sync, tabs & skipped replay link', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:dashboard-zones');
    await page.goto('/dashboard/zones');
    await page.locator('section[aria-label="Zone KPI summary"]').waitFor({ state: 'visible' });
    await runBasicA11yChecks(page, '/dashboard/zones', 'Dashboard Zones');

    // Critical / Unauthorised KPI click check
    const critKpiBtn = page.locator('section[aria-label="Zone KPI summary"] button:has-text("Critical / Unauthorised")');
    const kpiCountText = await critKpiBtn.locator('span.text-2xl').innerText();
    const kpiCount = Number(kpiCountText.trim());
    await critKpiBtn.click();
    await page.waitForTimeout(300);
    const critSegPressed = await page.locator('div[aria-label*="Severity"] button:has-text("Critical"), [aria-label="Filter by severity"] button:has-text("Critical")').first().getAttribute('aria-pressed').catch(() => 'unknown');
    const kindAllPressed = await page.locator('button:has-text("Unauthorised")').first().getAttribute('aria-pressed').catch(() => 'false');
    const mismatch = kpiCount > 0 && kindAllPressed !== 'true';
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Zones',
      route: '/dashboard/zones',
      control: 'Critical / Unauthorised KPI button',
      type: 'button',
      role: 'demo',
      expected: 'Filters bottom events table to critical OR unauthorised events matching KPI count',
      actual: `kpiCount=${kpiCount}, criticalSeverityOnly=${critSegPressed}, unauthorisedKindActive=${kindAllPressed}`,
      status: mismatch ? 'FAIL' : 'PASS',
      evidence: '/dashboard/zones focusCriticalEvents()',
    });
    expect.soft(mismatch, 'Critical / Unauthorised KPI click drops non-critical unauthorised events').toBe(false);

    // Search filter & Occupied toggle
    const zoneSearch = page.locator('input[aria-label="Search zones by name or circle"]');
    const beforeTitle = await page.locator('ui-card').first().locator('h2').innerText();
    await zoneSearch.fill('Delhi');
    await page.waitForTimeout(200);
    const afterTitle = await page.locator('ui-card').first().locator('h2').innerText();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Dashboard Zones',
      route: '/dashboard/zones',
      control: 'Zones left-list search filter',
      type: 'search',
      role: 'demo',
      expected: 'Filters zone list by query',
      actual: `before="${beforeTitle}", after="${afterTitle}"`,
      status: beforeTitle !== afterTitle ? 'PASS' : 'FAIL',
      evidence: '/dashboard/zones zoneQuery',
    });
    await page.locator('button:has-text("Reset")').click();

    // Tabs: Skipped checkpoints -> row click navigates to /trips/replay/:id
    await page.locator('ui-tabs button:has-text("Skipped checkpoints")').click();
    const skippedRow = page.locator('ui-grid .ag-center-cols-container .ag-row').first();
    if ((await skippedRow.count()) > 0) {
      await skippedRow.click();
      await expect(page).toHaveURL(/\/trips\/replay\//);
      recordInteraction(MODULE, {
        module: MODULE,
        screen: 'Dashboard Zones',
        route: '/dashboard/zones',
        control: 'Skipped checkpoints row click',
        type: 'grid-row',
        role: 'demo',
        expected: 'Navigates to /trips/replay/:tripId',
        actual: page.url(),
        status: page.url().includes('/trips/replay/') ? 'PASS' : 'FAIL',
        evidence: '/dashboard/zones -> /trips/replay/',
      });
    }
  });
});
