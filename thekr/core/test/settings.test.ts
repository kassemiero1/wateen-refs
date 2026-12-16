import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings, pruneOverrides, validateOverride, validateSettings } from '../src/settings.js';

test('defaults are valid', () => assert.deepEqual(validateSettings(defaultSettings()), []));

test('bad values are reported with their path', () => {
  const s = defaultSettings();
  s.prayers.fajr.iqama = { kind: 'offset', minutes: 200 };
  s.hijriOffsetDays = 5;
  s.prayers.isha.iqama = { kind: 'fixed', time: '25:00' };
  const paths = validateSettings(s).map((e) => e.path).sort();
  assert.deepEqual(paths, ['hijriOffsetDays', 'prayers.fajr.iqama.minutes', 'prayers.isha.iqama.time']);
});

test('overrides validate and expire', () => {
  assert.deepEqual(validateOverride({ kind: 'iqamaTime', date: '2026-12-16', prayer: 'isha', time: '20:15' }), []);
  assert.equal(validateOverride({ kind: 'iqamaTime', date: '2026-13-01', prayer: 'isha', time: '20:15' }).length, 1);
  const kept = pruneOverrides([
    { kind: 'iqamaTime', date: '2026-12-15', prayer: 'isha', time: '20:15' },
    { kind: 'iqamaTime', date: '2026-12-16', prayer: 'isha', time: '20:15' },
  ], '2026-12-16');
  assert.equal(kept.length, 1);
});
