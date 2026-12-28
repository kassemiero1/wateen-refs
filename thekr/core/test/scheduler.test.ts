import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeOccasions, adhanTexts, contentGroups, dayChoices, dayTexts, occasionText, defaultSchedulePrefs, timedTexts, pickContent, postPrayerAdhkar, sortStable, type PickContext } from '../src/scheduler.js';
import { importLibrary } from '../src/import.js';
import { buildDaySchedule } from '../src/schedule.js';
import { defaultSettings } from '../src/settings.js';
import { toHijri } from '../src/hijri.js';
import { ymdToEpochDay, isoDate } from '../src/time.js';
import type { ContentItem } from '../src/content.js';

const S = defaultSettings();
const P = { ...defaultSchedulePrefs(), rotation: 'continuous' as const };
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

test('series: story parts show as one turn in order; daily series show one part a day; parts never alone', () => {
  const items = [it('a1', { seriesOnly: true, category: 'origins' }), it('a2', { seriesOnly: true, category: 'origins' }), it('a3', { category: 'hadith' }),
    it('d1', { seriesOnly: true, category: 'series' }), it('d2', { seriesOnly: true, category: 'series' }), it('d3', { seriesOnly: true, category: 'series' })];
  const series = [{ id: 'st', title: 'Story', category: 'origins' as const, parts: ['a1', 'a2', 'a3'] }, { id: 'dl', title: 'Daily', category: 'series' as const, parts: ['d1', 'd2', 'd3'], daily: true }];
  const c = ctx(R(2026, 12, 16, 10, 0));
  const flat = contentGroups(items, c, series).flatMap((g) => g.items);
  assert.ok(!flat.some((x) => x.id === 'a1' || x.id === 'd1' || x.id === 'd2' || x.id === 'd3'));
  const st = flat.find((x) => x.id === 'series:st')!;
  assert.deepEqual(st.parts!.map((p) => p.id), ['a1', 'a2', 'a3']);
  assert.ok(flat.some((x) => x.id === 'a3'), 'a part that is not series-only still shows on its own');
  const daily = flat.filter((x) => x.seriesId === 'dl');
  assert.equal(daily.length, 1);
  const next = contentGroups(items, ctx(R(2026, 12, 17, 10, 0)), series).flatMap((g) => g.items).find((x) => x.seriesId === 'dl')!;
  assert.notEqual(next.id, daily[0]!.id, 'the next day shows the next part');
  // Hidden part is skipped.
  const hid = items.map((x) => x.id === 'a2' ? { ...x, status: 'hidden' as const } : x);
  assert.deepEqual(contentGroups(hid, c, series).flatMap((g) => g.items).find((x) => x.id === 'series:st')!.parts!.map((p) => p.id), ['a1', 'a3']);
  // Months on a series.
  assert.ok(!contentGroups(items, c, [{ ...series[0]!, months: [9] }]).flatMap((g) => g.items).some((x) => x.id === 'series:st'));
});

test('question and answer: question before the next prayer, answer after the prayer that passed', () => {
  const items = [it('q1', { category: 'qa', question: 'Q1?' }), it('q2', { category: 'qa', question: 'Q2?' }), it('q3', { category: 'qa', question: 'Q3?' })];
  const at = (now: number) => contentGroups(items, ctx(now), []).flatMap((g) => g.items);
  const before = at(R(2026, 12, 16, 12, 0)); // waiting for Dhuhr
  const q = before.find((x) => x.id.startsWith('qa-q:'))!;
  assert.ok(q.title!.includes('الظهر') && q.source.includes('الظهر'));
  assert.ok(!before.some((x) => x.question), 'the answer text itself never shows with its question mark');
  const after = at(R(2026, 12, 16, 13, 0)); // after Dhuhr iqama
  const ans = after.find((x) => x.id.startsWith('qa-a:'))!;
  assert.equal('Q' + ans.id.split(':')[1]!.slice(1) + '?', q.text, 'the answer after Dhuhr belongs to the question shown before it');
});

test('sorting keeps equal items in order, even where Array.sort does not', () => {
  const list = Array.from({ length: 40 }, (_, at) => ({ at, p: at % 3 }));
  const native = Array.prototype.sort;
  // Like older engines: equal items come back in another order.
  Array.prototype.sort = function (this: unknown[], cmp?: (a: any, b: any) => number) { this.reverse(); return native.call(this, cmp); } as any;
  let out: { at: number; p: number }[];
  try { out = sortStable(list, (a, b) => a.p - b.p); } finally { Array.prototype.sort = native; }
  assert.deepEqual(out.map((x) => x.at), [0, 1, 2].flatMap((p) => list.filter((x) => x.p === p).map((x) => x.at)));
});

