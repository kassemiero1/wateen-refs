import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDaySchedule } from '../src/schedule.js';
import { defaultSettings, type Settings } from '../src/settings.js';
import { MINUTE, ymdToEpochDay, localEpochDay } from '../src/time.js';

const RIYADH = defaultSettings();
const hhmm = (ms: number) => new Date(ms + 180 * MINUTE).toISOString().slice(11, 16);

test('times are in order every day for a full Hijri year in Riyadh', () => {
  const start = ymdToEpochDay(2026, 6, 16); // 1 Muharram 1448
  for (let d = start; d < start + 355; d++) {
    const s = buildDaySchedule(RIYADH, d);
    const p = s.prayers;
    const seq = [p.fajr.adhan, s.sunrise, p.dhuhr.adhan, p.asr.adhan, p.maghrib.adhan, p.isha.adhan];
    for (let i = 1; i < seq.length; i++) assert.ok(seq[i]! > seq[i - 1]!, `${s.date} order ${i}`);
    for (const t of seq) assert.equal(localEpochDay(t, 180), d, `${s.date} time on the same local day`);
    for (const id of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const) assert.ok(p[id].iqama >= p[id].adhan);
  }
});

test('Isha is 90 min after Maghrib, 120 in Ramadan (Umm al-Qura rule)', () => {
  const normal = buildDaySchedule(RIYADH, ymdToEpochDay(2026, 12, 16));
  assert.equal((normal.prayers.isha.adhan - normal.prayers.maghrib.adhan) / MINUTE, 90);
  const ramadan = buildDaySchedule(RIYADH, ymdToEpochDay(2026, 2, 20)); // 3 Ramadan 1447
  assert.equal(ramadan.ramadan, true);
  assert.equal((ramadan.prayers.isha.adhan - ramadan.prayers.maghrib.adhan) / MINUTE, 120);
});

test('Ramadan can be forced on or off by the imam', () => {
  const on: Settings = { ...RIYADH, ramadan: { ...RIYADH.ramadan, mode: 'on' } };
  assert.equal(buildDaySchedule(on, ymdToEpochDay(2026, 12, 16)).ramadan, true);
  const off: Settings = { ...RIYADH, ramadan: { ...RIYADH.ramadan, mode: 'off' } };
  assert.equal(buildDaySchedule(off, ymdToEpochDay(2026, 2, 20)).ramadan, false);
});

test('Riyadh times on 16 Dec 2026 are plausible (winter)', () => {
  const s = buildDaySchedule(RIYADH, ymdToEpochDay(2026, 12, 16));
  const t = Object.fromEntries(Object.entries(s.prayers).map(([k, v]) => [k, hhmm(v.adhan)]));
  // Broad sanity windows only; the exact check is against the official timetable.
  assert.ok(t.fajr! >= '04:50' && t.fajr! <= '05:20', t.fajr);
  assert.ok(t.dhuhr! >= '11:45' && t.dhuhr! <= '12:05', t.dhuhr);
  assert.ok(t.maghrib! >= '17:00' && t.maghrib! <= '17:20', t.maghrib);
  console.log('Riyadh 2026-12-16:', t, 'sunrise', hhmm(s.sunrise));
});

test('corrections, fixed iqama and one-day overrides', () => {
  const day = ymdToEpochDay(2026, 12, 16);
  const base = buildDaySchedule(RIYADH, day);
  const s: Settings = structuredClone(RIYADH);
  s.prayers.asr.correctionMinutes = 2;
  s.prayers.isha.iqama = { kind: 'fixed', time: '19:30' };
  s.prayers.fajr.iqama = { kind: 'fixed', time: '03:00' }; // earlier than adhan: falls back to adhan
  const c = buildDaySchedule(s, day, [{ kind: 'iqamaTime', date: '2026-12-16', prayer: 'maghrib', time: '17:40' }]);
  assert.equal(c.prayers.asr.adhan - base.prayers.asr.adhan, 2 * MINUTE);
  assert.equal(hhmm(c.prayers.isha.iqama), '19:30');
  assert.equal(c.prayers.fajr.iqama, c.prayers.fajr.adhan);
  assert.equal(hhmm(c.prayers.maghrib.iqama), '17:40');
  const tomorrow = buildDaySchedule(s, day + 1, [{ kind: 'iqamaTime', date: '2026-12-16', prayer: 'maghrib', time: '17:40' }]);
  assert.equal(tomorrow.prayers.maghrib.iqama - tomorrow.prayers.maghrib.adhan, 10 * MINUTE, 'override expires next day');
});

test('Friday Dhuhr becomes Jumu‘ah with khutbah length as iqama', () => {
  const fri = buildDaySchedule(RIYADH, ymdToEpochDay(2026, 12, 18));
  assert.equal(fri.friday, true);
  assert.equal(fri.prayers.dhuhr.jumuah, true);
  assert.equal(fri.prayers.dhuhr.iqama - fri.prayers.dhuhr.adhan, 20 * MINUTE);
  const s: Settings = structuredClone(RIYADH);
  s.jumuah.start = { kind: 'fixed', time: '11:45' };
  assert.equal(hhmm(buildDaySchedule(s, ymdToEpochDay(2026, 12, 18)).prayers.dhuhr.adhan), '11:45');
});

test('result does not depend on the device time zone', () => {
  // Run under several TZ values by the test:tz script; here we just print the zone.
  const s = buildDaySchedule(RIYADH, ymdToEpochDay(2026, 12, 16));
  console.log('TZ', process.env.TZ ?? '(system)', 'fajr', hhmm(s.prayers.fajr.adhan));
  assert.equal(s.date, '2026-12-16');
});
