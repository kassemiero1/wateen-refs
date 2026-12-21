// Chooses which religious text the centre panel shows, by time of day and night,
// Hijri month, Friday, and the manager's choices. Stateless: the choice depends only
// on the time slot, so it stays the same after a TV restart and never needs storage.
//
// Variety: texts are grouped (current occasion, this month, pinned, each category).
// Groups take turns by weight; inside a group texts go in order, so no text repeats
// until its group has cycled.

import {
  OCCASIONS, POST_PRAYER_OCCASIONS, displayableContent,
  type ContentCategory, type ContentItem, type Occasion,
} from './content.js';
import { buildDaySchedule, type DaySchedule } from './schedule.js';
import type { PrayerId, Settings } from './settings.js';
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
  return { auto: true, categoriesOff: [], morningMinutesAfterSunrise: 120, suhoorMinutes: 60, rotation: 'continuous', perPeriod: 6, tafsir: 'mukhtasar', hadithExplanations: true };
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

export interface PickContext {
  settings: Settings;
  prefs: SchedulePrefs;
  today: DaySchedule;
  hijri: { month: number; day: number };
  todayIso: string;
  now: number;
}

/** Texts eligible for the normal centre panel right now, grouped. */
export function contentGroups(all: readonly ContentItem[], ctx: PickContext): Group[] {
  const { prefs } = ctx;
  const off = new Set(prefs.categoriesOff);
  const base = displayableContent(all, undefined, { hijriMonth: ctx.hijri.month, today: ctx.todayIso })
    .filter((i) => i.kind !== 'postPrayerAdhkar')
    .filter((i) => !(i.category && off.has(i.category)))
    // Post-prayer adhkar belong only to the adhkar screen.
    .filter((i) => !(isDhikr(i) && i.occasions && i.occasions.length && i.occasions.every((o) => POST_PRAYER_OCCASIONS.includes(o))))
    // Tafsir linked to an ayah shows under that ayah, not on its own.
    .filter((i) => !i.forId)
    // Adhan texts belong only to the adhan screen.
    .filter((i) => !(i.occasions && i.occasions.includes('adhan')))
    // Important-day texts show on their day's card only.
    .filter((i) => !(i.category === 'days'));

  if (!prefs.auto) {
    return base.length ? [{ key: 'all', items: base.slice().sort(byPriority), weight: 1 }] : [];
  }
  const occ = activeOccasions(ctx.settings, prefs, ctx.today, ctx.hijri, ctx.now);
  const groups: Group[] = [];
  const used = new Set<string>();
  const add = (key: string, items: ContentItem[], weight: number) => {
    const fresh = items.filter((i) => !used.has(i.id)).sort(byPriority);
    fresh.forEach((i) => used.add(i.id));
    if (fresh.length) groups.push({ key, items: fresh, weight });
  };
  // Texts tied to a time window show only inside it, and get the most turns.
  for (const o of OCCASIONS) if (occ.has(o)) add('occ:' + o, base.filter((i) => i.occasions && i.occasions.includes(o)), 3);
  add('pinned', base.filter((i) => i.pinned && !(i.occasions && i.occasions.length)), 2);
  add('month', base.filter((i) => i.months && i.months.length && !(i.occasions && i.occasions.length)), 2);
  const general = base.filter((i) => !(i.occasions && i.occasions.length));
  const cats = new Map<string, ContentItem[]>();
  for (const i of general) {
    const k = i.category || i.kind;
    if (!cats.has(k)) cats.set(k, []);
    cats.get(k)!.push(i);
  }
  for (const [k, items] of cats) add('cat:' + k, items, 1);
  if (prefs.rotation === 'daily' || prefs.rotation === 'weekly') return periodGroups(groups, prefs, ctx.today.epochDay);
  return groups;
}

/** Daily / weekly mode: replace the general groups by one fixed set for this day or week. */
function periodGroups(groups: Group[], prefs: SchedulePrefs, epochDay: number): Group[] {
  const occ = groups.filter((g) => g.key.startsWith('occ:'));
  const general = groups.filter((g) => !g.key.startsWith('occ:'));
  if (!general.length) return occ;
  // Saturday-based week number (weekday 6 = Saturday).
  const period = prefs.rotation === 'daily' ? epochDay : Math.floor((epochDay - ((weekday(epochDay) + 1) % 7)) / 7);
  const n = Math.max(1, prefs.perPeriod);
  const total = general.reduce((s, g) => s + g.items.length, 0);
  const take = Math.min(n, total);
  const picked: ContentItem[] = [];
  const seen = new Set<string>();
  for (let k = 0; picked.length < take && k < take * 20; k++) {
    const p = pickContent(general, period * take + k);
    if (p && !seen.has(p.item.id)) { seen.add(p.item.id); picked.push(p.item); }
  }
  return occ.concat([{ key: prefs.rotation === 'daily' ? 'day' : 'week', items: picked, weight: 2 }]);
}

/** Tafsir texts linked to this item (shown as its explanation), unless the tafsir section is off. */
export function linkedTafsir(all: readonly ContentItem[], item: ContentItem, prefs: SchedulePrefs): ContentItem[] {
  if (prefs.categoriesOff.includes('tafsir') || prefs.tafsir === 'none') return [];
  const list = all.filter((x) => x.forId === item.id && x.status === 'active');
  if (prefs.tafsir === 'auto') return list.slice().sort((a, b) => a.text.length - b.text.length).slice(0, 1);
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

/** Texts for the adhan screen (occasion 'adhan'). */
export function adhanTexts(all: readonly ContentItem[], ctx: { hijriMonth: number; today: string; categoriesOff: ContentCategory[] }): ContentItem[] {
  const off = new Set(ctx.categoriesOff);
  return displayableContent(all, undefined, { hijriMonth: ctx.hijriMonth, today: ctx.today })
    .filter((i) => !(i.category && off.has(i.category)))
    .filter((i) => !!i.occasions && i.occasions.includes('adhan'));
}
