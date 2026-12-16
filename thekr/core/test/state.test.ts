import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeState, segmentsAround, type Mode } from '../src/state.js';
import { buildDaySchedule } from '../src/schedule.js';
import { defaultSettings, type Override, type Settings } from '../src/settings.js';
import { MINUTE, localMidnight, ymdToEpochDay, DAY } from '../src/time.js';

const S = defaultSettings();
const DAYN = ymdToEpochDay(2026, 12, 16); // Wednesday
const day = buildDaySchedule(S, DAYN);

test('full prayer cycle for Asr, minute by minute', () => {
  const a = day.prayers.asr;
  const at = (min: number) => computeState(S, [], a.adhan + min * MINUTE);
  assert.equal(at(-1).mode, 'normal');
  assert.equal(at(-1).next.prayer, 'asr');
  assert.equal(at(0).mode, 'adhan');
  assert.equal(at(1).mode, 'adhan');
  assert.equal(at(2).mode, 'iqamaCountdown');
  assert.equal(at(2).countdownTo, a.iqama);
  assert.equal(at(19).mode, 'iqamaCountdown');
  assert.equal(at(20).mode, 'iqama');
  assert.equal(at(21).mode, 'prayer');
  assert.equal(at(31).mode, 'prayer');
  assert.equal(at(32).mode, 'adhkar');
  assert.equal(at(36).mode, 'adhkar');
  assert.equal(at(37).mode, 'normal');
  assert.equal(at(37).next.prayer, 'maghrib');
});

test('the sequence never skips or reorders stages across a whole year', () => {
  const allowed: Record<string, Mode[]> = {
    adhan: ['iqamaCountdown', 'khutbah', 'iqama'],
    iqamaCountdown: ['iqama'], khutbah: ['iqama'],
    iqama: ['prayer', 'adhkar'], prayer: ['adhkar'], adhkar: [],
  };
  for (let d = DAYN; d < DAYN + 366; d++) {
    const { segments } = segmentsAround(S, [], d);
    for (let i = 1; i < segments.length; i++) {
      const p = segments[i - 1]!, c = segments[i]!;
      assert.ok(c.start >= p.end, `overlap on day ${d}`);
      if (p.prayer === c.prayer && p.date === c.date) assert.ok(allowed[p.mode]!.includes(c.mode), `${p.mode} -> ${c.mode}`);
    }
  }
});

test('restart in the middle of prayer comes back to the same screen', () => {
  const t = day.prayers.isha.iqama + 5 * MINUTE;
  const before = computeState(S, [], t);
  const afterRestart = computeState(S, [], t); // nothing stored: same inputs, same answer
  assert.equal(before.mode, 'prayer');
  assert.deepEqual(afterRestart, before);
});

test('start iqama now and end prayer now', () => {
  const a = day.prayers.dhuhr;
  const pressed = a.adhan + 10 * MINUTE;
  const o: Override[] = [{ kind: 'startIqamaNow', date: day.date, prayer: 'dhuhr', at: pressed }];
  assert.equal(computeState(S, o, pressed).mode, 'iqama');
  const end = pressed + 4 * MINUTE;
  const o2: Override[] = [...o, { kind: 'endPrayerNow', date: day.date, prayer: 'dhuhr', at: end }];
  assert.equal(computeState(S, o2, end + 30_000).mode, 'adhkar');
});

test('changing iqama during the countdown moves the target at once', () => {
  const m = day.prayers.maghrib;
  const now = m.adhan + 5 * MINUTE;
  assert.equal(computeState(S, [], now).mode, 'iqamaCountdown');
  const past: Override[] = [{ kind: 'iqamaTime', date: day.date, prayer: 'maghrib', time: '00:00' }];
  // New iqama already passed (clamped to adhan): goes straight past the countdown.
  assert.notEqual(computeState(S, past, now).mode, 'iqamaCountdown');
});

test('Isha cycle that runs past midnight finishes on its own day', () => {
  const s: Settings = structuredClone(S);
  s.prayers.isha.iqama = { kind: 'fixed', time: '23:55' };
  const t = localMidnight(DAYN + 1, 180) + 2 * MINUTE; // 00:02 next day
  const st = computeState(s, [], t);
  assert.equal(st.mode, 'prayer');
  assert.equal(st.prayer, 'isha');
  assert.equal(st.today.date, '2026-12-17');
});

test('Friday shows the khutbah stage instead of the iqama countdown', () => {
  const fri = buildDaySchedule(S, ymdToEpochDay(2026, 12, 18));
  const st = computeState(S, [], fri.prayers.dhuhr.adhan + 5 * MINUTE);
  assert.equal(st.mode, 'khutbah');
  assert.equal(st.jumuah, true);
});

test('Hijri date follows the chosen change rule', () => {
  const s: Settings = { ...S, hijriDateChange: 'maghrib' };
  const afterMaghrib = day.prayers.maghrib.adhan + MINUTE;
  assert.equal(computeState(S, [], afterMaghrib).hijri.day, 7);
  assert.equal(computeState(s, [], afterMaghrib).hijri.day, 8);
});

test('a clock jump does not replay skipped stages', () => {
  const t1 = day.prayers.fajr.adhan - MINUTE;
  const t2 = t1 + 6 * 60 * MINUTE;
  assert.equal(computeState(S, [], t2).mode, 'normal');
  assert.ok(t2 - t1 < DAY);
});
