// Thekr TV app (LG webOS). Works fully offline from the TV's clock and its saved
// settings. The bundled service adds the phone panel; if the service is down the
// screen keeps running and reconnects in the background.

import { fixFlexGaps } from './flexgap.js';
import {
  PRAYER_NAMES_AR, delayTarget, iqamaDelay, applyOp, devModeStatus, validateDisplay, isoDate, localEpochDay, publicConfig, THEME_IDS, THEME_NAMES_AR, upgradeConfig, PRAYER_IDS,
  type ConfigOp, type ThekrConfig,
} from '../../../core/src/index.js';
import { buildFrame, type Frame } from './view.js';
import { addEvent, healthSummary, loadHealth, saveHealth, tickHealth, type HealthLog } from './health.js';
import { countdown, daysText, digits, esc, timeText } from '../shared/format.js';
import { fetchWeather, type Weather } from '../shared/weather.js';
import { audioBlocked, audioState, playSound, soundLog, unlockAudio } from './sound.js';
import { forgetBefore, goodMoment, keepBefore, settingsFromBefore, type AndroidService } from './updates.js';
import { DEMO_NAMES, TOUR, demoConfig, demoLabel, startDemo, type DemoOptions, type DemoScenario, type DemoState } from './demo.js';

declare const qrcode: any;
declare const __THEKR_VERSION__: string;
declare const __THEKR_PLATFORM__: 'lg' | 'android';
/** When this app was built (Android only, else 0): the clock cannot be earlier. */
declare const __THEKR_BUILT__: number;

const CONFIG_KEY = 'thekr.config';
const WEATHER_KEY = 'thekr.weather';
const SERVICE_URI = 'luna://com.thekr.app.service/';
const isWebOS = typeof (window as any).PalmServiceBridge !== 'undefined';
const isAndroid = __THEKR_PLATFORM__ === 'android';
/** The phone panel service inside the Android app (thekr/android/web/service.ts). */
const androidService = (window as any).ThekrLocalService as AndroidService;
/** The service runs on this device, so it knows the address phones should use. */
const hosted = isWebOS || isAndroid;
const hasGrid = typeof CSS !== 'undefined' && CSS.supports('display', 'grid');
if (!hasGrid) document.documentElement.classList.add('no-grid');
const params = new URLSearchParams(location.search);

/* ---------------- storage ---------------- */
let storage: Storage | null = null;
try { storage = window.localStorage; storage.setItem('thekr.probe', '1'); } catch (e) { storage = null; }

function loadConfig(): ThekrConfig {
  try {
    const saved = (storage && storage.getItem(CONFIG_KEY)) || 'null';
    return upgradeConfig(JSON.parse(saved), () => {
      // Keep the copy as it was: the next save replaces it.
      try { storage!.setItem(CONFIG_KEY + '.original', saved); } catch (e) { /* no room */ }
    });
  } catch (e) { return upgradeConfig(null); }
}
if (isAndroid && androidService.updateStatus().trial) keepBefore(storage, CONFIG_KEY, __THEKR_VERSION__);
if (isAndroid && params.get('back')) settingsFromBefore(storage, CONFIG_KEY);
let config = loadConfig();
function saveConfig(c: ThekrConfig) {
  config = c;
  try { if (storage) storage.setItem(CONFIG_KEY, JSON.stringify(c)); } catch (e) { addEvent(health, { at: Date.now(), type: 'storageError', detail: String(e) }); }
  lastFrameKeys = {};
}

const realNow = () => Date.now() + (config.system.clockOffsetMs || 0);
let demo: DemoState | null = null;
let tourQueue: DemoScenario[] = [];
const now = () => realNow() + (demo ? demo.offsetMs : 0);

let tourOptions: DemoOptions = {};
function runDemo(scenario: DemoScenario, options: DemoOptions = {}) {
  if (scenario === 'tour') { tourQueue = TOUR.filter((x) => !isAndroid || x !== 'devMode'); tourOptions = options; nextTourStep(); return; }
  tourQueue = [];
  demo = startDemo(config, scenario, realNow(), scenario === 'normal' ? 1800 : 60, options);
  prevMode = null; // no sound for the jump itself
  lastFrameKeys = {};
  toast('وضع التجربة: ' + demoLabel(demo));
}
function nextTourStep() {
  const s = tourQueue.shift();
  if (!s) { endDemo(); return; }
  demo = startDemo(config, s, realNow(), 18, tourOptions);
  prevMode = null;
  lastFrameKeys = {};
}
function endDemo() {
  demo = null; tourQueue = []; prevMode = null; lastFrameKeys = {};
  toast('انتهى وضع التجربة');
}

let health: HealthLog = loadHealth(storage, Date.now());
saveHealth(storage, health);
const mono = { last: 0, lastWall: 0 };

let weather: Weather | null = null;
try { weather = JSON.parse((storage && storage.getItem(WEATHER_KEY)) || 'null'); } catch (e) { weather = null; }

/* ---------------- service connection ---------------- */
interface Conn { base: string; key: string; url: string | null; port: number | null; node?: string; backup?: unknown; startedAt?: number }
let conn: Conn | null = null;
let connState: 'connecting' | 'ok' | 'down' = 'connecting';
let connError = '';
const liveBridges: any[] = [];

function luna(method: string, payload: object, cb: (r: any) => void) {
  const B = (window as any).PalmServiceBridge;
  const bridge = new B();
  bridge.onservicecallback = (raw: string) => {
    let msg: any;
    try { msg = JSON.parse(raw); } catch (e) { msg = { returnValue: false, errorText: 'bad JSON' }; }
    cb(msg);
  };
  liveBridges.push(bridge); // an unreferenced bridge can be collected before it answers
  bridge.call(SERVICE_URI + method, JSON.stringify(payload));
}

