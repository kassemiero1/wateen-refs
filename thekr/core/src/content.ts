// Religious content shown on the screen. Two origins:
// - 'builtin': the library bundled with the app (src/library.ts), each text with its book source;
// - 'mosque': texts the mosque's manager adds from the phone panel.
// The manager can hide or show any text. Every text must carry its source.
// (Owner decision 19 Dec 2026: no separate imam-approval step.)

import type { PrayerId } from './settings.js';

/** Important fasting days with a reminder card (see days.ts). */
export type DayCardId = 'white' | 'monday' | 'thursday' | 'dhulhijja10' | 'arafah' | 'tasua' | 'ashura' | 'shawwal';
export const DAY_CARD_IDS: readonly DayCardId[] = ['white', 'monday', 'thursday', 'dhulhijja10', 'arafah', 'tasua', 'ashura', 'shawwal'];

export type ContentStatus = 'active' | 'hidden';
export type ContentKind = 'ayah' | 'hadith' | 'dhikr' | 'postPrayerAdhkar' | 'reminder';

/** Library sections the manager can turn on or off as a whole. */
export type ContentCategory = 'quran' | 'tafsir' | 'hadith' | 'nawawi40' | 'tawhid' | 'athar' | 'fatawa' | 'adhkar' | 'month' | 'sunnah' | 'night' | 'prayer' | 'reminder' | 'adab' | 'days'
  | 'origins' | 'mistakes' | 'masjid' | 'virtues' | 'names' | 'prophets' | 'shamail' | 'sahaba' | 'qa' | 'series' | 'kids';
export const CONTENT_CATEGORIES: readonly ContentCategory[] = ['quran', 'tafsir', 'hadith', 'nawawi40', 'tawhid', 'athar', 'fatawa', 'adhkar', 'month', 'sunnah', 'night', 'prayer', 'reminder', 'adab', 'days',
  'origins', 'mistakes', 'masjid', 'virtues', 'names', 'prophets', 'shamail', 'sahaba', 'qa', 'series', 'kids'];
export const CATEGORY_NAMES_AR: Record<ContentCategory, string> = {
  quran: 'القرآن الكريم', tafsir: 'تفسير السعدي', hadith: 'الحديث', nawawi40: 'الأربعون النووية', tawhid: 'التوحيد',
  athar: 'الآثار', fatawa: 'فتاوى ابن تيمية', adhkar: 'الأذكار', month: 'محتوى الشهر', sunnah: 'السنن المهجورة', night: 'قيام الليل والسحر', prayer: 'فضل الصلاة', reminder: 'تذكير',
  adab: 'الآداب والأخلاق (الجار والوالدان والرحم)', days: 'الأيام الفاضلة',
  origins: 'قصة وسبب', mistakes: 'أخطاء في الصلاة', masjid: 'آداب المسجد', virtues: 'فضائل السور والآيات', names: 'من أسماء الله الحسنى',
  prophets: 'قصص الأنبياء من القرآن', shamail: 'من شمائل النبي ﷺ', sahaba: 'من سير الصحابة', qa: 'سؤال وجواب', series: 'سلسلة يومية', kids: 'للصغار',
};

/**
 * A story told in several texts, shown in order as one turn (or, when daily, one part per day).
 * Parts are item ids; a hidden part is skipped.
 */
export interface ContentSeries {
  id: string;
  title: string;
  category: ContentCategory;
  parts: string[];
  daily?: boolean;
  months?: number[];
  occasions?: Occasion[];
}

/**
 * When a text fits. Windows are computed from the day's prayer times:
 * morning Fajr→sunrise+N min, evening Asr→Maghrib, after_maghrib Maghrib→Isha,
 * night Isha→last third, last_third last third→suhoor, suhoor the hour before Fajr,
 * itikaf nights of the last ten days of Ramadan, friday Thursday Maghrib→Friday Maghrib.
 * after_fard / after_fajr / after_dhuhr / after_asr: adhkar (dhikr) show on the post-prayer
 * adhkar screen; other texts show in the rotation from that prayer's iqama to the next adhan
 * (after_fajr until sunrise).
 * adhan: shown on the adhan screen only (e.g. what to say after the muezzin).
 */
