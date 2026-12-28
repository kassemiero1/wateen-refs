// Chooses which religious text the centre panel shows, by time of day and night,
// Hijri month, Friday, and the manager's choices. Stateless: the choice depends only
// on the time slot, so it stays the same after a TV restart and never needs storage.
//
// Variety: texts are grouped (current occasion, this month, pinned, each category).
// Groups take turns by weight; inside a group texts go in order, so no text repeats
// until its group has cycled.

import {
  OCCASIONS, POST_PRAYER_OCCASIONS, displayableContent,
  type ContentCategory, type ContentItem, type ContentSeries, type Occasion,
} from './content.js';
import { SERIES } from './library.js';
import { buildDaySchedule, type DaySchedule } from './schedule.js';
import { PRAYER_IDS, PRAYER_NAMES_AR, type PrayerId, type Settings } from './settings.js';
import { weekday } from './time.js';

export interface SchedulePrefs {
  /** Off = show all enabled texts in turn, ignoring time windows and months. */
  auto: boolean;
  categoriesOff: ContentCategory[];
  /** Morning adhkar window ends this many minutes after sunrise. */
  morningMinutesAfterSunrise: number;
  /** How many minutes before Fajr "suhoor" starts. */
  suhoorMinutes: number;
  /**
   * continuous: every enabled text takes turns all the time.
   * daily / weekly: a fixed set of `perPeriod` texts rotates for the whole day / week
   * (weeks start Saturday), then the next set. Texts tied to a time window still show in it.
   * The manager can change the set of any one day (see dayTexts).
   */
  rotation: 'continuous' | 'daily' | 'weekly';
  perPeriod: number;
  /** Which tafsir shows under an ayah. auto = the shortest one available. */
  tafsir: TafsirChoice;
  /** Show the short explanation under a hadith when one exists. */
  hadithExplanations: boolean;
}

export type TafsirChoice = 'auto' | 'sadi' | 'mukhtasar' | 'muyassar' | 'none';
export const TAFSIR_CHOICES: readonly TafsirChoice[] = ['auto', 'muyassar', 'mukhtasar', 'sadi', 'none'];
export const TAFSIR_NAMES_AR: Record<TafsirChoice, string> = {
  auto: 'الأقصر المتاح', sadi: 'تفسير السعدي', mukhtasar: 'المختصر في التفسير', muyassar: 'التفسير الميسر', none: 'بدون تفسير',
};

export function defaultSchedulePrefs(): SchedulePrefs {
  return { auto: true, categoriesOff: [], morningMinutesAfterSunrise: 120, suhoorMinutes: 60, rotation: 'daily', perPeriod: 10, tafsir: 'mukhtasar', hadithExplanations: true };
}

export interface Windows { [k: string]: boolean }

/**
 * Which occasions are active at `now`. `today` is the civil day containing now;
 * the night after Maghrib belongs to the evening of `today` until midnight,
 * then to the early hours of `today` (before Fajr).
 */
export function activeOccasions(settings: Settings, prefs: SchedulePrefs, today: DaySchedule, hijri: { month: number; day: number }, now: number): Set<Occasion> {
  const out = new Set<Occasion>();
  const p = today.prayers;
  const before = now < p.fajr.adhan;
  // Night spans Maghrib(yesterday)→Fajr(today) before dawn, or Maghrib(today)→Fajr(tomorrow) after.
  const prev = before ? buildDaySchedule(settings, today.epochDay - 1) : today;
  const next = before ? today : buildDaySchedule(settings, today.epochDay + 1);
  const maghrib = prev.prayers.maghrib.adhan;
  const isha = prev.prayers.isha.adhan;
  const fajr = next.prayers.fajr.adhan;
  const lastThird = maghrib + Math.round(((fajr - maghrib) * 2) / 3);
  const suhoor = fajr - prefs.suhoorMinutes * 60000;

  if (now >= p.fajr.adhan && now < today.sunrise + prefs.morningMinutesAfterSunrise * 60000) out.add('morning');
  if (now >= p.asr.adhan && now < p.maghrib.adhan) out.add('evening');
  if (now >= maghrib && now < isha) out.add('after_maghrib');
  if (now >= isha && now < Math.min(lastThird, suhoor)) out.add('night');
  if (now >= lastThird && now < suhoor) out.add('last_third');
  if (now >= suhoor && now < fajr) out.add('suhoor');
  // Last ten nights of Ramadan, from Isha to Fajr. A night belongs to the Hijri day of
  // the Fajr that ends it (the night of the 21st ends at Fajr of the 21st), so Eid night is excluded.
  if (next.hijri.month === 9 && next.hijri.day >= 21 && now >= isha && now < fajr) out.add('itikaf');
  // Texts about a prayer (not its adhkar): from its iqama to the next adhan.
  if (now >= p.fajr.iqama && now < today.sunrise) out.add('after_fajr');
  if (now >= p.dhuhr.iqama && now < p.asr.adhan) out.add('after_dhuhr');
  if (now >= p.asr.iqama && now < p.maghrib.adhan) out.add('after_asr');
  // Friday: from Thursday Maghrib to Friday Maghrib.
  const wd = weekday(today.epochDay);
  if ((wd === 5 && now < p.maghrib.adhan) || (wd === 4 && now >= p.maghrib.adhan)) out.add('friday');
  return out;
}