function startService(): Promise<Conn> {
  if (!isWebOS && !isAndroid) {
    const base = params.get('svc') || 'http://127.0.0.1:8730';
    return Promise.resolve({ base, key: params.get('k') || 'dev', url: null, port: null });
  }
  return new Promise((resolve, reject) => {
    let answered = false;
    setTimeout(() => { if (!answered) reject(new Error('service did not answer in 15 s')); }, 15000);
    const start = (cb: (r: any) => void) => (isAndroid ? androidService.start(cb) : luna('start', {}, cb));
    start((r) => {
      answered = true;
      if (!r || !r.returnValue) { reject(new Error((r && r.errorText) || 'start failed')); return; }
      resolve({ base: 'http://127.0.0.1:' + r.port, key: r.appKey, url: r.url, port: r.port, node: r.node, backup: r.backup });
    });
  });
}

let heartbeatOn = false;
function startHeartbeat() {
  if (!isWebOS || heartbeatOn) return;
  heartbeatOn = true;
  luna('heartbeat', { subscribe: true }, (r) => {
    if (r && r.returnValue === false) { heartbeatOn = false; addEvent(health, { at: Date.now(), type: 'heartbeatError', detail: r.errorText }); }
  });
}

async function api(path: string, body?: unknown): Promise<any> {
  if (!conn) throw new Error('no service');
  const r = await fetch(conn.base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Thekr-App': conn.key },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok || !j.ok) throw new Error((j && (j.error || (j.errors && j.errors[0] && j.errors[0].message))) || 'HTTP ' + r.status);
  return j;
}

let es: EventSource | null = null;
let reconnectTimer: any = null;

async function connect() {
  clearTimeout(reconnectTimer);
  connState = 'connecting';
  try {
    conn = await startService();
    startHeartbeat();
    const j = await api('/api/app/sync', { config });
    if (j.config && j.config.rev !== config.rev) saveConfig(upgradeConfig(j.config));
    else if (j.config) saveConfig(upgradeConfig(j.config));
    conn.url = j.url || conn.url;
    if (!hosted && !conn.url && j.port) conn.url = conn.base + '/?t=' + (j.config.system.pairToken || '');
    if (!hosted && j.config.system.pairToken) conn.url = conn.base + '/?t=' + j.config.system.pairToken;
    openEvents();
    connState = 'ok';
    connError = '';
  } catch (e) {
    connState = 'down';
    connError = String((e as Error).message || e);
    addEvent(health, { at: Date.now(), type: 'serviceError', detail: connError });
    reconnectTimer = setTimeout(connect, 20000);
  }
}

function openEvents() {
  if (!conn || typeof EventSource === 'undefined') return;
  if (es) es.close();
  es = new EventSource(conn.base + '/api/app/events?k=' + encodeURIComponent(conn.key));
  es.onmessage = (e) => {
    let ev: any;
    try { ev = JSON.parse(e.data); } catch (x) { return; }
    if (ev.type === 'hello') {
      // After an update the new service runs while this page may still be the old
      // code (webOS keeps a running app open on install). Reload to pick it up.
      if (typeof ev.version === 'string' && ev.version !== __THEKR_VERSION__) { location.reload(); return; }
      if (conn && conn.startedAt !== ev.startedAt) {
        if (conn.startedAt) addEvent(health, { at: Date.now(), type: 'serviceRestart' });
        health.serviceStarts++;
        conn.startedAt = ev.startedAt;
      }
    } else if (ev.type === 'preview') {
      // Live preview from the phone: shown, never saved. Ends after 2 minutes on its own.
      if (ev.display && validateDisplay(ev.display).length === 0) preview = { display: ev.display, until: Date.now() + (ev.saved ? 8000 : 120000), saved: !!ev.saved };
      else preview = null;
      lastFrameKeys = {};
      render();
    } else if (ev.type === 'demo' && typeof ev.scenario === 'string') {
      if (ev.scenario === 'stop') endDemo();
      else if ((DEMO_NAMES as any)[ev.scenario]) runDemo(ev.scenario as DemoScenario, { ramadan: !!ev.ramadan, friday: !!ev.friday });
    } else if (ev.type === 'sound' && (ev.kind === 'alert' || ev.kind === 'iqama')) {
      playSound(ev.kind, ev.kind === 'alert' ? (typeof ev.volume === 'number' ? ev.volume : config.display.sound.alertVolume) : (typeof ev.volume === 'number' ? ev.volume : config.display.sound.iqamaVolume), typeof ev.tone === 'string' ? ev.tone : config.display.sound.iqamaTone);
    } else if (ev.type === 'config' && ev.config) {
      // A sample kept after saving follows the next change instead of hiding it.
      if (preview && preview.saved && ev.config.display) preview.display = ev.config.display;
      if (ev.config.rev >= config.rev) { const old = config; saveConfig(upgradeConfig(ev.config)); announcementSound(old, config); }
    }
  };
  es.onerror = () => {
    if (!es) return;
    es.close(); es = null;
    health.serviceLost++;
    addEvent(health, { at: Date.now(), type: 'serviceLost' });
    connState = 'down';
    reconnectTimer = setTimeout(connect, 5000);
  };
}

/** A change made with the remote. Goes through the service when it is up, else applied locally. */
async function doOp(op: ConfigOp, okText: string) {
  try {
    if (connState === 'ok') {
      const j = await api('/api/app/op', { op });
      saveConfig(upgradeConfig(j.config));
    } else {
      const r = applyOp(config, op, now());
      if (!r.ok) throw new Error(r.errors[0]!.message);
      saveConfig(r.config);
    }
    toast(okText);
  } catch (e) {
    toast('تعذّر التنفيذ: ' + String((e as Error).message || e));
  }
}

/* ---------------- weather ---------------- */
let weatherBusy = false;
async function refreshWeather() {
  if (!config.display.weather.enabled || weatherBusy || !navigator.onLine) return;
  weatherBusy = true;
  try {
    weather = await fetchWeather(config.settings.location.latitude, config.settings.location.longitude);
    health.weatherOk++;
    if (storage) storage.setItem(WEATHER_KEY, JSON.stringify(weather));
  } catch (e) {
    health.weatherFail++;
    addEvent(health, { at: Date.now(), type: 'weatherError', detail: String((e as Error).message || e) });
  } finally {
    weatherBusy = false;
  }
}

window.addEventListener('online', () => { addEvent(health, { at: Date.now(), type: 'online' }); refreshWeather(); });
window.addEventListener('offline', () => { health.offlineCount++; addEvent(health, { at: Date.now(), type: 'offline' }); });

/* ---------------- rendering ---------------- */
const $ = (id: string) => document.getElementById(id)!;
let lastFrameKeys: Record<string, string> = {};
let lastFrame: Frame | null = null;

/** Set when boxes changed, so older TVs need their spacing worked out again. */
let gapsDirty = true;
function setText(id: string, v: string) {
  if (lastFrameKeys['t:' + id] === v) return;
  if (!lastFrameKeys['t:' + id] || !v) gapsDirty = true; // an empty line may appear or disappear
  lastFrameKeys['t:' + id] = v;
  $(id).textContent = v;
}
function setHtml(id: string, key: string, html: string, fade = false) {
  if (lastFrameKeys['h:' + id] === key) return;
  const first = lastFrameKeys['h:' + id] === undefined;
  lastFrameKeys['h:' + id] = key;
  gapsDirty = true;
  const el = $(id);
  if (fade && !first) {
    el.classList.add('fade');
    setTimeout(() => { el.innerHTML = html; fitText(el); el.classList.remove('fade'); }, 350);
  } else { el.innerHTML = html; fitText(el); }
}

const FONT_STACK: Record<string, string> = { amiri: "'Amiri', serif", naskh: "'Noto Naskh Arabic', 'Amiri', serif", scheherazade: "'Scheherazade New', 'Amiri', serif", plex: "'IBM Plex Sans Arabic', sans-serif" };
let lastLook = '';
let preview: { display: ThekrConfig['display']; until: number; saved: boolean } | null = null;
/** Font and size choices from the phone, as CSS variables. */
function applyLook(l: ThekrConfig['display']['look']) {
  const key = JSON.stringify(l);
  if (key === lastLook) return;
  lastLook = key;
  const st = document.body.style;
  st.setProperty('--text-font', FONT_STACK[l.textFont] || FONT_STACK.amiri!);
  st.setProperty('--ts', String(l.textScale / 100));
  st.setProperty('--es', String(l.explanationScale / 100));
  st.setProperty('--cs', String(l.clockScale / 100));
  document.documentElement.classList.toggle('big-clock', l.clockScale > 110);
  document.documentElement.classList.toggle('text-titles', !!l.textTitles);
  st.setProperty('--tls', String(l.tilesScale / 100));
  st.setProperty('--ns', String(l.nameScale / 100));
  st.setProperty('--ls', String((l.logoScale || 100) / 100));
  lastFrameKeys = {};
}

// Text sizes depend on the fonts, so fit the centre panel again once they have loaded.
try {
  const fonts = (document as any).fonts;
  if (fonts && fonts.addEventListener) fonts.addEventListener('loadingdone', () => { const m = document.getElementById('mainInner'); if (m) fitText(m); });
  if (fonts && fonts.ready) fonts.ready.then(() => { const m = document.getElementById('mainInner'); if (m) fitText(m); });
} catch (e) { /* older engines: the next card change fits again */ }

let lastLogo = '';
interface LogoTone { lum: number; clear: boolean; mono: boolean }
const toneCache: Record<string, LogoTone | 'loading'> = {};
/** How light a logo is (0 dark … 1 light), counting only its visible pixels. */
function logoTone(src: string): LogoTone | null {
  const key = src.length + src.slice(-48);
  const t = toneCache[key];
  if (t) return t === 'loading' ? null : t;
  toneCache[key] = 'loading';
  const img = new Image();
  img.onload = () => {
    try {
      const cv = document.createElement('canvas');
      cv.width = 64; cv.height = 64;
      const g = cv.getContext('2d')!;
      g.drawImage(img, 0, 0, 64, 64);
      const d = g.getImageData(0, 0, 64, 64).data;
      let w = 0, lum = 0, sat = 0, clearPx = 0;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3]! / 255;
        if (a < 0.1) { clearPx++; continue; }
        const r = d[i]!, gg = d[i + 1]!, b = d[i + 2]!;
        lum += a * (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255;
        sat += a * (Math.max(r, gg, b) - Math.min(r, gg, b)) / 255;
        w += a;
      }
      toneCache[key] = { lum: w ? lum / w : 0.5, clear: clearPx > 64 * 64 * 0.1, mono: w ? sat / w < 0.18 : true };
    } catch (e) { toneCache[key] = { lum: 0.5, clear: false, mono: false }; }
    lastLogo = ''; render();
  };
  img.onerror = () => { toneCache[key] = { lum: 0.5, clear: false, mono: false }; };
  img.src = src;
  return null;
}
/** How light the background behind an element is (0 dark … 1 light). */
function backgroundLum(el: HTMLElement): number {
  for (let e: HTMLElement | null = el; e; e = e.parentElement) {
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(getComputedStyle(e).backgroundColor);
    if (m && (m[4] === undefined || +m[4] > 0.5)) return (0.2126 * +m[1]! + 0.7152 * +m[2]! + 0.0722 * +m[3]!) / 255;
  }
  return 0.5;
}
/** Shows the mosque's logo beside the name, in place of it, or not at all. With two colour
 *  versions it picks the one that stands out on the current background; with one version
 *  that is a single colour on a clear background, it recolours it black or white if needed. */
