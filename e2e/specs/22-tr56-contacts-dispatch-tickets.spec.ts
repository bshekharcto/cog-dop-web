import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// TR-56 browser audit (2026-11-26): live contacts directory CRUD, breakdown and alternate-contractor dispatch, vendor ticket SLA tracking.
// Two kinds of test, never mixed up in the results:
//   * DEMO tests   - the offline demo store (what the demo account sees).
//   * MOCKED-API tests - a non-demo login with an in-memory fake of the /dop/contacts, /dop/breakdowns and /dop/tickets API, which checks the
//     frontend's behaviour against the API contract. They do NOT prove the real backend (BLK-01).
// A test marked test.fail() documents a CONFIRMED finding: it describes the behaviour that should happen and currently does not. It reports as
// "expected failure" while the finding is open and turns red the day the finding is fixed (then remove the test.fail line).
const SHOT = 'qa-evidence/tr56-';
const acct = (u: string) => DEMO_ACCOUNTS.find(a => a.username === u)!;

async function demo(page: Page, user: string, path: string) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
  await page.addInitScript(() => { try { localStorage.setItem('dop.alertPopupMode', 'off'); } catch { /* ignore */ } });
  await loginAs(page, acct(user));
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
  await page.goto(path);
  await page.locator('main').waitFor();
  return errors;
}
const sectionBtn = (page: Page, name: RegExp) => page.locator('[aria-label="Section"] button', { hasText: name });
const whoBtn = (page: Page, name: RegExp) => page.locator('[aria-label="Who"] button', { hasText: name });
const count = async (b: ReturnType<Page['locator']>) => Number(((await b.innerText()).match(/\d+/) ?? ['0'])[0]);
const rows = (page: Page) => page.locator('table tbody tr');

// ================================================================ DEMO: contacts directory
test.describe('TR-56 contacts directory (demo)', () => {
  test('counts add up, the role filter shows only that role, search narrows, a vendor desk exists and nothing is hard-coded to BSNL', async ({ page }) => {
    const errors = await demo(page, 'demo', '/alerts/contacts');
    await expect(rows(page).first()).toBeVisible({ timeout: 20000 });
    const all = await count(whoBtn(page, /Everyone/));
    const parts = await Promise.all([/Driver/, /Contractor/, /MMS/, /Circle/, /Vendor/].map(r => count(whoBtn(page, r))));
    expect(all).toBe(parts.reduce((a, b) => a + b, 0));
    await whoBtn(page, /Contractor/).click();
    await expect(rows(page).first().locator('td:nth-child(2)')).toHaveText('Contractor');   // wait for the filtered list, not the old one
    for (const t of await rows(page).locator('td:nth-child(2)').allInnerTexts()) expect(t.trim()).toBe('Contractor');
    await whoBtn(page, /Vendor/).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Device vendor help desk');   // a configured contact, not a vendor name in the code
    expect(await page.locator('main').innerText()).not.toMatch(/BSNL/i);
    await whoBtn(page, /Driver/).click();
    const firstName = (await rows(page).first().locator('td').first().innerText()).split('\n')[0].trim();
    await page.locator('#contact-search').fill(firstName);
    await expect(rows(page).first()).toContainText(firstName);
    expect(await rows(page).count()).toBeLessThanOrEqual(25);
    await expect(page.locator('a[href^="tel:"]').first()).toBeVisible();          // one tap to call
    await expect(page.getByRole('button', { name: /^Copy the number/ }).first()).toBeVisible();
    await page.screenshot({ path: `${SHOT}contacts-directory.png` });
    expect(errors).toEqual([]);
  });

  test('a search with no match shows the empty state, not a blank table', async ({ page }) => {
    await demo(page, 'demo', '/alerts/contacts');
    await expect(rows(page).first()).toBeVisible({ timeout: 20000 });
    await page.locator('#contact-search').fill('zzzz-no-such-contact');
    await expect(page.getByText('No contact matches')).toBeVisible();
  });
});

// ================================================================ DEMO: permissions
test.describe('TR-56 contacts and dispatch permissions (demo roles; Contacts is an open ownership question, CLR-01)', () => {
  const EXPECT: Record<string, { add: boolean; report: boolean }> = {
    demo: { add: true, report: true }, cro: { add: false, report: true }, circle: { add: false, report: true },
    division: { add: false, report: true }, auditor: { add: false, report: false }, viewer: { add: false, report: false },
  };
  for (const [user, want] of Object.entries(EXPECT)) {
    test(`${user}: Add contact ${want.add ? 'shown' : 'hidden'}, Report breakdown ${want.report ? 'shown' : 'hidden'}, no Edit or Delete on directory rows`, async ({ page }) => {
      await demo(page, user, '/alerts/contacts');
      await expect(rows(page).first()).toBeVisible({ timeout: 20000 });
      await expect(page.getByRole('button', { name: 'Add contact' })).toHaveCount(want.add ? 1 : 0);
      await expect(page.locator('button[aria-label^="Edit "], button[aria-label^="Delete "]')).toHaveCount(0);   // seeded rows are not editable
      await sectionBtn(page, /Breakdown/).click();
      await expect(page.getByRole('button', { name: 'Report breakdown' })).toHaveCount(want.report ? 1 : 0);
    });
  }
});

