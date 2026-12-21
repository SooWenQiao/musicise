import type { BeatMap, Composition, ExerciseRoutine, GuidePose, InstrumentId, MusicalNote, RhythmEvent, RhythmMap, TempoMap } from '../domain/types';
import { beatMapFromTempo, constantTempoMap, bpmAt } from '../music/tempo';
import { melodyEnd } from '../composition/editing';

/** Music for a session, already laid out on the session timeline. */
export interface SessionMusic {
  title: string;
  durationSec: number;
  beats: BeatMap;
  bpm: number;
  /** Either synthesised notes (own compositions) ... */
  notes?: MusicalNote[];
  instrument?: InstrumentId;
  /** ... or an audio buffer (imported song), decoded by the caller. */
  bufferAssetId?: string;
}

/**
 * Own compositions are short ideas, so they are looped in whole bars up to the
 * requested session length. Beats come straight from the composition's tempo
 * map: no audio analysis needed.
 */
export function musicFromComposition(c: Composition, targetSec: number): SessionMusic {
  const notes = c.tracks[0]?.notes ?? [];
  const tempo = c.tempo;
  const beatSec = 60 / bpmAt(tempo, 0);
  const barSec = beatSec * tempo.timeSignature.numerator;
  // Loop starts on the first downbeat at or before the first note
  const firstNote = notes.length ? Math.min(...notes.map((n) => n.start)) : 0;
  let loopStart = tempo.offsetSec;
  while (loopStart > firstNote + 1e-6) loopStart -= barSec;
  while (loopStart + barSec <= firstNote + 1e-6) loopStart += barSec;
  const bars = Math.max(1, Math.ceil((melodyEnd(notes) - loopStart - 1e-6) / barSec));
  const loopLen = bars * barSec;
  const reps = Math.max(1, Math.ceil(targetSec / loopLen));
  const duration = reps * loopLen;
  const looped: MusicalNote[] = [];
  for (let r = 0; r < reps; r++) {
    for (const n of notes) {
      const start = n.start - loopStart + r * loopLen;
      if (start < 0 || start >= duration) continue;
      looped.push({ ...n, id: `${n.id}-${r}`, start, duration: Math.min(n.duration, duration - start) });
    }
  }
  const sessionTempo: TempoMap = { ...constantTempoMap(60 / beatSec, 0, tempo.timeSignature.numerator) };
  return {
    title: c.title,
    durationSec: duration,
    beats: beatMapFromTempo(sessionTempo, duration - 1e-6),
    bpm: Math.round(60 / beatSec),
    notes: looped,
    instrument: c.tracks[0]?.instrument ?? 'piano',
  };
}

/** A built-in groove (original, generated) so people can try exercise mode before making music. */
export function starterGroove(targetSec: number, bpm = 100): SessionMusic {
  const beat = 60 / bpm;
  const chords = [
    [48, 55, 60, 64],
    [45, 52, 57, 60],
    [41, 48, 53, 57],
    [43, 50, 55, 59],
  ];
  const barSec = beat * 4;
  const bars = Math.max(4, Math.ceil(targetSec / barSec / 4) * 4);
  const notes: MusicalNote[] = [];
  for (let b = 0; b < bars; b++) {
    const ch = chords[b % 4];
    const t0 = b * barSec;
    notes.push({ id: `bass${b}`, pitch: ch[0], start: t0, duration: beat * 1.5, velocity: 0.9 });
    notes.push({ id: `bass${b}b`, pitch: ch[0], start: t0 + beat * 2, duration: beat, velocity: 0.75 });
    const arp = [1, 2, 3, 2, 1, 2, 3, 2];
    arp.forEach((ix, k) => notes.push({ id: `a${b}-${k}`, pitch: ch[ix] + 12, start: t0 + k * (beat / 2), duration: beat / 2, velocity: k % 2 ? 0.5 : 0.7 }));
  }
  const duration = bars * barSec;
  return { title: 'Starter groove', durationSec: duration, beats: beatMapFromTempo(constantTempoMap(bpm), duration - 1e-6), bpm, notes, instrument: 'marimba' };
}

/** Cut an imported song's beat map to the chosen session length. */
export function musicFromImport(title: string, assetId: string, songSec: number, beats: BeatMap, bpm: number, targetSec: number): SessionMusic {
  const duration = Math.min(songSec, targetSec);
  return {
    title,
    durationSec: duration,
    beats: { beats: beats.beats.filter((b) => b < duration), downbeats: beats.downbeats.filter((b) => b < duration) },
    bpm,
    bufferAssetId: assetId,
  };
}

/* ------------------------- Session-time helpers ------------------------- */

const LEAD = 0.12; // seconds the guide starts moving before the cue
const TAP_RELEASE = 0.3;

/** How "up" each lane is right now (0..1). Drives the guide character. */
export function laneActivation(map: RhythmMap, pos: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of map.events) {
    if (e.time - LEAD > pos || e.time + e.duration + TAP_RELEASE < pos) continue;
    let v: number;
    if (pos < e.time) v = 1 - (e.time - pos) / LEAD;
    else if (pos <= e.time + e.duration) v = 1;
    else v = 1 - (pos - e.time - e.duration) / TAP_RELEASE;
    for (const l of e.lanes) out[l] = Math.max(out[l] ?? 0, Math.max(0, Math.min(1, v)));
  }
  return out;
}

/** The event whose movement the guide is demonstrating, or the next one coming. */
export function currentOrNextEvent(map: RhythmMap, pos: number): { event: RhythmEvent; active: boolean } | null {
  for (const e of map.events) {
    if (pos >= e.time - LEAD && pos <= e.time + e.duration + TAP_RELEASE) return { event: e, active: true };
    if (e.time > pos) return { event: e, active: false };
  }
  return null;
}

export function poseFor(routine: ExerciseRoutine, e: RhythmEvent | undefined): GuidePose {
  if (!e) return routine.movements[0].pose;
  return routine.movements.find((m) => m.id === e.movementId)?.pose ?? routine.movements[0].pose;
}

export function cuesPassed(map: RhythmMap, pos: number): number {
  let n = 0;
  for (const e of map.events) if (e.time <= pos) n++;
  return n;
}

export function sectionAt(map: RhythmMap, pos: number) {
  return map.sections.find((s) => pos >= s.start && pos < s.end) ?? map.sections[map.sections.length - 1];
}
