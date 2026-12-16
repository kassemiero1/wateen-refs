// Local-time helpers for a fixed UTC offset (Saudi Arabia: UTC+3, no daylight saving).
// Everything inside the core works in epoch milliseconds plus an offset in minutes,
// so results do not depend on the device's own time-zone setting.

export const MINUTE = 60_000;
export const DAY = 86_400_000;

/** Days since 1970-01-01 for the local calendar day that contains `ms`. */
export function localEpochDay(ms: number, utcOffsetMinutes: number): number {
  return Math.floor((ms + utcOffsetMinutes * MINUTE) / DAY);
}

/** Epoch ms of local midnight that starts `epochDay`. */
export function localMidnight(epochDay: number, utcOffsetMinutes: number): number {
  return epochDay * DAY - utcOffsetMinutes * MINUTE;
}

export interface Ymd { year: number; month: number; day: number }

export function epochDayToYmd(epochDay: number): Ymd {
  const d = new Date(epochDay * DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function ymdToEpochDay(y: number, m: number, d: number): number {
  return Math.floor(Date.UTC(y, m - 1, d) / DAY);
}

/** ISO date string (YYYY-MM-DD) of an epoch day. */
export function isoDate(epochDay: number): string {
  const { year, month, day } = epochDayToYmd(epochDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseIsoDate(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const day = ymdToEpochDay(y, mo, d);
  const back = epochDayToYmd(day);
  return back.year === y && back.month === mo && back.day === d ? day : null;
}

/** Parses "HH:MM" (24-hour) into minutes after midnight, or null if invalid. */
export function parseHhMm(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Day of week of an epoch day: 0 = Sunday … 5 = Friday, 6 = Saturday. */
export function weekday(epochDay: number): number {
  return ((epochDay % 7) + 7 + 4) % 7; // 1970-01-01 was a Thursday
}
