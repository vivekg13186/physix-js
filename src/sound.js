// Tiny synthesized sound effects (Web Audio, no sound files needed).
let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem('physix.muted') === '1'; } catch { /* ignore */ }

const VOLUME = 0.6;

// Browsers only allow audio after a user gesture, so call this from input handlers.
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : VOLUME;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem('physix.muted', m ? '1' : '0'); } catch { /* ignore */ }
  if (master) master.gain.value = m ? 0 : VOLUME;
}

const ready = () => ctx && !muted && ctx.state === 'running';

// Don't let a pile of falling boxes turn into a wall of noise.
let windowStart = 0, inWindow = 0;
function budget() {
  const t = ctx.currentTime;
  if (t - windowStart > 0.1) { windowStart = t; inWindow = 0; }
  return inWindow++ < 5;
}

let noiseBuf = null;
function noise() {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.3), ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

function tone(type, f0, f1, dur, vol, when = 0) {
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol + 0.0001, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

// strength 0..1, size = rough radius in metres
export function bump(strength, size = 0.5, bouncy = false) {
  if (!ready() || !budget()) return;
  const v = Math.min(1, strength);
  const base = 170 / Math.sqrt(Math.max(0.15, size));
  if (bouncy) {
    tone('sine', base * 1.5, base * 3.5, 0.22, 0.35 * v); // boing!
    return;
  }
  tone('triangle', base, base * 0.5, 0.12, 0.45 * v);
  const t = ctx.currentTime;
  const n = ctx.createBufferSource();
  n.buffer = noise();
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 600 + 1800 * v;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.3 * v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
  n.connect(f).connect(g).connect(master);
  n.start(t);
  n.stop(t + 0.1);
}

export function pop()   { if (ready()) tone('sine', 500, 1000, 0.09, 0.25); }
export function click() { if (ready()) tone('square', 1200, 900, 0.04, 0.08); }
export function erase() { if (ready()) tone('sine', 700, 200, 0.12, 0.2); }
export function play()  { if (ready()) { tone('sine', 520, 520, 0.08, 0.15); tone('sine', 780, 780, 0.1, 0.15, 0.08); } }
export function stop()  { if (ready()) { tone('sine', 780, 780, 0.08, 0.15); tone('sine', 520, 520, 0.1, 0.15, 0.08); } }

// Continuous motor hum. level 0 = silent.
let humOsc = null, humGain = null;
export function hum(level, speed = 0) {
  if (!ctx) return;
  if (!humOsc) {
    humOsc = ctx.createOscillator();
    humOsc.type = 'sawtooth';
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 350;
    humGain = ctx.createGain();
    humGain.gain.value = 0;
    humOsc.connect(f).connect(humGain).connect(master);
    humOsc.start();
  }
  const t = ctx.currentTime;
  humGain.gain.setTargetAtTime(muted ? 0 : level, t, 0.08);
  humOsc.frequency.setTargetAtTime(45 + Math.min(speed, 30) * 5, t, 0.08);
}

function noiseBurst(type, freq, dur, vol) {
  const t = ctx.currentTime;
  const n = ctx.createBufferSource();
  n.buffer = noise();
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(f).connect(g).connect(master);
  n.start(t);
  n.stop(t + dur + 0.02);
}

export function snap()   { if (ready()) { noiseBurst('highpass', 2500, 0.12, 0.5); tone('square', 300, 80, 0.08, 0.1); } }
export function splash(strength = 0.5) { if (ready() && budget()) noiseBurst('bandpass', 900, 0.35, 0.35 * Math.min(1, strength)); }
export function star()   { if (ready()) [880, 1175, 1568].forEach((f, i) => tone('sine', f, f, 0.12, 0.18, i * 0.07)); }
export function win()    { if (ready()) [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone('triangle', f, f, i === 5 ? 0.5 : 0.14, 0.22, i * 0.12)); }

// Continuous rocket roar. level 0 = silent.
let roarSrc = null, roarGain = null;
export function roar(level) {
  if (!ctx) return;
  if (!roarSrc) {
    roarSrc = ctx.createBufferSource();
    roarSrc.buffer = noise();
    roarSrc.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    roarGain = ctx.createGain();
    roarGain.gain.value = 0;
    roarSrc.connect(f).connect(roarGain).connect(master);
    roarSrc.start();
  }
  roarGain.gain.setTargetAtTime(muted ? 0 : level, ctx.currentTime, 0.08);
}

export function press() { if (ready()) { tone('square', 523, 523, 0.06, 0.12); tone('square', 784, 784, 0.1, 0.12, 0.06); } }

// Impact sound for what the things are made of. kind: knock | boing | rubber | metal | glass | sticky
export function hit(strength, size = 0.5, kind = 'knock') {
  if (!ready() || !budget()) return;
  const v = Math.min(1, strength);
  const base = 170 / Math.sqrt(Math.max(0.15, size));
  switch (kind) {
    case 'boing': tone('sine', base * 1.5, base * 3.5, 0.22, 0.35 * v); break;
    case 'rubber': tone('sine', base * 0.8, base * 1.6, 0.25, 0.4 * v); break;
    case 'metal':
      tone('triangle', base * 3, base * 2.9, 0.6, 0.25 * v);
      tone('sine', base * 4.2, base * 4.1, 0.45, 0.15 * v);
      noiseBurst('highpass', 3000, 0.05, 0.2 * v);
      break;
    case 'glass':
      tone('sine', 2200 + Math.random() * 800, 2100, 0.15, 0.2 * v);
      noiseBurst('highpass', 5000, 0.04, 0.15 * v);
      break;
    case 'sticky':
      noiseBurst('lowpass', 350, 0.2, 0.4 * v);
      tone('sine', 200, 110, 0.15, 0.2 * v);
      break;
    default: bump(strength, size, false);
  }
}

export function shatter() {
  if (!ready()) return;
  noiseBurst('highpass', 2500, 0.45, 0.5);
  for (let i = 0; i < 5; i++) tone('sine', 1800 + Math.random() * 2400, 1500, 0.12, 0.12, i * 0.04 + Math.random() * 0.03);
}
