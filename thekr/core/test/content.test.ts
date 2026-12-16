import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayableContent, type ContentItem } from '../src/content.js';

const base: ContentItem = { id: '1', kind: 'dhikr', text: 'نص', source: 'مصدر', status: 'approved', approvedBy: 'الشيخ', approvedAt: '2026-12-16' };

test('only approved items with source and reviewer reach the screen', () => {
  const items: ContentItem[] = [
    base,
    { ...base, id: '2', status: 'draft' },
    { ...base, id: '3', status: 'retired' },
    { ...base, id: '4', source: ' ' },
    { ...base, id: '5', approvedBy: undefined },
    { ...base, id: '6', kind: 'hadith' },
  ];
  assert.deepEqual(displayableContent(items).map((i) => i.id), ['1', '6']);
  assert.deepEqual(displayableContent(items, 'hadith').map((i) => i.id), ['6']);
});
