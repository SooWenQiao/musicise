import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AudioAsset, Composition, Id } from '../domain/types';

/**
 * Local-first persistence in IndexedDB. Nothing leaves the device.
 * Audio blobs are stored separately from metadata so listing the library
 * never loads audio into memory.
 */
interface MusiciseDB extends DBSchema {
  assets: { key: Id; value: AudioAsset; indexes: { createdAt: number } };
  blobs: { key: Id; value: { id: Id; blob: Blob } };
  compositions: { key: Id; value: Composition; indexes: { updatedAt: number } };
  settings: { key: string; value: { key: string; value: unknown } };
}

export const DB_NAME = 'musicise';
export const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<MusiciseDB>> | null = null;

export function db(): Promise<IDBPDatabase<MusiciseDB>> {
  if (!dbPromise) {
    dbPromise = openDB<MusiciseDB>(DB_NAME, DB_VERSION, {
      upgrade(d, oldVersion) {
        if (oldVersion < 1) {
          d.createObjectStore('assets', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
          d.createObjectStore('blobs', { keyPath: 'id' });
          d.createObjectStore('compositions', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
          d.createObjectStore('settings', { keyPath: 'key' });
        }
        // Future migrations: add `if (oldVersion < 2) { ... }` blocks here.
      },
    });
  }
  return dbPromise;
}

/** Test helper: forget the cached connection. */
export async function _resetDbForTests(): Promise<void> {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function saveAudio(asset: AudioAsset, blob: Blob): Promise<void> {
  const d = await db();
  const tx = d.transaction(['assets', 'blobs'], 'readwrite');
  await Promise.all([tx.objectStore('assets').put(asset), tx.objectStore('blobs').put({ id: asset.id, blob }), tx.done]);
}

export async function getAudioBlob(id: Id): Promise<Blob | undefined> {
  return (await (await db()).get('blobs', id))?.blob;
}

export async function getAsset(id: Id): Promise<AudioAsset | undefined> {
  return (await db()).get('assets', id);
}

export async function listAssets(): Promise<AudioAsset[]> {
  return (await (await db()).getAllFromIndex('assets', 'createdAt')).reverse();
}

export async function updateAsset(asset: AudioAsset): Promise<void> {
  await (await db()).put('assets', asset);
}

export async function renameAsset(id: Id, name: string): Promise<void> {
  const d = await db();
  const a = await d.get('assets', id);
  if (a) await d.put('assets', { ...a, name });
}

/**
 * Deletes a recording. Refuses when a composition still references it, so a
 * user's original inspiration is never silently lost.
 */
export async function deleteAsset(id: Id): Promise<void> {
  const d = await db();
  const used = (await d.getAll('compositions')).filter((c) => c.sourceAssetId === id);
  if (used.length) throw new Error(`This recording is used by “${used[0].title}”. Delete that song first.`);
  const tx = d.transaction(['assets', 'blobs'], 'readwrite');
  await Promise.all([tx.objectStore('assets').delete(id), tx.objectStore('blobs').delete(id), tx.done]);
}

export async function saveComposition(c: Composition): Promise<Composition> {
  const saved = { ...c, updatedAt: Date.now() };
  await (await db()).put('compositions', saved);
  return saved;
}

export async function getComposition(id: Id): Promise<Composition | undefined> {
  return (await db()).get('compositions', id);
}

export async function listCompositions(): Promise<Composition[]> {
  return (await (await db()).getAllFromIndex('compositions', 'updatedAt')).reverse();
}

export async function deleteComposition(id: Id): Promise<void> {
  await (await db()).delete('compositions', id);
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await (await db()).get('settings', key);
  return row ? (row.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await (await db()).put('settings', { key, value });
}
