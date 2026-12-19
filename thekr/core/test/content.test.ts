import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayableContent, type ContentItem } from '../src/content.js';

const base: ContentItem = { id: '1', kind: 'dhikr', text: 'نص', source: 'مصدر', status: 'active' };

test('only active items with text and source reach the screen', () => {
  const items: ContentItem[] = [
    base,
    { ...base, id: '2', status: 'hidden' },
    { ...base, id: '4', source: ' ' },
    { ...base, id: '6', kind: 'hadith' },
  ];
  assert.deepEqual(displayableContent(items).map((i) => i.id), ['1', '6']);
  assert.deepEqual(displayableContent(items, 'hadith').map((i) => i.id), ['6']);
});

test('month-specific and prayer-specific texts', () => {
  const items: ContentItem[] = [
    { ...base, id: 'rajab', months: [7] },
    { ...base, id: 'fajr', kind: 'postPrayerAdhkar', prayers: ['fajr', 'asr'] },
    { ...base, id: 'all', kind: 'postPrayerAdhkar' },
  ];
  assert.deepEqual(displayableContent(items, 'dhikr', { hijriMonth: 7 }).map((i) => i.id), ['rajab']);
  assert.deepEqual(displayableContent(items, 'dhikr', { hijriMonth: 8 }).map((i) => i.id), []);
  assert.deepEqual(displayableContent(items, 'postPrayerAdhkar', { prayer: 'dhuhr' }).map((i) => i.id), ['all']);
  assert.deepEqual(displayableContent(items, 'postPrayerAdhkar', { prayer: 'fajr' }).map((i) => i.id), ['fajr', 'all']);
});
