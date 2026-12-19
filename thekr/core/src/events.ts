// Mosque events shown on the screen: lessons after prayers and Ramadan tarawih.

import type { Lesson, ThekrConfig } from './config.js';
import { buildDaySchedule } from './schedule.js';
import { isoDate, weekday } from './time.js';

/** Lessons held on this civil day, in prayer order. */
export function lessonsOn(lessons: readonly Lesson[], epochDay: number): Lesson[] {
  const date = isoDate(epochDay);
  const wd = weekday(epochDay);
  const order = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  return lessons
    .filter((l) => l.enabled)
    .filter((l) => (!l.startDate || date >= l.startDate) && (!l.endDate || date <= l.endDate))
    .filter((l) => l.dates.includes(date) || l.weekdays.includes(wd))
    .sort((a, b) => order.indexOf(a.prayer) - order.indexOf(b.prayer));
}

/**
 * Tonight's tarawih, if tonight is a Ramadan night. Night n is the evening
 * before Ramadan day n, so it follows the Hijri date of the next civil day.
 */
export function tarawihTonight(c: ThekrConfig, epochDay: number): { night: number; reading: string; imam: string } | null {
  if (!c.tarawih.enabled) return null;
  const h = buildDaySchedule(c.settings, epochDay + 1).hijri;
  if (h.month !== 9) return null;
  const n = c.tarawih.nights[h.day - 1];
  return { night: h.day, reading: n ? n.reading.trim() : '', imam: (n && n.imam.trim()) || c.tarawih.imam.trim() };
}
