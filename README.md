# Musicise

Hum a melody, turn it into music, then play and move to it. To fill your waiting time with music and exercise.

Musicise is a local-first web app for people with no musical training. You record (or import) a hum, it detects the notes, and you can tidy them up in a beginner-friendly editor, hear them on a virtual instrument and save them to your library. Rhythm-game and exercise modes are next.

Everything runs in the browser. No account, no server, no paid APIs; recordings never leave the device.

## Try it instantly

`npm run build` produces **one self-contained file, `dist/index.html`** (~280 KB: app, styles and analysis workers all inlined). Open it in a browser, drop it on any static host (GitHub Pages, Netlify, S3, an intranet), or embed it in an `<iframe>`; no server or install needed. On Home, *Try it now* runs a sample hum straight into the studio, and *1-minute desk workout* starts a session in one click.

In locked-down embeds (sandboxed iframes) it degrades gracefully: songs are kept in memory for the session, the microphone may be unavailable (import or sample instead), and file export is hidden where downloads are refused.

## Develop

Requires Node 20+.

```bash
npm install
npm run dev        # http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm test` | Unit tests (Vitest, synthetic audio fixtures) |
| `npm run typecheck` | TypeScript, strict |
| `npm run build` | Single-file production build: `dist/index.html` |
| `npm run e2e` | Builds must exist first. Drives the real app in headless Chrome (`CHROME_PATH` to override) |

Microphone access needs `localhost` or HTTPS.

## Using it

1. **Create**: tap the big button and hum, import an audio file, or press *Try a sample hum*.
2. **Turn into melody**: notes are detected locally in a background worker.
3. **Studio**: pick a version (*As hummed*, *In tune*, *On the beat*, *Polished*), drag notes, change instrument and speed, compare against your own voice, undo/redo, export MIDI or WAV.
4. **Save**: songs and their original recordings appear in **Library**.

## Project docs

- [CLAUDE.md](CLAUDE.md): standing development instructions and full product vision
- [docs/PRODUCT.md](docs/PRODUCT.md): MVP scope and acceptance criteria
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): modules, data model, timing
- [docs/DECISIONS.md](docs/DECISIONS.md): decisions and assumptions
- [docs/ROADMAP.md](docs/ROADMAP.md): milestones
- [docs/PROGRESS.md](docs/PROGRESS.md): current status and next action
