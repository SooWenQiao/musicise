/// <reference lib="webworker" />
import { trackBeats } from '../rhythm/beatTrack';

export type BeatsRequest = { channels: Float32Array[]; sampleRate: number };
export type BeatsResponse = { ok: true; result: ReturnType<typeof trackBeats> } | { ok: false; message: string };

self.onmessage = (e: MessageEvent<BeatsRequest>) => {
  try {
    const result = trackBeats(e.data.channels, e.data.sampleRate);
    (self as DedicatedWorkerGlobalScope).postMessage({ ok: true, result } satisfies BeatsResponse);
  } catch (err) {
    (self as DedicatedWorkerGlobalScope).postMessage({ ok: false, message: err instanceof Error ? err.message : 'Beat analysis failed.' } satisfies BeatsResponse);
  }
};
