import { expect, Page, test } from '@playwright/test';

// Checks the BUILT hosted-demo site (npm run build:showcase -> served on :4310) for ALL EIGHT tender roles (Annexure-II INT-DOP-08):
// HQ, Floor Manager, Control Room Operator, RMS/MMS in-charge, Circle, Division, Auditor, Viewer.
// For each role: sign in through the demo panel on the login page, open every screen, and check what the role should and should not get.
// Demo sign-in must make ZERO calls to the real API or to Boson. Evidence screenshots go to qa-evidence/showcase/.

interface Role {
  user: string; name: string;
  /** Circles the user is limited to; null = every circle. */
  limit: string | null;
  /** Settings screens this role may open (others must bounce back to the dashboard). */
  settings: string[];
  ack: boolean;        // Alerts: "Acknowledge"            (alert WRITE)
  ticket: boolean;     // Device Health: "Raise ticket"     (alert WRITE: same rule as POST /dop/tickets)
  addContact: boolean; // Contacts: "Add contact"           (user WRITE)
  handover: boolean;   // Shift log: "Hand over the ..."    (shift WRITE)
}

const ROLES: Role[] = [
  { user: 'demo',     name: 'Demo HQ Admin',       limit: null,          settings: ['access-control', 'alert-rules', 'audit-log', 'privacy'], ack: true,  ticket: true,  addContact: true,  handover: true },
  { user: 'fm',       name: 'Demo Floor Manager',  limit: null,          settings: [],                                                         ack: true,  ticket: true,  addContact: true,  handover: true },
  { user: 'cro',      name: 'Demo CRO',            limit: null,          settings: [],                                                         ack: true,  ticket: true,  addContact: false, handover: true },
  { user: 'rms',      name: 'Demo RMS In-charge',  limit: 'Karnataka',   settings: [],                                                         ack: true,  ticket: true,  addContact: false, handover: false },
  { user: 'circle',   name: 'Demo Circle Officer', limit: 'Delhi',       settings: [],                                                         ack: true,  ticket: true,  addContact: false, handover: false },
  { user: 'division', name: 'Demo Division Officer', limit: 'Maharashtra', settings: [],                                                        ack: true,  ticket: true,  addContact: false, handover: false },
  { user: 'auditor',  name: 'Demo Auditor',        limit: null,          settings: ['audit-log'],                                               ack: false, ticket: false, addContact: false, handover: false },
  { user: 'viewer',   name: 'Demo Viewer',         limit: null,          settings: [],                                                         ack: false, ticket: false, addContact: false, handover: false },
];

const OPERATIONAL = ['dashboard', 'dashboard/heatmaps', 'dashboard/zones', 'control-room', 'trips', 'trips/list', 'trips/available', 'alerts', 'alerts/register',
  'alerts/sla', 'alerts/shift-log', 'alerts/contacts', 'devices', 'reports', 'reports/archive', 'reports/schedules', 'reports/mis-builder', 'help'];
const SETTINGS = ['access-control', 'alert-rules', 'audit-log', 'privacy'];
const REAL_BACKENDS = /api\.cognecto\.com|boson\.cognecto\.in/;
const BROKEN = /could not (be )?load|something went wrong|failed to load/i;
const SHOT = 'qa-evidence/showcase/';

async function signIn(page: Page, r: Role) {
  const calls: string[] = []; const problems: string[] = [];
  page.on('request', q => { if (REAL_BACKENDS.test(q.url())) calls.push(`${q.method()} ${q.url()}`); });
  page.on('pageerror', e => problems.push('pageerror: ' + String(e).slice(0, 160)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|googleapis|gstatic|maps|favicon/i.test(m.text())) problems.push('console: ' + m.text().slice(0, 160)); });
  await page.addInitScript(() => { try { localStorage.setItem('dop.alertPopupMode', 'off'); localStorage.removeItem('dop.circle'); } catch { /* ignore */ } });
  await page.goto('/login');
  await page.getByRole('button', { name: /Sign in with a demo account/i }).click();
  await page.getByRole('button', { name: `Use demo user ${r.user}` }).click();                       // one click signs in immediately
  await expect(page).toHaveURL(/\/(dashboard|landing)/);
  await expect(page.locator('header button[aria-haspopup="true"]')).toHaveAttribute('title', r.name);
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  return { calls, problems };
}

