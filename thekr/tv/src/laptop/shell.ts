// Laptop copy: the real TV screen and the real phone panel side by side in one
// HTML file. A small in-page stand-in replaces the TV's local service, so it runs
// offline with no install. The PIN is skipped: everything stays in this browser.

import { applyOp, computeState, defaultConfig, devModeStatus, publicConfig, upgradeConfig, validateConfig, type ThekrConfig } from '../../../core/src/index.js';
import { DEMO_NAMES } from '../app/demo.js';

declare const __THEKR_VERSION__: string;

interface Client { onopen?: (() => void) | null; onmessage?: ((e: { data: string }) => void) | null }
const startedAt = Date.now();
const clients: { app: Client[]; phone: Client[] } = { app: [], phone: [] };
let config: ThekrConfig = defaultConfig();
let health: unknown = null;

const now = () => Date.now() + (config.system.clockOffsetMs || 0);
const send = (to: Client[], ev: unknown) => { const data = JSON.stringify(ev); for (const c of to.slice()) if (c.onmessage) c.onmessage({ data }); };

function commit(c: ThekrConfig) {
  config = c;
  send(clients.app, { type: 'config', config });
  send(clients.phone, { type: 'config', config: publicConfig(config) });
}

function status() {
  const s = computeState(config.settings, config.overrides, now());
  return {
    now: now(),
    display: { mode: s.mode, prayer: s.prayer, jumuah: s.jumuah, next: s.next, today: s.today, hijri: s.hijri, countdownTo: s.countdownTo, modeEndsAt: s.modeEndsAt },
    devMode: devModeStatus(config.system.devModeRenewedAt, now()),
    service: { uptimeMs: Date.now() - startedAt, node: '', backup: { ok: null, error: null, at: 0 }, appConnected: clients.app.length > 0, lastAppSeen: Date.now() },
    health,
  };
}

/** Answers the same requests as the TV's service (src/service/server.ts). */
function answer(path: string, body: any): [number, unknown] {
  const delivered = clients.app.length > 0;
  switch (path) {
    case '/api/app/sync': {
      const incoming = upgradeConfig(body && body.config);
      if (validateConfig(incoming).length === 0 && incoming.rev >= config.rev) config = incoming;
      send(clients.phone, { type: 'config', config: publicConfig(config) });
      return [200, { ok: true, config }];
    }
    case '/api/app/op': case '/api/op': {
      const r = applyOp(config, body && body.op, now());
      if (!r.ok) return [400, r];
      commit(r.config);
      return [200, { ok: true, config: path === '/api/op' ? publicConfig(config) : config }];
    }
    case '/api/app/health': health = { ...body, at: Date.now() }; return [200, { ok: true }];
    case '/api/app/reset-pin': case '/api/app/new-link': case '/api/logout': return [200, { ok: true }];
    case '/api/time': return [200, { ok: true, now: Date.now(), offsetMs: config.system.clockOffsetMs }];
    case '/api/hello': return [200, { ok: true, pinSet: true, mosque: config.mosque.name, lockedMs: 0 }];
    case '/api/pin/setup': case '/api/pin/login': case '/api/pin/change': return [200, { ok: true, session: 'laptop' }];
    case '/api/config': return [200, { ok: true, config: publicConfig(config), status: status() }];
    case '/api/status': return [200, { ok: true, status: status() }];
    case '/api/demo': send(clients.app, { type: 'demo', scenario: body.scenario, ramadan: !!body.ramadan, friday: !!body.friday }); return [200, { ok: true, delivered }];
    case '/api/preview': send(clients.app, { type: 'preview', display: (body && body.display) || null }); return [200, { ok: true, delivered }];
    case '/api/sound-test': send(clients.app, { type: 'sound', kind: body.kind === 'iqama' ? 'iqama' : 'alert', volume: body.volume, tone: typeof body.tone === 'string' ? body.tone : undefined }); return [200, { ok: true, delivered }];
    default: return [404, { ok: false, error: 'not found' }];
  }
}

