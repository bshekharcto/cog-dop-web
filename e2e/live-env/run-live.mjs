// Runs the LIVE QA specs (e2e/specs/live-*.spec.ts) against the local QA stack. Usage: npm run qa:e2e:live [-- <extra playwright args>]
// Sets LIVE_QA=1 (the specs skip themselves without it) and checks that the stack is reachable first, so a missing service fails fast and clearly.
import { spawnSync } from 'node:child_process';

const API = process.env.LIVE_API ?? 'http://localhost:8081/api';
const checks = [
  ['QA backend', `${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"username":"x","password":"x"}' }, s => s === 400 || s === 401 || s === 403],
  ['dev server', 'http://localhost:4300/', {}, s => s === 200],
];
let ok = true;
for (const [name, url, init, good] of checks) {
  try { const r = await fetch(url, init); const pass = good(r.status); console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} (${url}) -> ${r.status}`); ok &&= pass; }
  catch (e) { console.log(`FAIL ${name} (${url}) -> ${e.cause?.code ?? e.message}`); ok = false; }
}
if (!ok) { console.error('\nThe local QA stack is not running. See e2e/live-env/README.md.'); process.exit(2); }

// Boson ws_live (optional extra stack): any HTTP answer on :8092 means it is up, so the Boson specs are switched on.
let boson = false;
try { await fetch('http://localhost:8092/', { signal: AbortSignal.timeout(2000) }); boson = true; } catch { /* not running */ }
console.log(`${boson ? 'ok  ' : 'skip'} Boson ws_live (http://localhost:8092) -> ${boson ? 'Boson specs ON' : 'Boson specs will skip'}`);

const extra = process.argv.slice(2);
const r = spawnSync('npx', ['playwright', 'test', 'e2e/specs/live-', '--workers=1', ...extra], { stdio: 'inherit', shell: true, env: { ...process.env, LIVE_QA: '1', ...(boson ? { LIVE_BOSON: '1' } : {}) } });
process.exit(r.status ?? 1);
