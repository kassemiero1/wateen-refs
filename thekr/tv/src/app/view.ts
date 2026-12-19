// Builds the TV screen from the current state. Pure functions returning HTML
// strings, so the same code runs in tests and on the TV.

import {
  activeAnnouncements, allContent, buildDaySchedule, computeState, devModeStatus, displayableContent,
  lastThirdOfNight, PRAYER_NAMES_AR, themeFor, DAY,
  type ContentItem, type DisplayState, type PrayerId, type ThekrConfig, type ThemeId,
} from '../../../core/src/index.js';
import {
  clockParts, countdown, daysText, digits, esc, gregText, hijriText, localParts, minutesText, timeText,
} from '../shared/format.js';
import { describeWeather, weatherIcon, WEATHER_MAX_AGE_MS, type Weather } from '../shared/weather.js';

export interface ViewInput {
  config: ThekrConfig;
  now: number;
  weather: Weather | null;
  online: boolean;
}

export interface Frame {
  theme: ThemeId;
  prayerScreen: boolean;
  /** Changes only when the centre card's content changes (avoids flicker). */
  mainKey: string;
  mainHtml: string;
  clock: { hm: string; mer: string; sec: string };
  hijri: string;
  greg: string;
  weatherHtml: string;
  next: { label: string; name: string; countdown: string; sub: string };
  sideNoteHtml: string;
  sideNoteKey: string;
  tilesHtml: string;
  tilesKey: string;
  ramadan: boolean;
  friday: boolean;
  state: DisplayState;
}

const PLACEHOLDER_NOTE = 'لم يُضف نص بعد';

function chip(text: string, note?: string) {
  return '<div class="chip-row"><span class="chip">' + esc(text) + '</span>' + (note ? '<span class="chip-note">' + esc(note) + '</span>' : '') + '</div>';
}

function dots(count: number, active: number) {
  if (count <= 1) return '';
  let s = '<div class="dots">';
  for (let i = 0; i < count; i++) s += '<span class="' + (i === active ? 'on' : '') + '"></span>';
  return s + '</div>';
}

/** A clearly marked empty slot: no religious text is ever invented. */
function pendingSlot(title: string, detail: string) {
  return '<div class="pending"><div class="pending-title">' + esc(title) + '</div><div class="pending-text">' + esc(detail) + '</div></div>';
}

function contentCard(it: ContentItem) {
  const kindName: Record<string, string> = { ayah: 'آية', hadith: 'حديث', dhikr: 'ذكر', postPrayerAdhkar: 'أذكار بعد الصلاة', reminder: 'تذكير' };
  const src = it.source + (it.grading ? ' · ' + it.grading : '');
  return chip(kindName[it.kind] || 'تذكير', '') +
    '<div class="content-body"><div class="approved-text">' + esc(it.text) + '</div><div class="approved-src">' + esc(src) + '</div></div>';
}

interface Card { key: string; html: string }