function isDhikr(i: ContentItem) { return i.kind === 'dhikr' || i.kind === 'postPrayerAdhkar'; }

interface Group { key: string; items: ContentItem[]; weight: number }

function byPriority(a: ContentItem, b: ContentItem) {
  return (a.priority || 2) - (b.priority || 2);
}

/** A sorted copy that keeps equal items in order. Array.sort does not promise that before
    Chromium 70 (webOS 5), and two TVs in one mosque must pick the same text. */
export function sortStable<T>(list: readonly T[], compare: (a: T, b: T) => number): T[] {
  return list.map((item, at) => ({ item, at }))
    .sort((a, b) => compare(a.item, b.item) || a.at - b.at)
    .map((x) => x.item);
}

export interface PickContext {
  settings: Settings;
  prefs: SchedulePrefs;
  today: DaySchedule;
  hijri: { month: number; day: number };
  todayIso: string;
  now: number;
  /** Texts the manager chose for single days: YYYY-MM-DD → item ids in order. */
  dayPlans?: DayPlans;
}

export type DayPlans = Record<string, string[]>;
export const MAX_DAY_TEXTS = 50;

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
function ar(n: number): string { return String(n).replace(/[0-9]/g, (d) => ARABIC_DIGITS[+d]!); }

/**
 * Series turns for now: a story series becomes one item whose `parts` are shown in order;
 * a daily series shows one part a day. Hidden parts are skipped; a series with no shown part
 * is left out. Months and occasions of the series apply to the whole turn.
 */
export function seriesItems(all: readonly ContentItem[], series: readonly ContentSeries[], ctx: { hijriMonth: number; todayIso: string; epochDay: number }): ContentItem[] {
  const byId = new Map(all.map((i) => [i.id, i] as const));
  const out: ContentItem[] = [];
  for (const s of series) {
    if (s.months && s.months.length && !s.months.includes(ctx.hijriMonth)) continue;
    const parts = displayableContent(s.parts.map((id) => byId.get(id)).filter((x): x is ContentItem => !!x), undefined, { hijriMonth: ctx.hijriMonth, today: ctx.todayIso });
    if (!parts.length) continue;
    const extra: Partial<ContentItem> = { category: s.category, seriesId: s.id };
    if (s.occasions && s.occasions.length) extra.occasions = s.occasions.slice();
    if (s.daily) {
      const k = ((ctx.epochDay % parts.length) + parts.length) % parts.length;
      const p = parts[k]!;
      out.push({ ...p, ...extra, id: 'series:' + s.id + ':' + p.id, title: s.title + ' (الجزء ' + ar(k + 1) + ' من ' + ar(parts.length) + ')', seriesOnly: false });
    } else if (parts.length === 1) {
      out.push({ ...parts[0]!, ...extra, id: 'series:' + s.id, title: s.title, seriesOnly: false });
    } else {
      const first = parts[0]!;
      out.push({ ...first, ...extra, id: 'series:' + s.id, title: s.title, seriesOnly: false, parts });
    }
  }
  return out;
}

/**
 * Question and answer: each prayer of the day gets a question (in turn through the list).
 * Its question shows while people wait for that prayer; its answer, the text itself, shows
 * after the prayer's iqama until the next prayer's iqama.
 */
