import { expect, Page, test } from '@playwright/test';

/**
 * Helpers for the LIVE QA specs (e2e/specs/live-*.spec.ts). These run the real Angular app in a real browser against the LOCAL QA backend
 * (cog-core-api on :8081, schema cog_dop_qa). Nothing here is mocked. Set up the stack from e2e/live-env/README.md and run `npm run qa:e2e:live`.
 * Without LIVE_QA=1 every live spec skips itself, so the normal offline suite is unaffected.
 */
export const LIVE = process.env['LIVE_QA'] === '1';
export const API = process.env['LIVE_API'] ?? 'http://localhost:8081/api';
export const PASSWORD = process.env['LIVE_QA_PASSWORD'] ?? 'QaTest#2026';
/** The app talks to :8080 (environment.development.ts); the browser requests are re-pointed at the QA backend. */
const APP_API_ORIGIN = 'http://localhost:8080';
const QA_API_ORIGIN = API.replace(/\/api$/, '');

export type LiveUser = 'zz_super' | 'zz_admin' | 'zz_root2' | 'zz_manager' | 'zz_operator' | 'zz_viewer' | 'zz_noaccess';

/** Call at the top of a live spec file. */
export function liveOnly(): void {
  test.skip(!LIVE, 'needs the local QA stack - run `npm run qa:e2e:live` (see e2e/live-env/README.md)');
}

/** A unique, readable suffix so repeated runs never collide on names. */
export const stamp = (): string => Date.now().toString(36).toUpperCase();

export interface ApiResult<T = any> { status: number; json: T }

export async function apiLogin(user: LiveUser | string): Promise<string> {
  const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password: PASSWORD }) });
  const j = await r.json().catch(() => ({}));
  if (!j?.token) throw new Error(`QA login failed for ${user}: HTTP ${r.status}`);
  return j.token as string;
}

/** Direct API call as a QA user (used to read back what the UI wrote). */
export async function api<T = any>(user: LiveUser | string, path: string, init: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
  const token = await apiLogin(user);
  const r = await fetch(`${API}${path}`, { method: init.method ?? 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  const text = await r.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json };
}

/** Things worth failing a test for: console errors, uncaught page errors and failed calls to the QA API. */
export interface Problems { list: string[]; ignore(re: RegExp): void }

/**
 * Real login through the login form. Returns a collector of problems seen afterwards.
 * Known noise that is NOT collected: the dev-server socket, "Failed to load resource" lines, the permission-map route that does not exist
 * on the backend (BUG-34, open) and the Control Room handshake/WebSocket when Boson is not part of the run.
 */
export async function liveLogin(page: Page, user: LiveUser | string, opts: { popups?: boolean; ignore?: RegExp[] } = {}): Promise<Problems> {
  const list: string[] = [];
  const ignored: RegExp[] = [/\/auth\/modules\/\d+\/sub-modules/, ...(opts.ignore ?? [])];
  const note = (s: string) => { if (!ignored.some(re => re.test(s))) list.push(s); };
  page.on('response', r => {
    if (r.url().startsWith(QA_API_ORIGIN) && r.status() >= 400) note(`${r.status()} ${r.request().method()} ${r.url().replace(QA_API_ORIGIN + '/api', '').split('?')[0]}`);
  });
  page.on('pageerror', e => note('pageerror: ' + String(e).slice(0, 160)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|WebSocket connection|ws:\/\/localhost:8092/.test(m.text())) note('console: ' + m.text().slice(0, 160)); });
  await page.addInitScript(show => { try { localStorage.setItem('dop.alertPopupMode', show ? 'critical' : 'off'); } catch { /* ignore */ } }, !!opts.popups);
  await page.route(`${APP_API_ORIGIN}/**`, route => route.continue({ url: route.request().url().replace(APP_API_ORIGIN, QA_API_ORIGIN) }));
  await page.goto('/login');
  await page.locator('#user').fill(user);
  await page.locator('#pass').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/(dashboard|landing)/, { timeout: 30_000 });
  return { list, ignore: re => { ignored.push(re); } };
}

/** The shell's "Status review due" prompt floats over the page; most specs do not need it. */
export async function hideShiftPrompt(page: Page): Promise<void> {
  await page.addStyleTag({ content: 'app-shift-review-prompt{display:none!important}' });
}

export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await hideShiftPrompt(page);
}

export const toast = (page: Page, re: RegExp | string) => page.getByText(re).first().waitFor({ timeout: 10_000 });
