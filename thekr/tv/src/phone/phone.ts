// Thekr phone control panel. Served by the TV on the mosque Wi-Fi; works in any
// phone browser (iPhone and Android), no app to install. Every change is checked
// again by the TV before it reaches the screen.

import {
  IQAMA_TONES, IQAMA_TONE_NAMES_AR, allContent, backupConfig, defaultLook, iqamaDelay, TEXT_FONTS, TEXT_FONT_NAMES_AR, LAYOUTS, LAYOUT_NAMES_AR, PORTRAIT_LAYOUTS, DAY_CARD_IDS, DAY_CARD_NAMES_AR, defaultDayReminders, buildDaySchedule, CATEGORY_NAMES_AR, OCCASION_NAMES_AR, OCCASIONS, CONTENT_CATEGORIES, TAFSIR_CHOICES, TAFSIR_NAMES_AR, computeState, HIJRI_MONTHS_AR, devModeStatus, isoDate, localEpochDay, PRAYER_IDS, PRAYER_NAMES_AR,
  THEME_IDS, THEME_NAMES_AR, validateSettings,
  type Announcement, type ConfigOp, type Lesson, type ContentCategory, type ContentItem, type TextFont, type ContentKind, type Occasion, type DisplayConfig, type PrayerId, type LayoutId, type LookConfig, type DayCardId, type IqamaTone,
  type Settings, type ThekrConfig,
} from '../../../core/src/index.js';
import { countdown, daysText, digits, esc, gregText, hijriText, localParts, timeText } from '../shared/format.js';

declare const __THEKR_VERSION__: string;

/* ---------------- state ---------------- */
const LS = {
  get(k: string) { try { return localStorage.getItem('thekr.' + k); } catch (e) { return null; } },
  set(k: string, v: string | null) { try { if (v === null) localStorage.removeItem('thekr.' + k); else localStorage.setItem('thekr.' + k, v); } catch (e) { /* private mode */ } },
};
const urlT = new URLSearchParams(location.search).get('t');
if (urlT) { if (urlT !== LS.get('pair')) LS.set('session', null); LS.set('pair', urlT); }
const pair = LS.get('pair');
let session = LS.get('session');

type Tab = 'today' | 'ann' | 'content' | 'prayer' | 'more';
const S = {
  tab: (LS.get('tab') as Tab) || 'today',
  config: null as ThekrConfig | null,
  status: null as any,
  online: false,
  serverSkewMs: 0,
  sheet: null as null | { kind: string; data?: any },
  loginError: '',
  pinSet: true,
  helloError: '',
};

const $app = () => document.getElementById('app')!;
function toast(text: string, err = false) {
  const el = document.getElementById('toast')!;
  el.textContent = text;
  el.className = 'toast' + (err ? ' err' : '');
  clearTimeout((toast as any).t);
  (toast as any).t = setTimeout(() => el.classList.add('hidden'), 3500);
}

/* ---------------- API ---------------- */
async function call(path: string, body?: unknown): Promise<any> {
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(session ? { 'X-Thekr-Session': session } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  let j: any = null;
  try { j = await r.json(); } catch (e) { j = { ok: false, error: 'HTTP ' + r.status }; }
  if (r.status === 401 && j && j.error === 'login') { session = null; LS.set('session', null); route(); throw new Error('login'); }
  if (!r.ok || !j.ok) {
    const msg = (j && j.errors && j.errors.map((e: any) => fieldName(e.path) + e.message).join(' · ')) || serverError(j && j.error) || 'تعذّر الاتصال بالشاشة (' + r.status + ')';
    const e = new Error(msg) as Error & { data?: any };
    e.data = j;
    throw e;
  }
  return j;
}

/** Arabic label for a settings path, e.g. "prayers.fajr.prayerMinutes" → "الفجر · مدة الصلاة: ". */
const FIELD_AR: Record<string, string> = {
  correctionMinutes: 'تصحيح الأذان', adhanScreenMinutes: 'شاشة الأذان', prayerMinutes: 'مدة الصلاة', adhkarMinutes: 'أذكار بعد الصلاة',
  minutes: 'دقائق الإقامة', time: 'الوقت', khutbahMinutes: 'مدة الخطبة', ishaExtraMinutes: 'زيادة العشاء', hijriOffsetDays: 'تعديل الهجري',
  sunriseCorrectionMinutes: 'تصحيح الشروق', iqamaCueMinutes: 'تنبيه الإقامة', latitude: 'خط العرض', longitude: 'خط الطول',
  title: 'العنوان', text: 'النص', source: 'المصدر', grading: 'الدرجة', startDate: 'تاريخ البداية', endDate: 'تاريخ النهاية',
  rotateSeconds: 'مدة البطاقة', at: 'التاريخ', until: 'المدة', offsetMs: 'الساعة',
};
function fieldName(path: string | undefined): string {
  if (!path) return '';
  const parts = path.split('.');
  const out: string[] = [];
  for (const p of parts) {
    if ((PRAYER_IDS as readonly string[]).includes(p)) out.push(PRAYER_NAMES_AR[p as PrayerId]);
    else if (p === 'jumuah') out.push('الجمعة');
    else if (p === 'ramadan') out.push('رمضان');
    else if (FIELD_AR[p]) out.push(FIELD_AR[p]!);
  }
  return out.length ? out.join(' · ') + ': ' : '';
}
function serverError(code: string | undefined): string {
  const m: Record<string, string> = {
    'pin format': 'الرمز من ٤ إلى ٨ أرقام', 'wrong pin': 'الرمز غير صحيح', locked: 'اللوحة مقفلة مؤقتًا، حاول بعد دقائق',
    'bad json': 'تعذّر قراءة الطلب', 'too large': 'النص طويل جدًا', 'bad link': 'الرابط غير صالح، امسح الرمز من الشاشة',
    'not found': 'غير موجود', 'pin already set': 'وُضع رمز من جوال آخر', 'no pin yet': 'لم يُضبط رمز بعد',
  };
  return code ? m[code] || code : '';
}

async function op(o: ConfigOp, okText = 'تم الحفظ') {
  try {
    const j = await call('/api/op', { op: o });
    S.config = j.config;
    toast(okText);
    if (!(S.sheet && S.sheet.kind === 'viewContent' && (o.op === 'content.show' || o.op === 'content.pin'))) S.sheet = null;
    render();
    return true;
  } catch (e) {
    if ((e as Error).message !== 'login') toast('لم يُحفظ: ' + (e as Error).message, true);
    return false;
  }
}

/* ---------------- time ---------------- */
const tvNow = () => Date.now() + S.serverSkewMs + (S.config ? S.config.system.clockOffsetMs : 0);
async function measureSkew() {
  try {
    const t0 = Date.now();
    const j = await call('/api/time');
    const t1 = Date.now();
    S.serverSkewMs = j.now + (t1 - t0) / 2 - t1; // TV system clock minus phone clock
  } catch (e) { /* ignore */ }
}

/* ---------------- live updates ---------------- */
let es: EventSource | null = null;
function openEvents() {
  if (!session || typeof EventSource === 'undefined') return;
  if (es) es.close();
  es = new EventSource('/api/events?s=' + encodeURIComponent(session));
  es.onopen = () => { S.online = true; renderHeaderOnly(); };
  es.onmessage = (e) => {
    let ev: any; try { ev = JSON.parse(e.data); } catch (x) { return; }
    if (ev.type === 'config' && ev.config) { S.config = ev.config; if (!S.sheet) render(); }
    if (ev.type === 'logout') { session = null; LS.set('session', null); route(); }
  };
  es.onerror = () => { S.online = false; renderHeaderOnly(); };
}

async function loadAll() {
  try {
    const j = await call('/api/config');
    S.config = j.config; S.status = j.status; S.online = true;
  } catch (e) { S.online = false; }
}

/* ---------------- helpers ---------------- */
const N = () => (S.config ? S.config.display.numerals : 'arabic');
const OFF = () => (S.config ? S.config.settings.location.utcOffsetMinutes : 180);
const tt = (ms: number) => timeText(ms, OFF(), S.config ? S.config.display.clock24 : false, N());
const todayIso = () => isoDate(localEpochDay(tvNow(), OFF()));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const icon = (d: string, color = 'currentColor') => '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const ICON = {
  today: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  ann: '<path d="M4 10v4h3l6 4V6L7 10H4z"/><path d="M17 9a4 4 0 010 6"/>',
  content: '<path d="M5 4h10l4 4v12H5z"/><path d="M9 12h6M9 16h6"/>',
  prayer: '<path d="M12 3c-3 3-5 5-5 9h10c0-4-2-6-5-9z"/><path d="M5 21h14M7 12v9M17 12v9"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  play: '<path d="M6 4l13 8-13 8V4z"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  alert: '<path d="M12 3l9 16H3L12 3z"/><path d="M12 10v4M12 17v.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
function markField(id: string, bad: boolean) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.toggle('bad', bad);
  if (bad) { el.focus(); el.scrollIntoView({ block: 'center' }); }
}
function val(id: string): string { const el = document.getElementById(id) as HTMLInputElement | null; return el ? el.value : ''; }
function checked(id: string): boolean { const el = document.getElementById(id) as HTMLInputElement | null; return !!(el && el.checked); }
function intVal(id: string): number { return parseInt(val(id), 10); }

/* ---------------- login ---------------- */
async function hello() {
  if (!pair) { S.helloError = 'nolink'; return; }
  try {
    const j = await call('/api/hello?t=' + encodeURIComponent(pair));
    S.pinSet = j.pinSet;
    S.helloError = '';
  } catch (e) {
    S.helloError = (e as any).data && (e as any).data.error === 'bad link' ? 'badlink' : 'offline';
  }
}

function renderLogin() {
  if (S.helloError === 'nolink' || S.helloError === 'badlink') {
    $app().innerHTML = '<div class="center"><div class="card"><h2>' + (S.helloError === 'badlink' ? 'الرابط غير صالح' : 'افتح اللوحة من رمز الشاشة') + '</h2>' +
      '<p>' + (S.helloError === 'badlink' ? 'تم تغيير رابط الربط من الشاشة. ' : '') + 'اضغط زر OK في جهاز التحكم، ثم امسح الرمز الظاهر على الشاشة بكاميرا الجوال وهو على نفس شبكة المسجد.</p></div></div>';
    return;
  }
  if (S.helloError === 'offline') {
    $app().innerHTML = '<div class="center"><div class="card warn"><h2>لا يمكن الوصول إلى الشاشة</h2><p>تأكد أن الجوال على شبكة المسجد نفسها وأن تطبيق ذكر يعمل على التلفاز.</p><button class="btn primary" data-a="retry">إعادة المحاولة</button></div></div>';
    return;
  }
  const setup = !S.pinSet;
  $app().innerHTML = '<div class="center"><div class="card">' +
    '<h1>' + (setup ? 'ضع رمزًا سريًا للوحة' : 'أدخل الرمز السري') + '</h1>' +
    '<p>' + (setup ? 'أنت أول من يتصل بهذه الشاشة. اختر رمزًا من ٤ إلى ٨ أرقام؛ سيُطلب من كل جوال آخر. يمكن إلغاؤه من الشاشة بجهاز التحكم.' : 'الرمز الذي وضعه المسؤول. بعد ٥ محاولات خاطئة تُقفل اللوحة ٥ دقائق.') + '</p>' +
    '<input id="pin1" class="pinbox" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" aria-label="الرمز">' +
    (setup ? '<input id="pin2" class="pinbox" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" aria-label="أعد كتابة الرمز" placeholder="أعد الرمز">' : '') +
    (S.loginError ? '<div class="err-text">' + esc(S.loginError) + '</div>' : '') +
    '<button class="btn primary" data-a="' + (setup ? 'pinSetup' : 'pinLogin') + '">' + (setup ? 'حفظ الرمز والدخول' : 'دخول') + '</button></div></div>';
  const i = document.getElementById('pin1') as HTMLInputElement; if (i) i.focus();
}

async function doLogin(setup: boolean) {
  const p1 = val('pin1');
  if (!/^[0-9]{4,8}$/.test(p1)) { S.loginError = 'الرمز من ٤ إلى ٨ أرقام'; renderLogin(); return; }
  if (setup && p1 !== val('pin2')) { S.loginError = 'الرمزان غير متطابقين'; renderLogin(); return; }
  try {
    const j = await call(setup ? '/api/pin/setup' : '/api/pin/login', { t: pair, pin: p1 });
    session = j.session; LS.set('session', session); S.loginError = '';
    await start();
  } catch (e) {
    const d = (e as any).data || {};
    S.loginError = d.error === 'wrong pin' ? 'الرمز غير صحيح' : d.error === 'locked' ? 'اللوحة مقفلة مؤقتًا، حاول بعد ' + Math.ceil((d.lockedMs || 0) / 60000) + ' دقائق' : d.error === 'pin already set' ? 'وُضع رمز للتو من جوال آخر' : (e as Error).message;
    if (d.error === 'pin already set') S.pinSet = true;
    renderLogin();
  }
}

