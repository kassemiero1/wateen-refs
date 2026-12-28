// Everything the mosque can change, in one object, plus the rules for changing it.
// The TV app keeps the saved copy; the phone sends small "ops" that are checked here
// before anything reaches the screen.

import type { ContentItem, ContentKind } from './content.js';
import { LIBRARY } from './library.js';
import { defaultSchedulePrefs, MAX_DAY_TEXTS, TAFSIR_CHOICES, type DayPlans, type SchedulePrefs } from './scheduler.js';
import { CONTENT_CATEGORIES, DAY_CARD_IDS, OCCASIONS, type DayCardId } from './content.js';
import { defaultDayReminders } from './days.js';
import { buildDaySchedule, type DaySchedule } from './schedule.js';
import {
  defaultSettings, PRAYER_IDS, validateOverride, validateSettings, pruneOverrides,
  type Override, type PrayerId, type Settings, type ValidationError,
} from './settings.js';
import { DAY, isoDate, localEpochDay, parseIsoDate } from './time.js';

export type ThemeId = 'mihrab' | 'sajjad' | 'jidar' | 'hajar';
export const THEME_IDS: readonly ThemeId[] = ['mihrab', 'sajjad', 'jidar', 'hajar'];
export const THEME_NAMES_AR: Record<ThemeId, string> = { mihrab: 'محراب', sajjad: 'سجّاد', jidar: 'جدار', hajar: 'حجر' };

/** A lesson the imam gives after a prayer on some days (not every day). */
export interface Lesson {
  id: string;
  title: string;
  teacher: string;
  prayer: PrayerId;
  /** Weekdays it repeats on (0 = Sunday … 6 = Saturday); empty = only on `dates`. */
  weekdays: number[];
  /** Single dates (YYYY-MM-DD) for lessons that are not weekly. */
  dates: string[];
  startDate: string;
  endDate: string;
  enabled: boolean;
}

/** Tarawih in Ramadan: what is read each night and who leads (both optional). */
export interface TarawihConfig {
  enabled: boolean;
  /** Imam for every night unless a night names another. */
  imam: string;
  /** Optional qiyam start time in the last ten nights (HH:MM), '' = not shown. */
  qiyamTime?: string;
  /** Index 0 = night 1 (the night before 1 Ramadan) … index 29 = night 30. */
  nights: { reading: string; imam: string }[];
}

export interface Announcement {
  id: string;
  title: string;
  text: string;
  /** Show from this day (YYYY-MM-DD), inclusive. Empty = from now. */
  startDate: string;
  /** Show until this day, inclusive. Empty = no end. */
  endDate: string;
  enabled: boolean;
  createdAt: number;
}

export interface MosqueInfo {
  name: string;
  subtitle: string;
  /** Short line under the side column, e.g. "please silence your phone". */
  notice: string;
  /** Friday khutbah title and speaker, written by the mosque. Empty = not shown. */
  khutbahTitle: string;
  khatib: string;
}

export interface UrgentMessage { text: string; until: number }

export interface DisplayConfig {
  /** A fixed theme, or 'auto' = dayTheme from sunrise to maghrib, nightTheme otherwise. */
  theme: ThemeId | 'auto';
  dayTheme: ThemeId;
  nightTheme: ThemeId;
  numerals: 'arabic' | 'latin';
  clock24: boolean;
  showSeconds: boolean;
  showLastThird: boolean;
  /** Seconds each centre card stays before the next one. */
  rotateSeconds: number;
  weather: { enabled: boolean };
  /** Soft tones from the TV speakers. No adhan audio. */
  sound: SoundConfig;
  /** Fonts, sizes and durations chosen by the manager. */
  look: LookConfig;
  /** Home screen layout by day (sunrise to maghrib) and by night. */
  layout: { day: LayoutId; night: LayoutId };
  /** How the TV is mounted. Upright TVs get the picture turned by Thekr itself. */
  orientation: Orientation;
}

export type Orientation = 'landscape' | 'portrait-right' | 'portrait-left';
export const ORIENTATIONS: readonly Orientation[] = ['landscape', 'portrait-right', 'portrait-left'];

/** أ current side panel, ب text first, ج prayer table first, د big clock. */
export type LayoutId = 'a' | 'b' | 'c' | 'd' | 'h' | 'v1' | 'v2' | 'v3' | 'v4' | 'v5' | 'v6' | 'v7';
export const LAYOUTS: readonly LayoutId[] = ['a', 'b', 'c', 'd', 'h', 'v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7'];
/** Layouts drawn for a TV mounted upright. */
export const PORTRAIT_LAYOUTS: readonly LayoutId[] = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7'];
export const LAYOUT_NAMES_AR: Record<LayoutId, string> = { a: 'أ · اللوحة الجانبية', b: 'ب · النص أولًا', c: 'ج · جدول الصلوات أولًا', d: 'د · الساعة الكبيرة', h: 'ح · النصوص بملء الشاشة', v1: 'عمودي ١ · الساعة ثم النص ثم الجدول', v2: 'عمودي ٢ · النص أولًا',
  v3: 'عمودي ٣ · الساعة الكبيرة', v4: 'عمودي ٤ · النص بملء الشاشة', v5: 'عمودي ٥ · المحراب', v6: 'عمودي ٦ · العدّ التنازلي', v7: 'عمودي ٧ · لوحة المسجد' };

export type TextFont = 'amiri' | 'naskh' | 'scheherazade' | 'plex';
export const TEXT_FONTS: readonly TextFont[] = ['amiri', 'naskh', 'scheherazade', 'plex'];
export const TEXT_FONT_NAMES_AR: Record<TextFont, string> = { amiri: 'أميري', naskh: 'نسخ', scheherazade: 'شهرزاد', plex: 'خط حديث بسيط' };

export interface LookConfig {
  textFont: TextFont;
  /** Size multipliers in percent (70–150). */
  textScale: number;
  explanationScale: number;
  clockScale: number;
  tilesScale: number;
  nameScale: number;
  /** Long texts stay longer, short ones less (around rotateSeconds). */
  autoDuration: boolean;
  announcementSeconds: number;
  adhkarSeconds: number;
  /** Where the uploaded logo shows: next to the mosque name, instead of it, or not at all. */
  logoPlacement: 'beside' | 'replace' | 'off';
  logoScale: number;
  /** A label and title above each religious text (its section and subject). */
  textTitles: boolean;
}

