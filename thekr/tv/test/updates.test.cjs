// Online updates of the Android box version: when they may start, and settings after going back.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { forgetBefore, goodMoment, keepBefore, settingsFromBefore } = require('../src/app/updates.ts');

const H = 3600000;
const calm = { hour: 2, normalScreen: true, inUse: false, msToNext: 3 * H };

test('updates start at night, away from prayers and people', () => {
  assert.equal(goodMoment(calm, 0), true);
  assert.equal(goodMoment({ ...calm, hour: 14 }, 5 * H), false);
  assert.equal(goodMoment({ ...calm, normalScreen: false }, 90 * H), false);
  assert.equal(goodMoment({ ...calm, inUse: true }, 90 * H), false);
  assert.equal(goodMoment({ ...calm, msToNext: H / 2 }, 90 * H), false);
});
test('a box that is off at night updates by day after a long wait', () => {
  assert.equal(goodMoment({ ...calm, hour: 10 }, 25 * H), true);
});

function memory(values) {
  const m = new Map(Object.entries(values));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
test('going back restores the settings from before the update, as the newest', () => {
  const s = memory({ c: JSON.stringify({ rev: 7, name: 'old' }) });
  keepBefore(s, 'c', '2');
  s.setItem('c', JSON.stringify({ rev: 9, name: 'changed by 2' }));
  keepBefore(s, 'c', '2'); // second start on trial must not overwrite
  settingsFromBefore(s, 'c');
  assert.deepEqual(JSON.parse(s.getItem('c')), { rev: 10, name: 'old' });
});
test('without a kept copy, or after success, settings stay as they are', () => {
  const s = memory({ c: JSON.stringify({ rev: 7 }) });
  settingsFromBefore(s, 'c');
  keepBefore(s, 'c', '2');
  s.setItem('c', JSON.stringify({ rev: 8 }));
  forgetBefore(s);
  settingsFromBefore(s, 'c');
  assert.deepEqual(JSON.parse(s.getItem('c')), { rev: 8 });
});