const apiPath = (u: string) => { const i = u.indexOf('/api/'); return i < 0 || /^https:/.test(u) ? null : u.slice(i).split('?')[0]!; };

/** Runs inside each frame before its own script (see tools/build-laptop.mjs). */
(window as any).thekrInstall = (w: any) => {
  w.__thekrLaptop = true;
  try { w.localStorage.setItem('thekr.probe', '1'); } catch (e) {
    const m: Record<string, string> = {};
    Object.defineProperty(w, 'localStorage', { value: { getItem: (k: string) => (k in m ? m[k] : null), setItem: (k: string, v: string) => { m[k] = String(v); }, removeItem: (k: string) => { delete m[k]; } } });
  }
  w.localStorage.setItem('thekr.pair', 'laptop');
  w.localStorage.setItem('thekr.session', 'laptop');
  const realFetch = w.fetch.bind(w);
  w.fetch = async (u: string, o?: { body?: string }) => {
    const p = apiPath(String(u));
    if (!p) return realFetch(u, o);
    await new Promise((r) => setTimeout(r, 0));
    const [code, out] = answer(p, o && o.body ? JSON.parse(o.body) : undefined);
    return new w.Response(JSON.stringify(out), { status: code, headers: { 'Content-Type': 'application/json' } });
  };
  w.EventSource = function (this: Client & { close: () => void }, u: string) {
    const list = apiPath(u) === '/api/app/events' ? clients.app : clients.phone;
    list.push(this);
    this.close = () => { const i = list.indexOf(this); if (i >= 0) list.splice(i, 1); };
    setTimeout(() => {
      if (this.onopen) this.onopen();
      if (this.onmessage) this.onmessage({ data: JSON.stringify({ type: 'hello', startedAt, version: __THEKR_VERSION__ }) });
    }, 0);
  };
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tv = $<HTMLIFrameElement>('tv');
const ph = $<HTMLIFrameElement>('ph');
const pages = JSON.parse($('pages').textContent!) as { fonts: string; tv: string; phone: string };
tv.srcdoc = pages.tv.replace('/*FONTS*/', () => pages.fonts);
// The panel opens once the screen has handed over its saved settings.
const waitTv = setInterval(() => {
  if (!clients.app.length) return;
  clearInterval(waitTv);
  // Opened during a prayer the screen is dark on purpose; start on the normal screen instead.
  setTimeout(() => { if (computeState(config.settings, config.overrides, now()).mode !== 'normal') send(clients.app, { type: 'demo', scenario: 'normal' }); }, 200);
  ph.srcdoc = pages.phone.replace('/*FONTS*/', () => pages.fonts);
}, 50);

const unlock = () => { const t = (tv.contentWindow as any).__thekr; if (t) t.unlockAudio(); };
const demo = (scenario: string) => { unlock(); send(clients.app, { type: 'demo', scenario }); tv.focus(); };
const sel = $<HTMLSelectElement>('scenario');
sel.add(new Option('اعرض حالة…', ''));
sel.add(new Option(DEMO_NAMES.tour, 'tour'));
for (const k of Object.keys(DEMO_NAMES)) if (k !== 'tour') sel.add(new Option((DEMO_NAMES as Record<string, string>)[k], k));
sel.onchange = () => { if (sel.value) demo(sel.value); sel.value = ''; };
$('stop').onclick = () => demo('stop');
$('phone').onclick = () => {
  const w = $('phoneWrap');
  w.hidden = !w.hidden;
  $('phone').textContent = w.hidden ? 'إظهار لوحة الجوال' : 'إخفاء لوحة الجوال';
  $('phone').setAttribute('aria-pressed', String(!w.hidden));
};
$('full').onclick = () => { unlock(); void $('tvWrap').requestFullscreen().then(() => tv.focus()).catch(() => undefined); };
