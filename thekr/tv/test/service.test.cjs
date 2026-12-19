// Runs the built webOS service against a mock of 'webos-service' and checks the
// phone/app protocol end to end over real HTTP.
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_PATH = path.join(__dirname, 'mocks');
require('module').Module._initPaths();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'thekr-'));
process.env.THEKR_BACKUP = path.join(tmp, 'config.json');
delete process.env.THEKR_DEV;

const thekr = require('../dist/service/service.js');
const Service = require('webos-service');
const svc = Service.last;
let port, appKey;

function call(name, payload, opts) { return new Promise((r) => svc.call(name, payload || {}, opts || {}, r)); }
function req(method, p, body, headers) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}) }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = null; try { j = JSON.parse(d); } catch (e) { j = d; } resolve({ status: res.statusCode, body: j }); });
    });
    r.on('error', reject);
    if (body !== undefined) r.write(JSON.stringify(body));
    r.end();
  });
}
const app = (m, p, b) => req(m, p, b, { 'X-Thekr-App': appKey });
const phone = (m, p, b, s) => req(m, p, b, { 'X-Thekr-Session': s });

function sse(p) {
  const events = [];
  const r = http.get({ host: '127.0.0.1', port, path: p }, (res) => {
    let buf = '';
    res.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2); if (line.startsWith('data: ')) events.push(JSON.parse(line.slice(6))); } });
  });
  return { events, close: () => r.destroy() };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  const s = await call('start');
  assert.equal(s.returnValue, true, s.errorText);
  port = s.port; appKey = s.appKey;
  assert.match(appKey, /^[0-9a-f]{32}$/);
});
after(() => { thekr.close(); });

let pair, session, appEvents;

test('app key protects the app channel', async () => {
  assert.equal((await req('POST', '/api/app/sync', { config: null })).status, 403);
  assert.equal((await req('POST', '/api/app/sync', { config: null }, { 'X-Thekr-App': 'x'.repeat(32) })).status, 403);
});

test('first sync from the app creates a pairing token and returns the config', async () => {
  const r = await app('POST', '/api/app/sync', { config: null });
  assert.equal(r.status, 200);
  pair = r.body.config.system.pairToken;
  assert.ok(pair && pair.length >= 10);
  appEvents = sse('/api/app/events?k=' + appKey);
  await wait(80);
});

test('phone page and fonts are served without login', async () => {
  const p = await req('GET', '/');
  assert.equal(p.status, 200);
  assert.match(String(p.body), /phone\.js/);
  assert.equal((await req('GET', '/fonts/fonts.css')).status, 200);
  assert.equal((await req('GET', '/../../etc/passwd')).status, 404);
});

test('hello needs the pairing token', async () => {
  assert.equal((await req('GET', '/api/hello?t=nope')).status, 403);
  const r = await req('GET', '/api/hello?t=' + pair);
  assert.equal(r.body.pinSet, false);
});

test('first phone sets the PIN; second setup is refused', async () => {
  assert.equal((await req('POST', '/api/pin/setup', { t: pair, pin: '12' })).status, 400);
  const r = await req('POST', '/api/pin/setup', { t: pair, pin: '4826' });
  assert.equal(r.status, 200);
  session = r.body.session;
  assert.equal((await req('POST', '/api/pin/setup', { t: pair, pin: '1111' })).status, 409);
  await wait(50);
  const last = appEvents.events.filter((e) => e.type === 'config').pop();
  assert.ok(last.config.system.pinHash, 'app receives the PIN hash to keep it after restarts');
});

test('API needs a session; public config never leaks PIN material', async () => {
  assert.equal((await phone('GET', '/api/config', undefined, 'bad')).status, 401);
  const r = await phone('GET', '/api/config', undefined, session);
  assert.equal(r.status, 200);
  assert.equal(r.body.config.system.pinHash, null);
  assert.equal(r.body.config.system.pairToken, null);
  assert.deepEqual(r.body.config.system.sessions, []);
  assert.ok(r.body.status.display.next);
});

test('wrong PIN five times locks login for 5 minutes', async () => {
  for (let i = 0; i < 4; i++) assert.equal((await req('POST', '/api/pin/login', { t: pair, pin: '0000' })).status, 401);
  const fifth = await req('POST', '/api/pin/login', { t: pair, pin: '0000' });
  assert.equal(fifth.status, 401);
  assert.ok(fifth.body.lockedMs > 0);
  assert.equal((await req('POST', '/api/pin/login', { t: pair, pin: '4826' })).status, 429);
  thekr.state.lockedUntil = 0;
  const ok = await req('POST', '/api/pin/login', { t: pair, pin: '4826' });
  assert.equal(ok.status, 200);
});