/* ---------------- shell ---------------- */
function header(title: string, kicker?: string) {
  const c = S.config!;
  const skew = Math.abs(S.serverSkewMs + c.system.clockOffsetMs);
  return '<header class="top"><div class="top-row"><div><div class="kicker">' + esc(kicker || 'لوحة التحكم') + '</div><h1>' + esc(title) + '</h1></div>' +
    '<span id="pill" class="pill ' + (S.online ? 'ok' : 'down') + '"><i></i>' + (S.online ? 'متصل بالشاشة' : 'غير متصل') + '</span></div>' +
    '<div class="meta" id="meta">وقت الشاشة <span class="num">' + tt(tvNow()) + '</span> · ' + (skew < 60000 ? 'مطابق لجوالك' : 'يختلف عن جوالك') + '</div></header>';
}

function renderHeaderOnly() {
  const p = document.getElementById('pill');
  if (p) { p.className = 'pill ' + (S.online ? 'ok' : 'down'); p.innerHTML = '<i></i>' + (S.online ? 'متصل بالشاشة' : 'غير متصل'); }
}

function nav() {
  const tabs: [Tab, string, string][] = [['today', 'اليوم', ICON.today], ['ann', 'الإعلانات', ICON.ann], ['content', 'المكتبة', ICON.content], ['prayer', 'الصلاة', ICON.prayer], ['more', 'المزيد', ICON.more]];
  return '<nav class="tabs" aria-label="التنقل">' + tabs.map(([id, name, ic]) => '<button data-tab="' + id + '"' + (S.tab === id ? ' aria-current="page"' : '') + '>' + icon(ic) + name + '</button>').join('') + '</nav>';
}

function render() {
  if (!session) { renderLogin(); return; }
  if (!S.config) { $app().innerHTML = '<div class="center"><div class="card warn"><h2>جارٍ الاتصال بالشاشة…</h2><p>إذا طال الانتظار فتأكد أن الجوال على شبكة المسجد.</p><button class="btn primary" data-a="retry">إعادة المحاولة</button></div></div>'; return; }
  const scrollY = window.scrollY;
  // Keep what was typed in an open form when the page redraws (e.g. after
  // switching to another app to copy a text and coming back).
  const kept = S.sheet ? saveForm() : null;
  // Unsaved display and logo choices (being previewed on the TV) must survive a redraw,
  // e.g. when a new config or a layout change arrives while the manager is still choosing.
  const look = lookDirty && S.tab === 'more' ? saveLookFields() : null;
  let body = '';
  if (S.tab === 'today') body = tabToday();
  else if (S.tab === 'ann') body = tabAnn();
  else if (S.tab === 'content') body = tabContent();
  else if (S.tab === 'prayer') body = tabPrayer();
  else body = tabMore();
  $app().innerHTML = body + nav() + (S.sheet ? renderSheet() : '');
  if (kept) restoreForm(kept);
  if (look) restoreLookFields(look);
  window.scrollTo(0, scrollY);
}

let lookDirty = false;
function lookFields(): HTMLInputElement[] {
  return Array.prototype.slice.call(document.querySelectorAll('[id^="lk_"], input[name=lk_font], #d_rot'));
}
function saveLookFields(): { id: string; val: string; on: boolean }[] {
  return lookFields().map((el) => ({ id: el.id || el.name + ':' + el.value, val: el.value, on: !!el.checked }));
}
function restoreLookFields(snap: { id: string; val: string; on: boolean }[]) {
  for (const el of lookFields()) {
    const s = snap.find((x) => x.id === (el.id || el.name + ':' + el.value));
    if (!s) continue;
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = s.on;
    else el.value = s.val;
    const pct = el.getAttribute('data-pct');
    if (pct) { const o = document.getElementById(pct); if (o) o.textContent = digits(el.value, N()) + '٪'; }
  }
}

type FormSnap = { key: string; val: string; on: boolean }[];
function formFields(): (HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)[] {
  return Array.prototype.slice.call(document.querySelectorAll('.sheet input, .sheet textarea, .sheet select'));
}
function fieldKey(el: Element, i: number) { return (el.id || (el.className + ':' + (el as HTMLInputElement).value)) + '#' + (el.id ? 0 : i); }
function saveForm(): FormSnap | null {
  const f = formFields();
  if (!f.length) return null;
  return f.map((el, i) => ({ key: fieldKey(el, i), val: el.value, on: (el as HTMLInputElement).checked }));
}
function restoreForm(snap: FormSnap) {
  const m = new Map(snap.map((x) => [x.key, x]));
  formFields().forEach((el, i) => {
    const x = m.get(fieldKey(el, i));
    if (!x) return;
    if ((el as HTMLInputElement).type === 'checkbox') (el as HTMLInputElement).checked = x.on;
    else if ((el as HTMLInputElement).type !== 'password') el.value = x.val;
  });
}

/* ---------------- tab: today ---------------- */
function tabToday() {
  const c = S.config!;
  const n = N();
  const now = tvNow();
  let st: ReturnType<typeof computeState> | null = null;
  try { st = computeState(c.settings, c.overrides, now); } catch (e) { st = null; }
  let h = header(c.mosque.name);
  const skew = S.serverSkewMs + c.system.clockOffsetMs;
  if (Math.abs(skew) >= 60000) {
    h += '<section class="s"><div class="card bad"><h2>وقت الشاشة يختلف عن جوالك بـ ' + esc(fmtSkew(skew)) + '</h2><p>ربما انقطعت الكهرباء ولا يوجد إنترنت. الأوقات على الشاشة غير صحيحة حتى يُضبط الوقت. تأكد أولًا أن وقت جوالك صحيح.</p><button class="btn danger" data-a="syncClock">اضبط وقت الشاشة من جوالي</button></div></section>';
  }
  h += devModeCard(true);
  if (st) {
    const d = st.today;
    const label = st.mode === 'iqamaCountdown' || st.mode === 'khutbah' ? 'الإقامة بعد' : PRAYER_NAMES_AR[st.next.jumuah ? 'jumuah' : st.next.prayer] + ' بعد';
    const target = st.mode === 'iqamaCountdown' || st.mode === 'khutbah' ? st.countdownTo : st.next.adhan;
    const ids: (PrayerId | 'sunrise')[] = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
    h += '<section class="s" aria-label="معاينة الشاشة"><div class="preview"><div class="pv-top"><span>' + esc(hijriText(st.hijri, localParts(now, OFF()).weekday, n)) + '</span><span>' + modeName(st.mode) + '</span></div>' +
      '<div class="pv-mid"><span class="pv-label">' + esc(label) + '</span><span class="pv-count num" id="pvCount" data-to="' + target + '">' + countdown(target - now, n) + '</span></div><div class="pv-grid">' +
      ids.map((id) => {
        const ms = id === 'sunrise' ? d.sunrise : d.prayers[id].adhan;
        const on = id !== 'sunrise' && st!.next.prayer === id && st!.next.adhan === ms;
        return '<span class="' + (on ? 'on' : '') + '">' + (id === 'dhuhr' && d.prayers.dhuhr.jumuah ? 'الجمعة' : PRAYER_NAMES_AR[id]) + '<br>' + tt(ms).replace(/ [صم]$/, '') + '</span>';
      }).join('') + '</div></div></section>';

    const inWindow = !!st.prayer && (st.mode === 'adhan' || st.mode === 'iqamaCountdown' || st.mode === 'khutbah');
    const inPrayer = !!st.prayer && (st.mode === 'iqama' || st.mode === 'prayer');
    h += '<section class="s"><h2>إجراءات سريعة</h2><div class="grid2">' +
      '<button class="qa" data-a="startIqama"' + (inWindow ? '' : ' disabled') + '>' + icon(ICON.play, '#8A5A12') + 'ابدأ الإقامة الآن</button>' +
      '<button class="qa" data-a="endPrayer"' + (inPrayer ? '' : ' disabled') + '>' + icon(ICON.stop, '#8A5A12') + 'انتهت الصلاة</button>' +
      '<button class="qa" data-a="urgent">' + icon(ICON.alert, '#B3261E') + (c.urgent && c.urgent.until > now ? 'الرسالة السريعة ظاهرة' : 'رسالة سريعة') + '</button>' +
      '<button class="qa" data-a="newAnn">' + icon(ICON.plus, '#8A5A12') + 'إعلان جديد</button></div>' +
      (inWindow || inPrayer ? '' : '<p class="help">«ابدأ الإقامة الآن» يعمل بين الأذان والإقامة، و«انتهت الصلاة» أثناء الصلاة.</p>') + '</section>';

    h += '<section class="s"><h2>أوقات اليوم</h2><div class="card flush">' +
      PRAYER_IDS.map((id) => {
        const p = d.prayers[id];
        const ov = c.overrides.find((o) => o.date === d.date && o.prayer === id && o.kind === 'iqamaTime');
        const isNext = st!.next.prayer === id && st!.next.adhan === p.adhan;
        return '<div class="row' + (isNext ? ' next' : '') + '"><div class="grow"><span class="t">' + (p.jumuah ? 'الجمعة' : PRAYER_NAMES_AR[id]) + '</span><span class="d">الإقامة ' + tt(p.iqama) + (ov ? ' · معدّلة لليوم' : '') + '</span></div>' +
          '<span class="v num">' + tt(p.adhan) + '</span><div class="btns" style="flex-direction:column"><button class="btn ghost small" data-a="iqToday" data-p="' + id + '">تعديل الإقامة</button>' +
          (p.iqama > now ? '<div class="btns"><button class="btn ghost small" data-a="iqDelay" data-p="' + id + '" data-m="5">+٥</button><button class="btn ghost small" data-a="iqDelay" data-p="' + id + '" data-m="10">+١٠</button></div>' : '') + '</div></div>';
      }).join('') +
      '<div class="row"><div class="grow"><span class="t">الشروق</span></div><span class="v num">' + tt(d.sunrise) + '</span></div></div>' +
      '<p class="help">' + esc(gregText(now, OFF(), n)) + ' · تقويم أم القرى · ' + esc(c.settings.location.city) + '</p></section>';
  }
  return h;
}

function modeName(m: string) {
  return ({ normal: 'العرض المعتاد', adhan: 'شاشة الأذان', iqamaCountdown: 'العد للإقامة', khutbah: 'الخطبة', iqama: 'الإقامة', prayer: 'الصلاة قائمة', adhkar: 'أذكار بعد الصلاة' } as Record<string, string>)[m] || m;
}
function fmtSkew(ms: number) {
  const a = Math.abs(ms);
  const n = N();
  if (a >= 3600000) return digits(Math.round(a / 360000) / 10, n) + ' ساعة';
  if (a >= 60000) return digits(Math.round(a / 60000), n) + ' دقيقة';
  return digits(Math.round(a / 1000), n) + ' ثانية';
}

declare const __THEKR_PLATFORM__: 'lg' | 'android';

function devModeCard(onlyWhenWarn: boolean) {
  if (__THEKR_PLATFORM__ !== 'lg') return ''; // LG's Developer Mode only
  const c = S.config!;
  const n = N();
  const dm = devModeStatus(c.system.devModeRenewedAt, tvNow());
  if (onlyWhenWarn && dm.known && !dm.warn) return '';
  if (!dm.known) {
    return '<section class="s"><div class="card warn"><h2>متى جُدّد وضع المطوّر آخر مرة؟</h2><p>تطبيق ذكر مثبّت بوضع المطوّر من LG، ومدته ٩٩٩ ساعة (نحو ٤١ يومًا). إذا انتهت يحذف التلفاز التطبيق. سجّل تاريخ آخر تجديد لنذكّرك قبل الانتهاء بأسبوع.</p>' +
      '<div class="btns"><button class="btn honey" data-a="devToday">جدّدته اليوم</button><button class="btn ghost" data-a="devDate">اختر تاريخًا</button></div></div></section>';
  }
  const days = Math.max(0, Math.floor((dm.msLeft || 0) / 86400000));
  const end = gregText(dm.expiresAt!, OFF(), n);
  if (dm.warn) {
    return '<section class="s"><div class="card bad"><h2>' + (dm.expired ? 'انتهى وضع المطوّر' : 'وضع المطوّر ينتهي بعد ' + esc(daysText(days, n))) + '</h2>' +
      '<p>' + (dm.expired ? 'انتهى يوم ' : 'ينتهي يوم ') + esc(end) + '. إذا انتهى تحذف الشاشة التطبيق. جدّده من تطبيق Developer Mode على التلفاز (Extend)، ثم اضغط الزر أدناه.</p>' +
      '<button class="btn danger" data-a="devToday">جدّدته اليوم</button></div></section>';
  }
  return '<section class="s"><div class="card"><h2>وضع المطوّر</h2><p>ينتهي يوم ' + esc(end) + ' (بعد ' + esc(daysText(days, n)) + '). يظهر تنبيه هنا وعلى الشاشة قبل الانتهاء بأسبوع.</p>' +
    '<div class="btns"><button class="btn ghost" data-a="devToday">جدّدته اليوم</button><button class="btn ghost" data-a="devDate">اختر تاريخًا</button></div></div></section>';
}

