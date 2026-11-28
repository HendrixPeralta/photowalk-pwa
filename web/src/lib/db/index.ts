// IndexedDB-backed blob storage for photos. Pixels live here; only metadata
// goes in the saved state, which keeps that small enough for localStorage.
// Browser-only: call from effects and handlers.

import { makeThumbnail } from "@/lib/image";
import { DB_NAME, DB_VERSION, STORE_IMAGES, STORE_INBOX, STORE_THUMBS, upgradeDb } from "./schema";

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => upgradeDb(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB upgrade blocked by another tab"));
  });
  // A failed open shouldn't poison every later attempt.
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

function run<T>(storeName: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return openDb().then((db) => new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const req = fn(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

/** One transaction across several stores, so a photo and its thumbnail change together. */
function runAll(storeNames: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => void): Promise<void> {
  return openDb().then((db) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    fn(tx);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

/**
 * Bumped whenever a photo is written or removed, so a thumbnail made from the
 * old pixels is never stored over the new ones.
 */
const generation = new Map<string, number>();
const bump = (id: string) => generation.set(id, (generation.get(id) ?? 0) + 1);

/** Stores a photo, drops its old thumbnail, and makes a new one in the background. */
export async function putImage(id: string, blob: Blob): Promise<unknown> {
  bump(id);
  making.delete(id);
  revokeThumbUrl(id);
  await runAll([STORE_IMAGES, STORE_THUMBS], "readwrite", (tx) => {
    tx.objectStore(STORE_IMAGES).put(blob, id);
    tx.objectStore(STORE_THUMBS).delete(id);
  });
  void ensureThumb(id, blob);
  return undefined;
}

export function getImage(id: string): Promise<Blob | undefined> {
  return run<Blob>(STORE_IMAGES, "readonly", (store) => store.get(id));
}

export function getThumb(id: string): Promise<Blob | undefined> {
  return run<Blob>(STORE_THUMBS, "readonly", (store) => store.get(id));
}

export function deleteImage(id: string): Promise<unknown> {
  bump(id);
  making.delete(id);
  revokeImageUrl(id);
  revokeThumbUrl(id);
  return runAll([STORE_IMAGES, STORE_THUMBS], "readwrite", (tx) => {
    tx.objectStore(STORE_IMAGES).delete(id);
    tx.objectStore(STORE_THUMBS).delete(id);
  });
}

export function clearImages(): Promise<unknown> {
  urlCache.forEach((_, id) => revokeImageUrl(id));
  thumbUrlCache.forEach((_, id) => revokeThumbUrl(id));
  generation.forEach((_, id) => bump(id));
  making.clear();
  return runAll([STORE_IMAGES, STORE_THUMBS], "readwrite", (tx) => {
    tx.objectStore(STORE_IMAGES).clear();
    tx.objectStore(STORE_THUMBS).clear();
  });
}

export async function allImageIds(): Promise<string[]> {
  return ((await run<IDBValidKey[]>(STORE_IMAGES, "readonly", (store) => store.getAllKeys())) ?? []) as string[];
}

// Thumbnails. Made on save, and for photos saved before thumbnails existed,
// the first time a grid asks for one. Two at a time, so a big album opening
// for the first time doesn't decode every full-size photo at once.

const making = new Map<string, Promise<Blob | null>>();
const thumbQueue: (() => void)[] = [];
let thumbsRunning = 0;
const MAX_THUMB_JOBS = 2;

function queued<T>(work: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      thumbsRunning++;
      work().then(resolve, reject).finally(() => {
        thumbsRunning--;
        thumbQueue.shift()?.();
      });
    };
    if (thumbsRunning < MAX_THUMB_JOBS) start();
    else thumbQueue.push(start);
  });
}

/** The photo's thumbnail, making and storing it if needed. Null when it can't be made. */
function ensureThumb(id: string, source?: Blob): Promise<Blob | null> {
  let pending = making.get(id);
  if (pending) return pending;
  const gen = generation.get(id) ?? 0;
  pending = queued(async () => {
    const stored = await getThumb(id);
    if (stored) return stored;
    const blob = source ?? await getImage(id);
    if (!blob) return null;
    const thumb = await makeThumbnail(blob);
    // The photo changed or went away while this was being made: don't store it.
    if (!thumb || (generation.get(id) ?? 0) !== gen) return null;
    await run(STORE_THUMBS, "readwrite", (store) => store.put(thumb, id));
    return thumb;
  }).catch(() => null);
  making.set(id, pending);
  void pending.finally(() => { if (making.get(id) === pending) making.delete(id); });
  return pending;
}

const thumbUrlCache = new Map<string, Promise<string | null>>();

/**
 * An object URL for the photo's thumbnail. Falls back to the full image when
 * there's no thumbnail and one can't be made (an old browser, say).
 */
export function thumbUrl(id: string | null | undefined): Promise<string | null> {
  if (!id) return Promise.resolve(null);
  let pending = thumbUrlCache.get(id);
  if (!pending) {
    const made = ensureThumb(id).then((thumb) => (thumb ? URL.createObjectURL(thumb) : null));
    thumbUrlCache.set(id, made);
    // A miss isn't kept: the fallback URL belongs to the full-image cache.
    void made.then((url) => { if (!url && thumbUrlCache.get(id) === made) thumbUrlCache.delete(id); });
    pending = made;
  }
  return pending.then((url) => url ?? imageUrl(id));
}

export function revokeThumbUrl(id: string): void {
  const pending = thumbUrlCache.get(id);
  if (!pending) return;
  thumbUrlCache.delete(id);
  pending.then((url) => url && URL.revokeObjectURL(url)).catch(() => {});
}

/**
 * Object URLs are cached per image id for the lifetime of the session so a
 * re-render of a grid reuses one blob URL per photo instead of leaking a fresh
 * one each time. Caching the promise (not the URL) keeps concurrent callers
 * from racing to create two URLs for the same image.
 */
const urlCache = new Map<string, Promise<string | null>>();

export function imageUrl(id: string | null | undefined): Promise<string | null> {
  if (!id) return Promise.resolve(null);
  let pending = urlCache.get(id);
  if (!pending) {
    pending = getImage(id)
      .then((blob) => (blob ? URL.createObjectURL(blob) : null))
      .catch(() => null);
    urlCache.set(id, pending);
    // A miss is not remembered: the photo may still be on its way into the
    // store (a first-run seed), and a cached null would hide it for the session.
    pending.then((url) => { if (!url) urlCache.delete(id); });
  }
  return pending;
}

export function revokeImageUrl(id: string): void {
  const pending = urlCache.get(id);
  if (!pending) return;
  urlCache.delete(id);
  pending.then((url) => url && URL.revokeObjectURL(url)).catch(() => {});
}

/** Pulls everything the OS share sheet handed over and empties the inbox. */
export async function takeSharedFiles(): Promise<File[]> {
  const items = (await run<File[]>(STORE_INBOX, "readonly", (store) => store.getAll())) ?? [];
  if (items.length) await run(STORE_INBOX, "readwrite", (store) => store.clear());
  return items;
}

export async function requestPersistence(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/** Storage use, or null when the browser won't say. */
export async function storageEstimate(): Promise<{ usage: number; quota: number; ratio: number } | null> {
  try {
    if (!navigator.storage?.estimate) return null;
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    if (!quota) return null;
    return { usage, quota, ratio: usage / quota };
  } catch {
    return null;
  }
}