export function defaultLook(): LookConfig {
  return { textFont: 'amiri', textScale: 100, explanationScale: 100, clockScale: 100, tilesScale: 100, nameScale: 100, autoDuration: true, announcementSeconds: 20, adhkarSeconds: 15, logoPlacement: 'beside', logoScale: 100, textTitles: false };
}

export function validateLook(l: LookConfig): ValidationError[] {
  const e: ValidationError[] = [];
  if (!l || !TEXT_FONTS.includes(l.textFont)) return [{ path: 'textFont', message: 'الخط غير معروف' }];
  for (const k of ['textScale', 'explanationScale', 'clockScale', 'tilesScale', 'nameScale'] as const) {
    if (!(Number.isInteger(l[k]) && l[k] >= 70 && l[k] <= 150)) e.push({ path: k, message: 'من ٧٠٪ إلى ١٥٠٪' });
  }
  if (!isBool(l.autoDuration)) e.push({ path: 'autoDuration', message: 'قيمة غير صحيحة' });
  if (!isBool(l.textTitles)) e.push({ path: 'textTitles', message: 'قيمة غير صحيحة' });
  if (!(Number.isInteger(l.announcementSeconds) && l.announcementSeconds >= 5 && l.announcementSeconds <= 300)) e.push({ path: 'announcementSeconds', message: 'من ٥ إلى ٣٠٠ ثانية' });
  if (!(Number.isInteger(l.adhkarSeconds) && l.adhkarSeconds >= 5 && l.adhkarSeconds <= 120)) e.push({ path: 'adhkarSeconds', message: 'من ٥ إلى ١٢٠ ثانية' });
  if (!['beside', 'replace', 'off'].includes(l.logoPlacement)) e.push({ path: 'logoPlacement', message: 'قيمة غير صحيحة' });
  if (!(Number.isInteger(l.logoScale) && l.logoScale >= 50 && l.logoScale <= 200)) e.push({ path: 'logoScale', message: 'من ٥٠٪ إلى ٢٠٠٪' });
  return e;
}

export type IqamaTone = 'woodtaps' | 'alert' | 'dingdong' | 'chime';
export const IQAMA_TONES: readonly IqamaTone[] = ['woodtaps', 'alert', 'dingdong', 'chime'];
export const IQAMA_TONE_NAMES_AR: Record<IqamaTone, string> = {
  woodtaps: 'نقرتان على الخشب', alert: 'مثل تنبيه الأذان', dingdong: 'نغمتان: عالية ثم منخفضة', chime: 'ثلاث نغمات هابطة (السابقة)',
};

export interface SoundConfig {
  alertOn: boolean;
  alertVolume: number;
  iqamaOn: boolean;
  iqamaVolume: number;
  /** Which tune plays at iqama (all made in the TV, none is the adhan). */
  iqamaTone: IqamaTone;
  /** Which events play the alert beep. The iqama chime plays only at iqama. */
  triggers: { adhan: boolean; urgent: boolean; announcement: boolean; iqamaSoon: boolean };
}

export interface SystemConfig {
  /** When Developer Mode was last renewed on the TV (epoch ms), entered by hand. */
  devModeRenewedAt: number | null;
  pinHash: string | null;
  pinSalt: string | null;
  /** SHA-256 of phone session keys that passed the PIN. */
  sessions: string[];
  /** Random token in the QR link. Kept so a saved phone link keeps working. */
  pairToken: string | null;
  /** Added to the TV's clock when it is wrong and cannot be fixed on the TV. */
  clockOffsetMs: number;
}

export interface ThekrConfig {
  version: 1;
  /** Goes up by one on every accepted change. The higher copy wins when TV and service meet. */
  rev: number;
  updatedAt: number;
  settings: Settings;
  mosque: MosqueInfo;
  display: DisplayConfig;
  announcements: Announcement[];
  lessons: Lesson[];
  tarawih: TarawihConfig;
  urgent: UrgentMessage | null;
  content: ContentItem[];
  /** Ids of built-in library texts the manager chose not to show. */
  libraryHidden: string[];
  /** Library texts that ship hidden but the manager turned on. */
  libraryShown: string[];
  /** Ids of built-in texts the manager pinned. */
  libraryPinned: string[];
  /** How the scheduler picks texts. */
  contentPrefs: SchedulePrefs;
  /** Texts chosen by hand for single days; days without an entry are automatic. */
  dayPlans: DayPlans;
  overrides: Override[];
  system: SystemConfig;
  /** Important-day reminder cards, each on or off (white days, Monday, Arafah…). */
  dayReminders: Record<DayCardId, boolean>;
  /** The mosque's logo as a small image (data URL, resized on the phone), or null. */
  logo: string | null;
  /** A second version of the logo in another colour (e.g. white beside a black one), or null.
   *  The screen shows whichever version stands out on the current background. */
  logo2: string | null;
  /** The last change of the regular iqama rules, kept 2 days for the warning banner. */
  iqamaChange: { at: number; before: Settings['prayers'] } | null;
}

export function defaultConfig(): ThekrConfig {
  return {
    version: 1,
    rev: 0,
    updatedAt: 0,
    settings: defaultSettings(),
    mosque: { name: 'جامع الشيخ محمد بن عبدالعزيز الجميح', subtitle: 'الرياض', notice: '', khutbahTitle: '', khatib: '' },
    display: {
      theme: 'auto', dayTheme: 'jidar', nightTheme: 'sajjad',
      numerals: 'arabic', clock24: false, showSeconds: true, showLastThird: true,
      rotateSeconds: 20, weather: { enabled: true }, look: defaultLook(), layout: { day: 'a', night: 'a' }, orientation: 'landscape',
      sound: { alertOn: true, alertVolume: 50, iqamaOn: true, iqamaVolume: 60, iqamaTone: 'woodtaps', triggers: { adhan: true, urgent: true, announcement: false, iqamaSoon: false } },
    },
    announcements: [],
    lessons: [],
    tarawih: { enabled: false, imam: '', nights: Array.from({ length: 30 }, () => ({ reading: '', imam: '' })) },
    urgent: null,
    content: [],
    libraryHidden: [],
    libraryShown: [],
    libraryPinned: [],
    contentPrefs: defaultSchedulePrefs(),
    dayPlans: {},
    overrides: [],
    iqamaChange: null,
    logo: null,
    logo2: null,
    dayReminders: defaultDayReminders(),
    system: { devModeRenewedAt: null, pinHash: null, pinSalt: null, sessions: [], pairToken: null, clockOffsetMs: 0 },
  };
}

