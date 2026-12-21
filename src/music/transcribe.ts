import type { KeyEstimate, MelodyVariant, MusicalNote, PitchTrack, TempoMap } from '../domain/types';
import { pitchCorrect, rhythmCorrect } from './correction';
import { estimateKey } from './key';
import { segmentNotes } from './segment';
import { constantTempoMap, estimateTempoFromOnsets } from './tempo';
import { detectPitch } from './yin';
import { loudnessGate } from './segment';

export interface TranscriptionInput {
  channels: Float32Array[];
  sampleRate: number;
}

export interface TranscriptionResult {
  pitchTrack: PitchTrack;
  tempo: TempoMap;
  tempoConfidence: number;
  key?: KeyEstimate;
  variants: MelodyVariant[];
  /** Human-readable notes about recording quality, shown to the user. */
  warnings: string[];
}

export class TranscriptionError extends Error {
  constructor(
    public readonly code: 'empty' | 'too-short' | 'silent' | 'no-melody',
    message: string,
  ) {
    super(message);
    this.name = 'TranscriptionError';
  }
}

/** Full humming → melody pipeline. Pure and synchronous; run it in a worker in the UI. */
export function transcribe(input: TranscriptionInput): TranscriptionResult {
  const length = input.channels[0]?.length ?? 0;
  if (length === 0) throw new TranscriptionError('empty', 'The recording is empty.');
  const durationSec = length / input.sampleRate;
  if (durationSec < 0.3) throw new TranscriptionError('too-short', 'The recording is too short. Try humming for at least a second.');

  let peak = 0;
  for (const ch of input.channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (peak < 0.003) throw new TranscriptionError('silent', "We couldn't hear anything. Check your microphone and try again a little louder.");

  const pitchTrack = detectPitch(input.channels, input.sampleRate);
  const detected = segmentNotes(pitchTrack);
  if (detected.length === 0) {
    throw new TranscriptionError('no-melody', "We heard sound but couldn't find a clear melody. Try humming closer to the microphone, one note at a time.");
  }

  const warnings: string[] = [];
  if (peak > 0.99) warnings.push('The recording was very loud and may have distorted. Moving back from the microphone can help.');
  const gate = loudnessGate(pitchTrack);
  const noisy = pitchTrack.frames.filter((f) => f.rms > gate * 0.5 && f.rms < gate).length / pitchTrack.frames.length;
  if (noisy > 0.35) warnings.push('There is quite a lot of background noise, so some notes may be missed.');

  const key = estimateKey(detected);
  const t = estimateTempoFromOnsets(detected.map((n) => n.start));
  const tempo = constantTempoMap(t.bpm, t.offsetSec);
  if (t.confidence < 0.5) warnings.push("Your rhythm was free-flowing, so the 'on the beat' version is a best guess.");

  const pc = pitchCorrect(detected, key);
  const variants: MelodyVariant[] = [
    { kind: 'detected', notes: detected },
    { kind: 'pitch-corrected', notes: pc },
    { kind: 'rhythm-corrected', notes: rhythmCorrect(detected, tempo) },
    { kind: 'pitch-and-rhythm-corrected', notes: rhythmCorrect(pc, tempo) },
  ];
  return { pitchTrack, tempo, tempoConfidence: t.confidence, key, variants, warnings };
}

export const VARIANT_LABELS: Record<MelodyVariant['kind'], { title: string; description: string }> = {
  detected: { title: 'As hummed', description: 'Exactly the notes and timing we heard.' },
  'pitch-corrected': { title: 'In tune', description: 'Notes nudged into the key your melody is in.' },
  'rhythm-corrected': { title: 'On the beat', description: 'Timing lined up to a steady beat.' },
  'pitch-and-rhythm-corrected': { title: 'Polished', description: 'In tune and on the beat.' },
};

export function cloneNotes(notes: MusicalNote[]): MusicalNote[] {
  return notes.map((n) => ({ ...n }));
}