function applyLogo(logo: string | null | undefined, logo2: string | null | undefined, placement: string | undefined) {
  const box = $('mosque');
  const mode = logo || logo2 ? placement || 'beside' : 'off';
  const bg = mode === 'off' ? 0.5 : backgroundLum(box);
  const options = [logo, logo2].filter((x): x is string => !!x);
  let pick = options[0] || '';
  let filter = '';
  if (options.length) {
    const tones = options.map(logoTone);
    if (tones.every((t) => t)) {
      const score = (t: LogoTone) => Math.abs(t.lum - bg);
      let best = 0;
      tones.forEach((t, i) => { if (score(t!) > score(tones[best]!)) best = i; });
      pick = options[best]!;
      const t = tones[best]!;
      if (score(t) < 0.35 && t.clear && t.mono) filter = bg < 0.5 ? 'brightness(0) invert(1)' : 'brightness(0)';
    }
  }
  const key = mode + ':' + (pick ? pick.length + pick.slice(-32) : '') + ':' + filter;
  if (key === lastLogo) return;
  lastLogo = key;
  const img = $('mosqueLogo') as HTMLImageElement;
  if (pick && mode !== 'off') { if (img.src !== pick) img.src = pick; } else img.removeAttribute('src');
  img.style.filter = filter;
  img.classList.toggle('hidden', mode === 'off');
  box.classList.toggle('logo-beside', mode === 'beside');
  box.classList.toggle('logo-replace', mode === 'replace');
}

