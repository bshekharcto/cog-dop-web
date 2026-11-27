import * as fs from 'node:fs';
import * as path from 'node:path';
import { Page } from '@playwright/test';
import { test, expect, DEMO_ACCOUNTS, DemoAccountSpec, loginAs, logout } from '../fixtures/auth.fixture';

interface RbacObservation {
  area: string;
  username: string;
  role: string;
  expectedPermission: string;
  expectedAllowed: boolean;
  actualVisible: boolean;
  canInvoke: boolean;
  actualResult: string;
  backendRequestsDuringTest: number;
  notes: string;
}

const EVIDENCE_PATH = path.resolve(process.cwd(), 'test-results', 'rbac-ui-evidence.json');

function record(obs: RbacObservation): void {
  fs.mkdirSync(path.dirname(EVIDENCE_PATH), { recursive: true });
  let existing: RbacObservation[] = [];
  if (fs.existsSync(EVIDENCE_PATH)) {
    try {
      existing = JSON.parse(fs.readFileSync(EVIDENCE_PATH, 'utf8')) as RbacObservation[];
    } catch {
      existing = [];
    }
  }
  const idx = existing.findIndex(x => x.area === obs.area && x.username === obs.username);
  if (idx >= 0) existing[idx] = obs;
  else existing.push(obs);
  fs.writeFileSync(EVIDENCE_PATH, JSON.stringify(existing, null, 2), 'utf8');
}

async function runForAllRoles(
  page: Page,
  fn: (acct: DemoAccountSpec) => Promise<void>
): Promise<void> {
  for (const acct of DEMO_ACCOUNTS) {
    await loginAs(page, acct);
    await fn(acct);
    await logout(page);
  }
}