export type Occasion = 'morning' | 'evening' | 'after_maghrib' | 'night' | 'last_third' | 'suhoor' | 'itikaf' | 'friday' | 'after_fard' | 'after_fajr' | 'after_dhuhr' | 'after_asr' | 'adhan' | 'before_iqama';
export const OCCASIONS: readonly Occasion[] = ['morning', 'evening', 'after_maghrib', 'night', 'last_third', 'suhoor', 'itikaf', 'friday', 'after_fard', 'after_fajr', 'after_dhuhr', 'after_asr', 'adhan', 'before_iqama'];
export const OCCASION_NAMES_AR: Record<Occasion, string> = {
  morning: 'أذكار الصباح', evening: 'أذكار المساء', after_maghrib: 'بعد المغرب', night: 'الليل', last_third: 'الثلث الأخير من الليل', suhoor: 'السحر',
  itikaf: 'الاعتكاف والعشر الأواخر', friday: 'يوم الجمعة', after_fard: 'بعد الصلوات المفروضة', after_fajr: 'بعد صلاة الفجر', after_dhuhr: 'بعد صلاة الظهر', adhan: 'عند الأذان', after_asr: 'بعد صلاة العصر', before_iqama: 'بين الأذان والإقامة',
};
export const POST_PRAYER_OCCASIONS: readonly Occasion[] = ['after_fard', 'after_fajr', 'after_dhuhr', 'after_asr'];

export interface ContentItem {
  id: string;
  kind: ContentKind;
  text: string;
  /** For a tafsir excerpt: the id of the ayah it explains (shown together). */
  forId?: string;
  /** Source book id from the library file (e.g. sadi, muyassar, mukhtasar, bukhari). */
  book?: string;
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
  category?: ContentCategory;
  title?: string;
  narrator?: string;
  /** Times to repeat, for adhkar. */
  repeat?: number;
  /** A benefit or explanation, with its own source. Shown apart from the text. */
  explanation?: string;
  explanationSource?: string;
  /** Editorial note (not a quotation). */
  note?: string;
  occasions?: Occasion[];
  /** 1 = high, 2 = normal (default), 3 = low. */
  priority?: number;
  /** Shown more often, whatever the time. */
  pinned?: boolean;
  /** Shown only on these important-day cards (e.g. the white days), not in the usual rotation. */
  dayCards?: DayCardId[];
  /** Gregorian date range YYYY-MM-DD, inclusive. */
  startDate?: string;
  endDate?: string;
  /** Shown only inside its series (see ContentSeries), never on its own. */
  seriesOnly?: boolean;
  /** Question & answer: this question shows before a prayer, the text after it as the answer. */
  question?: string;
  /** Set by the scheduler on a series turn: the parts to show in order. */
  parts?: ContentItem[];
  seriesId?: string;
}

export interface ContentContext {
  /** Current Hijri month, for month-specific texts. */
  hijriMonth?: number;
  /** Today YYYY-MM-DD, for date ranges. */
  today?: string;
  /** Prayer just finished, for post-prayer adhkar. */
  prayer?: PrayerId | null;
}

export function isDisplayable(item: ContentItem, ctx: ContentContext = {}): boolean {
  if (item.status !== 'active' || !item.text.trim() || !item.source.trim()) return false;
  if (item.months && item.months.length && ctx.hijriMonth !== undefined && !item.months.includes(ctx.hijriMonth)) return false;
  if (item.prayers && item.prayers.length && ctx.prayer && !item.prayers.includes(ctx.prayer)) return false;
  if (ctx.today && item.startDate && ctx.today < item.startDate) return false;
  if (ctx.today && item.endDate && ctx.today > item.endDate) return false;
  return true;
}

/** The only function the screen may use to get religious content. */
export function displayableContent(items: readonly ContentItem[], kind?: ContentKind, ctx: ContentContext = {}): ContentItem[] {
  return items.filter((i) => isDisplayable(i, ctx) && (kind === undefined || i.kind === kind));
}
