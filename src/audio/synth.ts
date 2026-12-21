import type { InstrumentId, MusicalNote } from '../domain/types';
import { midiToHz } from '../music/pitchMath';

/**
 * Lightweight virtual instruments built from Web Audio primitives (no samples,
 * no dependencies). Works with both a live AudioContext and an
 * OfflineAudioContext for rendering to WAV.
 */
export interface InstrumentInfo {
  id: InstrumentId;
  name: string;
  emoji: string;
}

export const INSTRUMENTS: InstrumentInfo[] = [
  { id: 'piano', name: 'Soft piano', emoji: '🎹' },
  { id: 'marimba', name: 'Marimba', emoji: '🪵' },
  { id: 'flute', name: 'Flute', emoji: '🪈' },
  { id: 'strings', name: 'Strings', emoji: '🎻' },
  { id: 'synth', name: 'Synth lead', emoji: '🎛️' },
];

interface Voice {
  stop(at: number): void;
}

type Ctx = BaseAudioContext;

function partialVoice(ctx: Ctx, dest: AudioNode, hz: number, t: number, dur: number, vel: number, spec: { partials: Array<[number, number]>; attack: number; decay: number; sustain: number; release: number; type?: OscillatorType }): Voice {
  const g = ctx.createGain();
  g.connect(dest);
  const peak = 0.28 * vel;
  const end = t + dur;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + spec.attack);
  g.gain.setTargetAtTime(peak * spec.sustain, t + spec.attack, spec.decay / 3);
  g.gain.setValueAtTime(peak * spec.sustain, Math.max(t + spec.attack, end));
  // setTargetAtTime from the held level gives a click-free release
  g.gain.setTargetAtTime(0, Math.max(t + spec.attack, end), spec.release / 4);
  const oscs = spec.partials.map(([mult, amp]) => {
    const o = ctx.createOscillator();
    o.type = spec.type ?? 'sine';
    o.frequency.value = hz * mult;
    const pg = ctx.createGain();
    pg.gain.value = amp;
    o.connect(pg).connect(g);
    o.start(t);
    o.stop(end + spec.release + 0.05);
    return o;
  });
  return {
    stop(at: number) {
      g.gain.cancelScheduledValues(at);
      g.gain.setTargetAtTime(0, at, 0.02);
      oscs.forEach((o) => {
        try {
          o.stop(at + 0.1);
        } catch {
          /* already stopped */
        }
      });
    },
  };
}

function playNoteOn(ctx: Ctx, dest: AudioNode, instrument: InstrumentId, pitch: number, t: number, dur: number, vel: number): Voice {
  const hz = midiToHz(pitch);
  switch (instrument) {
    case 'piano':
      return partialVoice(ctx, dest, hz, t, dur, vel, { partials: [[1, 1], [2, 0.35], [3, 0.12], [4, 0.06]], attack: 0.005, decay: 0.9, sustain: 0.25, release: 0.35 });
    case 'marimba':
      return partialVoice(ctx, dest, hz, t, Math.min(dur, 0.5), vel, { partials: [[1, 1], [4, 0.25], [10, 0.04]], attack: 0.003, decay: 0.35, sustain: 0.0, release: 0.2 });
    case 'flute': {
      const v = partialVoice(ctx, dest, hz, t, dur, vel * 0.9, { partials: [[1, 1], [2, 0.12], [3, 0.05]], attack: 0.06, decay: 0.2, sustain: 0.85, release: 0.12 });
      return v;
    }
    case 'strings':
      return partialVoice(ctx, dest, hz, t, dur, vel * 0.6, { partials: [[1, 1], [1.004, 0.8], [2, 0.4], [3, 0.2]], attack: 0.12, decay: 0.3, sustain: 0.9, release: 0.3, type: 'triangle' });
    case 'synth': {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(8000, hz * 8), t);
      filter.frequency.setTargetAtTime(hz * 3, t, 0.15);
      filter.Q.value = 2;
      filter.connect(dest);
      return partialVoice(ctx, filter, hz, t, dur, vel * 0.45, { partials: [[1, 1], [1.006, 0.7]], attack: 0.01, decay: 0.2, sustain: 0.7, release: 0.1, type: 'sawtooth' });
    }
  }
}

export interface ScheduledPlayback {
  stop(): void;
}

/** Schedule notes on the AudioContext clock. `fromSec` skips earlier material (seek). */
export function scheduleNotes(ctx: Ctx, dest: AudioNode, notes: MusicalNote[], instrument: InstrumentId, startAt: number, fromSec = 0, volume = 1): ScheduledPlayback {
  const bus = ctx.createGain();
  bus.gain.value = volume;
  const comp = ctx.createDynamicsCompressor();
  bus.connect(comp).connect(dest);
  const voices: Voice[] = [];
  for (const n of notes) {
    const end = n.start + n.duration;
    if (end <= fromSec) continue;
    const s = Math.max(n.start, fromSec);
    voices.push(playNoteOn(ctx, bus, instrument, n.pitch, startAt + (s - fromSec), end - s, n.velocity));
  }
  return {
    stop() {
      const now = (ctx as AudioContext).currentTime;
      voices.forEach((v) => v.stop(now));
      setTimeout(() => bus.disconnect(), 300);
    },
  };
}

/**
 * Soft percussive beat clicks (accented on downbeats) so a looped hum feels
 * like a groove and the user can feel the pulse during exercise.
 */
export function scheduleClicks(ctx: Ctx, dest: AudioNode, beats: number[], downbeats: Set<number>, startAt: number, fromSec = 0, volume = 0.5): ScheduledPlayback {
  const bus = ctx.createGain();
  bus.gain.value = volume;
  bus.connect(dest);
  const oscs: OscillatorNode[] = [];
  for (const b of beats) {
    if (b < fromSec - 1e-6) continue;
    const t = startAt + (b - fromSec);
    const accent = downbeats.has(b);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(accent ? 150 : 110, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(accent ? 0.9 : 0.55, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + 0.2);
    oscs.push(o);
  }
  return {
    stop() {
      const now = (ctx as AudioContext).currentTime;
      bus.gain.setTargetAtTime(0, now, 0.01);
      oscs.forEach((o) => {
        try {
          o.stop(now + 0.05);
        } catch {
          /* already stopped */
        }
      });
      setTimeout(() => bus.disconnect(), 300);
    },
  };
}

/** Short audition blip when the user drags or clicks a note. */
export function previewNote(ctx: AudioContext, instrument: InstrumentId, pitch: number): void {
  const pb = scheduleNotes(ctx, ctx.destination, [{ id: 'p', pitch, start: 0, duration: 0.25, velocity: 0.7 }], instrument, ctx.currentTime + 0.01);
  setTimeout(() => pb.stop(), 900);
}

/** Render notes to an AudioBuffer offline (for WAV export). */
export async function renderNotes(notes: MusicalNote[], instrument: InstrumentId, sampleRate = 44100): Promise<AudioBuffer> {
  const end = notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0) + 1;
  const ctx = new OfflineAudioContext(1, Math.ceil(end * sampleRate), sampleRate);
  scheduleNotes(ctx, ctx.destination, notes, instrument, 0);
  return ctx.startRendering();
}