/* ---------------- validation ---------------- */

const CONTENT_KINDS: readonly ContentKind[] = ['ayah', 'hadith', 'dhikr', 'postPrayerAdhkar', 'reminder'];
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
/** A logo image small enough to sync: PNG/JPEG/WebP data URL up to ~300 KB. */
export function isLogo(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 420000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
}
const isTheme = (v: unknown): v is ThemeId => THEME_IDS.includes(v as ThemeId);
const okDate = (v: unknown) => v === '' || (typeof v === 'string' && parseIsoDate(v) !== null);

export function validateLesson(l: Lesson): ValidationError[] {
  const e: ValidationError[] = [];
  if (!isStr(l.id, 40) || !l.id) e.push({ path: 'id', message: 'معرّف مفقود' });
  if (!isStr(l.title, 120) || !l.title.trim()) e.push({ path: 'title', message: 'اكتب عنوان الدرس' });
  if (!isStr(l.teacher, 80)) e.push({ path: 'teacher', message: 'الاسم طويل جدًا' });
  if (!PRAYER_IDS.includes(l.prayer)) e.push({ path: 'prayer', message: 'اختر الصلاة' });
  if (!Array.isArray(l.weekdays) || !l.weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) e.push({ path: 'weekdays', message: 'أيام غير صحيحة' });
  if (!Array.isArray(l.dates) || l.dates.length > 60 || !l.dates.every((d) => okDate(d) && d !== '')) e.push({ path: 'dates', message: 'تاريخ غير صحيح' });
  if (Array.isArray(l.weekdays) && Array.isArray(l.dates) && !l.weekdays.length && !l.dates.length) e.push({ path: 'weekdays', message: 'اختر أيام الدرس أو تاريخه' });
  if (!okDate(l.startDate) || !okDate(l.endDate)) e.push({ path: 'startDate', message: 'تاريخ غير صحيح' });
  if (!isBool(l.enabled)) e.push({ path: 'enabled', message: 'قيمة غير صحيحة' });
  return e;
}

export function validateTarawih(t: TarawihConfig): ValidationError[] {
  const e: ValidationError[] = [];
  if (!t || !isBool(t.enabled)) return [{ path: 'enabled', message: 'قيمة غير صحيحة' }];
  if (!isStr(t.imam, 80)) e.push({ path: 'imam', message: 'الاسم طويل جدًا' });
  if (t.qiyamTime !== undefined && t.qiyamTime !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t.qiyamTime))) e.push({ path: 'qiyamTime', message: 'وقت غير صحيح' });
  if (!Array.isArray(t.nights) || t.nights.length !== 30 || !t.nights.every((x) => x && isStr(x.reading, 120) && isStr(x.imam, 80))) e.push({ path: 'nights', message: 'قراءة الليلة حتى ١٢٠ حرفًا' });
  return e;
}

export function validateAnnouncement(a: Announcement): ValidationError[] {
  const e: ValidationError[] = [];
  if (!isStr(a.id, 40) || !a.id) e.push({ path: 'id', message: 'معرّف مفقود' });
  if (!isStr(a.title, 80)) e.push({ path: 'title', message: 'العنوان حتى ٨٠ حرفًا' });
  if (!isStr(a.text, 400)) e.push({ path: 'text', message: 'النص حتى ٤٠٠ حرف' });
  if (!(a.title.trim() || a.text.trim())) e.push({ path: 'text', message: 'اكتب عنوانًا أو نصًا' });
  if (!okDate(a.startDate)) e.push({ path: 'startDate', message: 'التاريخ غير صحيح' });
  if (!okDate(a.endDate)) e.push({ path: 'endDate', message: 'التاريخ غير صحيح' });
  if (a.startDate && a.endDate && a.endDate < a.startDate) e.push({ path: 'endDate', message: 'تاريخ النهاية قبل تاريخ البداية' });
  if (!isBool(a.enabled)) e.push({ path: 'enabled', message: 'قيمة غير صحيحة' });
  return e;
}

export function validateContentItem(c: ContentItem): ValidationError[] {
  const e: ValidationError[] = [];
  if (!isStr(c.id, 40) || !c.id) e.push({ path: 'id', message: 'معرّف مفقود' });
  if (!CONTENT_KINDS.includes(c.kind)) e.push({ path: 'kind', message: 'النوع غير معروف' });
  if (!isStr(c.text, 1200) || !c.text.trim()) e.push({ path: 'text', message: 'النص مطلوب (حتى ١٢٠٠ حرف)' });
  if (!isStr(c.source, 200) || !c.source.trim()) e.push({ path: 'source', message: 'المصدر مطلوب (الكتاب ورقم الحديث، أو السورة والآية)' });
  if (c.status !== 'active' && c.status !== 'hidden') e.push({ path: 'status', message: 'قيمة غير صحيحة' });
  if (c.months !== undefined && !(Array.isArray(c.months) && c.months.every((m) => Number.isInteger(m) && m >= 1 && m <= 12))) e.push({ path: 'months', message: 'الأشهر من ١ إلى ١٢' });
  if (c.occasions !== undefined && !(Array.isArray(c.occasions) && c.occasions.every((o) => (OCCASIONS as readonly string[]).includes(o)))) e.push({ path: 'occasions', message: 'وقت غير معروف' });
  if (c.category !== undefined && !CONTENT_CATEGORIES.includes(c.category)) e.push({ path: 'category', message: 'قسم غير معروف' });
  if (c.priority !== undefined && ![1, 2, 3].includes(c.priority)) e.push({ path: 'priority', message: 'الأولوية ١ أو ٢ أو ٣' });
  if (c.repeat !== undefined && !(Number.isInteger(c.repeat) && c.repeat > 0 && c.repeat < 1000)) e.push({ path: 'repeat', message: 'عدد المرات غير صحيح' });
  if (c.explanation && !(c.explanationSource || '').trim()) e.push({ path: 'explanationSource', message: 'اكتب مصدر الفائدة أو الشرح' });
  if ((c.startDate && parseIsoDate(c.startDate) === null) || (c.endDate && parseIsoDate(c.endDate) === null)) e.push({ path: 'startDate', message: 'التاريخ غير صحيح' });
  for (const k of ['title', 'narrator', 'explanation', 'explanationSource', 'note'] as const) if (c[k] !== undefined && !isStr(c[k], k === 'explanation' ? 1200 : 200)) e.push({ path: k, message: 'النص طويل جدًا' });
  if (c.prayers !== undefined && !(Array.isArray(c.prayers) && c.prayers.every((p) => (PRAYER_IDS as readonly string[]).includes(p)))) e.push({ path: 'prayers', message: 'الصلاة غير معروفة' });
  if (c.grading !== undefined && !isStr(c.grading, 80)) e.push({ path: 'grading', message: 'الدرجة حتى ٨٠ حرفًا' });
  return e;
}

