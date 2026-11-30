import { test as base, expect, Page } from '@playwright/test';
import { NetworkGuard } from './network-guard';

export type DemoUsername = 'demo' | 'cro' | 'circle' | 'division' | 'auditor' | 'viewer';

export interface DemoAccountSpec {
  username: DemoUsername;
  password: string;
  displayName: string;
  roleLabel: string;
  expectedSidebar: string[];
  canSeePrivacyMenu: boolean;
  allowedSettingsRoutes: string[];
  deniedSettingsRoutes: string[];
  perms: {
    fleet: 'READ' | 'WRITE' | 'DELETE';
    map: 'READ' | 'WRITE' | 'DELETE';
    alert: 'READ' | 'WRITE' | 'DELETE';
    asset: 'READ' | 'WRITE' | 'DELETE';
    shift: 'READ' | 'WRITE' | 'DELETE';
    role: 'NONE' | 'READ' | 'WRITE' | 'DELETE';
  };
}

export const DEMO_ACCOUNTS: DemoAccountSpec[] = [
  {
    username: 'demo',
    password: '1234',
    displayName: 'Demo HQ Admin',
    roleLabel: 'HQ_ADMIN',
    expectedSidebar: [
      'Dashboard',
      'Control Room',
      'Hub & Trips',
      'Alerts & Incidents',
      'Device Health',
      'Reports',
      'Users & roles',
      'Alert rules',
      'Audit log',
    ],
    canSeePrivacyMenu: true,
    allowedSettingsRoutes: [
      '/settings/access-control',
      '/settings/alert-rules',
      '/settings/audit-log',
      '/settings/privacy',
    ],
    deniedSettingsRoutes: [],
    perms: { fleet: 'DELETE', map: 'DELETE', alert: 'DELETE', asset: 'DELETE', shift: 'DELETE', role: 'DELETE' },
  },
  {
    username: 'cro',
    password: '1234',
    displayName: 'Demo CRO',
    roleLabel: 'CONTROL_ROOM_OPERATOR',
    expectedSidebar: [
      'Dashboard',
      'Control Room',
      'Hub & Trips',
      'Alerts & Incidents',
      'Device Health',
      'Reports',
    ],
    canSeePrivacyMenu: false,
    allowedSettingsRoutes: [],
    deniedSettingsRoutes: [
      '/settings/access-control',
      '/settings/alert-rules',
      '/settings/audit-log',
      '/settings/privacy',
    ],
    perms: { fleet: 'WRITE', map: 'WRITE', alert: 'WRITE', asset: 'WRITE', shift: 'WRITE', role: 'NONE' },
  },
  {
    username: 'circle',
    password: '1234',
    displayName: 'Demo Circle Officer',
    roleLabel: 'CIRCLE_OFFICER',
    expectedSidebar: [
      'Dashboard',
      'Control Room',
      'Hub & Trips',
      'Alerts & Incidents',
      'Device Health',
      'Reports',
    ],
    canSeePrivacyMenu: false,
    allowedSettingsRoutes: [],
    deniedSettingsRoutes: [
      '/settings/access-control',
      '/settings/alert-rules',
      '/settings/audit-log',
      '/settings/privacy',
    ],
    perms: { fleet: 'READ', map: 'READ', alert: 'WRITE', asset: 'READ', shift: 'READ', role: 'NONE' },
  },
  {
    username: 'division',
    password: '1234',
    displayName: 'Demo Division Officer',
    roleLabel: 'DIVISION_OFFICER',
    expectedSidebar: [
      'Dashboard',
      'Control Room',
      'Hub & Trips',
      'Alerts & Incidents',
      'Device Health',
      'Reports',
    ],
    canSeePrivacyMenu: false,
    allowedSettingsRoutes: [],
    deniedSettingsRoutes: [
      '/settings/access-control',
      '/settings/alert-rules',
      '/settings/audit-log',
      '/settings/privacy',
    ],
    perms: { fleet: 'READ', map: 'READ', alert: 'WRITE', asset: 'READ', shift: 'READ', role: 'NONE' },
  },
  {
    username: 'auditor',
    password: '1234',
    displayName: 'Demo Auditor',
    roleLabel: 'AUDITOR',
    expectedSidebar: [
      'Dashboard',
      'Control Room',
      'Hub & Trips',
      'Alerts & Incidents',
      'Device Health',
      'Reports',
      'Audit log',
    ],
    canSeePrivacyMenu: false,
    allowedSettingsRoutes: ['/settings/audit-log'],
    deniedSettingsRoutes: [
      '/settings/access-control',
      '/settings/alert-rules',
      '/settings/privacy',
    ],
    perms: { fleet: 'READ', map: 'READ', alert: 'READ', asset: 'READ', shift: 'READ', role: 'READ' },
  },
  {
    username: 'viewer',
    password: '1234',
    displayName: 'Demo Viewer',
    roleLabel: 'VIEWER',
    expectedSidebar: [
      'Dashboard',
      'Control Room',
      'Hub & Trips',
      'Alerts & Incidents',
      'Device Health',
      'Reports',
    ],
    canSeePrivacyMenu: false,
    allowedSettingsRoutes: [],
    deniedSettingsRoutes: [
      '/settings/access-control',
      '/settings/alert-rules',
      '/settings/audit-log',
      '/settings/privacy',
    ],
    perms: { fleet: 'READ', map: 'READ', alert: 'READ', asset: 'READ', shift: 'READ', role: 'NONE' },
  },
];

export async function loginAs(page: Page, account: DemoAccountSpec): Promise<void> {
  await page.goto('/login');
  await page.locator('#user').fill(account.username);
  await page.locator('#pass').fill(account.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.locator('header button[aria-haspopup="true"]')).toHaveAttribute('title', account.displayName);
}

export async function logout(page: Page): Promise<void> {
  const trigger = page.locator('header button[aria-haspopup="true"]');
  await trigger.click();
  await page.locator('div[role="menu"] button[role="menuitem"]:has-text("Log out")').click();
  await expect(page).toHaveURL(/\/login/);
}

export async function getSidebarLabels(page: Page): Promise<string[]> {
  return page.locator('aside[aria-label="Main navigation"] nav a.nav-link').allInnerTexts().then(items =>
    items.map(s => s.trim()).filter(Boolean)
  );
}

export const test = base.extend<{ networkGuard: NetworkGuard }>({
  networkGuard: async ({ page }, use) => {
    const guard = new NetworkGuard(page);
    await use(guard);
  },
});

export { expect };
