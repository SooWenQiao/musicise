import { describe, expect, it } from 'vitest';
import type { MusicalNote } from '../domain/types';
import { addNote, createHistory, deleteNotes, moveNote, pushHistory, redo, resizeNote, retime, transpose, undo, MIN_DURATION } from './editing';
import { pitchCorrect, rhythmCorrect } from '../music/correction';
import { constantTempoMap, beatMapFromTempo } from '../music/tempo';
import { estimateKey, snapToScale } from '../music/key';
import { notesToMidi, parseMidiNotes, vlq } from '../music/midi';
import { decodeWav, encodeWav, AudioFormatError } from '../audio/wav';

const n = (id: string, pitch: number, start: number, duration = 0.5): MusicalNote => ({ id, pitch, start, duration, velocity: 0.8 });

describe('note editing', () => {
  const base = [n('a', 60, 0), n('b', 62, 0.5), n('c', 64, 1)];

  it('adds, moves, resizes, deletes and transposes without mutating input', () => {
    const frozen = JSON.stringify(base);
    const { notes: added, id } = addNote(base, 67, 0.25, 0.2);
    expect(added).toHaveLength(4);
    expect(added[1].id).toBe(id); // sorted by start
    expect(moveNote(base, 'a', 2, 72).at(-1)).toMatchObject({ id: 'a', start: 2, pitch: 72 });
    expect(resizeNote(base, 'b', 0.01).find((x) => x.id === 'b')!.duration).toBe(MIN_DURATION);
    expect(deleteNotes(base, new Set(['b'])).map((x) => x.id)).toEqual(['a', 'c']);
    expect(transpose(base, null, 12).map((x) => x.pitch)).toEqual([72, 74, 76]);
    expect(moveNote(base, 'a', -1, 500)[0]).toMatchObject({ start: 0, pitch: 108 });
    expect(JSON.stringify(base)).toBe(frozen);
  });

  it('retimes notes for tempo changes', () => {
    expect(retime(base, 0.5).map((x) => [x.start, x.duration])).toEqual([[0, 0.25], [0.25, 0.25], [0.5, 0.25]]);
  });

  it('supports undo and redo', () => {
    let h = createHistory(base);
    h = pushHistory(h, transpose(h.present, null, 1));
    h = pushHistory(h, deleteNotes(h.present, new Set(['a'])));
    expect(h.present).toHaveLength(2);
    h = undo(h);
    expect(h.present.map((x) => x.pitch)).toEqual([61, 63, 65]);
    h = undo(h);
    expect(h.present).toBe(base);
    h = undo(h); // no-op at start
    expect(h.present).toBe(base);
    h = redo(redo(h));
    expect(h.present).toHaveLength(2);
    h = undo(h);
    h = pushHistory(h, base); // new edit clears redo
    expect(h.future).toHaveLength(0);
  });
});

describe('corrections', () => {
  it('snaps out-of-key notes to the scale, keeping the detected pitch', () => {
    const cMajor = { tonic: 0, mode: 'major' as const, confidence: 1 };
    expect(snapToScale(60.4, cMajor)).toBe(60);
    expect(snapToScale(61.6, cMajor)).toBe(62);
    const notes = [{ ...n('a', 61, 0), detectedPitch: 60.8 }];
    const out = pitchCorrect(notes, cMajor);
    expect(out[0].pitch).toBe(60);
    expect(out[0].detectedPitch).toBe(60.8);
  });

  it('estimates the key of a C major melody', () => {
    const melody = [60, 64, 67, 72, 67, 64, 62, 65, 69, 67, 60].map((p, i) => n(String(i), p, i * 0.5));
    const k = estimateKey(melody)!;
    expect(k.tonic).toBe(0);
    expect(k.mode).toBe('major');
  });

  it('quantises onsets and resolves overlaps', () => {
    const tempo = constantTempoMap(120); // 0.25 s per 8th note
    const out = rhythmCorrect([n('a', 60, 0.03, 0.4), n('b', 62, 0.27, 0.2), n('c', 64, 0.49, 0.6)], tempo);
    expect(out.map((x) => x.start)).toEqual([0, 0.25, 0.5]);
    expect(out[0].duration).toBe(0.25); // trimmed by the next note
    for (const x of out) expect(x.duration).toBeGreaterThan(0);
  });
});

describe('beat maps', () => {
  it('builds beats and downbeats from a constant tempo', () => {
    const bm = beatMapFromTempo(constantTempoMap(120, 0.1), 2.2);
    expect(bm.beats).toEqual([0.1, 0.6, 1.1, 1.6, 2.1]);
    expect(bm.downbeats).toEqual([0.1, 2.1]);
  });

  it('follows tempo changes', () => {
    const map = { segments: [{ startSec: 0, bpm: 120 }, { startSec: 1, bpm: 60 }], timeSignature: { numerator: 4, denominator: 4 }, offsetSec: 0 };
    expect(beatMapFromTempo(map, 3).beats).toEqual([0, 0.5, 1, 2, 3]);
  });
});

describe('MIDI export', () => {
  it('encodes variable-length quantities', () => {
    expect(vlq(0)).toEqual([0]);
    expect(vlq(127)).toEqual([0x7f]);
    expect(vlq(128)).toEqual([0x81, 0x00]);
    expect(vlq(0x3fff)).toEqual([0xff, 0x7f]);
  });

  it('round-trips notes, including repeated pitches', () => {
    const notes = [n('a', 60, 0, 0.5), n('b', 60, 0.5, 0.5), n('c', 67, 1, 1)];
    const bytes = notesToMidi(notes, constantTempoMap(120), { name: 'Test' });
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    const parsed = parseMidiNotes(bytes);
    expect(parsed.usPerQuarter).toBe(500000);
    expect(parsed.notes.map((x) => [x.pitch, x.startTick, x.endTick])).toEqual([
      [60, 0, 480],
      [60, 480, 960],
      [67, 960, 1920],
    ]);
  });
});

describe('WAV', () => {
  it('round-trips audio within 16-bit precision', () => {
    const a = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const { channels, sampleRate } = decodeWav(encodeWav([a], 22050));
    expect(sampleRate).toBe(22050);
    channels[0].forEach((v, i) => expect(v).toBeCloseTo(a[i], 3));
  });

  it('rejects invalid files', () => {
    expect(() => decodeWav(new Uint8Array([1, 2, 3]))).toThrow(AudioFormatError);
    expect(() => decodeWav(new TextEncoder().encode('RIFF....WAVEjunkjunkjunk'))).toThrow(AudioFormatError);
  });
});