// ================================================================ DEMO: add contact
test.describe('TR-56 add contact (demo)', () => {
  const open = async (page: Page) => {
    await demo(page, 'demo', '/alerts/contacts');
    await expect(rows(page).first()).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Add contact' }).click();
    await expect(page.locator('aside[role="dialog"]')).toBeVisible();
  };
  test('validation: name, circle and a phone or email are all required, with a clear message', async ({ page }) => {
    await open(page);
    const msg = page.locator('aside[role="dialog"] [role="alert"]');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await expect(msg).toContainText('Name, circle and at least a phone number or email are required.');
    await page.locator('#c-name').fill('QA Contact');
    await page.locator('#c-circle').fill('Delhi');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await expect(msg).toContainText('at least a phone number or email');           // still missing both
    await page.screenshot({ path: `${SHOT}contact-validation.png` });
  });

  // BUG-30 (was finding TR56-F1, fixed 2026-11-26): the toast said "Contact added" but the contact never appeared. The fuller coverage is in the BUG-30 block below.
  test('BUG-30: a contact added in the demo appears in the directory (no false success)', async ({ page }) => {
    await open(page);
    await page.locator('#c-name').fill('QA Contractor One');
    await page.locator('#c-phone').fill('+91 98100 12345');
    await page.locator('#c-circle').fill('Delhi');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await expect(page.getByText('Contact added').first()).toBeVisible();
    await page.locator('#contact-search').fill('QA Contractor One');
    await expect(rows(page).filter({ hasText: 'QA Contractor One' })).toHaveCount(1, { timeout: 5000 });
  });
});