/** Shrinks long religious texts step by step until the centre panel no longer overflows. */
function fitText(box: HTMLElement) {
  fixFlexGaps(box);
  if (box.id !== 'mainInner') { fitOnce(box); return; }
  const scr = $('screen');
  scr.classList.remove('tight');
  if (!scr.classList.contains('layout-d')) { fitOnce(box); return; }
  // Big-clock layout: if the text would get too small, make the clock smaller and fit again.
  const cramped = fitOnce(box);
  if (!cramped) return;
  scr.classList.add('tight');
  const all = Array.prototype.slice.call(box.querySelectorAll('*')) as HTMLElement[];
  for (const el of all) { el.style.fontSize = ''; (el.style as any).zoom = ''; }
  fitOnce(box);
}

/** Fits the panel; returns true if it had to go below a comfortable reading size. */
function fitOnce(box: HTMLElement): boolean {
  const main = Array.prototype.slice.call(box.querySelectorAll('.approved-text, .adhan-note-t')) as HTMLElement[];
  const expl = Array.prototype.slice.call(box.querySelectorAll('.fawaid-t')) as HTMLElement[];
  // A centred block that got squeezed spills out without growing the panel's scroll height.
  const stacks = Array.prototype.slice.call(box.querySelectorAll('.center-stack')) as HTMLElement[];
  const over = () => box.scrollHeight > box.clientHeight + 2 || stacks.some((s) => s.scrollHeight > s.clientHeight + 8);
  if (!main.length && !expl.length) return shrinkAll(box, over);
  const size = (t: HTMLElement) => parseFloat(getComputedStyle(t).fontSize) || 40;
  // The explanation gives way first; the text itself shrinks only if still needed.
  for (let i = 0; i < 12 && over(); i++) {
    let moved = false;
    for (const t of expl) { const cur = size(t); if (cur > 22) { t.style.fontSize = Math.round(cur * 0.9) + 'px'; moved = true; } }
    if (!moved) break;
  }
  // Beside a small text card, the large countdown or title gives way before the text does.
  const large = Array.prototype.slice.call(box.querySelector('.mini-wide') ? box.querySelectorAll('.big-count, .khutbah-title') : []) as HTMLElement[];
  for (let i = 0; i < 8 && over(); i++) {
    for (const t of large) { const cur = size(t); if (cur > 64) t.style.fontSize = Math.round(cur * 0.9) + 'px'; }
  }
  for (let i = 0; i < 14 && over(); i++) {
    for (const t of main.concat(expl)) { const cur = size(t); if (cur > 20) t.style.fontSize = Math.round(cur * 0.9) + 'px'; }
  }
  // Keep the text clearly larger than its explanation.
  if (main[0] && expl.length && !box.querySelector('.expl-step')) {
    const cap = Math.round(size(main[0]) / 1.6);
    for (const t of expl) if (size(t) > cap) t.style.fontSize = cap + 'px';
  }
  const zoomed = shrinkAll(box, over);
  const lead = main[0] || expl[0];
  return zoomed || (!!lead && size(lead) < 30);
}

/** Last resort so nothing is ever cut off: scale the whole panel content down a little. */
function shrinkAll(box: HTMLElement, over: () => boolean): boolean {
  const kids = Array.prototype.slice.call(box.children) as HTMLElement[];
  let zoomed = false;
  for (let z = 0.94; z >= 0.6 && over(); z -= 0.06) { zoomed = true; for (const k of kids) (k.style as any).zoom = String(z.toFixed(2)); fixFlexGaps(box); }
  return zoomed;
}

