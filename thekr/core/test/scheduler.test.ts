import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeOccasions, adhanTexts, contentGroups, defaultSchedulePrefs, pickContent, postPrayerAdhkar, type PickContext } from '../src/scheduler.js';
import { importLibrary } from '../src/import.js';
import { buildDaySchedule } from '../src/schedule.js';
import { defaultSettings } from '../src/settings.js';
import { toHijri } from '../src/hijri.js';
import { ymdToEpochDay, isoDate } from '../src/time.js';
import type { ContentItem } from '../src/content.js';

const S = defaultSettings();
const P = defaultSchedulePrefs();
const R = (y: number, m: number, d: number, hh: number, mm: number) => Date.UTC(y, m - 1, d, hh - 3, mm);
function ctx(now: number): PickContext {
  const day = ymdToEpochDay(new Date(now + 3 * 3600000).getUTCFullYear(), new Date(now + 3 * 3600000).getUTCMonth() + 1, new Date(now + 3 * 3600000).getUTCDate());
  const today = buildDaySchedule(S, day);
  return { settings: S, prefs: P, today, hijri: toHijri(day), todayIso: isoDate(day), now };
}
const occ = (now: number) => { const c = ctx(now); return [...activeOccasions(S, P, c.today, c.hijri, now)].sort(); };

test('time windows across a day (Riyadh, 16 Dec 2026)', () => {
  assert.deepEqual(occ(R(2026, 12, 16, 5, 30)), ['morning']);           // after Fajr 05:07
  assert.deepEqual(occ(R(2026, 12, 16, 10, 0)), []);                    // after the morning window
  assert.deepEqual(occ(R(2026, 12, 16, 15, 30)), ['after_asr', 'evening']); // Asr 14:47 (iqama 15:07) → Maghrib 17:07
  assert.deepEqual(occ(R(2026, 12, 16, 12, 45)), ['after_dhuhr']);
  assert.deepEqual(occ(R(2026, 12, 16, 6, 0)), ['after_fajr', 'morning']);
  assert.deepEqual(occ(R(2026, 12, 16, 17, 30)), ['after_maghrib']);
  assert.deepEqual(occ(R(2026, 12, 16, 21, 0)), ['night']);
  assert.deepEqual(occ(R(2026, 12, 17, 2, 0)), ['last_third']);
  assert.deepEqual(occ(R(2026, 12, 17, 4, 30)), ['suhoor']);
});

test('Friday runs from Thursday Maghrib to Friday Maghrib; itikaf in the last ten nights of Ramadan', () => {
  assert.ok(occ(R(2026, 12, 17, 19, 0)).includes('friday'));  // Thursday night
  assert.ok(occ(R(2026, 12, 18, 12, 0)).includes('friday'));
  assert.ok(!occ(R(2026, 12, 18, 19, 0)).includes('friday'));
  // 1448 Ramadan starts 2027-02-08; night of 25 Ramadan ≈ 2027-03-04 evening.
  assert.ok(occ(R(2027, 3, 4, 22, 0)).includes('itikaf'));
  assert.ok(!occ(R(2027, 2, 15, 22, 0)).includes('itikaf'));
});

const it = (id: string, extra: Partial<ContentItem> = {}): ContentItem => ({ id, kind: 'hadith', text: 't' + id, source: 's', status: 'active', ...extra });

test('morning adhkar only in the morning; post-prayer adhkar never in the rotation', () => {
  const items = [it('m1', { kind: 'dhikr', category: 'adhkar', occasions: ['morning'] }), it('p1', { kind: 'dhikr', category: 'adhkar', occasions: ['after_fard'] }), it('h1', { category: 'hadith' })];
  const morning = contentGroups(items, ctx(R(2026, 12, 16, 5, 30))).flatMap((g) => g.items.map((i) => i.id));
  const noon = contentGroups(items, ctx(R(2026, 12, 16, 12, 0))).flatMap((g) => g.items.map((i) => i.id));
  assert.deepEqual(morning.sort(), ['h1', 'm1']);
  assert.deepEqual(noon, ['h1']);
  assert.deepEqual(postPrayerAdhkar(items, 'dhuhr', { hijriMonth: 7, today: '2026-12-16', categoriesOff: [] }).map((i) => i.id), ['p1']);
});

