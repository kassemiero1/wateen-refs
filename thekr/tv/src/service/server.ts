declare const __THEKR_VERSION__: string;
// Thekr local service: serves the phone panel on the mosque Wi-Fi, checks the PIN,
// validates every change with the shared core, and passes changes to the TV app.
// The TV app keeps the saved copy (localStorage); this service keeps a working copy
// in memory plus a best-effort file backup.

import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import { URL } from 'url'; // not a global before Node 10 (webOS 5 and 6)
import {
  applyOp, computeState, defaultConfig, devModeStatus, publicConfig, upgradeConfig, validateConfig,
  type ConfigOp, type ThekrConfig,
} from '../../../core/src/index.js';

export const FIRST_PORT = 8730;
export const LAST_PORT = 8739;
// Big enough for a restore that carries the mosque logo (LAN only, PIN protected).
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const PIN_RE = /^[0-9]{4,8}$/;
const MAX_SESSIONS = 12;
const LOCK_AFTER = 5;
const LOCK_MS = 5 * 60 * 1000;

export interface ServiceOptions {
  /** Folder with phone.html, phone.js, fonts/. */
  publicDir: string;
  /** File for the backup copy; null disables it. */
  backupFile: string | string[] | null;
  /** Fixed app key (tests and desktop preview); random otherwise. */
  appKey?: string;
  log?: (line: string) => void;
}

interface HealthReport { at: number; [k: string]: unknown }

/** Like mkdir -p; Node 8 (webOS 5 and 6) has no `recursive` option. */
function mkdirs(dir: string) {
  if (fs.existsSync(dir)) return;
  mkdirs(path.dirname(dir));
  fs.mkdirSync(dir);
}

