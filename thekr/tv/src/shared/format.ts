// Arabic display formatting shared by the TV screen and the phone panel.
// Times are always shown in the mosque's UTC offset, never the device's zone.

import { HIJRI_MONTHS_AR, type HijriDate } from '../../../core/src/index.js';

export type Numerals = 'arabic' | 'latin';

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export function digits(s: string | number, n: Numerals): string {
  const str = String(s);
  return n === 'latin' ? str : str.replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]!);
}

export const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const GREG_MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

export interface LocalParts { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number }

export function localParts(ms: number, offsetMinutes: number): LocalParts {
  const d = new Date(ms + offsetMinutes * 60000);
  return {
    year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
    hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds(), weekday: d.getUTCDay(),
  };
}

const pad = (n: number) => (n < 10 ? '0' + n : '' + n);

/** "5:06" + "ص" in 12-hour mode, "17:06" + "" in 24-hour mode. */
export function clockParts(ms: number, offsetMinutes: number, clock24: boolean, n: Numerals): { hm: string; mer: string; sec: string } {
  const p = localParts(ms, offsetMinutes);
  const sec = digits(pad(p.second), n);
  if (clock24) return { hm: digits(pad(p.hour) + ':' + pad(p.minute), n), mer: '', sec };
  const h = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return { hm: digits(h + ':' + pad(p.minute), n), mer: p.hour < 12 ? 'ص' : 'م', sec };
}

export function timeText(ms: number, offsetMinutes: number, clock24: boolean, n: Numerals): string {
  const c = clockParts(ms, offsetMinutes, clock24, n);
  return c.mer ? c.hm + ' ' + c.mer : c.hm;
}

/** "2:14:30" or "14:30". */
export function countdown(msLeft: number, n: Numerals): string {
  const total = Math.max(0, Math.ceil(msLeft / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return digits(h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s), n);
}

export function hijriText(h: HijriDate, weekday: number | null, n: Numerals): string {
  const w = weekday === null ? '' : WEEKDAYS_AR[weekday] + ' ';
  return w + digits(h.day, n) + ' ' + HIJRI_MONTHS_AR[h.month - 1] + ' ' + digits(h.year, n) + ' هـ';
}

export function gregText(ms: number, offsetMinutes: number, n: Numerals): string {
  const p = localParts(ms, offsetMinutes);
  return digits(p.day, n) + ' ' + GREG_MONTHS_AR[p.month - 1] + ' ' + digits(p.year, n) + ' م';
}

export function minutesText(min: number, n: Numerals): string {
  if (min === 1) return 'دقيقة واحدة';
  if (min === 2) return 'دقيقتين';
  if (min >= 3 && min <= 10) return digits(min, n) + ' دقائق';
  return digits(min, n) + ' دقيقة';
}

export function daysText(d: number, n: Numerals): string {
  if (d <= 0) return 'اليوم';
  if (d === 1) return 'يوم واحد';
  if (d === 2) return 'يومين';
  if (d >= 3 && d <= 10) return digits(d, n) + ' أيام';
  return digits(d, n) + ' يومًا';
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
