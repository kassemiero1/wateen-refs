// Builds the TV screen from the current state. Pure functions returning HTML
// strings, so the same code runs in tests and on the TV.

import {
  activeAnnouncements, allContent, buildDaySchedule, computeState, adhanTexts, waitTexts, contentGroups, iqamaChanges, lessonsOn, tarawihTonight, activeDayCards, devModeStatus, linkedTafsir, displayableContent,
  lastThirdOfNight, pickContent, postPrayerAdhkar, CATEGORY_NAMES_AR, OCCASION_NAMES_AR, PRAYER_NAMES_AR, themeFor, layoutFor, DAY,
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
  /** Phone is previewing look settings: show a sample text with its tafsir. */
  previewSample?: boolean;
}

export interface Frame {
  theme: ThemeId;
  layout: string;
  orientation: string;
  /** Share of the wait to the next prayer that has passed (0–1), for the countdown ring. */
  nextProgress: number;
  /** True while the centre panel shows the big iqama countdown, so the side card would repeat it. */
  hideNext: boolean;
  boardKey: string;
  boardHtml: string;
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

/** The label and title above a religious text; shown only with look.textTitles. */
const textTitle = (label: string, title: string) => '<div class="text-title">' + chip(label, title) + '</div>';

/** A clearly marked empty slot: no religious text is ever invented. */
function pendingSlot(title: string, detail: string) {
  return '<div class="pending"><div class="pending-title">' + esc(title) + '</div><div class="pending-text">' + esc(detail) + '</div></div>';
}

const EXPLANATION_MAX_ON_TV = 600;

const KIND_NAMES: Record<string, string> = { ayah: 'آية', hadith: 'حديث', dhikr: 'ذكر', postPrayerAdhkar: 'أذكار بعد الصلاة', reminder: 'تذكير' };

/** Font size class from text length, so long texts still fit the panel. */
function sizeClass(n: number): string {
  return n > 520 ? ' sz-xs' : n > 340 ? ' sz-s' : n > 180 ? ' sz-m' : '';
}

/** Western digits inside library text (ayah numbers, references) follow the screen's numeral setting. */
function nd(text: string, n: ThekrConfig['display']['numerals']): string {
  return n === 'arabic' ? text.replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d))) : text;
}

function sourceLine(it: ContentItem): string {
  return esc(it.source) + (it.grading ? ' · <span class="grade">' + esc(it.grading) + '</span>' : '');
}

/** One text with its title, narrator, source, grade, repeat count and optional explanation. */
/** The text with its explanation (tafsir or hadith explanation) merged in, as the card shows it. */
function withExplanation(it: ContentItem, tafsir: ContentItem[], hide: { hadithExpl: boolean }): ContentItem {
  // Explanations are shown whole or not at all (the source's terms forbid trimming);
  // very long ones stay on the phone, where they can be read in full.
  if (it.kind === 'hadith' && (!hide.hadithExpl || (it.explanation || '').length > EXPLANATION_MAX_ON_TV)) it = { ...it, explanation: undefined, explanationSource: undefined };
  if (!(it.explanation && it.explanationSource) && tafsir.length) {
    const t = tafsir[0]!;
    it = { ...it, explanation: t.text, explanationSource: t.source };
  }
  return it;
}

/** Text and explanation that would crowd one card are shown as two steps instead. */
function needsSplit(it: ContentItem): boolean {
  const e = it.explanation && it.explanationSource ? it.explanation.length : 0;
  return e > 0 && (it.text.length + e > 380 || e > 260);
}

/**
 * One text with its title, narrator, source, grade and repeat count. The text always
 * comes first and stays the largest; the explanation sits in a capped box under it,
 * or (phase 'expl') on its own step after the text.
 */
