import { describe, expect, it } from 'vitest';
import type { Composition, RhythmMap } from '../domain/types';
import { constantTempoMap } from '../music/tempo';
import { currentOrNextEvent, cuesPassed, laneActivation, musicFromComposition, musicFromImport, starterGroove } from './session';

const comp: Composition = {
  id: 'c',
  title: 'Hum',
  createdAt: 0,
  updatedAt: 0,
  tempo: constantTempoMap(120, 0.25),
  tracks: [
    {
      id: 't',
      name: 'Melody',
      instrument: 'flute',
      volume: 1,
      notes: [
        { id: 'a', pitch: 60, start: 0.25, duration: 0.5, velocity: 0.8 },
        { id: 'b', pitch: 64, start: 1.25, duration: 1.4, velocity: 0.8 },
      ],
    },
  ],
  variants: [],
};

describe('session music', () => {
  it('loops a short composition in whole bars to fill the session', () => {
    const m = musicFromComposition(comp, 30);
    // melody spans 0.25..2.65 -> 2 bars of 2 s -> loop of 4 s, 8 reps = 32 s
    expect(m.durationSec).toBeCloseTo(32, 6);
    expect(m.notes!.length).toBe(16);
    expect(m.notes![0].start).toBeCloseTo(0, 6);
    expect(m.notes![2].start).toBeCloseTo(4, 6);
    expect(m.bpm).toBe(120);
    expect(m.beats.beats.length).toBe(64);
    expect(m.beats.beats[1]).toBeCloseTo(0.5, 6);
    expect(m.instrument).toBe('flute');
  });

  it('builds a starter groove at the requested tempo', () => {
    const g = starterGroove(60, 100);
    expect(g.durationSec).toBeGreaterThanOrEqual(60);
    expect(g.bpm).toBe(100);
    expect(g.beats.downbeats.length * 4).toBe(g.beats.beats.length);
  });

  it('trims imported songs to the session length', () => {
    const m = musicFromImport('Song', 'x', 200, { beats: [0, 0.5, 100, 150], downbeats: [0, 100] }, 120, 120);
    expect(m.durationSec).toBe(120);
    expect(m.beats.beats).toEqual([0, 0.5, 100]);
  });
});

describe('guide timing', () => {
  const map: RhythmMap = {
    routineId: 'seated-feet',
    difficulty: 'steady',
    bpm: 120,
    durationSec: 10,
    sections: [{ kind: 'work', start: 0, end: 10, label: '' }],
    events: [
      { id: 'e0', time: 1, duration: 0, lanes: ['L'], movementId: 'toe-L' },
      { id: 'e1', time: 2, duration: 1, lanes: ['R'], movementId: 'hold-R' },
    ],
  };

  it('raises a lane just before the cue and lowers it after', () => {
    expect(laneActivation(map, 0.5).L ?? 0).toBe(0);
    expect(laneActivation(map, 0.94).L).toBeCloseTo(0.5, 1);
    expect(laneActivation(map, 1).L).toBe(1);
    expect(laneActivation(map, 1.15).L).toBeCloseTo(0.5, 1);
    expect(laneActivation(map, 2.5).R).toBe(1); // holding
    expect(laneActivation(map, 3.4).R ?? 0).toBe(0);
  });

  it('reports the current or upcoming movement and cue count', () => {
    expect(currentOrNextEvent(map, 0)).toMatchObject({ event: { id: 'e0' }, active: false });
    expect(currentOrNextEvent(map, 2.5)).toMatchObject({ event: { id: 'e1' }, active: true });
    expect(currentOrNextEvent(map, 9)).toBeNull();
    expect(cuesPassed(map, 2.5)).toBe(2);
  });
});
