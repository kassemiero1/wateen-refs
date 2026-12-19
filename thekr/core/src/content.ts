// Religious content shown on the screen. Two origins:
// - 'builtin': the library bundled with the app (src/library.ts), each text with its book source;
// - 'mosque': texts the mosque's manager adds from the phone panel.
// The manager can hide or show any text. Every text must carry its source.
// (Owner decision 19 Dec 2026: no separate imam-approval step.)

import type { PrayerId } from './settings.js';

export type ContentStatus = 'active' | 'hidden';
export type ContentKind = 'ayah' | 'hadith' | 'dhikr' | 'postPrayerAdhkar' | 'reminder';

export interface ContentItem {
  id: string;
  kind: ContentKind;
  text: string;
  /** Where the text comes from: book, volume/page or hadith number, or surah and ayah. Required. */
  source: string;
  /** Hadith grading or collection note, e.g. «متفق عليه». */
  grading?: string;
  status: ContentStatus;
  origin?: 'builtin' | 'mosque';
  /** Show only in these Hijri months (1–12). Empty or missing = all year. */
  months?: number[];
  /** For post-prayer adhkar: only after these prayers. Empty or missing = after all. */
  prayers?: PrayerId[];
}

export interface ContentContext {
  /** Current Hijri month, for month-specific texts. */
  hijriMonth?: number;
  /** Prayer just finished, for post-prayer adhkar. */
  prayer?: PrayerId | null;
}

export function isDisplayable(item: ContentItem, ctx: ContentContext = {}): boolean {
  if (item.status !== 'active' || !item.text.trim() || !item.source.trim()) return false;
  if (item.months && item.months.length && ctx.hijriMonth !== undefined && !item.months.includes(ctx.hijriMonth)) return false;
  if (item.prayers && item.prayers.length && ctx.prayer && !item.prayers.includes(ctx.prayer)) return false;
  return true;
}

/** The only function the screen may use to get religious content. */
export function displayableContent(items: readonly ContentItem[], kind?: ContentKind, ctx: ContentContext = {}): ContentItem[] {
  return items.filter((i) => isDisplayable(i, ctx) && (kind === undefined || i.kind === kind));
}
