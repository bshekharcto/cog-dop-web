import { expect, test } from '@playwright/test';
import { execSync } from 'node:child_process';
import { API, apiLogin, liveLogin, liveOnly, open } from '../fixtures/live.fixture';

// LIVE (real backend + real Boson ws_live + simulator): the Beta<->Boson live-tracking contract (handoff of 24 Nov) and the Control Room fed by it.
// Needs the extra Boson stack from e2e/live-env/README.md (zz-qa-redis, zz-qa-ws-live on :8092, `node e2e/live-env/sim.js`). The runner sets LIVE_BOSON=1 when :8092 answers.
liveOnly();
test.skip(process.env['LIVE_BOSON'] !== '1', 'Boson ws_live is not reachable on :8092 (see e2e/live-env/README.md)');

const WS = process.env['LIVE_BOSON_WS'] ?? 'ws://localhost:8092/ws/live';

async function handshake(token: string, query = '') {
  const r = await fetch(`${API}/map/tracking/handshake${query}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: r.status, json: await r.json().catch(() => ({})) as any };
}
const claimsOf = (ticket: string) => JSON.parse(Buffer.from(ticket.split('.')[1], 'base64url').toString());

/** Opens a socket with a ticket, collects what happens for `ms`, and reports whether the server accepted it. */
function connect(ticket: string, ms: number): Promise<{ opened: boolean; frames: number; imeis: Set<string> }> {
  return new Promise(resolve => {
    const out = { opened: false, frames: 0, imeis: new Set<string>() };
    const w = new WebSocket(`${WS}?ticket=${ticket}`);
    w.onopen = () => { out.opened = true; };
    w.onmessage = e => { try { const j = JSON.parse(String(e.data)); if (j.imei) { out.frames++; out.imeis.add(j.imei); } } catch { /* ping */ } };
    w.onclose = () => resolve(out);
    w.onerror = () => { /* a refused upgrade lands here, then in onclose */ };
    setTimeout(() => { try { w.close(); } catch { /* already closed */ } }, ms);
  });
}

test.describe('Handshake (Beta backend)', () => {
  test('returns a short-lived ticket with every IMEI the user owns and a one-time id', async () => {
    const h = await handshake(await apiLogin('zz_super'));
    expect(h.status).toBe(200);
    expect(h.json.expiresInSeconds).toBe(60);
    const c = claimsOf(h.json.ticket);
    expect(c.imeis.length).toBeGreaterThanOrEqual(300);
    expect(c.jti).toBeTruthy();
    expect(c.exp - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(60);
  });

  test('is refused without a login, and answers 404 (nothing trackable) for an asset the user does not own', async () => {
    expect((await fetch(`${API}/map/tracking/handshake`)).status).toBe(403);
    expect((await handshake(await apiLogin('zz_super'), '?assetIds=999999999')).status).toBe(404);
  });
});

test.describe('ws_live (Boson)', () => {
  test('a fresh ticket is accepted and position frames arrive', async () => {
    const h = await handshake(await apiLogin('zz_super'));
    const r = await connect(h.json.ticket, 25_000);
    expect(r.opened).toBe(true);
    expect(r.frames).toBeGreaterThan(0);
  });

  test('a ticket can be used once: the replay is refused', async () => {
    const h = await handshake(await apiLogin('zz_super'));
    expect((await connect(h.json.ticket, 3_000)).opened).toBe(true);
    const replay = await connect(h.json.ticket, 3_000);
    expect(replay.opened).toBe(false);
    expect(replay.frames).toBe(0);
  });

  test('a garbage ticket and a forged signature are refused', async () => {
    expect((await connect('not.a.jwt', 3_000)).opened).toBe(false);
    const h = await handshake(await apiLogin('zz_super'));
    const [a, b] = h.json.ticket.split('.');
    expect((await connect(`${a}.${b}.AAAA`, 3_000)).opened).toBe(false);
  });
});

test.describe('Control Room fed by Boson', () => {
  test('one socket opens, positions stream for (nearly) the whole online fleet, and the page says it is live', async ({ page }) => {
    const sockets: { url: string; frames: number; imeis: Set<string>; last: number }[] = [];
    page.on('websocket', w => {
      if (!w.url().includes(':8092')) return;                                               // not the dev-server reload socket
      const s = { url: w.url(), frames: 0, imeis: new Set<string>(), last: 0 };
      sockets.push(s);
      w.on('framereceived', f => { try { const j = JSON.parse(String(f.payload)); if (j.imei) { s.frames++; s.imeis.add(j.imei); s.last = Date.now(); } } catch { /* ping */ } });
    });
    const problems = await liveLogin(page, 'zz_super');
    await open(page, '/control-room');
    await expect.poll(() => sockets.reduce((n, s) => Math.max(n, s.imeis.size), 0), { timeout: 45_000, intervals: [1000] }).toBeGreaterThan(250);
    expect(sockets.filter(s => Date.now() - s.last < 15_000).length).toBe(1);                 // one socket still receiving for the whole fleet, never one per truck
    await expect(page.getByText(/Live ·/)).toBeVisible();
    expect(problems.list).toEqual([]);
  });

  test('after Boson restarts the page reconnects by itself and frames resume (needs docker; set LIVE_BOSON_RESTART=1)', async ({ page }) => {
    test.skip(process.env['LIVE_BOSON_RESTART'] !== '1', 'restarts the local zz-qa-ws-live container; opt in with LIVE_BOSON_RESTART=1');
    const sockets: { frames: number }[] = [];
    page.on('websocket', w => { if (!w.url().includes(':8092')) return; const s = { frames: 0 }; sockets.push(s); w.on('framereceived', f => { if (String(f.payload).includes('"imei"')) s.frames++; }); });
    await liveLogin(page, 'zz_super');
    await open(page, '/control-room');
    await expect.poll(() => sockets.some(s => s.frames > 0), { timeout: 40_000 }).toBe(true);
    execSync('docker restart zz-qa-ws-live', { stdio: 'ignore' });
    const before = sockets.length;
    await expect.poll(() => sockets.length > before && sockets[sockets.length - 1].frames > 50, { timeout: 60_000, intervals: [1000] }).toBe(true);
  });
});
