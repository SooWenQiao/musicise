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
  /** Cached beat analysis (imported songs), so it runs once per file. */
  beatAnalysis?: { bpm: number; beats: BeatMap; tempo: TempoMap; confidence: number };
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

/* ---------------- Rhythm + exercise (Phase 4/5) ---------------- */

/** A vertical lane in a rhythm or exercise session (e.g. left foot, palm, fingertips). */
export interface LaneDef {
  id: string;
  label: string;
  /** One or two characters shown on the lane's hit zone. */
  short: string;
  color: string;
}

export type BodyPart = 'feet' | 'hands' | 'full-body';

/** A movement the guide can ask for. Generic so the same engine drives feet, hands, HIIT, etc. */
export interface ExerciseMovement {
  id: string;
  name: string;
  /** Lanes this movement occupies. Two lanes = both sides at once. */
  lanes: string[];
  kind: 'tap' | 'hold';
  /** Hold length in beats (hold movements only). */
  holdBeats?: number;
  /** Short instruction shown as the note arrives. */
  cue: string;
  /** Shown when a hold ends. */
  releaseCue?: string;
  /**
   * Safety: minimum seconds between two repetitions on the same lane. The
   * generator skips beats rather than violate this, so fast songs get
   * movements on every 2nd or 4th beat automatically.
   */
  minIntervalSec: number;
  /** 1 = light, 3 = vigorous. Filters movements by chosen intensity. */
  intensity: 1 | 2 | 3;
  /** Pose the guide character should show. */
  pose: GuidePose;
}

export type GuidePose =
  | 'toe-raise'
  | 'heel-raise'
  | 'foot-tap'
  | 'palm-tap'
  | 'finger-tap'
  | 'knee-lift'
  | 'squat'
  | 'punch'
  | 'jack';

export interface ExerciseRoutine {
  id: string;
  name: string;
  tagline: string;
  bodyPart: BodyPart;
  posture: 'seated' | 'standing' | 'desk';
  lanes: LaneDef[];
  movements: ExerciseMovement[];
  /** Work/rest structure. Rest periods have no movements. */
  workSec: number;
  restSec: number;
  /** Movement sets rotated per work block (ids of movements). */
  blocks: string[][];
}

export type Difficulty = 'gentle' | 'steady' | 'energetic';

export interface RhythmEvent {
  id: string;
  /** Seconds on the session timeline when the movement should happen. */
  time: number;
  /** 0 for taps; seconds for holds. */
  duration: number;
  lanes: string[];
  movementId: string;
}

export interface SessionSection {
  kind: 'warmup' | 'work' | 'rest' | 'cooldown';
  start: number;
  end: number;
  /** Movement names used in this section, for the "up next" display. */
  label: string;
}

export interface RhythmMap {
  routineId: string;
  difficulty: Difficulty;
  bpm: number;
  durationSec: number;
  events: RhythmEvent[];
  sections: SessionSection[];
}