/* ---------------- tab: announcements ---------------- */
function tabAnn() {
  const c = S.config!;
  const now = tvNow();
  const today = todayIso();
  let h = header('الإعلانات');
  const u = c.urgent && c.urgent.until > now ? c.urgent : null;
  h += '<section class="s"><div class="card ' + (u ? 'bad' : '') + '"><h2>التنبيه العاجل</h2>' +
    (u ? '<p>' + esc(u.text) + '</p><p>يظهر حتى ' + tt(u.until) + '</p><div class="btns"><button class="btn ghost" data-a="urgent">تعديل</button><button class="btn danger" data-a="urgentOff">إيقاف الآن</button></div>'
      : '<p>رسالة قصيرة تحلّ محل المحتوى المعتاد على الشاشة لمدة محددة، مثل: «الصلاة على جنازة بعد العصر».</p><button class="btn ghost" data-a="urgent">كتابة تنبيه عاجل</button>') + '</div></section>';
  h += '<section class="s"><div class="top-row"><h2>الإعلانات (' + digits(c.announcements.length, N()) + ')</h2><button class="btn honey small" data-a="newAnn">إعلان جديد</button></div>';
  if (!c.announcements.length) h += '<div class="card"><p>لا توجد إعلانات. الإعلان يظهر في اللوحة الوسطى بالتناوب مع باقي المحتوى.</p></div>';
  else {
    h += '<div class="card flush">' + c.announcements.slice().sort((a, b) => b.createdAt - a.createdAt).map((a) => {
      const live = a.enabled && (!a.startDate || a.startDate <= today) && (!a.endDate || a.endDate >= today);
      const when = (a.startDate ? 'من ' + a.startDate : '') + (a.endDate ? ' إلى ' + a.endDate : '') || 'بلا تاريخ انتهاء';
      return '<div class="row"><div class="grow"><span class="t">' + esc(a.title || a.text.slice(0, 40)) + '</span><span class="d">' + (live ? 'ظاهر الآن' : a.enabled ? 'مجدول' : 'متوقف') + ' · ' + esc(when) + '</span></div>' +
        '<button class="btn ghost small" data-a="editAnn" data-id="' + esc(a.id) + '">تعديل</button></div>';
    }).join('') + '</div>';
  }
  h += '</section>';
  // Lessons
  h += '<section class="s"><div class="top-row"><h2>الدروس (' + digits(c.lessons.length, N()) + ')</h2><button class="btn honey small" data-a="newLesson">درس جديد</button></div>';
  h += c.lessons.length ? '<div class="card flush">' + c.lessons.map((l) => {
    const when = (l.weekdays.length ? 'كل ' + l.weekdays.map((d) => WEEKDAYS_AR[d]).join(' و') : '') + (l.dates.length ? (l.weekdays.length ? ' · ' : '') + l.dates.join('، ') : '');
    return '<div class="row"><div class="grow"><span class="t">' + esc(l.title) + '</span><span class="d">' + (l.enabled ? '' : 'متوقف · ') + 'بعد ' + PRAYER_NAMES_AR[l.prayer] + ' · ' + esc(when) + (l.teacher ? ' · ' + esc(l.teacher) : '') + '</span></div>' +
      '<button class="btn ghost small" data-a="editLesson" data-id="' + esc(l.id) + '">تعديل</button></div>';
  }).join('') + '</div>' : '<div class="card"><p>لا توجد دروس. الدرس يظهر على الشاشة في يومه فقط، وتُذكر بعد أذكار الصلاة.</p></div>';
  h += '</section>';
  // Tarawih
  const tw = c.tarawih;
  h += '<section class="s"><h2>التراويح في رمضان</h2><div class="card">' +
    '<label class="chk"><input id="tw_on" type="checkbox"' + (tw.enabled ? ' checked' : '') + '>إظهار قراءة الليلة وإمام التراويح على الشاشة في رمضان</label>' +
    '<label class="f">إمام التراويح (اختياري) <span class="h">لكل الليالي، ويمكن تغييره لليلة معيّنة</span><input id="tw_imam" type="text" maxlength="80" value="' + esc(tw.imam) + '"></label>' +
    '<label class="f">وقت صلاة القيام في العشر الأواخر (اختياري)<input id="tw_qiyam" type="time" value="' + esc(tw.qiyamTime || '') + '"></label>' +
    '<div class="btns"><button class="btn ghost small" data-a="twFillJuz">تعبئة: جزء كل ليلة</button></div>' +
    '<details><summary class="f">الليالي الثلاثون</summary>' + tw.nights.map((x, i) => '<div class="two"><label class="f">الليلة ' + digits(i + 1, N()) + '<input class="tw_r" type="text" maxlength="120" placeholder="مثال: الجزء ' + digits(i + 1, N()) + '" value="' + esc(x.reading) + '"></label>' +
      '<label class="f">الإمام (اختياري)<input class="tw_i" type="text" maxlength="80" value="' + esc(x.imam) + '"></label></div>').join('') + '</details>' +
    '<div class="btns"><button class="btn primary" data-a="saveTarawih">حفظ التراويح</button></div></div></section>';
  return h;
}

const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/* ---------------- tab: content ---------------- */
const KIND_AR: Record<ContentKind, string> = { ayah: 'آية', hadith: 'حديث', dhikr: 'ذكر', postPrayerAdhkar: 'أذكار بعد الصلاة', reminder: 'تذكير' };
function contentRow(it: ContentItem) {
  const short = it.text.length > 140 ? it.text.slice(0, 140) + '…' : it.text;
  const extra = (it.title ? ' · ' + it.title : '') +
    (it.months && it.months.length ? ' · ' + it.months.map((m) => HIJRI_MONTHS_AR[m - 1]).join('، ') : '') +
    (it.occasions && it.occasions.length ? ' · ' + it.occasions.map((o) => OCCASION_NAMES_AR[o]).join('، ') : '') +
    (it.prayers && it.prayers.length ? ' · بعد ' + it.prayers.map((p) => PRAYER_NAMES_AR[p]).join('، ') : '');
  const q = (it.text + ' ' + it.source + ' ' + (it.title || '') + ' ' + (it.narrator || '')).toLowerCase();
  const on = it.status === 'active';
  return '<div class="row crow" data-q="' + esc(q) + '"><div class="grow tap" data-a="viewContent" data-id="' + esc(it.id) + '"><span class="d"><span class="badge ' + (on ? 'approved' : 'retired') + '">' + (on ? 'ظاهر' : 'مخفي') + '</span> ' +
    (it.pinned ? '<span class="badge pin">مثبّت</span> ' : '') + KIND_AR[it.kind] + ' · ' +
    esc(it.source) + (it.grading ? ' · ' + esc(it.grading) : '') + esc(extra) + '</span><span class="amiri">' + esc(short) + '</span></div>' +
    '<div class="btns" style="flex-direction:column"><button class="btn ghost small" data-a="toggleContent" data-id="' + esc(it.id) + '" data-show="' + (on ? '0' : '1') + '">' + (on ? 'إخفاء' : 'إظهار') + '</button>' +
    '<button class="btn ghost small" data-a="pinContent" data-id="' + esc(it.id) + '" data-pin="' + (it.pinned ? '0' : '1') + '">' + (it.pinned ? 'إلغاء التثبيت' : 'تثبيت') + '</button>' +
    (it.origin === 'builtin' ? '' : '<button class="btn ghost small" data-a="openContent" data-id="' + esc(it.id) + '">تعديل</button>') + '</div></div>';
}

