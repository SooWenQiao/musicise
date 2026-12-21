/** One shared AudioContext for the whole app: a single clock for playback, synth and (later) rhythm timing. */
let ctx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  if (!ctx) ctx = new AudioContext({ latencyHint: 'interactive' });
  return ctx;
}

/** Browsers start contexts suspended until a user gesture; call from click handlers. */
export async function ensureRunning(): Promise<AudioContext> {
  const c = getAudioContext();
  if (c.state !== 'running') await c.resume();
  return c;
}

/**
 * Total output latency in seconds (what the listener hears vs. ctx.currentTime).
 * Used to align visuals with audio. Falls back to baseLatency where outputLatency
 * is not implemented.
 */
export function outputLatency(c: AudioContext): number {
  return (c.outputLatency || 0) + (c.baseLatency || 0);
}

export async function decodeAudioFile(data: ArrayBuffer): Promise<AudioBuffer> {
  const c = getAudioContext();
  try {
    return await c.decodeAudioData(data.slice(0));
  } catch {
    throw new Error("This file couldn't be read as audio. Try a WAV, MP3, M4A, OGG or WebM file.");
  }
}

export function bufferChannels(buf: AudioBuffer): Float32Array[] {
  return Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
}