test('month texts only in their month, and a month change switches them', () => {
  const items = [it('rajab', { category: 'month', months: [7] }), it('shaban', { category: 'month', months: [8] })];
  // 2026-12-19 is 10 Rajab 1448; 2027-01-09 is 1 Sha'ban 1448 per the Umm al-Qura table.
  const ids = (now: number) => contentGroups(items, ctx(now)).flatMap((g) => g.items.map((i) => i.id));
  assert.deepEqual(ids(R(2026, 12, 19, 12, 0)), ['rajab']);
  const lastRajab = ymdToEpochDay(2027, 1, 8);
  assert.equal(toHijri(lastRajab).month, 7);
  assert.equal(toHijri(lastRajab + 1).month, 8);
  assert.deepEqual(ids(R(2027, 1, 8, 12, 0)), ['rajab']);
  assert.deepEqual(ids(R(2027, 1, 9, 12, 0)), ['shaban']);
});

test('rotation: no repeat until a group cycles; categories take turns; categories can be turned off', () => {
  const items = [it('a1', { category: 'hadith' }), it('a2', { category: 'hadith' }), it('a3', { category: 'hadith' }), it('q1', { kind: 'ayah', category: 'quran' })];
  const g = contentGroups(items, ctx(R(2026, 12, 16, 12, 0)));
  const seq = Array.from({ length: 8 }, (_, k) => pickContent(g, k)!.item.id);
  const hadiths = seq.filter((x) => x.startsWith('a'));
  assert.deepEqual(hadiths.slice(0, 3).sort(), ['a1', 'a2', 'a3']);
  assert.ok(seq.includes('q1'));
  const off = contentGroups(items, { ...ctx(R(2026, 12, 16, 12, 0)), prefs: { ...P, categoriesOff: ['hadith'] } });
  assert.deepEqual(off.flatMap((x) => x.items.map((i) => i.id)), ['q1']);
});

test('current-occasion texts get more turns than general ones', () => {
  const items = [it('n1', { occasions: ['night'] }), it('g1', { category: 'hadith' }), it('g2', { category: 'quran' })];
  const g = contentGroups(items, ctx(R(2026, 12, 16, 21, 0)));
  const seq = Array.from({ length: 10 }, (_, k) => pickContent(g, k)!.item.id);
  assert.ok(seq.filter((x) => x === 'n1').length >= 5, seq.join(','));
});

test('import rejects unverified, unsourced and unknown items and converts the rest', () => {
  const r = importLibrary({
    version: 1, sources: [{ id: 'bukhari', title_ar: 'صحيح البخاري' }],
    items: [
      { id: 'ok-1', kind: 'hadith', category: 'month', hijri_months: [8], occasion: null, text_ar: 'نص', narrator_ar: 'عائشة', source: { book: 'bukhari', ref_ar: 'صحيح البخاري ١٩٦٩' }, grade_ar: 'متفق عليه', verified: true },
      { id: 'no-ver', kind: 'hadith', category: 'hadith', text_ar: 'x', source: { ref_ar: 'y' }, verified: false },
      { id: 'no-src', kind: 'hadith', category: 'hadith', text_ar: 'x', source: {}, verified: true },
      { id: 'bad-occ', kind: 'hadith', category: 'adhkar', occasion: ['noon'], text_ar: 'x', source: { ref_ar: 'y' }, verified: true },
      { id: 'adh-1', kind: 'hadith', category: 'adhkar', occasion: ['morning', 'evening'], repeat: 3, text_ar: 'ذكر', source: { ref_ar: 'م' }, verified: true },
    ],
  });
  assert.deepEqual(r.items.map((i) => i.id), ['ok-1', 'adh-1']);
  assert.equal(r.errors.length, 3);
  assert.equal(r.items[1]!.kind, 'dhikr');
  assert.deepEqual(r.items[1]!.occasions, ['morning', 'evening']);
  assert.equal(r.items[0]!.grading, 'متفق عليه');
});

