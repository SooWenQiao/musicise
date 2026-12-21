import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AudioAsset, Composition } from '../domain/types';
import { constantTempoMap } from '../music/tempo';
import * as lib from './db';

const asset = (id: string, createdAt: number): AudioAsset => ({ id, name: `Idea ${id}`, kind: 'recording', mimeType: 'audio/webm', durationSec: 3, createdAt, size: 4 });
const comp = (id: string, sourceAssetId?: string): Composition => ({
  id,
  title: `Song ${id}`,
  createdAt: 1,
  updatedAt: 1,
  sourceAssetId,
  tempo: constantTempoMap(100),
  tracks: [{ id: 't', name: 'Melody', instrument: 'piano', volume: 1, notes: [{ id: 'n', pitch: 60, start: 0, duration: 0.5, velocity: 0.8 }] }],
  variants: [],
});

beforeEach(async () => {
  await lib._resetDbForTests();
});

describe('library persistence', () => {
  it('stores recordings with their audio and lists newest first', async () => {
    await lib.saveAudio(asset('a', 1), new Blob([new Uint8Array([1, 2, 3, 4])]));
    await lib.saveAudio(asset('b', 2), new Blob([new Uint8Array([5])]));
    expect((await lib.listAssets()).map((a) => a.id)).toEqual(['b', 'a']);
    const blob = await lib.getAudioBlob('a');
    expect(blob).toBeDefined();
    await lib.renameAsset('a', 'Shower tune');
    expect((await lib.getAsset('a'))!.name).toBe('Shower tune');
  });

  it('saves, updates and deletes compositions', async () => {
    const saved = await lib.saveComposition(comp('c1'));
    expect(saved.updatedAt).toBeGreaterThan(1);
    const loaded = await lib.getComposition('c1');
    expect(loaded!.tracks[0].notes[0].pitch).toBe(60);
    await lib.saveComposition({ ...loaded!, title: 'Renamed' });
    expect((await lib.listCompositions()).map((c) => c.title)).toEqual(['Renamed']);
    await lib.deleteComposition('c1');
    expect(await lib.listCompositions()).toEqual([]);
  });

  it('protects recordings that a composition depends on', async () => {
    await lib.saveAudio(asset('a', 1), new Blob([]));
    await lib.saveComposition(comp('c1', 'a'));
    await expect(lib.deleteAsset('a')).rejects.toThrow(/used by/);
    await lib.deleteComposition('c1');
    await lib.deleteAsset('a');
    expect(await lib.getAudioBlob('a')).toBeUndefined();
  });

  it('stores settings with defaults', async () => {
    expect(await lib.getSetting('instrument', 'piano')).toBe('piano');
    await lib.setSetting('instrument', 'flute');
    expect(await lib.getSetting('instrument', 'piano')).toBe('flute');
  });
});
