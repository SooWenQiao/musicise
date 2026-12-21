import type { AudioAsset, Composition, InstrumentId } from '../domain/types';
import { newId } from '../domain/id';
import { bufferChannels, decodeAudioFile } from '../audio/context';
import type { TranscriptionResult } from '../music/transcribe';
import type { WorkerRequest } from '../workers/transcribe.worker';
import type { BeatsRequest } from '../workers/beats.worker';
import TranscribeWorker from '../workers/transcribe.worker?worker&inline';
import BeatsWorker from '../workers/beats.worker?worker&inline';
import { transcribe } from '../music/transcribe';
import { trackBeats } from '../rhythm/beatTrack';
import { cloneNotes } from '../music/transcribe';
import { getAudioBlob, saveAudio, saveComposition, updateAsset } from '../library/db';

/**
 * Runs heavy analysis in an inlined Web Worker. If the worker can't start
 * (some sandboxed embeds refuse blob workers), the same pure function runs on
 * the main thread instead, so the feature still works, just less smoothly.
 */
function runAnalysis<Req extends { channels: Float32Array[] }, Res>(make: () => Worker, req: Req, inline: (r: Req) => Res): Promise<Res> {
  return new Promise((resolve, reject) => {
    const fallback = () =>
      setTimeout(() => {
        try {
          resolve(inline(req));
        } catch (e) {
          reject(e);
        }
      }, 30);
    let worker: Worker;
    try {
      worker = make();
    } catch {
      fallback();
      return;
    }
    let answered = false;
    worker.onmessage = (e: MessageEvent<{ ok: true; result: Res } | { ok: false; message: string }>) => {
      answered = true;
      worker.terminate();
      if (e.data.ok) resolve(e.data.result);
      else reject(new Error(e.data.message));
    };
    worker.onerror = (e) => {
      worker.terminate();
      if (!answered) {
        e.preventDefault?.();
        fallback();
      }
    };
    // Copies, not transfers: the main-thread fallback may still need the data
    worker.postMessage({ ...req, channels: req.channels.map((c) => c.slice()) });
  });
}

export function transcribeInWorker(buffer: AudioBuffer): Promise<TranscriptionResult> {
  const req: WorkerRequest = { channels: bufferChannels(buffer), sampleRate: buffer.sampleRate };
  return runAnalysis(() => new TranscribeWorker(), req, (r) => transcribe(r));
}

export function defaultTitle(date = new Date()): string {
  return `Idea · ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}

export async function storeAudio(blob: Blob, name: string, kind: AudioAsset['kind'], durationSec: number): Promise<AudioAsset> {
  const asset: AudioAsset = { id: newId(), name, kind, mimeType: blob.type || 'audio/*', durationSec, createdAt: Date.now(), size: blob.size };
  await saveAudio(asset, blob);
  return asset;
}

/** Recording → saved composition with all melody versions. The recording itself is kept untouched. */
export async function createCompositionFromAsset(asset: AudioAsset, buffer: AudioBuffer, instrument: InstrumentId): Promise<{ composition: Composition; warnings: string[] }> {
  const r = await transcribeInWorker(buffer);
  const now = Date.now();
  const composition: Composition = {
    id: newId(),
    title: asset.kind === 'import' ? asset.name.replace(/\.[a-z0-9]+$/i, '') : defaultTitle(),
    createdAt: now,
    updatedAt: now,
    sourceAssetId: asset.id,
    tempo: r.tempo,
    key: r.key,
    variants: r.variants,
    pitchTrack: r.pitchTrack,
    tracks: [{ id: newId(), name: 'Melody', instrument, volume: 1, notes: cloneNotes(r.variants[0].notes) }],
  };
  return { composition: await saveComposition(composition), warnings: r.warnings };
}

export async function loadAssetBuffer(assetId: string): Promise<AudioBuffer | null> {
  const blob = await getAudioBlob(assetId);
  if (!blob) return null;
  return decodeAudioFile(await blob.arrayBuffer());
}

export function downloadBytes(bytes: Uint8Array | Blob, filename: string, type: string) {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeFilename(s: string): string {
  return s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'musicise';
}

/** Beat-track an imported song off the main thread and cache the result on the asset. */
export async function ensureBeatAnalysis(asset: AudioAsset, buffer: AudioBuffer): Promise<NonNullable<AudioAsset['beatAnalysis']>> {
  if (asset.beatAnalysis) return asset.beatAnalysis;
  const req: BeatsRequest = { channels: bufferChannels(buffer), sampleRate: buffer.sampleRate };
  const result = await runAnalysis(() => new BeatsWorker(), req, (r) => trackBeats(r.channels, r.sampleRate));
  const analysis = { bpm: result.bpm, beats: result.beats, tempo: result.tempo, confidence: result.confidence };
  await updateAsset({ ...asset, beatAnalysis: analysis });
  return analysis;
}
