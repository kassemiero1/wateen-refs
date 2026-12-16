// Reliability log (Phase 1 soak test). Records what really happened on the TV:
// launches, gaps when the app was not running, service restarts, network drops,
// clock jumps. Kept in localStorage and shown in the diagnostics screen and on the phone.

export interface HealthEvent { at: number; type: string; detail?: string }

export interface HealthLog {
  firstLaunch: number;
  launches: number;
  lastTick: number;
  longestRunMs: number;
  currentRunStart: number;
  gaps: number;
  longestGapMs: number;
  serviceStarts: number;
  serviceLost: number;
  offlineCount: number;
  clockJumps: number;
  weatherOk: number;
  weatherFail: number;
  storageOk: boolean;
  events: HealthEvent[];
}

const KEY = 'thekr.health';
const MAX_EVENTS = 200;

export function loadHealth(storage: Storage | null, now: number): HealthLog {
  let h: HealthLog | null = null;
  try { h = storage ? JSON.parse(storage.getItem(KEY) || 'null') : null; } catch (e) { h = null; }
  const base: HealthLog = {
    firstLaunch: now, launches: 0, lastTick: 0, longestRunMs: 0, currentRunStart: now, gaps: 0, longestGapMs: 0,
    serviceStarts: 0, serviceLost: 0, offlineCount: 0, clockJumps: 0, weatherOk: 0, weatherFail: 0, storageOk: !!storage, events: [],
  };
  const log: HealthLog = h && typeof h === 'object' ? { ...base, ...h, events: Array.isArray(h.events) ? h.events : [] } : base;
  log.launches++;
  log.currentRunStart = now;
  if (log.lastTick) {
    const gap = now - log.lastTick;
    if (gap > 90000) {
      log.gaps++;
      log.longestGapMs = Math.max(log.longestGapMs, gap);
      addEvent(log, { at: now, type: 'gap', detail: Math.round(gap / 60000) + ' min without the app running' });
    }
  }
  addEvent(log, { at: now, type: 'launch', detail: '#' + log.launches });
  return log;
}

export function addEvent(log: HealthLog, ev: HealthEvent) {
  log.events.push(ev);
  if (log.events.length > MAX_EVENTS) log.events.splice(0, log.events.length - MAX_EVENTS);
}

export function saveHealth(storage: Storage | null, log: HealthLog) {
  if (!storage) return;
  try { storage.setItem(KEY, JSON.stringify(log)); log.storageOk = true; } catch (e) { log.storageOk = false; }
}

/** Called every few seconds. Detects sleeps and clock jumps by comparing wall time with a monotonic clock. */
export function tickHealth(log: HealthLog, wallNow: number, mono: { last: number; lastWall: number }, monoNow: number) {
  if (mono.last) {
    const wallDelta = wallNow - mono.lastWall;
    const monoDelta = monoNow - mono.last;
    if (Math.abs(wallDelta - monoDelta) > 30000) {
      log.clockJumps++;
      addEvent(log, { at: wallNow, type: 'clockJump', detail: Math.round((wallDelta - monoDelta) / 1000) + ' s' });
    } else if (monoDelta > 90000) {
      log.gaps++;
      log.longestGapMs = Math.max(log.longestGapMs, monoDelta);
      addEvent(log, { at: wallNow, type: 'gap', detail: Math.round(monoDelta / 60000) + ' min paused' });
    }
  }
  mono.last = monoNow;
  mono.lastWall = wallNow;
  log.lastTick = wallNow;
  log.longestRunMs = Math.max(log.longestRunMs, wallNow - log.currentRunStart);
}

export function healthSummary(log: HealthLog, now: number) {
  return {
    firstLaunch: log.firstLaunch,
    launches: log.launches,
    runningForMs: now - log.currentRunStart,
    longestRunMs: log.longestRunMs,
    gaps: log.gaps,
    longestGapMs: log.longestGapMs,
    serviceStarts: log.serviceStarts,
    serviceLost: log.serviceLost,
    offlineCount: log.offlineCount,
    clockJumps: log.clockJumps,
    weatherOk: log.weatherOk,
    weatherFail: log.weatherFail,
    storageOk: log.storageOk,
    recent: log.events.slice(-25),
  };
}
