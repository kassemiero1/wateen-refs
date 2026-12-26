// Soft tones made in the browser (no audio files, no adhan audio):
// - alert: two short light beeps (adhan time, urgent message);
// - iqama: chosen on the phone: two wooden taps (default), the alert's own beeps, ding-dong, or the older chime.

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

function tone(ac: AudioContext, freq: number, start: number, dur: number, gain: number, type: OscillatorType, attack = 0.015) {
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(ac.destination);
  o.start(start);
  o.stop(start + dur + 0.05);
  playing.push({ stop: () => { g.gain.cancelScheduledValues(ac.currentTime); g.gain.setValueAtTime(0.0001, ac.currentTime); o.stop(); } });
}

/** Last sounds requested (for the diagnostics screen and automated tests). */
export const soundLog: { at: number; kind: string; played: boolean }[] = [];

export function playSound(kind: 'alert' | 'iqama', volume: number, iqamaTone = 'woodtaps') {
  const ok = playSoundInner(kind, volume, iqamaTone);
  soundLog.push({ at: Date.now(), kind, played: ok });
  if (soundLog.length > 20) soundLog.shift();
  return ok;
}

/** A knock on a hollow wooden block: a hard, very short start and a quick dull ring. */
function woodTap(ac: AudioContext, start: number, v: number) {
  tone(ac, 620, start, 0.22, v * 1.1, 'sine', 0.002);
  tone(ac, 620 * 1.52, start, 0.11, v * 0.55, 'sine', 0.002);
  tone(ac, 620 * 2.75, start, 0.05, v * 0.35, 'triangle', 0.001);
}

function playSoundInner(kind: 'alert' | 'iqama', volume: number, iqamaTone: string) {
  const ac = audio();
  if (!ac || volume <= 0) return false;
  stopSounds();
  const v = Math.min(1, volume / 100) * 0.5;
  const t = ac.currentTime + 0.05;
  if (kind === 'alert' || iqamaTone === 'alert') {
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
    woodTap(ac, t, v);
    woodTap(ac, t + 0.55, v);
  }
  return true;
}
