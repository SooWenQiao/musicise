import { midiToHz } from '../music/pitchMath';

/**
 * Original synthetic "humming" fixtures. A hum is approximated by a harmonic
 * tone (strong fundamental, decaying overtones like a closed-mouth "mmm"),
 * with attack/release envelopes, optional vibrato, detuning and noise.
 * Deterministic: noise uses a seeded PRNG.
 */
export interface HumNote {
  /** MIDI pitch, may be fractional to simulate out-of-tune singing. */
  pitch: number;
  start: number;
  duration: number;
  amp?: number;
}

export interface HumOptions {
  sampleRate?: number;
  totalSec?: number;
  vibratoHz?: number;
  vibratoSemitones?: number;
  noise?: number;
  seed?: number;
  harmonics?: number[];
  /** Linear pitch glide (semitones) into each note over the first 60 ms. */
  scoopSemitones?: number;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function synthHum(notes: HumNote[], o: HumOptions = {}): Float32Array {
  const sr = o.sampleRate ?? 44100;
  const end = Math.max(0, ...notes.map((n) => n.start + n.duration));
  const total = o.totalSec ?? end + 0.3;
  const out = new Float32Array(Math.ceil(total * sr));
  const harmonics = o.harmonics ?? [1, 0.5, 0.3, 0.15, 0.08];
  for (const n of notes) {
    const s0 = Math.floor(n.start * sr);
    const len = Math.floor(n.duration * sr);
    const amp = n.amp ?? 0.3;
    let phase = 0;
    for (let i = 0; i < len && s0 + i < out.length; i++) {
      const t = i / sr;
      let p = n.pitch;
      if (o.vibratoHz) p += (o.vibratoSemitones ?? 0.3) * Math.sin(2 * Math.PI * o.vibratoHz * t);
      if (o.scoopSemitones && t < 0.06) p -= o.scoopSemitones * (1 - t / 0.06);
      phase += (2 * Math.PI * midiToHz(p)) / sr;
      const attack = Math.min(1, t / 0.02);
      const release = Math.min(1, (n.duration - t) / 0.03);
      const env = Math.max(0, Math.min(attack, release));
      let v = 0;
      for (let h = 0; h < harmonics.length; h++) v += harmonics[h] * Math.sin((h + 1) * phase);
      out[s0 + i] += amp * env * v / harmonics.reduce((a, b) => a + b, 0);
    }
  }
  if (o.noise) {
    const rnd = mulberry32(o.seed ?? 1);
    for (let i = 0; i < out.length; i++) out[i] += o.noise * (rnd() * 2 - 1);
  }
  return out;
}

/** A simple phrase: C D E F G (60 62 64 65 67), 0.4 s each with 0.1 s gaps. */
export function scalePhrase(start = 0.2, dur = 0.4, gap = 0.1, pitches = [60, 62, 64, 65, 67]): HumNote[] {
  return pitches.map((pitch, i) => ({ pitch, start: start + i * (dur + gap), duration: dur }));
}

/** "Twinkle"-style demo phrase in a free, slightly human performance, used by "Try a sample hum". */
export function demoHum(sampleRate = 44100): Float32Array {
  const beat = 0.42;
  const pitches = [60, 60, 67, 67, 69, 69, 67, 65, 65, 64, 64, 62, 62, 60];
  const lengths = [1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 2];
  const notes: HumNote[] = [];
  let t = 0.3;
  const rnd = mulberry32(42);
  pitches.forEach((p, i) => {
    const d = lengths[i] * beat;
    notes.push({ pitch: p + (rnd() - 0.5) * 0.5, start: t + (rnd() - 0.5) * 0.04, duration: d * 0.82, amp: 0.25 + rnd() * 0.1 });
    t += d;
  });
  return synthHum(notes, { sampleRate, vibratoHz: 5, vibratoSemitones: 0.15, noise: 0.004, seed: 9, scoopSemitones: 0.6 });
}