export function qaItems(items: readonly ContentItem[], settings: Settings, today: DaySchedule, now: number): ContentItem[] {
  const qs = items.filter((i) => i.question);
  if (!qs.length) return [];
  const slots: { day: number; p: PrayerId; iqama: number; n: number }[] = [];
  for (const d of [buildDaySchedule(settings, today.epochDay - 1), today, buildDaySchedule(settings, today.epochDay + 1)]) {
    PRAYER_IDS.forEach((p, k) => slots.push({ day: d.epochDay, p, iqama: d.prayers[p].iqama, n: d.epochDay * PRAYER_IDS.length + k }));
  }
  slots.sort((a, b) => a.iqama - b.iqama);
  const nextI = slots.findIndex((x) => x.iqama > now);
  if (nextI <= 0) return [];
  const next = slots[nextI]!, prev = slots[nextI - 1]!;
  const at = (n: number) => qs[((n % qs.length) + qs.length) % qs.length]!;
  const prevName = (x: typeof prev) => PRAYER_NAMES_AR[x.p];
  const q = at(next.n), a = at(prev.n);
  const out: ContentItem[] = [
    { id: 'qa-q:' + q.id + ':' + next.n, kind: 'reminder', category: 'qa', status: 'active', origin: q.origin, title: 'سؤال قبل صلاة ' + prevName(next), text: q.question!, source: 'الجواب بعد صلاة ' + prevName(next) + ' إن شاء الله' },
  ];
  if (a.id !== q.id) out.push({ ...a, id: 'qa-a:' + a.id + ':' + prev.n, title: 'جواب سؤال: ' + a.question, question: undefined });
  return out;
}

/** Whether a text can take a turn of its own in the centre panel. */
function standsAlone(i: ContentItem): boolean {
  return !i.seriesOnly && !i.question // shown through seriesItems and qaItems
    && i.kind !== 'postPrayerAdhkar'
    // Post-prayer adhkar belong only to the adhkar screen.
    && !(isDhikr(i) && !!i.occasions && !!i.occasions.length && i.occasions.every((o) => POST_PRAYER_OCCASIONS.includes(o)))
    // Tafsir linked to an ayah shows under that ayah, not on its own.
    && !i.forId
    // Texts for the adhan, and for the wait between adhan and iqama, show on those screens only.
    && !(i.occasions && (i.occasions.includes('adhan') || i.occasions.includes('before_iqama')))
    // Important-day texts show on their day's card only.
    && i.category !== 'days';
}

const anyTime = (i: ContentItem) => !(i.occasions && i.occasions.length);

/** Collects groups; each text goes to the first group that wants it. */
function grouper() {
  const groups: Group[] = [];
  const used = new Set<string>();
  const add = (key: string, items: ContentItem[], weight: number) => {
    const fresh = sortStable(items.filter((i) => !used.has(i.id)), byPriority);
    fresh.forEach((i) => used.add(i.id));
    if (fresh.length) groups.push({ key, items: fresh, weight });
  };
  return { groups, add };
}

/** Texts not tied to a time of day: pinned, this month's, then each category in turn. */
function addGeneral(add: (key: string, items: ContentItem[], weight: number) => void, base: ContentItem[]) {
  const general = base.filter(anyTime);
  add('pinned', general.filter((i) => i.pinned), 2);
  add('month', general.filter((i) => i.months && i.months.length), 2);
  const cats = new Map<string, ContentItem[]>();
  for (const i of general) {
    const k = i.category || i.kind;
    if (!cats.has(k)) cats.set(k, []);
    cats.get(k)!.push(i);
  }
  for (const [k, items] of cats) add('cat:' + k, items, 1);
}

/** Texts eligible for the normal centre panel right now, grouped. */
export function contentGroups(all: readonly ContentItem[], ctx: PickContext, series: readonly ContentSeries[] = SERIES): Group[] {
  const { prefs } = ctx;
  const off = new Set(prefs.categoriesOff);
  const on = (i: ContentItem) => !(i.category && off.has(i.category));
  const shown = displayableContent(all, undefined, { hijriMonth: ctx.hijri.month, today: ctx.todayIso }).filter(on);
  const qa = qaItems(shown.filter((i) => i.question), ctx.settings, ctx.today, ctx.now);
  const base = shown.filter(standsAlone)
    .concat(seriesItems(all, series, { hijriMonth: ctx.hijri.month, todayIso: ctx.todayIso, epochDay: ctx.today.epochDay }).filter(on));
  const byDay = prefs.rotation !== 'continuous';
  const day = (): Group[] => {
    const { items } = dayTexts(all, ctx.today, prefs, ctx.dayPlans, series);
    return items.length ? [{ key: 'day', items, weight: 3 }] : [];
  };

  if (!prefs.auto) {
    if (byDay) return day();
    const items = base.concat(qa);
    return items.length ? [{ key: 'all', items: sortStable(items, byPriority), weight: 1 }] : [];
  }
  const occ = activeOccasions(ctx.settings, prefs, ctx.today, ctx.hijri, ctx.now);
  const { groups, add } = grouper();
  // Texts tied to a time window show only inside it, and get the most turns.
  for (const o of OCCASIONS) if (occ.has(o)) add('occ:' + o, base.filter((i) => i.occasions && i.occasions.includes(o)), 3);
  if (byDay) {
    add('cat:qa', qa, 1);
    return groups.concat(day());
  }
  addGeneral(add, base.concat(qa));
  return groups;
}

