// Node-safe procedural Web Audio synthesizer for tactile drafting feedback.

let audioCtx = null;
let muted = false;

function getCtx() {
  if (muted) return null;
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration = 0.08, type = 'triangle', gainPeak = 0.08, freqEnd = null, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (freqEnd !== null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + duration);
  }
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

export function setMuted(value) {
  muted = Boolean(value);
}

export function isMuted() {
  return muted;
}

export function playSnap() {
  playTone(880, 0.035, 'sine', 0.03, 1020);
}

export function playPlacePoint() {
  playTone(540, 0.09, 'triangle', 0.08, 720);
}

export function playDrawLine() {
  playTone(320, 0.14, 'sine', 0.06, 480);
}

export function playDrawCircle() {
  playTone(280, 0.22, 'sine', 0.055, 520);
  playTone(560, 0.14, 'triangle', 0.025, 620, 0.06);
}

export function playUndo() {
  playTone(420, 0.09, 'triangle', 0.06, 260);
}

export function playHint() {
  playTone(660, 0.11, 'sine', 0.055, 784);
  playTone(880, 0.14, 'sine', 0.045, 988, 0.07);
}

export function playGentleMiss() {
  playTone(240, 0.18, 'triangle', 0.07, 195);
}

export function playStarLit(index = 0) {
  const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
  const f = notes[index % notes.length];
  playTone(f, 0.22, 'sine', 0.075, f * 1.02);
}

export function playToolUnlock() {
  playTone(523.25, 0.16, 'triangle', 0.075, 523.25, 0);
  playTone(659.25, 0.16, 'triangle', 0.075, 659.25, 0.1);
  playTone(783.99, 0.22, 'sine', 0.085, 783.99, 0.2);
  playTone(1046.5, 0.36, 'sine', 0.08, 1046.5, 0.32);
}

export function playVictory() {
  playTone(392.0, 0.18, 'triangle', 0.08, 392.0, 0);
  playTone(523.25, 0.2, 'triangle', 0.08, 523.25, 0.12);
  playTone(659.25, 0.24, 'sine', 0.08, 659.25, 0.24);
  playTone(783.99, 0.45, 'sine', 0.085, 783.99, 0.36);
}
