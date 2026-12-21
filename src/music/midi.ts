import type { MusicalNote, TempoMap } from '../domain/types';

/**
 * Standard MIDI File (format 0) writer. Notes are positioned in seconds, so
 * they are converted to ticks using a single tempo (the map's first segment);
 * timing stays exact because the tempo meta event matches the conversion.
 */
export function notesToMidi(notes: MusicalNote[], tempo: TempoMap, opts: { program?: number; name?: string } = {}): Uint8Array {
  const ppq = 480;
  const bpm = tempo.segments[0]?.bpm ?? 120;
  const ticksPerSec = (ppq * bpm) / 60;
  const usPerQuarter = Math.round(60_000_000 / bpm);

  type Ev = { tick: number; order: number; data: number[] };
  const events: Ev[] = [];
  if (opts.name) {
    const bytes = Array.from(new TextEncoder().encode(opts.name));
    events.push({ tick: 0, order: 0, data: [0xff, 0x03, ...vlq(bytes.length), ...bytes] });
  }
  events.push({ tick: 0, order: 0, data: [0xff, 0x51, 0x03, (usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff] });
  const ts = tempo.timeSignature;
  events.push({ tick: 0, order: 0, data: [0xff, 0x58, 0x04, ts.numerator, Math.log2(ts.denominator), 24, 8] });
  events.push({ tick: 0, order: 1, data: [0xc0, (opts.program ?? 0) & 0x7f] });
  for (const n of notes) {
    const on = Math.round(n.start * ticksPerSec);
    const off = Math.max(on + 1, Math.round((n.start + n.duration) * ticksPerSec));
    const pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity * 127)));
    // note-offs sort before note-ons at the same tick so repeated pitches retrigger
    events.push({ tick: on, order: 3, data: [0x90, pitch, vel] });
    events.push({ tick: off, order: 2, data: [0x80, pitch, 0] });
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const track: number[] = [];
  let last = 0;
  for (const e of events) {
    track.push(...vlq(e.tick - last), ...e.data);
    last = e.tick;
  }
  track.push(0x00, 0xff, 0x2f, 0x00);

  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (ppq >> 8) & 0xff, ppq & 0xff];
  const len = track.length;
  const trackHeader = [0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff];
  return new Uint8Array([...header, ...trackHeader, ...track]);
}

export function vlq(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

/** Minimal parser used by tests to verify exported files round-trip. */
export function parseMidiNotes(data: Uint8Array): { ppq: number; usPerQuarter: number; notes: Array<{ pitch: number; startTick: number; endTick: number; velocity: number }> } {
  const ppq = (data[12] << 8) | data[13];
  let i = 22; // after MThd(14) + MTrk header(8)
  let tick = 0;
  let usPerQuarter = 500000;
  let running = 0;
  const open = new Map<number, { startTick: number; velocity: number }[]>();
  const notes: Array<{ pitch: number; startTick: number; endTick: number; velocity: number }> = [];
  const readVlq = () => {
    let v = 0;
    let b: number;
    do {
      b = data[i++];
      v = (v << 7) | (b & 0x7f);
    } while (b & 0x80);
    return v;
  };
  while (i < data.length) {
    tick += readVlq();
    let status = data[i];
    if (status & 0x80) i++;
    else status = running;
    if (status === 0xff) {
      const type = data[i++];
      const len = readVlq();
      if (type === 0x51) usPerQuarter = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      i += len;
      if (type === 0x2f) break;
      continue;
    }
    running = status;
    const kind = status & 0xf0;
    if (kind === 0xc0 || kind === 0xd0) {
      i += 1;
      continue;
    }
    const a = data[i++];
    const b = data[i++];
    if (kind === 0x90 && b > 0) {
      const list = open.get(a) ?? [];
      list.push({ startTick: tick, velocity: b });
      open.set(a, list);
    } else if (kind === 0x80 || (kind === 0x90 && b === 0)) {
      const s = open.get(a)?.shift();
      if (s) notes.push({ pitch: a, startTick: s.startTick, endTick: tick, velocity: s.velocity });
    }
  }
  notes.sort((x, y) => x.startTick - y.startTick);
  return { ppq, usPerQuarter, notes };
}