export function validateSchedulePrefs(p: SchedulePrefs): ValidationError[] {
  const e: ValidationError[] = [];
  if (!p || !isBool(p.auto)) return [{ path: 'auto', message: 'قيمة غير صحيحة' }];
  if (!Array.isArray(p.categoriesOff) || !p.categoriesOff.every((x) => CONTENT_CATEGORIES.includes(x))) e.push({ path: 'categoriesOff', message: 'قسم غير معروف' });
  if (!(Number.isInteger(p.morningMinutesAfterSunrise) && p.morningMinutesAfterSunrise >= 0 && p.morningMinutesAfterSunrise <= 360)) e.push({ path: 'morningMinutesAfterSunrise', message: 'من ٠ إلى ٣٦٠ دقيقة' });
  if (!(Number.isInteger(p.suhoorMinutes) && p.suhoorMinutes >= 10 && p.suhoorMinutes <= 180)) e.push({ path: 'suhoorMinutes', message: 'من ١٠ إلى ١٨٠ دقيقة' });
  if (!['continuous', 'daily', 'weekly'].includes(p.rotation)) e.push({ path: 'rotation', message: 'قيمة غير صحيحة' });
  if (!(Number.isInteger(p.perPeriod) && p.perPeriod >= 1 && p.perPeriod <= 50)) e.push({ path: 'perPeriod', message: 'من ١ إلى ٥٠ نصًا' });
  if (!TAFSIR_CHOICES.includes(p.tafsir)) e.push({ path: 'tafsir', message: 'قيمة غير صحيحة' });
  if (!isBool(p.hadithExplanations)) e.push({ path: 'hadithExplanations', message: 'قيمة غير صحيحة' });
  return e;
}

export function validateDisplay(d: DisplayConfig): ValidationError[] {
  const e: ValidationError[] = [];
  if (!(d.theme === 'auto' || isTheme(d.theme))) e.push({ path: 'theme', message: 'المظهر غير معروف' });
  if (!isTheme(d.dayTheme)) e.push({ path: 'dayTheme', message: 'المظهر غير معروف' });
  if (!isTheme(d.nightTheme)) e.push({ path: 'nightTheme', message: 'المظهر غير معروف' });
  if (d.numerals !== 'arabic' && d.numerals !== 'latin') e.push({ path: 'numerals', message: 'قيمة غير صحيحة' });
  for (const k of ['clock24', 'showSeconds', 'showLastThird'] as const) if (!isBool(d[k])) e.push({ path: k, message: 'قيمة غير صحيحة' });
  if (!(Number.isInteger(d.rotateSeconds) && d.rotateSeconds >= 5 && d.rotateSeconds <= 300)) e.push({ path: 'rotateSeconds', message: 'من ٥ إلى ٣٠٠ ثانية' });
  validateLook(d.look).forEach((x) => e.push({ path: 'look.' + x.path, message: x.message }));
  if (!d.layout || !LAYOUTS.includes(d.layout.day) || !LAYOUTS.includes(d.layout.night)) e.push({ path: 'layout', message: 'التخطيط غير معروف' });
  if (!ORIENTATIONS.includes(d.orientation)) e.push({ path: 'orientation', message: 'اتجاه الشاشة غير معروف' });
  if (!d.weather || !isBool(d.weather.enabled)) e.push({ path: 'weather.enabled', message: 'قيمة غير صحيحة' });
  const sd = d.sound;
  const vol = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100;
  if (!sd || !isBool(sd.alertOn) || !isBool(sd.iqamaOn) || !vol(sd.alertVolume) || !vol(sd.iqamaVolume) || !sd.triggers ||
    !IQAMA_TONES.includes(sd.iqamaTone) ||
    !['adhan', 'urgent', 'announcement', 'iqamaSoon'].every((k) => isBool((sd.triggers as any)[k]))) e.push({ path: 'sound', message: 'إعدادات الصوت غير صحيحة (المستوى من ٠ إلى ١٠٠)' });
  return e;
}

export function validateMosque(m: MosqueInfo): ValidationError[] {
  if (!m || !isStr(m.name, 120) || !m.name.trim() || !isStr(m.subtitle, 120) || !isStr(m.notice, 300) || !isStr(m.khutbahTitle, 160) || !isStr(m.khatib, 80)) {
    return [{ path: 'mosque', message: 'اسم المسجد مطلوب (حتى ١٢٠ حرفًا)، والتنبيه حتى ٣٠٠، وموضوع الخطبة حتى ١٦٠، واسم الخطيب حتى ٨٠' }];
  }
  return [];
}

function isDayPlan(date: string, ids: unknown): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Array.isArray(ids) && ids.length >= 1 && ids.length <= MAX_DAY_TEXTS && ids.every((x) => typeof x === 'string' && x.length > 0 && x.length <= 200) && new Set(ids).size === ids.length;
}

