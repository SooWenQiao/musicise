import { describe, expect, it } from 'vitest';
import { scalePhrase, synthHum } from '../test/fixtures';
import { detectPitch } from './yin';
import { segmentNotes } from './segment';
import { transcribe, TranscriptionError } from './transcribe';
import { hzToMidi, midiToHz, noteName } from './pitchMath';

const SR = 44100;

describe('pitch math', () => {
  it('converts between Hz and MIDI', () => {
    expect(hzToMidi(440)).toBeCloseTo(69, 6);
    expect(midiToHz(60)).toBeCloseTo(261.626, 2);
    expect(noteName(60)).toBe('C4');
    expect(noteName(69)).toBe('A4');
  });
});

describe('YIN pitch detection', () => {
  it.each([110, 220, 261.63, 440, 880])('detects a steady %s Hz hum within 10 cents', (hz) => {
    const midi = hzToMidi(hz);
    const audio = synthHum([{ pitch: midi, start: 0, duration: 1 }], { sampleRate: SR, totalSec: 1 });
    const track = detectPitch([audio], SR);
    const voiced = track.frames.filter((f) => f.f0 !== null && f.confidence > 0.8 && f.time > 0.1 && f.time < 0.9);
    expect(voiced.length).toBeGreaterThan(50);
    for (const f of voiced) expect(Math.abs(hzToMidi(f.f0!) - midi) * 100).toBeLessThan(10);
  });

  it('reports silence as unvoiced', () => {
    const track = detectPitch([new Float32Array(SR)], SR);
    expect(track.frames.every((f) => f.f0 === null)).toBe(true);
  });

  it('works at 48 kHz input', () => {
    const audio = synthHum([{ pitch: 64, start: 0, duration: 0.8 }], { sampleRate: 48000, totalSec: 0.8 });
    const track = detectPitch([audio], 48000);
    const mid = track.frames.filter((f) => f.time > 0.2 && f.time < 0.6);
    for (const f of mid) expect(hzToMidi(f.f0!)).toBeCloseTo(64, 1);
  });
});

function transcribeNotes(audio: Float32Array, sr = SR) {
  return segmentNotes(detectPitch([audio], sr));
}

describe('note segmentation', () => {
  it('transcribes a clean five-note phrase exactly', () => {
    const phrase = scalePhrase();
    const notes = transcribeNotes(synthHum(phrase));
    expect(notes.map((n) => n.pitch)).toEqual([60, 62, 64, 65, 67]);
    notes.forEach((n, i) => {
      expect(Math.abs(n.start - phrase[i].start)).toBeLessThan(0.04);
      expect(Math.abs(n.duration - phrase[i].duration)).toBeLessThan(0.06);
    });
  });

  it('separates legato notes with no gap between them', () => {
    const notes = transcribeNotes(synthHum(scalePhrase(0.2, 0.35, 0, [57, 60, 64, 60])));
    expect(notes.map((n) => n.pitch)).toEqual([57, 60, 64, 60]);
  });

  it('splits repeated notes on the same pitch ("da-da-da")', () => {
    const notes = transcribeNotes(synthHum(scalePhrase(0.2, 0.3, 0.06, [62, 62, 62])));
    expect(notes.map((n) => n.pitch)).toEqual([62, 62, 62]);
  });

  it('ignores vibrato and does not create extra notes', () => {
    const audio = synthHum(scalePhrase(0.2, 0.7, 0.1, [60, 64, 67]), { vibratoHz: 5.5, vibratoSemitones: 0.4 });
    expect(transcribeNotes(audio).map((n) => n.pitch)).toEqual([60, 64, 67]);
  });

  it('ignores the pitch scoop at the start of each note', () => {
    const audio = synthHum(scalePhrase(0.2, 0.45, 0.1, [62, 65, 69]), { scoopSemitones: 1.5 });
    expect(transcribeNotes(audio).map((n) => n.pitch)).toEqual([62, 65, 69]);
  });

  it('keeps the out-of-tune pitch the user actually hummed in detectedPitch', () => {
    const notes = transcribeNotes(synthHum([{ pitch: 60.38, start: 0.2, duration: 0.6 }]));
    expect(notes).toHaveLength(1);
    expect(notes[0].pitch).toBe(60);
    expect(notes[0].detectedPitch!).toBeCloseTo(60.38, 1);
  });

  it('survives moderate background noise', () => {
    const audio = synthHum(scalePhrase(), { noise: 0.02, seed: 7 });
    expect(transcribeNotes(audio).map((n) => n.pitch)).toEqual([60, 62, 64, 65, 67]);
  });

  it('handles a quiet recording via the adaptive gate', () => {
    const audio = synthHum(scalePhrase().map((n) => ({ ...n, amp: 0.02 })));
    expect(transcribeNotes(audio).map((n) => n.pitch)).toEqual([60, 62, 64, 65, 67]);
  });

  it('handles a low male hum and a high whistle', () => {
    expect(transcribeNotes(synthHum(scalePhrase(0.2, 0.4, 0.1, [43, 45, 47]))).map((n) => n.pitch)).toEqual([43, 45, 47]);
    const whistle = synthHum(scalePhrase(0.2, 0.3, 0.08, [84, 86, 88]), { harmonics: [1] });
    expect(transcribeNotes(whistle).map((n) => n.pitch)).toEqual([84, 86, 88]);
  });

  it('repairs a brief octave error (sub-harmonic dropout) inside a note', () => {
    // Splice a 60 ms one-octave-down glitch into a held note
    const a = synthHum([{ pitch: 64, start: 0.2, duration: 1.0 }]);
    const glitch = synthHum([{ pitch: 52, start: 0, duration: 0.06 }], { totalSec: 0.06 });
    const at = Math.floor(0.6 * SR);
    for (let i = 0; i < glitch.length; i++) a[at + i] = glitch[i];
    const notes = transcribeNotes(a);
    expect(notes.map((n) => n.pitch)).toEqual([64]);
  });
});