test.describe('Phase 2A — RBAC UI Runtime Investigation (6 Roles × 10 Action Areas)', () => {
  test('1. Global alert popup Acknowledge button visibility', async ({ page, networkGuard }) => {
    test.setTimeout(120_000);
    await runForAllRoles(page, async acct => {
      networkGuard.setContext(`rbac:global-popup:${acct.username}`);
      const beforeApi = networkGuard.snapshot().backendApiRequests.length;
      // Deterministic trigger: show popups for every severity, then step the fake clock past the
      // demo feed's 35s timer so it raises its first alert without a real wait.
      await page.evaluate(() => localStorage.setItem('dop.alertPopupMode', 'all'));
      // Install before navigating so the app's own timers are fake; the demo feed raises its first alert at ~35s.
      await page.clock.install();
      await page.goto('/dashboard');
      const popup = page.locator('app-alert-popups button[aria-label="Dismiss notification"]').first();
      // Step the clock (cards live 12s+, steps are 5s) so a popup is caught while on screen; give up after ~90s of fake time.
      for (let i = 0; i < 18 && !(await popup.isVisible()); i++) await page.clock.runFor(5_000);
      await expect(popup, `${acct.username}: the alert popup never appeared`).toBeVisible({ timeout: 5_000 });
      const ackBtn = page.locator('app-alert-popups button:has-text("Acknowledge")');
      const visible = (await ackBtn.count()) > 0 && (await ackBtn.first().isVisible());
      const expectedAllowed = acct.perms.alert !== 'READ';
      const afterApi = networkGuard.snapshot().backendApiRequests.length;

      record({
        area: 'Global alert popup Acknowledge',
        username: acct.username,
        role: acct.roleLabel,
        expectedPermission: 'Alert:WRITE',
        expectedAllowed,
        actualVisible: visible,
        canInvoke: visible,
        actualResult: visible ? 'VISIBLE' : 'HIDDEN',
        backendRequestsDuringTest: afterApi - beforeApi,
        notes: 'Popup forced with localStorage dop.alertPopupMode=all + page.clock.runFor(40s); test fails if no popup shows.',
      });

      expect(visible, `${acct.username} global alert Acknowledge visibility`).toBe(expectedAllowed);
    });
  });

  test('2. Control Room VehicleDetail Acknowledge button', async ({ page, networkGuard }) => {
    await runForAllRoles(page, async acct => {
      networkGuard.setContext(`rbac:vehicle-detail-ack:${acct.username}`);
      const beforeApi = networkGuard.snapshot().backendApiRequests.length;
      await page.goto('/control-room');
      const alertsOnlyBtn = page.locator('aside[aria-label="Vehicles"] button:has-text("Alerts only")');
      await alertsOnlyBtn.waitFor({ state: 'visible' });
      if ((await alertsOnlyBtn.getAttribute('aria-pressed')) !== 'true') {
        await alertsOnlyBtn.click();
      }
      const firstVehicle = page.locator('app-vehicle-list button').first();
      await firstVehicle.waitFor({ state: 'visible' });
      await firstVehicle.click();

      const detail = page.locator('app-vehicle-detail');
      await detail.waitFor({ state: 'visible' });
      const ackBtn = detail.locator('button:has-text("Acknowledge")');
      const visible = (await ackBtn.count()) > 0 && (await ackBtn.first().isVisible());
      const canInvoke = visible && (await ackBtn.first().isEnabled());
      const expectedAllowed = acct.perms.alert !== 'READ';

      // Verify actual invocation on a read-only account if exposed
      let actualResult = visible ? 'VISIBLE' : 'HIDDEN';
      if (!expectedAllowed && canInvoke) {
        await ackBtn.first().click();
        await page.waitForTimeout(300);
        actualResult = 'INVOKED_BY_READONLY';
      }

      const afterApi = networkGuard.snapshot().backendApiRequests.length;
      record({
        area: 'Control Room VehicleDetail Acknowledge',
        username: acct.username,
        role: acct.roleLabel,
        expectedPermission: 'Alert:WRITE',
        expectedAllowed,
        actualVisible: visible,
        canInvoke,
        actualResult,
        backendRequestsDuringTest: afterApi - beforeApi,
        notes: 'Selected first vehicle with open alerts in Control Room.',
      });

      expect.soft(visible, `${acct.username} VehicleDetail Acknowledge visibility`).toBe(expectedAllowed);
    });
  });

  test('3. Incident Detail drawer actions (Acknowledge, Log call, Add note, Escalate, Resolve)', async ({ page, networkGuard }) => {
    await runForAllRoles(page, async acct => {
      networkGuard.setContext(`rbac:incident-detail:${acct.username}`);
      const beforeApi = networkGuard.snapshot().backendApiRequests.length;
      await page.goto('/alerts/register');
      const firstRow = page.locator('table tbody tr').first();
      await firstRow.waitFor({ state: 'visible' });
      await firstRow.click();

      const detail = page.locator('inc-detail');
      await detail.waitFor({ state: 'visible' });
      const addNoteBtn = detail.locator('section[aria-label="Actions"] button:has-text("Add note")');
      const resolveBtn = detail.locator('section[aria-label="Actions"] button:has-text("Resolve")');
      const visible = (await addNoteBtn.count()) > 0 && (await addNoteBtn.isVisible());
      const canInvoke = visible && (await addNoteBtn.isEnabled()) && (await resolveBtn.isEnabled());
      const expectedAllowed = acct.perms.alert !== 'READ';

      let actualResult = visible ? 'VISIBLE' : 'HIDDEN';
      if (!expectedAllowed && canInvoke) {
        await addNoteBtn.click();
        const formInputVisible = await detail.locator('#inc-act-text').isVisible();
        if (formInputVisible) {
          actualResult = 'ACTION_FORM_OPENED_BY_READONLY';
        }
      }

      await page.keyboard.press('Escape');
      const afterApi = networkGuard.snapshot().backendApiRequests.length;

      record({
        area: 'Incident Detail actions',
        username: acct.username,
        role: acct.roleLabel,
        expectedPermission: 'Alert:WRITE',
        expectedAllowed,
        actualVisible: visible,
        canInvoke,
        actualResult,
        backendRequestsDuringTest: afterApi - beforeApi,
        notes: 'Checked section[aria-label="Actions"] inside inc-detail drawer.',
      });

      expect.soft(visible, `${acct.username} Incident Detail action buttons visibility`).toBe(expectedAllowed);
    });
  });

  test('4. Device Drawer Raise ticket button', async ({ page, networkGuard }) => {
    await runForAllRoles(page, async acct => {
      networkGuard.setContext(`rbac:device-drawer:${acct.username}`);
      const beforeApi = networkGuard.snapshot().backendApiRequests.length;
      await page.goto('/devices');
      const matchLabel = page.locator('dop-devices-tab ui-card p:has-text("match")');
      await matchLabel.waitFor({ state: 'visible' });
      const initialMatch = await matchLabel.innerText();
      const needsTicketFilter = page.locator('button:has-text("Needs ticket")');
      await needsTicketFilter.waitFor({ state: 'visible' });
      await needsTicketFilter.click();
      await expect(needsTicketFilter).toHaveAttribute('aria-pressed', 'true');
      await expect(matchLabel).not.toHaveText(initialMatch);
      await expect(page.locator('dop-devices-tab .overflow-x-auto')).not.toHaveClass(/opacity-60/);

      const firstRow = page.locator('dop-devices-tab table tbody tr').first();
      await firstRow.waitFor({ state: 'visible' });
      await firstRow.click();

      const drawer = page.locator('dop-device-drawer [role="dialog"]');
      await drawer.waitFor({ state: 'visible' });
      const raiseBtn = drawer.locator('button:has-text("Raise ticket")');
      const visible = (await raiseBtn.count()) > 0 && (await raiseBtn.isVisible());
      const canInvoke = visible && (await raiseBtn.isEnabled());
      // CLR-01: Asset vs Alert ownership of tickets is undecided; circle/division (alert:WRITE) keep access, only read-only roles are asserted.
      const expectedAllowed = acct.perms.asset !== 'READ' || acct.perms.alert !== 'READ';

      let actualResult = visible ? 'VISIBLE' : 'HIDDEN';
      if (!expectedAllowed && canInvoke) {
        await raiseBtn.click();
        const dialog = page.locator('dop-text-dialog [role="dialog"]');
        const dialogVisible = await dialog.isVisible();
        if (dialogVisible) {
          actualResult = 'RAISE_DIALOG_OPENED_BY_READONLY';
          await dialog.locator('button:has-text("Cancel")').click();
          await dialog.waitFor({ state: 'hidden' });
        }
      }

      await drawer.locator('button[aria-label="Close"]').click();
      await drawer.waitFor({ state: 'hidden' });
      const afterApi = networkGuard.snapshot().backendApiRequests.length;

      record({
        area: 'Device Drawer Raise ticket',
        username: acct.username,
        role: acct.roleLabel,
        expectedPermission: 'Asset:WRITE',
        expectedAllowed,
        actualVisible: visible,
        canInvoke,
        actualResult,
        backendRequestsDuringTest: afterApi - beforeApi,
        notes: 'Filtered devices by "Needs ticket" and opened first device drawer.',
      });

      expect.soft(visible, `${acct.username} Device Drawer Raise ticket visibility`).toBe(expectedAllowed);
    });
  });

  test('5. Devices, Tickets and Installations write actions', async ({ page, networkGuard }) => {
    await runForAllRoles(page, async acct => {
      networkGuard.setContext(`rbac:devices-tabs:${acct.username}`);
      const beforeApi = networkGuard.snapshot().backendApiRequests.length;
      await page.goto('/devices');
      await page.locator('button:has-text("Needs ticket")').click();
      await page.waitForTimeout(400);
      const devTableRaise = page.locator('dop-devices-tab table tbody button:has-text("Raise ticket")').first();
      const devVisible = (await devTableRaise.count()) > 0 && (await devTableRaise.isVisible());

      await page.locator('ui-tabs button:has-text("Tickets")').click();
      const ticketRaise = page.locator('dop-tickets-tab button:has-text("Raise ticket")');
      await page.waitForTimeout(400);
      const ticketVisible = (await ticketRaise.count()) > 0 && (await ticketRaise.isVisible());

      await page.locator('ui-tabs button:has-text("Installations")').click();
      const installReq = page.locator('dop-installs-tab button:has-text("Request installation")');
      await page.waitForTimeout(400);
      const installVisible = (await installReq.count()) > 0 && (await installReq.isVisible());

      const anyVisible = devVisible || ticketVisible || installVisible;
      // CLR-01: Asset vs Alert ownership of tickets is undecided; circle/division (alert:WRITE) keep access, only read-only roles are asserted.
      const expectedAllowed = acct.perms.asset !== 'READ' || acct.perms.alert !== 'READ';
      const afterApi = networkGuard.snapshot().backendApiRequests.length;

      record({
        area: 'Devices/Tickets/Installs write actions',
        username: acct.username,
        role: acct.roleLabel,
        expectedPermission: 'Asset:WRITE',
        expectedAllowed,
        actualVisible: anyVisible,
        canInvoke: anyVisible,
        actualResult: `devices=${devVisible}, tickets=${ticketVisible}, installs=${installVisible}`,
        backendRequestsDuringTest: afterApi - beforeApi,
        notes: 'circle and division have asset:READ, alert:WRITE; canWriteOps() exposes Asset write buttons to them.',
      });

      expect.soft(anyVisible, `${acct.username} Devices/Tickets/Installs write button visibility`).toBe(expectedAllowed);
    });
  });

  test('6. 3PL Available Vehicles request and ShareDetail approval actions', async ({ page, networkGuard }) => {
    await runForAllRoles(page, async acct => {
      networkGuard.setContext(`rbac:3pl-available:${acct.username}`);
      const beforeApi = networkGuard.snapshot().backendApiRequests.length;
      await page.goto('/trips/available');

      const vehicleRow = page.locator('app-available-page ui-grid').first().locator('.ag-center-cols-container .ag-row').first();
      await vehicleRow.waitFor({ state: 'visible' });
      await vehicleRow.click();
      const reqFormOpen = await page.locator('app-request-form button:has-text("Send request")').isVisible();
      if (reqFormOpen) {
        await page.locator('app-request-form button:has-text("Cancel")').click();
      }

      const shareRow = page.locator('app-available-page ui-grid').nth(1).locator('.ag-center-cols-container .ag-row').first();
      await shareRow.waitFor({ state: 'visible' });
      await shareRow.click();
      const shareDrawer = page.locator('app-share-detail');
      const addNoteBtn = shareDrawer.locator('button:has-text("Add note")');
      const shareActionVisible = (await addNoteBtn.count()) > 0 && (await addNoteBtn.isVisible());
      if (shareActionVisible || (await shareDrawer.locator('ui-drawer aside').isVisible())) {
        await page.keyboard.press('Escape');
      }

      const visible = reqFormOpen || shareActionVisible;
      const expectedAllowed = acct.perms.fleet !== 'READ';
      const afterApi = networkGuard.snapshot().backendApiRequests.length;

      record({
        area: '3PL Request & ShareDetail approvals',
        username: acct.username,
        role: acct.roleLabel,
        expectedPermission: 'Fleet:WRITE',
        expectedAllowed,
        actualVisible: visible,
        canInvoke: visible,
        actualResult: `requestFormOpens=${reqFormOpen}, shareActionsVisible=${shareActionVisible}`,
        backendRequestsDuringTest: afterApi - beforeApi,
        notes: 'Both RequestFormComponent and ShareDetailComponent lack Fleet:WRITE guards.',
      });

      expect.soft(visible, `${acct.username} 3PL request/approval actions visibility`).toBe(expectedAllowed);
    });
  });

  test('7. Report Schedules creation and deletion controls (other dev workstream)', async ({ page, networkGuard }) => {
    await runForAllRoles(page, async acct => {
      networkGuard.setContext(`rbac:report-schedules:${acct.username}`);
      const beforeApi = networkGuard.snapshot().backendApiRequests.length;
      await page.goto('/reports/schedules');

      const addBtn = page.locator('button:has-text("Add schedule")');
      await page.locator('ui-card:has-text("Saved schedules")').waitFor({ state: 'visible' });
      const addVisible = (await addBtn.count()) > 0 && (await addBtn.isVisible());
      const removeBtn = page.locator('table tbody button:has-text("Remove")').first();
      const removeVisible = (await removeBtn.count()) > 0 && (await removeBtn.isVisible());
      const visible = addVisible || removeVisible;
      const expectedAllowed = acct.perms.fleet !== 'READ';
      const afterApi = networkGuard.snapshot().backendApiRequests.length;

      record({
        area: 'Report Schedules create/delete',
        username: acct.username,
        role: acct.roleLabel,
        expectedPermission: 'Fleet:WRITE',
        expectedAllowed,
        actualVisible: visible,
        canInvoke: visible,
        actualResult: `addVisible=${addVisible}, removeVisible=${removeVisible}`,
        backendRequestsDuringTest: afterApi - beforeApi,
        notes: 'Owned by another developer; documented as handoff finding.',
      });

      expect.soft(visible, `${acct.username} Report Schedules write controls visibility`).toBe(expectedAllowed);
    });
  });

  test('8. MIS Builder create, edit, duplicate, delete controls', async ({ page, networkGuard }) => {
    await runForAllRoles(page, async acct => {
      networkGuard.setContext(`rbac:mis-builder:${acct.username}`);
      const beforeApi = networkGuard.snapshot().backendApiRequests.length;
      await page.goto('/reports/mis-builder');

      const newBtn = page.locator('button:has-text("New template")');
      await page.locator('ui-card:has-text("Saved templates")').waitFor({ state: 'visible' });
      const newVisible = (await newBtn.count()) > 0 && (await newBtn.isVisible());
      const editVisible = (await page.locator('table tbody button:has-text("Edit")').count()) > 0;
      const deleteVisible = (await page.locator('table tbody button:has-text("Delete")').count()) > 0;
      const visible = newVisible || editVisible || deleteVisible;
      const expectedAllowed = acct.perms.fleet !== 'READ';
      const afterApi = networkGuard.snapshot().backendApiRequests.length;

      record({
        area: 'MIS Builder CRUD',
        username: acct.username,
        role: acct.roleLabel,
        expectedPermission: 'Fleet:WRITE',
        expectedAllowed,
        actualVisible: visible,
        canInvoke: visible,
        actualResult: `new=${newVisible}, edit=${editVisible}, delete=${deleteVisible}`,
        backendRequestsDuringTest: afterApi - beforeApi,
        notes: 'Route only checks Fleet:READ; CRUD controls lack Fleet:WRITE guard.',
      });

      expect.soft(visible, `${acct.username} MIS Builder write controls visibility`).toBe(expectedAllowed);
    });
  });

  test('9. Shift Log entry creation and handover controls', async ({ page, networkGuard }) => {
    await runForAllRoles(page, async acct => {
      networkGuard.setContext(`rbac:shift-log:${acct.username}`);
      const beforeApi = networkGuard.snapshot().backendApiRequests.length;
      await page.goto('/alerts/shift-log');
      await page.waitForTimeout(400);

      const saveBtn = page.locator('button:has-text("Save entry")');
      const handoverBtn = page.locator('button:has-text("Hand over the")');
      const saveVisible = (await saveBtn.count()) > 0 && (await saveBtn.isVisible());
      const handoverVisible = (await handoverBtn.count()) > 0 && (await handoverBtn.isVisible());
      const visible = saveVisible || handoverVisible;
      const expectedAllowed = acct.perms.shift !== 'READ';
      const afterApi = networkGuard.snapshot().backendApiRequests.length;

      record({
        area: 'Shift Log create/handover',
        username: acct.username,
        role: acct.roleLabel,
        expectedPermission: 'Shift:WRITE',
        expectedAllowed,
        actualVisible: visible,
        canInvoke: visible,
        actualResult: `saveVisible=${saveVisible}, handoverVisible=${handoverVisible}`,
        backendRequestsDuringTest: afterApi - beforeApi,
        notes: 'ShiftLog uses canWriteOps() instead of Shift:WRITE, exposing controls to circle/division.',
      });

      expect.soft(visible, `${acct.username} Shift Log write controls visibility`).toBe(expectedAllowed);
    });
  });

  test('10. Alerts tab Open an incident link visibility', async ({ page, networkGuard }) => {
    await runForAllRoles(page, async acct => {
      networkGuard.setContext(`rbac:alerts-incident-link:${acct.username}`);
      const beforeApi = networkGuard.snapshot().backendApiRequests.length;
      await page.goto('/alerts');

      const queueReady = page.locator('cdk-virtual-scroll-viewport a[title="View vehicle on the map"], ui-empty[title="No alerts here"]').first();
      await queueReady.waitFor({ state: 'visible' });
      const incLink = page.locator('a[title="Open an incident"]').first();
      const visible = (await incLink.count()) > 0 && (await incLink.isVisible());
      const expectedAllowed = acct.perms.alert !== 'READ';
      const afterApi = networkGuard.snapshot().backendApiRequests.length;

      record({
        area: 'Alerts Open an incident link',
        username: acct.username,
        role: acct.roleLabel,
        expectedPermission: 'Alert:WRITE',
        expectedAllowed,
        actualVisible: visible,
        canInvoke: visible,
        actualResult: visible ? 'VISIBLE' : 'HIDDEN',
        backendRequestsDuringTest: afterApi - beforeApi,
        notes: 'Link is visible to Alert:READ users (auditor, viewer) without canWrite() guard.',
      });

      expect.soft(visible, `${acct.username} Open an incident link visibility`).toBe(expectedAllowed);
    });
  });
});
