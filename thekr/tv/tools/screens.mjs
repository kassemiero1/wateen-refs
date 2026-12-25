// Renders the TV screen in each state with a headless browser and saves PNGs
// to test/output/. Uses a fixed clock so every state can be reached on demand.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'test/output');
fs.mkdirSync(out, { recursive: true });
const svc = process.env.SVC || 'http://127.0.0.1:1';
const scale = Number(process.env.SCALE || 1);

const R = (y, m, d, hh, mm, ss = 0) => Date.UTC(y, m - 1, d, hh - 3, mm, ss); // Riyadh wall time → epoch
const shots = [
  ['normal-day', R(2026, 12, 16, 12, 30), {}],
  ['normal-night', R(2026, 12, 16, 20, 10), { rotate: 1 }],
  ['adhan', R(2026, 12, 16, 14, 47, 40), {}],
  ['iqama-countdown', R(2026, 12, 16, 14, 55, 12), {}],
  ['iqama', R(2026, 12, 16, 15, 7, 20), {}],
  ['prayer', R(2026, 12, 16, 15, 12), {}],
  ['adhkar', R(2026, 12, 16, 15, 21), {}],
  ['friday-khutbah', R(2026, 12, 18, 11, 58), {}],
  ['ramadan', R(2027, 2, 15, 13, 0), {}],
  ['devmode-warning', R(2026, 12, 16, 12, 30), { devMode: R(2026, 11, 8, 12, 0) }],
  ['overlay', R(2026, 12, 16, 12, 30), { overlay: '1' }],
  ['diagnostics', R(2026, 12, 16, 12, 30), { overlay: 'diag' }],
  ['theme-mihrab', R(2026, 12, 16, 12, 30), { theme: 'mihrab' }],
  ['theme-hajar', R(2026, 12, 16, 12, 30), { theme: 'hajar' }],
  ['with-content', R(2026, 12, 16, 12, 30), { sample: true }],
  ['tarawih', R(2027, 2, 15, 13, 0), { tarawih: true, pick: 'صلاة التراويح' }],
  ['lesson', R(2026, 12, 21, 13, 0), { lesson: true, pick: 'درس اليوم' }],
  ['suhoor', R(2027, 2, 7, 21, 40), { tarawih: true, pick: 'الإمساك' }],
  ['look-naskh', R(2026, 12, 16, 20, 10), { look: { textFont: 'naskh', textScale: 120, explanationScale: 90, clockScale: 80, tilesScale: 90, nameScale: 120, autoDuration: true, announcementSeconds: 20, adhkarSeconds: 15 } }],
  ['look-scheherazade', R(2026, 12, 16, 12, 30), { look: { textFont: 'scheherazade', textScale: 100, explanationScale: 100, clockScale: 100, tilesScale: 100, nameScale: 100, autoDuration: true, announcementSeconds: 20, adhkarSeconds: 15 } }],
  ['split-text', R(2026, 12, 16, 12, 30), { split: true, pick: 'يليه' }],
  ['split-expl', R(2026, 12, 16, 12, 30), { split: true, pick: 'التفسير ·' }],
  ['adhkar-lesson', R(2026, 12, 21, 17, 32), { lesson: true }],
  ['layout-b', R(2026, 12, 16, 20, 10), { layout: 'b' }],
  ['layout-c', R(2026, 12, 16, 20, 10), { layout: 'c' }],
  ['layout-d', R(2026, 12, 16, 20, 10), { layout: 'd' }],
  ['layout-b-day', R(2026, 12, 16, 12, 30), { layout: 'b', sample: true }],
  ['layout-c-day', R(2026, 12, 16, 12, 30), { layout: 'c', sample: true }],
  ['layout-d-day', R(2026, 12, 16, 12, 30), { layout: 'd', sample: true }],
  ['layout-b-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'b' }],
  ['layout-c-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'c' }],
  ['layout-d-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'd' }],
  ['layout-c-adhkar', R(2026, 12, 16, 15, 21), { layout: 'c' }],
  ['layout-d-adhkar', R(2026, 12, 16, 15, 21), { layout: 'd' }],
  ['layout-d-split', R(2026, 12, 16, 12, 30), { layout: 'd', split: true, pick: 'يليه' }],
  ['layout-d-split-expl', R(2026, 12, 16, 12, 30), { layout: 'd', split: true, pick: 'التفسير ·' }],
  ['layout-b-split', R(2026, 12, 16, 12, 30), { layout: 'b', split: true, pick: 'يليه' }],
  ['layout-d-friday', R(2026, 12, 18, 11, 58), { layout: 'd' }],
  ['layout-d-devmode', R(2026, 12, 16, 12, 30), { layout: 'd', devMode: R(2026, 11, 8, 12, 0) }],
  ['logo-beside', R(2026, 12, 16, 20, 10), { logo: 'beside' }],
  ['logo-replace', R(2026, 12, 16, 12, 30), { logo: 'replace', logoScale: 130 }],
  ['logo2-day', R(2026, 12, 16, 12, 30), { logo: 'beside', logoTone: 'both' }],
  ['logo2-night', R(2026, 12, 16, 20, 10), { logo: 'beside', logoTone: 'both' }],
  ['logo1-black-night', R(2026, 12, 16, 20, 10), { logo: 'beside', logoTone: 'black' }],
  ['logorep-a', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'a' }],
  ['logorep-b', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'b' }],
  ['logorep-c', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'c' }],
  ['logorep-d', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'd' }],
  ['logorep-h', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'h' }],
  ['logorep-v1', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'v1', orient: 'portrait-right' }],
  ['logorep-v2', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'v2', orient: 'portrait-right' }],
  ['logorep-v3', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'v3', orient: 'portrait-right' }],
  ['logorep-v4', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'v4', orient: 'portrait-right' }],
  ['logorep-v5', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'v5', orient: 'portrait-right' }],
  ['logorep-v6', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'v6', orient: 'portrait-right' }],
  ['logorep-v7', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'v7', orient: 'portrait-right' }],
  ['logo-layout-b', R(2026, 12, 16, 20, 10), { logo: 'beside', layout: 'b' }],
  ['logo-layout-c', R(2026, 12, 16, 12, 30), { logo: 'beside', layout: 'c' }],
  ['logo-layout-d', R(2026, 12, 16, 20, 10), { logo: 'replace', layout: 'd' }],
  ['day-monday', R(2026, 12, 21, 13, 0), { pick: 'صيام يوم الاثنين' }],
  ['day-white', R(2026, 12, 21, 20, 30), { pick: 'الأيام البيض' }],
  ['day-arafah', R(2027, 5, 15, 9, 0), { pick: 'يوم عرفة' }],
  ['day-ashura', R(2027, 6, 15, 9, 0), { pick: 'يوم عاشوراء' }],
  ['day-white-v1', R(2026, 12, 22, 9, 0), { pick: 'الأيام البيض', layout: 'v1', orient: 'portrait-right' }],
  ['day-thursday', R(2026, 12, 24, 13, 0), { pick: 'صيام يوم الخميس' }],
  ['day-dhulhijja10', R(2027, 5, 9, 10, 0), { pick: 'عشر ذي الحجة' }],
  ['tirmidhi-grade', R(2027, 2, 20, 13, 0), { pick: 'قال الترمذي', cats: ['month'], steps: 160 }],
  ['adab-neighbour', R(2026, 12, 16, 12, 30), { pick: 'بالجار' }],
  ['h-night', R(2026, 12, 16, 20, 10), { layout: 'h' }],
  ['h-day', R(2026, 12, 16, 12, 30), { layout: 'h', sample: true }],
  ['h-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'h' }],
  ['h-adhkar', R(2026, 12, 16, 15, 21), { layout: 'h' }],
  ['h-split', R(2026, 12, 16, 12, 30), { layout: 'h', split: true, pick: 'يليه' }],
  ['h-split-expl', R(2026, 12, 16, 12, 30), { layout: 'h', split: true, pick: 'التفسير ·' }],
  ['h-devmode', R(2026, 12, 16, 12, 30), { layout: 'h', devMode: R(2026, 11, 8, 12, 0) }],
  ['h-logo', R(2026, 12, 16, 20, 10), { layout: 'h', logo: 'beside' }],
  ['v2-night', R(2026, 12, 16, 20, 10), { layout: 'v2', orient: 'portrait-right' }],
  ['v2-day', R(2026, 12, 21, 12, 30), { layout: 'v2', orient: 'portrait-right', sample: true, lesson: true }],
  ['v2-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'v2', orient: 'portrait-right' }],
  ['v2-split', R(2026, 12, 16, 12, 30), { layout: 'v2', orient: 'portrait-right', split: true, pick: 'التفسير ·' }],
  ['v3-night', R(2026, 12, 16, 20, 10), { layout: 'v3', orient: 'portrait-right' }],
  ['v3-day', R(2026, 12, 21, 12, 30), { layout: 'v3', orient: 'portrait-right', sample: true, lesson: true }],
  ['v3-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'v3', orient: 'portrait-right' }],
  ['v3-split', R(2026, 12, 16, 12, 30), { layout: 'v3', orient: 'portrait-right', split: true, pick: 'التفسير ·' }],
  ['v4-night', R(2026, 12, 16, 20, 10), { layout: 'v4', orient: 'portrait-right' }],
  ['v4-day', R(2026, 12, 21, 12, 30), { layout: 'v4', orient: 'portrait-right', sample: true, lesson: true }],
  ['v4-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'v4', orient: 'portrait-right' }],
  ['v4-split', R(2026, 12, 16, 12, 30), { layout: 'v4', orient: 'portrait-right', split: true, pick: 'التفسير ·' }],
  ['v5-night', R(2026, 12, 16, 20, 10), { layout: 'v5', orient: 'portrait-right' }],
  ['v5-day', R(2026, 12, 21, 12, 30), { layout: 'v5', orient: 'portrait-right', sample: true, lesson: true }],
  ['v5-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'v5', orient: 'portrait-right' }],
  ['v5-split', R(2026, 12, 16, 12, 30), { layout: 'v5', orient: 'portrait-right', split: true, pick: 'التفسير ·' }],
  ['v6-night', R(2026, 12, 16, 20, 10), { layout: 'v6', orient: 'portrait-right' }],
  ['v6-day', R(2026, 12, 21, 12, 30), { layout: 'v6', orient: 'portrait-right', sample: true, lesson: true }],
  ['v6-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'v6', orient: 'portrait-right' }],
  ['v6-split', R(2026, 12, 16, 12, 30), { layout: 'v6', orient: 'portrait-right', split: true, pick: 'التفسير ·' }],
  ['v7-night', R(2026, 12, 16, 20, 10), { layout: 'v7', orient: 'portrait-right' }],
  ['v7-day', R(2026, 12, 21, 12, 30), { layout: 'v7', orient: 'portrait-right', sample: true, lesson: true }],
  ['v7-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'v7', orient: 'portrait-right' }],
  ['v7-split', R(2026, 12, 16, 12, 30), { layout: 'v7', orient: 'portrait-right', split: true, pick: 'التفسير ·' }],
  ['v1-night', R(2026, 12, 16, 20, 10), { layout: 'v1', orient: 'portrait-right' }],
  ['v1-day', R(2026, 12, 16, 12, 30), { layout: 'v1', orient: 'portrait-right', sample: true }],
  ['v1-left', R(2026, 12, 16, 12, 30), { layout: 'v1', orient: 'portrait-left' }],
  ['v1-iqama', R(2026, 12, 16, 14, 55, 12), { layout: 'v1', orient: 'portrait-right' }],
  ['v1-adhkar', R(2026, 12, 16, 15, 21), { layout: 'v1', orient: 'portrait-right' }],
  ['v1-prayer', R(2026, 12, 16, 15, 12), { layout: 'v1', orient: 'portrait-right' }],
  ['v1-friday', R(2026, 12, 18, 11, 58), { layout: 'v1', orient: 'portrait-right' }],
  ['v1-split', R(2026, 12, 16, 12, 30), { layout: 'v1', orient: 'portrait-right', split: true, pick: 'يليه' }],
  ['v1-overlay', R(2026, 12, 16, 12, 30), { layout: 'v1', orient: 'portrait-right', overlay: '1' }],
  ['v1-logo', R(2026, 12, 16, 20, 10), { layout: 'v1', orient: 'portrait-right', logo: 'beside' }],
  ['new-taraweeh-1', R(2027, 2, 15, 13, 0), { cats: ['origins'], pick: '١ من ٤' }],
  ['new-taraweeh-2', R(2027, 2, 15, 13, 0), { cats: ['origins'], pick: '٢ من ٤' }],
  ['new-adhan', R(2026, 12, 16, 12, 30), { cats: ['origins'], pick: 'كيف بدأ الأذان (٢' }],
  ['new-yusuf', R(2026, 12, 16, 12, 30), { cats: ['prophets'], pick: 'قصة يوسف' }],
  ['new-qa-question', R(2026, 12, 16, 10, 30), { cats: ['qa'], pick: 'سؤال قبل' }],
  ['new-qa-answer', R(2026, 12, 16, 13, 0), { cats: ['qa'], pick: 'جواب سؤال' }],
  ['new-daily', R(2026, 12, 16, 12, 30), { cats: ['series'], pick: 'الجزء' }],
  ['new-mistakes', R(2026, 12, 16, 12, 30), { cats: ['mistakes'] }],
  ['new-kids', R(2026, 12, 16, 20, 10), { cats: ['kids'] }],
];
const b64 = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'test/fixtures/' + f)).toString('base64');
const LOGO = b64('sample-logo.png');
const LOGO_BLACK = b64('sample-logo-black.png');
const LOGO_WHITE = b64('sample-logo-white.png');
const only = process.argv[2];

const browser = await chromium.launch();
for (const [name, at, o] of shots) {
  if (only && !name.includes(only)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/127\.0\.0\.1:1|ERR_CONNECTION|Failed to load resource|open-meteo/.test(m.text())) errors.push(m.text()); });
  await page.clock.setFixedTime(at);
  if (o.logo) o.logoData = o.logoTone === 'black' || o.logoTone === 'both' ? LOGO_BLACK : LOGO;
  if (o.logoTone === 'both') o.logo2Data = LOGO_WHITE;
  await page.addInitScript((o) => {
    const c = { version: 1, rev: 1, mosque: { name: 'جامع الشيخ محمد بن عبدالعزيز الجميح', subtitle: 'الرياض', notice: 'نرجو إغلاق الجوال قبل الدخول', khutbahTitle: o.sample ? '[عنوان الخطبة يكتبه المسجد]' : '', khatib: '' } };
    c.display = { theme: o.theme || 'auto', dayTheme: 'jidar', nightTheme: 'sajjad', numerals: 'arabic', clock24: false, showSeconds: true, showLastThird: true, rotateSeconds: o.rotate ? 1000 : 20, weather: { enabled: true } };
    c.system = { devModeRenewedAt: o.devMode || null, pinHash: null, pinSalt: null, sessions: [], pairToken: null, clockOffsetMs: 0 };
    if (o.sample) {
      c.announcements = [{ id: 'a1', title: 'درس أسبوعي', text: '[مثال إعلان: درس بعد صلاة المغرب يوم الاثنين]', startDate: '', endDate: '', enabled: true, createdAt: 1 }];
      c.content = [{ id: 'x', kind: 'reminder', text: '[نص تجريبي للاختبار فقط، ليس نصًا شرعيًا]', source: '[المصدر]', status: 'approved', approvedBy: 'اختبار', approvedAt: '2026-12-16' }];
    }
    if (o.look) c.display.look = o.look;
    if (o.layout) c.display.layout = { day: o.layout, night: o.layout };
    if (o.orient) c.display.orientation = o.orient;
    if (o.logo) { c.logo = o.logoData; c.logo2 = o.logo2Data || null; c.display.look = { ...(c.display.look || {}), logoPlacement: o.logo, logoScale: o.logoScale || 100 }; }
    if (o.split) {
      c.contentPrefs = { auto: false, categoriesOff: ['quran','tafsir','hadith','nawawi40','tawhid','athar','fatawa','adhkar','month','sunnah','night','prayer'], morningMinutesAfterSunrise: 120, suhoorMinutes: 60, rotation: 'continuous', perPeriod: 6, tafsir: 'mukhtasar', hadithExplanations: true };
      c.content = [{ id: 'sp1', kind: 'ayah', category: 'reminder', text: '[نص تجريبي طويل للاختبار فقط] '.repeat(9), source: '[المصدر]', status: 'active', explanation: '[شرح تجريبي طويل للاختبار فقط] '.repeat(14), explanationSource: '[مصدر الشرح]' }];
    }
    if (o.cats) {
      const all = ['quran','tafsir','hadith','nawawi40','tawhid','athar','fatawa','adhkar','month','sunnah','night','prayer','reminder','adab','days','origins','mistakes','masjid','virtues','names','prophets','shamail','sahaba','qa','series','kids'];
      c.contentPrefs = { auto: false, categoriesOff: all.filter((k) => !o.cats.includes(k)), morningMinutesAfterSunrise: 120, suhoorMinutes: 60, rotation: 'continuous', perPeriod: 50, tafsir: 'mukhtasar', hadithExplanations: true };
    }
    if (o.tarawih) c.tarawih = { enabled: true, imam: 'الشيخ [اسم الإمام]', nights: Array.from({ length: 30 }, (_, i) => ({ reading: 'الجزء ' + (i + 1), imam: '' })) };
    if (o.lesson) c.lessons = [{ id: 'l1', title: '[عنوان الدرس]', teacher: '[اسم الشيخ]', prayer: 'maghrib', weekdays: [1], dates: [], startDate: '', endDate: '', enabled: true }];
    localStorage.setItem('thekr.config', JSON.stringify(c));
    localStorage.setItem('thekr.weather', JSON.stringify({ at: Date.now(), temp: 21, feels: 20, code: 2, isDay: true, dust: null }));
  }, o);
  const q = '?svc=' + encodeURIComponent(svc) + (o.overlay ? '&overlay=' + o.overlay : '');
  await page.goto('file://' + path.join(root, 'dist/app/index.html') + q);
  await page.waitForTimeout(o.sample ? 300 : 1200);
  if (o.sample) {
    // Show the announcement card first, then the approved sample.
    await page.evaluate(() => { const t = window.__thekr; const c = t.config; c.display.rotateSeconds = 300; t.config = c; });
    await page.waitForTimeout(900);
  }
  if (o.pick) {
    // Step the clock until the wanted card is on screen.
    for (let i = 0; i < (o.steps || 40); i++) {
      const txt = await page.evaluate(() => document.body.innerText);
      if (txt.includes(o.pick)) break;
      await page.evaluate((k) => window.__thekr.setNowOffset(k * 20000), i + 1);
      await page.waitForTimeout(150);
    }
  }
  await page.screenshot({ path: path.join(out, name + '.png') });
  console.log((errors.length ? '✗ ' : '✓ ') + name + (errors.length ? '  ' + errors.join(' | ') : ''));
  await ctx.close();
}
await browser.close();