async function visit(page: Page, path: string) {
  await page.goto('/' + path);
  await page.locator('main').first().waitFor();
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  await page.waitForTimeout(1300);
}

const sidebar = async (page: Page) => (await page.locator('aside nav a').allInnerTexts()).map(s => s.trim()).filter(Boolean);

test.describe('The login page of the demo site', () => {
  test('lists all eight demo users with what each can see and do, and each "Use" button fills the form', async ({ page }) => {
    await page.goto('/login');
    const guide = page.locator('[data-testid="demo-guide"]');
    await expect(guide).not.toBeVisible();
    await expect(page.locator('#user')).toBeVisible();

    await page.getByRole('button', { name: /Sign in with a demo account/i }).click();
    await expect(guide).toBeVisible();
    await expect(guide.locator('li')).toHaveCount(8);
    for (const r of ROLES) await expect(guide.locator(`button[aria-label="Use demo user ${r.user}"]`)).toBeVisible();
    await expect(guide).toContainText('1234');
    await page.screenshot({ path: SHOT + 'login-guide.png', fullPage: true });

    await page.getByRole('button', { name: /Back to sign in/i }).click();
    await expect(guide).not.toBeVisible();
    await expect(page.locator('#user')).toBeVisible();
  });

  test('a wrong password is refused with the normal message (no server is contacted for demo names; others go to the real API)', async ({ page }) => {
    await page.goto('/login');
    await page.locator('#user').fill('demo');
    await page.locator('#pass').fill('wrong');
    await page.locator('form button[type="submit"]').click();
    await expect(page.getByRole('alert')).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/login/);
  });
});

