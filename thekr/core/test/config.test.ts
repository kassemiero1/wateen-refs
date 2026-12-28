import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOp, defaultConfig, devModeStatus, lastThirdOfNight, publicConfig, upgradeConfig, validateConfig,
  activeAnnouncements, themeFor, allContent, DEV_MODE_SESSION_MS, type ConfigOp, type ThekrConfig,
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

test('one bad value costs only itself: name, PIN, logo and every other setting stay', () => {
  const good = defaultConfig();
  good.rev = 41;
  good.mosque.name = 'شماء بنت علي السند';
  good.logo = 'data:image/png;base64,iVBORw0KGgo=';
  good.system.pinHash = 'hash'; good.system.pinSalt = 'salt';
  good.settings.prayers.fajr.iqama = { kind: 'offset', minutes: 33 };
  good.display.look.logoScale = 130;
  good.dayPlans = { '2026-12-26': ['a'] };
  good.announcements = [{ id: 'x', title: 'درس', text: 'نص', startDate: '', endDate: '', enabled: true, createdAt: 1 }];
  assert.deepEqual(validateConfig(good), []);
  const breakIt: [string, (c: any) => void, (c: any) => void][] = [
    ['theme', (c) => { c.display.theme = 'neon'; }, (c) => { c.display.theme = 'auto'; }],
    ['layout', (c) => { c.display.layout.day = 'z9'; }, (c) => { c.display.layout.day = 'a'; }],
    ['one prayer', (c) => { c.settings.prayers.isha.iqama = { kind: 'sunset' }; }, (c) => { c.settings.prayers.isha = defaultConfig().settings.prayers.isha; }],
    ['section', (c) => { c.contentPrefs.categoriesOff = ['days', 'new-section']; }, (c) => { c.contentPrefs.categoriesOff = ['days']; }],
    ['announcement', (c) => { c.announcements.push({ id: 5 }); }, () => {}],
    ['day plan', (c) => { c.dayPlans.someday = ['a']; }, () => {}],
    ['notice', (c) => { c.mosque.notice = 7; }, (c) => { c.mosque.notice = ''; }],
    ['revision', (c) => { c.rev = 'x'; }, (c) => { c.rev = 1; }],
    ['wrong shapes', (c) => { c.settings.location = null; c.display.sound = 4; }, () => {}],
  ];
  for (const [what, hurt, want] of breakIt) {
    const bad = JSON.parse(JSON.stringify(good));
    hurt(bad);
    let told = 0;
    const got = upgradeConfig(bad, () => { told++; });
    const expected = JSON.parse(JSON.stringify(good));
    want(expected);
    assert.deepEqual(validateConfig(got), [], what);
    assert.deepEqual(got, expected, what);
    assert.equal(told, 1, what);
  }
  let told = 0;
  assert.deepEqual(upgradeConfig(JSON.parse(JSON.stringify(good)), () => { told++; }), good);
  assert.equal(told, 0);
});

test('every accepted change bumps the revision; rejected ones change nothing', () => {
  const c = defaultConfig();
  const a = ok(applyOp(c, { op: 'mosque', mosque: { name: 'جامع', subtitle: '', notice: 'إغلاق الجوال', khutbahTitle: '', khatib: '' } }, NOW));
  assert.equal(a.rev, 1);
  assert.equal(c.rev, 0, 'input not mutated');
  const r = applyOp(a, { op: 'mosque', mosque: { name: '', subtitle: '', notice: '', khutbahTitle: '', khatib: '' } }, NOW);
  assert.equal(r.ok, false);
});

