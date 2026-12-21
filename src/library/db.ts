import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AudioAsset, Composition, Id } from '../domain/types';

/**
 * Local-first persistence. Uses IndexedDB; if the browser or an embedding
 * frame refuses it, falls back to memory so the app still works for the
 * session (and `persistenceMode()` lets the UI say saving is temporary).
 * Audio blobs are stored apart from metadata so listing never loads audio.
 */
interface MusiciseDB extends DBSchema {
  assets: { key: Id; value: AudioAsset; indexes: { createdAt: number } };
  blobs: { key: Id; value: { id: Id; blob: Blob } };
  compositions: { key: Id; value: Composition; indexes: { updatedAt: number } };
  settings: { key: string; value: { key: string; value: unknown } };
}
type StoreName = 'assets' | 'blobs' | 'compositions' | 'settings';
type Row = { [k: string]: unknown };

interface Backend {
  mode: 'device' | 'memory';
  get(store: StoreName, key: string): Promise<Row | undefined>;
  put(store: StoreName, value: Row): Promise<void>;
  del(store: StoreName, key: string): Promise<void>;
  all(store: StoreName): Promise<Row[]>;
  close(): void;
}

export const DB_NAME = 'musicise';
export const DB_VERSION = 1;

function idbBackend(d: IDBPDatabase<MusiciseDB>): Backend {
  // idb's strongly typed store names don't play well with a generic wrapper
  const x = d as unknown as IDBPDatabase;
  return {
    mode: 'device',
    get: (s, k) => x.get(s, k),
    put: async (s, v) => void (await x.put(s, v)),
    del: (s, k) => x.delete(s, k),
    all: (s) => x.getAll(s),
    close: () => d.close(),
  };
}

function memoryBackend(): Backend {
  const stores = new Map<StoreName, Map<string, Row>>();
  const st = (s: StoreName) => stores.get(s) ?? stores.set(s, new Map()).get(s)!;
  const keyOf = (s: StoreName, v: Row) => String(s === 'settings' ? v.key : v.id);
  return {
    mode: 'memory',
    get: async (s, k) => st(s).get(k),
    put: async (s, v) => void st(s).set(keyOf(s, v), v),
    del: async (s, k) => void st(s).delete(k),
    all: async (s) => [...st(s).values()],
    close: () => {},
  };
}

let backend: Promise<Backend> | null = null;

function db(): Promise<Backend> {
  if (!backend) {
    backend = (async () => {
      try {
        if (typeof indexedDB === 'undefined') throw new Error('no indexedDB');
        const d = await openDB<MusiciseDB>(DB_NAME, DB_VERSION, {
          upgrade(u, oldVersion) {
            if (oldVersion < 1) {
              u.createObjectStore('assets', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
              u.createObjectStore('blobs', { keyPath: 'id' });
              u.createObjectStore('compositions', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
              u.createObjectStore('settings', { keyPath: 'key' });
            }
            // Future migrations: add `if (oldVersion < 2) { ... }` blocks here.
          },
        });
        return idbBackend(d);
      } catch {
        return memoryBackend();
      }
    })();
  }
  return backend;
}

/** 'device' = saved in this browser; 'memory' = kept only until the page closes. */
export async function persistenceMode(): Promise<'device' | 'memory'> {
  return (await db()).mode;
}

/** Test helper: forget the cached connection and delete the database. */
export async function _resetDbForTests(): Promise<void> {
  if (backend) (await backend).close();
  backend = null;
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function saveAudio(asset: AudioAsset, blob: Blob): Promise<void> {
  const d = await db();
  await d.put('blobs', { id: asset.id, blob });
  await d.put('assets', asset as unknown as Row);
}

export async function getAudioBlob(id: Id): Promise<Blob | undefined> {
  return ((await (await db()).get('blobs', id)) as { blob: Blob } | undefined)?.blob;
}

export async function getAsset(id: Id): Promise<AudioAsset | undefined> {
  return (await (await db()).get('assets', id)) as AudioAsset | undefined;
}

export async function listAssets(): Promise<AudioAsset[]> {
  const all = (await (await db()).all('assets')) as unknown as AudioAsset[];
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function updateAsset(asset: AudioAsset): Promise<void> {
  await (await db()).put('assets', asset as unknown as Row);
}

export async function renameAsset(id: Id, name: string): Promise<void> {
  const a = await getAsset(id);
  if (a) await updateAsset({ ...a, name });
}

/**
 * Deletes a recording. Refuses when a composition still references it, so a
 * user's original inspiration is never silently lost.
 */
export async function deleteAsset(id: Id): Promise<void> {
  const d = await db();
  const used = (await listCompositions()).filter((c) => c.sourceAssetId === id);
  if (used.length) throw new Error(`This recording is used by “${used[0].title}”. Delete that song first.`);
  await d.del('assets', id);
  await d.del('blobs', id);
}

export async function saveComposition(c: Composition): Promise<Composition> {
  const saved = { ...c, updatedAt: Date.now() };
  await (await db()).put('compositions', saved as unknown as Row);
  return saved;
}

export async function getComposition(id: Id): Promise<Composition | undefined> {
  return (await (await db()).get('compositions', id)) as Composition | undefined;
}

export async function listCompositions(): Promise<Composition[]> {
  const all = (await (await db()).all('compositions')) as unknown as Composition[];
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteComposition(id: Id): Promise<void> {
  await (await db()).del('compositions', id);
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = (await (await db()).get('settings', key)) as { value: T } | undefined;
  return row ? row.value : fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await (await db()).put('settings', { key, value });
}
