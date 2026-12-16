import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOp, defaultConfig, devModeStatus, lastThirdOfNight, publicConfig, upgradeConfig, validateConfig,
  activeAnnouncements, themeFor, DEV_MODE_SESSION_MS, type ThekrConfig,
} from '../src/config.js';
import { buildDaySchedule } from '../src/schedule.js';
import { ymdToEpochDay, DAY } from '../src/time.js';

const NOW = Date.UTC(2026, 11, 16, 9, 0); // 12:00 Riyadh

function ok(r: ReturnType<typeof applyOp>): ThekrConfig {
  if (!r.ok) assert.fail(JSON.stringify(r.errors));
  return r.config;
}

test('default config is valid and survives a save/load round trip', () => {
  const c = defaultConfig();
  assert.deepEqual(validateConfig(c), []);
  assert.deepEqual(upgradeConfig(JSON.parse(JSON.stringify(c))), c);
  assert.deepEqual(upgradeConfig('garbage'), c);
  assert.deepEqual(upgradeConfig({ version: 1, mosque: { name: 'x' } }).mosque.name, 'x');
});

test('a broken saved copy falls back to defaults instead of breaking the screen', () => {
  const bad = { ...defaultConfig(), display: { theme: 'neon' } };
  assert.equal(upgradeConfig(bad).display.theme, 'auto');
});

test('every accepted change bumps the revision; rejected ones change nothing', () => {
  const c = defaultConfig();
  const a = ok(applyOp(c, { op: 'mosque', mosque: { name: 'جامع', subtitle: '', notice: 'إغلاق الجوال', khutbahTitle: '', khatib: '' } }, NOW));
  assert.equal(a.rev, 1);
  assert.equal(c.rev, 0, 'input not mutated');
  const r = applyOp(a, { op: 'mosque', mosque: { name: '', subtitle: '', notice: '', khutbahTitle: '', khatib: '' } }, NOW);
  assert.equal(r.ok, false);
});

test('editing a religious text always puts it back to draft; approval needs source and reviewer', () => {
  let c = defaultConfig();
  c = ok(applyOp(c, { op: 'content.upsert', item: { id: 'd1', kind: 'dhikr', text: 'نص', source: '', status: 'approved', approvedBy: 'x', approvedAt: '2026-12-16' } }, NOW));
  assert.equal(c.content[0]!.status, 'draft', 'cannot smuggle approved status in');
  assert.equal(applyOp(c, { op: 'content.approve', id: 'd1', approvedBy: 'الشيخ', today: '2026-12-16' }, NOW).ok, false, 'no source');
  c = ok(applyOp(c, { op: 'content.upsert', item: { id: 'd1', kind: 'dhikr', text: 'نص', source: 'كتاب', status: 'draft' } }, NOW));
  assert.equal(applyOp(c, { op: 'content.approve', id: 'd1', approvedBy: ' ', today: '2026-12-16' }, NOW).ok, false, 'no reviewer');
  c = ok(applyOp(c, { op: 'content.approve', id: 'd1', approvedBy: 'الشيخ', today: '2026-12-16' }, NOW));
  assert.equal(c.content[0]!.status, 'approved');
  c = ok(applyOp(c, { op: 'content.upsert', item: { ...c.content[0]!, text: 'نص معدل' } }, NOW));
  assert.equal(c.content[0]!.status, 'draft');
  assert.equal(c.content[0]!.approvedBy, undefined);
});

test('overrides: newest of a kind wins, start-iqama clears end-prayer, old days are pruned', () => {
  let c = defaultConfig();
  c = ok(applyOp(c, { op: 'override.add', override: { kind: 'iqamaTime', date: '2026-12-16', prayer: 'isha', time: '19:00' } }, NOW));
  c = ok(applyOp(c, { op: 'override.add', override: { kind: 'iqamaTime', date: '2026-12-16', prayer: 'isha', time: '19:10' } }, NOW));
  assert.equal(c.overrides.length, 1);
  c = ok(applyOp(c, { op: 'override.add', override: { kind: 'endPrayerNow', date: '2026-12-16', prayer: 'isha', at: NOW } }, NOW));
  c = ok(applyOp(c, { op: 'override.add', override: { kind: 'startIqamaNow', date: '2026-12-16', prayer: 'isha', at: NOW } }, NOW));
  assert.deepEqual(c.overrides.map((o) => o.kind).sort(), ['iqamaTime', 'startIqamaNow']);
  c = ok(applyOp(c, { op: 'mosque', mosque: c.mosque }, NOW + 2 * DAY));
  assert.equal(c.overrides.length, 0);
});

test('urgent message must end within 7 days', () => {
  const c = defaultConfig();
  assert.equal(applyOp(c, { op: 'urgent', urgent: { text: 'x', until: NOW + 8 * DAY } }, NOW).ok, false);
  assert.equal(ok(applyOp(c, { op: 'urgent', urgent: { text: 'x', until: NOW + DAY } }, NOW)).urgent!.text, 'x');
});

test('public copy hides PIN and session material', () => {
  const c = defaultConfig();
  c.system.pinHash = 'h'; c.system.pinSalt = 's'; c.system.sessions = ['a']; c.system.pairToken = 't';
  const p = publicConfig(c);
  assert.equal(p.system.pinHash, null);
  assert.equal(p.system.pinSalt, null);
  assert.deepEqual(p.system.sessions, []);
  assert.equal(p.system.pairToken, null);
  assert.equal(c.system.pinHash, 'h');
});

test('Developer Mode: 999 h session, warning in the last 7 days', () => {
  assert.equal(devModeStatus(null, NOW).known, false);
  const renewed = NOW - DEV_MODE_SESSION_MS + 8 * DAY;
  assert.equal(devModeStatus(renewed, NOW).warn, false);
  assert.equal(devModeStatus(renewed, NOW + 1.5 * DAY).warn, true);
  assert.equal(devModeStatus(renewed, NOW + 9 * DAY).expired, true);
});

test('last third of the night sits between Maghrib and next Fajr', () => {
  const c = defaultConfig();
  const d = ymdToEpochDay(2026, 12, 16);
  const t = lastThirdOfNight(c.settings, d);
  const a = buildDaySchedule(c.settings, d);
  const b = buildDaySchedule(c.settings, d + 1);
  assert.ok(t > a.prayers.maghrib.adhan && t < b.prayers.fajr.adhan);
  const third = (b.prayers.fajr.adhan - a.prayers.maghrib.adhan) / 3;
  assert.ok(Math.abs(b.prayers.fajr.adhan - t - third) <= 60000);
});

test('announcements show only inside their dates; auto theme follows sunrise/maghrib', () => {
  const base = { id: 'a', title: 't', text: '', enabled: true, createdAt: 0 };
  const list = [{ ...base, startDate: '2026-12-17', endDate: '' }, { ...base, id: 'b', startDate: '', endDate: '2026-12-15' }, { ...base, id: 'c', startDate: '', endDate: '' }];
  assert.deepEqual(activeAnnouncements(list, '2026-12-16').map((a) => a.id), ['c']);
  const c = defaultConfig();
  const day = buildDaySchedule(c.settings, ymdToEpochDay(2026, 12, 16));
  assert.equal(themeFor(c.display, day, NOW), 'jidar');
  assert.equal(themeFor(c.display, day, day.prayers.isha.adhan), 'sajjad');
});
