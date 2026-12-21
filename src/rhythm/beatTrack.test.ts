import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../domain/random';
import { fft, trackBeats } from './beatTrack';

const SR = 22050;

/** Original synthetic drum-machine fixture: kick on beats, hi-hat on 8ths, quiet pad. */
function drumTrack(beatTimes: number[], total: number, opts: { hats?: boolean; noise?: number; accentEvery?: number } = {}): Float32Array {
  const out = new Float32Array(Math.ceil(total * SR));
  const rnd = mulberry32(5);
  const kick = (t0: number, amp: number) => {
    const s = Math.floor(t0 * SR);
    for (let i = 0; i < 0.18 * SR && s + i < out.length; i++) {
      const t = i / SR;
      out[s + i] += amp * Math.exp(-t * 22) * Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-t * 40)) * t);
    }
  };
  const hat = (t0: number) => {
    const s = Math.floor(t0 * SR);
    for (let i = 0; i < 0.04 * SR && s + i < out.length; i++) out[s + i] += 0.12 * Math.exp(-(i / SR) * 120) * (rnd() * 2 - 1);
  };
  beatTimes.forEach((t, i) => {
    kick(t, opts.accentEvery && i % opts.accentEvery === 0 ? 0.9 : 0.6);
    if (opts.hats !== false) {
      hat(t);
      const next = beatTimes[i + 1];
      if (next) hat((t + next) / 2);
    }
  });
  for (let i = 0; i < out.length; i++) out[i] += 0.05 * Math.sin((2 * Math.PI * 220 * i) / SR) + (opts.noise ?? 0) * (rnd() * 2 - 1);
  return out;
}

function grid(bpm: number, start: number, end: number): number[] {
  const out: number[] = [];
  for (let t = start; t < end; t += 60 / bpm) out.push(t);
  return out;
}

function hitRate(detected: number[], truth: number[], tol = 0.05): number {
  const inner = truth.filter((t) => t > 2 && t < truth[truth.length - 1] - 1);
  const hits = inner.filter((t) => detected.some((d) => Math.abs(d - t) < tol));
  return hits.length / inner.length;
}

describe('FFT', () => {
  it('finds a pure tone in the right bin', () => {
    const n = 64;
    const re = new Float64Array(n).map((_, i) => Math.cos((2 * Math.PI * 5 * i) / n));
    const im = new Float64Array(n);
    fft(re, im);
    expect(Math.hypot(re[5], im[5])).toBeCloseTo(32, 6);
    expect(Math.hypot(re[6], im[6])).toBeCloseTo(0, 6);
  });
});

describe('beat tracking', () => {
  it.each([82, 100, 124, 150])('locks onto a steady %s BPM groove', (bpm) => {
    const truth = grid(bpm, 0.37, 30);
    const r = trackBeats([drumTrack(truth, 30, { accentEvery: 4 })], SR);
    expect(Math.abs(r.bpm - bpm) / bpm).toBeLessThan(0.03);
    expect(hitRate(r.beats.beats, truth)).toBeGreaterThan(0.9);
  });

  it('finds downbeats from accents', () => {
    const truth = grid(110, 0.5, 30);
    const r = trackBeats([drumTrack(truth, 30, { accentEvery: 4 })], SR);
    const truthDown = truth.filter((_, i) => i % 4 === 0);
    expect(hitRate(r.beats.downbeats, truthDown)).toBeGreaterThan(0.8);
  });

  it('follows a tempo change and reports two tempo segments', () => {
    const truth = [...grid(96, 0.3, 20)];
    const last = truth[truth.length - 1];
    truth.push(...grid(132, last + 60 / 132, 40));
    const r = trackBeats([drumTrack(truth, 40)], SR);
    expect(hitRate(r.beats.beats, truth)).toBeGreaterThan(0.85);
    const bpms = r.tempo.segments.map((s) => s.bpm);
    expect(bpms.some((b) => Math.abs(b - 96) < 4)).toBe(true);
    expect(bpms.some((b) => Math.abs(b - 132) < 5)).toBe(true);
  });

  it('copes with background noise', () => {
    const truth = grid(118, 0.2, 25);
    const r = trackBeats([drumTrack(truth, 25, { noise: 0.05 })], SR);
    expect(hitRate(r.beats.beats, truth)).toBeGreaterThan(0.85);
  });

  it('rejects silent and too-short audio', () => {
    expect(() => trackBeats([new Float32Array(SR * 5)], SR)).toThrow(/silent/);
    expect(() => trackBeats([new Float32Array(SR)], SR)).toThrow(/too short/);
  });
});