/** A text that is hidden or deleted also leaves the days it was put on. */
function dropFromDays(c: ThekrConfig, id: string) {
  for (const k of Object.keys(c.dayPlans)) {
    c.dayPlans[k] = c.dayPlans[k]!.filter((x) => x !== id);
    if (!c.dayPlans[k]!.length) delete c.dayPlans[k];
  }
}

/** Checks a whole config (used when a saved copy is loaded). */
export function validateConfig(c: ThekrConfig): ValidationError[] {
  const e: ValidationError[] = [];
  const pre = (p: string, list: ValidationError[]) => list.forEach((x) => e.push({ path: `${p}.${x.path}`, message: x.message }));
  if (!c || c.version !== 1) return [{ path: 'version', message: 'إصدار الإعدادات غير معروف' }];
  if (!Number.isInteger(c.rev) || c.rev < 0) e.push({ path: 'rev', message: 'رقم النسخة غير صحيح' });
  pre('settings', validateSettings(c.settings));
  if (validateMosque(c.mosque).length) e.push({ path: 'mosque', message: 'بيانات المسجد غير صحيحة' });
  pre('display', validateDisplay(c.display));
  if (!Array.isArray(c.announcements) || c.announcements.length > 50) e.push({ path: 'announcements', message: 'الحد ٥٠ إعلانًا' });
  else c.announcements.forEach((a, i) => pre(`announcements.${i}`, validateAnnouncement(a)));
  if (c.urgent !== null && !(c.urgent && isStr(c.urgent.text, 300) && Number.isFinite(c.urgent.until))) e.push({ path: 'urgent', message: 'التنبيه العاجل غير صحيح' });
  if (!Array.isArray(c.content) || c.content.length > 300) e.push({ path: 'content', message: 'الحد ٣٠٠ نص' });
  else c.content.forEach((it, i) => pre(`content.${i}`, validateContentItem(it)));
  if (!Array.isArray(c.libraryHidden) || c.libraryHidden.length > 5000) e.push({ path: 'libraryHidden', message: 'قيمة غير صحيحة' });
  if (!Array.isArray(c.libraryShown) || c.libraryShown.length > 5000) e.push({ path: 'libraryShown', message: 'قيمة غير صحيحة' });
  if (!Array.isArray(c.libraryPinned) || c.libraryPinned.length > 500) e.push({ path: 'libraryPinned', message: 'قيمة غير صحيحة' });
  pre('contentPrefs', validateSchedulePrefs(c.contentPrefs));
  const plans = c.dayPlans;
  if (!plans || typeof plans !== 'object' || Object.keys(plans).length > 60 || !Object.keys(plans).every((k) => isDayPlan(k, plans[k]))) e.push({ path: 'dayPlans', message: 'نصوص الأيام غير صحيحة' });
  if (!Array.isArray(c.lessons) || c.lessons.length > 30) e.push({ path: 'lessons', message: 'الحد ٣٠ درسًا' });
  else c.lessons.forEach((l, i) => pre(`lessons.${i}`, validateLesson(l)));
  pre('tarawih', validateTarawih(c.tarawih));
  if (c.logo !== null && c.logo !== undefined && !isLogo(c.logo)) e.push({ path: 'logo', message: 'الشعار غير صالح' });
  if (c.logo2 !== null && c.logo2 !== undefined && !isLogo(c.logo2)) e.push({ path: 'logo2', message: 'الشعار غير صالح' });
  if (!Array.isArray(c.overrides) || c.overrides.length > 60) e.push({ path: 'overrides', message: 'الحد ٦٠ تعديلًا' });
  else c.overrides.forEach((o, i) => pre(`overrides.${i}`, validateOverride(o)));
  const s = c.system;
  if (!s || !Array.isArray(s.sessions) || !Number.isFinite(s.clockOffsetMs)) e.push({ path: 'system', message: 'بيانات النظام غير صحيحة' });
  return e;
}

/**
 * Loads a saved copy, falling back to defaults field by field for anything missing or not
 * accepted. Everything else is kept, so one bad value never costs the mosque its name or PIN.
 * `onMended` is told when something had to be replaced, so the caller can keep the original.
 */
export function upgradeConfig(raw: unknown, onMended?: (errors: ValidationError[]) => void): ThekrConfig {
  const r = upgradeChecked(raw);
  if (!r.errors.length) return r.config;
  if (!raw || typeof raw !== 'object') return r.config;
  const mended = mendConfig(r.config);
  if (onMended) onMended(r.errors);
  return mended;
}

/** validateConfig that also answers for values of a completely wrong shape. */
function safeErrors(c: ThekrConfig): ValidationError[] {
  try { return validateConfig(c); } catch (e) { return [{ path: '', message: 'الإعدادات تالفة' }]; }
}

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The nearest accepted value: `value` itself, or else `fallback` with every good part of `value` put in. */
function mendValue(value: unknown, fallback: unknown, ok: (v: unknown) => boolean): unknown {
  if (ok(value)) return value;
  if (Array.isArray(value) && Array.isArray(fallback)) {
    const good = value.filter((x) => ok([x]));
    while (good.length && !ok(good)) good.pop();
    return good.length || !fallback.length ? good : fallback;
  }
  if (!isPlain(value) || !isPlain(fallback)) return fallback;
  let out: Record<string, unknown> = { ...fallback };
  for (const k of Object.keys(value)) {
    const v = mendValue(value[k], fallback[k], (x) => ok({ ...out, [k]: x }));
    if (v !== undefined) out = { ...out, [k]: v };
  }
  return out;
}

function mendConfig(c: ThekrConfig): ThekrConfig {
  const base = defaultConfig();
  // A copy with revision 0 counts as empty, so a copy that lost its number still gets one.
  if (!(Number.isInteger(c.rev) && c.rev >= 0)) c = { ...c, rev: 1 };
  return mendValue(c, base, (v) => safeErrors(v as ThekrConfig).length === 0) as ThekrConfig;
}

