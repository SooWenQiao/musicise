import { describe, expect, it } from 'vitest';
import type { Difficulty } from '../domain/types';
import { beatMapFromTempo, constantTempoMap } from '../music/tempo';
import { DIFFICULTIES, findSafetyViolations, generateRhythmMap, safeStride } from './choreography';
import { ROUTINES, getRoutine } from './routines';

const beatsAt = (bpm: number, dur: number) => beatMapFromTempo(constantTempoMap(bpm), dur);

describe('choreography safety', () => {
  for (const routine of ROUTINES) {
    for (const difficulty of ['gentle', 'steady', 'energetic'] as Difficulty[]) {
      for (const bpm of [70, 100, 128, 175]) {
        it(`${routine.id} / ${difficulty} / ${bpm} BPM respects every limit`, () => {
          const map = generateRhythmMap({ routine, beats: beatsAt(bpm, 180), durationSec: 180, difficulty, seed: bpm });
          expect(map.events.length).toBeGreaterThan(10);
          expect(findSafetyViolations(map, routine)).toEqual([]);
        });
      }
    }
  }

  it('moves on every 2nd or 4th beat when the song is fast', () => {
    expect(safeStride(60 / 175, DIFFICULTIES.steady)).toBe(2);
    expect(safeStride(60 / 175, DIFFICULTIES.gentle)).toBe(4);
    expect(safeStride(60 / 100, DIFFICULTIES.steady)).toBe(1);
    const map = generateRhythmMap({ routine: getRoutine('seated-feet'), beats: beatsAt(175, 120), durationSec: 120, difficulty: 'steady' });
    const gaps = map.events.slice(1).map((e, i) => e.time - map.events[i].time);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual((60 / 175) * 2 - 1e-3);
  });

  it('includes warm-up, alternating work and rest, and cool-down', () => {
    const map = generateRhythmMap({ routine: getRoutine('cardio-intervals'), beats: beatsAt(120, 150), durationSec: 150, difficulty: 'steady' });
    const kinds = map.sections.map((s) => s.kind);
    expect(kinds[0]).toBe('warmup');
    expect(kinds.at(-1)).toBe('cooldown');
    expect(kinds.filter((k) => k === 'rest').length).toBeGreaterThanOrEqual(2);
    for (const rest of map.sections.filter((s) => s.kind === 'rest')) {
      expect(map.events.some((e) => e.time >= rest.start && e.time < rest.end)).toBe(false);
    }
    // sections tile the session without gaps
    map.sections.slice(1).forEach((s, i) => expect(s.start).toBeCloseTo(map.sections[i].end, 6));
  });

  it('keeps the warm-up sparser than the work', () => {
    const map = generateRhythmMap({ routine: getRoutine('seated-feet'), beats: beatsAt(100, 180), durationSec: 180, difficulty: 'steady' });
    const rate = (kind: string) => {
      const secs = map.sections.filter((s) => s.kind === kind);
      const time = secs.reduce((a, s) => a + s.end - s.start, 0);
      const n = map.events.filter((e) => secs.some((s) => e.time >= s.start && e.time < s.end)).length;
      return n / time;
    };
    expect(rate('warmup')).toBeLessThan(rate('work'));
  });

  it('never gives vigorous moves at gentle intensity', () => {
    const routine = getRoutine('cardio-intervals');
    const map = generateRhythmMap({ routine, beats: beatsAt(110, 200), durationSec: 200, difficulty: 'gentle' });
    expect(map.events.some((e) => e.movementId === 'squat' || e.movementId === 'jack')).toBe(false);
  });

  it('produces holds, both-side moves and both lanes', () => {
    const routine = getRoutine('seated-feet');
    const map = generateRhythmMap({ routine, beats: beatsAt(96, 240), durationSec: 240, difficulty: 'energetic', seed: 4 });
    expect(map.events.some((e) => e.duration > 0)).toBe(true);
    expect(map.events.some((e) => e.lanes.length === 2)).toBe(true);
    expect(new Set(map.events.flatMap((e) => e.lanes))).toEqual(new Set(['L', 'R']));
  });

  it('places every cue on a beat, including through tempo changes', () => {
    const tempo = { segments: [{ startSec: 0, bpm: 90 }, { startSec: 60, bpm: 140 }], timeSignature: { numerator: 4, denominator: 4 }, offsetSec: 0 };
    const beats = beatMapFromTempo(tempo, 120);
    const map = generateRhythmMap({ routine: getRoutine('hand-taps'), beats, durationSec: 120, difficulty: 'steady' });
    const set = new Set(beats.beats.map((b) => b.toFixed(3)));
    for (const e of map.events) expect(set.has(e.time.toFixed(3))).toBe(true);
    expect(findSafetyViolations(map, getRoutine('hand-taps'))).toEqual([]);
  });

  it('is deterministic for a seed', () => {
    const a = generateRhythmMap({ routine: ROUTINES[0], beats: beatsAt(100, 60), durationSec: 60, difficulty: 'steady', seed: 9 });
    const b = generateRhythmMap({ routine: ROUTINES[0], beats: beatsAt(100, 60), durationSec: 60, difficulty: 'steady', seed: 9 });
    expect(a).toEqual(b);
  });
});
