// Soft tones made in the browser (no audio files, no adhan audio):
// - alert: two short light beeps (adhan time, urgent message);
// - iqama: a longer tune chosen on the phone (two chimes by default, ding-dong, or the older chime),
//   all clearly different from the alert.

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch (e) {
    return null;
  }
}

/** Browsers may start audio only after a key press; call this from key handlers. */
export function unlockAudio() { audio(); }

export function audioState(): string { return ctx ? ctx.state : 'none'; }

let playing: { stop: () => void }[] = [];

/** Stops whatever is playing, so two sounds never overlap. */
export function stopSounds() {
  for (const p of playing) { try { p.stop(); } catch (e) { /* already ended */ } }
  playing = [];
}

/** True when sound is enabled but the browser has not allowed audio yet. */
export function audioBlocked(): boolean { return !!ctx && ctx.state !== 'running'; }

function tone(ac: AudioContext, freq: number, start: number, dur: number, gain: number, type: OscillatorType) {
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(ac.destination);
  o.start(start);
  o.stop(start + dur + 0.05);
  playing.push({ stop: () => { g.gain.cancelScheduledValues(ac.currentTime); g.gain.setValueAtTime(0.0001, ac.currentTime); o.stop(); } });
}

/** Last sounds requested (for the diagnostics screen and automated tests). */
export const soundLog: { at: number; kind: string; played: boolean }[] = [];

export function playSound(kind: 'alert' | 'iqama', volume: number, iqamaTone = 'twochimes') {
  const ok = playSoundInner(kind, volume, iqamaTone);
  soundLog.push({ at: Date.now(), kind, played: ok });
  if (soundLog.length > 20) soundLog.shift();
  return ok;
}

/** A struck bell: a fundamental with inharmonic partials and a long fade. */
function bell(ac: AudioContext, freq: number, start: number, v: number) {
  tone(ac, freq, start, 2.6, v, 'sine');
  tone(ac, freq * 2, start, 1.6, v * 0.45, 'sine');
  tone(ac, freq * 2.76, start, 1.1, v * 0.25, 'sine');
  tone(ac, freq * 5.4, start, 0.5, v * 0.1, 'sine');
}

function playSoundInner(kind: 'alert' | 'iqama', volume: number, iqamaTone: string) {
  const ac = audio();
  if (!ac || volume <= 0) return false;
  stopSounds();
  const v = Math.min(1, volume / 100) * 0.5;
  const t = ac.currentTime + 0.05;
  if (kind === 'alert') {
    tone(ac, 880, t, 0.16, v, 'sine');
    tone(ac, 880, t + 0.28, 0.16, v, 'sine');
  } else if (iqamaTone === 'dingdong') {
    tone(ac, 784, t, 1.4, v, 'sine');
    tone(ac, 622.25, t + 0.7, 2.0, v, 'sine');
  } else if (iqamaTone === 'chime') {
    tone(ac, 659.25, t, 0.9, v, 'triangle');
    tone(ac, 523.25, t + 0.45, 0.9, v, 'triangle');
    tone(ac, 392.0, t + 0.9, 1.4, v, 'triangle');
  } else {
    // Two chimes: the same bell note struck twice.
    bell(ac, 659.25, t, v * 0.8);
    bell(ac, 659.25, t + 1.2, v * 0.8);
  }
  return true;
}