/** Like upgradeConfig, but says what is wrong instead of falling back to defaults. */
export function upgradeChecked(raw: unknown): { config: ThekrConfig; errors: ValidationError[] } {
  const d = defaultConfig();
  if (!raw || typeof raw !== 'object') return { config: d, errors: [{ path: '', message: 'الملف ليس نسخة احتياطية من ذكر' }] };
  const r = raw as Partial<ThekrConfig>;
  const c: ThekrConfig = {
    ...d,
    ...r,
    version: 1,
    mosque: { ...d.mosque, ...(r.mosque || {}) },
    display: {
      ...d.display, ...(r.display || {}),
      weather: { ...d.display.weather, ...((r.display && r.display.weather) || {}) },
      look: { ...d.display.look, ...((r.display && (r.display as any).look) || {}) },
      layout: { ...d.display.layout, ...((r.display && (r.display as any).layout) || {}) },
      sound: {
        ...d.display.sound, ...((r.display && r.display.sound) || {}),
        triggers: { ...d.display.sound.triggers, ...((r.display && r.display.sound && r.display.sound.triggers) || {}) },
        iqamaTone: IQAMA_TONES.includes(r.display && r.display.sound && (r.display.sound as any).iqamaTone) ? (r.display!.sound as any).iqamaTone : d.display.sound.iqamaTone,
      },
    },
    // Before 19 Dec 2026 texts had draft/approved/retired; the approval step was removed.
    content: Array.isArray(r.content) ? r.content.map((it: any) => {
      const { approvedBy, approvedAt, ...rest } = it || {};
      void approvedBy; void approvedAt;
      return { ...rest, status: it && (it.status === 'retired' || it.status === 'hidden') ? 'hidden' : 'active', origin: 'mosque' };
    }) : d.content,
    lessons: Array.isArray(r.lessons) ? r.lessons : [],
    tarawih: r.tarawih && Array.isArray(r.tarawih.nights) ? r.tarawih : d.tarawih,
    libraryHidden: Array.isArray(r.libraryHidden) ? r.libraryHidden : [],
    libraryShown: Array.isArray(r.libraryShown) ? r.libraryShown : [],
    libraryPinned: Array.isArray(r.libraryPinned) ? r.libraryPinned : [],
    contentPrefs: { ...defaultSchedulePrefs(), ...(r.contentPrefs || {}) },
    dayPlans: r.dayPlans && typeof r.dayPlans === 'object' ? r.dayPlans : {},
    logo: isLogo(r.logo) ? r.logo : null,
    logo2: isLogo(r.logo2) ? r.logo2 : null,
    dayReminders: { ...defaultDayReminders(), ...(r.dayReminders && typeof r.dayReminders === 'object' ? r.dayReminders : {}) },
    iqamaChange: r.iqamaChange && typeof r.iqamaChange.at === 'number' && r.iqamaChange.before ? r.iqamaChange : null,
    system: { ...d.system, ...(r.system || {}) },
    settings: r.settings ? { ...d.settings, ...r.settings } : d.settings,
  } as ThekrConfig;
  return { config: c, errors: safeErrors(c) };
}

/** A backup file for the phone: everything except the PIN, sessions and pairing link. */
export function backupConfig(c: ThekrConfig): unknown {
  const { system, ...rest } = c;
  return { thekrBackup: 1, ...rest, system: { devModeRenewedAt: system.devModeRenewedAt, clockOffsetMs: system.clockOffsetMs } };
}

/** The copy sent to phones and to the screen: no PIN material, no session keys. */
export function publicConfig(c: ThekrConfig): ThekrConfig {
  return { ...c, system: { ...c.system, pinHash: null, pinSalt: null, sessions: [], pairToken: null } };
}

/* ---------------- changes ("ops") ---------------- */

export type ConfigOp =
  | { op: 'settings'; settings: Settings }
  | { op: 'mosque'; mosque: MosqueInfo }
  | { op: 'display'; display: DisplayConfig }
  | { op: 'announcement.upsert'; item: Announcement }
  | { op: 'announcement.delete'; id: string }
  | { op: 'urgent'; urgent: UrgentMessage | null }
  | { op: 'content.upsert'; item: ContentItem }
  | { op: 'content.delete'; id: string }
  | { op: 'content.show'; id: string; show: boolean }
  | { op: 'content.pin'; id: string; pinned: boolean }
  | { op: 'contentPrefs'; prefs: SchedulePrefs }
  /** The texts of one day, in order; null = automatic again. */
  | { op: 'dayPlan'; date: string; ids: string[] | null }
  | { op: 'override.add'; override: Override }
  | { op: 'override.clear'; date: string; prayer: PrayerId }
  | { op: 'devMode.renewed'; at: number }
  | { op: 'clock.offset'; offsetMs: number }
  | { op: 'restore'; backup: unknown }
  | { op: 'lesson.upsert'; item: Lesson }
  | { op: 'lesson.delete'; id: string }
  | { op: 'tarawih'; tarawih: TarawihConfig }
  | { op: 'logo'; logo: string | null; second?: boolean }
  | { op: 'dayReminders'; dayReminders: Record<DayCardId, boolean> };

export type OpResult = { ok: true; config: ThekrConfig } | { ok: false; errors: ValidationError[] };

const fail = (message: string, path = ''): OpResult => ({ ok: false, errors: [{ path, message }] });

/**
 * Applies one change. Never mutates `c`. Religious texts can only become visible
 * with a source; the manager can hide or show any text, built-in or the mosque's own.
 */