/**
 * The set of texts for one whole day (daily and weekly rotation), the same from midnight to
 * midnight: the manager's list for that day, or else an automatic one that moves through the
 * library day by day. `spare` holds the texts that would come next, for adding one more.
 */
export function dayTexts(all: readonly ContentItem[], day: DaySchedule, prefs: SchedulePrefs, plans: DayPlans | undefined, series: readonly ContentSeries[] = SERIES): { items: ContentItem[]; edited: boolean; spare: ContentItem[] } {
  const off = new Set(prefs.categoriesOff);
  const inSeries = seriesItems(all, series, { hijriMonth: day.hijri.month, todayIso: day.date, epochDay: day.epochDay });
  const base = displayableContent(all, undefined, { hijriMonth: day.hijri.month, today: day.date }).filter(standsAlone)
    .concat(inSeries).filter((i) => !(i.category && off.has(i.category)));
  const { groups, add } = grouper();
  if (prefs.auto) addGeneral(add, base); else add('all', base, 1);
  const total = groups.reduce((s, g) => s + g.items.length, 0);
  const take = Math.min(Math.max(1, prefs.perPeriod), total);
  // Saturday-based week number (weekday 6 = Saturday).
  const period = prefs.rotation === 'weekly' ? Math.floor((day.epochDay - ((weekday(day.epochDay) + 1) % 7)) / 7) : day.epochDay;
  const plan = plans && plans[day.date];
  // Enough beyond the list that one more can always be added.
  const want = Math.min(total, (plan ? plan.length : take) + take + 1);
  const picked: ContentItem[] = [];
  const seen = new Set<string>();
  for (let k = 0; picked.length < want && k < want * 20; k++) {
    const p = pickContent(groups, period * take + k);
    if (p && !seen.has(p.item.id)) { seen.add(p.item.id); picked.push(p.item); }
  }
  // A text the manager put on a day shows that day even if it is meant for another time, but
  // never while it is hidden.
  const byId = new Map(displayableContent(all).concat(inSeries).map((i) => [i.id, i] as const));
  const items = (plan || []).map((id) => byId.get(id)).filter((x): x is ContentItem => !!x);
  if (!plan || !items.length) return { items: picked.slice(0, take), edited: false, spare: picked.slice(take) };
  return { items, edited: true, spare: picked.filter((i) => !plan.includes(i.id)) };
}

/** What the manager can put on a day: every shown text that can stand alone, and that day's series. */
export function dayChoices(all: readonly ContentItem[], day: DaySchedule, series: readonly ContentSeries[] = SERIES): ContentItem[] {
  return displayableContent(all).filter(standsAlone)
    .concat(seriesItems(all, series, { hijriMonth: day.hijri.month, todayIso: day.date, epochDay: day.epochDay }));
}

/** Longer texts would not be readable in a small card, and a text is never cut. */
const MAX_SMALL_CARD_CHARS = 240;

/**
 * The text for the small card beside Friday's or Ramadan's times, a different one each hour.
 * Only texts about that occasion, following the manager's hidden texts and switched-off sections.
 */
export function occasionText(all: readonly ContentItem[], about: 'friday' | 'ramadan', ctx: PickContext): ContentItem | null {
  const off = new Set(ctx.prefs.categoriesOff);
  const occ = activeOccasions(ctx.settings, ctx.prefs, ctx.today, ctx.hijri, ctx.now);
  const fits = (i: ContentItem) => (about === 'friday'
    ? !!i.occasions && i.occasions.includes('friday')
    // Texts shared with another month are about something else, e.g. the ten days of Dhul Hijjah.
    : !!i.months && i.months.length === 1 && i.months[0] === 9 && (anyTime(i) || i.occasions!.some((o) => occ.has(o))));
  const items = displayableContent(all, undefined, { hijriMonth: ctx.hijri.month, today: ctx.todayIso })
    .filter((i) => standsAlone(i) && fits(i) && !(i.category && off.has(i.category)) && i.text.length <= MAX_SMALL_CARD_CHARS);
  return items.length ? items[Math.floor(ctx.now / 3600000) % items.length]! : null;
}

