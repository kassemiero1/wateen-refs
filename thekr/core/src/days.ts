// Important fasting days. A card reminds people from Maghrib of the evening before
// until Maghrib of the day itself, with a sourced hadith that states the reward.
// Dates follow the screen's Hijri calendar (Umm al-Qura), so the mosque can turn
// any card off if the local sighting differs.

import type { ThekrConfig } from './config.js';
import { DAY_CARD_IDS, type DayCardId } from './content.js';
import { HIJRI_MONTHS_AR, type HijriDate } from './hijri.js';
import { buildDaySchedule } from './schedule.js';
import { weekday } from './time.js';

export const DAY_CARD_NAMES_AR: Record<DayCardId, string> = {
  white: 'الأيام البيض', monday: 'صيام يوم الاثنين', thursday: 'صيام يوم الخميس', dhulhijja10: 'عشر ذي الحجة', arafah: 'يوم عرفة', tasua: 'يوم تاسوعاء', ashura: 'يوم عاشوراء', shawwal: 'ست من شوال',
};

export function defaultDayReminders(): Record<DayCardId, boolean> {
  const r = {} as Record<DayCardId, boolean>;
  for (const id of DAY_CARD_IDS) r[id] = true;
  return r;
}

/** Days when fasting is not allowed: the two Eids and the days of Tashreeq. */
function noFast(h: HijriDate): boolean {
  return (h.month === 10 && h.day === 1) || (h.month === 12 && h.day >= 10 && h.day <= 13);
}

/** Which cards apply to a fasting day with this Hijri date and weekday (0 = Sunday). */
export function dayCardsFor(h: HijriDate, wd: number): DayCardId[] {
  if (noFast(h)) return [];
  const out: DayCardId[] = [];
  if (h.month === 12 && h.day >= 1 && h.day <= 8) out.push('dhulhijja10');
  if (h.month === 12 && h.day === 9) out.push('arafah');
  if (h.month === 1 && h.day === 9) out.push('tasua');
  if (h.month === 1 && h.day === 10) out.push('ashura');
  if (h.month !== 9 && h.day >= 13 && h.day <= 15) out.push('white');
  if (h.month === 10 && h.day >= 2 && h.day <= 20) out.push('shawwal');
  if (h.month !== 9 && wd === 1) out.push('monday');
  if (h.month !== 9 && wd === 4) out.push('thursday');
  return out;
}

export interface DayCard {
  id: DayCardId;
  /** 'today' while the fasting day runs, 'tomorrow' on the evening before. */
  when: 'today' | 'tomorrow';
  hijri: HijriDate;
  title: string;
  line: string;
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const arNum = (n: number) => String(n).replace(/[0-9]/g, (d) => AR_DIGITS.charAt(+d));

const AR_DAY: Record<number, string> = { 13: 'الثالث عشر', 14: 'الرابع عشر', 15: 'الخامس عشر' };

/** The important-day cards to show right now, if any. */
export function activeDayCards(c: ThekrConfig, epochDay: number, now: number): DayCard[] {
  const on = { ...defaultDayReminders(), ...(c.dayReminders || {}) };
  const today = buildDaySchedule(c.settings, epochDay, c.overrides);
  // After Maghrib the reminder is about tomorrow; before it, about today.
  const target = now >= today.prayers.maghrib.adhan ? epochDay + 1 : epochDay;
  const when = target === epochDay ? 'today' : 'tomorrow';
  const h = buildDaySchedule(c.settings, target, c.overrides).hijri;
  const month = HIJRI_MONTHS_AR[h.month - 1] || '';
  const dayWord = when === 'today' ? 'اليوم' : 'غدًا';
  return dayCardsFor(h, weekday(target)).filter((id) => on[id]).map((id): DayCard => {
    let line = dayWord + ' ' + DAY_CARD_NAMES_AR[id];
    if (id === 'white') line = dayWord + ' ' + AR_DAY[h.day] + ' من ' + month + '، من الأيام البيض (١٣ و١٤ و١٥ من كل شهر هجري)';
    if (id === 'monday') line = dayWord + ' يوم الاثنين';
    if (id === 'thursday') line = dayWord + ' يوم الخميس';
    if (id === 'dhulhijja10') line = dayWord + ' ' + arNum(h.day) + ' من ذي الحجة، من أيام العشر';
    if (id === 'arafah') line = dayWord + ' يوم عرفة، التاسع من ذي الحجة';
    if (id === 'tasua') line = dayWord + ' يوم تاسوعاء، التاسع من محرم';
    if (id === 'ashura') line = dayWord + ' يوم عاشوراء، العاشر من محرم';
    if (id === 'shawwal') line = dayWord + ' من أيام شوال بعد العيد';
    return { id, when, hijri: h, title: DAY_CARD_NAMES_AR[id], line };
  });
}