function scheduleCard(): string {
  const p = S.config!.contentPrefs;
  const n = N();
  const cats = CONTENT_CATEGORIES.map((k) => '<label class="chk"><input type="checkbox" class="sp_cat" value="' + k + '"' + (p.categoriesOff.includes(k) ? '' : ' checked') + '>' + CATEGORY_NAMES_AR[k] + '</label>').join('');
  return '<section class="s"><h2>الجدولة الذكية</h2><div class="card">' +
    '<label class="chk"><input id="sp_auto" type="checkbox"' + (p.auto ? ' checked' : '') + '>اختيار النص حسب الوقت والشهر الهجري والمناسبة</label>' +
    '<p class="help">عند التفعيل: أذكار الصباح بعد الفجر، وأذكار المساء بعد العصر، ونصوص قيام الليل والثلث الأخير والسحر في أوقاتها، والاعتكاف في العشر الأواخر، والجمعة من مغرب الخميس، ونصوص كل شهر هجري في شهره. النصوص المثبّتة تظهر أكثر. عند الإيقاف تُعرض النصوص الظاهرة بالترتيب حسب الأولوية.</p>' +
    '<div class="two"><label class="f">وقت الصباح حتى (دقائق بعد الشروق)<input id="sp_morning" type="number" min="0" max="300" value="' + p.morningMinutesAfterSunrise + '"></label>' +
    '<label class="f">السحر (دقائق قبل الفجر)<input id="sp_suhoor" type="number" min="15" max="180" value="' + p.suhoorMinutes + '"></label></div>' +
    '<label class="f">طريقة التناوب<select id="sp_rot">' +
      [['continuous', 'كل النصوص بالتناوب طوال الوقت'], ['daily', 'مجموعة جديدة كل يوم'], ['weekly', 'مجموعة جديدة كل أسبوع (من السبت)']].map(([v, t]) => '<option value="' + v + '"' + (p.rotation === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
    '<label class="f">عدد النصوص في المجموعة <span class="h">لليوم أو للأسبوع؛ نصوص الأوقات مثل أذكار الصباح تظهر في وقتها دائمًا</span><input id="sp_per" type="number" min="1" max="50" value="' + p.perPeriod + '"></label>' +
    '<label class="f">التفسير تحت الآية<select id="sp_taf">' + TAFSIR_CHOICES.map((v) => '<option value="' + v + '"' + (p.tafsir === v ? ' selected' : '') + '>' + TAFSIR_NAMES_AR[v] + '</option>').join('') + '</select></label>' +
    '<label class="chk"><input id="sp_hex" type="checkbox"' + (p.hadithExplanations ? ' checked' : '') + '>إظهار شرح مختصر تحت الحديث (إن وُجد)</label>' +
    '<details><summary class="f">الأقسام الظاهرة (' + digits(CONTENT_CATEGORIES.length - p.categoriesOff.length, n) + ' من ' + digits(CONTENT_CATEGORIES.length, n) + ')</summary><div class="two">' + cats + '</div></details>' +
    '<div class="btns"><button class="btn primary" data-a="savePrefs">حفظ الجدولة</button></div></div></section>' +
    dayRemindersCard();
}

function dayRemindersCard(): string {
  const c = S.config!;
  const on = { ...defaultDayReminders(), ...(c.dayReminders || {}) };
  return '<section class="s"><h3>تذكير الأيام الفاضلة</h3><div class="card"><p class="help">بطاقة تظهر من مغرب الليلة السابقة حتى مغرب اليوم نفسه، فيها التاريخ وحديث صحيح بمصدره يذكر الفضل. التواريخ حسب تقويم أم القرى؛ أوقف أي بطاقة إذا اختلفت رؤية الهلال.</p>' +
    DAY_CARD_IDS.map((id) => '<label class="chk"><input class="dr_on" type="checkbox" value="' + id + '"' + (on[id] ? ' checked' : '') + '>' + DAY_CARD_NAMES_AR[id] + '</label>').join('') +
    '<div class="btns"><button class="btn primary" data-a="saveDayRem">حفظ</button></div></div></section>';
}

function tabContent() {
  const c = S.config!;
  const n = N();
  const all = allContent(c);
  const lib = all.filter((x) => x.origin === 'builtin');
  const own = all.filter((x) => x.origin !== 'builtin');
  let h = header('المكتبة');
  h += '<section class="s"><p class="help">كل نص يظهر على الشاشة مع مصدره. يمكنك إخفاء أي نص أو إظهاره أو تثبيته ليظهر أكثر، وإضافة نصوص المسجد. النصوص الخاصة بشهر أو وقت معيّن تظهر في وقتها فقط.</p>' +
    '<input id="c_q" type="search" class="search" placeholder="ابحث في النصوص والمصادر"></section>';
  h += scheduleCard();
  h += '<section class="s"><div class="top-row"><h2>نصوص المسجد (' + digits(own.length, n) + ')</h2><button class="btn honey small" data-a="newContent">نص جديد</button></div>';
  h += own.length ? '<div class="card flush">' + own.map(contentRow).join('') + '</div>' : '<div class="card"><p>لم تُضف نصوص بعد.</p></div>';
  h += '</section><section class="s"><h2>المكتبة المدمجة (' + digits(lib.length, n) + ')</h2>';
  if (!lib.length) {
    h += '<div class="card"><p>المكتبة المدمجة قيد الإعداد من المصادر المحددة (تفسير السعدي، الأربعين النووية، الصحيحين، كتاب التوحيد وغيرها). ستصل في تحديث قادم للتطبيق، ويمكنك إخفاء أي نص منها.</p></div>';
  } else {
    const groups = new Map<string, ContentItem[]>();
    for (const it of lib) { const k = it.category || 'reminder'; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(it); }
    for (const k of CONTENT_CATEGORIES) {
      const items = groups.get(k);
      if (!items) continue;
      const shown = items.filter((x) => x.status === 'active').length;
      h += '<details class="libgrp"><summary class="f">' + CATEGORY_NAMES_AR[k] + ' <span class="h">' + digits(shown, n) + ' ظاهر من ' + digits(items.length, n) + '</span></summary><div class="card flush">' + items.map(contentRow).join('') + '</div></details>';
    }
  }
  return h + '</section>';
}

/* ---------------- tab: prayer settings ---------------- */
function tabPrayer() {
  const c = S.config!;
  const s = c.settings;
  let h = header('الصلاة والإقامة');
  h += '<section class="s"><p class="help">الأوقات محسوبة بتقويم أم القرى (الفجر ١٨٫٥°، العشاء بعد المغرب بـ ٩٠ دقيقة و١٢٠ في رمضان). استخدم «التصحيح» فقط لمطابقة التقويم الرسمي.</p></section>';
  for (const id of PRAYER_IDS) {
    const p = s.prayers[id];
    const fixed = p.iqama.kind === 'fixed';
    h += '<section class="s"><h3>' + PRAYER_NAMES_AR[id] + '</h3><div class="card">' +
      '<div class="two"><label class="f">الإقامة<select id="' + id + '_kind"><option value="offset"' + (fixed ? '' : ' selected') + '>بعد الأذان بدقائق</option><option value="fixed"' + (fixed ? ' selected' : '') + '>وقت ثابت</option></select></label>' +
      '<label class="f">' + (fixed ? 'الوقت' : 'الدقائق') + '<input id="' + id + '_iq" ' + (fixed ? 'type="time" value="' + esc((p.iqama as any).time) + '"' : 'type="number" inputmode="numeric" min="0" max="90" value="' + (p.iqama as any).minutes + '"') + '></label></div>' +
      '<div class="two"><label class="f">تصحيح الأذان (دقائق)<input id="' + id + '_corr" type="number" inputmode="numeric" min="-30" max="30" value="' + p.correctionMinutes + '"></label>' +
      '<label class="f">مدة الصلاة (دقائق)<input id="' + id + '_pray" type="number" inputmode="numeric" min="1" max="60" value="' + p.prayerMinutes + '"></label></div>' +
      '<div class="two"><label class="f">شاشة الأذان (دقائق)<input id="' + id + '_adh" type="number" inputmode="numeric" min="0" max="10" value="' + p.adhanScreenMinutes + '"></label>' +
      '<label class="f">أذكار بعد الصلاة (دقائق)<input id="' + id + '_adk" type="number" inputmode="numeric" min="0" max="30" value="' + p.adhkarMinutes + '"></label></div>' +
      '<label class="chk"><input id="' + id + '_adkOn" type="checkbox"' + (p.adhkarEnabled ? ' checked' : '') + '>عرض أذكار بعد الصلاة</label></div></section>';
  }
  const j = s.jumuah;
  h += '<section class="s"><h3>الجمعة</h3><div class="card"><label class="chk"><input id="j_on" type="checkbox"' + (j.enabled ? ' checked' : '') + '>تفعيل شاشة الجمعة</label>' +
    '<div class="two"><label class="f">بداية الخطبة<select id="j_kind"><option value="dhuhr"' + (j.start.kind === 'dhuhr' ? ' selected' : '') + '>وقت الظهر</option><option value="fixed"' + (j.start.kind === 'fixed' ? ' selected' : '') + '>وقت ثابت</option></select></label>' +
    '<label class="f">الوقت الثابت<input id="j_time" type="time" value="' + (j.start.kind === 'fixed' ? esc(j.start.time) : '12:00') + '"></label></div>' +
    '<div class="two"><label class="f">مدة الخطبة حتى الإقامة<input id="j_kh" type="number" min="5" max="90" value="' + j.khutbahMinutes + '"></label>' +
    '<label class="f">مدة الصلاة<input id="j_pr" type="number" min="1" max="60" value="' + j.prayerMinutes + '"></label></div>' +
    '<label class="f">أذكار بعد الجمعة (دقائق)<input id="j_adk" type="number" min="0" max="30" value="' + j.adhkarMinutes + '"></label></div></section>';
  h += '<section class="s"><h3>رمضان والتاريخ</h3><div class="card">' +
    '<label class="f">رمضان<select id="r_mode"><option value="auto"' + (s.ramadan.mode === 'auto' ? ' selected' : '') + '>تلقائي حسب أم القرى</option><option value="on"' + (s.ramadan.mode === 'on' ? ' selected' : '') + '>مفعّل يدويًا</option><option value="off"' + (s.ramadan.mode === 'off' ? ' selected' : '') + '>متوقف يدويًا</option></select></label>' +
    '<label class="f">زيادة العشاء في رمضان (دقائق)<input id="r_isha" type="number" min="0" max="60" value="' + s.ramadan.ishaExtraMinutes + '"></label>' +
    '<div class="two"><label class="f">تعديل التاريخ الهجري (أيام)<input id="h_off" type="number" min="-2" max="2" value="' + s.hijriOffsetDays + '"></label>' +
    '<label class="f">يتغير التاريخ الهجري<select id="h_rule"><option value="midnight"' + (s.hijriDateChange === 'midnight' ? ' selected' : '') + '>منتصف الليل</option><option value="maghrib"' + (s.hijriDateChange === 'maghrib' ? ' selected' : '') + '>عند المغرب</option></select></label></div>' +
    '<div class="two"><label class="f">تصحيح الشروق (دقائق)<input id="sun_corr" type="number" min="-30" max="30" value="' + s.sunriseCorrectionMinutes + '"></label>' +
    '<label class="f">تنبيه الإقامة (دقائق)<input id="cue" type="number" min="0" max="5" value="' + s.iqamaCueMinutes + '"></label></div></div></section>';
  h += '<section class="s"><button class="btn primary" data-a="saveSettings">حفظ إعدادات الصلاة</button><div id="setErr" class="err-text"></div></section>';
  return h;
}

function readSettings(): Settings {
  const s: Settings = JSON.parse(JSON.stringify(S.config!.settings));
  for (const id of PRAYER_IDS) {
    const p = s.prayers[id];
    const kind = val(id + '_kind');
    const curFixed = p.iqama.kind === 'fixed';
    if (kind === 'fixed') p.iqama = { kind: 'fixed', time: curFixed ? val(id + '_iq') : '00:00' };
    else p.iqama = { kind: 'offset', minutes: curFixed ? 20 : intVal(id + '_iq') };
    p.correctionMinutes = intVal(id + '_corr');
    p.prayerMinutes = intVal(id + '_pray');
    p.adhanScreenMinutes = intVal(id + '_adh');
    p.adhkarMinutes = intVal(id + '_adk');
    p.adhkarEnabled = checked(id + '_adkOn');
  }
  s.jumuah.enabled = checked('j_on');
  s.jumuah.start = val('j_kind') === 'fixed' ? { kind: 'fixed', time: val('j_time') } : { kind: 'dhuhr' };
  s.jumuah.khutbahMinutes = intVal('j_kh');
  s.jumuah.prayerMinutes = intVal('j_pr');
  s.jumuah.adhkarMinutes = intVal('j_adk');
  s.ramadan.mode = val('r_mode') as Settings['ramadan']['mode'];
  s.ramadan.ishaExtraMinutes = intVal('r_isha');
  s.hijriOffsetDays = intVal('h_off');
  s.hijriDateChange = val('h_rule') as Settings['hijriDateChange'];
  s.sunriseCorrectionMinutes = intVal('sun_corr');
  s.iqamaCueMinutes = intVal('cue');
  return s;
}

/* ---------------- tab: more ---------------- */
function tabMore() {
  const c = S.config!;
  const d = c.display;
  const n = N();
  let h = header('المزيد');
  h += devModeCard(false);
  h += '<section class="s"><h3>نسخة احتياطية</h3><div class="card"><p class="help">احفظ نسخة من كل الإعدادات والإعلانات والنصوص على جوالك. قد يمسح نظام التلفاز بيانات التطبيق عند بعض التحديثات، فاحفظ نسخة قبل كل تحديث. الرمز السري لا يُحفظ في النسخة.</p>' +
    '<div class="btns"><button class="btn primary" data-a="backup">حفظ نسخة على الجوال</button><label class="btn ghost">استعادة من ملف<input id="restoreFile" type="file" accept=".json,application/json" hidden></label></div></div></section>';
  h += '<section class="s"><h3>المسجد</h3><div class="card">' +
    '<label class="f">اسم المسجد<input id="m_name" type="text" maxlength="120" value="' + esc(c.mosque.name) + '"></label>' +
    '<label class="f">سطر تحت الاسم<input id="m_sub" type="text" maxlength="120" value="' + esc(c.mosque.subtitle) + '"></label>' +
    '<label class="f">تنبيه المسجد <span class="h">يظهر في العمود الجانبي، مثل: نرجو إغلاق الجوال</span><input id="m_notice" type="text" maxlength="300" value="' + esc(c.mosque.notice) + '"></label>' +
    '<label class="f">موضوع خطبة الجمعة<input id="m_kt" type="text" maxlength="160" value="' + esc(c.mosque.khutbahTitle) + '"></label>' +
    '<label class="f">اسم الخطيب<input id="m_kb" type="text" maxlength="80" value="' + esc(c.mosque.khatib) + '"></label>' +
    '<button class="btn primary" data-a="saveMosque">حفظ</button></div></section>';
  const lp = d.look.logoPlacement || 'beside';
  h += '<section class="s"><h3>شعار المسجد</h3><div class="card">' +
    (c.logo ? '<div class="logo-prev"><img src="' + c.logo + '" alt="الشعار الحالي"></div>' : '<p class="help">لم يُرفع شعار بعد. صورة PNG أو JPG أو SVG، ويُفضّل أن تكون بخلفية شفافة. يصغّرها الجوال قبل إرسالها.</p>') +
    '<div class="btns"><label class="btn honey">' + (c.logo ? 'تغيير الشعار' : 'رفع الشعار') + '<input id="logoFile" type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden></label>' +
    (c.logo ? '<button class="btn ghost" data-a="removeLogo">حذف الشعار</button>' : '') + '</div>' +
    (c.logo ? '<h4 class="sub">نسخة الشعار بلون آخر</h4>' +
      (c.logo2 ? '<div class="logo-prev"><img src="' + c.logo2 + '" alt="النسخة الثانية"></div>' : '') +
      '<p class="help">إن كان للشعار نسخة سوداء وأخرى بيضاء فارفع الثانية هنا، ويعرض ذكر تلقائيًا النسخة الظاهرة على خلفية المظهر الحالي (الفاتح نهارًا والداكن ليلًا). وإن رُفعت نسخة واحدة بلون واحد وخلفية شفافة، يحوّلها ذكر إلى الأسود أو الأبيض عند الحاجة.</p>' +
      '<div class="btns"><label class="btn ghost">' + (c.logo2 ? 'تغيير النسخة الثانية' : 'رفع النسخة الثانية') + '<input id="logoFile2" type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden></label>' +
      (c.logo2 ? '<button class="btn ghost" data-a="removeLogo2">حذف النسخة الثانية</button>' : '') + '</div>' : '') +
    '<label class="f">مكان الشعار<select id="lk_logo">' +
    [['beside', 'بجانب اسم المسجد'], ['replace', 'بدل اسم المسجد'], ['off', 'لا يظهر']].map((o) => '<option value="' + o[0] + '"' + (lp === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' +
    '<label class="f">حجم الشعار <span class="h" id="lk_ls_v">' + digits(d.look.logoScale || 100, n) + '٪</span><input id="lk_ls" type="range" min="50" max="200" step="10" value="' + (d.look.logoScale || 100) + '" data-pct="lk_ls_v"></label>' +
    '<p class="help">يظهر التغيير على الشاشة فورًا كمعاينة.</p>' +
    '<div class="btns"><button class="btn primary" data-a="saveLook">حفظ</button><button class="btn ghost" data-a="cancelLook">إلغاء المعاينة</button></div></div></section>';
  const themeOpts = (sel: string, withAuto: boolean) => (withAuto ? '<option value="auto"' + (sel === 'auto' ? ' selected' : '') + '>تلقائي: نهار وليل</option>' : '') +
    THEME_IDS.map((t) => '<option value="' + t + '"' + (sel === t ? ' selected' : '') + '>' + THEME_NAMES_AR[t] + '</option>').join('');
  h += '<section class="s"><h3>الشاشة</h3><div class="card">' +
    '<label class="f">المظهر<select id="d_theme">' + themeOpts(d.theme, true) + '</select></label>' +
    '<div class="two"><label class="f">نهارًا<select id="d_day">' + themeOpts(d.dayTheme, false) + '</select></label><label class="f">ليلًا<select id="d_night">' + themeOpts(d.nightTheme, false) + '</select></label></div>' +
    '<label class="f">الأرقام<select id="d_num"><option value="arabic"' + (d.numerals === 'arabic' ? ' selected' : '') + '>٠١٢٣ (عربية)</option><option value="latin"' + (d.numerals === 'latin' ? ' selected' : '') + '>0123</option></select></label>' +
    '<label class="chk"><input id="d_24" type="checkbox"' + (d.clock24 ? ' checked' : '') + '>نظام ٢٤ ساعة</label>' +
    '<label class="chk"><input id="d_sec" type="checkbox"' + (d.showSeconds ? ' checked' : '') + '>إظهار الثواني</label>' +
    '<label class="chk"><input id="d_lt" type="checkbox"' + (d.showLastThird ? ' checked' : '') + '>إظهار ثلث الليل الأخير</label>' +
    '<label class="chk"><input id="d_wx" type="checkbox"' + (d.weather.enabled ? ' checked' : '') + '>الطقس (يحتاج إنترنت، يختفي دونه)</label>' +
    '<button class="btn primary" data-a="saveDisplay">حفظ</button></div></section>';
  const lk = d.look;
  const opt = (l: LayoutId, sel: string) => '<option value="' + l + '"' + (sel === l ? ' selected' : '') + '>' + LAYOUT_NAMES_AR[l] + '</option>';
  const layoutOpts = (sel: string) => '<optgroup label="شاشة أفقية">' + LAYOUTS.filter((l) => !PORTRAIT_LAYOUTS.includes(l)).map((l) => opt(l, sel)).join('') + '</optgroup>' +
    '<optgroup label="شاشة عمودية">' + PORTRAIT_LAYOUTS.map((l) => opt(l, sel)).join('') + '</optgroup>';
  const ori = d.orientation || 'landscape';
  const slider = (id: string, label: string, v: number) => '<label class="f">' + label + ' <span class="h" id="' + id + '_v">' + digits(v, n) + '٪</span><input id="' + id + '" type="range" min="70" max="150" step="5" value="' + v + '" data-pct="' + id + '_v"></label>';
  h += '<section class="s"><h3>شكل العرض</h3><div class="card">' +
    '<label class="f">مدة كل نص (ثوانٍ)<input id="d_rot" type="number" min="5" max="300" value="' + d.rotateSeconds + '"></label>' +
    '<label class="chk"><input id="lk_auto" type="checkbox"' + (lk.autoDuration ? ' checked' : '') + '>حسب طول النص (النص الطويل يبقى أطول)</label>' +
    '<div class="two"><label class="f">مدة الإعلان (ثوانٍ)<input id="lk_ann" type="number" min="5" max="300" value="' + lk.announcementSeconds + '"></label>' +
    '<label class="f">مدة كل ذكر بعد الصلاة (ثوانٍ)<input id="lk_adh" type="number" min="5" max="120" value="' + lk.adhkarSeconds + '"></label></div>' +
    '<label class="f">اتجاه التلفاز<select id="lk_orient">' +
    [['landscape', 'أفقي (عادي)'], ['portrait-right', 'عمودي: أعلى التلفاز إلى اليمين'], ['portrait-left', 'عمودي: أعلى التلفاز إلى اليسار']].map((o) => '<option value="' + o[0] + '"' + (ori === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' +
    '<p class="help">إذا ظهرت الشاشة مقلوبة فاختر الاتجاه الآخر. في الشاشة العمودية تُستخدم تخطيطات «شاشة عمودية».</p>' +
    '<p class="help">تخطيط الشاشة الرئيسية</p>' +
    '<div class="two"><label class="f">نهارًا<select id="lk_lday">' + layoutOpts(d.layout.day) + '</select></label><label class="f">ليلًا<select id="lk_lnight">' + layoutOpts(d.layout.night) + '</select></label></div>' +
    '<p class="help">خط النصوص الشرعية</p>' + TEXT_FONTS.map((f) => '<label class="chk fontpick"><input type="radio" name="lk_font" value="' + f + '"' + (lk.textFont === f ? ' checked' : '') + '><span class="fs fs-' + f + '">' + TEXT_FONT_NAMES_AR[f] + ': قُلْ هُوَ اللَّهُ أَحَدٌ</span></label>').join('') +
    slider('lk_ts', 'حجم النص الشرعي', lk.textScale) + slider('lk_es', 'حجم التفسير والشرح', lk.explanationScale) +
    slider('lk_cs', 'حجم الساعة', lk.clockScale) + slider('lk_tls', 'حجم شريط أوقات الصلاة', lk.tilesScale) + slider('lk_ns', 'حجم اسم المسجد', lk.nameScale) +
    '<p class="help">كل تغيير يظهر على الشاشة فورًا كمعاينة بنص تجريبي من المكتبة. اضغط «حفظ» لاعتماده، أو «إلغاء» للرجوع. تنتهي المعاينة وحدها بعد دقيقتين.</p>' +
    '<div class="btns"><button class="btn primary" data-a="saveLook">حفظ شكل العرض</button><button class="btn ghost" data-a="cancelLook">إلغاء المعاينة</button><button class="btn ghost" data-a="resetLook">رجوع للإعدادات الافتراضية</button></div></div></section>';
  const sd = d.sound;
  const chk = (id: string, on: boolean, label: string) => '<label class="chk"><input id="' + id + '" type="checkbox"' + (on ? ' checked' : '') + '>' + label + '</label>';
  h += '<section class="s"><h3>الأصوات</h3><div class="card"><p>نغمتان هادئتان من سماعات التلفاز، لكل منهما تشغيل ومستوى مستقل. لا يوجد صوت أذان.</p>' +
    '<h2>نغمة التنبيه</h2><p class="help">نقرتان قصيرتان خفيفتان.</p>' + chk('s_aon', sd.alertOn, 'مفعّلة') +
    '<label class="f">المستوى <span class="h">يضاف إلى مستوى صوت التلفاز</span><input id="s_avol" type="range" min="0" max="100" step="5" value="' + sd.alertVolume + '"></label>' +
    '<p class="help">تُعزف عند:</p>' + chk('s_tadhan', sd.triggers.adhan, 'دخول وقت الأذان') + chk('s_turgent', sd.triggers.urgent, 'ظهور تنبيه عاجل') +
    chk('s_tann', sd.triggers.announcement, 'إضافة إعلان جديد') + chk('s_tsoon', sd.triggers.iqamaSoon, 'قبل الإقامة بدقيقة') +
    '<button class="btn ghost small" data-a="testSound" data-k="alert">جرّب نغمة التنبيه</button>' +
    '<h2>نغمة الإقامة</h2><p class="help">أطول من التنبيه ومختلفة عنه تمامًا. تُعزف عند الإقامة فقط. اختر نغمة واضغط «جرّب» لسماعها على التلفاز.</p>' + chk('s_ion', sd.iqamaOn, 'مفعّلة') +
    '<label class="f">النغمة<select id="s_itone">' + IQAMA_TONES.map((t) => '<option value="' + t + '"' + ((sd.iqamaTone || 'twochimes') === t ? ' selected' : '') + '>' + IQAMA_TONE_NAMES_AR[t] + '</option>').join('') + '</select></label>' +
    '<label class="f">المستوى<input id="s_ivol" type="range" min="0" max="100" step="5" value="' + sd.iqamaVolume + '"></label>' +
    '<button class="btn ghost small" data-a="testSound" data-k="iqama">جرّب نغمة الإقامة</button>' +
    '<button class="btn primary" data-a="saveSound">حفظ الأصوات</button></div></section>';
  const loc = c.settings.location;
  h += '<section class="s"><h3>الموقع</h3><div class="card"><p>تُحسب الأوقات من هذا الموقع. الافتراضي: الرياض. غيّره فقط إذا كان المسجد في مدينة أخرى.</p>' +
    '<label class="f">المدينة<input id="l_city" type="text" maxlength="40" value="' + esc(loc.city) + '"></label>' +
    '<div class="two"><label class="f">خط العرض<input id="l_lat" type="text" inputmode="decimal" value="' + loc.latitude + '"></label><label class="f">خط الطول<input id="l_lon" type="text" inputmode="decimal" value="' + loc.longitude + '"></label></div>' +
    '<button class="btn ghost" data-a="useGps">استخدم موقع الجوال</button><button class="btn primary" data-a="saveLoc">حفظ الموقع</button></div></section>';
  const skew = S.serverSkewMs + c.system.clockOffsetMs;
  h += '<section class="s"><h3>الساعة</h3><div class="card"><p>وقت الشاشة <span class="num">' + tt(tvNow()) + '</span>' + (c.system.clockOffsetMs ? ' (مصحّح بـ ' + esc(fmtSkew(c.system.clockOffsetMs)) + ')' : '') + '. ' +
    (Math.abs(skew) < 60000 ? 'مطابق لجوالك.' : 'يختلف عن جوالك بـ ' + esc(fmtSkew(skew)) + '.') + '</p>' +
    '<div class="btns"><button class="btn ghost" data-a="syncClock">اضبط وقت الشاشة من جوالي</button>' + (c.system.clockOffsetMs ? '<button class="btn ghost" data-a="clearClock">إلغاء التصحيح</button>' : '') + '</div></div></section>';
  const demos: [string, string][] = [['tour', 'جولة على كل الحالات'], ['adhan', 'الأذان'], ['iqamaCountdown', 'العد للإقامة'], ['iqama', 'الإقامة'], ['prayer', 'الصلاة قائمة'], ['adhkar', 'أذكار بعد الصلاة'], ['friday', 'خطبة الجمعة'], ['ramadan', 'رمضان'], ['night', 'المظهر الليلي'], ['suhoor', 'ليل رمضان (السحور)'], ['urgent', 'رسالة سريعة'], ['quickMsgPrayer', 'رسالة أثناء الصلاة'], ['iqamaChange', 'لافتة تغيّر الإقامة'], ['devMode', 'تنبيه وضع المطوّر']];
  h += '<section class="s"><h3>وضع التجربة</h3><div class="card"><p>اعرض أي حالة على الشاشة الآن لمدة دقيقة لتجربتها، مع أصواتها. اختر «في يوم من رمضان» أو «في يوم جمعة» لتراها في ذلك اليوم (مثل: رمضان + الصلاة قائمة). لا يغيّر الإعدادات ولا الأوقات الحقيقية. الجولة تعرض كل الحالات تباعًا (نحو ٣ دقائق).</p>' +
    '<label class="chk"><input id="dm_ram" type="checkbox">في يوم من رمضان</label><label class="chk"><input id="dm_fri" type="checkbox">في يوم جمعة</label>' +
    '<div class="grid2">' + demos.filter(([k]) => __THEKR_PLATFORM__ === 'lg' || k !== 'devMode').map(([k, n]) => '<button class="btn ghost small" data-a="demo" data-k="' + k + '">' + n + '</button>').join('') + '</div>' +
    '<button class="btn danger small" data-a="demo" data-k="stop">إنهاء التجربة</button></div></section>';
  h += healthCard();
  h += '<section class="s"><h3>الأمان</h3><div class="card"><button class="btn ghost" data-a="changePin">تغيير الرمز السري</button><button class="btn ghost" data-a="logout">تسجيل الخروج من هذا الجوال</button>' +
    '<p>نسيت الرمز؟ اضغط OK في جهاز التحكم واختر «إعادة تعيين رمز الجوال».</p></div></section>';
  h += '<section class="s"><p class="help">ذكر ' + esc(__THEKR_VERSION__) + ' · بيانات الطقس من Open-Meteo.com (CC BY 4.0) · الخطوط IBM Plex Sans Arabic وAmiri (SIL OFL) · ' + digits(c.rev, n) + '</p></section>';
  return h;
}

function healthCard() {
  const st = S.status;
  if (!st) return '';
  const h = st.health;
  const sv = st.service || {};
  const n = N();
  const dur = (ms: number) => { const m = Math.floor(ms / 60000); const dd = Math.floor(m / 1440); const hh = Math.floor((m % 1440) / 60); return (dd ? digits(dd, n) + ' يوم ' : '') + digits(hh, n) + ' ساعة ' + digits(m % 60, n) + ' دقيقة'; };
  let rows = '<div class="row"><div class="grow"><span class="t">الخدمة على التلفاز</span><span class="d">تعمل منذ ' + dur(sv.uptimeMs || 0) + ' · ' + (sv.appConnected ? 'الشاشة متصلة' : 'الشاشة غير متصلة الآن') + ' · نسخة احتياطية: ' + (sv.backup && sv.backup.ok ? 'تعمل' : sv.backup && sv.backup.ok === false ? 'لا تعمل' : 'لم تُجرب') + '</span></div></div>';
  if (h) {
    rows += '<div class="row"><div class="grow"><span class="t">الشاشة</span><span class="d">تعمل منذ ' + dur(h.runningForMs || 0) + ' · أطول تشغيل ' + dur(h.longestRunMs || 0) + ' · عدد التشغيلات ' + digits(h.launches || 0, n) + '</span></div></div>' +
      '<div class="row"><div class="grow"><span class="t">الانقطاعات</span><span class="d">' + digits(h.gaps || 0, n) + ' انقطاع (أطولها ' + dur(h.longestGapMs || 0) + ') · الخدمة ' + digits(h.serviceLost || 0, n) + ' · الشبكة ' + digits(h.offlineCount || 0, n) + ' · قفزات الساعة ' + digits(h.clockJumps || 0, n) + '</span></div></div>';
  }
  return '<section class="s"><h3>الموثوقية</h3><div class="card flush">' + rows + '</div><button class="btn ghost small" data-a="healthLog">السجل التفصيلي</button></section>';
}

/* ---------------- sheets (forms) ---------------- */
function renderSheet(): string {
  const sh = S.sheet!;
  const c = S.config!;
  let h = '';
  if (sh.kind === 'ann') {
    const a: Announcement = sh.data || { id: '', title: '', text: '', startDate: '', endDate: '', enabled: true, createdAt: 0 };
    h = '<h2>' + (a.id ? 'تعديل إعلان' : 'إعلان جديد') + '</h2>' +
      '<label class="f">العنوان<input id="a_title" type="text" maxlength="80" value="' + esc(a.title) + '"></label>' +
      '<label class="f">النص<textarea id="a_text" maxlength="400">' + esc(a.text) + '</textarea></label>' +
      '<div class="two"><label class="f">من<input id="a_start" type="date" value="' + esc(a.startDate) + '"></label><label class="f">إلى<input id="a_end" type="date" value="' + esc(a.endDate) + '"></label></div>' +
      '<label class="chk"><input id="a_on" type="checkbox"' + (a.enabled ? ' checked' : '') + '>ظاهر</label>' +
      '<div class="btns"><button class="btn primary" data-a="saveAnn" data-id="' + esc(a.id) + '">حفظ</button>' + (a.id ? '<button class="btn danger" data-a="delAnn" data-id="' + esc(a.id) + '">حذف</button>' : '') + '<button class="btn ghost" data-a="close">إلغاء</button></div>';
  } else if (sh.kind === 'urgent') {
    const u = c.urgent;
    h = '<h2>رسالة سريعة</h2><label class="f">النص<textarea id="u_text" maxlength="300">' + esc(u ? u.text : '') + '</textarea></label>' +
      '<p class="help">تظهر على كل الشاشات، حتى أثناء الخطبة والصلاة. مثال: «سيارة بيضاء تغلق البوابة».</p>' +
      '<label class="f">يظهر لمدة<select id="u_dur"><option value="10">١٠ دقائق</option><option value="30" selected>٣٠ دقيقة</option><option value="60">ساعة</option><option value="120">ساعتان</option><option value="240">٤ ساعات</option><option value="720">١٢ ساعة</option><option value="1440">يوم</option><option value="4320">٣ أيام</option></select></label>' +
      '<div class="btns"><button class="btn danger" data-a="saveUrgent">إظهار على الشاشة</button><button class="btn ghost" data-a="close">إلغاء</button></div>';
  } else if (sh.kind === 'content') {
    const it: ContentItem = sh.data || { id: '', kind: 'dhikr', text: '', source: '', status: 'active' };
    const kinds = (Object.keys(KIND_AR) as ContentKind[]).map((k) => '<option value="' + k + '"' + (it.kind === k ? ' selected' : '') + '>' + KIND_AR[k] + '</option>').join('');
    const months = HIJRI_MONTHS_AR.map((m, i) => '<label class="chk"><input type="checkbox" class="c_month" value="' + (i + 1) + '"' + (it.months && it.months.includes(i + 1) ? ' checked' : '') + '>' + m + '</label>').join('');
    const cats = CONTENT_CATEGORIES.map((k) => '<option value="' + k + '"' + (it.category === k ? ' selected' : '') + '>' + CATEGORY_NAMES_AR[k] + '</option>').join('');
    const occs = OCCASIONS.map((o) => '<label class="chk"><input type="checkbox" class="c_occ" value="' + o + '"' + (it.occasions && it.occasions.includes(o) ? ' checked' : '') + '>' + OCCASION_NAMES_AR[o] + '</label>').join('');
    const prs = PRAYER_IDS.map((p) => '<label class="chk"><input type="checkbox" class="c_pr" value="' + p + '"' + (it.prayers && it.prayers.includes(p) ? ' checked' : '') + '>' + PRAYER_NAMES_AR[p] + '</label>').join('');
    h = '<h2>' + (it.id ? 'تعديل نص' : 'نص جديد') + '</h2>' +
      '<label class="f">النوع<select id="c_kind">' + kinds + '</select></label>' +
      '<label class="f">النص كما في المصدر<textarea id="c_text" class="amiri" maxlength="1200">' + esc(it.text) + '</textarea></label>' +
      '<label class="f">المصدر (مطلوب) <span class="h">الكتاب ورقم الحديث أو الصفحة، أو السورة والآية</span><input id="c_src" type="text" maxlength="200" value="' + esc(it.source) + '"></label>' +
      '<label class="f">الدرجة <span class="h">للأحاديث، مثل: متفق عليه، رواه البخاري</span><input id="c_grade" type="text" maxlength="80" value="' + esc(it.grading || '') + '"></label>' +
      '<label class="f">القسم<select id="c_cat"><option value="">بدون</option>' + cats + '</select></label>' +
      '<label class="f">عنوان قصير (اختياري)<input id="c_title" type="text" maxlength="80" value="' + esc(it.title || '') + '"></label>' +
      '<div class="two"><label class="f">الراوي (اختياري)<input id="c_narr" type="text" maxlength="80" value="' + esc(it.narrator || '') + '"></label>' +
      '<label class="f">عدد التكرار (للأذكار)<input id="c_rep" type="number" min="1" max="100" value="' + (it.repeat || '') + '"></label></div>' +
      '<div class="two"><label class="f">الأولوية<select id="c_pri"><option value="1"' + (it.priority === 1 ? ' selected' : '') + '>عالية</option><option value="2"' + (!it.priority || it.priority === 2 ? ' selected' : '') + '>عادية</option><option value="3"' + (it.priority === 3 ? ' selected' : '') + '>منخفضة</option></select></label>' +
      '<label class="chk"><input id="c_pin" type="checkbox"' + (it.pinned ? ' checked' : '') + '>مثبّت (يظهر أكثر)</label></div>' +
      '<details><summary class="f">يظهر في أوقات محددة فقط (اختياري)</summary><div class="two">' + occs + '</div></details>' +
      '<details><summary class="f">فترة العرض (اختياري)</summary><div class="two"><label class="f">من<input id="c_start" type="date" value="' + esc(it.startDate || '') + '"></label><label class="f">إلى<input id="c_end" type="date" value="' + esc(it.endDate || '') + '"></label></div></details>' +
      '<details><summary class="f">الفائدة أو الشرح (اختياري، ويلزم مصدرها)</summary><label class="f">الفائدة<textarea id="c_expl" maxlength="600">' + esc(it.explanation || '') + '</textarea></label><label class="f">مصدر الفائدة<input id="c_explsrc" type="text" maxlength="200" value="' + esc(it.explanationSource || '') + '"></label></details>' +
      '<details><summary class="f">يظهر في أشهر محددة فقط (اختياري)</summary><div class="two">' + months + '</div></details>' +
      '<details><summary class="f">أذكار بعد صلوات محددة فقط (اختياري)</summary><div class="two">' + prs + '</div></details>' +
      '<label class="chk"><input id="c_on" type="checkbox"' + (it.status !== 'hidden' ? ' checked' : '') + '>يظهر على الشاشة</label>' +
      '<div class="btns"><button class="btn primary" data-a="saveContent" data-id="' + esc(it.id) + '">حفظ</button>' + (it.id ? '<button class="btn danger" data-a="delContent" data-id="' + esc(it.id) + '">حذف</button>' : '') + '<button class="btn ghost" data-a="close">إلغاء</button></div>';
  } else if (sh.kind === 'lesson') {
    const l: Lesson = sh.data || { id: '', title: '', teacher: '', prayer: 'maghrib', weekdays: [], dates: [], startDate: '', endDate: '', enabled: true };
    h = '<h2>' + (l.id ? 'تعديل درس' : 'درس جديد') + '</h2>' +
      '<label class="f">عنوان الدرس<input id="l_title" type="text" maxlength="120" value="' + esc(l.title) + '"></label>' +
      '<label class="f">الشيخ (اختياري)<input id="l_teacher" type="text" maxlength="80" value="' + esc(l.teacher) + '"></label>' +
      '<label class="f">بعد صلاة<select id="l_prayer">' + PRAYER_IDS.map((p) => '<option value="' + p + '"' + (l.prayer === p ? ' selected' : '') + '>' + PRAYER_NAMES_AR[p] + '</option>').join('') + '</select></label>' +
      '<p class="help">أيام الأسبوع (للدرس المتكرر)</p><div class="two">' + WEEKDAYS_AR.map((d, i) => '<label class="chk"><input type="checkbox" class="l_wd" value="' + i + '"' + (l.weekdays.includes(i) ? ' checked' : '') + '>' + d + '</label>').join('') + '</div>' +
      '<label class="f">أو في تواريخ محددة <span class="h">اختر تاريخًا واضغط إضافة</span><input id="l_date" type="date"></label><div class="btns"><button class="btn ghost small" data-a="lessonAddDate">إضافة التاريخ</button></div>' +
      '<div id="l_dates" class="help">' + esc(l.dates.join('، ')) + '</div>' +
      '<details><summary class="f">فترة الدروس (اختياري)</summary><div class="two"><label class="f">من<input id="l_start" type="date" value="' + esc(l.startDate) + '"></label><label class="f">إلى<input id="l_end" type="date" value="' + esc(l.endDate) + '"></label></div></details>' +
      '<label class="chk"><input id="l_on" type="checkbox"' + (l.enabled ? ' checked' : '') + '>يظهر على الشاشة</label>' +
      '<div class="btns"><button class="btn primary" data-a="saveLesson" data-id="' + esc(l.id) + '">حفظ</button>' + (l.id ? '<button class="btn danger" data-a="delLesson" data-id="' + esc(l.id) + '">حذف</button>' : '') + '<button class="btn ghost" data-a="close">إلغاء</button></div>';
  } else if (sh.kind === 'viewContent') {
    const it = allContent(c).find((x) => x.id === sh.data);
    if (!it) { h = '<h2>النص غير موجود</h2><button class="btn ghost" data-a="close">إغلاق</button>'; }
    else {
      const on = it.status === 'active';
      const taf = allContent(c).filter((x) => x.forId === it.id);
      const meta = [KIND_AR[it.kind], it.category ? CATEGORY_NAMES_AR[it.category] : '',
        it.months && it.months.length ? 'في ' + it.months.map((m) => HIJRI_MONTHS_AR[m - 1]).join('، ') : '',
        it.occasions && it.occasions.length ? it.occasions.map((o) => OCCASION_NAMES_AR[o]).join('، ') : '',
        it.forId ? 'تفسير لآية تظهر معها' : ''].filter(Boolean).join(' · ');
      h = '<h2>' + esc(it.title || KIND_AR[it.kind]) + '</h2><p class="help">' + esc(meta) + '</p>' +
        (it.narrator ? '<p class="help">' + esc(it.narrator) + '</p>' : '') +
        '<div class="card"><p class="amiri full-text">' + esc(it.text) + '</p>' +
        '<p class="help">' + esc(it.source) + (it.grading ? ' · ' + esc(it.grading) : '') + (it.repeat && it.repeat > 1 ? ' · يُقال ' + digits(it.repeat, N()) + ' مرات' : '') + '</p></div>' +
        (it.explanation ? '<div class="card"><h2>الفائدة</h2><p>' + esc(it.explanation) + '</p><p class="help">' + esc(it.explanationSource || '') + '</p></div>' : '') +
        taf.map((t) => '<div class="card"><h2>' + esc(TAFSIR_NAMES_AR[(t.book || 'sadi') as 'sadi'] || 'التفسير') + '</h2><p>' + esc(t.text) + '</p><p class="help">' + esc(t.source) + '</p></div>').join('') +
        (it.note ? '<p class="help">' + esc(it.note) + '</p>' : '') +
        '<div class="btns"><button class="btn ' + (on ? 'ghost' : 'primary') + '" data-a="toggleContent" data-id="' + esc(it.id) + '" data-show="' + (on ? '0' : '1') + '">' + (on ? 'إخفاء من الشاشة' : 'إظهار على الشاشة') + '</button>' +
        '<button class="btn ghost" data-a="pinContent" data-id="' + esc(it.id) + '" data-pin="' + (it.pinned ? '0' : '1') + '">' + (it.pinned ? 'إلغاء التثبيت' : 'تثبيت') + '</button>' +
        (it.origin === 'builtin' ? '' : '<button class="btn ghost" data-a="openContent" data-id="' + esc(it.id) + '">تعديل</button>') +
        '<button class="btn ghost" data-a="close">إغلاق</button></div>';
    }
  } else if (sh.kind === 'iqToday') {
    const id = sh.data as PrayerId;
    const d = buildDaySchedule(c.settings, localEpochDay(tvNow(), OFF()), c.overrides);
    const ov = c.overrides.find((o) => o.date === d.date && o.prayer === id && o.kind === 'iqamaTime') as any;
    const cur = new Date(d.prayers[id].iqama + OFF() * 60000).toISOString().slice(11, 16);
    h = '<h2>إقامة ' + PRAYER_NAMES_AR[id] + ' اليوم فقط</h2><p class="help">يعود الوقت تلقائيًا إلى المعتاد غدًا. الأذان ' + tt(d.prayers[id].adhan) + '.</p>' +
      '<label class="f">اليوم<select id="o_day"><option value="0">اليوم</option><option value="1">غدًا</option><option value="d">تاريخ آخر</option></select></label>' +
      '<label class="f">التاريخ (إذا اخترت تاريخًا آخر)<input id="o_date" type="date"></label>' +
      '<label class="f">وقت الإقامة<input id="o_time" type="time" value="' + (ov ? ov.time : cur) + '"></label>' +
      '<p class="help">تظهر على الشاشة لافتة «تغيّر وقت الإقامة» قبلها بيوم وفي يومها.</p>' +
      '<div class="btns"><button class="btn primary" data-a="saveIqToday" data-p="' + id + '">حفظ</button>' + (ov ? '<button class="btn ghost" data-a="clearIqToday" data-p="' + id + '">الرجوع للمعتاد</button>' : '') + '<button class="btn ghost" data-a="close">إلغاء</button></div>';
  } else if (sh.kind === 'devDate') {
    h = '<h2>تاريخ آخر تجديد لوضع المطوّر</h2><label class="f">التاريخ<input id="dv_date" type="date" value="' + todayIso() + '"></label>' +
      '<div class="btns"><button class="btn primary" data-a="saveDevDate">حفظ</button><button class="btn ghost" data-a="close">إلغاء</button></div>';
  } else if (sh.kind === 'pin') {
    h = '<h2>تغيير الرمز السري</h2><label class="f">الرمز الحالي<input id="p_old" class="pinbox" type="password" inputmode="numeric" maxlength="8"></label>' +
      '<label class="f">الرمز الجديد<input id="p_new" class="pinbox" type="password" inputmode="numeric" maxlength="8"></label>' +
      '<label class="f">أعد الرمز الجديد<input id="p_new2" class="pinbox" type="password" inputmode="numeric" maxlength="8"></label>' +
      '<p class="help">بعد التغيير تخرج كل الجوالات الأخرى وتحتاج الرمز الجديد.</p>' +
      '<div class="btns"><button class="btn primary" data-a="savePin">تغيير</button><button class="btn ghost" data-a="close">إلغاء</button></div>';
  } else if (sh.kind === 'confirm') {
    h = '<h2>' + esc(sh.data.title) + '</h2><p class="help">' + esc(sh.data.text) + '</p><div class="btns"><button class="btn danger" data-a="confirmYes">' + esc(sh.data.yes) + '</button><button class="btn ghost" data-a="close">إلغاء</button></div>';
  } else if (sh.kind === 'log') {
    const ev = (S.status && S.status.health && S.status.health.recent) || [];
    h = '<h2>سجل الموثوقية</h2><div class="mono">' + esc(ev.slice().reverse().map((e: any) => new Date(e.at).toISOString().slice(0, 16).replace('T', ' ') + 'Z  ' + e.type + (e.detail ? '  ' + e.detail : '')).join('\n') || 'لا أحداث بعد') + '</div>' +
      '<button class="btn ghost" data-a="close">إغلاق</button>';
  }
  return '<div class="sheet" data-a="closeBg"><div class="panel" role="dialog" aria-modal="true">' + h + '</div></div>';
}

let pendingConfirm: (() => void) | null = null;
let lessonDates: string[] = [];
function confirmThen(title: string, text: string, yes: string, fn: () => void) {
  pendingConfirm = fn;
  S.sheet = { kind: 'confirm', data: { title, text, yes } };
  render();
}

/* ---------------- live preview ---------------- */
function lookForm(): DisplayConfig {
  const c = S.config!;
  const pick = document.querySelector('input[name=lk_font]:checked') as HTMLInputElement | null;
  const look = { textFont: (pick ? pick.value : 'amiri') as TextFont, textScale: intVal('lk_ts'), explanationScale: intVal('lk_es'), clockScale: intVal('lk_cs'), tilesScale: intVal('lk_tls'), nameScale: intVal('lk_ns'), autoDuration: checked('lk_auto'), announcementSeconds: intVal('lk_ann'), adhkarSeconds: intVal('lk_adh'),
    logoPlacement: (val('lk_logo') || c.display.look.logoPlacement) as LookConfig['logoPlacement'], logoScale: intVal('lk_ls') || c.display.look.logoScale };
  const layout = { day: (val('lk_lday') || c.display.layout.day) as LayoutId, night: (val('lk_lnight') || c.display.layout.night) as LayoutId };
  const orientation = (val('lk_orient') || c.display.orientation || 'landscape') as DisplayConfig['orientation'];
  return { ...c.display, rotateSeconds: intVal('d_rot') || c.display.rotateSeconds, look, layout, orientation };
}
let previewTimer: ReturnType<typeof setTimeout> | null = null;
async function sendPreview(d: DisplayConfig | null) {
  try { await call('/api/preview', { display: d }); } catch (e) { /* the TV shows the change on save anyway */ }
}
function schedulePreview() {
  lookDirty = true;
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(() => { previewTimer = null; void sendPreview(lookForm()); }, 250);
}
document.addEventListener('input', (e) => { const t = e.target as HTMLElement; if (t && t.id && /^lk_|^d_rot$/.test(t.id)) schedulePreview(); });
document.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t && (t.name === 'lk_font' || /^lk_/.test(t.id || ''))) schedulePreview(); });

/* ---------------- actions ---------------- */
async function action(a: string, el: HTMLElement) {
  const c = S.config;
  const id = el.getAttribute('data-id') || '';
  const pid = el.getAttribute('data-p') as PrayerId;
  switch (a) {
    case 'retry': await start(); return;
    case 'pinSetup': await doLogin(true); return;
    case 'pinLogin': await doLogin(false); return;
    case 'close': S.sheet = null; render(); return;
    case 'closeBg': return;
    case 'confirmYes': { const f = pendingConfirm; pendingConfirm = null; S.sheet = null; if (f) f(); return; }
  }
  if (!c) return;
  const now = tvNow();
  let st: ReturnType<typeof computeState> | null = null;
  try { st = computeState(c.settings, c.overrides, now); } catch (e) { st = null; }
  switch (a) {
    case 'startIqama':
      if (st && st.prayer) { const p = st.prayer; const day = isoDate(st.today.epochDay); confirmThen('بدء الإقامة الآن؟', 'تنتقل الشاشة إلى الإقامة ثم شاشة الصلاة لصلاة ' + PRAYER_NAMES_AR[p] + '.', 'ابدأ الإقامة', () => { void op({ op: 'override.add', override: { kind: 'startIqamaNow', date: day, prayer: p, at: tvNow() } }, 'بدأت الإقامة'); }); }
      return;
    case 'endPrayer':
      if (st && st.prayer) { const p = st.prayer; const day = isoDate(st.today.epochDay); confirmThen('انتهت الصلاة؟', 'تعود الشاشة إلى أذكار بعد الصلاة ثم العرض المعتاد.', 'انتهت الصلاة', () => { void op({ op: 'override.add', override: { kind: 'endPrayerNow', date: day, prayer: p, at: tvNow() } }, 'تم'); }); }
      return;
    case 'urgent': S.sheet = { kind: 'urgent' }; render(); return;
    case 'urgentOff': await op({ op: 'urgent', urgent: null }, 'أُوقف التنبيه'); return;
    case 'saveUrgent': {
      const text = val('u_text').trim();
      if (!text) { toast('اكتب نص التنبيه', true); return; }
      await op({ op: 'urgent', urgent: { text, until: tvNow() + intVal('u_dur') * 60000 } }, 'التنبيه ظاهر على الشاشة');
      return;
    }
    case 'newAnn': S.tab = 'ann'; S.sheet = { kind: 'ann' }; render(); return;
    case 'editAnn': S.sheet = { kind: 'ann', data: c.announcements.find((x) => x.id === id) }; render(); return;
    case 'newLesson': lessonDates = []; S.sheet = { kind: 'lesson' }; render(); return;
    case 'editLesson': { const l = c!.lessons.find((x) => x.id === id); lessonDates = l ? l.dates.slice() : []; S.sheet = { kind: 'lesson', data: l }; render(); return; }
    case 'lessonAddDate': {
      const d = val('l_date');
      if (!d) { toast('اختر التاريخ أولًا', true); return; }
      if (!lessonDates.includes(d)) lessonDates.push(d);
      lessonDates.sort();
      const el2 = document.getElementById('l_dates'); if (el2) el2.textContent = lessonDates.join('، ');
      return;
    }
    case 'saveLesson': {
      const wd = Array.prototype.slice.call(document.querySelectorAll('.l_wd:checked')).map((e: HTMLInputElement) => Number(e.value));
      const item: Lesson = { id: id || uid(), title: val('l_title').trim(), teacher: val('l_teacher').trim(), prayer: val('l_prayer') as PrayerId, weekdays: wd, dates: lessonDates.slice(), startDate: val('l_start'), endDate: val('l_end'), enabled: checked('l_on') };
      if (!item.title) { markField('l_title', true); toast('اكتب عنوان الدرس', true); return; }
      if (!wd.length && !item.dates.length) { toast('اختر أيام الدرس أو أضف تاريخه', true); return; }
      await op({ op: 'lesson.upsert', item }, 'حُفظ الدرس');
      return;
    }
    case 'delLesson': confirmThen('حذف الدرس؟', 'لا يمكن التراجع.', 'حذف', () => { void op({ op: 'lesson.delete', id }, 'حُذف'); }); return;
    case 'twFillJuz':
      document.querySelectorAll('.tw_r').forEach((e, i) => { const inp = e as HTMLInputElement; if (!inp.value.trim()) inp.value = 'الجزء ' + digits(i + 1, N()); });
      toast('عُبّئت الليالي الفارغة، اضغط حفظ التراويح');
      return;
    case 'saveTarawih': {
      const r = Array.prototype.slice.call(document.querySelectorAll('.tw_r')) as HTMLInputElement[];
      const im = Array.prototype.slice.call(document.querySelectorAll('.tw_i')) as HTMLInputElement[];
      const nights = r.map((x, i) => ({ reading: x.value.trim(), imam: (im[i] ? im[i]!.value : '').trim() }));
      await op({ op: 'tarawih', tarawih: { enabled: checked('tw_on'), imam: val('tw_imam').trim(), qiyamTime: val('tw_qiyam'), nights } }, 'حُفظت التراويح');
      return;
    }
    case 'saveAnn': {
      const old = c.announcements.find((x) => x.id === id);
      const item: Announcement = { id: id || uid(), title: val('a_title').trim(), text: val('a_text').trim(), startDate: val('a_start'), endDate: val('a_end'), enabled: checked('a_on'), createdAt: old ? old.createdAt : 0 };
      await op({ op: 'announcement.upsert', item }, 'حُفظ الإعلان');
      return;
    }
    case 'delAnn': confirmThen('حذف الإعلان؟', 'لا يمكن التراجع.', 'حذف', () => { void op({ op: 'announcement.delete', id }, 'حُذف'); }); return;
    case 'newContent': S.sheet = { kind: 'content' }; render(); return;
    case 'viewContent': S.sheet = { kind: 'viewContent', data: id }; render(); return;
    case 'openContent': S.sheet = { kind: 'content', data: c.content.find((x) => x.id === id) }; render(); return;
    case 'saveContent': {
      const text = val('c_text').trim(); const src = val('c_src').trim();
      if (!text) { markField('c_text', true); toast('اكتب النص', true); return; }
      if (!src) { markField('c_src', true); toast('اكتب المصدر: الكتاب ورقم الحديث، أو السورة والآية', true); return; }
      const months = Array.prototype.slice.call(document.querySelectorAll('.c_month:checked')).map((e: HTMLInputElement) => Number(e.value));
      const prayers = Array.prototype.slice.call(document.querySelectorAll('.c_pr:checked')).map((e: HTMLInputElement) => e.value as PrayerId);
      const item: ContentItem = { id: id || uid(), kind: val('c_kind') as ContentKind, text, source: src, status: checked('c_on') ? 'active' : 'hidden' };
      const g = val('c_grade').trim(); if (g) item.grading = g;
      if (months.length) item.months = months;
      if (prayers.length) item.prayers = prayers;
      const occasions = Array.prototype.slice.call(document.querySelectorAll('.c_occ:checked')).map((e: HTMLInputElement) => e.value as Occasion);
      if (occasions.length) item.occasions = occasions;
      const cat = val('c_cat'); if (cat) item.category = cat as ContentCategory;
      const title = val('c_title').trim(); if (title) item.title = title;
      const narr = val('c_narr').trim(); if (narr) item.narrator = narr;
      const rep = intVal('c_rep'); if (rep > 1) item.repeat = rep;
      item.priority = intVal('c_pri') as 1 | 2 | 3;
      if (checked('c_pin')) item.pinned = true;
      const sd = val('c_start'); if (sd) item.startDate = sd;
      const ed = val('c_end'); if (ed) item.endDate = ed;
      const ex = val('c_expl').trim(); const exs = val('c_explsrc').trim();
      if (ex && !exs) { markField('c_explsrc', true); toast('اكتب مصدر الفائدة', true); return; }
      if (ex) { item.explanation = ex; item.explanationSource = exs; }
      await op({ op: 'content.upsert', item }, item.status === 'active' ? 'حُفظ ويظهر على الشاشة' : 'حُفظ (مخفي)');
      return;
    }
    case 'toggleContent': await op({ op: 'content.show', id, show: el.getAttribute('data-show') === '1' }, el.getAttribute('data-show') === '1' ? 'يظهر على الشاشة' : 'أُخفي'); return;
    case 'pinContent': await op({ op: 'content.pin', id, pinned: el.getAttribute('data-pin') === '1' }, el.getAttribute('data-pin') === '1' ? 'ثُبّت' : 'أُلغي التثبيت'); return;
    case 'saveDayRem': {
      const on = Array.prototype.slice.call(document.querySelectorAll('.dr_on:checked')).map((e: HTMLInputElement) => e.value);
      const d = {} as Record<DayCardId, boolean>;
      for (const k of DAY_CARD_IDS) d[k] = on.includes(k);
      await op({ op: 'dayReminders', dayReminders: d }, 'حُفظ تذكير الأيام الفاضلة');
      return;
    }
    case 'savePrefs': {
      const on = Array.prototype.slice.call(document.querySelectorAll('.sp_cat:checked')).map((e: HTMLInputElement) => e.value);
      await op({ op: 'contentPrefs', prefs: { auto: checked('sp_auto'), categoriesOff: CONTENT_CATEGORIES.filter((k) => !on.includes(k)), morningMinutesAfterSunrise: intVal('sp_morning'), suhoorMinutes: intVal('sp_suhoor'), rotation: val('sp_rot') as 'continuous', perPeriod: intVal('sp_per'), tafsir: val('sp_taf') as 'auto', hadithExplanations: checked('sp_hex') } }, 'حُفظت الجدولة');
      return;
    }
    case 'delContent': confirmThen('حذف النص؟', 'لا يمكن التراجع.', 'حذف', () => { void op({ op: 'content.delete', id }, 'حُذف'); }); return;
    case 'iqToday': S.sheet = { kind: 'iqToday', data: pid }; render(); return;
    case 'saveIqToday': {
      const dsel = val('o_day');
      const date = dsel === 'd' ? val('o_date') : isoDate(localEpochDay(tvNow(), OFF()) + Number(dsel));
      if (!date) { toast('اختر التاريخ', true); return; }
      await op({ op: 'override.add', override: { kind: 'iqamaTime', date, prayer: pid, time: val('o_time') } }, 'عُدّلت الإقامة ليوم ' + date);
      return;
    }
    case 'iqDelay': {
      const m = Number(el.getAttribute('data-m'));
      await op({ op: 'override.add', override: iqamaDelay(c!, localEpochDay(tvNow(), OFF()), pid, m) }, 'أُخّرت إقامة ' + PRAYER_NAMES_AR[pid] + ' ' + digits(m, N()) + ' دقائق');
      return;
    }
    case 'clearIqToday': await op({ op: 'override.clear', date: todayIso(), prayer: pid }, 'عادت للمعتاد'); return;
    case 'saveSettings': {
      const s = readSettings();
      const errs = validateSettings(s);
      if (errs.length) { const e = document.getElementById('setErr'); if (e) e.textContent = errs.map((x) => fieldName(x.path) + x.message).join(' · '); toast('راجع القيم: ' + fieldName(errs[0]!.path) + errs[0]!.message, true); return; }
      await op({ op: 'settings', settings: s }, 'حُفظت إعدادات الصلاة');
      return;
    }
    case 'removeLogo2':
      confirmThen('حذف النسخة الثانية؟', 'يبقى الشعار الأول وحده.', 'حذف', () => { void op({ op: 'logo', logo: null, second: true }, 'حُذفت النسخة الثانية'); });
      return;
    case 'removeLogo':
      confirmThen('حذف الشعار؟', c && c.logo2 ? 'تصبح النسخة الثانية هي الشعار.' : 'يعود اسم المسجد وحده على الشاشة.', 'حذف', () => { void op({ op: 'logo', logo: null }, 'حُذف الشعار'); });
      return;
    case 'saveMosque':
      await op({ op: 'mosque', mosque: { name: val('m_name'), subtitle: val('m_sub'), notice: val('m_notice'), khutbahTitle: val('m_kt'), khatib: val('m_kb') } });
      return;
    case 'saveDisplay': {
      const d: DisplayConfig = { theme: val('d_theme') as DisplayConfig['theme'], dayTheme: val('d_day') as DisplayConfig['dayTheme'], nightTheme: val('d_night') as DisplayConfig['nightTheme'], numerals: val('d_num') as DisplayConfig['numerals'], clock24: checked('d_24'), showSeconds: checked('d_sec'), showLastThird: checked('d_lt'), rotateSeconds: intVal('d_rot'), weather: { enabled: checked('d_wx') }, sound: c.display.sound, look: c.display.look, layout: c.display.layout, orientation: c.display.orientation };
      await op({ op: 'display', display: d });
      return;
    }
    case 'demo':
      try {
        const j = await call('/api/demo', { scenario: el.getAttribute('data-k'), ramadan: checked('dm_ram'), friday: checked('dm_fri') });
        toast(j.delivered ? (el.getAttribute('data-k') === 'stop' ? 'انتهت التجربة' : 'تظهر الآن على الشاشة') : 'الشاشة غير متصلة الآن', !j.delivered);
      } catch (e) { toast((e as Error).message, true); }
      return;
    case 'saveLook':
    case 'resetLook': {
      const d = a === 'resetLook' ? { ...c!.display, rotateSeconds: 20, look: { ...defaultLook(), logoPlacement: c!.display.look.logoPlacement, logoScale: c!.display.look.logoScale }, layout: { day: 'a' as LayoutId, night: 'a' as LayoutId } } : lookForm();
      lookDirty = false;
      await op({ op: 'display', display: d }, a === 'resetLook' ? 'عاد شكل العرض للافتراضي' : 'حُفظ شكل العرض');
      void sendPreview(null);
      return;
    }
    case 'cancelLook': {
      lookDirty = false;
      void sendPreview(null);
      render();
      toast('أُلغيت المعاينة');
      return;
    }
    case 'saveSound':
      await op({ op: 'display', display: { ...c.display, sound: { alertOn: checked('s_aon'), alertVolume: intVal('s_avol'), iqamaOn: checked('s_ion'), iqamaVolume: intVal('s_ivol'), iqamaTone: (val('s_itone') || 'twochimes') as IqamaTone,
        triggers: { adhan: checked('s_tadhan'), urgent: checked('s_turgent'), announcement: checked('s_tann'), iqamaSoon: checked('s_tsoon') } } } }, 'حُفظت الأصوات');
      return;
    case 'testSound':
      try {
        const k = el.getAttribute('data-k');
        const j = await call('/api/sound-test', { kind: k, volume: intVal(k === 'iqama' ? 's_ivol' : 's_avol'), tone: k === 'iqama' ? val('s_itone') : undefined });
        toast(j.delivered ? 'تُعزف الآن على التلفاز' : 'الشاشة غير متصلة الآن', !j.delivered);
      } catch (e) { toast((e as Error).message, true); }
      return;
    case 'useGps':
      if (!navigator.geolocation) { toast('الجوال لا يدعم تحديد الموقع هنا', true); return; }
      navigator.geolocation.getCurrentPosition((p) => {
        (document.getElementById('l_lat') as HTMLInputElement).value = p.coords.latitude.toFixed(4);
        (document.getElementById('l_lon') as HTMLInputElement).value = p.coords.longitude.toFixed(4);
        toast('أُخذ الموقع، اضغط حفظ');
      }, () => toast('تعذّر تحديد الموقع (المتصفح يطلب https غالبًا). اكتب الإحداثيات يدويًا', true));
      return;
    case 'saveLoc': {
      const s: Settings = JSON.parse(JSON.stringify(c.settings));
      s.location.city = val('l_city').trim() || s.location.city;
      s.location.latitude = parseFloat(val('l_lat'));
      s.location.longitude = parseFloat(val('l_lon'));
      confirmThen('تغيير موقع الحساب؟', 'ستتغير كل أوقات الصلاة على الشاشة.', 'حفظ الموقع', () => { void op({ op: 'settings', settings: s }, 'حُفظ الموقع'); });
      return;
    }
    case 'syncClock':
      await measureSkew();
      confirmThen('ضبط وقت الشاشة من جوالك؟', 'تأكد أن وقت جوالك صحيح. ستُصحّح الشاشة بفارق ' + fmtSkew(S.serverSkewMs) + '.', 'اضبط الوقت', () => { void op({ op: 'clock.offset', offsetMs: -S.serverSkewMs }, 'ضُبط وقت الشاشة'); });
      return;
    case 'clearClock': await op({ op: 'clock.offset', offsetMs: 0 }, 'أُلغي التصحيح'); return;
    case 'devToday': await op({ op: 'devMode.renewed', at: tvNow() }, 'سُجّل التجديد'); return;
    case 'devDate': S.sheet = { kind: 'devDate' }; render(); return;
    case 'saveDevDate': {
      const v = val('dv_date');
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
      if (!m) { toast('اختر تاريخًا', true); return; }
      // Start of that day in mosque time: the exact hour is unknown, so the reminder errs early.
      const at = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, 0, 0) - OFF() * 60000;
      await op({ op: 'devMode.renewed', at }, 'سُجّل التاريخ');
      return;
    }
    case 'changePin': S.sheet = { kind: 'pin' }; render(); return;
    case 'savePin': {
      if (val('p_new') !== val('p_new2')) { toast('الرمزان الجديدان غير متطابقين', true); return; }
      try {
        const j = await call('/api/pin/change', { oldPin: val('p_old'), newPin: val('p_new') });
        session = j.session; LS.set('session', session); S.sheet = null; toast('تغيّر الرمز'); openEvents(); render();
      } catch (e) { toast((e as Error).message === 'wrong pin' ? 'الرمز الحالي غير صحيح' : (e as Error).message, true); }
      return;
    }
    case 'backup': {
      const blob = new Blob([JSON.stringify(backupConfig(c!), null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'thekr-backup-' + todayIso() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      toast('حُفظت النسخة في التنزيلات (الملفات)');
      return;
    }
    case 'logout':
      confirmThen('تسجيل الخروج؟', 'ستحتاج الرمز السري للدخول مرة أخرى.', 'خروج', async () => {
        try { await call('/api/logout', {}); } catch (e) { /* ignore */ }
        session = null; LS.set('session', null); if (es) es.close(); await hello(); render();
      });
      return;
    case 'healthLog': try { const j = await call('/api/status'); S.status = j.status; } catch (e) { /* ignore */ } S.sheet = { kind: 'log' }; render(); return;
  }
}

document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const tabBtn = t.closest('[data-tab]') as HTMLElement | null;
  if (tabBtn) { S.tab = tabBtn.getAttribute('data-tab') as Tab; LS.set('tab', S.tab); S.sheet = null; render(); window.scrollTo(0, 0); return; }
  const btn = t.closest('[data-a]') as HTMLElement | null;
  if (!btn) return;
  const a = btn.getAttribute('data-a')!;
  if (a === 'closeBg') { if (t === btn) { S.sheet = null; render(); } return; }
  if ((btn as HTMLButtonElement).disabled) return;
  void action(a, btn);
});
document.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id !== 'restoreFile' || !t.files || !t.files[0]) return;
  const f = t.files[0];
  const r = new FileReader();
  r.onload = () => {
    let data: unknown;
    try { data = JSON.parse(String(r.result)); } catch (x) { toast('الملف غير صالح', true); return; }
    confirmThen('استعادة النسخة؟', 'ستحل محل كل الإعدادات والإعلانات والنصوص الحالية على الشاشة. الرمز السري لا يتغير.', 'استعادة', () => { void op({ op: 'restore', backup: data }, 'استُعيدت النسخة'); });
  };
  r.readAsText(f);
  t.value = '';
});