function render() {
  if (demo && Date.now() >= demo.endsAt) { if (tourQueue.length) nextTourStep(); else endDemo(); }
  const t = now();
  if (preview && Date.now() > preview.until) { preview = null; lastFrameKeys = {}; }
  let vc = demo ? demoConfig(config, demo, t) : config;
  if (preview) vc = { ...vc, display: preview.display };
  const snd = config.display.sound;
  $('audioNote').classList.toggle('hidden', !((snd.alertOn || snd.iqamaOn) && audioBlocked()));
  const badge = document.getElementById('demoBadge')!;
  badge.classList.toggle('hidden', !demo && !preview);
  if (preview && !demo) badge.textContent = preview.saved ? 'حُفظ من الجوال' : 'معاينة من الجوال';
  if (demo) badge.textContent = 'وضع التجربة · ' + demoLabel(demo) + ' · ' + Math.max(0, Math.ceil((demo.endsAt - Date.now()) / 1000)) + ' ث · رجوع للإنهاء';
  if (realNow() < __THEKR_BUILT__) { badge.classList.remove('hidden'); badge.textContent = 'ساعة الجهاز غير صحيحة، فأوقات الصلاة قد تكون خاطئة. صل الجهاز بالإنترنت أو اضبط الساعة'; }
  let f: Frame;
  try {
    f = buildFrame({ config: vc, now: t, weather, online: navigator.onLine, previewSample: !!preview });
  } catch (e) {
    $('mainInner').textContent = 'خطأ في الحساب: ' + String((e as Error).message || e);
    return;
  }
  soundsFor(f, t);
  lastFrame = f;
  const themeClass = 'theme-' + f.theme;
  if (document.body.className !== themeClass) document.body.className = themeClass;
  applyLook(vc.display.look);
  applyLogo(config.logo, config.logo2, vc.display.look.logoPlacement);
  const wanted = hasGrid ? f.orientation : 'landscape';
  if (wanted !== orientation) { orientation = wanted; fit(); lastFrameKeys = {}; }
  // Engines without CSS grid (before Chromium 57, some Android boxes) can only draw layout أ.
  const layoutClass = 'layout-' + (hasGrid ? f.layout : 'a');
  const scr = $('screen');
  if (!scr.classList.contains(layoutClass)) {
    scr.className = scr.className.replace(/\blayout-\w+/g, '').trim() + ' ' + layoutClass;
    lastFrameKeys = {};
  }
  if (scr.classList.contains('no-next') !== f.hideNext) gapsDirty = true;
  scr.classList.toggle('no-next', f.hideNext);
  setText('mosqueName', config.mosque.name);
  setText('mosqueSub', config.mosque.subtitle);
  setText('clockHm', f.clock.hm);
  setText('clockMer', f.clock.mer);
  setText('clockSec', config.display.showSeconds ? f.clock.sec : '');
  setText('hijri', f.hijri);
  setText('greg', f.greg);
  setHtml('weather', f.weatherHtml, f.weatherHtml);
  setText('nextLabel', f.next.label);
  setText('nextName', f.next.name);
  setText('nextSub', f.next.sub);
  setText('nextCount', f.next.countdown);
  setHtml('sideNote', f.sideNoteKey, f.sideNoteHtml);
  setHtml('tiles', f.tilesKey, f.tilesHtml);
  setHtml('board', f.boardKey, f.boardHtml);
  $('screen').style.setProperty('--np', f.nextProgress.toFixed(4));
  const six = !config.display.showLastThird;
  $('tiles').classList.toggle('six', six);
  scr.classList.toggle('no-note', !f.sideNoteHtml);
  if (gapsDirty) { gapsDirty = false; fixFlexGaps($('stage')); }
  // Main panel: content changes fade; live countdowns inside update in place.
  const mainKeyBase = f.mainKey.replace(/:\d{10,}$/, '');
  if (lastFrameKeys['h:mainInner'] !== mainKeyBase) setHtml('mainInner', mainKeyBase, f.mainHtml, true);
  else {
    const counts = $('mainInner').querySelectorAll('[data-count]');
    for (let i = 0; i < counts.length; i++) {
      const el = counts[i] as HTMLElement;
      el.textContent = countdown(Number(el.getAttribute('data-count')) - t, config.display.numerals);
    }
    const chipNote = $('mainInner').querySelector('.chip-note');
    if (chipNote && f.state.mode === 'khutbah') chipNote.textContent = 'الإقامة بعد ' + countdown(f.state.countdownTo - t, config.display.numerals);
  }
  $('prayerScreen').classList.toggle('hidden', !f.prayerScreen);
  const urg = vc.urgent && vc.urgent.until > t ? vc.urgent.text : '';
  $('prayerUrgent').classList.toggle('hidden', !(f.prayerScreen && urg));
  if (f.prayerScreen && urg) setText('prayerUrgent', urg);
  if (f.prayerScreen) setText('prayerClock', timeText(t, config.settings.location.utcOffsetMinutes, config.display.clock24, config.display.numerals));
  if (overlayOpen) renderOverlay();
}

/* ---------------- sounds on state changes ---------------- */
let prevMode: string | null = null;
let prevUrgent = '';
let prevSoonKey = '';
function soundsFor(f: Frame, t: number) {
  const mode = f.state.mode;
  const s = (demo ? demoConfig(config, demo, t) : config).display.sound;
  const uc = demo ? demoConfig(config, demo, t) : config;
  const urgent = uc.urgent && uc.urgent.until > t ? uc.urgent.text : '';
  const alert = () => { if (s.alertOn) playSound('alert', s.alertVolume); };
  if (prevMode !== null) {
    const iqamaNow = (mode === 'iqama' || mode === 'prayer') && prevMode !== 'iqama' && prevMode !== 'prayer';
    if (iqamaNow && s.iqamaOn) playSound('iqama', s.iqamaVolume, s.iqamaTone);
    else if (mode === 'adhan' && prevMode !== 'adhan' && s.triggers.adhan) alert();
    else if (urgent && urgent !== prevUrgent && s.triggers.urgent) alert();
    else if (mode === 'iqamaCountdown' && s.triggers.iqamaSoon && f.state.countdownTo - t <= 60000) {
      const k = String(f.state.countdownTo);
      if (prevSoonKey !== k) { prevSoonKey = k; alert(); }
    }
  }
  prevMode = mode;
  prevUrgent = urgent;
}

/** Called when a new config arrives: a newly added announcement can play the alert. */
function announcementSound(oldC: ThekrConfig, newC: ThekrConfig) {
  const s = newC.display.sound;
  if (!s.alertOn || !s.triggers.announcement) return;
  const old = new Set(oldC.announcements.map((a) => a.id));
  if (newC.announcements.some((a) => a.enabled && !old.has(a.id))) playSound('alert', s.alertVolume);
}

let drawnAt = -Infinity;
let drawError = '';
function loop() {
  // One failed drawing must never stop the clock.
  try { render(); drawnAt = performance.now(); drawError = ''; } catch (e) {
    const what = String((e as Error).message || e);
    if (what !== drawError) addEvent(health, { at: Date.now(), type: 'drawError', detail: what });
    drawError = what;
  }
  const t = Date.now();
  setTimeout(loop, 1000 - (t % 1000) + 5);
}

let orientation = 'landscape';
/** Scales the 1920×1080 stage to the window. On a TV mounted upright the stage is
 *  1080×1920 and turned a quarter turn, so it reads upright on the wall. */
