import type { MusicalNote, PitchTrack } from '../domain/types';
import { newId } from '../domain/id';
import { hzToMidi, median } from './pitchMath';

/**
 * Turns a frame-level pitch track into discrete notes.
 *
 * Designed for imperfect humming:
 *  - adaptive loudness gate (works with quiet or noisy recordings)
 *  - octave-jump repair against the local pitch context
 *  - median smoothing so vibrato / wobble does not create extra notes
 *  - splits on stable pitch changes AND on loudness dips ("da-da-da" on one pitch)
 */
export interface SegmentOptions {
  minConfidence: number;
  /** Absolute minimum RMS treated as sound. */
  minRms: number;
  /** A pitch must move by this many semitones (and stay there) to start a new note. */
  splitSemitones: number;
  /** Frames the new pitch must persist for. */
  stableFrames: number;
  /** Unvoiced frames tolerated inside a note (dropouts). */
  maxGapFrames: number;
  /** Ratio of a loudness dip to the surrounding peaks that counts as a re-articulation. */
  dipRatio: number;
  minNoteSec: number;
}

export const DEFAULT_SEGMENT: SegmentOptions = {
  minConfidence: 0.75,
  minRms: 0.003,
  splitSemitones: 0.6,
  stableFrames: 4,
  maxGapFrames: 3,
  dipRatio: 0.55,
  minNoteSec: 0.07,
};

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))];
}

/** Loudness threshold that adapts to the recording's noise floor and peak level. */
export function loudnessGate(track: PitchTrack, minRms = DEFAULT_SEGMENT.minRms): number {
  const levels = track.frames.map((f) => f.rms);
  const floor = percentile(levels, 0.1);
  const peak = percentile(levels, 0.95);
  return Math.max(minRms, floor * 2.5, peak * 0.08);
}

export function segmentNotes(track: PitchTrack, opts: Partial<SegmentOptions> = {}): MusicalNote[] {
  const o = { ...DEFAULT_SEGMENT, ...opts };
  const frames = track.frames;
  const n = frames.length;
  if (n === 0) return [];
  const gate = loudnessGate(track, o.minRms);

  // 1. Voicing + raw MIDI pitch per frame
  const midi: (number | null)[] = frames.map((f) =>
    f.f0 !== null && f.confidence >= o.minConfidence && f.rms >= gate ? hzToMidi(f.f0) : null,
  );

  // 2. Octave-error repair: compare each frame with the median of its neighbourhood
  const ctx = 25;
  const repaired = midi.slice();
  for (let i = 0; i < n; i++) {
    const m = midi[i];
    if (m === null) continue;
    const neigh: number[] = [];
    for (let j = Math.max(0, i - ctx); j <= Math.min(n - 1, i + ctx); j++) {
      const v = midi[j];
      if (v !== null && j !== i) neigh.push(v);
    }
    if (neigh.length < 6) continue;
    const ref = median(neigh);
    const diff = m - ref;
    if (Math.abs(diff - 12) < 1.5) repaired[i] = m - 12;
    else if (Math.abs(diff + 12) < 1.5) repaired[i] = m + 12;
  }

  // 3. Median smoothing (5 frames) inside voiced regions
  const smooth = repaired.slice();
  for (let i = 0; i < n; i++) {
    if (repaired[i] === null) continue;
    const w: number[] = [];
    for (let j = i - 2; j <= i + 2; j++) {
      const v = repaired[j];
      if (j >= 0 && j < n && v !== null && v !== undefined) w.push(v);
    }
    smooth[i] = median(w);
  }

  // 4. Voiced runs, bridging short dropouts
  const runs: Array<[number, number]> = [];
  let runStart = -1;
  let lastVoiced = -1;
  for (let i = 0; i < n; i++) {
    if (smooth[i] !== null) {
      if (runStart < 0) runStart = i;
      else if (i - lastVoiced - 1 > o.maxGapFrames) {
        runs.push([runStart, lastVoiced]);
        runStart = i;
      }
      lastVoiced = i;
    }
  }
  if (runStart >= 0) runs.push([runStart, lastVoiced]);

  // 5. Split runs into notes
  const pieces: Array<[number, number]> = [];
  for (const [rs, re] of runs) {
    const cuts = new Set<number>();
    // 5a. Pitch-change splits
    let noteFrames: number[] = [];
    for (let i = rs; i <= re; i++) {
      const v = smooth[i];
      if (v === null) continue;
      if (noteFrames.length >= o.stableFrames) {
        const ref = median(noteFrames);
        if (Math.abs(v - ref) > o.splitSemitones) {
          // Require the departure to be sustained, not a wobble
          let sustained = true;
          let seen = 0;
          for (let j = i + 1; j <= re && seen < o.stableFrames - 1; j++) {
            const w = smooth[j];
            if (w === null) continue;
            seen++;
            if (Math.abs(w - ref) <= o.splitSemitones || Math.sign(w - ref) !== Math.sign(v - ref)) {
              sustained = false;
              break;
            }
          }
          if (sustained && seen >= o.stableFrames - 1) {
            cuts.add(i);
            noteFrames = [];
          }
        }
      }
      noteFrames.push(v);
    }
    // 5b. Loudness-dip splits (repeated notes on the same pitch)
    const look = 8;
    for (let i = rs + 2; i <= re - 2; i++) {
      const r = frames[i].rms;
      if (!(r <= frames[i - 1].rms && r <= frames[i + 1].rms)) continue;
      let before = 0;
      let after = 0;
      for (let j = Math.max(rs, i - look); j < i; j++) before = Math.max(before, frames[j].rms);
      for (let j = i + 1; j <= Math.min(re, i + look); j++) after = Math.max(after, frames[j].rms);
      if (r < o.dipRatio * Math.min(before, after)) {
        let near = false;
        for (const c of cuts) if (Math.abs(c - i) < 4) near = true;
        if (!near) cuts.add(i);
      }
    }
    const sorted = [...cuts].sort((a, b) => a - b);
    let s = rs;
    for (const c of sorted) {
      if (c > s) pieces.push([s, c - 1]);
      s = c;
    }
    pieces.push([s, re]);
  }

  // 6. Build notes
  const hop = track.hopSec;
  const levels = frames.map((f) => f.rms);
  const loud = Math.max(1e-6, percentile(levels, 0.98));
  const notes: MusicalNote[] = [];
  for (const [ps, pe] of pieces) {
    const voiced: number[] = [];
    let energy = 0;
    for (let i = ps; i <= pe; i++) {
      const v = smooth[i];
      if (v !== null) voiced.push(v);
      energy += frames[i].rms;
    }
    if (voiced.length === 0) continue;
    const start = frames[ps].time - hop / 2;
    const end = frames[pe].time + hop / 2;
    const duration = end - start;
    if (duration < o.minNoteSec) continue;
    // Ignore attack / release glides when estimating the sung pitch
    const trim = Math.floor(voiced.length * 0.2);
    const core = voiced.length > 5 ? voiced.slice(trim, voiced.length - trim) : voiced;
    const detected = median(core);
    const meanRms = energy / (pe - ps + 1);
    notes.push({
      id: newId(),
      pitch: Math.round(detected),
      detectedPitch: Math.round(detected * 100) / 100,
      start: Math.max(0, round3(start)),
      duration: round3(duration),
      velocity: Math.round(Math.min(1, 0.45 + 0.55 * (meanRms / loud)) * 100) / 100,
    });
  }
  return notes;
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}
