/**
 * Shared data contracts used across every module (audio, music intelligence,
 * composition, library, and later rhythm + exercise).
 *
 * Timeline convention (see docs/DECISIONS.md, D-003): all musical events are
 * positioned in SECONDS on an absolute timeline. Beats are derived from a
 * TempoMap. This keeps humming transcriptions faithful (people do not hum on a
 * grid) and lets imported songs with variable tempo share the same model.
 */

export type Id = string;

/** MIDI note number (60 = middle C). */
export type MidiPitch = number;

export interface MusicalNote {
  id: Id;
  /** Integer MIDI pitch the note is played at. */
  pitch: MidiPitch;
  /** Start time in seconds on the composition timeline. */
  start: number;
  /** Duration in seconds. */
  duration: number;
  /** 0..1 */
  velocity: number;
  /**
   * Fractional MIDI pitch the transcriber actually heard (e.g. 61.37).
   * Kept so the user's original intonation is never lost.
   */
  detectedPitch?: number;
}

export interface TempoSegment {
  /** Seconds where this tempo starts. */
  startSec: number;
  bpm: number;
}

export interface TimeSignature {
  numerator: number;
  denominator: number;
}

export interface TempoMap {
  /** Sorted by startSec; first segment starts at 0. Constant tempo = 1 segment. */
  segments: TempoSegment[];
  timeSignature: TimeSignature;
  /** Seconds offset of beat 0 (first downbeat) relative to the timeline. */
  offsetSec: number;
}

export interface BeatMap {
  /** Beat timestamps in seconds. */
  beats: number[];
  /** Subset of beats that start a measure. */
  downbeats: number[];
}

export type ScaleMode = 'major' | 'minor';

export interface KeyEstimate {
  /** 0 = C, 1 = C#, ... 11 = B */
  tonic: number;
  mode: ScaleMode;
  /** Correlation score in -1..1; low values mean "unsure". */
  confidence: number;
}

export interface PitchFrame {
  /** Centre time of the analysis frame, seconds. */
  time: number;
  /** Fundamental frequency in Hz, or null when unvoiced/silent. */
  f0: number | null;
  /** 0..1 periodicity confidence (1 - YIN aperiodicity). */
  confidence: number;
  /** Root-mean-square level of the frame. */
  rms: number;
}

export interface PitchTrack {
  hopSec: number;
  frames: PitchFrame[];
}

export type MelodyVariantKind =
  | 'detected'
  | 'pitch-corrected'
  | 'rhythm-corrected'
  | 'pitch-and-rhythm-corrected';

/** An immutable machine interpretation of the source recording. */
export interface MelodyVariant {
  kind: MelodyVariantKind;
  notes: MusicalNote[];
}

export type InstrumentId = 'piano' | 'marimba' | 'flute' | 'synth' | 'strings';

export interface Track {
  id: Id;
  name: string;
  instrument: InstrumentId;
  notes: MusicalNote[];
  volume: number;
}

export type AudioAssetKind = 'recording' | 'import';

export interface AudioAsset {
  id: Id;
  name: string;
  kind: AudioAssetKind;
  mimeType: string;
  durationSec: number;
  createdAt: number;
  /** Size of the stored blob in bytes. */
  size: number;
}

export interface Composition {
  id: Id;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** The recording this composition came from, if any. Never modified. */
  sourceAssetId?: Id;
  tempo: TempoMap;
  key?: KeyEstimate;
  tracks: Track[];
  /** Read-only interpretations produced by transcription. */
  variants: MelodyVariant[];
  /** Pitch analysis of the source, kept for display / re-analysis. */
  pitchTrack?: PitchTrack;
}