test('a phone change is validated, broadcast to the app, and saved to the backup file', async () => {
  const before = appEvents.events.length;
  const bad = await phone('POST', '/api/op', { op: { op: 'urgent', urgent: { text: '', until: Date.now() + 1000 } } }, session);
  assert.equal(bad.status, 400);
  const r = await phone('POST', '/api/op', { op: { op: 'mosque', mosque: { name: 'جامع تجربة', subtitle: '', notice: 'إغلاق الجوال', khutbahTitle: '', khatib: '' } } }, session);
  assert.equal(r.status, 200);
  await wait(50);
  const ev = appEvents.events.slice(before).filter((e) => e.type === 'config').pop();
  assert.equal(ev.config.mosque.name, 'جامع تجربة');
  const saved = JSON.parse(fs.readFileSync(process.env.THEKR_BACKUP, 'utf8'));
  assert.equal(saved.mosque.name, 'جامع تجربة');
  assert.equal(thekr.state.backup.ok, true);
});

test('a text needs a source; the old approve op is gone', async () => {
  const noSrc = await phone('POST', '/api/op', { op: { op: 'content.upsert', item: { id: 'c1', kind: 'dhikr', text: 'نص', source: '', status: 'active' } } }, session);
  assert.equal(noSrc.status, 400);
  assert.match(JSON.stringify(noSrc.body.errors), /المصدر/);
  const ok = await phone('POST', '/api/op', { op: { op: 'content.upsert', item: { id: 'c1', kind: 'dhikr', text: 'نص', source: 'كتاب', status: 'active' } } }, session);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.config.content[0].status, 'active');
  assert.equal((await phone('POST', '/api/op', { op: { op: 'content.approve', id: 'c1', approvedBy: 'x', today: '2026-12-16' } }, session)).status, 400);
});

test('sound preview and demo requests reach the TV app', async () => {
  const before = appEvents.events.length;
  assert.equal((await phone('POST', '/api/sound-test', { kind: 'iqama', volume: 40 }, session)).status, 200);
  assert.equal((await phone('POST', '/api/demo', { scenario: 'prayer', ramadan: true }, session)).status, 200);
  assert.equal((await phone('POST', '/api/demo', { scenario: '../x' }, session)).status, 400);
  await wait(60);
  const evs = appEvents.events.slice(before);
  assert.ok(evs.some((e) => e.type === 'sound' && e.kind === 'iqama' && e.volume === 40));
  assert.ok(evs.some((e) => e.type === 'demo' && e.scenario === 'prayer' && e.ramadan === true));
});

test('the higher revision wins when the app reconnects', async () => {
  const cur = thekr.state.config;
  const older = JSON.parse(JSON.stringify(cur)); older.rev = cur.rev - 1; older.mosque.name = 'قديم';
  const r1 = await app('POST', '/api/app/sync', { config: older });
  assert.equal(r1.body.config.mosque.name, 'جامع تجربة');
  const newer = JSON.parse(JSON.stringify(cur)); newer.rev = cur.rev + 5; newer.mosque.name = 'أحدث';
  const r2 = await app('POST', '/api/app/sync', { config: newer });
  assert.equal(r2.body.config.mosque.name, 'أحدث');
});

test('PIN reset from the TV logs phones out', async () => {
  const phoneEvents = sse('/api/events?s=' + session);
  await wait(50);
  assert.equal((await app('POST', '/api/app/reset-pin', {})).status, 200);
  await wait(50);
  assert.ok(phoneEvents.events.some((e) => e.type === 'logout'));
  assert.equal((await phone('GET', '/api/config', undefined, session)).status, 401);
  assert.equal((await req('GET', '/api/hello?t=' + pair)).body.pinSet, false);
  phoneEvents.close();
});

test('new link invalidates the old QR link', async () => {
  const r = await app('POST', '/api/app/new-link', {});
  assert.equal(r.status, 200);
  assert.equal((await req('GET', '/api/hello?t=' + pair)).status, 403);
  appEvents.close();
});

test('health report from the app is visible to phones', async () => {
  const s = await req('POST', '/api/pin/setup', { t: thekr.state.config.system.pairToken, pin: '9999' });
  await app('POST', '/api/app/health', { launches: 3, gaps: 1 });
  const r = await phone('GET', '/api/status', undefined, s.body.session);
  assert.equal(r.body.status.health.launches, 3);
});
