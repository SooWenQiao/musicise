import type { KeyEstimate, MusicalNote, TempoMap } from '../domain/types';
import { snapToScale } from './key';
import { bpmAt } from './tempo';

/** All corrections are non-destructive: they return new notes and keep `detectedPitch`. */

export function pitchCorrect(notes: MusicalNote[], key: KeyEstimate | undefined): MusicalNote[] {
  if (!key) return notes.map((n) => ({ ...n }));
  return notes.map((n) => ({ ...n, pitch: snapToScale(n.detectedPitch ?? n.pitch, key) }));
}

/**
 * Snap note starts and ends to a beat grid. `subdivision` = grid steps per beat
 * (2 = eighth notes). Overlaps are resolved by trimming the earlier note; notes
 * that collapse onto the same slot keep the longer one.
 */
export function rhythmCorrect(notes: MusicalNote[], tempo: TempoMap, subdivision = 2): MusicalNote[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  const out: MusicalNote[] = [];
  for (const n of sorted) {
    const step = 60 / bpmAt(tempo, n.start) / subdivision;
    const snap = (t: number) => tempo.offsetSec + Math.round((t - tempo.offsetSec) / step) * step;
    const start = Math.max(0, snap(n.start));
    let end = snap(n.start + n.duration);
    if (end - start < step - 1e-9) end = start + step;
    const q: MusicalNote = { ...n, start: r3(start), duration: r3(end - start) };
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.start - q.start) < 1e-6) {
      if (q.duration > prev.duration) out[out.length - 1] = q;
      continue;
    }
    if (prev && prev.start + prev.duration > q.start) prev.duration = r3(q.start - prev.start);
    out.push(q);
  }
  return out;
}

function r3(x: number): number {
  return Math.round(x * 1000) / 1000;
}