test('texts need a source; manager can hide and show; old approval data migrates', () => {
  let c = defaultConfig();
  assert.equal(applyOp(c, { op: 'content.upsert', item: { id: 'd1', kind: 'dhikr', text: 'نص', source: '', status: 'active' } }, NOW).ok, false, 'source required');
  c = ok(applyOp(c, { op: 'content.upsert', item: { id: 'd1', kind: 'dhikr', text: 'نص', source: 'كتاب', status: 'active' } }, NOW));
  assert.equal(allContent(c).find((x) => x.id === 'd1')!.status, 'active');
  c = ok(applyOp(c, { op: 'content.show', id: 'd1', show: false }, NOW));
  assert.equal(c.content[0]!.status, 'hidden');
  const old = { ...defaultConfig(), content: [{ id: 'x', kind: 'dhikr', text: 't', source: 's', status: 'draft' }, { id: 'y', kind: 'dhikr', text: 't', source: 's', status: 'retired', approvedBy: 'a', approvedAt: '2026-12-16' }] };
  const up = upgradeConfig(old);
  assert.deepEqual(up.content.map((x) => x.status), ['active', 'hidden']);
  assert.equal((up.content[1] as any).approvedBy, undefined);
  assert.equal(up.display.sound.iqamaOn, true);
  assert.equal(up.display.sound.triggers.adhan, true);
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

test('backup and restore keep everything but the PIN, and refuse other files', async () => {
  const m = await import('../src/config.js');
  let c = m.defaultConfig();
  c.system.pinHash = 'h'; c.system.pinSalt = 's';
  let r = m.applyOp(c, { op: 'mosque', mosque: { name: 'جامع تجربة', subtitle: '', notice: '', khutbahTitle: '', khatib: '' } }, 1);
  assert.ok(r.ok); c = (r as any).config;
  r = m.applyOp(c, { op: 'content.show', id: 'nawawi-1', show: false }, 2);
  c = (r as any).config;
  const file = JSON.parse(JSON.stringify(m.backupConfig(c)));
  assert.equal(file.system.pinHash, undefined);
  const fresh = m.defaultConfig(); fresh.system.pinHash = 'other';
  r = m.applyOp(fresh, { op: 'restore', backup: file }, 3);
  assert.ok(r.ok);
  const back = (r as any).config;
  assert.equal(back.mosque.name, 'جامع تجربة');
  assert.equal(back.system.pinHash, 'other');
  assert.equal(back.rev, fresh.rev + 1);
  assert.equal(m.applyOp(fresh, { op: 'restore', backup: { hello: 1 } }, 3).ok, false);
});

test('lessons on their days only; tarawih follows the coming Ramadan night', async () => {
  const m = await import('../src/config.js');
  const ev = await import('../src/events.js');
  let c = m.defaultConfig();
  const l = { id: 'l1', title: 'درس الفقه', teacher: '', prayer: 'maghrib' as const, weekdays: [1], dates: ['2026-12-17'], startDate: '', endDate: '', enabled: true };
  const r = m.applyOp(c, { op: 'lesson.upsert', item: l }, 1);
  assert.ok(r.ok); c = (r as any).config;
  assert.equal(ev.lessonsOn(c.lessons, ymdToEpochDay(2026, 12, 21)).length, 1); // Monday
  assert.equal(ev.lessonsOn(c.lessons, ymdToEpochDay(2026, 12, 22)).length, 0);
  assert.equal(ev.lessonsOn(c.lessons, ymdToEpochDay(2026, 12, 17)).length, 1); // single date
  assert.equal(m.applyOp(c, { op: 'lesson.upsert', item: { ...l, id: 'l2', weekdays: [], dates: [] } }, 2).ok, false);
  const t = { enabled: true, imam: 'الإمام', nights: Array.from({ length: 30 }, (_, i) => ({ reading: 'الجزء ' + (i + 1), imam: i === 1 ? 'إمام آخر' : '' })) };
  c = (m.applyOp(c, { op: 'tarawih', tarawih: t }, 3) as any).config;
  // 1 Ramadan 1448 = 2027-02-08, so the first night is the evening of 2027-02-07.
  assert.deepEqual(ev.tarawihTonight(c, ymdToEpochDay(2027, 2, 7)), { night: 1, reading: 'الجزء 1', imam: 'الإمام', qiyam: '' });
  assert.equal(ev.tarawihTonight(c, ymdToEpochDay(2027, 2, 8))!.imam, 'إمام آخر');
  assert.equal(ev.tarawihTonight(c, ymdToEpochDay(2027, 2, 6)), null);
});

test('iqama delay and the change banner', async () => {
  const m = await import('../src/config.js');
  const ev = await import('../src/events.js');
  let c = m.defaultConfig();
  const day = ymdToEpochDay(2026, 12, 16);
  const base = buildDaySchedule(c.settings, day).prayers.isha.iqama;
  const o = ev.iqamaDelay(c, day, 'isha', 10);
  c = (m.applyOp(c, { op: 'override.add', override: o }, 1) as any).config;
  assert.equal(buildDaySchedule(c.settings, day, c.overrides).prayers.isha.iqama, base + 10 * 60000);
  const ch = ev.iqamaChanges(c, day, Date.UTC(2026, 11, 16, 9));
  assert.deepEqual(ch.map((x) => x.prayer + ':' + x.day), ['isha:today']);
  assert.equal(ch[0]!.to - ch[0]!.from, 10 * 60000);
  // A tomorrow-only change shows the day before.
  assert.deepEqual(ev.iqamaChanges(c, day - 1, Date.UTC(2026, 11, 15, 9)).map((x) => x.prayer + ':' + x.day), ['isha:tomorrow']);
  // Changing the regular minutes shows for 2 days, then stops.
  const s2 = JSON.parse(JSON.stringify(c.settings)); s2.prayers.asr.iqama = { kind: 'offset', minutes: 30 };
  const at = Date.UTC(2026, 11, 20, 9);
  c = (m.applyOp(c, { op: 'settings', settings: s2 }, at) as any).config;
  assert.ok(ev.iqamaChanges(c, ymdToEpochDay(2026, 12, 20), at).some((x) => x.prayer === 'asr' && x.day === 'today'));
  assert.equal(ev.iqamaChanges(c, ymdToEpochDay(2026, 12, 23), at + 3 * 86400000).length, 0);
});

test('display look: defaults for old configs, limits checked', async () => {
  const m = await import('../src/config.js');
  const old = m.defaultConfig() as any; delete old.display.look;
  const up = m.upgradeConfig(JSON.parse(JSON.stringify(old)));
  assert.equal(up.display.look.textFont, 'amiri');
  const c = m.defaultConfig();
  assert.equal(m.applyOp(c, { op: 'display', display: { ...c.display, look: { ...c.display.look, textScale: 200 } } }, 1).ok, false);
  assert.equal(m.applyOp(c, { op: 'display', display: { ...c.display, look: { ...c.display.look, textFont: 'naskh', clockScale: 80 } } }, 1).ok, true);
});

test('layouts by day and night; mosque logo upload, limits and backup', async () => {
  const m = await import('../src/config.js');
  const { buildDaySchedule } = await import('../src/schedule.js');
  const { ymdToEpochDay } = await import('../src/time.js');
  // Old configs get layout أ by day and night.
  const old = m.defaultConfig() as any; delete old.display.layout; delete old.logo; old.display.look = { textFont: 'naskh' };
  const up = m.upgradeConfig(JSON.parse(JSON.stringify(old)));
  assert.deepEqual(up.display.layout, { day: 'a', night: 'a' });
  assert.equal(up.display.look.logoPlacement, 'beside');
  assert.equal(up.logo, null);
  let c = m.defaultConfig();
  assert.equal(m.applyOp(c, { op: 'display', display: { ...c.display, layout: { day: 'b', night: 'z' as any } } }, 1).ok, false);
  const r = m.applyOp(c, { op: 'display', display: { ...c.display, layout: { day: 'c', night: 'd' } } }, 1);
  assert.ok(r.ok); c = (r as any).config;
  const day = buildDaySchedule(c.settings, ymdToEpochDay(2026, 12, 20), c.overrides);
  assert.equal(m.layoutFor(c.display, day, day.prayers.dhuhr.adhan), 'c');
  assert.equal(m.layoutFor(c.display, day, day.prayers.isha.adhan), 'd');
  // Logo: only small PNG/JPEG/WebP data URLs.
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(m.applyOp(c, { op: 'logo', logo: 'data:image/svg+xml;base64,PHN2Zz4=' }, 1).ok, false);
  assert.equal(m.applyOp(c, { op: 'logo', logo: 'data:image/png;base64,' + 'A'.repeat(500000) }, 1).ok, false);
  const r2 = m.applyOp(c, { op: 'logo', logo: png }, 1);
  assert.ok(r2.ok); c = (r2 as any).config;
  assert.equal(c.logo, png);
  assert.equal(m.applyOp(c, { op: 'display', display: { ...c.display, look: { ...c.display.look, logoScale: 300 } } }, 1).ok, false);
  // The logo travels with the backup and comes back on restore.
  const b = JSON.parse(JSON.stringify(m.backupConfig(c)));
  const r3 = m.applyOp(m.defaultConfig(), { op: 'restore', backup: b }, 2);
  assert.ok(r3.ok); assert.equal((r3 as any).config.logo, png);
  assert.equal((m.applyOp(c, { op: 'logo', logo: null }, 1) as any).config.logo, null);
  // A second colour version: kept apart, restored with the backup, moves up if the first is removed.
  const png2 = 'data:image/png;base64,iVBORw0KGgq=';
  const r4 = m.applyOp(c, { op: 'logo', logo: png2, second: true }, 1);
  assert.ok(r4.ok); const c4 = (r4 as any).config;
  assert.equal(c4.logo, png); assert.equal(c4.logo2, png2);
  const r5 = m.applyOp(m.defaultConfig(), { op: 'restore', backup: JSON.parse(JSON.stringify(m.backupConfig(c4))) }, 2);
  assert.equal((r5 as any).config.logo2, png2);
  const c6 = (m.applyOp(c4, { op: 'logo', logo: null }, 1) as any).config;
  assert.equal(c6.logo, png2); assert.equal(c6.logo2, null);
});

test('upright TV: orientation checked, layouts fall back to ones that fit', async () => {
  const m = await import('../src/config.js');
  const { buildDaySchedule } = await import('../src/schedule.js');
  const { ymdToEpochDay } = await import('../src/time.js');
  let c = m.defaultConfig();
  assert.equal(c.display.orientation, 'landscape');
  assert.equal(m.applyOp(c, { op: 'display', display: { ...c.display, orientation: 'sideways' as any } }, 1).ok, false);
  const r = m.applyOp(c, { op: 'display', display: { ...c.display, orientation: 'portrait-right', layout: { day: 'c', night: 'v1' } } }, 1);
  assert.ok(r.ok); c = (r as any).config;
  const day = buildDaySchedule(c.settings, ymdToEpochDay(2026, 12, 20), c.overrides);
  assert.equal(m.layoutFor(c.display, day, day.prayers.dhuhr.adhan), 'v1');
  assert.equal(m.layoutFor({ ...c.display, orientation: 'landscape' }, day, day.prayers.isha.adhan), 'a');
  assert.equal(m.layoutFor({ ...c.display, orientation: 'landscape', layout: { day: 'h', night: 'h' } }, day, day.prayers.isha.adhan), 'h');
});

test('important-day cards: dates, no-fast days, evening before, on/off', async () => {
  const m = await import('../src/config.js');
  const d = await import('../src/days.js');
  const { buildDaySchedule } = await import('../src/schedule.js');
  const { ymdToEpochDay } = await import('../src/time.js');
  assert.deepEqual(d.dayCardsFor({ year: 1448, month: 12, day: 9 } as any, 3), ['arafah']);
  assert.deepEqual(d.dayCardsFor({ year: 1448, month: 12, day: 13 } as any, 3), []); // Tashreeq
  assert.deepEqual(d.dayCardsFor({ year: 1448, month: 10, day: 1 } as any, 1), []); // Eid
  assert.deepEqual(d.dayCardsFor({ year: 1448, month: 9, day: 14 } as any, 1), []); // Ramadan
  assert.deepEqual(d.dayCardsFor({ year: 1448, month: 1, day: 10 } as any, 2), ['ashura']);
  assert.deepEqual(d.dayCardsFor({ year: 1448, month: 12, day: 3 } as any, 4), ['dhulhijja10', 'thursday']);
  assert.deepEqual(d.dayCardsFor({ year: 1448, month: 9, day: 3 } as any, 4), []); // Ramadan
  let c = m.defaultConfig();
  // 21 Dec 2026 (Monday, 12 Rajab): Monday card by day, white days card from Maghrib.
  const ed = ymdToEpochDay(2026, 12, 21);
  const s = buildDaySchedule(c.settings, ed);
  assert.deepEqual(d.activeDayCards(c, ed, s.prayers.dhuhr.adhan).map((x) => x.id + ':' + x.when), ['monday:today']);
  assert.deepEqual(d.activeDayCards(c, ed, s.prayers.isha.adhan).map((x) => x.id + ':' + x.when), ['white:tomorrow']);
  const r = m.applyOp(c, { op: 'dayReminders', dayReminders: { ...d.defaultDayReminders(), white: false } }, 1);
  assert.ok(r.ok); c = (r as any).config;
  assert.equal(d.activeDayCards(c, ed, s.prayers.isha.adhan).length, 0);
  // Day texts are in the library and stay out of the usual rotation.
  const lib = m.allContent(c).filter((i) => i.dayCards && i.dayCards.includes('white'));
  assert.ok(lib.length >= 2);
});

test('day plans: saved per day, checked, returned to automatic, and cleaned up', () => {
  const now = Date.UTC(2026, 11, 26, 12);
  const run = (c: ThekrConfig, op: ConfigOp) => { const r = applyOp(c, op, now); assert.ok(r.ok, JSON.stringify(r)); return (r as { config: ThekrConfig }).config; };
  let c = run(defaultConfig(), { op: 'dayPlan', date: '2026-12-26', ids: ['a', 'b'] });
  c = run(c, { op: 'dayPlan', date: '2026-12-27', ids: ['a'] });
  assert.deepEqual(c.dayPlans, { '2026-12-26': ['a', 'b'], '2026-12-27': ['a'] });
  assert.equal(applyOp(c, { op: 'dayPlan', date: '2026-12-26', ids: [] }, now).ok, false);
  assert.equal(applyOp(c, { op: 'dayPlan', date: '2026-12-26', ids: ['a', 'a'] }, now).ok, false);
  const later = applyOp(c, { op: 'dayPlan', date: '2026-12-30', ids: ['z'] }, now + 4 * 86400000);
  assert.ok(later.ok && Object.keys(later.config.dayPlans).join() === '2026-12-30');
  c = run(c, { op: 'content.delete', id: 'a' });
  assert.deepEqual(c.dayPlans, { '2026-12-26': ['b'] });
  c = run(c, { op: 'dayPlan', date: '2026-12-26', ids: null });
  assert.deepEqual(c.dayPlans, {});
});