// ================================================================ DEMO: contacts CRUD (BUG-30)
// The demo store must create, list, edit and delete on ONE contact collection, and keep it across a reload like the other demo data.
test.describe('BUG-30 contacts CRUD in the demo store', () => {
  interface NewContact { name: string; phone?: string; email?: string; circle: string; role?: string; detail?: string }
  async function openDirectory(page: Page) {
    const errors = await demo(page, 'demo', '/alerts/contacts');
    await expect(rows(page).first()).toBeVisible({ timeout: 20000 });
    return errors;
  }
  async function add(page: Page, c: NewContact) {
    await page.getByRole('button', { name: 'Add contact' }).click();
    const dlg = page.locator('aside[role="dialog"]');
    await expect(dlg).toBeVisible();
    if (c.role) { await dlg.locator('ui-select button').first().click(); await page.locator('.cdk-overlay-pane [role="option"]', { hasText: new RegExp(`^\\s*${c.role}\\s*$`) }).click(); }
    await page.locator('#c-name').fill(c.name);
    if (c.phone) await page.locator('#c-phone').fill(c.phone);
    if (c.email) await page.locator('#c-email').fill(c.email);
    await page.locator('#c-circle').fill(c.circle);
    if (c.detail) await page.locator('#c-detail').fill(c.detail);
    await page.getByRole('button', { name: 'Save contact' }).click();
  }
  const find = (page: Page, name: string) => rows(page).filter({ hasText: name });
  const search = async (page: Page, q: string) => { await page.locator('#contact-search').fill(q); };
  const everyone = (page: Page) => count(whoBtn(page, /Everyone/));
  const contractors = (page: Page) => count(whoBtn(page, /Contractor/));

  test('a new contact appears in the directory with the fields that were typed', async ({ page }) => {
    const errors = await openDirectory(page);
    await add(page, { name: 'QA Roadlines Demo', phone: '+91 98100 12345', email: 'qa@roadlines.example', circle: 'Delhi', detail: 'Night cover routes' });
    await expect(page.getByText('Contact added').first()).toBeVisible();
    await expect(page.locator('aside[role="dialog"]')).toHaveCount(0);
    await search(page, 'QA Roadlines Demo');
    await expect(rows(page)).toHaveCount(1);                                         // the search narrowed the whole directory to this one contact
    const row = find(page, 'QA Roadlines Demo');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Contractor');                                   // the default role of the form
    await expect(row).toContainText('Delhi');
    await expect(row).toContainText('Night cover routes');
    await expect(row).toContainText('qa@roadlines.example');
    await expect(row.locator('a[href^="tel:"]')).toHaveAttribute('href', /98100/);
    await expect(row.getByRole('button', { name: 'Edit QA Roadlines Demo' })).toBeVisible();   // a contact the user made can be edited
    await expect(row.getByRole('button', { name: 'Delete QA Roadlines Demo' })).toBeVisible();
    await page.screenshot({ path: `${SHOT}bug30-contact-listed.png` });
    expect(errors).toEqual([]);
  });

  test('the counts, the role filter and the search all include the new contact', async ({ page }) => {
    await openDirectory(page);
    const [all0, con0] = [await everyone(page), await contractors(page)];
    await add(page, { name: 'QA Filter Contact', phone: '+91 98100 22222', circle: 'Kerala', role: 'Driver' });
    await expect(page.getByText('Contact added').first()).toBeVisible();
    await expect.poll(() => everyone(page)).toBe(all0 + 1);
    expect(await contractors(page)).toBe(con0);                                       // it is a Driver, not a Contractor
    await whoBtn(page, /Driver/).click();
    await search(page, 'QA Filter Contact');
    await expect(find(page, 'QA Filter Contact')).toHaveCount(1);
    await whoBtn(page, /Contractor/).click();
    await expect(find(page, 'QA Filter Contact')).toHaveCount(0);                     // not under another role
    await whoBtn(page, /Everyone/).click();
    await search(page, 'qa filter');
    await expect(find(page, 'QA Filter Contact')).toHaveCount(1);                     // search ignores case
  });

  test('the new contact is still there after a reload', async ({ page }) => {
    await openDirectory(page);
    await add(page, { name: 'QA Persistent Contact', phone: '+91 98100 33333', circle: 'Punjab' });
    await expect(page.getByText('Contact added').first()).toBeVisible();
    await page.reload();
    await expect(rows(page).first()).toBeVisible({ timeout: 20000 });
    await search(page, 'QA Persistent Contact');
    await expect(find(page, 'QA Persistent Contact')).toHaveCount(1);
  });

  test('edit changes the same contact (no duplicate) and the change survives a reload', async ({ page }) => {
    await openDirectory(page);
    await add(page, { name: 'QA Edit Me', phone: '+91 98100 44444', circle: 'Assam' });
    await search(page, 'QA Edit Me');
    await find(page, 'QA Edit Me').getByRole('button', { name: 'Edit QA Edit Me' }).click();
    await expect(page.locator('#c-name')).toHaveValue('QA Edit Me');                  // the form is filled from the row
    await expect(page.locator('#c-circle')).toHaveValue('Assam');
    await page.locator('#c-name').fill('QA Edited Name');
    await page.locator('#c-circle').fill('Bihar');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await expect(page.getByText('Contact updated').first()).toBeVisible();
    await search(page, 'QA Edit');
    await expect(find(page, 'QA Edited Name')).toHaveCount(1);
    await expect(find(page, 'QA Edit Me')).toHaveCount(0);
    await expect(find(page, 'QA Edited Name')).toContainText('Bihar');
    await page.reload();
    await search(page, 'QA Edited Name');
    await expect(find(page, 'QA Edited Name')).toHaveCount(1);
    await expect(find(page, 'QA Edit Me')).toHaveCount(0);
  });

  test('delete removes the contact from the directory and it stays gone after a reload', async ({ page }) => {
    await openDirectory(page);
    const all0 = await everyone(page);
    await add(page, { name: 'QA Delete Me', phone: '+91 98100 55555', circle: 'Goa' });
    await search(page, 'QA Delete Me');
    await expect(find(page, 'QA Delete Me')).toHaveCount(1);
    await find(page, 'QA Delete Me').getByRole('button', { name: 'Delete QA Delete Me' }).click();
    const ask = page.locator('dop-text-dialog [role="dialog"]');
    await expect(ask).toContainText('Delete QA Delete Me?');                  // BUG-31: it asks first
    await ask.getByRole('button', { name: 'Keep contact' }).click();
    await expect(find(page, 'QA Delete Me')).toHaveCount(1);                   // Keep contact leaves it
    await find(page, 'QA Delete Me').getByRole('button', { name: 'Delete QA Delete Me' }).click();
    await ask.getByRole('button', { name: 'Delete contact' }).click();
    await expect(page.getByText('Removed: QA Delete Me').first()).toBeVisible();
    await expect(find(page, 'QA Delete Me')).toHaveCount(0);
    await search(page, '');
    await expect.poll(() => everyone(page)).toBe(all0);
    await page.reload();
    await search(page, 'QA Delete Me');
    await expect(find(page, 'QA Delete Me')).toHaveCount(0);
  });

  test('invalid input creates nothing and shows no success message; the seeded contacts are still not editable', async ({ page }) => {
    await openDirectory(page);
    const all0 = await everyone(page);
    await add(page, { name: 'QA Incomplete', circle: 'Delhi' });                      // no phone and no e-mail
    await expect(page.locator('aside[role="dialog"] [role="alert"]')).toContainText('at least a phone number or email');
    await expect(page.getByText('Contact added')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await search(page, 'QA Incomplete');
    await expect(find(page, 'QA Incomplete')).toHaveCount(0);
    await search(page, '');
    expect(await everyone(page)).toBe(all0);
    await expect(page.locator('button[aria-label^="Edit "]')).toHaveCount(0);        // seeded rows have no Edit or Delete
  });
});

// ================================================================ DEMO: breakdown dispatch
test.describe('TR-56 breakdown and alternate dispatch (demo)', () => {
  async function openBreakdowns(page: Page, user = 'demo') {
    await demo(page, user, '/alerts/contacts');
    await expect(rows(page).first()).toBeVisible({ timeout: 20000 });
    await sectionBtn(page, /Breakdown/).click();
    await expect(page.getByText('No breakdown dispatches')).toBeVisible();
  }
  async function report(page: Page, reason: string, extra?: (p: Page) => Promise<void>) {
    await page.getByRole('button', { name: 'Report breakdown' }).click();
    const dlg = page.locator('aside[role="dialog"]');
    await dlg.locator('ui-select button').first().click();                           // vehicle
    await page.locator('.cdk-overlay-pane [role="option"]').first().click();
    await dlg.locator('#b-reason').fill(reason);
    if (extra) await extra(page);
    await dlg.getByRole('button', { name: 'Save dispatch' }).click();
    await expect(page.getByText('Breakdown dispatch saved').first()).toBeVisible();
  }

  test('validation, then the three starting states: Reported, Contractor contacted, Alternate dispatched', async ({ page }) => {
    await openBreakdowns(page);
    await page.getByRole('button', { name: 'Report breakdown' }).click();
    await page.getByRole('button', { name: 'Save dispatch' }).click();
    await expect(page.locator('aside[role="dialog"] [role="alert"]')).toContainText('Vehicle and breakdown reason are required.');
    await page.keyboard.press('Escape');
    await report(page, 'Engine failure QA 1');
    await expect(rows(page).first()).toContainText('Reported');
    await expect(rows(page).first()).toContainText('Not assigned');
    await report(page, 'Tyre burst QA 2', async p => { await p.locator('#b-cname').fill('QA Roadlines'); });
    await expect(rows(page).first()).toContainText('Contractor contacted');
    await report(page, 'Battery QA 3', async p => { await p.locator('#b-altreg').fill('DL1PC9999'); await p.locator('#b-altdrv').fill('R. Kumar'); });
    await expect(rows(page).first()).toContainText('Alternate dispatched');
    await expect(rows(page).first()).toContainText('DL1PC9999');
    await expect(rows(page)).toHaveCount(3);
    await page.screenshot({ path: `${SHOT}breakdown-three-states.png` });
  });

  test('update: move a breakdown through to Completed; a completed one has no Update button', async ({ page }) => {
    await openBreakdowns(page);
    await report(page, 'Engine failure QA');
    await page.getByRole('button', { name: 'Update' }).first().click();
    const dlg = page.locator('aside[role="dialog"]');
    await dlg.locator('ui-select button').first().click();                           // status
    const options = await page.locator('.cdk-overlay-pane [role="option"]').allInnerTexts();
    expect(options.map(o => o.trim())).toEqual(expect.arrayContaining(['Completed']));
    await page.locator('.cdk-overlay-pane [role="option"]', { hasText: /^\s*Alternate dispatched\s*$/ }).click();
    await dlg.locator('#b-altreg').fill('MH12AB1234');
    await dlg.locator('#b-note').fill('Replacement sent from hub');
    await dlg.getByRole('button', { name: 'Save dispatch' }).click();
    await expect(page.getByText('Dispatch updated').first()).toBeVisible();
    await expect(rows(page).first()).toContainText('Alternate dispatched');
    await page.getByRole('button', { name: 'Update' }).first().click();
    await dlg.locator('ui-select button').first().click();
    await page.locator('.cdk-overlay-pane [role="option"]', { hasText: /^\s*Completed\s*$/ }).click();
    await dlg.getByRole('button', { name: 'Save dispatch' }).click();
    await expect(rows(page).first()).toContainText('Completed');
    await expect(rows(page).first().getByRole('button', { name: 'Update' })).toHaveCount(0);
  });

  test('"Alternate dispatch" on a contractor row opens the breakdown form with that contractor filled in', async ({ page }) => {
    await demo(page, 'demo', '/alerts/contacts');
    await whoBtn(page, /Contractor/).click();
    await expect(rows(page).first().locator('td:nth-child(2)')).toHaveText('Contractor', { timeout: 20000 });
    const contractor = (await rows(page).first().locator('td').first().innerText()).split('\n')[0].trim();
    await rows(page).first().locator('button:has-text("Alternate dispatch")').click();
    await expect(page.locator('aside[role="dialog"]')).toBeVisible();
    await expect(page.locator('#b-cname')).toHaveValue(contractor);
    await expect(sectionBtn(page, /Breakdown/)).toHaveAttribute('aria-pressed', 'true');
  });

  test('the breakdown Status filter shows only that status; All brings everything back', async ({ page }) => {
    await openBreakdowns(page);
    await report(page, 'Engine failure QA');
    const status = page.locator('section[aria-label="Breakdown and Alternate Dispatch"] [role="group"][aria-label="Status"] button');
    await status.filter({ hasText: 'Completed' }).click();
    await expect(page.getByText('No breakdown dispatches')).toBeVisible();
    await status.filter({ hasText: 'Reported' }).click();
    await expect(rows(page)).toHaveCount(1);
    await status.filter({ hasText: 'All' }).click();
    await expect(rows(page)).toHaveCount(1);
  });
});

// ================================================================ MOCKED API: contacts CRUD and breakdown update
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: '1', userName: 'QA Live', Roles: ['HQ_ADMIN'], exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
interface Contact { id: string; role: string; name: string; phone: string | null; email: string | null; circle: string; detail: string; editable: boolean }
interface Server {
  contacts: Contact[]; breakdowns: Record<string, unknown>[]; tickets: Record<string, unknown>[];
  postStatus: number; putStatus: number; delStatus: number; calls: { post: unknown[]; put: unknown[]; del: string[]; ticketGet: number };
}
const newServer = (): Server => ({
  contacts: [
    { id: 'C1', role: 'contractor', name: 'QA Roadlines', phone: '+91 90000 11111', email: null, circle: 'Delhi', detail: '2 vehicles', editable: true },
    { id: 'C2', role: 'vendor', name: 'Acme Telematics Desk', phone: '+91 90000 22222', email: 'desk@acme.example', circle: 'All circles', detail: 'Open 24 hours', editable: true },
  ],
  breakdowns: [{ id: 'B1', vehicleId: 'V1', regNo: 'DL01 AB 1234', circle: 'Delhi', reason: 'Engine failure', location: null, contractorId: null, contractorName: null, contractorPhone: null, alternateRegNo: null, alternateDriverName: null, alternateDriverPhone: null, status: 'reported', reportedBy: 'QA', reportedAt: Date.now() - 3600_000, dispatchedAt: null, completedAt: null, actions: [] }],
  tickets: [], postStatus: 200, putStatus: 200, delStatus: 200, calls: { post: [], put: [], del: [], ticketGet: 0 },
});

async function live(page: Page, srv: Server, path: string) {
  await page.route('http://localhost:8080/**', route => {
    const req = route.request();
    const url = new URL(req.url());
    const m = req.method();
    if (url.pathname.endsWith('/auth/login')) return route.fulfill({ json: { token: TOKEN } });
    if (url.pathname.endsWith('/dop/contacts') && m === 'GET') {
      const role = url.searchParams.get('role'); const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const list = srv.contacts.filter(c => (!role || role === 'all' || c.role === role) && (!q || c.name.toLowerCase().includes(q)));
      const cnt = (r: string) => srv.contacts.filter(c => c.role === r).length;
      return route.fulfill({ json: { rows: list, total: list.length, page: 1, size: 25, counts: { all: srv.contacts.length, driver: cnt('driver'), contractor: cnt('contractor'), mms: cnt('mms'), circle: cnt('circle'), vendor: cnt('vendor') } } });
    }
    if (url.pathname.endsWith('/dop/contacts') && m === 'POST') {
      const body = JSON.parse(req.postData() ?? '{}'); srv.calls.post.push(body);
      if (srv.postStatus !== 200) return route.fulfill({ status: srv.postStatus, json: { message: 'no' } });
      const c: Contact = { id: 'C' + (srv.contacts.length + 1 + 100), phone: null, email: null, detail: body.detail ?? '', editable: true, ...body };
      srv.contacts.unshift(c); return route.fulfill({ json: c });
    }
    const one = url.pathname.match(/\/dop\/contacts\/([^/]+)$/);
    if (one && m === 'PUT') {
      const body = JSON.parse(req.postData() ?? '{}'); srv.calls.put.push(body);
      if (srv.putStatus !== 200) return route.fulfill({ status: srv.putStatus, json: { message: 'no' } });
      srv.contacts = srv.contacts.map(c => c.id === one[1] ? { ...c, ...body } : c); return route.fulfill({ json: srv.contacts.find(c => c.id === one[1]) });
    }
    if (one && m === 'DELETE') {
      srv.calls.del.push(one[1]);
      if (srv.delStatus !== 200) return route.fulfill({ status: srv.delStatus, json: { message: 'no' } });
      srv.contacts = srv.contacts.filter(c => c.id !== one[1]); return route.fulfill({ status: 200, body: '' });
    }
    if (url.pathname.endsWith('/dop/breakdowns') && m === 'GET') return route.fulfill({ json: { rows: srv.breakdowns, total: srv.breakdowns.length } });
    const bd = url.pathname.match(/\/dop\/breakdowns\/([^/]+)$/);
    if (bd && m === 'PUT') {
      const body = JSON.parse(req.postData() ?? '{}'); srv.calls.put.push(body);
      srv.breakdowns = srv.breakdowns.map(b => b['id'] === bd[1] ? { ...b, ...body } : b); return route.fulfill({ json: srv.breakdowns.find(b => b['id'] === bd[1]) });
    }
    if (url.pathname.endsWith('/dop/tickets') && m === 'GET') {
      srv.calls.ticketGet++;
      const st = url.searchParams.get('status');
      const list = srv.tickets.filter(t => !st || st === 'all' || (st === 'resolved') === (t['status'] === 'resolved'));
      const open = srv.tickets.filter(t => t['status'] !== 'resolved').length;
      const overdue = srv.tickets.filter(t => t['status'] !== 'resolved' && (t['slaDueAt'] as number) < Date.now()).length;
      return route.fulfill({ json: { rows: list, total: list.length, page: 1, size: 25, counts: { open, waiting: open, withVendor: 0, overdue, resolvedToday: 0, avgFixMs: null, withinTargetPct: null } } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/login');
  await page.locator('#user').fill('qa-live');
  await page.locator('#pass').fill('whatever');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/dashboard/);
  await page.goto(path);
}

test.describe('TR-56 contacts CRUD (mocked API contract)', () => {
  test('create, edit and delete go to the API with the right fields and the list follows; the server copy survives a reload', async ({ page }) => {
    const srv = newServer();
    await live(page, srv, '/alerts/contacts');
    await expect(rows(page)).toHaveCount(2);
    await page.getByRole('button', { name: 'Add contact' }).click();
    await page.locator('#c-name').fill('QA New Driver Desk');
    await page.locator('#c-phone').fill('+91 98100 55555');
    await page.locator('#c-email').fill('qa@example.in');
    await page.locator('#c-circle').fill('Kerala');
    await page.locator('#c-detail').fill('Night cover');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await expect(page.getByText('Contact added').first()).toBeVisible();
    await expect(rows(page)).toHaveCount(3);
    expect(srv.calls.post[0]).toMatchObject({ role: 'contractor', name: 'QA New Driver Desk', phone: '+91 98100 55555', email: 'qa@example.in', circle: 'Kerala', detail: 'Night cover' });
    await page.getByRole('button', { name: 'Edit QA New Driver Desk' }).click();
    await expect(page.locator('#c-name')).toHaveValue('QA New Driver Desk');          // form is filled from the row
    await page.locator('#c-name').fill('QA Renamed Desk');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await expect(page.getByText('Contact updated').first()).toBeVisible();
    await expect(rows(page).filter({ hasText: 'QA Renamed Desk' })).toHaveCount(1);
    expect(srv.calls.put[0]).toMatchObject({ name: 'QA Renamed Desk' });
    await page.screenshot({ path: `${SHOT}contacts-crud-mocked.png` });
    await page.reload();
    await expect(rows(page).filter({ hasText: 'QA Renamed Desk' })).toHaveCount(1);   // came back from the "server"
    await page.getByRole('button', { name: 'Delete QA Renamed Desk' }).click();
    await page.locator('dop-text-dialog').getByRole('button', { name: 'Delete contact' }).click();   // BUG-31: confirm first
    await expect(page.getByText('Removed: QA Renamed Desk').first()).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
    expect(srv.calls.del).toHaveLength(1);
  });

  for (const status of [403, 500]) {
    test(`failure: a save refused with ${status} shows an error in the drawer, no success toast, and the typed values stay`, async ({ page }) => {
      const srv = newServer(); srv.postStatus = status;
      await live(page, srv, '/alerts/contacts');
      await page.getByRole('button', { name: 'Add contact' }).click();
      await page.locator('#c-name').fill('QA Refused');
      await page.locator('#c-phone').fill('+91 98100 00000');
      await page.locator('#c-circle').fill('Delhi');
      await page.getByRole('button', { name: 'Save contact' }).click();
      await expect(page.locator('aside[role="dialog"] [role="alert"]')).toContainText('Failed to save contact');
      await expect(page.getByText('Contact added')).toHaveCount(0);
      await expect(page.locator('#c-name')).toHaveValue('QA Refused');
      await expect(rows(page)).toHaveCount(2);
      expect(srv.calls.post).toHaveLength(1);
    });
  }

  // BUG-31 (was finding TR56-F2): Delete contact must ask first, like Disable user, Delete role, Hand over and Remove schedule (BUG-14).
  const confirmDialog = (page: Page) => page.locator('dop-text-dialog [role="dialog"]');

  test('BUG-31: Delete asks first with a dialog that names the contact; nothing is sent and the row stays until it is confirmed', async ({ page }) => {
    const srv = newServer();
    await live(page, srv, '/alerts/contacts');
    await page.getByRole('button', { name: 'Delete QA Roadlines' }).click();
    await expect(confirmDialog(page)).toBeVisible({ timeout: 5000 });
    await expect(confirmDialog(page)).toContainText('Delete QA Roadlines?');
    await expect(confirmDialog(page)).toContainText('removed from the contacts directory');
    await expect(confirmDialog(page)).toContainText('Contractor');                    // the role and circle help the person check it is the right one
    await expect(confirmDialog(page)).toContainText('Delhi');
    expect(srv.calls.del).toHaveLength(0);
    await expect(rows(page)).toHaveCount(2);
    await page.screenshot({ path: `${SHOT}bug31-delete-dialog.png` });
  });

  test('BUG-31: "Keep contact" and Escape both leave the contact in place and send nothing', async ({ page }) => {
    const srv = newServer();
    await live(page, srv, '/alerts/contacts');
    await page.getByRole('button', { name: 'Delete QA Roadlines' }).click();
    await confirmDialog(page).getByRole('button', { name: 'Keep contact' }).click();
    await expect(confirmDialog(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Delete QA Roadlines' }).click();
    await page.keyboard.press('Escape');
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
    expect(srv.calls.del).toHaveLength(0);
  });

  test('BUG-31: confirming deletes exactly once (even on a double click), shows the success toast and removes the row', async ({ page }) => {
    const srv = newServer();
    await live(page, srv, '/alerts/contacts');
    await page.getByRole('button', { name: 'Delete QA Roadlines' }).click();
    await confirmDialog(page).getByRole('button', { name: 'Delete contact' }).dblclick();
    await expect(page.getByText('Removed: QA Roadlines').first()).toBeVisible();
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(rows(page)).toHaveCount(1);
    await page.waitForTimeout(500);
    expect(srv.calls.del).toEqual(['C1']);                                            // one request, for that contact only
  });

  for (const status of [403, 500]) {
    test(`BUG-31: a delete refused with ${status} shows the error, closes the dialog, keeps the row and sends one request`, async ({ page }) => {
      const srv = newServer(); srv.delStatus = status;
      await live(page, srv, '/alerts/contacts');
      await page.getByRole('button', { name: 'Delete QA Roadlines' }).click();
      await confirmDialog(page).getByRole('button', { name: 'Delete contact' }).click();
      await expect(page.getByText('Could not delete contact').first()).toBeVisible();
      await expect(page.getByText('Removed: QA Roadlines')).toHaveCount(0);
      await expect(confirmDialog(page)).toHaveCount(0);
      await expect(rows(page)).toHaveCount(2);
      expect(srv.calls.del).toHaveLength(1);
    });
  }

  test('the two form fields the tender needs for a vendor desk are free text (configurable, not hard-coded)', async ({ page }) => {
    const srv = newServer();
    await live(page, srv, '/alerts/contacts');
    await whoBtn(page, /Vendor/).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Acme Telematics Desk');
    await page.getByRole('button', { name: 'Edit Acme Telematics Desk' }).click();
    await page.locator('#c-name').fill('Other Vendor Desk');
    await page.getByRole('button', { name: 'Save contact' }).click();
    await expect(rows(page).first()).toContainText('Other Vendor Desk');
    expect(srv.calls.put[0]).toMatchObject({ role: 'vendor', name: 'Other Vendor Desk' });
  });
});

test.describe('TR-56 breakdown update (mocked API contract)', () => {
  test('Update sends status, alternate vehicle and note; the row and its Update button follow the server answer', async ({ page }) => {
    const srv = newServer();
    await live(page, srv, '/alerts/contacts');
    await sectionBtn(page, /Breakdown/).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('DL01 AB 1234');
    await expect(rows(page).first()).toContainText('Reported');
    await page.getByRole('button', { name: 'Update' }).click();
    const dlg = page.locator('aside[role="dialog"]');
    await dlg.locator('ui-select button').first().click();
    await page.locator('.cdk-overlay-pane [role="option"]', { hasText: /^\s*Alternate dispatched\s*$/ }).click();
    await dlg.locator('#b-altreg').fill('MH12AB1234');
    await dlg.locator('#b-note').fill('Replacement sent');
    await dlg.getByRole('button', { name: 'Save dispatch' }).click();
    await expect(page.getByText('Dispatch updated').first()).toBeVisible();
    expect(srv.calls.put[0]).toMatchObject({ status: 'dispatched', alternateRegNo: 'MH12AB1234', note: 'Replacement sent' });
    await expect(rows(page).first()).toContainText('Alternate dispatched');
    await page.screenshot({ path: `${SHOT}breakdown-update-mocked.png` });
  });
});

// ================================================================ vendor ticket SLA
test.describe('TR-56 vendor ticket SLA (demo)', () => {
  async function tickets(page: Page, user = 'demo') {
    const errors = await demo(page, user, '/devices');
    await page.locator('ui-tabs button:has-text("Tickets")').click();
    await expect(page.locator('dop-tickets-tab table tbody tr').first()).toBeVisible({ timeout: 20000 });
    return errors;
  }

  test('the SLA targets follow the fault: offline 8 h, tamper and power cut 4 h, others 24 h; the due time is opened + target', async ({ page }) => {
    test.setTimeout(150000);
    await tickets(page);
    const expected: [RegExp, number][] = [[/^Device offline$/, 8], [/^Tamper$/, 4], [/^Power cut$/, 4], [/^Low battery$/, 24]];
    for (const [label, hours] of expected) {
      await page.getByRole('button', { name: 'Raise ticket' }).click();
      const dlg = page.locator('dop-text-dialog [role="dialog"]');
      await dlg.locator('ui-select button').nth(0).click();                         // vehicle
      await page.locator('.cdk-overlay-pane [role="option"]').first().click();
      await dlg.locator('ui-select button').nth(1).click();                         // fault
      await page.locator('.cdk-overlay-pane [role="option"]', { hasText: label }).click();
      await dlg.locator('button[type="submit"]').click();
      const drawer = page.locator('dop-tickets-tab ui-drawer aside[role="dialog"]');
      await expect(drawer).toBeVisible();
      await expect(drawer).toContainText(`Target ${hours} h.`);
      await expect(drawer).toContainText(/\d+ h( \d+ min)? left|min left/);          // a fresh ticket has most of its time left
      await expect(drawer).toContainText(/Due \d\d [A-Z][a-z]{2}, \d\d:\d\d/);
      await drawer.locator('button[aria-label="Close"]').click();
    }
  });

  test('every ticket shows its assigned vendor (a default desk name, no hard-coded carrier) and the KPI strip is filled in', async ({ page }) => {
    await tickets(page);
    const kpis = (await page.locator('dop-tickets-tab ui-kpi').allInnerTexts()).join(' ');
    expect(kpis).toMatch(/OPEN TICKETS\s+\d+/);
    expect(kpis).toMatch(/PAST TARGET\s+\d+/);
    expect(kpis).toMatch(/RESOLVED TODAY\s+\d+/);
    expect(kpis).toMatch(/FIXED WITHIN TARGET\s+\d+%/);
    await page.locator('dop-tickets-tab table tbody tr').first().click();
    const drawer = page.locator('dop-tickets-tab ui-drawer aside[role="dialog"]');
    await expect(drawer).toContainText('Assigned vendor');
    await expect(drawer).toContainText('Telematics Vendor Support Desk');
    expect(await page.locator('dop-tickets-tab').innerText()).not.toMatch(/BSNL/i);
    await page.screenshot({ path: `${SHOT}ticket-sla-drawer.png` });
  });

  test('resolve moves a ticket to Resolved with "Fixed in ..."; reopen puts it back with its clock running', async ({ page }) => {
    await tickets(page);
    await page.locator('dop-tickets-tab table tbody tr').first().click();
    const drawer = page.locator('dop-tickets-tab ui-drawer aside[role="dialog"]');
    const code = (await drawer.locator('h2, h3').first().innerText()).trim();
    await drawer.getByRole('button', { name: 'Resolve' }).click();
    const dlg = page.locator('dop-text-dialog [role="dialog"]');
    await dlg.locator('textarea').fill('Vendor replaced the device. Data back.');
    await dlg.locator('button[type="submit"]').click();
    await expect(page.getByText('Ticket resolved').first()).toBeVisible();
    await expect(drawer).toContainText(/Fixed (late, )?in /);
    await expect(drawer.getByRole('button', { name: 'Reopen' })).toBeVisible();
    await drawer.getByRole('button', { name: 'Reopen' }).click();
    await page.locator('dop-text-dialog button[type="submit"]').click();
    await expect(page.getByText('Ticket reopened').first()).toBeVisible();
    await expect(drawer).toContainText(/left|past target/);
    expect(code.length).toBeGreaterThan(0);
  });

  test('a viewer can read the ticket and its SLA but has no Raise ticket, Resolve, vendor number or note button (existing rule, spec 02 test 5)', async ({ page }) => {
    await tickets(page, 'viewer');
    await expect(page.getByRole('button', { name: 'Raise ticket' })).toHaveCount(0);
    await page.locator('dop-tickets-tab table tbody tr').first().click();
    const drawer = page.locator('dop-tickets-tab ui-drawer aside[role="dialog"]');
    await expect(drawer).toContainText(/Target \d+ h\./);
    await expect(drawer.getByRole('button', { name: /Resolve|Add note|vendor number|Reopen/ })).toHaveCount(0);
  });
});

test.describe('TR-56 vendor ticket SLA from the server (mocked API contract)', () => {
  test('the server\'s own target, due time and assigned vendor are shown, and a ticket past its due time reads "past target"', async ({ page }) => {
    const srv = newServer();
    const now = Date.now();
    srv.tickets = [{
      id: 'T1', code: 'VT-9001', vehicleId: 'V1', regNo: 'DL01 AB 1234', routeName: 'Delhi - Agra', deviceImei: '863917000000001', type: 'OFFLINE', detail: 'No data',
      openedAt: now - 20 * 3600_000, openedBy: 'QA', status: 'open', vendorRef: null, resolvedAt: null, resolution: null,
      assignedVendor: 'Acme Telematics Desk', slaTargetHours: 12, slaDueAt: now - 2 * 3600_000, slaBreached: true, actions: [],
    }];
    await live(page, srv, '/devices');
    await page.locator('ui-tabs button:has-text("Tickets")').click();
    await page.locator('dop-tickets-tab table tbody tr').first().click();
    const drawer = page.locator('dop-tickets-tab ui-drawer aside[role="dialog"]');
    await expect(drawer).toContainText('Target 12 h.');                              // the server's target, not the 8 h default for OFFLINE
    await expect(drawer).toContainText('Acme Telematics Desk');
    await expect(drawer).toContainText(/past target/);
    await expect(page.locator('dop-tickets-tab ui-kpi', { hasText: 'PAST TARGET' })).toContainText('1');
    await page.screenshot({ path: `${SHOT}ticket-sla-server.png` });
  });
});
