import type { KeyEstimate, MusicalNote, ScaleMode } from '../domain/types';
import { pitchClassName } from './pitchMath';

/** Krumhansl–Kessler key profiles. */
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export const SCALE_STEPS: Record<ScaleMode, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10], // natural minor
};

function correlate(a: number[], b: number[]): number {
  const ma = a.reduce((s, v) => s + v, 0) / a.length;
  const mb = b.reduce((s, v) => s + v, 0) / b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

/** Krumhansl–Schmuckler key finding, weighting pitch classes by note duration. */
export function estimateKey(notes: MusicalNote[]): KeyEstimate | undefined {
  if (notes.length < 3) return undefined;
  const hist = new Array(12).fill(0);
  for (const n of notes) hist[((n.pitch % 12) + 12) % 12] += n.duration;
  let best: KeyEstimate | undefined;
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const mode of ['major', 'minor'] as const) {
      const profile = mode === 'major' ? MAJOR_PROFILE : MINOR_PROFILE;
      const rotated = hist.map((_, i) => hist[(i + tonic) % 12]);
      const r = correlate(rotated, profile);
      if (!best || r > best.confidence) best = { tonic, mode, confidence: r };
    }
  }
  return best;
}

export function keyLabel(k: KeyEstimate): string {
  return `${pitchClassName(k.tonic)} ${k.mode}`;
}

export function isInScale(pitch: number, key: KeyEstimate): boolean {
  return SCALE_STEPS[key.mode].includes((((pitch - key.tonic) % 12) + 12) % 12);
}

/** Nearest MIDI pitch in the key's scale to a (fractional) pitch. */
export function snapToScale(pitch: number, key: KeyEstimate): number {
  const base = Math.floor(pitch) - 2;
  let best = Math.round(pitch);
  let bestDist = Infinity;
  for (let p = base; p <= base + 5; p++) {
    if (!isInScale(p, key)) continue;
    const d = Math.abs(p - pitch);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}