function contentCard(it: ContentItem, label: string, n: ThekrConfig['display']['numerals'], extra = '', tafsir: ContentItem[] = [], hide: { hadithExpl: boolean } = { hadithExpl: true }, phase: 'both' | 'text' | 'expl' = 'both') {
  it = withExplanation(it, tafsir, hide);
  const hasExpl = !!(it.explanation && it.explanationSource);
  const explH = it.kind === 'hadith' ? 'شرح الحديث' : it.kind === 'ayah' ? 'التفسير' : 'الفائدة';
  const repeat = it.repeat && it.repeat > 1 ? '<span class="repeat">' + esc('يُقال ' + digits(it.repeat, n) + ' مرات') + '</span>' : '';
  const big = it.kind === 'dhikr' || it.kind === 'postPrayerAdhkar';
  it = { ...it, text: nd(it.text, n), source: nd(it.source, n), explanationSource: it.explanationSource && nd(it.explanationSource, n), grading: it.grading && nd(it.grading, n) };
  if (phase === 'expl' && hasExpl) {
    return textTitle(label, it.title || '') +
      '<div class="content-body expl-step"><div class="expl-of">' + esc(explH) + ' · ' + sourceLine(it) + '</div>' +
      '<div class="fawaid-t big">' + esc(it.explanation!) + '</div><div class="fawaid-s">' + esc(it.explanationSource!) + '</div>' + extra + '</div>';
  }
  const expl = hasExpl && phase === 'both'
    ? '<div class="fawaid"><div class="fawaid-h">' + explH + '</div><div class="fawaid-t">' + esc(it.explanation!) + '</div><div class="fawaid-s">' + esc(it.explanationSource!) + '</div></div>'
    : '';
  const next = hasExpl && phase === 'text' ? '<div class="expl-next">يليه: ' + explH + '</div>' : '';
  return textTitle(label, it.title || '') +
    '<div class="content-body">' +
    (it.narrator ? '<div class="narrator">' + esc(it.narrator) + '</div>' : '') +
    '<div class="approved-text' + (big ? ' dhikr' : '') + sizeClass(it.text.length) + '">' + esc(it.text) + '</div>' +
    '<div class="approved-src">' + sourceLine(it) + repeat + '</div>' + expl + next + extra + '</div>';
}

function cardLabel(it: ContentItem, group: string): string {
  if (group.startsWith('occ:')) {
    const o = group.slice(4) as keyof typeof OCCASION_NAMES_AR;
    return OCCASION_NAMES_AR[o] || KIND_NAMES[it.kind] || 'تذكير';
  }
  if (it.category && it.category !== 'reminder') return CATEGORY_NAMES_AR[it.category];
  return KIND_NAMES[it.kind] || 'تذكير';
}

interface Card { key: string; html: string }

function pickCtx(inp: ViewInput, st: DisplayState) {
  const c = inp.config;
  return { settings: c.settings, prefs: c.contentPrefs, dayPlans: c.dayPlans, today: st.today, hijri: st.hijri, todayIso: st.today.date, now: inp.now };
}

