import type { AudioAsset, Composition, InstrumentId } from '../domain/types';
import { newId } from '../domain/id';
import { bufferChannels, decodeAudioFile } from '../audio/context';
import type { TranscriptionResult } from '../music/transcribe';
import type { WorkerRequest, WorkerResponse } from '../workers/transcribe.worker';
import type { BeatsRequest, BeatsResponse } from '../workers/beats.worker';
import { cloneNotes } from '../music/transcribe';
import { getAudioBlob, saveAudio, saveComposition, updateAsset } from '../library/db';

/** Runs transcription off the main thread so the UI stays responsive. */
export function transcribeInWorker(buffer: AudioBuffer): Promise<TranscriptionResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/transcribe.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      worker.terminate();
      if (e.data.ok) resolve(e.data.result);
      else reject(new Error(e.data.message));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'Analysis failed.'));
    };
    // Copy channels: transferring would detach the AudioBuffer's storage.
    const msg: WorkerRequest = { channels: bufferChannels(buffer).map((c) => c.slice()), sampleRate: buffer.sampleRate };
    worker.postMessage(msg, msg.channels.map((c) => c.buffer));
  });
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
  const result = await new Promise<ReturnType<typeof import('../rhythm/beatTrack').trackBeats>>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/beats.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<BeatsResponse>) => {
      worker.terminate();
      if (e.data.ok) resolve(e.data.result);
      else reject(new Error(e.data.message));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'Beat analysis failed.'));
    };
    const msg: BeatsRequest = { channels: bufferChannels(buffer).map((c) => c.slice()), sampleRate: buffer.sampleRate };
    worker.postMessage(msg, msg.channels.map((c) => c.buffer));
  });
  const analysis = { bpm: result.bpm, beats: result.beats, tempo: result.tempo, confidence: result.confidence };
  await updateAsset({ ...asset, beatAnalysis: analysis });
  return analysis;
}
