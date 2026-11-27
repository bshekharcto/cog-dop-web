// LIVE QA packet simulator. LOCAL ONLY: Redis 127.0.0.1:6390 (zz-qa-redis) and DynamoDB Local 127.0.0.1:8002. No AWS, no real devices.
//   node sim.js [--count 300] [--interval 10] [--sync 60] [--duration 0]
// Every <interval> s each online vehicle publishes the packet Boson would publish (same JSON as message_service._publish_live_tracking),
// but only when someone is watching it (SCARD tracking:viewers:{imei} > 0), exactly like Boson. Every <sync> s the DynamoDB "latest state" is refreshed
// (the job Cortex's AssetLatestStateSyncScheduler does in production).
const net = require('net');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? Number(process.argv[i + 1]) : d; };
const COUNT = arg('count', 300), INTERVAL = arg('interval', 10) * 1000, SYNC = arg('sync', 60) * 1000, DURATION = arg('duration', 0) * 1000;
const CITIES = [[28.61, 77.21], [19.07, 72.88], [13.08, 80.27]];
const imei = i => '9900000' + String(i).padStart(8, '0');

// ---- vehicles (same mix as gen-latest-state.js: i%20 -> 0 halted, 1 idle, 2 offline, 3 power cut, 4 low battery, 5 weak signal, 6 tamper)
const veh = [];
for (let i = 1; i <= COUNT; i++) {
  const [la, lo] = CITIES[i % 3], k = i % 20;
  veh.push({ i, imei: imei(i), k, lat: la + (i % 17) * 0.004, lon: lo + (i % 13) * 0.004, heading: (i * 47) % 360, speed: k === 0 || k === 1 || k === 2 ? 0 : 20 + (i % 40),
    status: k === 0 ? 'N' : k === 2 ? 'N' : 'A', online: k !== 2, mains: k === 3 ? 0 : 12.1, batt: k === 4 ? 3.1 : 4.0, gsm: k === 5 ? 3 : 24, sats: k === 5 ? 4 : 16, tamper: k === 6 ? 'O' : 'C', odo: 1000 + i * 3.5, lastPacket: Date.now() - (k === 2 ? 3 * 3600e3 : 0) });
}
const step = v => { // move ~ speed km/h for INTERVAL seconds along the heading; wander slowly
  if (!v.online || v.speed === 0) return;
  const km = v.speed * (INTERVAL / 3600e3), r = v.heading * Math.PI / 180;
  v.lat += (km * Math.cos(r)) / 111; v.lon += (km * Math.sin(r)) / (111 * Math.cos(v.lat * Math.PI / 180)); v.odo += km;
  v.heading = (v.heading + (Math.random() * 10 - 5) + 360) % 360; v.speed = Math.max(5, Math.min(70, v.speed + (Math.random() * 6 - 3)));
};

// ---- minimal RESP client
const sock = net.connect(6390, '127.0.0.1'); let buf = Buffer.alloc(0); const waiting = [];
sock.on('data', d => { buf = Buffer.concat([buf, d]); while (waiting.length) { const r = parse(); if (r === undefined) break; waiting.shift()(r); } });
sock.on('error', e => { console.error('redis error', e.message); process.exit(1); });
function parse() { // returns parsed value or undefined if incomplete
  const s = buf.toString('latin1'); const eol = s.indexOf('\r\n'); if (eol < 0) return undefined; const t = s[0], line = s.slice(1, eol);
  if (t === '+' || t === '-') { buf = buf.slice(eol + 2); return t === '-' ? new Error(line) : line; }
  if (t === ':') { buf = buf.slice(eol + 2); return Number(line); }
  if (t === '$') { const n = Number(line); if (n < 0) { buf = buf.slice(eol + 2); return null; } if (s.length < eol + 2 + n + 2) return undefined; const v = s.slice(eol + 2, eol + 2 + n); buf = buf.slice(eol + 2 + n + 2); return v; }
  throw new Error('unexpected RESP ' + t);
}
const enc = a => `*${a.length}\r\n` + a.map(x => `$${Buffer.byteLength(String(x))}\r\n${x}\r\n`).join('');
const pipeline = cmds => new Promise(res => { const out = []; let n = 0; cmds.forEach((c, idx) => waiting.push(r => { out[idx] = r; if (++n === cmds.length) res(out); })); sock.write(cmds.map(enc).join('')); });