function hasContent(inp: ViewInput, st: DisplayState): boolean {
  return contentGroups(allContent(inp.config), pickCtx(inp, st)).length > 0;
}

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

  // Ramadan nights: countdown to the imsak (the Fajr adhan) for suhoor.
  {
    const tomorrow = buildDaySchedule(c.settings, today.epochDay + 1, c.overrides);
    const beforeDawn = now < today.prayers.fajr.adhan && today.ramadan;
    const evening = now >= today.prayers.isha.iqama && tomorrow.ramadan;
    if (beforeDawn || evening) {
      const fajr = beforeDawn ? today.prayers.fajr.adhan : tomorrow.prayers.fajr.adhan;
      const tn = tarawihTonight(c, beforeDawn ? today.epochDay - 1 : today.epochDay);
      cards.push({
        key: 'suhoor',
        html: chip('السحور', '') +
          '<div class="center-stack"><div class="lead">الإمساك (أذان الفجر) بعد</div><div class="num big-count accent" data-count="' + fajr + '">' + countdown(fajr - now, n) + '</div>' +
          '<div class="sub-lead">أذان الفجر ' + t(fajr) + (tn && tn.qiyam ? ' · صلاة القيام ' + esc(digits(tn.qiyam, n)) : '') + '</div></div>',
      });
    }
  }

  const tw = tarawihTonight(c, today.epochDay);
  if (tw && now >= today.prayers.dhuhr.adhan && now < today.prayers.isha.iqama + 2 * 3600000) {
    cards.push({
      key: 'tarawih:' + tw.night + ':' + tw.reading + ':' + tw.imam,
      html: chip('صلاة التراويح', 'الليلة ' + digits(tw.night, n) + ' من رمضان') +
        '<div class="center-stack ann">' +
        (tw.reading ? '<div class="lead">القراءة الليلة</div><div class="ann-title">' + esc(nd(tw.reading, n)) + '</div>' : '') +
        (tw.imam ? '<div class="ann-text">يؤم المصلين: ' + esc(tw.imam) + '</div>' : '') +
        '<div class="sub-lead">بعد صلاة العشاء · الإقامة ' + t(today.prayers.isha.iqama) + (tw.qiyam ? ' · القيام ' + esc(digits(tw.qiyam, n)) : '') + '</div></div>',
    });
  }

  for (const l of lessonsOn(c.lessons, today.epochDay)) {
    const slot = today.prayers[l.prayer];
    if (now >= slot.iqama + 90 * 60000) continue;
    cards.push({
      key: 'lesson:' + l.id + ':' + l.title + ':' + l.teacher,
      html: chip('درس اليوم', '') + '<div class="center-stack ann"><div class="ann-title">' + esc(l.title) + '</div>' +
        (l.teacher ? '<div class="ann-text">' + esc(l.teacher) + '</div>' : '') +
        '<div class="sub-lead">بعد صلاة ' + esc(PRAYER_NAMES_AR[l.prayer]) + ' · الإقامة ' + t(slot.iqama) + '</div></div>',
    });
  }

  for (const a of activeAnnouncements(c.announcements, today.date)) {
    cards.push({
      key: 'ann:' + a.id,
      html: chip('إعلان', '') + '<div class="center-stack ann">' + (a.title ? '<div class="ann-title">' + esc(a.title) + '</div>' : '') +
        (a.text ? '<div class="ann-text">' + esc(a.text) + '</div>' : '') + '</div>',
    });
  }

  // Important fasting days: from Maghrib of the evening before until Maghrib of the day.
  for (const dc of activeDayCards(c, today.epochDay, now)) {
    const items = allContent(c).filter((i) => i.status === 'active' && i.dayCards && i.dayCards.includes(dc.id));
    if (!items.length) continue;
    const it = items[Math.floor(now / 60000) % items.length]!;
    // The day card keeps to the hadith itself (its explanation still shows in the usual rotation).
    const html = contentCard({ ...it, explanation: undefined, explanationSource: undefined }, dc.title, n).replace('<div class="content-body">', '<div class="content-body"><div class="day-line">' + esc(nd(dc.line, n)) + '</div>');
    cards.push({ key: 'day:' + dc.id + ':' + dc.when + ':' + it.id, html });
  }

  if (!hasContent(inp, st)) {
    cards.push({
      key: 'pending',
      html: chip('آيات وأحاديث وأذكار', PLACEHOLDER_NOTE) +
        pendingSlot('مساحة النصوص الشرعية', 'تظهر هنا الآيات والأحاديث والأذكار مع مصادرها. أضفها أو فعّلها من لوحة الجوال: المكتبة.'),
    });
  }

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

/** Texts for the wait before iqama, while more than a minute is left. */
function waitItems(inp: ViewInput, st: DisplayState): ContentItem[] {
  if (st.mode !== 'iqamaCountdown' || st.countdownTo - inp.now <= 60000) return [];
  const c = inp.config;
  return waitTexts(allContent(c), { hijriMonth: st.hijri.month, today: st.today.date, categoriesOff: c.contentPrefs.categoriesOff });
}

/** A text for the time of the adhan (e.g. repeating after the muezzin), with its source. */
function adhanNote(inp: ViewInput, st: DisplayState): string {
  const c = inp.config;
  const items = adhanTexts(allContent(c), { hijriMonth: st.hijri.month, today: st.today.date, categoriesOff: c.contentPrefs.categoriesOff });
  if (!items.length) return '';
  const it = items[Math.floor(inp.now / 20000) % items.length]!;
  const n = c.display.numerals;
  return '<div class="adhan-note"><div class="adhan-note-t">' + esc(nd(it.text, n)) + '</div><div class="approved-src">' + esc(nd(it.source, n)) + (it.grading ? ' · ' + esc(nd(it.grading, n)) : '') + '</div></div>';
}

/** Share of a split text's time given to the text itself (by length, 35–60%). */
function splitShare(it: ContentItem): number {
  const t = it.text.length, e = (it.explanation || '').length;
  return Math.max(0.35, Math.min(0.6, t / (t + e) + 0.1));
}