export function createThekrService(opts: ServiceOptions) {
  const log = opts.log || ((l: string) => console.log('[thekr] ' + l));
  const state = {
    startedAt: Date.now(),
    config: defaultConfig() as ThekrConfig,
    /** True once the TV app has sent its saved copy (or a backup was loaded). */
    haveAppCopy: false,
    appKey: opts.appKey || crypto.randomBytes(16).toString('hex'),
    port: null as number | null,
    server: null as http.Server | null,
    listenError: null as string | null,
    backup: { ok: null as boolean | null, error: null as string | null, at: 0 },
    appClients: [] as http.ServerResponse[],
    phoneClients: [] as http.ServerResponse[],
    failedPins: 0,
    lockedUntil: 0,
    lastAppHealth: null as HealthReport | null,
    lastAppSeen: 0,
    requests: 0,
  };

  const now = () => Date.now() + (state.config.system.clockOffsetMs || 0);

  /* ---------- backup file ---------- */
  // Several places, best effort: the app's own folder may be replaced on update,
  // so a copy also goes outside it where the TV allows.
  const backupFiles = !opts.backupFile ? [] : Array.isArray(opts.backupFile) ? opts.backupFile : [opts.backupFile];
  function loadBackup() {
    for (const file of backupFiles) {
      try {
        const saved = fs.readFileSync(file, 'utf8');
        const c = upgradeConfig(JSON.parse(saved), (errors) => {
          log('mended settings in ' + file + ': ' + errors.map((x) => x.path).join(', '));
          // Keep the copy as it was: the next save replaces it.
          try { fs.writeFileSync(file + '.original', saved); } catch (e) { /* read-only place */ }
        });
        if (validateConfig(c).length === 0 && c.rev > state.config.rev) {
          state.config = c;
          log('loaded backup rev ' + c.rev + ' from ' + file);
        }
      } catch (e) { /* no backup there */ }
    }
  }
  function saveBackup() {
    if (!backupFiles.length) return;
    const okAt: string[] = [];
    let err: string | null = null;
    for (const file of backupFiles) {
      try {
        mkdirs(path.dirname(file));
        fs.writeFileSync(file + '.tmp', JSON.stringify(state.config));
        fs.renameSync(file + '.tmp', file);
        okAt.push(file);
      } catch (e) { err = String((e as Error).message || e); }
    }
    state.backup = { ok: okAt.length > 0, error: okAt.length ? null : err, at: Date.now(), files: okAt } as any;
  }
  loadBackup();

  /* ---------- pairing token ---------- */
  function ensurePairToken() {
    if (!state.config.system.pairToken) {
      const r = applyRaw((c) => { c.system.pairToken = crypto.randomBytes(9).toString('base64').replace(/[+/=]/g, 'x'); });
      void r;
    }
  }

  /** Internal change that skips op validation (system fields only). */
  function applyRaw(mut: (c: ThekrConfig) => void) {
    const n: ThekrConfig = JSON.parse(JSON.stringify(state.config));
    mut(n);
    n.rev = state.config.rev + 1;
    n.updatedAt = now();
    commit(n);
  }

  function commit(n: ThekrConfig) {
    state.config = n;
    saveBackup();
    sendSse(state.appClients, { type: 'config', config: n });
    sendSse(state.phoneClients, { type: 'config', config: publicConfig(n) });
  }

  /* ---------- helpers ---------- */
  function lanAddresses() {
    const out: { name: string; address: string }[] = [];
    const ifaces = os.networkInterfaces();
    Object.keys(ifaces).forEach((name) => {
      (ifaces[name] || []).forEach((a) => {
        const v4 = a.family === 'IPv4' || (a.family as unknown) === 4;
        if (v4 && !a.internal) out.push({ name, address: a.address });
      });
    });
    const rank = (n: string) => (/^(wlan|wl|eth|en)/.test(n) ? 0 : 1);
    out.sort((a, b) => rank(a.name) - rank(b.name));
    return out;
  }
  function phoneUrl() {
    const a = lanAddresses();
    if (!a.length || !state.port || !state.config.system.pairToken) return null;
    return 'http://' + a[0]!.address + ':' + state.port + '/?t=' + state.config.system.pairToken;
  }

  function sendSse(list: http.ServerResponse[], ev: unknown) {
    const line = 'data: ' + JSON.stringify(ev) + '\n\n';
    for (const r of list.slice()) {
      try { r.write(line); } catch (e) { /* closed */ }
    }
  }

  function json(res: http.ServerResponse, code: number, body: unknown) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(body));
  }

  function readJson(req: http.IncomingMessage, cb: (err: Error | null, body: any) => void) {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) { if (!done) { done = true; cb(new Error('too large'), null); } req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try { cb(null, JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { cb(new Error('bad json'), null); }
    });
  }

  function safeEq(a: string, b: string) {
    const x = Buffer.from(a); const y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  }
  const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
  const hashPin = (pin: string, salt: string) => crypto.pbkdf2Sync(pin, salt, 20000, 32, 'sha256').toString('hex');

  function pairOk(t: string | null) {
    const p = state.config.system.pairToken;
    return !!p && !!t && safeEq(t, p);
  }
  function sessionOk(s: string | null) {
    if (!s || s.length > 100) return false;
    const h = sha(s);
    return state.config.system.sessions.some((x) => safeEq(x, h));
  }
  function appOk(req: http.IncomingMessage, url: URL) {
    const k = (req.headers['x-thekr-app'] as string) || url.searchParams.get('k') || '';
    return safeEq(k, state.appKey);
  }

  function newSession(c: ThekrConfig) {
    const key = crypto.randomBytes(24).toString('hex');
    c.system.sessions = [sha(key)].concat(c.system.sessions).slice(0, MAX_SESSIONS);
    return key;
  }

  function statusFor() {
    const c = state.config;
    let display: unknown = null;
    try {
      const s = computeState(c.settings, c.overrides, now());
      display = { mode: s.mode, prayer: s.prayer, jumuah: s.jumuah, next: s.next, today: s.today, hijri: s.hijri, countdownTo: s.countdownTo, modeEndsAt: s.modeEndsAt };
    } catch (e) { display = { error: String((e as Error).message) }; }
    return {
      now: now(),
      display,
      devMode: devModeStatus(c.system.devModeRenewedAt, now()),
      service: {
        uptimeMs: Date.now() - state.startedAt,
        node: process.version,
        backup: state.backup,
        appConnected: state.appClients.length > 0,
        lastAppSeen: state.lastAppSeen,
      },
      health: state.lastAppHealth,
    };
  }

  function lockedMs() { return Math.max(0, state.lockedUntil - Date.now()); }
  function wrongPin() {
    state.failedPins++;
    if (state.failedPins >= LOCK_AFTER) { state.lockedUntil = Date.now() + LOCK_MS; state.failedPins = 0; }
  }

  /* ---------- static files ---------- */
  const TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json',
  };
  function serveStatic(res: http.ServerResponse, rel: string) {
    const clean = path.normalize(rel).replace(/^(\.\.[\/\\])+/, '');
    const file = path.join(opts.publicDir, clean);
    if (file.indexOf(path.resolve(opts.publicDir)) !== 0) { json(res, 404, { ok: false }); return; }
    fs.readFile(file, (err, data) => {
      if (err) { json(res, 404, { ok: false, error: 'not found' }); return; }
      const long = /\.(woff2?|png)$/.test(file);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': long ? 'max-age=604800' : 'no-store' });
      res.end(data);
    });
  }

  /* ---------- request handler ---------- */
  function handle(req: http.IncomingMessage, res: http.ServerResponse) {
    state.requests++;
    const url = new URL(req.url || '/', 'http://localhost');
    const p = url.pathname;
    const m = req.method || 'GET';

    if (m === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Thekr-App, X-Thekr-Session' });
      res.end();
      return;
    }

    if (m === 'GET' && (p === '/' || p === '/index.html')) { serveStatic(res, 'phone.html'); return; }
    if (m === 'GET' && !p.startsWith('/api/')) { serveStatic(res, p.slice(1)); return; }

    /* ---- TV app channel (key from the Luna 'start' reply) ---- */
    if (p.startsWith('/api/app/')) {
      if (!appOk(req, url)) { json(res, 403, { ok: false, error: 'bad app key' }); return; }
      state.lastAppSeen = Date.now();
      if (m === 'POST' && p === '/api/app/sync') {
        readJson(req, (err, body) => {
          if (err) { json(res, 400, { ok: false, error: err.message }); return; }
          const incoming = upgradeConfig(body && body.config);
          const valid = body && body.config && validateConfig(incoming).length === 0;
          // The higher revision wins. Phone changes made while the app was closed
          // (kept in memory or in the backup file) are therefore not lost.
          if (valid && (incoming.rev > state.config.rev || (!state.haveAppCopy && incoming.rev === state.config.rev))) {
            state.config = incoming;
            saveBackup();
          }
          state.haveAppCopy = true;
          ensurePairToken();
          json(res, 200, { ok: true, config: state.config, url: phoneUrl(), addresses: lanAddresses(), port: state.port });
        });
        return;
      }
      if (m === 'POST' && p === '/api/app/op') {
        readJson(req, (err, body) => {
          if (err) { json(res, 400, { ok: false, error: err.message }); return; }
          const r = applyOp(state.config, body && body.op, now());
          if (!r.ok) { json(res, 400, r); return; }
          commit(r.config);
          json(res, 200, { ok: true, config: r.config });
        });
        return;
      }
      if (m === 'POST' && p === '/api/app/reset-pin') {
        applyRaw((c) => { c.system.pinHash = null; c.system.pinSalt = null; c.system.sessions = []; });
        state.failedPins = 0; state.lockedUntil = 0;
        sendSse(state.phoneClients, { type: 'logout' });
        json(res, 200, { ok: true });
        return;
      }
      if (m === 'POST' && p === '/api/app/new-link') {
        applyRaw((c) => { c.system.pairToken = crypto.randomBytes(9).toString('base64').replace(/[+/=]/g, 'x'); c.system.sessions = []; });
        sendSse(state.phoneClients, { type: 'logout' });
        json(res, 200, { ok: true, url: phoneUrl() });
        return;
      }
      if (m === 'POST' && p === '/api/app/health') {
        readJson(req, (err, body) => {
          if (!err && body && typeof body === 'object') state.lastAppHealth = { ...body, at: Date.now() };
          json(res, 200, { ok: true, uptimeMs: Date.now() - state.startedAt, backup: state.backup });
        });
        return;
      }
      if (m === 'GET' && p === '/api/app/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'Access-Control-Allow-Origin': '*' });
        res.write('data: ' + JSON.stringify({ type: 'hello', startedAt: state.startedAt, version: __THEKR_VERSION__ }) + '\n\n');
        state.appClients.push(res);
        req.on('close', () => { state.appClients = state.appClients.filter((r) => r !== res); });
        return;
      }
      json(res, 404, { ok: false, error: 'not found' });
      return;
    }

    /* ---- phone channel ---- */
    if (m === 'GET' && p === '/api/time') { json(res, 200, { ok: true, now: Date.now(), offsetMs: state.config.system.clockOffsetMs }); return; }

    const t = url.searchParams.get('t') || (req.headers['x-thekr-pair'] as string) || null;
    if (p === '/api/hello') {
      if (!pairOk(t)) { json(res, 403, { ok: false, error: 'bad link' }); return; }
      json(res, 200, { ok: true, pinSet: !!state.config.system.pinHash, mosque: state.config.mosque.name, lockedMs: lockedMs() });
      return;
    }
    if (m === 'POST' && (p === '/api/pin/setup' || p === '/api/pin/login')) {
      readJson(req, (err, body) => {
        if (err) { json(res, 400, { ok: false, error: err.message }); return; }
        if (!pairOk(body && body.t)) { json(res, 403, { ok: false, error: 'bad link' }); return; }
        const pin = String((body && body.pin) || '');
        if (!PIN_RE.test(pin)) { json(res, 400, { ok: false, error: 'pin format' }); return; }
        if (lockedMs() > 0) { json(res, 429, { ok: false, error: 'locked', lockedMs: lockedMs() }); return; }
        let key = '';
        if (p === '/api/pin/setup') {
          if (state.config.system.pinHash) { json(res, 409, { ok: false, error: 'pin already set' }); return; }
          const salt = crypto.randomBytes(16).toString('hex');
          applyRaw((c) => { c.system.pinSalt = salt; c.system.pinHash = hashPin(pin, salt); key = newSession(c); });
        } else {
          const s = state.config.system;
          if (!s.pinHash || !s.pinSalt) { json(res, 409, { ok: false, error: 'no pin yet' }); return; }
          if (!safeEq(hashPin(pin, s.pinSalt), s.pinHash)) { wrongPin(); json(res, 401, { ok: false, error: 'wrong pin', lockedMs: lockedMs() }); return; }
          state.failedPins = 0;
          applyRaw((c) => { key = newSession(c); });
        }
        json(res, 200, { ok: true, session: key });
      });
      return;
    }

    const session = (req.headers['x-thekr-session'] as string) || url.searchParams.get('s');
    if (!sessionOk(session)) { json(res, 401, { ok: false, error: 'login' }); return; }

    if (m === 'GET' && p === '/api/config') { json(res, 200, { ok: true, config: publicConfig(state.config), status: statusFor() }); return; }
    if (m === 'GET' && p === '/api/status') { json(res, 200, { ok: true, status: statusFor() }); return; }
    if (m === 'POST' && p === '/api/op') {
      readJson(req, (err, body) => {
        if (err) { json(res, 400, { ok: false, error: err.message }); return; }
        const r = applyOp(state.config, body && body.op, now());
        if (!r.ok) { json(res, 400, r); return; }
        commit(r.config);
        json(res, 200, { ok: true, config: publicConfig(r.config) });
      });
      return;
    }
    if (m === 'POST' && p === '/api/demo') {
      readJson(req, (err, body) => {
        const sc = String((body && body.scenario) || '');
        if (!/^[a-zA-Z]{2,20}$/.test(sc)) { json(res, 400, { ok: false, error: 'bad scenario' }); return; }
        sendSse(state.appClients, { type: 'demo', scenario: sc, ramadan: !!(body && body.ramadan), friday: !!(body && body.friday) });
        json(res, 200, { ok: true, delivered: state.appClients.length > 0 });
      });
      return;
    }
    if (m === 'POST' && p === '/api/preview') {
      readJson(req, (err, body) => {
        const d = body && body.display && typeof body.display === 'object' ? body.display : null;
        sendSse(state.appClients, { type: 'preview', display: d, saved: !!(body && body.saved) });
        json(res, 200, { ok: true, delivered: state.appClients.length > 0 });
      });
      return;
    }
    if (m === 'POST' && p === '/api/sound-test') {
      readJson(req, (err, body) => {
        const kind = body && body.kind === 'iqama' ? 'iqama' : 'alert';
        const v = body && Number.isInteger(body.volume) && body.volume >= 0 && body.volume <= 100 ? body.volume : undefined;
        const tone = body && typeof body.tone === 'string' && /^[a-z]{2,12}$/.test(body.tone) ? body.tone : undefined;
        sendSse(state.appClients, { type: 'sound', kind, volume: v, tone });
        json(res, 200, { ok: true, delivered: state.appClients.length > 0 });
      });
      return;
    }
    if (m === 'POST' && p === '/api/pin/change') {
      readJson(req, (err, body) => {
        if (err) { json(res, 400, { ok: false, error: err.message }); return; }
        const s = state.config.system;
        const oldPin = String((body && body.oldPin) || '');
        const newPin = String((body && body.newPin) || '');
        if (!PIN_RE.test(newPin)) { json(res, 400, { ok: false, error: 'pin format' }); return; }
        if (lockedMs() > 0) { json(res, 429, { ok: false, error: 'locked', lockedMs: lockedMs() }); return; }
        if (!s.pinHash || !s.pinSalt || !safeEq(hashPin(oldPin, s.pinSalt), s.pinHash)) { wrongPin(); json(res, 401, { ok: false, error: 'wrong pin' }); return; }
        const salt = crypto.randomBytes(16).toString('hex');
        let key = '';
        applyRaw((c) => { c.system.pinSalt = salt; c.system.pinHash = hashPin(newPin, salt); c.system.sessions = []; key = newSession(c); });
        sendSse(state.phoneClients, { type: 'logout' });
        json(res, 200, { ok: true, session: key });
      });
      return;
    }
    if (m === 'POST' && p === '/api/logout') {
      const h = sha(session as string);
      applyRaw((c) => { c.system.sessions = c.system.sessions.filter((x) => x !== h); });
      json(res, 200, { ok: true });
      return;
    }
    if (m === 'GET' && p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'Access-Control-Allow-Origin': '*' });
      res.write('data: ' + JSON.stringify({ type: 'hello' }) + '\n\n');
      state.phoneClients.push(res);
      req.on('close', () => { state.phoneClients = state.phoneClients.filter((r) => r !== res); });
      return;
    }
    json(res, 404, { ok: false, error: 'not found' });
  }

  /** Keeps SSE connections open through proxies and idle timers. */
  const ping = setInterval(() => {
    sendSse(state.appClients, { type: 'ping', at: Date.now() });
    sendSse(state.phoneClients, { type: 'ping', at: Date.now() });
  }, 25000);
  if (typeof ping.unref === 'function') ping.unref();

  function listen(port: number, host: string, done: (err: Error | null) => void) {
    if (state.server) { done(null); return; }
    if (port > LAST_PORT) { done(new Error('no free port ' + FIRST_PORT + '-' + LAST_PORT)); return; }
    const server = http.createServer(handle);
    server.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') listen(port + 1, host, done); else done(err);
    });
    server.listen(port, host, () => {
      state.server = server;
      state.port = port;
      state.listenError = null;
      done(null);
    });
  }

  function close() {
    clearInterval(ping);
    for (const r of state.appClients.concat(state.phoneClients)) { try { r.end(); } catch (e) { /* ignore */ } }
    if (state.server) state.server.close();
  }

  function info() {
    return {
      returnValue: true,
      running: !!state.server,
      port: state.port,
      appKey: state.appKey,
      url: phoneUrl(),
      addresses: lanAddresses(),
      uptimeMs: Date.now() - state.startedAt,
      listenError: state.listenError,
      backup: state.backup,
      node: process.version,
    };
  }

  return { state, handle, listen, close, info, phoneUrl };
}