function normalCards(inp: ViewInput, st: DisplayState): Card[] {
  const c = inp.config;
  const n = c.display.numerals;
  const off = c.settings.location.utcOffsetMinutes;
  const cards: Card[] = [];
  const today = st.today;
  const now = inp.now;
  const t = (ms: number) => timeText(ms, off, c.display.clock24, n);

  if (today.ramadan && now >= today.prayers.fajr.adhan && now < today.prayers.maghrib.adhan) {
    const rDay = st.hijri.month === 9 ? st.hijri.day : null;
    const ramadanContent = displayableContent(allContent(c), 'reminder', { hijriMonth: st.hijri.month });
    cards.push({
      key: 'ramadan',
      html: chip('رمضان', rDay ? 'اليوم ' + digits(rDay, n) + ' من رمضان' : '') +
        '<div class="center-stack"><div class="lead">الإفطار (أذان المغرب) بعد</div><div class="num big-count accent" data-count="' + today.prayers.maghrib.adhan + '">' +
        countdown(today.prayers.maghrib.adhan - now, n) + '</div></div>' +
        '<div class="grid3"><div class="mini"><div class="mini-h">الفجر (الإمساك)</div><div class="num mini-v">' + t(today.prayers.fajr.adhan) + '</div></div>' +
        '<div class="mini"><div class="mini-h">إقامة العشاء والتراويح</div><div class="num mini-v">' + t(today.prayers.isha.iqama) + '</div></div>' +
        '<div class="mini"><div class="mini-h">محتوى رمضان</div>' + (ramadanContent.length
          ? '<div class="mini-text approved-text">' + esc(ramadanContent[0]!.text) + '</div>'
          : '<div class="mini-text pending-inline">' + PLACEHOLDER_NOTE + '</div>') + '</div></div>',
    });
  }

  if (today.friday && c.settings.jumuah.enabled && now < today.prayers.dhuhr.adhan) {
    cards.push({ key: 'friday', html: fridayHtml(inp, st, false) });
  }

  for (const a of activeAnnouncements(c.announcements, today.date)) {
    cards.push({
      key: 'ann:' + a.id,
      html: chip('إعلان', '') + '<div class="center-stack ann">' + (a.title ? '<div class="ann-title">' + esc(a.title) + '</div>' : '') +
        (a.text ? '<div class="ann-text">' + esc(a.text) + '</div>' : '') + '</div>',
    });
  }

  const items = displayableContent(allContent(c), undefined, { hijriMonth: st.hijri.month }).filter((i) => i.kind !== 'postPrayerAdhkar');
  for (const it of items) cards.push({ key: 'c:' + it.id + ':' + it.text.length, html: contentCard(it) });

  if (!items.length) {
    cards.push({
      key: 'pending',
      html: chip('آيات وأحاديث وأذكار', PLACEHOLDER_NOTE) +
        pendingSlot('مساحة النصوص الشرعية', 'تظهر هنا الآيات والأحاديث والأذكار مع مصادرها. أضفها أو فعّلها من لوحة الجوال: المحتوى.'),
    });
  }

  // Always-available, non-religious card: today at a glance.
  const lt = lastThirdFor(inp, st);
  cards.push({
    key: 'today',
    html: chip('اليوم', '') +
      '<div class="center-stack"><div class="lead">' + esc(hijriText(st.hijri, localParts(now, off).weekday, n)) + '</div>' +
      '<div class="sub-lead">' + esc(gregText(now, off, n)) + '</div></div>' +
      '<div class="grid4">' +
      point('الشروق', t(today.sunrise)) +
      point(st.next.jumuah ? 'إقامة الجمعة' : 'الإقامة القادمة', t(st.next.iqama)) +
      point('ثلث الليل الأخير', t(lt)) +
      point('منتصف الليل', t(midnightFor(inp, st))) +
      '</div>',
  });
  return cards;
}

function point(h: string, v: string) {
  return '<div class="point"><div class="point-h">' + esc(h) + '</div><div class="num point-v">' + v + '</div></div>';
}

/** The last third that is coming (or running) now. */
function lastThirdFor(inp: ViewInput, st: DisplayState): number {
  const s = inp.config.settings;
  const today = st.today;
  if (inp.now < today.prayers.fajr.adhan) return lastThirdOfNight(s, today.epochDay - 1, undefined, today);
  return lastThirdOfNight(s, today.epochDay, today);
}

/** Middle of the night between Maghrib and Fajr (shown as information only). */
function midnightFor(inp: ViewInput, st: DisplayState): number {
  const s = inp.config.settings;
  const today = st.today;
  const a = inp.now < today.prayers.fajr.adhan ? buildDaySchedule(s, today.epochDay - 1) : today;
  const b = inp.now < today.prayers.fajr.adhan ? today : buildDaySchedule(s, today.epochDay + 1);
  return a.prayers.maghrib.adhan + Math.round((b.prayers.fajr.adhan - a.prayers.maghrib.adhan) / 2 / 60000) * 60000;
}

function fridayHtml(inp: ViewInput, st: DisplayState, live: boolean) {
  const c = inp.config;
  const n = c.display.numerals;
  const off = c.settings.location.utcOffsetMinutes;
  const t = (ms: number) => timeText(ms, off, c.display.clock24, n);
  const slot = st.today.prayers.dhuhr;
  const reminders = displayableContent(allContent(c), 'reminder', { hijriMonth: st.hijri.month });
  const title = c.mosque.khutbahTitle.trim();
  return chip(live ? 'خطبة الجمعة' : 'يوم الجمعة', live ? 'الإقامة بعد ' + countdown(slot.iqama - inp.now, n) : '') +
    '<div class="center-stack friday">' +
    (title ? '<div class="sub-lead">موضوع الخطبة</div><div class="khutbah-title">' + esc(title) + '</div>' : '<div class="khutbah-title">' + (live ? 'الإنصات للخطبة' : 'صلاة الجمعة') + '</div>') +
    (c.mosque.khatib.trim() ? '<div class="sub-lead">الخطيب: ' + esc(c.mosque.khatib) + '</div>' : '') +
    '</div><div class="grid3">' +
    '<div class="mini"><div class="mini-h">الأذان والخطبة</div><div class="num mini-v">' + t(slot.adhan) + '</div></div>' +
    '<div class="mini"><div class="mini-h">الإقامة</div><div class="num mini-v">' + t(slot.iqama) + '</div></div>' +
    '<div class="mini"><div class="mini-h">تذكير</div>' + (reminders.length
      ? '<div class="mini-text approved-text">' + esc(reminders[0]!.text) + '</div>'
      : '<div class="mini-text pending-inline">' + PLACEHOLDER_NOTE + '</div>') + '</div></div>';
}

