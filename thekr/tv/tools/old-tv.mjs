// Compares the TV screen in an older browser engine with a current one.
// webOS 5 = Chromium 68, webOS 6 = 79, webOS 22 = 87 (from the Chromium snapshots archive).
//   node tools/old-tv.mjs <path to old chrome> [parts of shot names, comma separated]
// Prints ✗ for script errors, cut-off text, or main boxes that moved by more than 40 px;
// pictures go to test/output/old-<version>/. Playwright cannot drive engines this old,
// so this talks to both browsers over the DevTools protocol.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepare, shots } from './shots.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [oldChrome, only] = process.argv.slice(2);
if (!oldChrome) { console.error('usage: node tools/old-tv.mjs <old chrome> [shot]'); process.exit(2); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TABS = 3;

async function start(exe) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'thekr-old-'));
  const proc = spawn(exe, ['--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const port = await new Promise((resolve, reject) => {
    let log = '';
    proc.stderr.on('data', (d) => { log += d; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(log); if (m) resolve(m[1]); });
    proc.on('exit', () => reject(new Error('browser did not start: ' + log.slice(-300))));
  });
  const api = 'http://127.0.0.1:' + port + '/json/';
  const version = /\/(\d+)/.exec((await (await fetch(api + 'version')).json()).Browser)[1];
  return { version, api, stop: () => { proc.removeAllListeners('exit'); proc.kill(); } };
}

async function tab(browser) {
  // Current engines want PUT here, old ones GET.
  let r = await fetch(browser.api + 'new?about:blank', { method: 'PUT' });
  if (!r.ok) r = await fetch(browser.api + 'new?about:blank');
  const info = await r.json();
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((ok) => { ws.onopen = ok; });
  let id = 0;
  const pending = {};
  const errors = [];
  ws.onmessage = (e) => {
    const d = JSON.parse(e.data);
    if (d.id) { pending[d.id](d); delete pending[d.id]; }
    else if (d.method === 'Runtime.exceptionThrown') errors.push((d.params.exceptionDetails.exception || {}).description || d.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((ok, no) => {
    pending[++id] = (d) => (d.error ? no(new Error(method + ': ' + d.error.message)) : ok(d.result));
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  return { send, errors, evaluate: async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value };
}

// Runs in the page: where the main boxes are, and whether anything is cut off.
const measure = () => {
  const boxes = {};
  for (const s of ['.mosque', '.clock-box', '.next-card', '.side-note', 'main', '.tiles', '.board', '.ov', '.chip-row', '.approved-text', '.fawaid', '.approved-src', '.iqama-count', '.adhan-name']) {
    const e = document.querySelector(s);
    const r = e && e.getBoundingClientRect();
    if (r && r.width && r.height) boxes[s] = [r.left, r.top, r.right, r.bottom].map(Math.round);
  }
  const m = document.getElementById('mainInner');
  return { boxes, cut: m.scrollHeight > m.clientHeight + 4 };
};

async function shoot(browser, t, [name, at, o], dir) {
  t.errors.length = 0;
  const clock = `{ const D = Date, at = ${at}; const F = function (...a) { return new.target ? (a.length ? new D(...a) : new D(at)) : String(new D(at)); };
    F.prototype = D.prototype; F.now = () => at; F.UTC = D.UTC; F.parse = D.parse; window.Date = F; }`;
  const { identifier } = await t.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.clear(); ${clock} (${prepare})(${JSON.stringify(o)});` });
  await t.send('Page.navigate', { url: 'file://' + path.join(root, 'dist/app/index.html') + '?svc=http://127.0.0.1:1' + (o.overlay ? '&overlay=' + o.overlay : '') });
  await wait(1300);
  if (o.sample) {
    await t.evaluate('{ const c = __thekr.config; c.display.rotateSeconds = 300; __thekr.config = c; }');
    await wait(900);
  }
  for (let i = 0; o.pick && i < (o.steps || 40); i++) {
    if ((await t.evaluate('document.body.innerText')).includes(o.pick)) break;
    await t.evaluate(`__thekr.setNowOffset(${(i + 1) * 20000})`);
    await wait(150);
  }
  if (o.pick) await wait(500);
  const result = await t.evaluate(`(${measure})()`);
  const { data } = await t.send('Page.captureScreenshot');
  fs.writeFileSync(path.join(dir, name + '.png'), Buffer.from(data, 'base64'));
  await t.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  return { ...result, errors: t.errors.slice() };
}

async function run(exe) {
  const browser = await start(exe);
  const dir = path.join(root, 'test/output/old-' + browser.version);
  fs.mkdirSync(dir, { recursive: true });
  const results = {};
  const queue = shots.filter(([n]) => !only || only.split(',').some((part) => n.includes(part)));
  await Promise.all(Array.from({ length: TABS }, async (_, i) => {
    // Pages in one browser share localStorage, so each tab gets its own browser.
    const b = i ? await start(exe) : browser;
    const t = await tab(b);
    for (let s = queue.shift(); s; s = queue.shift()) results[s[0]] = await shoot(b, t, s, dir);
    b.stop();
  }));
  return { version: browser.version, results };
}

const [old, now] = [await run(oldChrome), await run(chromium.executablePath())];
let bad = 0;
for (const [name] of shots) {
  const a = old.results[name];
  const b = now.results[name];
  if (!a) continue;
  const notes = a.errors.slice();
  if (a.cut && !b.cut) notes.push('text cut off');
  for (const s of new Set(Object.keys(a.boxes).concat(Object.keys(b.boxes)))) {
    if (!a.boxes[s] || !b.boxes[s]) { notes.push(s + (a.boxes[s] ? ' extra' : ' missing')); continue; }
    const d = Math.max(...a.boxes[s].map((v, i) => Math.abs(v - b.boxes[s][i])));
    if (d > 40) notes.push(s + ' moved ' + d + ' px');
  }
  if (notes.length) { bad++; console.log('✗ ' + name + '  ' + notes.join(' | ')); }
}
console.log(Object.keys(old.results).length + ' screens, Chromium ' + old.version + ' against ' + now.version + ': ' + (bad ? bad + ' differ' : 'all match'));
process.exit(bad ? 1 : 0);
