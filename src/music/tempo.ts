import type { BeatMap, TempoMap } from '../domain/types';

export interface TempoEstimate {
  bpm: number;
  /** Time of a beat (phase), seconds. */
  offsetSec: number;
  /** 0..1 fraction of onsets explained by the grid. */
  confidence: number;
}

/**
 * Estimates a constant tempo from note onset times by scoring candidate beat
 * grids (60–180 BPM) and choosing the best-fitting tempo and phase. A gentle
 * prior favours 80–130 BPM to reduce half/double-tempo confusion.
 *
 * Humming rarely has a steady tempo, so this is a "best grid" helper for the
 * rhythm-corrected variant, not a beat tracker for full songs (Phase 4).
 */
export function estimateTempoFromOnsets(onsets: number[], minBpm = 60, maxBpm = 180): TempoEstimate {
  if (onsets.length < 3) return { bpm: 100, offsetSec: onsets[0] ?? 0, confidence: 0 };
  const sigma = 0.035;
  let best: TempoEstimate & { score: number } = { bpm: 100, offsetSec: onsets[0], confidence: 0, score: -Infinity };
  for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.5) {
    const period = 60 / bpm;
    // Track grid positions at 8th-note resolution: onsets on off-beats are fine
    const step = period / 2;
    const phases = 24;
    for (let p = 0; p < phases; p++) {
      const offset = onsets[0] + (p / phases) * step - step / 2;
      let fit = 0;
      for (const t of onsets) {
        const k = Math.round((t - offset) / step);
        const err = t - (offset + k * step);
        fit += Math.exp(-(err * err) / (2 * sigma * sigma));
        // bonus when onset is on a full beat, not just an 8th
        if (k % 2 === 0) fit += 0.25 * Math.exp(-(err * err) / (2 * sigma * sigma));
      }
      const prior = Math.exp(-((Math.log2(bpm / 105)) ** 2) / (2 * 0.45 ** 2));
      const score = fit * (0.75 + 0.25 * prior) - step * 0.6; // slight penalty for coarse grids
      if (score > best.score) {
        // normalise offset to the first beat at or before the first onset
        let off = offset;
        while (off - period >= -1e-9) off -= period;
        while (off < 0) off += period;
        best = { bpm, offsetSec: off, confidence: fit / (onsets.length * 1.25), score };
      }
    }
  }
  return { bpm: best.bpm, offsetSec: round3(best.offsetSec), confidence: Math.min(1, best.confidence) };
}

export function constantTempoMap(bpm: number, offsetSec = 0, numerator = 4): TempoMap {
  return { segments: [{ startSec: 0, bpm }], timeSignature: { numerator, denominator: 4 }, offsetSec };
}

/** Seconds per beat at a given time. */
export function bpmAt(map: TempoMap, t: number): number {
  let bpm = map.segments[0]?.bpm ?? 120;
  for (const s of map.segments) if (s.startSec <= t) bpm = s.bpm;
  return bpm;
}

/** Expand a tempo map into explicit beat timestamps between 0 and durationSec. Supports tempo changes. */
export function beatMapFromTempo(map: TempoMap, durationSec: number): BeatMap {
  const beats: number[] = [];
  const downbeats: number[] = [];
  // walk backwards from the offset so beats before it exist too
  let t = map.offsetSec;
  while (t - 60 / bpmAt(map, t) >= 0) t -= 60 / bpmAt(map, t);
  const firstBeatIndex = Math.round((t - map.offsetSec) / (60 / bpmAt(map, t)));
  let idx = firstBeatIndex;
  const num = map.timeSignature.numerator;
  while (t <= durationSec + 1e-9) {
    beats.push(round3(t));
    if ((((idx % num) + num) % num) === 0) downbeats.push(round3(t));
    t += 60 / bpmAt(map, t);
    idx++;
  }
  return { beats, downbeats };
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}
