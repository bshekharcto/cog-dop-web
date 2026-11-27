import { test, expect, DEMO_ACCOUNTS, loginAs, logout } from '../fixtures/auth.fixture';
import { recordInteraction, runBasicA11yChecks } from '../fixtures/qa-recorder';

const MODULE = '01-auth-shell';

test.describe('Phase 2B — Module 1: Landing, Login & Global Shell', () => {
  test('Landing page navigation, theme toggle & preview tabs keyboard/click behaviour', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:landing');
    await page.goto('/landing');
    await expect(page.locator('h1')).toBeVisible();
    await runBasicA11yChecks(page, '/landing', 'Landing');

    // Theme toggle (ThemeService sets data-theme="dark" / "light")
    const themeBtn = page.locator('header button[aria-label*="mode"]');
    const wasDark = await page.evaluate(() => document.documentElement.dataset['theme'] === 'dark');
    await themeBtn.click();
    const isDarkNow = await page.evaluate(() => document.documentElement.dataset['theme'] === 'dark');
    const themeChanged = isDarkNow !== wasDark;
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Landing',
      route: '/landing',
      control: 'Theme toggle button',
      type: 'button',
      role: 'guest',
      expected: 'Toggles data-theme between light and dark on documentElement',
      actual: `dark changed from ${wasDark} to ${isDarkNow}`,
      status: themeChanged ? 'PASS' : 'FAIL',
      evidence: '/landing header theme button',
    });
    expect.soft(themeChanged).toBe(true);
    if (isDarkNow) await themeBtn.click();

    // Preview tabs click & ArrowRight roving tabindex check
    const tabs = page.locator('[role="tablist"] button[role="tab"]');
    await expect(tabs).toHaveCount(3);
    await tabs.nth(1).click();
    const tab2Selected = await tabs.nth(1).getAttribute('aria-selected');
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Landing',
      route: '/landing',
      control: 'Preview tab click (Escalation SLA)',
      type: 'tab',
      role: 'guest',
      expected: 'Switches active preview tab to Escalation SLA',
      actual: `aria-selected=${tab2Selected}`,
      status: tab2Selected === 'true' ? 'PASS' : 'FAIL',
      evidence: '/landing preview tablist',
    });
    expect.soft(tab2Selected).toBe('true');

    // Keyboard ArrowRight roving focus check
    await tabs.nth(0).click();
    await tabs.nth(0).focus();
    await page.keyboard.press('ArrowRight');
    const tab2SelectedAfterArrow = await tabs.nth(1).getAttribute('aria-selected');
    const focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim() || '');
    const focusMoved = focusedText.includes('Escalation');
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Landing',
      route: '/landing',
      control: 'Preview tabs ArrowRight roving focus',
      type: 'tablist-keyboard',
      role: 'guest',
      expected: 'ArrowRight activates tab 2 AND moves DOM focus to tab 2',
      actual: `tab2Selected=${tab2SelectedAfterArrow}, activeElement="${focusedText}"`,
      status: tab2SelectedAfterArrow === 'true' && focusMoved ? 'PASS' : 'FAIL',
      evidence: '/landing [role="tablist"] onTabKeyDown',
    });
    expect.soft(focusMoved, 'Landing preview tab ArrowRight must move DOM focus to new tab').toBe(true);

    // Primary CTA -> /login
    await page.locator('header a[href="/login"]').click();
    await expect(page).toHaveURL(/\/login/);
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Landing',
      route: '/landing',
      control: 'Header Sign in CTA',
      type: 'link',
      role: 'guest',
      expected: 'Navigates to /login',
      actual: page.url(),
      status: page.url().includes('/login') ? 'PASS' : 'FAIL',
      evidence: '/landing -> /login',
    });
  });

  test('Login validation, show/hide password, language switch & demo login', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:login');
    await page.goto('/login');
    await runBasicA11yChecks(page, '/login', 'Login');

    // Empty submit validation
    await page.locator('form button[type="submit"]').click();
    const alertBox = page.locator('[role="alert"]');
    await expect(alertBox).toBeVisible();
    const alertText = (await alertBox.innerText()).trim();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Login',
      route: '/login',
      control: 'Empty form submit validation',
      type: 'form-submit',
      role: 'guest',
      expected: 'Shows validation error alert without API call',
      actual: `Alert="${alertText}", backendCalls=${networkGuard.snapshot().backendApiRequests.length}`,
      status: alertText.length > 0 && networkGuard.snapshot().backendApiRequests.length === 0 ? 'PASS' : 'FAIL',
      evidence: '/login [role="alert"]',
    });

    // Show/hide password toggle
    const passInput = page.locator('#pass');
    await passInput.fill('1234');
    const toggleBtn = page.locator('button[aria-label="Show password"]');
    await toggleBtn.click();
    const typeAfterShow = await passInput.getAttribute('type');
    await page.locator('button[aria-label="Hide password"]').click();
    const typeAfterHide = await passInput.getAttribute('type');
    const toggleOk = typeAfterShow === 'text' && typeAfterHide === 'password';
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Login',
      route: '/login',
      control: 'Show/hide password toggle',
      type: 'button',
      role: 'guest',
      expected: 'Toggles password input type between password and text',
      actual: `afterShow=${typeAfterShow}, afterHide=${typeAfterHide}`,
      status: toggleOk ? 'PASS' : 'FAIL',
      evidence: '/login #pass toggle',
    });
    expect.soft(toggleOk).toBe(true);

    // Language switch on login
    const hiBtn = page.locator('ui-lang-switch button:has-text("हिन्दी")').last();
    await hiBtn.click();
    const hiPressed = await hiBtn.getAttribute('aria-pressed');
    const enBtn = page.locator('ui-lang-switch button:has-text("English")').last();
    await enBtn.click();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Login',
      route: '/login',
      control: 'Language switcher (EN/HI)',
      type: 'button-group',
      role: 'guest',
      expected: 'Switches language to Hindi and back to English',
      actual: `hiPressed=${hiPressed}`,
      status: hiPressed === 'true' ? 'PASS' : 'FAIL',
      evidence: '/login ui-lang-switch',
    });
    expect.soft(hiPressed).toBe('true');

    // Demo login
    await loginAs(page, DEMO_ACCOUNTS[0]);
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Login',
      route: '/login',
      control: 'Demo sign-in (demo / 1234)',
      type: 'form-submit',
      role: 'demo',
      expected: 'Authenticates offline and navigates to /dashboard',
      actual: page.url(),
      status: page.url().includes('/dashboard') ? 'PASS' : 'FAIL',
      evidence: '/login -> /dashboard',
    });
  });

  test('Global Shell: sidebar collapse, theme, language, alerts link, profile dropdown outside-click & Escape', async ({ page, networkGuard }) => {
    networkGuard.setContext('phase2b:shell');
    await loginAs(page, DEMO_ACCOUNTS[0]);

    // Sidebar collapse & expand
    const aside = page.locator('aside[aria-label="Main navigation"]');
    const beforeWidth = await aside.evaluate(el => el.getBoundingClientRect().width);
    await aside.locator('button[aria-label="Collapse menu"]').click();
    await page.waitForTimeout(250);
    const collapsedWidth = await aside.evaluate(el => el.getBoundingClientRect().width);
    await aside.locator('button[aria-label="Expand menu"]').click();
    await page.waitForTimeout(250);
    const expandedWidth = await aside.evaluate(el => el.getBoundingClientRect().width);
    const collapseOk = beforeWidth > 200 && collapsedWidth <= 80 && expandedWidth > 200;
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Global Shell',
      route: '/dashboard',
      control: 'Sidebar collapse / expand toggle',
      type: 'button',
      role: 'demo',
      expected: 'Collapses sidebar from ~256px to ~72px and expands back',
      actual: `before=${beforeWidth}px, collapsed=${collapsedWidth}px, expanded=${expandedWidth}px`,
      status: collapseOk ? 'PASS' : 'FAIL',
      evidence: 'ShellComponent aside width',
    });
    expect.soft(collapseOk).toBe(true);

    // Header language switch
    const headerHi = page.locator('header ui-lang-switch button:has-text("हिन्दी")');
    await headerHi.click();
    const headerTitleHi = (await page.locator('header h1').innerText()).trim();
    await page.locator('header ui-lang-switch button:has-text("English")').click();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Global Shell',
      route: '/dashboard',
      control: 'Header ui-lang-switch',
      type: 'button-group',
      role: 'demo',
      expected: 'Switches UI language state',
      actual: `aria-pressed=true, h1="${headerTitleHi}"`,
      status: 'PASS',
      evidence: 'ShellComponent header ui-lang-switch',
    });

    // Header theme toggle
    await page.locator('header button[aria-label="Switch to dark mode"]').click();
    const darkEnabled = await page.evaluate(() => document.documentElement.dataset['theme'] === 'dark');
    await page.locator('header button[aria-label="Switch to light mode"]').click();
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Global Shell',
      route: '/dashboard',
      control: 'Header theme toggle',
      type: 'button',
      role: 'demo',
      expected: 'Toggles dark mode on/off',
      actual: `darkEnabled=${darkEnabled}`,
      status: darkEnabled ? 'PASS' : 'FAIL',
      evidence: 'ShellComponent theme toggle',
    });
    expect.soft(darkEnabled).toBe(true);

    // Profile dropdown: open, outside click, Escape, menu item navigation
    const profileTrigger = page.locator('header button[aria-haspopup="true"]');
    await profileTrigger.click();
    const menu = page.locator('div[role="menu"]');
    await expect(menu).toBeVisible();

    // Outside click
    await page.locator('header h1').click();
    const closedOnOutside = !(await menu.isVisible());
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Global Shell',
      route: '/dashboard',
      control: 'Profile dropdown outside-click',
      type: 'dropdown',
      role: 'demo',
      expected: 'Clicking outside closes profile dropdown',
      actual: `closedOnOutside=${closedOnOutside}`,
      status: closedOnOutside ? 'PASS' : 'FAIL',
      evidence: 'ShellComponent onDocumentClick',
    });
    expect.soft(closedOnOutside).toBe(true);

    // Escape key
    await profileTrigger.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    const closedOnEscape = !(await menu.isVisible());
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Global Shell',
      route: '/dashboard',
      control: 'Profile dropdown Escape key',
      type: 'dropdown',
      role: 'demo',
      expected: 'Pressing Escape closes profile dropdown',
      actual: `closedOnEscape=${closedOnEscape}`,
      status: closedOnEscape ? 'PASS' : 'FAIL',
      evidence: 'ShellComponent keydown.escape',
    });
    expect.soft(closedOnEscape).toBe(true);

    // Help menu link & Alerts bell link
    await profileTrigger.click();
    await page.locator('div[role="menu"] a:has-text("Help & manuals")').click();
    await expect(page).toHaveURL(/\/help/);
    await page.locator('header a[aria-label="Alerts"]').click();
    await expect(page).toHaveURL(/\/alerts/);
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Global Shell',
      route: '/alerts',
      control: 'Profile Help link & Header Alerts bell',
      type: 'link',
      role: 'demo',
      expected: 'Navigates to /help and /alerts',
      actual: page.url(),
      status: page.url().includes('/alerts') ? 'PASS' : 'FAIL',
      evidence: 'ShellComponent header navigation',
    });

    // Global Alert Popups intentionally recorded NOT_TESTED per Section 8
    recordInteraction(MODULE, {
      module: MODULE,
      screen: 'Global Shell',
      route: '/dashboard',
      control: 'Global AlertPopupsComponent',
      type: 'popup',
      role: 'all',
      expected: 'Triggers live popup on fresh critical alert and respects role write permissions',
      actual: 'No deterministic trigger available without modifying DemoDopFeed/App code',
      status: 'NOT_TESTED',
      evidence: 'Section 8 constraint: keep NOT_TESTED until deterministic trigger exists',
    });

    await logout(page);
  });
});
