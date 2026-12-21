# Decisions and assumptions

Newest last. Each entry: decision, why, and what would make us revisit it.

**D-001 Web app, local-first, no backend.** Web Audio + MediaRecorder + IndexedDB cover recording, analysis, synthesis and storage in every modern browser at zero hosting cost. Revisit for cloud sync/accounts (Phase 8) or if mobile needs native audio latency.

**D-002 React + TypeScript + Vite + Vitest.** Mainstream, well documented, fast tests in Node for all pure modules. No UI component library: the custom design system is small and keeps the look consumer-grade.

**D-003 Seconds-based timeline with a separate TempoMap.** Humming is not on a grid and imported songs drift; storing seconds keeps the original faithful, and beat positions are derived. Quantisation is an explicit, reversible variant.

**D-004 Own YIN implementation instead of a library or ML model.** Compared: pitchy/pitchfinder (fine, but small wrappers over the same algorithms), CREPE/SPICE/Basic Pitch (more robust to noise but tens of MB of model weights and TF.js). YIN is ~100 lines, deterministic, testable, fast enough (~0.5 s per 30 s of audio in a worker). Revisit if real-world noisy hums transcribe poorly: Spotify's Basic Pitch (Apache-2.0) is the first candidate.

**D-005 Synthesised instruments, no samples.** Oscillator voices load instantly and have no licensing questions. They sound "nice demo", not "real piano". Revisit in Phase 7 with a small freely-licensed SoundFont/sampler.

**D-006 Four transcription variants, default "As hummed".** The spec forbids silently replacing the user's melody. The studio opens on the literal transcription and offers In tune / On the beat / Polished as one-click alternatives (undoable).

**D-007 Mic capture with AGC, noise suppression and echo cancellation off.** Voice-call processing smears pitch and pumps levels. Revisit if users in noisy places get poor results; could offer a toggle.

**D-008 Repo lives in `/mnt/project-files/musicise/`; development happens on the container's local disk** and is mirrored there (node_modules excluded) because the project folder is a network mount where npm installs are slow. No git remote yet; pushing needs the owner's approval.

**D-009 Hash router, no routing library.** Seven screens, static hosting friendly.

**D-010 Exercise engine is movement-generic.** Per the owner's references, exercises are not just seated feet: lanes map to body parts or tap types (left/right foot, palm/fingertips, HIIT moves). A movement definition carries its own safe minimum interval, so fast songs automatically use every 2nd or 4th beat.

**D-011 Ship as one self-contained HTML file.** The owner wants to try it instantly and drop it into any site, engine webview or video app, without `npm install`. `vite-plugin-singlefile` inlines JS/CSS, and workers are imported with `?worker&inline` (blob URLs) with a main-thread fallback. Storage falls back to memory, routing uses plain `#name` hashes plus in-app navigation, and `window.confirm` / `sessionStorage` are avoided because sandboxes block them. Revisit if the bundle grows past a few MB (then split assets and host normally).