/** How long a text stays: around the base time, longer for long texts when auto is on. */
function textMs(c: ThekrConfig, it: ContentItem): number {
  const base = c.display.rotateSeconds * 1000;
  const split = needsSplit(it);
  if (!c.display.look.autoDuration) return split ? base * 2 : base;
  const len = it.text.length + (it.explanation ? it.explanation.length : 0);
  return Math.round(Math.max(split ? base * 1.6 : base * 0.6, Math.min(base * 4, base * len / 180)));
}

/** A series turn: its parts one after another, each with its own time and explanation. */
function turnParts(c: ThekrConfig, all: ContentItem[], it: ContentItem, hide: { hadithExpl: boolean }): { item: ContentItem; taf: ContentItem[]; full: ContentItem; ms: number }[] {
  return (it.parts && it.parts.length ? it.parts : [it]).map((p) => {
    const taf = linkedTafsir(all, p, c.contentPrefs);
    const full = withExplanation(p, taf, hide);
    return { item: p, taf, full, ms: textMs(c, full) };
  });
}

interface RotPos { kind: 'content' | 'card'; k: number; j: number; ci: number; start: number; dur: number }
let rotCache: { key: string; t: number; k: number; j: number; ci: number } | null = null;

/** Walks the day's turns from local midnight (cached, so each frame only steps forward). */
function rotationAt(inp: ViewInput, st: DisplayState, groups: ReturnType<typeof contentGroups>, cards: Card[]): RotPos {
  const c = inp.config;
  const now = inp.now;
  const dayStart = st.today.epochDay * DAY - c.settings.location.utcOffsetMinutes * 60000;
  const key = [c.rev, dayStart, c.display.rotateSeconds, JSON.stringify(c.display.look), groups.map((g) => g.key + g.items.length).join(','), cards.map((x) => x.key.split(':').slice(0, 2).join('')).join(',')].join('|');
  if (!rotCache || rotCache.key !== key || now < rotCache.t) rotCache = { key, t: dayStart, k: 0, j: 0, ci: 0 };
  const base = c.display.rotateSeconds * 1000;
  const r = rotCache;
  const all = allContent(c);
  const hide = { hadithExpl: c.contentPrefs.hadithExplanations };
  for (let guard = 0; guard < 200000; guard++) {
    const content = groups.length > 0 && (r.k % 2 === 0 || !cards.length);
    let dur = base;
    if (content) { const p = pickContent(groups, r.j); if (p) dur = turnParts(c, all, p.item, hide).reduce((s, x) => s + x.ms, 0); }
    else if (cards.length) { const cd = cards[r.ci % cards.length]!; if (cd.key.startsWith('ann:')) dur = c.display.look.announcementSeconds * 1000; }
    if (now < r.t + dur) return { kind: content ? 'content' : 'card', k: r.k, j: r.j, ci: r.ci, start: r.t, dur };
    r.t += dur; r.k++;
    if (content) r.j++; else r.ci++;
  }
  return { kind: 'card', k: r.k, j: r.j, ci: r.ci, start: r.t, dur: base };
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
      key: 'adhan:' + st.prayer + ':' + mins + ':' + Math.floor(now / 20000),
      html: '<div class="center-stack full' + (adhanNote(inp, st) ? ' has-note' : '') + '"><div class="lead">حان الآن موعد أذان</div><div class="adhan-name accent">' + prayerName(st.prayer, st.jumuah) + '</div>' +
        '<div class="lead">الإقامة بعد ' + minutesText(mins, n) + '</div>' + adhanNote(inp, st) + '</div>',
    };
  }
  if (st.mode === 'iqamaCountdown' && st.prayer) {
    // While people wait: hadiths and manners of prayer, with the time left on the side card.
    // The last minute shows the big countdown alone.
    const wait = waitItems(inp, st);
    if (wait.length) {
      const per = Math.max(15000, rotateMs);
      const k = Math.floor(now / per);
      const it = wait[k % wait.length]!;
      const hide = { hadithExpl: c.contentPrefs.hadithExplanations };
      const full = withExplanation(it, [], hide);
      const phase = !needsSplit(full) ? 'both' : now - k * per < per * splitShare(full) ? 'text' : 'expl';
      return { key: 'wait:' + it.id + ':' + k + ':' + phase, html: contentCard(it, OCCASION_NAMES_AR.before_iqama, n, '', [], hide, phase) };
    }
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
    const items = postPrayerAdhkar(allContent(c), st.prayer, { hijriMonth: st.hijri.month, today: st.today.date, categoriesOff: c.contentPrefs.categoriesOff });
    if (!items.length) {
      return { key: 'adhkar:pending', html: chip('أذكار بعد الصلاة', PLACEHOLDER_NOTE) + pendingSlot('أذكار بعد الصلاة', 'تظهر هنا الأذكار واحدًا تلو الآخر مع مصادرها. أضفها من لوحة الجوال: المكتبة.') };
    }
    const page = Math.floor(now / (c.display.look.adhkarSeconds * 1000)) % items.length;
    const it = items[page]!;
    const les = st.prayer ? lessonsOn(c.lessons, st.today.epochDay).filter((l) => l.prayer === st.prayer) : [];
    const lesNote = les.length ? '<div class="lesson-note">بعد الأذكار: ' + esc(les.map((l) => l.title + (l.teacher ? ' (' + l.teacher + ')' : '')).join('، ')) + '</div>' : '';
    return { key: 'adhkar:' + it.id + ':' + page + ':' + les.length, html: contentCard(it, 'أذكار بعد الصلاة', n, dots(items.length, page) + lesNote) };
  }

  // Normal mode
  if (inp.previewSample) {
    const all = allContent(c);
    const pairs = all.filter((x) => x.kind === 'ayah' && x.status === 'active').map((a) => ({ a, t: linkedTafsir(all, a, c.contentPrefs) })).filter((x) => x.t.length);
    pairs.sort((x, y) => (x.a.text.length + x.t[0]!.text.length) - (y.a.text.length + y.t[0]!.text.length));
    const pick = pairs[Math.min(pairs.length - 1, 3)];
    if (pick) return { key: 'preview:' + JSON.stringify(c.display.look), html: contentCard(pick.a, 'معاينة', n, '', pick.t, { hadithExpl: true }, 'both') };
  }
  if (c.urgent && c.urgent.until > now) {
    return { key: 'urgent:' + c.urgent.text, html: chip('تنبيه عاجل', '') + '<div class="center-stack full"><div class="urgent-text">' + esc(c.urgent.text) + '</div></div>' };
  }
  // Every other turn is a text chosen by the scheduler (time of day/night,
  // Hijri month, occasion); the turns between show the other cards. Each turn
  // lasts its own time (long texts longer, announcements their own length).
  const cards = normalCards(inp, st);
  const groups = contentGroups(allContent(c), pickCtx(inp, st));
  const pos = rotationAt(inp, st, groups, cards);
  if (pos.kind === 'content') {
    const pick = pickContent(groups, pos.j)!;
    const hide = { hadithExpl: c.contentPrefs.hadithExplanations };
    // A series shows its parts in order inside the one turn.
    const parts = turnParts(c, allContent(c), pick.item, hide);
    let k = 0, start = pos.start;
    while (k < parts.length - 1 && now >= start + parts[k]!.ms) { start += parts[k]!.ms; k++; }
    const part = parts[k]!;
    // Split: the text alone for the first part of its time, then its explanation.
    const phase = !needsSplit(part.full) ? 'both' : now < start + part.ms * splitShare(part.full) ? 'text' : 'expl';
    let shown = part.item;
    let extra = '';
    if (parts.length > 1) {
      shown = { ...part.item, title: pick.item.title + ' (' + digits(k + 1, n) + ' من ' + digits(parts.length, n) + ')' };
      extra = dots(parts.length, k);
    }
    return { key: 't:' + pick.item.id + ':' + k + ':' + pick.item.text.length + ':' + pos.k + ':' + phase, html: contentCard(shown, cardLabel(pick.item, pick.group), n, extra, part.taf, hide, phase) };
  }
  const idx = ((pos.ci % cards.length) + cards.length) % cards.length;
  const card = cards[idx]!;
  return { key: 'n:' + card.key + ':' + pos.k + (card.key === 'ramadan' || card.key === 'friday' || card.key === 'suhoor' ? ':' + Math.floor(now / 1000) : ''), html: card.html + dots(cards.length, idx) };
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
  const ch = iqamaChanges(c, st.today.epochDay, inp.now).filter((x) => x.day === 'tomorrow' || x.to > inp.now - 30 * 60000);
  if (ch.length) {
    const off = c.settings.location.utcOffsetMinutes;
    const t = (ms: number) => timeText(ms, off, c.display.clock24, n);
    const text = ch.slice(0, 3).map((x) => 'إقامة ' + PRAYER_NAMES_AR[x.prayer] + (x.day === 'today' ? ' اليوم ' : ' غدًا ') + t(x.to) + ' بدل ' + t(x.from)).join('، ');
    return { key: 'ic:' + text, html: '<div class="note warn"><div class="note-h">تغيّر وقت الإقامة</div><div class="note-t">' + esc(text) + '</div></div>' };
  }
  if (c.mosque.notice) {
    return { key: 'n:' + c.mosque.notice, html: '<div class="note"><div class="note-h">تنبيه المسجد</div><div class="note-t">' + esc(c.mosque.notice) + '</div></div>' };
  }
  return { key: 'none', html: '' };
}

