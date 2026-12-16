// Daily prayer schedule: Umm al-Qura times from the adhan library, the Ramadan
// Isha rule, per-prayer corrections, Friday (Jumu'ah) and iqama times.

import { CalculationMethod, Coordinates, PrayerTimes } from 'adhan';
import { toHijri, type HijriDate } from './hijri.js';
import { PRAYER_IDS, type Override, type PrayerId, type Settings } from './settings.js';
import { isoDate, localMidnight, MINUTE, parseHhMm, weekday, epochDayToYmd } from './time.js';

export interface PrayerSlot {
  id: PrayerId;
  /** True on Friday Dhuhr when Jumu'ah is enabled. */
  jumuah: boolean;
  adhan: number;
  iqama: number;
}

export interface DaySchedule {
  epochDay: number;
  date: string;
  /** Hijri date of the civil day (with offset applied). */
  hijri: HijriDate;
  friday: boolean;
  ramadan: boolean;
  sunrise: number;
  prayers: Record<PrayerId, PrayerSlot>;
}

/** Whether Ramadan rules apply on a civil day. */
export function isRamadan(settings: Settings, hijri: HijriDate): boolean {
  if (settings.ramadan.mode === 'on') return true;
  if (settings.ramadan.mode === 'off') return false;
  return hijri.month === 9;
}

function roundToMinute(ms: number): number {
  return Math.round(ms / MINUTE) * MINUTE;
}

/** Raw Umm al-Qura times (epoch ms) for a local civil day, before corrections. */
export function computeRawTimes(settings: Settings, epochDay: number, ramadan: boolean) {
  const { latitude, longitude } = settings.location;
  const params = CalculationMethod.UmmAlQura();
  if (ramadan) params.ishaInterval = 90 + settings.ramadan.ishaExtraMinutes;
  const { year, month, day } = epochDayToYmd(epochDay);
  // adhan reads the calendar day with local getters; a local-midnight Date gives the
  // right day whatever the device's time zone is. Results are absolute instants.
  const pt = new PrayerTimes(new Coordinates(latitude, longitude), new Date(year, month - 1, day), params);
  return {
    fajr: pt.fajr.getTime(),
    sunrise: pt.sunrise.getTime(),
    dhuhr: pt.dhuhr.getTime(),
    asr: pt.asr.getTime(),
    maghrib: pt.maghrib.getTime(),
    isha: pt.isha.getTime(),
  };
}

export function buildDaySchedule(settings: Settings, epochDay: number, overrides: readonly Override[] = []): DaySchedule {
  const off = settings.location.utcOffsetMinutes;
  const hijri = toHijri(epochDay, settings.hijriOffsetDays);
  const ramadan = isRamadan(settings, hijri);
  const friday = weekday(epochDay) === 5;
  const raw = computeRawTimes(settings, epochDay, ramadan);
  const midnight = localMidnight(epochDay, off);
  const date = isoDate(epochDay);

  const prayers = {} as Record<PrayerId, PrayerSlot>;
  for (const id of PRAYER_IDS) {
    const rule = settings.prayers[id];
    let adhan = roundToMinute(raw[id] + rule.correctionMinutes * MINUTE);
    const jumuah = id === 'dhuhr' && friday && settings.jumuah.enabled;
    let iqama: number;
    if (jumuah) {
      const start = settings.jumuah.start;
      if (start.kind === 'fixed') adhan = midnight + (parseHhMm(start.time) ?? 0) * MINUTE;
      iqama = adhan + settings.jumuah.khutbahMinutes * MINUTE;
    } else if (rule.iqama.kind === 'fixed') {
      const fixed = midnight + (parseHhMm(rule.iqama.time) ?? 0) * MINUTE;
      // A fixed time earlier than the adhan would be invalid: fall back to the adhan time.
      iqama = Math.max(fixed, adhan);
    } else {
      iqama = adhan + rule.iqama.minutes * MINUTE;
    }
    for (const o of overrides) {
      if (o.kind === 'iqamaTime' && o.date === date && o.prayer === id) {
        const t = parseHhMm(o.time);
        if (t !== null) iqama = Math.max(midnight + t * MINUTE, adhan);
      }
    }
    prayers[id] = { id, jumuah, adhan, iqama };
  }
  return {
    epochDay, date, hijri, friday, ramadan,
    sunrise: roundToMinute(raw.sunrise + settings.sunriseCorrectionMinutes * MINUTE),
    prayers,
  };
}
