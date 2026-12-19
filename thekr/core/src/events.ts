// Mosque events shown on the screen: lessons after prayers and Ramadan tarawih.

import type { Lesson, ThekrConfig } from './config.js';
import { buildDaySchedule } from './schedule.js';
import type { Override, PrayerId } from './settings.js';
import type { DisplayState } from './state.js';
import { isoDate, localEpochDay, weekday } from './time.js';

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
export function tarawihTonight(c: ThekrConfig, epochDay: number): { night: number; reading: string; imam: string; qiyam: string } | null {
  if (!c.tarawih.enabled) return null;
  const h = buildDaySchedule(c.settings, epochDay + 1).hijri;
  if (h.month !== 9) return null;
  const n = c.tarawih.nights[h.day - 1];
  return { night: h.day, reading: n ? n.reading.trim() : '', imam: (n && n.imam.trim()) || c.tarawih.imam.trim(), qiyam: h.day >= 21 ? (c.tarawih.qiyamTime || '') : '' };
}

/** An iqamaTime override that moves this prayer's iqama on that day by `minutes`. */
export function iqamaDelay(c: ThekrConfig, epochDay: number, prayer: PrayerId, minutes: number): Override {
  const d = buildDaySchedule(c.settings, epochDay, c.overrides);
  const off = c.settings.location.utcOffsetMinutes;
  const local = Math.round((d.prayers[prayer].iqama + minutes * 60000 + off * 60000) / 60000);
  const mins = ((local % 1440) + 1440) % 1440;
  const hh = String(Math.floor(mins / 60)).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  return { kind: 'iqamaTime', date: isoDate(epochDay), prayer, time: hh + ':' + mm };
}

/** The prayer the "delay" buttons act on: the one in progress before its iqama, else the next one. */
export function delayTarget(st: DisplayState, utcOffsetMinutes: number): { prayer: PrayerId; epochDay: number } {
  if (st.prayer && (st.mode === 'adhan' || st.mode === 'iqamaCountdown' || st.mode === 'khutbah')) return { prayer: st.prayer, epochDay: st.today.epochDay };
  return { prayer: st.next.prayer, epochDay: localEpochDay(st.next.iqama, utcOffsetMinutes) };
}

export interface IqamaChangeNotice { prayer: PrayerId; day: 'today' | 'tomorrow'; from: number; to: number }

/**
 * Iqama times that differ today or tomorrow from what worshippers are used to:
 * a one-day change (override), or a change of the regular rule made in the last 2 days.
 */
export function iqamaChanges(c: ThekrConfig, epochDay: number, now: number): IqamaChangeNotice[] {
  const out: IqamaChangeNotice[] = [];
  const recent = c.iqamaChange && now - c.iqamaChange.at < 2 * 86400000 ? c.iqamaChange : null;
  for (const [day, ed] of [['today', epochDay], ['tomorrow', epochDay + 1]] as const) {
    const actual = buildDaySchedule(c.settings, ed, c.overrides);
    const plain = buildDaySchedule(c.settings, ed);
    const before = recent ? buildDaySchedule({ ...c.settings, prayers: recent.before }, ed) : null;
    for (const p of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as PrayerId[]) {
      const to = actual.prayers[p].iqama;
      const usual = plain.prayers[p].iqama !== to ? plain.prayers[p].iqama : before ? before.prayers[p].iqama : to;
      if (usual !== to) out.push({ prayer: p, day, from: usual, to });
    }
  }
  return out;
}