export function applyOp(c: ThekrConfig, op: ConfigOp, now: number): OpResult {
  const n: ThekrConfig = JSON.parse(JSON.stringify(c));
  let errs: ValidationError[] = [];
  if (!op || typeof op !== 'object') return fail('تعديل غير معروف');
  switch (op.op) {
    case 'restore': {
      const b = op.backup as any;
      if (!b || b.thekrBackup !== 1) return fail('الملف ليس نسخة احتياطية من ذكر');
      const up = upgradeChecked({ ...b, system: undefined });
      if (up.errors.length) return { ok: false, errors: up.errors };
      // Keep this TV's PIN, sessions and pairing link; take everything else from the file.
      const sys = n.system;
      const rev = n.rev;
      Object.assign(n, up.config);
      n.system = { ...sys, devModeRenewedAt: b.system && typeof b.system.devModeRenewedAt === 'number' ? b.system.devModeRenewedAt : sys.devModeRenewedAt };
      n.rev = rev;
      break;
    }
    case 'settings':
      errs = validateSettings(op.settings);
      if (JSON.stringify(PRAYER_IDS.map((p) => n.settings.prayers[p].iqama)) !== JSON.stringify(PRAYER_IDS.map((p) => op.settings.prayers[p] && op.settings.prayers[p].iqama))) {
        n.iqamaChange = { at: now, before: JSON.parse(JSON.stringify(n.settings.prayers)) };
      }
      n.settings = op.settings;
      break;
    case 'mosque': {
      const m = op.mosque;
      errs = validateMosque(m);
      if (!errs.length) n.mosque = { name: m.name.trim(), subtitle: m.subtitle.trim(), notice: m.notice.trim(), khutbahTitle: m.khutbahTitle.trim(), khatib: m.khatib.trim() };
      break;
    }
    case 'display':
      errs = validateDisplay(op.display);
      n.display = op.display;
      break;
    case 'announcement.upsert': {
      errs = validateAnnouncement(op.item);
      const i = n.announcements.findIndex((a) => a.id === op.item.id);
      if (i >= 0) n.announcements[i] = op.item;
      else if (n.announcements.length >= 50) return fail('الحد ٥٠ إعلانًا');
      else n.announcements.push({ ...op.item, createdAt: now });
      break;
    }
    case 'lesson.upsert': {
      errs = validateLesson(op.item);
      const i = n.lessons.findIndex((x) => x.id === op.item.id);
      if (i >= 0) n.lessons[i] = op.item;
      else if (n.lessons.length >= 30) return fail('الحد ٣٠ درسًا');
      else n.lessons.push(op.item);
      break;
    }
    case 'lesson.delete':
      n.lessons = n.lessons.filter((x) => x.id !== op.id);
      break;
    case 'dayReminders': {
      const d = op.dayReminders as any;
      if (!d || typeof d !== 'object' || !DAY_CARD_IDS.every((k) => typeof d[k] === 'boolean')) return fail('قيمة غير صحيحة', 'dayReminders');
      n.dayReminders = { ...defaultDayReminders() };
      for (const k of DAY_CARD_IDS) n.dayReminders[k] = d[k];
      break;
    }
    case 'logo':
      if (op.logo !== null && !isLogo(op.logo)) return fail('الصورة غير مدعومة أو كبيرة جدًا', 'logo');
      if (op.second) n.logo2 = op.logo;
      else {
        n.logo = op.logo;
        // Removing the main logo moves the second version up, so the screen still has one.
        if (op.logo === null && n.logo2) { n.logo = n.logo2; n.logo2 = null; }
      }
      break;
    case 'tarawih':
      errs = validateTarawih(op.tarawih);
      n.tarawih = op.tarawih;
      break;
    case 'announcement.delete':
      n.announcements = n.announcements.filter((a) => a.id !== op.id);
      break;
    case 'urgent':
      if (op.urgent !== null) {
        if (!isStr(op.urgent.text, 300) || !op.urgent.text.trim()) return fail('النص حتى ٣٠٠ حرف', 'urgent.text');
        if (!(op.urgent.until > now && op.urgent.until <= now + 7 * DAY)) return fail('يجب أن ينتهي خلال ٧ أيام', 'urgent.until');
      }
      n.urgent = op.urgent;
      break;
    case 'content.upsert': {
      const item: ContentItem = { id: op.item.id, kind: op.item.kind, text: (op.item.text || '').trim(), source: (op.item.source || '').trim(), status: op.item.status === 'hidden' ? 'hidden' : 'active', origin: 'mosque' };
      if (op.item.grading && op.item.grading.trim()) item.grading = op.item.grading.trim();
      if (op.item.months && op.item.months.length) item.months = op.item.months;
      if (op.item.prayers && op.item.prayers.length) item.prayers = op.item.prayers;
      const src = op.item;
      if (src.category) item.category = src.category;
      if (src.title && src.title.trim()) item.title = src.title.trim();
      if (src.narrator && src.narrator.trim()) item.narrator = src.narrator.trim();
      if (src.repeat) item.repeat = src.repeat;
      if (src.explanation && src.explanation.trim()) { item.explanation = src.explanation.trim(); item.explanationSource = (src.explanationSource || '').trim(); }
      if (src.occasions && src.occasions.length) item.occasions = src.occasions;
      if (src.priority) item.priority = src.priority;
      if (src.pinned) item.pinned = true;
      if (src.startDate) item.startDate = src.startDate;
      if (src.endDate) item.endDate = src.endDate;
      if (LIBRARY.some((x) => x.id === item.id)) return fail('لا يمكن تعديل نص من المكتبة المدمجة، يمكن إخفاؤه فقط', 'id');
      errs = validateContentItem(item);
      const i = n.content.findIndex((x) => x.id === item.id);
      if (i >= 0) n.content[i] = item;
      else if (n.content.length >= 300) return fail('الحد ٣٠٠ نص');
      else n.content.push(item);
      break;
    }
    case 'content.delete':
      n.content = n.content.filter((x) => x.id !== op.id);
      dropFromDays(n, op.id);
      break;
    case 'content.pin': {
      if (LIBRARY.some((x) => x.id === op.id)) {
        n.libraryPinned = n.libraryPinned.filter((x) => x !== op.id);
        if (op.pinned) n.libraryPinned.push(op.id);
        break;
      }
      const it = n.content.find((x) => x.id === op.id);
      if (!it) return fail('النص غير موجود', 'id');
      if (op.pinned) it.pinned = true; else delete it.pinned;
      break;
    }
    case 'contentPrefs':
      errs = validateSchedulePrefs(op.prefs);
      n.contentPrefs = op.prefs;
      break;
    case 'dayPlan': {
      if (op.ids !== null && !isDayPlan(op.date, op.ids)) return fail('لكل يوم من نص واحد إلى ٥٠ نصًا', 'dayPlan');
      const oldest = isoDate(Math.floor(now / DAY) - 2);
      for (const k of Object.keys(n.dayPlans)) if (k < oldest) delete n.dayPlans[k];
      if (op.ids === null) delete n.dayPlans[op.date];
      else n.dayPlans[op.date] = op.ids;
      if (Object.keys(n.dayPlans).length > 60) return fail('الحد ٦٠ يومًا معدّلًا', 'dayPlan');
      break;
    }
    case 'content.show': {
      if (!op.show) dropFromDays(n, op.id);
      if (LIBRARY.some((x) => x.id === op.id)) {
        n.libraryHidden = n.libraryHidden.filter((x) => x !== op.id);
        n.libraryShown = n.libraryShown.filter((x) => x !== op.id);
        if (!op.show) n.libraryHidden.push(op.id);
        else if (LIBRARY.some((x) => x.id === op.id && x.status === 'hidden')) n.libraryShown.push(op.id);
        break;
      }
      const it = n.content.find((x) => x.id === op.id);
      if (!it) return fail('النص غير موجود', 'id');
      it.status = op.show ? 'active' : 'hidden';
      break;
    }
    case 'override.add': {
      errs = validateOverride(op.override);
      const o = op.override;
      // One override of each kind per prayer and day: the newest wins.
      n.overrides = n.overrides.filter((x) => !(x.date === o.date && x.prayer === o.prayer && x.kind === o.kind));
      if (o.kind === 'startIqamaNow') n.overrides = n.overrides.filter((x) => !(x.date === o.date && x.prayer === o.prayer && x.kind === 'endPrayerNow'));
      n.overrides.push(o);
      break;
    }
    case 'override.clear':
      n.overrides = n.overrides.filter((x) => !(x.date === op.date && x.prayer === op.prayer));
      break;
    case 'devMode.renewed':
      if (!(Number.isFinite(op.at) && op.at <= now + DAY && op.at > now - 60 * DAY)) return fail('التاريخ يجب أن يكون خلال آخر ٦٠ يومًا', 'at');
      n.system.devModeRenewedAt = op.at;
      break;
    case 'clock.offset':
      if (!(Number.isFinite(op.offsetMs) && Math.abs(op.offsetMs) <= 2 * DAY)) return fail('التصحيح يجب أن يكون أقل من يومين', 'offsetMs');
      n.system.clockOffsetMs = Math.abs(op.offsetMs) < 1500 ? 0 : Math.round(op.offsetMs);
      break;
    default:
      return fail('تعديل غير معروف');
  }
  if (errs.length) return { ok: false, errors: errs };
  n.overrides = pruneOverrides(n.overrides, isoDate(localEpochDay(now, n.settings.location.utcOffsetMinutes)));
  n.rev = c.rev + 1;
  n.updatedAt = now;
  return { ok: true, config: n };
}

