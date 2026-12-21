# Architecture

Single-page web app. React 18 + TypeScript (strict) + Vite. No backend.

```
src/
  domain/       Shared data contracts (types.ts) + id helper. No logic.
  music/        Pure, deterministic music intelligence. No DOM, fully unit tested.
    dsp.ts          mono mix, anti-aliased resample, high-pass, waveform peaks
    yin.ts          YIN pitch detection -> PitchTrack (10 ms frames)
    segment.ts      PitchTrack -> MusicalNote[] (gate, octave repair, smoothing, splits)
    key.ts          Krumhansl-Schmuckler key estimate, scale snapping
    tempo.ts        tempo from onsets, TempoMap -> BeatMap (supports tempo changes)
    correction.ts   pitch-correct / rhythm-correct variants (non-destructive)
    midi.ts         Standard MIDI File writer (+ parser for tests)
    transcribe.ts   the full pipeline + friendly TranscriptionError
  audio/        Browser audio. Thin wrappers over Web Audio / MediaRecorder.
    context.ts      single shared AudioContext (the app's master clock), decoding
    recorder.ts     microphone capture (AGC/noise suppression off for accurate pitch)
    transport.ts    pure play/pause/seek clock maths, latency compensation (tested)
    player.ts       plays notes and/or audio buffer against the AudioContext clock
    synth.ts        5 oscillator-based instruments; offline render for WAV
    wav.ts          WAV encode/decode
    humSynth.ts     synthetic hum generator (test fixtures + "Try a sample hum")
  composition/  Pure note editing operations + undo/redo history
  rhythm/       beatTrack.ts: spectral-flux onsets, autocorrelation tempo, local tempo, DP beat tracker, downbeats, tempo segments
  exercise/     routines.ts (data: lanes + movements + safety spacing), choreography.ts (BeatMap -> RhythmMap with
                warm-up/work/rest/cool-down), session.ts (music prep + guide timing helpers)
  library/      IndexedDB persistence via `idb` (assets, blobs, compositions, settings)
  workers/      transcribe.worker.ts and beats.worker.ts keep heavy analysis off the main thread
  ui/           App shell, hash router, pages, components, design system (styles.css)
e2e/            Headless-Chrome smoke test of Workflow A (playwright-core + system Chrome)
```

Dependency direction: `ui -> (audio, library, composition, music) -> domain`. `music` and `composition` never import from `audio` or `ui`, so they run in workers, tests and (later) a server unchanged.

## Data model (src/domain/types.ts)
- **Timeline is in seconds.** `MusicalNote {pitch, start, duration, velocity, detectedPitch?}`. Beats are derived from a `TempoMap` (segments of constant BPM + time signature + offset), expanded to a `BeatMap` when needed. This is what the rhythm and exercise engines will consume.
- **Composition** holds `tracks` (editable), `variants` (read-only machine interpretations), `pitchTrack` (raw analysis), `sourceAssetId` (the untouched recording).
- **AudioAsset** metadata is stored apart from its Blob so listing the library is cheap.

## Timing
`AudioContext.currentTime` is authoritative. `transport.ts` converts it to song position for play/pause/seek, and subtracts `outputLatency + baseLatency` so visuals match what is heard. Animation frames only *read* the clock; they never advance it. The rhythm/exercise engines will reuse this.

## Transcription pipeline
1. Mix to mono, resample to 16 kHz (windowed-sinc low-pass), 50 Hz high-pass.
2. YIN, 512-sample window, 10 ms hop, 65 to 1600 Hz, parabolic interpolation.
3. Adaptive loudness gate (noise floor and peak relative), confidence >= 0.75.
4. Octave repair vs. ±250 ms median context; 5-frame median smoothing.
5. Split voiced runs on sustained pitch moves (> 0.6 semitone for 4 frames) and on loudness dips (repeated notes).
6. Note pitch = median of the middle 60 % of frames (skips scoops/glides); integer `pitch` + fractional `detectedPitch`.
7. Key (duration-weighted Krumhansl-Schmuckler) and tempo (grid search 60–180 BPM over onsets) drive the corrected variants.

## Exercise engine
A routine is data: lanes (any count, any meaning), movements (lanes they use, tap or hold, cue text, guide pose, `minIntervalSec`, intensity) and a rotation of movement blocks. `generateRhythmMap` walks the beat map with a stride chosen by intensity and doubled until the gap is safe at that tempo, never repeats a lane faster than the movement allows, leaves a recovery beat before both-sides moves, and rests between work blocks. `findSafetyViolations` checks any map independently. The session view only *shows* moves; there is no motion tracking yet.
