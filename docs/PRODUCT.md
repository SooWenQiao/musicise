# Product: MVP scope

The full vision lives in [CLAUDE.md](../CLAUDE.md) §2–8. This file pins down what the MVP must do and how we know it works.

## Principles that shape every screen
- The user's original recording and the detected melody are never overwritten. Corrections are offered as alternatives.
- No music jargon required. Notes are coloured blocks; "key" and "BPM" appear only as small labels.
- Unfinished features are labelled "Soon" / "Not built yet". No button pretends to work.
- Local-first: data stays in the browser (IndexedDB).

## Workflow A: Humming to music (built)
| Step | Acceptance |
| --- | --- |
| Record or import | Mic recording with live level meter and 60 s cap; import any browser-decodable audio up to 10 min / 100 MB; friendly errors for denied mic, unreadable file, empty/silent/too-short audio |
| Analyse | Runs in a Web Worker; produces 4 versions: As hummed, In tune, On the beat, Polished |
| Display | Piano-roll with note names, beat grid, and the user's raw pitch curve overlaid |
| Edit | Move, lengthen, add, delete, transpose, multi-select, undo/redo, snap on/off, speed change |
| Play | 5 synthesised instruments; hear instrument, own voice, or both; loop selection; seekable playhead |
| Save | Saved to Library with its source recording; MIDI and WAV export |

## Workflow B: Music to movement (next)
Generic movement engine, not just feet. First routines: seated foot taps (two lanes, L/R), hand taps (heavy palm / light fingertip), and a light HIIT-style interval routine. Music from the Library (own compositions reuse their tempo map; imported songs need beat tracking). Safety: movement density capped by movement type, rest periods, intensity settings, no medical claims, no pretend motion tracking.