/** Shrinks an uploaded logo on the phone so it is small enough to sync to the TV. */
function shrinkLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w0 = img.naturalWidth || 480;
      const h0 = img.naturalHeight || 480;
      const k = Math.min(1, 480 / Math.max(w0, h0));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(w0 * k));
      cv.height = Math.max(1, Math.round(h0 * k));
      cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      // PNG keeps a transparent background; fall back to smaller formats only if needed.
      let out = cv.toDataURL('image/png');
      if (out.length > 400000) out = cv.toDataURL('image/webp', 0.9);
      if (out.length > 400000 || !/^data:image\/(png|webp)/.test(out)) out = cv.toDataURL('image/jpeg', 0.85);
      if (out.length > 400000) reject(new Error('الصورة كبيرة جدًا')); else resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('تعذّرت قراءة الصورة')); };
    img.src = url;
  });
}
document.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if ((t.id !== 'logoFile' && t.id !== 'logoFile2') || !t.files || !t.files[0]) return;
  const f = t.files[0];
  const second = t.id === 'logoFile2';
  t.value = '';
  shrinkLogo(f).then((logo) => op({ op: 'logo', logo, second }, second ? 'رُفعت النسخة الثانية' : 'رُفع الشعار')).catch((x) => toast((x as Error).message, true));
});