function prayerName(id: PrayerId, jumuah: boolean) {
  return jumuah ? PRAYER_NAMES_AR.jumuah : PRAYER_NAMES_AR[id];
}

function mainFor(inp: ViewInput, st: DisplayState): { key: string; html: string } {
  const c = inp.config;
  const n = c.display.numerals;
  const now = inp.now;
  const rotateMs = c.display.rotateSeconds * 1000;

  if (st.mode === 'adhan' && st.prayer) {
    const slot = st.today.prayers[st.prayer];
    const mins = Math.max(0, Math.ceil((slot.iqama - now) / 60000));
    return {
      key: 'adhan:' + st.prayer + ':' + mins,
      html: '<div class="center-stack full"><div class="lead">حان الآن موعد أذان</div><div class="adhan-name accent">' + prayerName(st.prayer, st.jumuah) + '</div>' +
        '<div class="lead">الإقامة بعد ' + minutesText(mins, n) + '</div></div>',
    };
  }
  if (st.mode === 'iqamaCountdown' && st.prayer) {
    return {
      key: 'iq:' + st.prayer,
      html: '<div class="center-stack full"><div class="lead">الإقامة لصلاة ' + prayerName(st.prayer, st.jumuah) + ' بعد</div>' +
        '<div class="num iqama-count" data-count="' + st.countdownTo + '">' + countdown(st.countdownTo - now, n) + '</div>' +
        (c.mosque.notice ? '<div class="muted-line">' + esc(c.mosque.notice) + '</div>' : '') + '</div>',
    };
  }
  if (st.mode === 'khutbah') return { key: 'khutbah:' + Math.floor(now / 1000), html: fridayHtml(inp, st, true) };
  if (st.mode === 'iqama' && st.prayer) {
    return {
      key: 'iqama:' + st.prayer,
      html: '<div class="center-stack full"><div class="lead">حان موعد إقامة صلاة</div><div class="adhan-name accent">' + prayerName(st.prayer, st.jumuah) + '</div>' +
        (c.mosque.notice ? '<div class="muted-line">' + esc(c.mosque.notice) + '</div>' : '') + '</div>',
    };
  }
  if (st.mode === 'adhkar') {
    const items = displayableContent(allContent(c), 'postPrayerAdhkar', { hijriMonth: st.hijri.month, prayer: st.prayer });
    if (!items.length) {
      return { key: 'adhkar:pending', html: chip('أذكار بعد الصلاة', PLACEHOLDER_NOTE) + pendingSlot('أذكار بعد الصلاة', 'تظهر هنا الأذكار واحدًا تلو الآخر مع مصادرها. أضفها من لوحة الجوال: المحتوى.') };
    }
    const page = Math.floor(now / Math.max(8000, rotateMs / 2)) % items.length;
    const it = items[page]!;
    return {
      key: 'adhkar:' + it.id + ':' + page,
      html: chip('أذكار بعد الصلاة', '') + '<div class="center-stack full"><div class="approved-text dhikr">' + esc(it.text) + '</div>' +
        '<div class="approved-src">' + esc(it.source + (it.grading ? ' · ' + it.grading : '')) + '</div>' + dots(items.length, page) + '</div>',
    };
  }

  // Normal mode
  if (c.urgent && c.urgent.until > now) {
    return { key: 'urgent:' + c.urgent.text, html: chip('تنبيه عاجل', '') + '<div class="center-stack full"><div class="urgent-text">' + esc(c.urgent.text) + '</div></div>' };
  }
  const cards = normalCards(inp, st);
  const idx = Math.floor(now / rotateMs) % cards.length;
  const card = cards[idx]!;
  return { key: 'n:' + card.key + ':' + idx + '/' + cards.length + (card.key === 'ramadan' || card.key === 'friday' ? ':' + Math.floor(now / 1000) : ''), html: card.html + dots(cards.length, idx) };
}