/* One day's texts: automatic, or the manager's own list. */
const many = Array.from({ length: 40 }, (_, k) => it('h' + k, { category: k % 2 ? 'hadith' : 'adab' }))
  .concat([it('dawn', { occasions: ['morning'] }), it('gone', { status: 'hidden' }), it('q', { category: 'qa', question: 'q?' })]);
const dayOf = (d: number) => buildDaySchedule(S, ymdToEpochDay(2026, 12, d));
const D = { ...P, rotation: 'daily' as const, perPeriod: 6 };
const names = (x: { items: ContentItem[] }) => x.items.map((i) => i.id);

test('a day has the asked number of texts, the same all day, and other ones the next day', () => {
  const a = dayTexts(many, dayOf(16), D, undefined, []);
  assert.equal(a.items.length, 6);
  assert.equal(a.edited, false);
  const inGroup = (h: number) => contentGroups(many, { ...ctx(R(2026, 12, 16, h, 30)), prefs: D }, []).find((g) => g.key === 'day')!.items.map((i) => i.id);
  for (const h of [0, 5, 12, 18, 23]) assert.deepEqual(inGroup(h), names(a));
  assert.ok(!names(dayTexts(many, dayOf(17), D, undefined, [])).some((x) => names(a).includes(x)));
  assert.ok(!names(a).includes('dawn') && !names(a).includes('gone') && !names(a).includes('q'));
});

test('a list made by hand shows on its day only, in its order, with what was added by hand', () => {
  const plans = { '2026-12-16': ['h3', 'gone', 'dawn', 'missing'] };
  const a = dayTexts(many, dayOf(16), D, plans, []);
  assert.deepEqual(names(a), ['h3', 'dawn']); // a hidden text never shows
  assert.equal(a.edited, true);
  assert.ok(a.spare.length > 0 && !a.spare.some((x) => plans['2026-12-16'].includes(x.id)));
  assert.equal(dayTexts(many, dayOf(17), D, plans, []).edited, false);
});

test('a day whose texts were all hidden goes back to the automatic list', () => {
  const a = dayTexts(many, dayOf(16), D, { '2026-12-16': ['gone'] }, []);
  assert.deepEqual(names(a), names(dayTexts(many, dayOf(16), D, undefined, [])));
  assert.equal(a.edited, false);
  assert.ok(!dayChoices(many, dayOf(16), []).some((i) => i.id === 'gone'));
});

test('the small Friday and Ramadan cards show only texts about that day, and change', () => {
  const list = [
    it('general', { kind: 'reminder' }), it('jumuah1', { occasions: ['friday'] }), it('jumuah2', { occasions: ['friday'], category: 'virtues' }),
    it('jumuahHidden', { occasions: ['friday'], status: 'hidden' }), it('fast', { months: [9] }), it('tenDays', { months: [9, 12] }),
    it('dawnMeal', { months: [9], occasions: ['suhoor'] }), it('long', { months: [9], text: 'ا'.repeat(400) }),
  ];
  const seen = (about: 'friday' | 'ramadan', d: [number, number, number], prefs = P) =>
    [...new Set([9, 10, 11].map((h) => { const x = occasionText(list, about, { ...ctx(R(d[0], d[1], d[2], h, 0)), prefs }); return x && x.id; }))].sort();
  assert.deepEqual(seen('friday', [2026, 12, 18]), ['jumuah1', 'jumuah2']);
  assert.deepEqual(seen('friday', [2026, 12, 18], { ...P, categoriesOff: ['virtues'] }), ['jumuah1']);
  assert.deepEqual(seen('ramadan', [2027, 2, 15]), ['fast']);
  assert.equal(occasionText([list[0]!], 'friday', ctx(R(2026, 12, 18, 10, 0))), null);
});

test('texts with their own time are still there beside the day list', () => {
  const keys = contentGroups(many, { ...ctx(R(2026, 12, 16, 5, 30)), prefs: D }, []).map((g) => g.key);
  assert.ok(keys.includes('occ:morning') && keys.includes('day'));
  assert.deepEqual(timedTexts(many, S, D, dayOf(16)), [{ occasion: 'morning', count: 1 }]);
});
