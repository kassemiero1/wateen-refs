// Content gate: only items a named reviewer approved, with a recorded source,
// can ever reach the TV screen. Announcements are mosque notices and skip this gate.

export type ContentStatus = 'draft' | 'approved' | 'retired';
export type ContentKind = 'ayah' | 'hadith' | 'dhikr' | 'postPrayerAdhkar' | 'reminder';

export interface ContentItem {
  id: string;
  kind: ContentKind;
  text: string;
  /** Where the text comes from, e.g. book, number, edition. Required for approval. */
  source: string;
  /** Hadith grading, where relevant. */
  grading?: string;
  status: ContentStatus;
  approvedBy?: string;
  approvedAt?: string;
}

export function isDisplayable(item: ContentItem): boolean {
  return item.status === 'approved'
    && item.text.trim().length > 0
    && item.source.trim().length > 0
    && typeof item.approvedBy === 'string' && item.approvedBy.trim().length > 0
    && typeof item.approvedAt === 'string' && item.approvedAt.length > 0;
}

/** The only function the screen may use to get religious content. */
export function displayableContent(items: readonly ContentItem[], kind?: ContentKind): ContentItem[] {
  return items.filter((i) => isDisplayable(i) && (kind === undefined || i.kind === kind));
}