// ---- DynamoDB Local (latest state)
const S = v => ({ S: String(v) }), N = v => ({ N: String(v) });
async function ensureTable() {
  const call = (target, body) => fetch('http://127.0.0.1:8002/', { method: 'POST', headers: { 'Content-Type': 'application/x-amz-json-1.0', 'X-Amz-Target': 'DynamoDB_20120810.' + target, Authorization: 'AWS4-HMAC-SHA256 Credential=dummy/20260101/us-east-1/dynamodb/aws4_request, SignedHeaders=host, Signature=x' }, body: JSON.stringify(body) });
  const d = await call('DescribeTable', { TableName: 'AssetLatestState' });
  if (d.ok) return;
  const c = await call('CreateTable', { TableName: 'AssetLatestState', AttributeDefinitions: [{ AttributeName: 'IMEI_NUMBER', AttributeType: 'S' }], KeySchema: [{ AttributeName: 'IMEI_NUMBER', KeyType: 'HASH' }], BillingMode: 'PAY_PER_REQUEST' });
  console.log('created table AssetLatestState:', c.status);
}
async function syncLatest() {
  const items = veh.map(v => ({ PutRequest: { Item: { IMEI_NUMBER: S(v.imei), Vehicle_Status: S(v.status), Latitude: N(v.lat.toFixed(5)), Longitude: N(v.lon.toFixed(5)), Mains_Voltage: N(v.mains), Speed: N(v.speed.toFixed(1)),
    timestamp: S(new Date(v.lastPacket).toISOString().replace('Z', '+00:00')), Odometer: N(v.odo.toFixed(1)), Battery_Voltage: N(v.batt), Satellites: N(v.sats), GSM_Signal_Strength: N(v.gsm), GPS_Fix: N(v.sats >= 4 ? 1 : 0), Tamper_Alert: S(v.tamper), Software_Version: S('V3.1.1') } } }));
  for (let b = 0; b < items.length; b += 25) {
    const r = await fetch('http://127.0.0.1:8002/', { method: 'POST', headers: { 'Content-Type': 'application/x-amz-json-1.0', 'X-Amz-Target': 'DynamoDB_20120810.BatchWriteItem',
      Authorization: 'AWS4-HMAC-SHA256 Credential=dummy/20260101/us-east-1/dynamodb/aws4_request, SignedHeaders=host, Signature=x' }, body: JSON.stringify({ RequestItems: { AssetLatestState: items.slice(b, b + 25) } }) });
    if (!r.ok) { console.error('dynamodb local', r.status, (await r.text()).slice(0, 120)); return; }
  }
}

let ticks = 0, published = 0, watched = 0; const started = Date.now();
async function tick() {
  const online = veh.filter(v => v.online);
  const gate = await pipeline(online.map(v => ['SCARD', `tracking:viewers:${v.imei}`]));
  const now = Date.now(), cmds = [];
  online.forEach((v, idx) => { step(v); v.lastPacket = now; if (gate[idx] > 0) { watched++; cmds.push(['PUBLISH', `tracking:imei:${v.imei}`, JSON.stringify({ imei: v.imei, lat: Number(v.lat.toFixed(6)), lon: Number(v.lon.toFixed(6)), speed: Number(v.speed.toFixed(1)), heading: Number(v.heading.toFixed(1)), ts: new Date(now).toISOString(), ignition: v.status === 'A' })]); } });
  if (cmds.length) { await pipeline(cmds); published += cmds.length; }
  ticks++; if (ticks % 3 === 1) console.log(`${new Date().toISOString()} tick ${ticks}: ${online.length} vehicles online, ${cmds.length} watched+published (total published ${published})`);
}
(async () => {
  console.log(`sim start: ${COUNT} vehicles, every ${INTERVAL / 1000}s, DynamoDB sync every ${SYNC / 1000}s${DURATION ? ', stops after ' + DURATION / 1000 + 's' : ''}`);
  await ensureTable(); await syncLatest().catch(e => console.error('sync', e.message)); await tick();
  const t1 = setInterval(() => tick().catch(e => console.error('tick', e.message)), INTERVAL);
  const t2 = setInterval(() => syncLatest().catch(e => console.error('sync', e.message)), SYNC);
  if (DURATION) setTimeout(() => { clearInterval(t1); clearInterval(t2); console.log(`done: ${ticks} ticks, ${published} packets published, ${Math.round((Date.now() - started) / 1000)}s`); process.exit(0); }, DURATION);
})();
