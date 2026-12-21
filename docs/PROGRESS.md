# Progress

_Last updated: 2026-12-21_

## Current milestone
Phases 0–3 baseline complete (Workflow A works end to end). Starting Phase 5/4: exercise mode.

## Working now (verified)
- Record (mic), import (any browser-decodable audio), or generate a sample hum; listen back with waveform.
- Transcription in a Web Worker: notes, key, tempo, 4 variants. Friendly errors for empty / short / silent / no-melody.
- Studio: piano roll with note names, beat grid and voice overlay; drag/resize/add/delete/transpose; multi-select; undo/redo; snap; zoom; 5 instruments; speed (BPM); hear instrument / voice / both; loop; seek via ruler; MIDI + WAV export; save with unsaved-changes guard.
- Library: songs and source recordings; listen, rename, re-analyse into a new song, delete (recordings in use are protected).

## Verification
- `npm test`: 42 unit tests pass (pitch accuracy within 10 cents at 110–880 Hz, clean/legato/repeated notes, vibrato, scoops, detuning, noise, quiet input, low hum, whistle, octave glitch, tempo, corrections, editing + history, MIDI round-trip, WAV, transport clock, IndexedDB).
- `npm run e2e` (headless Chrome): sample hum → 14 of 14 notes detected → edit → play (clock advances) → save → appears in library; fake-mic recording is captured, decoded and rejected cleanly as "no clear melody".
- Not yet verified by a human: real humming through a real microphone, audio quality of the synth instruments, touch devices.

## Known limitations
- Monophonic only; fast passages or slides can merge notes.
- Tempo is one constant BPM per hum.
- Instruments are synthesised and sound simple.
- Changing speed makes the voice overlay/playback no longer line up (warned in UI).

## Blockers
None. No remote repository yet (pushing needs the owner's approval).

## Next action
Exercise mode (Workflow B) for saved compositions: movement library, choreography generator with safety constraints, two-lane falling-note session synced to the audio clock.