function fit() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const stage = $('stage');
  const upright = orientation !== 'landscape';
  stage.classList.toggle('portrait', upright);
  const s = Math.min(W / 1920, H / 1080);
  const ox = Math.max(0, (W - 1920 * s) / 2);
  const oy = Math.max(0, (H - 1080 * s) / 2);
  if (!upright) {
    stage.style.transform = s === 1 ? '' : 'scale(' + s + ')';
    stage.style.left = ox + 'px';
    stage.style.top = oy + 'px';
    return;
  }
  if ((window as any).__thekrLaptop) {
    // Laptop copy: nobody turns the laptop, so show the upright picture upright.
    const p = Math.min(W / 1080, H / 1920);
    stage.style.left = (W - 1080 * p) / 2 + 'px';
    stage.style.top = (H - 1920 * p) / 2 + 'px';
    stage.style.transform = 'scale(' + p + ')';
    return;
  }
  stage.style.left = '0px';
  stage.style.top = '0px';
  // portrait-right: the TV's top edge is turned to the right, so the picture turns a quarter turn clockwise.
  stage.style.transform = orientation === 'portrait-right'
    ? 'translate(' + (ox + 1920 * s) + 'px,' + oy + 'px) rotate(90deg) scale(' + s + ')'
    : 'translate(' + ox + 'px,' + (oy + 1080 * s) + 'px) rotate(-90deg) scale(' + s + ')';
}

/* ---------------- toast ---------------- */
let toastTimer: any = null;
function toast(text: string) {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 4000);
}

/* ---------------- remote control overlay ---------------- */
let overlayOpen = false;
let overlayPage: 'menu' | 'diag' = 'menu';
let sel = 0;
let confirmIdx = -1;

interface Item { label: string; detail?: string; enabled: boolean; confirm?: boolean; run: () => void }

function todayIso() { return isoDate(localEpochDay(now(), config.settings.location.utcOffsetMinutes)); }

function menuItems(): Item[] {
  const st = lastFrame ? lastFrame.state : null;
  const n = config.display.numerals;
  const dm = devModeStatus(config.system.devModeRenewedAt, now());
  const items: Item[] = [];
  const inPrayerWindow = st && st.prayer && (st.mode === 'adhan' || st.mode === 'iqamaCountdown' || st.mode === 'khutbah');
  items.push({
    label: 'بدء الإقامة الآن', detail: inPrayerWindow ? '' : 'يعمل بين الأذان والإقامة', enabled: !!inPrayerWindow, confirm: true,
    run: () => st && st.prayer && doOp({ op: 'override.add', override: { kind: 'startIqamaNow', date: isoDate(st.today.epochDay), prayer: st.prayer, at: now() } }, 'بدأت الإقامة'),
  });
  if (st) {
    const tg = delayTarget(st, config.settings.location.utcOffsetMinutes);
    items.push({
      label: 'تأخير الإقامة ٥ دقائق', detail: 'إقامة ' + PRAYER_NAMES_AR[tg.prayer] + ' لهذا اليوم فقط', enabled: true, confirm: true,
      run: () => doOp({ op: 'override.add', override: iqamaDelay(config, tg.epochDay, tg.prayer, 5) }, 'أُخّرت إقامة ' + PRAYER_NAMES_AR[tg.prayer] + ' ٥ دقائق'),
    });
  }
  const inPrayer = st && st.prayer && (st.mode === 'iqama' || st.mode === 'prayer');
  items.push({
    label: 'إنهاء شاشة الصلاة', detail: inPrayer ? '' : 'يعمل أثناء الصلاة', enabled: !!inPrayer, confirm: true,
    run: () => st && st.prayer && doOp({ op: 'override.add', override: { kind: 'endPrayerNow', date: isoDate(st.today.epochDay), prayer: st.prayer, at: now() } }, 'انتهت شاشة الصلاة'),
  });
  if (!isAndroid) items.push({
    label: 'جدّدت وضع المطوّر اليوم',
    detail: dm.known ? 'المتبقي ' + daysText(Math.max(0, Math.floor((dm.msLeft || 0) / 86400000)), n) : 'لم يُسجَّل بعد',
    enabled: true, confirm: true,
    run: () => doOp({ op: 'devMode.renewed', at: now() }, 'سُجّل التجديد. التذكير قبل الانتهاء بأسبوع'),
  });
  const themes: (typeof config.display.theme)[] = ['auto', ...THEME_IDS];
  const cur = themes.indexOf(config.display.theme);
  const nextTheme = themes[(cur + 1) % themes.length]!;
  const themeName = (t: string) => (t === 'auto' ? THEME_NAMES_AR[config.display.dayTheme] + ' نهارًا، ' + THEME_NAMES_AR[config.display.nightTheme] + ' ليلًا' : THEME_NAMES_AR[t as keyof typeof THEME_NAMES_AR]);
  items.push({ label: 'المظهر', detail: themeName(config.display.theme), enabled: true, run: () => doOp({ op: 'display', display: { ...config.display, theme: nextTheme } }, 'المظهر: ' + themeName(nextTheme)) });
  if (isAndroid && androidService.autoStartNeedsPermission()) items.push({ label: 'فتح ذكر عند تشغيل الجهاز', detail: 'يحتاج إذن الظهور فوق التطبيقات', enabled: true, run: () => androidService.openAutoStartSettings() });
  items.push({
    label: 'إعادة تعيين رمز الجوال', detail: config.system.pinHash ? 'أول جوال يتصل يضع رمزًا جديدًا' : 'لم يُضبط رمز بعد', enabled: connState === 'ok', confirm: true,
    run: () => api('/api/app/reset-pin', {}).then(() => toast('أُلغي الرمز. أول جوال يتصل يضع رمزًا جديدًا'), (e) => toast('تعذّر: ' + e.message)),
  });
  items.push({
    label: 'رابط جديد للجوال', detail: 'يُخرج كل الجوالات المتصلة', enabled: connState === 'ok', confirm: true,
    run: () => api('/api/app/new-link', {}).then((j) => { if (conn) conn.url = j.url || conn.url; toast('أُنشئ رابط جديد'); }, (e) => toast('تعذّر: ' + e.message)),
  });
  items.push({ label: demo ? 'إنهاء وضع التجربة' : 'جولة تجريبية على كل الحالات', detail: demo ? '' : 'نحو ٣ دقائق، لا يغيّر الإعدادات', enabled: true, run: () => (demo ? endDemo() : runDemo('tour')) });
  if (isAndroid) items.push(updateItem());
  items.push({ label: 'التشخيص والموثوقية', enabled: true, run: () => { overlayPage = 'diag'; renderOverlay(); } });
  items.push({ label: 'إغلاق', enabled: true, run: closeOverlay });
  return items;
}

