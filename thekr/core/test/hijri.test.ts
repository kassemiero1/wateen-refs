import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fromHijri, gregorianToHijri, hijriMonthLength, HijriRangeError, toHijri } from '../src/hijri.js';
import { parseIsoDate, ymdToEpochDay } from '../src/time.js';

const ref = JSON.parse(readFileSync(new URL('../../test/fixtures/hijri-reference.json', import.meta.url), 'utf8')) as { rows: [string, number, number, number][] };

test('matches the Umm al-Qura reference table on every sampled day, 1343–1500 AH', () => {
  assert.ok(ref.rows.length > 11000);
  for (const [iso, y, m, d] of ref.rows) {
    const day = parseIsoDate(iso)!;
    assert.deepEqual(toHijri(day), { year: y, month: m, day: d }, iso);
    assert.equal(fromHijri({ year: y, month: m, day: d }), day, `round trip ${iso}`);
  }
});

test('known dates', () => {
  assert.deepEqual(gregorianToHijri(2026, 2, 18), { year: 1447, month: 9, day: 1 }); // 1 Ramadan 1447
  assert.deepEqual(gregorianToHijri(2026, 12, 16), { year: 1448, month: 7, day: 7 });
});

test('manual offset shifts the date by whole days', () => {
  const day = ymdToEpochDay(2026, 2, 17);
  assert.deepEqual(toHijri(day, 1), { year: 1447, month: 9, day: 1 });
  assert.deepEqual(toHijri(ymdToEpochDay(2026, 2, 18), -1), toHijri(day));
});

test('month lengths are 29 or 30 from 1365 AH on (older historical records have a few 28/31-day months)', () => {
  for (let y = 1365; y <= 1500; y++) for (let m = 1; m <= 12; m++) {
    const len = hijriMonthLength(y, m);
    assert.ok(len === 29 || len === 30, `${y}/${m} = ${len}`);
  }
});

test('outside the table raises a clear error', () => {
  assert.throws(() => toHijri(ymdToEpochDay(2078, 1, 1)), HijriRangeError);
  assert.throws(() => toHijri(ymdToEpochDay(1900, 1, 1)), HijriRangeError);
});