function tilesFor(inp: ViewInput, st: DisplayState): { key: string; html: string } {
  const c = inp.config;
  const n = c.display.numerals;
  const off = c.settings.location.utcOffsetMinutes;
  const d = st.today;
  const rows: { name: string; at: number; sub: string; state: string }[] = [];
  const isNext = (id: PrayerId) => st.next.prayer === id && st.next.adhan === d.prayers[id].adhan;
  const iq = (ms: number) => 'الإقامة ' + timeText(ms, off, c.display.clock24, n);
  const current = st.mode !== 'normal' && st.prayer ? st.prayer : null;
  const push = (id: PrayerId) => {
    const p = d.prayers[id];
    const stt = current === id ? 'now' : !current && isNext(id) ? 'next' : p.adhan <= inp.now ? 'past' : 'later';
    rows.push({ name: prayerName(id, p.jumuah), at: p.adhan, sub: iq(p.iqama), state: stt });
  };
  push('fajr');
  rows.push({ name: PRAYER_NAMES_AR.sunrise, at: d.sunrise, sub: 'وقت الشروق', state: d.sunrise <= inp.now ? 'past' : 'later' });
  push('dhuhr'); push('asr'); push('maghrib'); push('isha');
  if (c.display.showLastThird) {
    const lt = lastThirdFor(inp, st);
    rows.push({ name: 'ثلث الليل', at: lt, sub: 'الثلث الأخير', state: 'later' });
  }
  const html = rows.map((r) => {
    const cp = clockParts(r.at, off, c.display.clock24, n);
    return '<div class="tile ' + r.state + '"><div class="tile-name">' + r.name + '</div><div class="tile-time"><span class="num">' + cp.hm + '</span>' +
      (cp.mer ? '<span class="tile-mer">' + cp.mer + '</span>' : '') + '</div><div class="tile-sub">' + esc(r.sub) + '</div></div>';
  }).join('');
  return { key: html, html };
}

function weatherHtml(inp: ViewInput): string {
  const c = inp.config;
  const w = inp.weather;
  if (!c.display.weather.enabled || !w || !inp.online || inp.now - w.at > WEATHER_MAX_AGE_MS) return '';
  const d = describeWeather(w);
  return '<span class="sep">|</span><span class="weather">' + weatherIcon(d.kind, 26) + esc(d.label) + ' <span class="num">' + digits(Math.round(w.temp), c.display.numerals) + '</span>°</span>';
}

function sideNote(inp: ViewInput, st: DisplayState): { key: string; html: string } {
  const c = inp.config;
  const n = c.display.numerals;
  const dm = devModeStatus(c.system.devModeRenewedAt, inp.now);
  if (dm.known && dm.warn && st.mode === 'normal') {
    const days = Math.max(0, Math.ceil((dm.msLeft || 0) / DAY));
    const text = dm.expired
      ? 'انتهى وضع المطوّر. جدّده من تطبيق Developer Mode ثم اضغط OK.'
      : 'ينتهي وضع المطوّر خلال ' + daysText(days, n) + '. جدّده من تطبيق Developer Mode ثم اضغط OK.';
    return { key: 'dm:' + days + dm.expired, html: '<div class="note warn"><div class="note-h">تنبيه للمسؤول</div><div class="note-t">' + esc(text) + '</div></div>' };
  }
  if (c.urgent && c.urgent.until > inp.now && st.mode !== 'normal') {
    return { key: 'u:' + c.urgent.text, html: '<div class="note urgent"><div class="note-h">تنبيه عاجل</div><div class="note-t">' + esc(c.urgent.text) + '</div></div>' };
  }
  if (c.mosque.notice) {
    return { key: 'n:' + c.mosque.notice, html: '<div class="note"><div class="note-h">تنبيه المسجد</div><div class="note-t">' + esc(c.mosque.notice) + '</div></div>' };
  }
  return { key: 'none', html: '' };
}

export function buildFrame(inp: ViewInput): Frame {
  const c = inp.config;
  const n = c.display.numerals;
  const off = c.settings.location.utcOffsetMinutes;
  const st = computeState(c.settings, c.overrides, inp.now);
  const main = mainFor(inp, st);
  const tiles = tilesFor(inp, st);
  const note = sideNote(inp, st);
  const lp = localParts(inp.now, off);
  let nextLabel = 'الصلاة القادمة';
  let nextName = prayerName(st.next.prayer, st.next.jumuah);
  let nextCount = countdown(st.next.adhan - inp.now, n);
  let nextSub = 'بعد';
  if ((st.mode === 'iqamaCountdown' || st.mode === 'khutbah') && st.prayer) {
    nextLabel = 'الإقامة';
    nextName = prayerName(st.prayer, st.jumuah);
    nextCount = countdown(st.countdownTo - inp.now, n);
  }
  return {
    theme: themeFor(c.display, st.today, inp.now),
    prayerScreen: st.mode === 'prayer',
    mainKey: main.key,
    mainHtml: main.html,
    clock: clockParts(inp.now, off, c.display.clock24, n),
    hijri: hijriText(st.hijri, lp.weekday, n),
    greg: gregText(inp.now, off, n),
    weatherHtml: weatherHtml(inp),
    next: { label: nextLabel, name: nextName, countdown: nextCount, sub: nextSub },
    sideNoteHtml: note.html,
    sideNoteKey: note.key,
    tilesHtml: tiles.html,
    tilesKey: tiles.key,
    ramadan: st.today.ramadan,
    friday: st.today.friday,
    state: st,
  };
}

