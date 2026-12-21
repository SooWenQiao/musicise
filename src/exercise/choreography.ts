import type { BeatMap, Difficulty, ExerciseMovement, ExerciseRoutine, RhythmEvent, RhythmMap, SessionSection } from '../domain/types';
import { mulberry32 } from '../domain/random';
import { median } from '../music/pitchMath';

/**
 * Generates an exercise RhythmMap from a beat map. Movements are placed on
 * beats, but never more often than each movement's safe minimum interval,
 * with warm-up, cool-down and rest periods. Deterministic for a given seed.
 */
export interface DifficultySpec {
  label: string;
  description: string;
  /** Preferred beats between movements before safety limits are applied. */
  stride: number;
  /** Shortest allowed time between any two movement cues (seconds). */
  minGapSec: number;
  maxIntensity: 1 | 2 | 3;
  holdChance: number;
  togetherChance: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultySpec> = {
  gentle: { label: 'Gentle', description: 'Slow and light. Every other beat or slower.', stride: 2, minGapSec: 0.9, maxIntensity: 1, holdChance: 0.25, togetherChance: 0 },
  steady: { label: 'Steady', description: 'Moves on the beat when the song allows.', stride: 1, minGapSec: 0.5, maxIntensity: 2, holdChance: 0.2, togetherChance: 0.25 },
  energetic: { label: 'Energetic', description: 'Faster moves and more combinations.', stride: 1, minGapSec: 0.32, maxIntensity: 3, holdChance: 0.15, togetherChance: 0.35 },
};

export interface ChoreographyInput {
  routine: ExerciseRoutine;
  beats: BeatMap;
  durationSec: number;
  difficulty: Difficulty;
  seed?: number;
}

export function beatPeriod(beats: BeatMap): number {
  const d: number[] = [];
  for (let i = 1; i < beats.beats.length; i++) d.push(beats.beats[i] - beats.beats[i - 1]);
  return d.length ? median(d) : 0.6;
}

/** Beats to skip between cues: the preferred stride, doubled until it is safe at this tempo. */
export function safeStride(period: number, spec: DifficultySpec): number {
  let s = spec.stride;
  while (s * period < spec.minGapSec && s < 8) s *= 2;
  return s;
}

function snapToBeat(t: number, beats: number[]): number {
  let best = beats[0] ?? t;
  for (const b of beats) if (Math.abs(b - t) < Math.abs(best - t)) best = b;
  return best;
}

export function planSections(routine: ExerciseRoutine, beats: number[], durationSec: number): SessionSection[] {
  const end = beats.length ? Math.min(durationSec, beats[beats.length - 1] + 0.01) : durationSec;
  const start = beats[0] ?? 0;
  const total = end - start;
  const edge = Math.min(15, Math.max(4, total * 0.12));
  const sections: SessionSection[] = [];
  const warmEnd = snapToBeat(start + edge, beats);
  const coolStart = snapToBeat(end - edge, beats);
  sections.push({ kind: 'warmup', start, end: warmEnd, label: 'Warm-up' });
  let t = warmEnd;
  let block = 0;
  while (t < coolStart - 0.01) {
    let workEnd = snapToBeat(Math.min(t + routine.workSec, coolStart), beats);
    // Don't leave a tiny work block at the end: absorb it
    if (coolStart - workEnd < routine.restSec + 6) workEnd = coolStart;
    if (workEnd <= t) workEnd = coolStart;
    sections.push({ kind: 'work', start: t, end: workEnd, label: blockLabel(routine, block) });
    block++;
    t = workEnd;
    if (t >= coolStart - 0.01) break;
    const restEnd = snapToBeat(Math.min(t + routine.restSec, coolStart), beats);
    sections.push({ kind: 'rest', start: t, end: restEnd, label: 'Rest' });
    t = restEnd;
  }
  sections.push({ kind: 'cooldown', start: t, end, label: 'Cool-down' });
  return sections.filter((s) => s.end - s.start > 0.05);
}

function blockLabel(routine: ExerciseRoutine, block: number): string {
  const ids = routine.blocks[block % routine.blocks.length];
  const names = [...new Set(ids.map((id) => routine.movements.find((m) => m.id === id)?.name).filter(Boolean))];
  return names.join(' + ');
}

function movementsFor(routine: ExerciseRoutine, ids: string[], maxIntensity: number): ExerciseMovement[] {
  const all = ids.map((id) => routine.movements.find((m) => m.id === id)).filter((m): m is ExerciseMovement => !!m);
  const allowed = all.filter((m) => m.intensity <= maxIntensity);
  if (allowed.length) return allowed;
  // Nothing gentle enough in this block: fall back to the routine's lightest movements
  const min = Math.min(...routine.movements.map((m) => m.intensity));
  return routine.movements.filter((m) => m.intensity === min);
}

export function generateRhythmMap(input: ChoreographyInput): RhythmMap {
  const { routine, beats, durationSec, difficulty } = input;
  const spec = DIFFICULTIES[difficulty];
  const rnd = mulberry32(input.seed ?? 1);
  const period = beatPeriod(beats);
  const stride = safeStride(period, spec);
  const beatTimes = beats.beats.filter((b) => b <= durationSec);
  const downbeats = new Set(beats.downbeats);
  const sections = planSections(routine, beatTimes, durationSec);

  const events: RhythmEvent[] = [];
  const lastEnd = new Map<string, number>();
  let lastAny = -Infinity;
  let blockIdx = 0;
  let alt = 0;

  for (const sec of sections) {
    if (sec.kind === 'rest') continue;
    const easy = sec.kind !== 'work';
    const ids = easy ? routine.blocks[0] : routine.blocks[blockIdx++ % routine.blocks.length];
    const base = movementsFor(routine, ids, easy ? 1 : spec.maxIntensity);
    const lightTaps = base.filter((m) => m.kind === 'tap' && m.lanes.length === 1);
    const pool = easy && lightTaps.length ? lightTaps : base;
    const singles = pool.filter((m) => m.lanes.length === 1 && m.kind === 'tap');
    const holds = pool.filter((m) => m.kind === 'hold');
    const together = pool.filter((m) => m.lanes.length > 1 && m.kind === 'tap');
    const s = easy ? stride * 2 : stride;
    const inSec = beatTimes.filter((b) => b >= sec.start - 1e-6 && b < sec.end - 1e-6);

    // Decide up front which downbeats get a both-sides move, and leave the
    // slot before each one empty so both lanes have recovered in time.
    const slots: number[] = [];
    for (let k = 0; k < inSec.length; k += s) slots.push(inSec[k]);
    const wantTogether = slots.map((t) => !easy && together.length > 0 && downbeats.has(t) && rnd() < spec.togetherChance * 2);

    for (let i = 0; i < slots.length; i++) {
      const t = slots[i];
      if (wantTogether[i + 1]) continue;
      const candidates: ExerciseMovement[] = [];
      if (wantTogether[i]) candidates.push(pick(together, rnd));
      if (holds.length && rnd() < (easy ? 0 : spec.holdChance)) candidates.push(holds[alt % holds.length]);
      if (singles.length) candidates.push(singles[alt % singles.length], singles[(alt + 1) % singles.length]);
      if (!singles.length && !candidates.length && pool.length) candidates.push(pool[alt % pool.length]);

      for (const m of candidates) {
        const dur = m.kind === 'hold' ? (m.holdBeats ?? 2) * period : 0;
        if (t + dur > sec.end + 1e-6) continue;
        if (t - lastAny < spec.minGapSec - 1e-6) continue;
        const ok = m.lanes.every((l) => t - (lastEnd.get(l) ?? -Infinity) >= m.minIntervalSec - 1e-6);
        if (!ok) continue;
        events.push({ id: `e${events.length}`, time: r3(t), duration: r3(dur), lanes: m.lanes, movementId: m.id });
        for (const l of m.lanes) lastEnd.set(l, t + dur);
        lastAny = t + dur;
        if (m.lanes.length === 1) alt++;
        break;
      }
    }
  }
  return { routineId: routine.id, difficulty, bpm: Math.round((60 / period) * 10) / 10, durationSec, events, sections };
}

function pick<T>(arr: T[], rnd: () => number): T {
  return arr[Math.floor(rnd() * arr.length) % arr.length];
}

function r3(x: number) {
  return Math.round(x * 1000) / 1000;
}

/** Independent safety check used by tests (and available for custom maps later). */
export function findSafetyViolations(map: RhythmMap, routine: ExerciseRoutine): string[] {
  const out: string[] = [];
  const spec = DIFFICULTIES[map.difficulty];
  const lastEnd = new Map<string, number>();
  let lastAny = -Infinity;
  for (const e of [...map.events].sort((a, b) => a.time - b.time)) {
    const m = routine.movements.find((x) => x.id === e.movementId);
    if (!m) {
      out.push(`${e.id}: unknown movement`);
      continue;
    }
    if (m.intensity > spec.maxIntensity) {
      const min = Math.min(...routine.movements.map((x) => x.intensity));
      if (m.intensity > min) out.push(`${e.id}: ${m.id} too intense for ${map.difficulty}`);
    }
    if (e.time - lastAny < spec.minGapSec - 1e-3) out.push(`${e.id}: cues ${(e.time - lastAny).toFixed(2)}s apart`);
    for (const l of e.lanes) {
      const gap = e.time - (lastEnd.get(l) ?? -Infinity);
      if (gap < m.minIntervalSec - 1e-3) out.push(`${e.id}: lane ${l} repeated after ${gap.toFixed(2)}s`);
      lastEnd.set(l, e.time + e.duration);
    }
    lastAny = e.time + e.duration;
    const sec = map.sections.find((s) => e.time >= s.start - 1e-6 && e.time < s.end - 1e-6);
    if (sec?.kind === 'rest') out.push(`${e.id}: movement during rest`);
  }
  return out;
}
