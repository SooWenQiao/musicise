# Progress

_Last updated: 2026-12-21_

## Current milestone
Workflow A (hum → melody) and Workflow B (music → guided exercise) both work end to end. Phase 4 rhythm *game* (scored input) not started.

## Working now (verified)
- Record (mic), import (any browser-decodable audio), or generate a sample hum; listen back with waveform.
- Transcription in a Web Worker: notes, key, tempo, 4 variants. Friendly errors for empty / short / silent / no-melody.
- Studio: piano roll with note names, beat grid and voice overlay; drag/resize/add/delete/transpose; multi-select; undo/redo; snap; zoom; 5 instruments; speed (BPM); hear instrument / voice / both; loop; seek via ruler; MIDI + WAV export; save with unsaved-changes guard.
- Library: songs and source recordings; listen, rename, re-analyse into a new song, delete (recordings in use are protected).

- Exercise: 3 routines built from one generic engine (seated feet L/R, table hand drumming palm/fingertips, standing cardio intervals). Music: built-in starter groove, your own songs (looped in whole bars, beats from their tempo map), or imported songs (beat-tracked in a worker, cached on the asset). Gentle/Steady/Energetic, 1/3/5 min. Falling cues on canvas driven by the audio clock, judgement line, holds, both-sides moves, warm-up / work / rest / cool-down, animated guide, BPM, progress, count-in, pause/resume, beat click, summary.

- Instant play: single-file build (`dist/index.html`), one-click "Try it now" and "1-minute desk workout" on Home, graceful behaviour in sandboxed embeds. A private Claude artifact of the build exists for the owner to try.

## Verification
- `npm test`: 99 unit tests pass (choreography safety across 3 routines × 3 intensities × 4 tempos, beat tracking at 82–150 BPM / tempo change / noise / downbeats, session looping and guide timing, pitch accuracy within 10 cents at 110–880 Hz, clean/legato/repeated notes, vibrato, scoops, detuning, noise, quiet input, low hum, whistle, octave glitch, tempo, corrections, editing + history, MIDI round-trip, WAV, transport clock, IndexedDB).
- `npm run e2e` (headless Chrome, re-run after exercise mode): sample hum → 14 of 14 notes detected → edit → play (clock advances) → save → appears in library; fake-mic recording is captured, decoded and rejected cleanly as "no clear melody".
- e2e also runs all three workouts, checks pause freezes the clock, reaches the summary, and beat-tracks an imported 120 BPM drum loop (detected 120).
- e2e also loads the single-file build inside a sandboxed iframe (no storage, no same-origin): sample hum → studio, mic explained, exercise runs.
- Not yet verified by a human: real humming through a real microphone, audio quality of the synth instruments, touch devices.

## Known limitations
- Monophonic only; fast passages or slides can merge notes.
- Tempo is one constant BPM per hum.
- Instruments are synthesised and sound simple.
- Exercise sessions schedule all audio up front (fine for ≤5 min; a lookahead scheduler is needed for long songs).
- Beat tracking is tuned on synthetic drums; real songs with weak percussion may get half/double tempo.
- Guide figures are simple vector drawings.
- Changing speed makes the voice overlay/playback no longer line up (warned in UI).

## Blockers
None. Code is pushed to github.com/SooWenQiao/musicise (`main`).

## Next action
1. Phase 4 Play mode: reuse RhythmMap + ExerciseStage with keyboard/touch input, judgement windows (latency-calibrated), combo and score.
2. Lookahead audio scheduler for long sessions; latency calibration screen in Settings.
3. Real-world hum test set from the owner's recordings (kept out of git) to tune transcription.
