// The prayer-state engine. The current screen mode is a pure function of
// (settings, overrides, clock): nothing is stored, so a restart, a midnight,
// a clock correction or a settings change can never leave the TV in a wrong mode.

import { buildDaySchedule, type DaySchedule, type PrayerSlot } from './schedule.js';
import { type Override, type PrayerId, type Settings } from './settings.js';
import { localEpochDay, MINUTE } from './time.js';
import { toHijri, type HijriDate } from './hijri.js';

export type Mode = 'normal' | 'adhan' | 'iqamaCountdown' | 'khutbah' | 'iqama' | 'prayer' | 'adhkar';

export interface Segment {
  mode: Exclude<Mode, 'normal'>;
  prayer: PrayerId;
  jumuah: boolean;
  date: string;
  start: number;
  end: number;
}

export interface DisplayState {
  now: number;
  mode: Mode;
  /** Prayer the current mode belongs to (null in normal mode). */
  prayer: PrayerId | null;
  jumuah: boolean;
  /** When the current mode ends (null in normal mode). */
  modeEndsAt: number | null;
  /** Target of the big countdown: iqama time in iqamaCountdown/khutbah, else next adhan. */
  countdownTo: number;
  next: { prayer: PrayerId; jumuah: boolean; adhan: number; iqama: number };
  today: DaySchedule;
  /** Hijri date to show, following the midnight/maghrib rule. */
  hijri: HijriDate;
}

/** Builds the timed segments of one prayer, cut short at `limit` (the next adhan). */
export function prayerSegments(settings: Settings, day: DaySchedule, slot: PrayerSlot, overrides: readonly Override[], limit: number): Segment[] {
  const rule = settings.prayers[slot.id];
  let iqama = slot.iqama;
  let prayerEnd: number | null = null;
  for (const o of overrides) {
    if (o.date !== day.date || o.prayer !== slot.id) continue;
    if (o.kind === 'startIqamaNow' && o.at >= slot.adhan && o.at < iqama) iqama = o.at;
  }
  const cue = settings.iqamaCueMinutes * MINUTE;
  const prayerLen = (slot.jumuah ? settings.jumuah.prayerMinutes : rule.prayerMinutes) * MINUTE;
  prayerEnd = iqama + Math.max(cue, prayerLen);
  for (const o of overrides) {
    if (o.date === day.date && o.prayer === slot.id && o.kind === 'endPrayerNow' && o.at >= iqama && o.at < prayerEnd) prayerEnd = o.at;
  }
  const adhkarLen = rule.adhkarEnabled ? (slot.jumuah ? settings.jumuah.adhkarMinutes : rule.adhkarMinutes) * MINUTE : 0;
  const adhanEnd = Math.min(slot.adhan + rule.adhanScreenMinutes * MINUTE, iqama);
  const iqamaEnd = Math.min(iqama + cue, prayerEnd);
  const base = { prayer: slot.id, jumuah: slot.jumuah, date: day.date };
  const raw: Segment[] = [
    { ...base, mode: 'adhan', start: slot.adhan, end: adhanEnd },
    { ...base, mode: slot.jumuah ? 'khutbah' : 'iqamaCountdown', start: adhanEnd, end: iqama },
    { ...base, mode: 'iqama', start: iqama, end: iqamaEnd },
    { ...base, mode: 'prayer', start: iqamaEnd, end: prayerEnd },
    { ...base, mode: 'adhkar', start: prayerEnd, end: prayerEnd + adhkarLen },
  ];
  return raw
    .map((s) => ({ ...s, end: Math.min(s.end, limit) }))
    .filter((s) => s.end > s.start);
}

const ORDER: PrayerId[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

/** All segments from yesterday's Isha to tomorrow's Isha, in time order. */
export function segmentsAround(settings: Settings, overrides: readonly Override[], epochDay: number): { days: DaySchedule[]; segments: Segment[] } {
  const days = [epochDay - 1, epochDay, epochDay + 1, epochDay + 2].map((d) => buildDaySchedule(settings, d, overrides));
  const slots: { day: DaySchedule; slot: PrayerSlot }[] = [];
  for (const day of days) for (const id of ORDER) slots.push({ day, slot: day.prayers[id] });
  const segments: Segment[] = [];
  for (let i = 0; i < slots.length - 1; i++) {
    const cur = slots[i]!, nxt = slots[i + 1]!;
    segments.push(...prayerSegments(settings, cur.day, cur.slot, overrides, nxt.slot.adhan));
  }
  return { days, segments };
}

export function computeState(settings: Settings, overrides: readonly Override[], now: number): DisplayState {
  const off = settings.location.utcOffsetMinutes;
  const epochDay = localEpochDay(now, off);
  const { days, segments } = segmentsAround(settings, overrides, epochDay);
  const today = days[1]!;
  const seg = segments.find((s) => now >= s.start && now < s.end) ?? null;

  // Next adhan strictly after now.
  let next: DisplayState['next'] | null = null;
  for (const day of days) {
    for (const id of ORDER) {
      const p = day.prayers[id];
      if (p.adhan > now) { next = { prayer: id, jumuah: p.jumuah, adhan: p.adhan, iqama: p.iqama }; break; }
    }
    if (next) break;
  }
  if (!next) throw new Error('No upcoming prayer found');

  let countdownTo = next.adhan;
  if (seg && (seg.mode === 'iqamaCountdown' || seg.mode === 'khutbah')) countdownTo = seg.end;

  const hijri = settings.hijriDateChange === 'maghrib' && now >= today.prayers.maghrib.adhan
    ? toHijri(epochDay + 1, settings.hijriOffsetDays)
    : today.hijri;

  return {
    now,
    mode: seg ? seg.mode : 'normal',
    prayer: seg ? seg.prayer : null,
    jumuah: seg ? seg.jumuah : false,
    modeEndsAt: seg ? seg.end : null,
    countdownTo,
    next,
    today,
    hijri,
  };
}
