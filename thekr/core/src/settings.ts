// Settings schema, defaults and validation. The TV stores one Settings document;
// the phone sends partial changes, which are validated with the same code here.

import { parseHhMm, parseIsoDate } from './time.js';

export type PrayerId = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export const PRAYER_IDS: readonly PrayerId[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

export const PRAYER_NAMES_AR: Record<PrayerId | 'sunrise' | 'jumuah', string> = {
  fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر',
  maghrib: 'المغرب', isha: 'العشاء', jumuah: 'الجمعة',
};

export type IqamaRule = { kind: 'offset'; minutes: number } | { kind: 'fixed'; time: string };

export interface PrayerRule {
  iqama: IqamaRule;
  /** Minutes added to the computed adhan time to match the official timetable. */
  correctionMinutes: number;
  /** How long the full-screen adhan notice stays up. */
  adhanScreenMinutes: number;
  /** Quiet prayer screen length, counted from iqama. */
  prayerMinutes: number;
  adhkarEnabled: boolean;
  adhkarMinutes: number;
}

export interface Settings {
  version: 1;
  location: { city: string; latitude: number; longitude: number; utcOffsetMinutes: number };
  method: 'UmmAlQura';
  sunriseCorrectionMinutes: number;
  hijriOffsetDays: number;
  hijriDateChange: 'midnight' | 'maghrib';
  iqamaCueMinutes: number;
  prayers: Record<PrayerId, PrayerRule>;
  jumuah: {
    enabled: boolean;
    /** When the Friday adhan / khutbah starts: at computed Dhuhr, or a fixed time. */
    start: { kind: 'dhuhr' } | { kind: 'fixed'; time: string };
    /** Minutes from the Friday adhan to the iqama (khutbah length). */
    khutbahMinutes: number;
    prayerMinutes: number;
    adhkarMinutes: number;
  };
  ramadan: {
    /** auto: by Umm al-Qura month 9; on/off: forced by the imam. */
    mode: 'auto' | 'on' | 'off';
    /** Umm al-Qura practice: Isha 120 min after Maghrib in Ramadan instead of 90. */
    ishaExtraMinutes: number;
  };
}

function rule(iqamaMinutes: number, prayerMinutes: number): PrayerRule {
  return {
    iqama: { kind: 'offset', minutes: iqamaMinutes },
    correctionMinutes: 0,
    adhanScreenMinutes: 2,
    prayerMinutes,
    adhkarEnabled: true,
    adhkarMinutes: 5,
  };
}

/**
 * Defaults: Riyadh, Umm al-Qura. Iqama minutes are editable starting values
 * (the mosque's own values were not known on 16 Dec 2026).
 */
export function defaultSettings(): Settings {
  return {
    version: 1,
    location: { city: 'الرياض', latitude: 24.7136, longitude: 46.6753, utcOffsetMinutes: 180 },
    method: 'UmmAlQura',
    sunriseCorrectionMinutes: 0,
    hijriOffsetDays: 0,
    hijriDateChange: 'midnight',
    iqamaCueMinutes: 1,
    prayers: {
      fajr: rule(25, 15),
      dhuhr: rule(20, 12),
      asr: rule(20, 12),
      maghrib: rule(10, 12),
      isha: rule(20, 12),
    },
    jumuah: { enabled: true, start: { kind: 'dhuhr' }, khutbahMinutes: 20, prayerMinutes: 12, adhkarMinutes: 5 },
    ramadan: { mode: 'auto', ishaExtraMinutes: 30 },
  };
}

export interface ValidationError { path: string; message: string }

function intIn(v: unknown, lo: number, hi: number): boolean {
  return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
}

/** Returns a list of problems; an empty list means the settings are safe to use. */
export function validateSettings(s: Settings): ValidationError[] {
  const e: ValidationError[] = [];
  const add = (path: string, message: string) => e.push({ path, message });
  if (s.version !== 1) add('version', 'Unknown settings version');
  const loc = s.location;
  if (!(typeof loc.latitude === 'number' && Math.abs(loc.latitude) <= 66)) add('location.latitude', 'Latitude must be between -66 and 66');
  if (!(typeof loc.longitude === 'number' && Math.abs(loc.longitude) <= 180)) add('location.longitude', 'Longitude must be between -180 and 180');
  if (!intIn(loc.utcOffsetMinutes, -720, 840)) add('location.utcOffsetMinutes', 'Invalid UTC offset');
  if (s.method !== 'UmmAlQura') add('method', 'Only Umm al-Qura is supported');
  if (!intIn(s.sunriseCorrectionMinutes, -30, 30)) add('sunriseCorrectionMinutes', 'Correction must be -30 to 30 minutes');
  if (!intIn(s.hijriOffsetDays, -2, 2)) add('hijriOffsetDays', 'Hijri offset must be -2 to 2 days');
  if (s.hijriDateChange !== 'midnight' && s.hijriDateChange !== 'maghrib') add('hijriDateChange', 'Must be midnight or maghrib');
  if (!intIn(s.iqamaCueMinutes, 0, 5)) add('iqamaCueMinutes', 'Must be 0 to 5 minutes');
  for (const id of PRAYER_IDS) {
    const p = s.prayers[id];
    const base = `prayers.${id}`;
    if (!p) { add(base, 'Missing'); continue; }
    if (p.iqama.kind === 'offset') {
      if (!intIn(p.iqama.minutes, 0, 90)) add(`${base}.iqama.minutes`, 'Iqama must be 0 to 90 minutes after adhan');
    } else if (p.iqama.kind === 'fixed') {
      if (parseHhMm(p.iqama.time) === null) add(`${base}.iqama.time`, 'Time must be HH:MM');
    } else add(`${base}.iqama`, 'Unknown iqama rule');
    if (!intIn(p.correctionMinutes, -30, 30)) add(`${base}.correctionMinutes`, 'Correction must be -30 to 30 minutes');
    if (!intIn(p.adhanScreenMinutes, 0, 10)) add(`${base}.adhanScreenMinutes`, 'Must be 0 to 10 minutes');
    if (!intIn(p.prayerMinutes, 1, 60)) add(`${base}.prayerMinutes`, 'Must be 1 to 60 minutes');
    if (typeof p.adhkarEnabled !== 'boolean') add(`${base}.adhkarEnabled`, 'Must be true or false');
    if (!intIn(p.adhkarMinutes, 0, 30)) add(`${base}.adhkarMinutes`, 'Must be 0 to 30 minutes');
  }
  const j = s.jumuah;
  if (j.start.kind === 'fixed' && parseHhMm(j.start.time) === null) add('jumuah.start.time', 'Time must be HH:MM');
  if (!intIn(j.khutbahMinutes, 5, 90)) add('jumuah.khutbahMinutes', 'Must be 5 to 90 minutes');
  if (!intIn(j.prayerMinutes, 1, 60)) add('jumuah.prayerMinutes', 'Must be 1 to 60 minutes');
  if (!intIn(j.adhkarMinutes, 0, 30)) add('jumuah.adhkarMinutes', 'Must be 0 to 30 minutes');
  if (!['auto', 'on', 'off'].includes(s.ramadan.mode)) add('ramadan.mode', 'Must be auto, on or off');
  if (!intIn(s.ramadan.ishaExtraMinutes, 0, 60)) add('ramadan.ishaExtraMinutes', 'Must be 0 to 60 minutes');
  return e;
}

/** One-day manual changes made from the phone or remote. They expire with their date. */
export type Override =
  | { kind: 'iqamaTime'; date: string; prayer: PrayerId; time: string }
  | { kind: 'startIqamaNow'; date: string; prayer: PrayerId; at: number }
  | { kind: 'endPrayerNow'; date: string; prayer: PrayerId; at: number };

export function validateOverride(o: Override): ValidationError[] {
  const e: ValidationError[] = [];
  if (parseIsoDate(o.date) === null) e.push({ path: 'date', message: 'Date must be YYYY-MM-DD' });
  if (!PRAYER_IDS.includes(o.prayer)) e.push({ path: 'prayer', message: 'Unknown prayer' });
  if (o.kind === 'iqamaTime' && parseHhMm(o.time) === null) e.push({ path: 'time', message: 'Time must be HH:MM' });
  if ((o.kind === 'startIqamaNow' || o.kind === 'endPrayerNow') && !Number.isFinite(o.at)) e.push({ path: 'at', message: 'Missing time' });
  return e;
}

/** Drops overrides for days before `todayIso`, so forgotten changes never linger. */
export function pruneOverrides(list: readonly Override[], todayIso: string): Override[] {
  return list.filter((o) => o.date >= todayIso);
}
