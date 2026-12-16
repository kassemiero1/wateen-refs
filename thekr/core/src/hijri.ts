// Umm al-Qura Hijri calendar from the official month-start table (1343–1500 AH),
// with a manual day offset for moon-sighting announcements.

import { FIRST_HIJRI_YEAR, MONTH_START_DAYS } from './ummalqura-data.js';
import { ymdToEpochDay } from './time.js';

export interface HijriDate { year: number; month: number; day: number }

export const HIJRI_MONTHS_AR = [
  'محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة',
  'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة',
] as const;

export const FIRST_SUPPORTED_DAY = MONTH_START_DAYS[0]!;
/** Last supported day (inclusive): the day before the end marker. */
export const LAST_SUPPORTED_DAY = MONTH_START_DAYS[MONTH_START_DAYS.length - 1]! - 1;

export class HijriRangeError extends RangeError {}

/** Converts an epoch day (days since 1970-01-01) to an Umm al-Qura date. */
export function toHijri(epochDay: number, offsetDays = 0): HijriDate {
  const day = epochDay + offsetDays;
  if (day < FIRST_SUPPORTED_DAY || day > LAST_SUPPORTED_DAY) {
    throw new HijriRangeError(`Date outside the Umm al-Qura table (1343–1500 AH)`);
  }
  // Binary search for the last month start <= day.
  let lo = 0, hi = MONTH_START_DAYS.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (MONTH_START_DAYS[mid]! <= day) lo = mid; else hi = mid - 1;
  }
  const year = FIRST_HIJRI_YEAR + Math.floor(lo / 12);
  const month = (lo % 12) + 1;
  return { year, month, day: day - MONTH_START_DAYS[lo]! + 1 };
}

/** Number of days in a Hijri month (29 or 30). */
export function hijriMonthLength(year: number, month: number): number {
  const i = (year - FIRST_HIJRI_YEAR) * 12 + (month - 1);
  const a = MONTH_START_DAYS[i], b = MONTH_START_DAYS[i + 1];
  if (a === undefined || b === undefined) throw new HijriRangeError('Hijri month outside table');
  return b - a;
}

/** Converts an Umm al-Qura date back to an epoch day (before any offset). */
export function fromHijri(h: HijriDate): number {
  const len = hijriMonthLength(h.year, h.month);
  if (h.day < 1 || h.day > len) throw new HijriRangeError('Invalid Hijri day');
  const i = (h.year - FIRST_HIJRI_YEAR) * 12 + (h.month - 1);
  return MONTH_START_DAYS[i]! + h.day - 1;
}

export function gregorianToHijri(y: number, m: number, d: number, offsetDays = 0): HijriDate {
  return toHijri(ymdToEpochDay(y, m, d), offsetDays);
}

/** Years left in the table from a given epoch day, for an early warning on screen. */
export function yearsOfTableLeft(epochDay: number): number {
  return (LAST_SUPPORTED_DAY - epochDay) / 365.25;
}
