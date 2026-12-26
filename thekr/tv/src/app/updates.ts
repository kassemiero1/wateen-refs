// Online updates of the Android box version. Java downloads and checks them (thekr/android,
// Updater.java); this file decides when a waiting update may start, reports that a new copy
// works, and keeps the settings from before an update in case it is taken back.

/** What the Android app offers the page (thekr/android/web/service.ts). */
export interface AndroidService {
  start(done: (reply: any) => void): void;
  autoStartNeedsPermission(): boolean;
  openAutoStartSettings(): void;
  updateStatus(): UpdateStatus;
  checkUpdate(): void;
  startUpdate(): void;
  installApp(): void;
  working(): void;
}
export interface UpdateStatus {
  version: string;
  busy: boolean;
  error: string;
  checked: number;
  trial: boolean;
  failed: boolean;
  /** A page update that is downloaded and waits for a quiet time. */
  next?: string;
  nextSince?: number;
  /** A new version of the app itself, which somebody must install. */
  app?: string;
}

const BEFORE_KEY = 'thekr.config.before';
const MINUTE = 60000;
/** Boxes that are switched off at night still get an update after waiting this long. */
const LONG_WAIT = 24 * 60 * MINUTE;

export interface Moment { hour: number; normalScreen: boolean; inUse: boolean; msToNext: number }

/** Between 1 and 4 at night, or after a day of waiting at any calm hour; never close to a prayer. */
export function goodMoment(m: Moment, waitedMs: number): boolean {
  if (!m.normalScreen || m.inUse || m.msToNext < 45 * MINUTE) return false;
  return (m.hour >= 1 && m.hour < 4) || waitedMs > LONG_WAIT;
}

/** First thing a copy on trial does: keep the settings as the copy before it left them. */
export function keepBefore(storage: Storage | null, configKey: string, version: string) {
  try {
    if (!storage || storage.getItem(BEFORE_KEY + '.by') === version) return; // second start on trial
    storage.setItem(BEFORE_KEY, storage.getItem(configKey) || 'null');
    storage.setItem(BEFORE_KEY + '.by', version);
  } catch (e) { /* the update still runs */ }
}

/** The new copy works, so its settings are the right ones. */
export function forgetBefore(storage: Storage | null) {
  try { if (storage) { storage.removeItem(BEFORE_KEY); storage.removeItem(BEFORE_KEY + '.by'); } } catch (e) { /* harmless */ }
}

/** After an update was taken back: the settings from before it, numbered to win over the newer copy. */
export function settingsFromBefore(storage: Storage | null, configKey: string) {
  try {
    const before = JSON.parse((storage && storage.getItem(BEFORE_KEY)) || 'null');
    const latest = JSON.parse((storage && storage.getItem(configKey)) || 'null');
    if (!storage || !before) return;
    before.rev = Math.max(before.rev || 0, (latest && latest.rev) || 0) + 1;
    storage.setItem(configKey, JSON.stringify(before));
    forgetBefore(storage);
  } catch (e) { /* keep what is there */ }
}
