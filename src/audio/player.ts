import type { InstrumentId, MusicalNote } from '../domain/types';
import { ensureRunning, getAudioContext, outputLatency } from './context';
import { scheduleClicks, scheduleNotes, type ScheduledPlayback } from './synth';
import { audiblePosition, pause, play, seek, stoppedTransport, type TransportState } from './transport';

/**
 * Plays a melody through a virtual instrument and/or an audio buffer (the
 * original recording) against the shared AudioContext clock, with pause,
 * resume and seek. `position()` is what visuals should follow.
 */
export interface PlayerSource {
  notes?: MusicalNote[];
  instrument?: InstrumentId;
  buffer?: AudioBuffer | null;
  bufferVolume?: number;
  duration: number;
  /** Optional beat clicks (exercise / practice). */
  clicks?: { beats: number[]; downbeats: number[]; volume: number } | null;
  /** Optional loop region (seconds). */
  loop?: { start: number; end: number } | null;
}

export class Player {
  private transport: TransportState = stoppedTransport();
  private scheduled: ScheduledPlayback | null = null;
  private clicks: ScheduledPlayback | null = null;
  private bufferNode: AudioBufferSourceNode | null = null;
  private bufferGain: GainNode | null = null;
  private source: PlayerSource = { duration: 0 };
  private endTimer: number | null = null;
  onEnded: (() => void) | null = null;

  setSource(src: PlayerSource) {
    const wasPlaying = this.transport.playing;
    const pos = this.position();
    this.halt();
    this.source = src;
    this.transport = stoppedTransport(Math.min(pos, src.duration));
    if (wasPlaying) void this.play();
  }

  get playing(): boolean {
    return this.transport.playing;
  }

  position(): number {
    const ctx = getAudioContext();
    return audiblePosition(this.transport, ctx.currentTime, this.transport.playing ? outputLatency(ctx) : 0);
  }

  async play(): Promise<void> {
    if (this.transport.playing) return;
    const ctx = await ensureRunning();
    let from = this.transport.anchorPos;
    if (from >= this.source.duration - 0.01) from = this.source.loop?.start ?? 0;
    const startAt = ctx.currentTime + 0.05;
    this.transport = play(seek(this.transport, startAt, from), startAt);
    const loop = this.source.loop;
    const end = loop ? loop.end : this.source.duration;
    const inRange = (this.source.notes ?? []).filter((n) => n.start < end);
    if (this.source.notes && this.source.instrument) {
      this.scheduled = scheduleNotes(ctx, ctx.destination, inRange.map((n) => ({ ...n, duration: Math.min(n.duration, end - n.start) })), this.source.instrument, startAt, from);
    }
    const c = this.source.clicks;
    if (c && c.volume > 0) {
      this.clicks = scheduleClicks(ctx, ctx.destination, c.beats.filter((b) => b < end), new Set(c.downbeats), startAt, from, c.volume);
    }
    if (this.source.buffer) {
      const node = ctx.createBufferSource();
      node.buffer = this.source.buffer;
      const g = ctx.createGain();
      g.gain.value = this.source.bufferVolume ?? 1;
      node.connect(g).connect(ctx.destination);
      node.start(startAt, from, Math.max(0, end - from));
      this.bufferNode = node;
      this.bufferGain = g;
    }
    const remaining = (end - from) * 1000 + 50;
    this.endTimer = globalThis.setTimeout(() => {
      if (loop) {
        this.halt();
        this.transport = stoppedTransport(loop.start);
        void this.play();
      } else {
        this.halt();
        this.transport = stoppedTransport(this.source.duration);
        this.onEnded?.();
      }
    }, remaining) as unknown as number;
  }

  pause() {
    if (!this.transport.playing) return;
    const ctx = getAudioContext();
    const t = pause(this.transport, ctx.currentTime);
    this.halt();
    this.transport = t;
  }

  async seekTo(pos: number) {
    const wasPlaying = this.transport.playing;
    this.halt();
    this.transport = stoppedTransport(Math.max(0, Math.min(pos, this.source.duration)));
    if (wasPlaying) await this.play();
  }

  stop() {
    this.halt();
    this.transport = stoppedTransport(this.source.loop?.start ?? 0);
  }

  private halt() {
    if (this.endTimer !== null) clearTimeout(this.endTimer);
    this.endTimer = null;
    this.scheduled?.stop();
    this.scheduled = null;
    this.clicks?.stop();
    this.clicks = null;
    try {
      this.bufferNode?.stop();
    } catch {
      /* not started */
    }
    this.bufferNode?.disconnect();
    this.bufferGain?.disconnect();
    this.bufferNode = null;
    this.bufferGain = null;
    this.transport = { ...this.transport, playing: false };
  }
}