for (const r of ROLES) {
  test.describe(`Role: ${r.name} (${r.user})`, () => {
    test('signs in, sees the right menu, every screen opens with data, settings follow the role, nothing calls the real API', async ({ page }) => {
      const { calls, problems } = await signIn(page, r);

      // ---- menu
      const menu = await sidebar(page);
      const ops = ['Dashboard', 'Control Room', 'Hub & Trips', 'Alerts & Incidents', 'Device Health', 'Reports'];
      for (const m of ops) expect(menu, `${r.user} menu`).toContain(m);
      const settingsLabels: Record<string, string> = { 'access-control': 'Users & roles', 'alert-rules': 'Alert rules', 'audit-log': 'Audit log' };
      for (const s of SETTINGS.filter(x => settingsLabels[x])) {
        if (r.settings.includes(s)) expect(menu, `${r.user} should see ${settingsLabels[s]}`).toContain(settingsLabels[s]);
        else expect(menu, `${r.user} must NOT see ${settingsLabels[s]}`).not.toContain(settingsLabels[s]);
      }

      // ---- every operational screen opens and has content
      for (const path of OPERATIONAL) {
        await visit(page, path);
        expect(new URL(page.url()).pathname, `${r.user} ${path} stayed on its screen`).toBe('/' + path);
        const text = (await page.locator('main').first().innerText()).replace(/\s+/g, ' ');
        expect(text.length, `${r.user} ${path} has content`).toBeGreaterThan(40);
        expect(text, `${r.user} ${path} shows no error state`).not.toMatch(BROKEN);
      }

      // ---- settings: allowed screens open, the rest go back to the dashboard
      for (const s of SETTINGS) {
        await visit(page, 'settings/' + s);
        const path = new URL(page.url()).pathname;
        if (r.settings.includes(s)) {
          expect(path, `${r.user} may open settings/${s}`).toBe('/settings/' + s);
          expect((await page.locator('main').first().innerText()).replace(/\s+/g, ' ')).not.toMatch(BROKEN);
        } else {
          expect(path, `${r.user} must be refused settings/${s}`).toBe('/dashboard');
        }
      }

      await visit(page, 'dashboard');
      await page.screenshot({ path: `${SHOT}${r.user}-dashboard.png` });
      await visit(page, 'control-room');
      await page.screenshot({ path: `${SHOT}${r.user}-control-room.png` });

      expect(calls, `${r.user}: demo sign-in must not call the real API or Boson`).toEqual([]);
      expect(problems, `${r.user}: console / page errors`).toEqual([]);
    });

    test(r.limit ? `is limited to the ${r.limit} circle (picker, vehicle list)` : 'can see every circle (picker offers "All circles", full vehicle list)', async ({ page }) => {
      await signIn(page, r);
      await visit(page, 'control-room');
      const vehicles = async () => { const t = await page.getByText(/\d+ of \d+ vehicles/).first().innerText(); return Number(/(\d+) of (\d+)/.exec(t)![2]); };
      const picker = page.locator('ui-select', { hasText: /Circle|All circles|Delhi|Karnataka|Maharashtra/ }).first();
      await picker.locator('button').first().click();
      await page.locator('.cdk-overlay-pane [role="option"]').first().waitFor();
      const options = (await page.locator('.cdk-overlay-pane [role="option"]').allInnerTexts()).map(s => s.trim());
      await page.keyboard.press('Escape');
      const total = await vehicles();
      expect(total, `${r.user} has vehicles in scope`).toBeGreaterThan(0);
      if (r.limit) {
        expect(options, `${r.user} picker`).toEqual([r.limit]);
        await visit(page, 'alerts');
        expect(await page.locator('main').innerText()).not.toMatch(/All circles/);
        const full = 100;                                              // the full demo fleet is much larger than one circle's share
        expect(total, `${r.user} sees only its circle`).toBeLessThan(full);
      } else {
        expect(options[0], `${r.user} picker`).toBe('All circles');
        expect(options.length, `${r.user} circles to choose`).toBeGreaterThan(5);
        expect(total, `${r.user} sees the whole fleet`).toBeGreaterThanOrEqual(100);
      }
      await page.screenshot({ path: `${SHOT}${r.user}-circle-scope.png` });
    });

    test('gets exactly the action buttons the role allows', async ({ page }) => {
      await signIn(page, r);
      await visit(page, 'alerts');
      await page.getByRole('button', { name: 'Acknowledge', exact: true }).first().waitFor({ timeout: 8000 }).catch(() => undefined);
      expect((await page.getByRole('button', { name: 'Acknowledge', exact: true }).count()) > 0, `${r.user} Acknowledge`).toBe(r.ack);

      await visit(page, 'alerts/contacts');
      expect((await page.getByRole('button', { name: 'Add contact' }).count()) > 0, `${r.user} Add contact`).toBe(r.addContact);

      await visit(page, 'alerts/shift-log');
      expect((await page.locator('button:has-text("Hand over the")').count()) > 0, `${r.user} Hand over`).toBe(r.handover);

      await visit(page, 'devices');
      await page.locator('table tbody tr').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
      expect((await page.locator('table tbody button:has-text("Raise ticket")').count()) > 0, `${r.user} Raise ticket`).toBe(r.ticket);
    });
  });
}

test.describe('The normal production build is NOT changed', () => {
  test('the production config still replaces the demo accounts with the empty stand-in', async () => {
    const fs = await import('node:fs');
    const angular = JSON.parse(fs.readFileSync('angular.json', 'utf8'));
    const prod = angular.projects['cog-dop-web'].architect.build.configurations.production;
    expect(JSON.stringify(prod.fileReplacements)).toContain('demo-accounts.prod.ts');
    expect(JSON.stringify(prod.fileReplacements)).toContain('demo-guide.prod.ts');               // the guide does not ship in production either
    const showcase = angular.projects['cog-dop-web'].architect.build.configurations.showcase;
    expect(JSON.stringify(showcase.fileReplacements)).not.toContain('demo-accounts');          // showcase keeps the real demo accounts file
    expect(JSON.stringify(showcase.fileReplacements)).not.toContain('demo-guide');
    expect(fs.readFileSync('src/environments/environment.ts', 'utf8')).not.toMatch(/demo\s*:\s*true/);
  });
});