describe('transcribe pipeline', () => {
  it('produces all four melody variants and never alters the detected one', () => {
    const audio = synthHum(scalePhrase(0.2, 0.4, 0.1, [60, 62.45, 64, 65, 67]));
    const r = transcribe({ channels: [audio], sampleRate: SR });
    expect(r.variants.map((v) => v.kind)).toEqual(['detected', 'pitch-corrected', 'rhythm-corrected', 'pitch-and-rhythm-corrected']);
    const detected = r.variants[0].notes;
    expect(detected.length).toBe(5);
    expect(r.key).toBeDefined();
    // pitch-corrected keeps timing identical
    r.variants[1].notes.forEach((n, i) => expect(n.start).toBe(detected[i].start));
  });

  it('estimates a steady tempo from a rhythmic hum', () => {
    const bpm = 120;
    const beat = 60 / bpm;
    const notes = [60, 62, 64, 62, 60, 64, 67, 67].map((pitch, i) => ({ pitch, start: 0.25 + i * beat, duration: beat * 0.8 }));
    const r = transcribe({ channels: [synthHum(notes)], sampleRate: SR });
    const est = r.tempo.segments[0].bpm;
    const ok = [60, 120, 240].some((b) => Math.abs(est - b) / b < 0.04);
    expect(ok).toBe(true);
    // rhythm-corrected onsets sit on the grid
    const step = 60 / est / 2;
    for (const n of r.variants[2].notes) {
      const k = (n.start - r.tempo.offsetSec) / step;
      expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-3);
    }
  });

  it.each([
    ['empty', new Float32Array(0)],
    ['too-short', synthHum([{ pitch: 60, start: 0, duration: 0.1 }], { totalSec: 0.1 })],
    ['silent', new Float32Array(SR * 2)],
  ] as const)('rejects %s recordings with a friendly error', (code, audio) => {
    try {
      transcribe({ channels: [audio], sampleRate: SR });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(TranscriptionError);
      expect((e as TranscriptionError).code).toBe(code);
    }
  });

  it('rejects pure noise as having no melody', () => {
    const audio = synthHum([], { totalSec: 2, noise: 0.2, seed: 3 });
    expect(() => transcribe({ channels: [audio], sampleRate: SR })).toThrow(TranscriptionError);
  });
});
