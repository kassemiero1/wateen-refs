// Checks and converts the research thread's library file (format version 1) into
// ContentItems. Anything that is not verified, or lacks text or a reference, is
// rejected with a reason; nothing is guessed or filled in.

import { CONTENT_CATEGORIES, DAY_CARD_IDS, OCCASIONS, type ContentSeries, type DayCardId, type ContentCategory, type ContentItem, type ContentKind, type Occasion } from './content.js';

export interface ImportResult { items: ContentItem[]; errors: string[]; sources: { id: string; title: string }[]; series: ContentSeries[] }

const OCC_ALIASES: Record<string, Occasion> = {};
/** Section names in the research file that map to an app section. */
const CAT_ALIASES: Record<string, ContentCategory> = { salaf: 'athar', late_night: 'night' };

export function importLibrary(raw: unknown): ImportResult {
  const errors: string[] = [];
  const items: ContentItem[] = [];
  const r = raw as any;
  if (!r || r.version !== 1 || !Array.isArray(r.items)) return { items, errors: ['الملف ليس بصيغة الإصدار ١'], sources: [], series: [] };
  const sources = Array.isArray(r.sources) ? r.sources.filter((s: any) => s && typeof s.id === 'string').map((s: any) => ({ id: s.id, title: String(s.title_ar || s.id) })) : [];
  const ids = new Set<string>();
  r.items.forEach((x: any, n: number) => {
    const where = 'item ' + n + (x && x.id ? ' (' + x.id + ')' : '');
    const bad = (m: string) => errors.push(where + ': ' + m);
    if (!x || typeof x !== 'object') return bad('not an object');
    if (typeof x.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{1,60}$/i.test(x.id)) return bad('bad id');
    if (ids.has(x.id)) return bad('duplicate id');
    if (x.verified !== true) return bad('not verified');
    if (typeof x.text_ar !== 'string' || !x.text_ar.trim()) return bad('no text_ar');
    if (x.text_ar.length > 2000) return bad('text_ar too long');
    const ref = x.source && typeof x.source.ref_ar === 'string' ? x.source.ref_ar.trim() : '';
    if (!ref) return bad('no source.ref_ar');
    const category = (x.kind === 'tafsir' ? 'tafsir' : CAT_ALIASES[x.category] || x.category) as ContentCategory;
    if (!CONTENT_CATEGORIES.includes(category)) return bad('unknown category ' + x.category);
    const months = Array.isArray(x.hijri_months) ? x.hijri_months : [];
    if (!months.every((m: unknown) => Number.isInteger(m) && (m as number) >= 1 && (m as number) <= 12)) return bad('bad hijri_months');
    const occRaw: unknown[] = Array.isArray(x.occasion) ? x.occasion : x.occasion ? [x.occasion] : [];
    const occasions: Occasion[] = [];
    for (const o of occRaw) {
      const v = (OCC_ALIASES[String(o)] || String(o)) as Occasion;
      if (!OCCASIONS.includes(v)) return bad('unknown occasion ' + String(o));
      occasions.push(v);
    }
    const kindMap: Record<string, ContentKind> = { quran: 'ayah', hadith: 'hadith', tafsir: 'reminder', athar: 'reminder', scholar: 'reminder' };
    let kind: ContentKind = kindMap[String(x.kind)] || 'reminder';
    if (category === 'adhkar' && x.kind === 'hadith') kind = 'dhikr';
    if (x.repeat !== undefined && x.repeat !== null && !(Number.isInteger(x.repeat) && x.repeat > 0 && x.repeat < 1000)) return bad('bad repeat');
    const it: ContentItem = { id: x.id, kind, text: x.text_ar.trim(), source: ref, status: x.enabled_default === false ? 'hidden' : 'active', origin: 'builtin', category };
    if (typeof x.title_ar === 'string' && x.title_ar.trim()) it.title = x.title_ar.trim();
    if (typeof x.narrator_ar === 'string' && x.narrator_ar.trim()) it.narrator = x.narrator_ar.trim();
    if (typeof x.grade_ar === 'string' && x.grade_ar.trim()) it.grading = x.grade_ar.trim();
    if (typeof x.note_ar === 'string' && x.note_ar.trim()) it.note = x.note_ar.trim();
    if (typeof x.explanation_ar === 'string' && x.explanation_ar.trim()) {
      const es = x.explanation_source && typeof x.explanation_source.ref_ar === 'string' ? x.explanation_source.ref_ar.trim() : typeof x.explanation_source === 'string' ? x.explanation_source.trim() : '';
      if (!es) return bad('explanation_ar without explanation_source');
      it.explanation = x.explanation_ar.trim();
      it.explanationSource = es;
    }
    if (x.kind === 'tafsir') {
      if (typeof x.for_id !== 'string' || !x.for_id) return bad('tafsir without for_id');
      it.forId = x.for_id;
    }
    if (x.source && typeof x.source.book === 'string' && x.source.book) it.book = x.source.book;
    if (x.day_card) {
      const dc = String(x.day_card).split(',').map((v) => v.trim()) as DayCardId[];
      if (!dc.every((v) => DAY_CARD_IDS.includes(v))) return bad('unknown day_card ' + x.day_card);
      it.dayCards = dc;
    }
    if (x.series_only === true) it.seriesOnly = true;
    if (typeof x.question_ar === 'string' && x.question_ar.trim()) it.question = x.question_ar.trim();
    if (x.repeat) it.repeat = x.repeat;
    if (months.length) it.months = months;
    if (occasions.length) it.occasions = occasions;
    ids.add(x.id);
    items.push(it);
  });
  // A tafsir must point at an ayah that was imported.
  const ok = new Set(items.map((i) => i.id));
  const kept = items.filter((i) => {
    if (i.forId && !ok.has(i.forId)) { errors.push(i.id + ': for_id ' + i.forId + ' not found'); return false; }
    return true;
  });
  const keptIds = new Set(kept.map((i) => i.id));
  const series: ContentSeries[] = [];
  for (const x of Array.isArray(r.series) ? r.series : []) {
    const where = 'series ' + (x && x.id);
    if (!x || typeof x.id !== 'string' || typeof x.title_ar !== 'string' || !Array.isArray(x.parts) || !x.parts.length) { errors.push(where + ': bad series'); continue; }
    const category = (CAT_ALIASES[x.category] || x.category) as ContentCategory;
    if (!CONTENT_CATEGORIES.includes(category)) { errors.push(where + ': unknown category ' + x.category); continue; }
    const missing = x.parts.filter((p: unknown) => typeof p !== 'string' || !keptIds.has(p));
    if (missing.length) { errors.push(where + ': parts not found ' + missing.join(',')); continue; }
    const s: ContentSeries = { id: x.id, title: x.title_ar.trim(), category, parts: x.parts.slice() };
    if (x.daily === true) s.daily = true;
    if (Array.isArray(x.hijri_months) && x.hijri_months.length) s.months = x.hijri_months.filter((m: unknown) => Number.isInteger(m) && (m as number) >= 1 && (m as number) <= 12);
    if (Array.isArray(x.occasion) && x.occasion.length) {
      if (!x.occasion.every((o: unknown) => OCCASIONS.includes(o as Occasion))) { errors.push(where + ': unknown occasion'); continue; }
      s.occasions = x.occasion.slice();
    }
    series.push(s);
  }
  // A part that only belongs to a series it is not in would never show.
  const inSeries = new Set(([] as string[]).concat(...series.map((s) => s.parts)));
  for (const i of kept) if (i.seriesOnly && !inSeries.has(i.id)) { errors.push(i.id + ': series_only but in no series'); i.seriesOnly = false; }
  return { items: kept, errors, sources, series };
}