test('linked tafsir is not rotated on its own; hadith tagged after a prayer shows after it, dhikr only on the adhkar screen', () => {
  const items = [it('quran-1', { kind: 'ayah', category: 'quran' }), it('sadi-1', { kind: 'reminder', category: 'tafsir', forId: 'quran-1' }),
    it('h-asr', { category: 'prayer', occasions: ['after_asr'] }), it('d-asr', { kind: 'dhikr', category: 'adhkar', occasions: ['after_asr'] })];
  const at = (now: number) => contentGroups(items, ctx(now)).flatMap((g) => g.items.map((i) => i.id)).sort();
  assert.deepEqual(at(R(2026, 12, 16, 15, 30)), ['h-asr', 'quran-1']);
  assert.deepEqual(at(R(2026, 12, 16, 12, 0)), ['quran-1']);
  assert.deepEqual(postPrayerAdhkar(items, 'asr', { hijriMonth: 7, today: '2026-12-16', categoriesOff: [] }).map((i) => i.id), ['d-asr']);
  assert.deepEqual(postPrayerAdhkar(items, 'dhuhr', { hijriMonth: 7, today: '2026-12-16', categoriesOff: [] }), []);
});

test('the real library file imports cleanly into the app', async () => {
  const { LIBRARY_DATA } = await import('../src/library-data.js');
  const ids = new Set(LIBRARY_DATA.map((i) => i.id));
  assert.equal(ids.size, LIBRARY_DATA.length);
  for (const i of LIBRARY_DATA) {
    assert.ok(i.text && i.source, i.id);
    if (i.forId) assert.ok(ids.has(i.forId), i.id + ' → ' + i.forId);
  }
});

test('adhan texts show only on the adhan screen', () => {
  const items = [it('a1', { occasions: ['adhan'] }), it('h1', { category: 'hadith' })];
  assert.deepEqual(contentGroups(items, ctx(R(2026, 12, 16, 12, 0))).flatMap((g) => g.items.map((i) => i.id)), ['h1']);
  assert.deepEqual(adhanTexts(items, { hijriMonth: 7, today: '2026-12-16', categoriesOff: [] }).map((i) => i.id), ['a1']);
});

test('daily rotation: a fixed set all day, a different set the next day; weekly keeps it Saturday to Friday', () => {
  const items = Array.from({ length: 30 }, (_, k) => it('h' + k, { category: k % 2 ? 'hadith' : 'athar' }));
  const set = (now: number, rotation: 'daily' | 'weekly') => {
    const g = contentGroups(items, { ...ctx(now), prefs: { ...P, rotation, perPeriod: 5 } });
    return g.flatMap((x) => x.items.map((i) => i.id)).sort().join(',');
  };
  const d1 = set(R(2026, 12, 16, 12, 0), 'daily');
  assert.equal(d1.split(',').length, 5);
  assert.equal(set(R(2026, 12, 16, 9, 30), 'daily'), d1);
  assert.notEqual(set(R(2026, 12, 17, 12, 0), 'daily'), d1);
  // 19 Dec 2026 is a Saturday.
  const w = set(R(2026, 12, 19, 12, 0), 'weekly');
  assert.equal(set(R(2026, 12, 25, 12, 0), 'weekly'), w);
  assert.notEqual(set(R(2026, 12, 26, 12, 0), 'weekly'), w);
  assert.notEqual(set(R(2026, 12, 18, 12, 0), 'weekly'), w);
});

test('tafsir choice: auto picks the shortest, a named book shows only that book', async () => {
  const { linkedTafsir } = await import('../src/scheduler.js');
  const ayah = it('q1', { kind: 'ayah' });
  const all = [ayah, it('t1', { forId: 'q1', book: 'sadi', text: 'طويل طويل طويل' }), it('t2', { forId: 'q1', book: 'muyassar', text: 'قصير' })];
  assert.deepEqual(linkedTafsir(all, ayah, { ...P, tafsir: 'auto' }).map((x) => x.id), ['t2']);
  assert.deepEqual(linkedTafsir(all, ayah, { ...P, tafsir: 'sadi' }).map((x) => x.id), ['t1']);
  assert.deepEqual(linkedTafsir(all, ayah, { ...P, tafsir: 'mukhtasar' }), []);
  assert.deepEqual(linkedTafsir(all, ayah, { ...P, tafsir: 'none' }), []);
});