// Search filters rows in place (no re-render, so the keyboard stays open).
document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  const pct = t.getAttribute && t.getAttribute('data-pct');
  if (pct) { const o = document.getElementById(pct); if (o) o.textContent = digits(t.value, N()) + '٪'; return; }
  if (t.id !== 'c_q') return;
  const q = t.value.trim().toLowerCase();
  document.querySelectorAll('.crow').forEach((r) => { (r as HTMLElement).style.display = !q || (r.getAttribute('data-q') || '').indexOf(q) >= 0 ? '' : 'none'; });
  if (q) document.querySelectorAll('details.libgrp').forEach((d) => { (d as HTMLDetailsElement).open = true; });
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !session) { const b = document.querySelector('[data-a=pinSetup],[data-a=pinLogin]') as HTMLElement | null; if (b) b.click(); }
});

/* ---------------- live tick ---------------- */
setInterval(() => {
  const el = document.getElementById('pvCount');
  if (el) el.textContent = countdown(Number(el.getAttribute('data-to')) - tvNow(), N());
  const meta = document.getElementById('meta');
  if (meta && S.config) {
    const skew = Math.abs(S.serverSkewMs + S.config.system.clockOffsetMs);
    meta.innerHTML = 'وقت الشاشة <span class="num">' + tt(tvNow()) + '</span> · ' + (skew < 60000 ? 'مطابق لجوالك' : 'يختلف عن جوالك');
  }
}, 1000);
// Refresh status (mode changes, health) every 30 s while open.
setInterval(async () => {
  if (!session || document.hidden) return;
  try { const j = await call('/api/status'); S.status = j.status; S.online = true; } catch (e) { S.online = false; }
  if (!S.sheet && S.tab === 'today') render();
}, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && session) { void start(); } });

async function start() {
  if (!session) { await hello(); render(); return; }
  await Promise.all([loadAll(), measureSkew()]);
  if (!session) { await hello(); render(); return; }
  openEvents();
  render();
}
function route() { render(); }

void start();