/* ---------------- helpers for the screen and panel ---------------- */

/** Announcements to show on a given day. */
export function activeAnnouncements(list: readonly Announcement[], todayIso: string): Announcement[] {
  return list.filter((a) => a.enabled && (!a.startDate || a.startDate <= todayIso) && (!a.endDate || a.endDate >= todayIso));
}

/**
 * Start of the last third of the night that begins at this day's Maghrib:
 * Maghrib + 2/3 of (next day's Fajr − Maghrib).
 */
export function lastThirdOfNight(settings: Settings, epochDay: number, today?: DaySchedule, tomorrow?: DaySchedule): number {
  const a = today || buildDaySchedule(settings, epochDay);
  const b = tomorrow || buildDaySchedule(settings, epochDay + 1);
  const maghrib = a.prayers.maghrib.adhan;
  return maghrib + Math.round(((b.prayers.fajr.adhan - maghrib) * 2) / 3 / 60000) * 60000;
}

/** LG Developer Mode session length: 999 hours. */
export const DEV_MODE_SESSION_MS = 999 * 3600 * 1000;
export const DEV_MODE_WARN_MS = 7 * DAY;

export interface DevModeStatus {
  known: boolean;
  expiresAt: number | null;
  msLeft: number | null;
  /** Inside the last 7 days. */
  warn: boolean;
  expired: boolean;
}

export function devModeStatus(renewedAt: number | null, now: number): DevModeStatus {
  if (renewedAt === null) return { known: false, expiresAt: null, msLeft: null, warn: false, expired: false };
  const expiresAt = renewedAt + DEV_MODE_SESSION_MS;
  const msLeft = expiresAt - now;
  return { known: true, expiresAt, msLeft, warn: msLeft <= DEV_MODE_WARN_MS, expired: msLeft <= 0 };
}

/** Which home layout to use right now (same day/night rule as the theme). */
export function layoutFor(display: DisplayConfig, today: DaySchedule, now: number): LayoutId {
  const l = display.layout || { day: 'a', night: 'a' };
  const pick = now >= today.sunrise && now < today.prayers.maghrib.adhan ? l.day : l.night;
  // A layout drawn for the other orientation falls back to the first one that fits.
  const upright = !!display.orientation && display.orientation !== 'landscape';
  if (upright !== PORTRAIT_LAYOUTS.includes(pick)) return upright ? PORTRAIT_LAYOUTS[0]! : 'a';
  return pick;
}

/** Which theme to paint right now. */
export function themeFor(display: DisplayConfig, today: DaySchedule, now: number): ThemeId {
  if (display.theme !== 'auto') return display.theme;
  return now >= today.sunrise && now < today.prayers.maghrib.adhan ? display.dayTheme : display.nightTheme;
}


/** Every text the screen may use: the built-in library (minus hidden ones) and the mosque's own. */
export function allContent(c: ThekrConfig): ContentItem[] {
  const hidden = new Set(c.libraryHidden);
  const shown = new Set(c.libraryShown || []);
  const pinned = new Set(c.libraryPinned);
  const lib: ContentItem[] = LIBRARY.map((x): ContentItem => {
    const status = hidden.has(x.id) ? 'hidden' : shown.has(x.id) ? 'active' : x.status;
    const it: ContentItem = { ...x, origin: 'builtin', status };
    if (pinned.has(x.id)) it.pinned = true;
    return it;
  });
  return lib.concat(c.content);
}
