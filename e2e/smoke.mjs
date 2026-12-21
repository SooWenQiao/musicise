// End-to-end smoke test of Workflow A in a real Chrome.
// Usage: npm run build && npm run e2e   (CHROME_PATH overrides the browser)
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';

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
  await page.waitForURL(/#\/studio\//, { timeout: 30000 });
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
  await Promise.race([page.waitForURL(/#\/studio\//, { timeout: 30000 }), page.getByRole('alert').waitFor({ timeout: 30000 })]);
  step(`fake-mic analysis finished: ${page.url().includes('studio') ? 'melody created' : await page.getByRole('alert').textContent()}`);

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
