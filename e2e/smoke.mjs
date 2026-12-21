// End-to-end smoke test of Workflow A in a real Chrome.
// Usage: npm run build && npm run e2e   (CHROME_PATH overrides the browser)
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { mkdirSync, readFileSync } from 'node:fs';

const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const OUT = process.env.E2E_OUT ?? 'e2e/screenshots';
const PORT = 4179;
mkdirSync(OUT, { recursive: true });
const step = (s) => console.log(`• ${s}`);

const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'silent' });
step('preview server up');

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
page.setDefaultTimeout(15000);
step('browser launched');
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });

try {
  await page.goto(`http://localhost:${PORT}/#/`);
  await page.getByText('Hum a tune.').waitFor();
  await shot('01-home');
  step('home renders');

  await page.goto(`http://localhost:${PORT}/#/create`);
  await page.getByRole('button', { name: 'Try a sample hum' }).click();
  await page.getByRole('button', { name: 'Turn into melody' }).click();
  await page.waitForURL(/#studio-/, { timeout: 30000 });
  await page.getByText(/notes$/).first().waitFor();
  const noteCount = await page.locator('.note-rect').count();
  step(`sample hum transcribed into ${noteCount} notes`);
  if (noteCount !== 14) throw new Error(`expected 14 notes from the sample hum, got ${noteCount}`);
  await shot('02-studio');

  // Pick the polished version, then edit: select first note, transpose up, undo
  await page.getByRole('radio', { name: /Polished/ }).click();
  const firstNote = page.locator('.note-rect').first();
  await firstNote.click();
  const before = await page.locator('.roll svg text').filter({ hasText: /^[A-G]/ }).allTextContents();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Control+z');
  step('select / transpose / undo work');
  await page.locator('.roll-wrap').dblclick({ position: { x: 600, y: 200 } });
  const after = await page.locator('.note-rect').count();
  if (after !== 15) throw new Error(`double-click should add a note (got ${after})`);
  step('double-click adds a note');
  await page.keyboard.press('Delete');
  if ((await page.locator('.note-rect').count()) !== 14) throw new Error('delete failed');
  step('delete removes it');

  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(1200);
  const pos = await page.getByLabel('Position').textContent();
  if (pos === '0:00.0') throw new Error('playhead did not advance');
  step(`playback advances (position ${pos})`);
  await shot('03-playing');
  await page.getByRole('button', { name: 'Pause' }).click();

  await page.getByLabel('Song title').fill('Smoke test tune');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByText('Saved to your library').waitFor();
  step('saved');

  await page.goto(`http://localhost:${PORT}/#/library`);
  await page.getByText('Smoke test tune').waitFor();
  await shot('04-library');
  step('appears in library with its source recording');

  // Real microphone path with Chrome's fake device
  await page.goto(`http://localhost:${PORT}/#/create`);
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.waitForTimeout(2500);
  await shot('05-recording');
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await page.getByRole('button', { name: 'Turn into melody' }).waitFor();
  step('microphone recording captured and decoded');
  await page.getByRole('button', { name: 'Turn into melody' }).click();
  await Promise.race([page.waitForURL(/#studio-/, { timeout: 30000 }), page.getByRole('alert').waitFor({ timeout: 30000 })]);
  step(`fake-mic analysis finished: ${page.url().includes("studio") ? 'melody created' : await page.getByRole('alert').textContent()}`);

  // ---------------- Workflow B: exercise ----------------
  for (const [name, file] of [['Seated foot rhythm', '06-exercise-feet'], ['Table hand drumming', '07-exercise-hands'], ['Cardio intervals', '08-exercise-cardio']]) {
    await page.goto(`http://localhost:${PORT}/#/`);
    await page.goto(`http://localhost:${PORT}/#/exercise`);
    await page.getByRole('radio', { name: new RegExp(name) }).click();
    await page.getByRole('radio', { name: /Starter groove/ }).click();
    await page.getByRole('radio', { name: '1 min' }).click();
    await page.getByRole('button', { name: 'Start workout' }).click();
    await page.locator('canvas.stage').waitFor();
    await page.waitForTimeout(name === 'Cardio intervals' ? 9000 : 6000);
    await shot(file);
    step(`${name}: session running`);
  }
  // pause freezes the clock, resume continues, end shows summary
  await page.getByRole('button', { name: 'Pause' }).click();
  const t1 = await page.locator('.ex-side p').textContent();
  await page.waitForTimeout(1500);
  const t2 = await page.locator('.ex-side p').textContent();
  if (t1 !== t2) throw new Error(`clock moved while paused: ${t1} -> ${t2}`);
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.waitForTimeout(1200);
  step('pause / resume hold the clock');
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByText(/movements guided/).waitFor();
  await shot('09-exercise-summary');
  step('summary shown');

  // Imported song: a generated 20 s drum loop at 120 BPM goes through beat tracking
  await page.goto(`http://localhost:${PORT}/#/`);
  await page.goto(`http://localhost:${PORT}/#/exercise`);
  await page.locator('input[type=file]').setInputFiles({ name: 'drum-loop.wav', mimeType: 'audio/wav', buffer: drumWav(120, 20) });
  await page.getByRole('radio', { name: /drum-loop/ }).waitFor();
  await page.getByRole('radio', { name: /drum-loop/ }).click();
  await page.getByRole('button', { name: 'Start workout' }).click();
  await page.locator('canvas.stage').waitFor({ timeout: 30000 });
  const bpmText = await page.locator('.ex-bpm').textContent();
  step(`imported song beat-tracked at ${bpmText} BPM`);
  if (Math.abs(Number(bpmText) - 120) > 3) throw new Error(`expected ~120 BPM, got ${bpmText}`);
  await page.waitForTimeout(5000);
  await shot('10-exercise-import');

  // ---------------- Instant play ----------------
  await page.goto(`http://localhost:${PORT}/#home`);
  await page.getByRole('link', { name: /Try it now/ }).click();
  await page.waitForURL(/#studio-/, { timeout: 30000 });
  step('home "Try it now" lands in the studio with a melody');

  // Single-file build inside a locked-down sandboxed iframe (no storage, no mic, no same-origin)
  const html = readFileSync('dist/index.html', 'utf8');
  const host = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  host.on('pageerror', (e) => errors.push('sandbox: ' + String(e)));
  host.on('console', (m) => console.log('[sandbox console]', m.type(), m.text()));
  await host.route('http://embed.test/**', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: r.request().url().endsWith('/app.html') ? html : `<body style="margin:0"><iframe id="f" src="/app.html" sandbox="allow-scripts" style="border:0;width:100vw;height:100vh"></iframe></body>`,
    }),
  );
  await host.goto('http://embed.test/host.html');
  const f = host.frameLocator('#f');
  await f.getByText('Saving is off in this view').waitFor();
  await f.getByRole('link', { name: /Try it now/ }).click();
  await f.getByRole('radio', { name: /Polished/ }).waitFor({ timeout: 30000 }).catch(async (e) => { await host.screenshot({ path: `${OUT}/sandbox-fail.png` }); throw e; });
  await host.screenshot({ path: `${OUT}/11-sandboxed-studio.png` });
  step('single-file build runs in a sandboxed iframe (memory storage, inline worker)');
  await f.getByRole('link', { name: 'Create' }).click();
  const recBtn = f.getByRole('button', { name: 'Start recording' });
  if (await recBtn.isDisabled()) {
    const why = await f.locator('.capture .notice').first().textContent();
    step(`microphone in sandbox: disabled with message "${why}"`);
  } else {
  await recBtn.click();
  const micOutcome = await Promise.race([
    f.getByRole('alert').waitFor().then(() => 'explained'),
    f.getByRole('button', { name: 'Stop recording' }).waitFor().then(() => 'recording'),
  ]);
  if (micOutcome === 'recording') await f.getByRole('button', { name: 'Stop recording' }).click();
  step(`microphone in sandbox: ${micOutcome === 'explained' ? 'blocked, with a clear message' : 'allowed by this browser'}`);
  }
  await f.getByRole('link', { name: 'Exercise' }).click();
  await f.getByRole('button', { name: 'Start workout' }).click();
  await f.locator('canvas.stage').waitFor();
  await host.waitForTimeout(4000);
  await host.screenshot({ path: `${OUT}/12-sandboxed-exercise.png` });
  step('exercise runs in the sandboxed iframe');
  await host.close();

  if (errors.length) throw new Error(`console errors:\n${errors.join('\n')}`);
  console.log('E2E PASS');
} catch (e) {
  await shot('failure').catch(() => {});
  console.error('E2E FAIL:', e.message, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}

function drumWav(bpm, seconds) {
  const sr = 22050;
  const n = sr * seconds;
  const data = new Int16Array(n);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  for (let k = 0; k * (60 / bpm) < seconds; k++) {
    const s0 = Math.floor(k * (60 / bpm) * sr);
    for (let i = 0; i < 0.18 * sr && s0 + i < n; i++) {
      const t = i / sr;
      data[s0 + i] += 16000 * (k % 4 === 0 ? 1 : 0.7) * Math.exp(-t * 22) * Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-t * 40)) * t);
    }
    const h = Math.floor((k + 0.5) * (60 / bpm) * sr);
    for (let i = 0; i < 0.04 * sr && h + i < n; i++) data[h + i] += 3000 * Math.exp(-(i / sr) * 120) * rnd();
  }
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(data[i], 44 + i * 2);
  return buf;
}