/** Texts that show at their own time on this day (e.g. morning adhkar), counted by occasion. */
export function timedTexts(all: readonly ContentItem[], settings: Settings, prefs: SchedulePrefs, day: DaySchedule): { occasion: Occasion; count: number }[] {
  const off = new Set(prefs.categoriesOff);
  const items = displayableContent(all, undefined, { hijriMonth: day.hijri.month, today: day.date }).filter((i) => !i.forId && !(i.category && off.has(i.category)));
  const active = new Set<Occasion>(['adhan', 'before_iqama', 'after_fard']);
  if (prefs.auto) {
    const start = day.epochDay * 86400000 - settings.location.utcOffsetMinutes * 60000;
    for (let m = 0; m < 1440; m += 15) activeOccasions(settings, prefs, day, day.hijri, start + m * 60000).forEach((o) => active.add(o));
  }
  return OCCASIONS.filter((o) => active.has(o))
    .map((o) => ({ occasion: o, count: items.filter((i) => i.occasions && i.occasions.includes(o)).length })).filter((x) => x.count > 0);
}

/** Tafsir texts linked to this item (shown as its explanation), unless the tafsir section is off. */
export function linkedTafsir(all: readonly ContentItem[], item: ContentItem, prefs: SchedulePrefs): ContentItem[] {
  if (prefs.categoriesOff.includes('tafsir') || prefs.tafsir === 'none') return [];
  const list = all.filter((x) => x.forId === item.id && x.status === 'active');
  if (prefs.tafsir === 'auto') return sortStable(list, (a, b) => a.text.length - b.text.length).slice(0, 1);
  return list.filter((x) => (x.book || 'sadi') === prefs.tafsir).slice(0, 1);
}

/** Turn order of groups, with heavier groups spread out (e.g. A B A C A D). */
function sequence(groups: Group[]): number[] {
  const seq: number[] = [];
  const credit = groups.map(() => 0);
  const total = groups.reduce((s, g) => s + g.weight, 0);
  for (let n = 0; n < total; n++) {
    let best = 0;
    groups.forEach((g, i) => { credit[i]! += g.weight; if (credit[i]! > credit[best]!) best = i; });
    credit[best]! -= total;
    seq.push(best);
  }
  return seq;
}

/** The text for time slot `slot` (slot = floor(now / rotation length)), or null. */
export function pickContent(groups: Group[], slot: number): { item: ContentItem; group: string; position: number; groupSize: number } | null {
  if (!groups.length) return null;
  const seq = sequence(groups);
  const L = seq.length;
  const round = Math.floor(slot / L);
  const pos = ((slot % L) + L) % L;
  const gi = seq[pos]!;
  const g = groups[gi]!;
  const perRound = seq.filter((x) => x === gi).length;
  const before = seq.slice(0, pos).filter((x) => x === gi).length;
  const n = round * perRound + before;
  const idx = ((n % g.items.length) + g.items.length) % g.items.length;
  return { item: g.items[idx]!, group: g.key, position: idx, groupSize: g.items.length };
}

/** Adhkar for the post-prayer screen, in their set order. */
export function postPrayerAdhkar(all: readonly ContentItem[], prayer: PrayerId | null, ctx: { hijriMonth: number; today: string; categoriesOff: ContentCategory[] }): ContentItem[] {
  const off = new Set(ctx.categoriesOff);
  return displayableContent(all, undefined, { hijriMonth: ctx.hijriMonth, today: ctx.today, prayer })
    .filter((i) => !(i.category && off.has(i.category)))
    .filter((i) => {
      if (i.kind === 'postPrayerAdhkar') return true;
      if (!isDhikr(i)) return false;
      const o = i.occasions || [];
      return o.includes('after_fard') || (!!prayer && o.includes(('after_' + prayer) as Occasion));
    });
}

/** Texts for the wait between adhan and iqama (occasion 'before_iqama'): prayer manners and virtues. */
export function waitTexts(all: readonly ContentItem[], ctx: { hijriMonth: number; today: string; categoriesOff: ContentCategory[] }): ContentItem[] {
  const off = new Set(ctx.categoriesOff);
  const items = displayableContent(all, undefined, { hijriMonth: ctx.hijriMonth, today: ctx.today })
    .filter((i) => !(i.category && off.has(i.category)))
    .filter((i) => !!i.occasions && i.occasions.includes('before_iqama'));
  return sortStable(items, byPriority);
}

/** Texts for the adhan screen (occasion 'adhan'). */
export function adhanTexts(all: readonly ContentItem[], ctx: { hijriMonth: number; today: string; categoriesOff: ContentCategory[] }): ContentItem[] {
  const off = new Set(ctx.categoriesOff);
  return displayableContent(all, undefined, { hijriMonth: ctx.hijriMonth, today: ctx.today })
    .filter((i) => !(i.category && off.has(i.category)))
    .filter((i) => !!i.occasions && i.occasions.includes('adhan'));
}