/** One menu line for online updates: what can be done now, else a new check. */
function updateItem(): Item {
  const u = androidService.updateStatus();
  if (u.busy) return { label: 'تحديث ذكر', detail: 'جارٍ الفحص أو التنزيل', enabled: false, run: () => undefined };
  if (u.next) return { label: 'بدء التحديث ' + u.next + ' الآن', detail: 'يبدأ وحده في وقت هادئ', enabled: true, confirm: true, run: startUpdate };
  if (u.app) return { label: 'تثبيت التطبيق الجديد ' + u.app, detail: 'اضغط "تثبيت" إذا سألك الجهاز', enabled: true, confirm: true, run: () => { androidService.installApp(); toast('جارٍ التنزيل. سيسألك الجهاز عن التثبيت'); } };
  const off = config.settings.location.utcOffsetMinutes;
  const when = u.checked ? 'آخر فحص ' + new Date(u.checked + off * 60000).toISOString().slice(0, 10) + ' ' + timeText(u.checked, off, config.display.clock24, config.display.numerals) : 'لم يُفحص بعد';
  return { label: 'البحث عن تحديث', detail: u.version + ' · ' + (u.error ? 'تعذّر آخر فحص' : when), enabled: true, run: () => { androidService.checkUpdate(); toast('جارٍ البحث عن تحديث. افتح القائمة بعد قليل لترى النتيجة'); } };
}
function updateText() {
  const u = androidService.updateStatus();
  return [u.checked ? 'آخر فحص ' + new Date(u.checked).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'لم يُفحص بعد', u.next ? 'ينتظر ' + u.next : '', u.failed ? 'تراجع عن تحديث لم يعمل' : '', u.error].filter(Boolean).join(' · ');
}
function startUpdate() { healthTick(); androidService.startUpdate(); }

let workingSince = 0;
/** Every 15 s on Android: confirms that this copy works, and starts a waiting update when it is quiet. */
function updateTick() {
  // The screen draws and the phone panel's service answers.
  if (!lastFrame || performance.now() - drawnAt > 5000 || connState !== 'ok') { workingSince = 0; return; }
  if (!workingSince) { workingSince = performance.now(); return; }
  if (performance.now() - workingSince < 40000) return;
  const u = androidService.updateStatus();
  if (u.trial) { forgetBefore(storage); androidService.working(); return; }
  if (!u.next) return;
  const st = lastFrame.state;
  const t = realNow();
  const hour = new Date(t + config.settings.location.utcOffsetMinutes * 60000).getUTCHours();
  const inUse = overlayOpen || !!demo || !!preview || !!(config.urgent && config.urgent.until > t);
  if (goodMoment({ hour, normalScreen: st.mode === 'normal', inUse, msToNext: st.countdownTo - t }, Date.now() - (u.nextSince || Date.now()))) startUpdate();
}

let lastQr = { text: '', svg: '' };
/** Empty when it can't be drawn: the menu still shows the link itself. */
function qrSvg(text: string) {
  if (lastQr.text === text) return lastQr.svg;
  try {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    lastQr = { text, svg: q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }) };
    return lastQr.svg;
  } catch (e) { return ''; }
}

function fmtDur(ms: number) {
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440); const h = Math.floor((m % 1440) / 60); const mm = m % 60;
  return (d ? d + 'd ' : '') + h + 'h ' + mm + 'm';
}

function diagHtml() {
  const t = now();
  const h = healthSummary(health, Date.now());
  const dm = devModeStatus(config.system.devModeRenewedAt, t);
  const off = config.settings.location.utcOffsetMinutes;
  const row = (k: string, v: string) => '<tr><td>' + esc(k) + '</td><td>' + v + '</td></tr>';
  const ev = h.recent.slice(-8).reverse().map((e) => esc(new Date(e.at).toISOString().slice(5, 16).replace('T', ' ') + ' UTC  ' + e.type + (e.detail ? ' · ' + e.detail : ''))).join('<br>');
  return '<div class="ov-title">التشخيص والموثوقية</div><div class="ov-diag"><table>' +
    row('الإصدار', esc(__THEKR_VERSION__) + (isWebOS ? ' · webOS' : isAndroid ? ' · Android' : ' · معاينة')) +
    row('الخدمة الخلفية', connState === 'ok' ? 'تعمل' + (conn && conn.node ? (isAndroid ? ' · ' : ' · Node ') + esc(conn.node) : '') : esc(connState + ' ' + connError)) +
    row('حفظ الإعدادات', h.storageOk ? 'يعمل · نسخة ' + config.rev : 'لا يعمل') +
    row('تشغيلات التطبيق', String(h.launches) + ' · منذ ' + esc(new Date(h.firstLaunch).toISOString().slice(0, 10))) +
    row('يعمل منذ', fmtDur(h.runningForMs) + ' · أطول تشغيل ' + fmtDur(h.longestRunMs)) +
    row('انقطاعات', h.gaps + ' · أطولها ' + fmtDur(h.longestGapMs)) +
    row('انقطاع الخدمة / الشبكة', h.serviceLost + ' / ' + h.offlineCount) +
    row('قفزات الساعة', String(h.clockJumps) + (config.system.clockOffsetMs ? ' · تصحيح ' + Math.round(config.system.clockOffsetMs / 1000) + ' ث' : '')) +
    row('الصوت', 'التنبيه ' + (config.display.sound.alertOn ? config.display.sound.alertVolume + '%' : 'متوقف') + ' · الإقامة ' + (config.display.sound.iqamaOn ? config.display.sound.iqamaVolume + '%' : 'متوقف') + ' · ' + esc(audioState())) +
    row('الطقس', config.display.weather.enabled ? h.weatherOk + ' نجاح / ' + h.weatherFail + ' فشل · Open-Meteo' : 'متوقف') +
    (isAndroid ? row('التحديثات', esc(updateText())) : '') +
    (isAndroid ? '' : row('وضع المطوّر', dm.known ? 'ينتهي ' + esc(timeText(dm.expiresAt!, off, true, 'latin')) + ' ' + esc(new Date(dm.expiresAt! + off * 60000).toISOString().slice(0, 10)) : 'لم يُسجَّل تاريخ التجديد')) +
    '</table><div class="ov-small" style="margin-top:12px">' + (ev || '') + '</div></div>' +
    '<div class="ov-small">اضغط رجوع للعودة</div>';
}

