// Demo mode: shows any screen state on demand by moving the screen's clock
// to a moment just before that state, for a short time. Nothing is saved:
// settings, the real clock and the reliability log are untouched.

import { buildDaySchedule, computeState, delayTarget, iqamaDelay, localEpochDay, localMidnight, weekday, DAY, type ThekrConfig } from '../../../core/src/index.js';

export type DemoScenario = 'normal' | 'adhan' | 'iqamaCountdown' | 'iqama' | 'prayer' | 'adhkar' | 'friday' | 'ramadan' | 'night' | 'urgent' | 'devMode' | 'iqamaChange' | 'quickMsgPrayer' | 'suhoor' | 'tour';
export const DEMO_NAMES: Record<DemoScenario, string> = {
  normal: 'الشاشة العادية', adhan: 'الأذان', iqamaCountdown: 'العد للإقامة', iqama: 'الإقامة', prayer: 'الصلاة قائمة', adhkar: 'أذكار بعد الصلاة',
  friday: 'خطبة الجمعة', ramadan: 'رمضان', night: 'المظهر الليلي', urgent: 'تنبيه عاجل', devMode: 'تنبيه وضع المطوّر', iqamaChange: 'لافتة تغيّر الإقامة', quickMsgPrayer: 'رسالة سريعة أثناء الصلاة', suhoor: 'ليل رمضان (السحور)', tour: 'جولة على كل الحالات',
};
export const TOUR: DemoScenario[] = ['adhan', 'iqamaCountdown', 'iqama', 'prayer', 'adhkar', 'friday', 'ramadan', 'night', 'suhoor', 'urgent', 'quickMsgPrayer', 'iqamaChange', 'devMode'];

export interface DemoOptions { ramadan?: boolean; friday?: boolean }

export interface DemoState {
  scenario: DemoScenario;
  options: DemoOptions;
  /** Added to the real time while the demo runs. */
  offsetMs: number;
  endsAt: number;
  fakeUrgent: boolean;
  fakeDevMode: boolean;
  fakeDelay?: boolean;
}

/**
 * Where the demo starts from: the real now, or the same time of day on the next
 * Ramadan day and/or Friday (Friday: mid-morning, so the next prayer is Jumu'ah).
 */
export function demoBase(c: ThekrConfig, now: number, o: DemoOptions): number {
  if (!o.ramadan && !o.friday) return now;
  const s = c.settings;
  const off = s.location.utcOffsetMinutes;
  const today = localEpochDay(now, off);
  const timeOfDay = now - localMidnight(today, off);
  for (let d = today; d < today + 800; d++) {
    if (o.friday && weekday(d) !== 5) continue;
    const day = buildDaySchedule(s, d);
    if (o.ramadan && !day.ramadan) continue;
    if (o.friday) return day.sunrise + 3600000;
    // Stay inside the Ramadan day: before Fajr would belong to the previous (non-Ramadan) night.
    const t = localMidnight(d, off) + timeOfDay;
    return t < day.prayers.fajr.adhan ? day.prayers.fajr.adhan - 600000 : t;
  }
  return now;
}

/** Target screen time for a scenario, computed from the real "now". */
export function demoTarget(c: ThekrConfig, scenario: DemoScenario, realNow: number, o: DemoOptions = {}): number {
  const now = demoBase(c, realNow, o);
  const s = c.settings;
  const off = s.location.utcOffsetMinutes;
  const st = computeState(s, c.overrides, now);
  const next = st.next;
  const rule = s.prayers[next.prayer];
  switch (scenario) {
    case 'normal': {
      // The next moment with no prayer state on screen.
      for (let t = now; t < now + DAY; t += 300000) if (computeState(s, c.overrides, t).mode === 'normal') return t;
      return now;
    }
    case 'adhan': return next.adhan - 4000;
    case 'iqamaCountdown': return Math.max(next.adhan + rule.adhanScreenMinutes * 60000 + 1000, next.iqama - 75000);
    case 'iqama': return next.iqama - 4000;
    case 'prayer': return next.iqama + s.iqamaCueMinutes * 60000 + 3000;
    case 'adhkar': return next.iqama + (next.jumuah ? s.jumuah.prayerMinutes : rule.prayerMinutes) * 60000 + 3000;
    case 'friday': {
      let d = localEpochDay(now, off);
      for (let i = 0; i < 8 && weekday(d) !== 5; i++) d++;
      return buildDaySchedule(s, d, c.overrides).prayers.dhuhr.adhan + (s.prayers.dhuhr.adhanScreenMinutes + 1) * 60000;
    }
    case 'ramadan': {
      let d = localEpochDay(now, off);
      for (let i = 0; i < 400; i++, d++) {
        const day = buildDaySchedule(s, d);
        if (day.ramadan) return day.prayers.dhuhr.adhan + 3600000;
      }
      return now;
    }
    case 'quickMsgPrayer': return next.iqama + s.iqamaCueMinutes * 60000 + 3000;
    case 'suhoor': {
      let d = localEpochDay(now, off);
      for (let i = 0; i < 400; i++, d++) {
        if (buildDaySchedule(s, d + 1).ramadan) return buildDaySchedule(s, d).prayers.isha.iqama + 2 * 3600000;
      }
      return now;
    }
    case 'night': {
      const day = buildDaySchedule(s, localEpochDay(now, off));
      return day.prayers.isha.iqama + 3600000;
    }
    default: return now;
  }
}

export function demoLabel(d: DemoState): string {
  return DEMO_NAMES[d.scenario] + (d.options.ramadan ? ' · رمضان' : '') + (d.options.friday ? ' · جمعة' : '');
}

export function startDemo(c: ThekrConfig, scenario: DemoScenario, now: number, seconds: number, options: DemoOptions = {}): DemoState {
  const target = demoTarget(c, scenario, now, options);
  return {
    scenario,
    options,
    offsetMs: target - now,
    endsAt: Date.now() + seconds * 1000,
    fakeUrgent: scenario === 'urgent' || scenario === 'quickMsgPrayer',
    fakeDevMode: scenario === 'devMode',
    fakeDelay: scenario === 'iqamaChange',
  };
}

/** The config the screen uses during a demo (a copy; never saved). */
export function demoConfig(c: ThekrConfig, d: DemoState, now: number): ThekrConfig {
  if (!d.fakeUrgent && !d.fakeDevMode && !d.fakeDelay) return c;
  const n: ThekrConfig = JSON.parse(JSON.stringify(c));
  if (d.fakeUrgent) n.urgent = { text: d.scenario === 'quickMsgPrayer' ? 'رسالة تجريبية: سيارة بيضاء تغلق البوابة' : 'هذا تنبيه عاجل تجريبي يكتبه المسجد من الجوال', until: now + DAY };
  if (d.fakeDelay) {
    const st = computeState(n.settings, n.overrides, now);
    const tg = delayTarget(st, n.settings.location.utcOffsetMinutes);
    n.overrides = n.overrides.concat([iqamaDelay(n, tg.epochDay, tg.prayer, 10)]);
  }
  if (d.fakeDevMode) n.system.devModeRenewedAt = now - (999 * 3600 * 1000 - 3 * DAY - 3600000);
  return n;
}
