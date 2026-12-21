/// <reference lib="webworker" />
import { transcribe, TranscriptionError } from '../music/transcribe';

export type WorkerRequest = { channels: Float32Array[]; sampleRate: number };
export type WorkerResponse =
  | { ok: true; result: ReturnType<typeof transcribe> }
  | { ok: false; code: string; message: string };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  try {
    const result = transcribe(e.data);
    (self as DedicatedWorkerGlobalScope).postMessage({ ok: true, result } satisfies WorkerResponse);
  } catch (err) {
    const code = err instanceof TranscriptionError ? err.code : 'internal';
    const message = err instanceof Error ? err.message : 'Analysis failed.';
    (self as DedicatedWorkerGlobalScope).postMessage({ ok: false, code, message } satisfies WorkerResponse);
  }
};