function renderOverlay() {
  const el = $('overlay');
  const url = conn && conn.url;
  const side = '<div class="ov-side"><div class="ov-qr">' + (url ? qrSvg(url) : '') + '</div>' +
    (url ? '<div class="ov-url">' + esc(url) + '</div>' : '<div class="ov-hint">' + (connState === 'ok' ? 'التلفاز غير متصل بالشبكة' : 'الخدمة غير متصلة بعد') + '</div>') +
    '<div class="ov-hint">امسح الرمز بكاميرا الجوال وهو على نفس شبكة المسجد. ' + (config.system.pinHash ? 'أدخل الرمز السري.' : 'أول جوال يضع الرمز السري.') + '</div></div>';
  let mainHtml = '';
  let long = false;
  if (overlayPage === 'diag') mainHtml = diagHtml();
  else {
    const items = menuItems();
    if (sel >= items.length) sel = items.length - 1;
    long = items.length > 9;
    mainHtml = '<div class="ov-title">إعدادات سريعة</div>' + items.map((it, i) =>
      '<div class="ov-item' + (i === sel ? ' sel' : '') + (it.enabled ? '' : ' off') + '"><span>' + esc(confirmIdx === i ? 'اضغط OK مرة أخرى للتأكيد' : it.label) + '</span>' +
      (it.detail ? '<span class="d">' + esc(it.detail) + '</span>' : '') + '</div>').join('') +
      '<div class="ov-small">الأسهم للتنقل · OK للاختيار · رجوع للإغلاق</div>';
  }
  const html = '<div class="ov">' + side + '<div class="ov-main' + (long ? ' long' : '') + '">' + mainHtml + '</div></div>';
  if (lastFrameKeys['overlay'] !== html) { lastFrameKeys['overlay'] = html; el.innerHTML = html; fixFlexGaps(el); }
}

function openOverlay() { overlayOpen = true; overlayPage = 'menu'; confirmIdx = -1; sel = Math.max(0, menuItems().findIndex((i) => i.enabled)); $('overlay').classList.remove('hidden'); renderOverlay(); }
function closeOverlay() { overlayOpen = false; $('overlay').classList.add('hidden'); }

/** Back on the remote. Returns false when there was nothing to close (the Android app then offers to leave). */
function goBack(): boolean {
  if (overlayOpen) { if (overlayPage === 'diag') { overlayPage = 'menu'; renderOverlay(); } else closeOverlay(); return true; }
  if (demo) { endDemo(); return true; }
  return false;
}

document.addEventListener('keydown', (e) => {
  unlockAudio();
  const k = e.keyCode;
  const BACK = k === 461 || k === 27 || k === 8;
  const OK = k === 13;
  if (BACK && goBack()) { e.preventDefault(); return; }
  if (!overlayOpen) {
    if (OK || k === 38 || k === 40) { openOverlay(); e.preventDefault(); }
    return;
  }
  e.preventDefault();
  if (overlayPage !== 'menu') return;
  const items = menuItems();
  if (k === 38) { sel = (sel + items.length - 1) % items.length; confirmIdx = -1; }
  if (k === 40) { sel = (sel + 1) % items.length; confirmIdx = -1; }
  if (OK) {
    const it = items[sel];
    if (it && it.enabled) {
      if (it.confirm && confirmIdx !== sel) confirmIdx = sel;
      else { confirmIdx = -1; it.run(); if (it.label !== 'التشخيص والموثوقية' && it.label !== 'إغلاق') closeOverlay(); }
    }
  }
  renderOverlay();
});

/* ---------------- background tasks ---------------- */
function healthTick() {
  tickHealth(health, Date.now(), mono, performance.now());
  saveHealth(storage, health);
}
function reportHealth() {
  if (connState !== 'ok') return;
  const h = healthSummary(health, Date.now());
  api('/api/app/health', { ...h, version: __THEKR_VERSION__, webOS: isWebOS, rev: config.rev, screen: window.innerWidth + 'x' + window.innerHeight }).catch(() => undefined);
}

function boot() {
  fit();
  window.addEventListener('resize', fit);
  if (!storage) addEvent(health, { at: Date.now(), type: 'storageError', detail: 'localStorage unavailable' });
  unlockAudio();
  loop();
  connect();
  refreshWeather();
  setInterval(refreshWeather, 30 * 60 * 1000);
  setInterval(healthTick, 10000);
  if (isAndroid) setInterval(updateTick, 15000);
  setInterval(reportHealth, 60000);
  setTimeout(reportHealth, 5000);
  // Keep the screen on: webOS may show a screensaver for idle apps.
  document.addEventListener('webOSRelaunch', () => { addEvent(health, { at: Date.now(), type: 'relaunch' }); });
  document.addEventListener('visibilitychange', () => addEvent(health, { at: Date.now(), type: document.hidden ? 'hidden' : 'visible' }));
  if (params.get('overlay') === '1') openOverlay();
  if (params.get('overlay') === 'diag') { openOverlay(); overlayPage = 'diag'; renderOverlay(); }
}

// Exposed for automated screenshot tests in a desktop browser.
(window as any).__thekr = { back: goBack, soundLog, unlockAudio, runDemo: (s: DemoScenario) => runDemo(s, {}), get demo() { return demo; }, setNowOffset: (ms: number) => { config.system.clockOffsetMs = ms; lastFrameKeys = {}; render(); }, render, get config() { return config; }, set config(c: ThekrConfig) { saveConfig(c); render(); } };
void PRAYER_IDS; void publicConfig; void digits; void todayIso;

document.addEventListener('DOMContentLoaded', boot);