/** Side cards for the mosque-board layout: today's lessons, Tarawih and announcements. */
function boardFor(inp: ViewInput, st: DisplayState): { key: string; html: string } {
  const c = inp.config;
  const n = c.display.numerals;
  const off = c.settings.location.utcOffsetMinutes;
  const t = (ms: number) => timeText(ms, off, c.display.clock24, n);
  const today = st.today;
  const cards: string[] = [];
  for (const l of lessonsOn(c.lessons, today.epochDay)) {
    const slot = today.prayers[l.prayer];
    if (inp.now >= slot.iqama + 90 * 60000) continue;
    cards.push('<div class="board-card"><div class="board-h">درس اليوم</div><div class="board-t">' + esc(l.title) + '</div>' +
      (l.teacher ? '<div class="board-s">' + esc(l.teacher) + '</div>' : '') + '<div class="board-s">بعد صلاة ' + esc(PRAYER_NAMES_AR[l.prayer]) + ' · ' + t(slot.iqama) + '</div></div>');
  }
  const tw = tarawihTonight(c, today.epochDay);
  if (tw) cards.push('<div class="board-card"><div class="board-h">صلاة التراويح · الليلة ' + digits(tw.night, n) + '</div>' +
    (tw.reading ? '<div class="board-t">' + esc(nd(tw.reading, n)) + '</div>' : '') + (tw.imam ? '<div class="board-s">' + esc(tw.imam) + '</div>' : '') + '</div>');
  for (const a of activeAnnouncements(c.announcements, today.date)) {
    cards.push('<div class="board-card"><div class="board-h">إعلان</div>' + (a.title ? '<div class="board-t">' + esc(a.title) + '</div>' : '') +
      (a.text ? '<div class="board-s">' + esc(a.text) + '</div>' : '') + '</div>');
  }
  if (!cards.length) return { key: 'none', html: '' };
  // Two cards at a time; more take turns every 20 seconds.
  const pages = Math.ceil(cards.length / 2);
  const pg = Math.floor(inp.now / 20000) % pages;
  const html = cards.slice(pg * 2, pg * 2 + 2).join('');
  return { key: html, html };
}

/** How far the wait from the last prayer time to the next one has gone. */
function nextProgress(st: DisplayState, now: number): number {
  const d = st.today;
  const marks = [d.prayers.isha.adhan - 86400000, d.prayers.fajr.adhan, d.sunrise, d.prayers.dhuhr.adhan, d.prayers.asr.adhan, d.prayers.maghrib.adhan, d.prayers.isha.adhan];
  let prev = marks[0]!;
  for (const m of marks) if (m <= now) prev = m;
  const span = st.next.adhan - prev;
  return span > 0 ? Math.max(0, Math.min(1, (now - prev) / span)) : 0;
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
    layout: layoutFor(c.display, st.today, inp.now),
    orientation: c.display.orientation || 'landscape',
    nextProgress: nextProgress(st, inp.now),
    hideNext: st.mode === 'iqamaCountdown' && !!st.prayer && !waitItems(inp, st).length,
    ...(() => { const lay = layoutFor(c.display, st.today, inp.now); const b = lay === 'v7' ? boardFor(inp, st) : { key: 'none', html: '' }; return { boardKey: b.key, boardHtml: b.html }; })(),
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

