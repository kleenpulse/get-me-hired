// Browser storage (FR-9.1). Everything is one record in IndexedDB, written in
// one transaction, so a closed tab can never leave half a save behind (NFR-7).

import { isDamagedSealedKeys, isSealedKeys, type SealedKeys } from '@/core/key-crypto';
import { isKeyId, type KeyId } from '@/core/providers';
import { FORMAT_VERSION, formatVersionFor, withDefaults, type AppData } from './data';

const DATABASE = 'get-me-hired';
const STORE = 'app';
const RECORD = 'data';
const KEYS_RECORD = 'keys';
const FOLDER_RECORD = 'folder';

/**
 * The browser won't let the app store anything: there is no IndexedDB, or
 * opening it failed. That happens when the user blocks cookies and site data,
 * and in some private windows. It doesn't mean saved data was lost.
 */
export class StorageBlockedError extends Error {
  constructor(cause?: unknown) {
    super('This browser is not letting the app store data', { cause });
    this.name = 'StorageBlockedError';
  }
}

// When the database version first goes past 1: add `onblocked` (an old tab
// holding version 1 would otherwise leave this one at "Loading your leads…"),
// and turn a `VersionError` into `NewerDataError`, not `StorageBlockedError`.
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new StorageBlockedError());
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DATABASE, 1);
    } catch (error) {
      return reject(new StorageBlockedError(error));
    }
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new StorageBlockedError(request.error));
  });
}

async function transact<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error ?? new Error('The save failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('The save was stopped'));
    });
  } finally {
    database.close();
  }
}

/** Thrown when the saved data comes from a newer version of the app (FRD §11.4). */
export class NewerDataError extends Error {
  constructor() {
    super('This data is from a newer version of the app');
    this.name = 'NewerDataError';
  }
}

/** The saved data, or `null` on a first visit. Data from a newer version of the app is refused (FRD §11.4). */
export async function loadData(): Promise<AppData | null> {
  const saved = await transact<AppData | undefined>('readonly', (store) => store.get(RECORD));
  if (!saved) return null;
  if (saved.formatVersion > FORMAT_VERSION) throw new NewerDataError();
  return withDefaults(saved);
}

/**
 * Thrown when another tab saved since this tab last read or wrote the data.
 * Nothing was written: the tab reads the data again, so it never overwrites
 * another tab's changes, such as a hunt's new leads (NFR-7).
 */
export class StaleDataError extends Error {
  constructor() {
    super('The data was changed in another tab');
    this.name = 'StaleDataError';
  }
}

/** The revision of a saved record: how many times it was saved. 0 for none, or for data from before revisions. */
export function revisionOf(saved: unknown): number {
  if (typeof saved !== 'object' || saved === null) return 0;
  const revision = (saved as { revision?: unknown }).revision;
  return typeof revision === 'number' && Number.isInteger(revision) && revision >= 0 ? revision : 0;
}

/**
 * Saves the data over revision `base`, the one this tab last read or wrote,
 * stamped with `formatVersionFor(data)`, and resolves with the new revision. The check and the write are one
 * transaction, so no other tab can save in between. When the stored revision
 * isn't `base`, nothing is written and it rejects with `StaleDataError`.
 */
export async function saveData(data: AppData, base: number): Promise<number> {
  const database = await open();
  try {
    return await new Promise<number>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      const next = base + 1;
      let stale = false;
      const read = store.get(RECORD);
      read.onsuccess = () => {
        if (revisionOf(read.result) !== base) {
          stale = true;
          transaction.abort();
          return;
        }
        // Stamped with the version its contents need, so an older app refuses data it would be blind to (FRD D24).
        store.put({ ...data, formatVersion: formatVersionFor(data), revision: next }, RECORD);
      };
      transaction.oncomplete = () => resolve(next);
      transaction.onerror = () => reject(transaction.error ?? new Error('The save failed'));
      transaction.onabort = () => reject(stale ? new StaleDataError() : (transaction.error ?? new Error('The save was stopped')));
    });
  } finally {
    database.close();
  }
}

/** Clears the whole store: the data and the keys (FR-9.5). */
export async function clearData(): Promise<void> {
  await transact('readwrite', (store) => store.clear());
}

/**
 * Provider keys, and the Firecrawl key, live in a record of their own, never inside `AppData`, so no
 * export, backup or log of the data can carry them (FRD §11.1, NFR-3).
 */
export type StoredKeys = Partial<Record<KeyId, string>>;

export async function loadKeys(): Promise<StoredKeys> {
  const saved = await transact<unknown>('readonly', (store) => store.get(KEYS_RECORD));
  const keys: StoredKeys = {};
  if (typeof saved !== 'object' || saved === null) return keys;
  for (const [id, value] of Object.entries(saved)) {
    if (isKeyId(id) && typeof value === 'string' && value) keys[id] = value;
  }
  return keys;
}

/**
 * The linked folder's handle (FR-9.3), in its own record, never in AppData, so it is
 * never in a backup. It's a permission, not data. Delete everything clears it too.
 */
export async function loadFolderHandle(): Promise<unknown> {
  return transact<unknown>('readonly', (store) => store.get(FOLDER_RECORD));
}

export async function saveFolderHandle(handle: unknown): Promise<void> {
  await transact('readwrite', (store) => store.put(handle, FOLDER_RECORD));
}

/** Unlink: drops the app's handle. The folder and its files are left as they are. */
export async function clearFolderHandle(): Promise<void> {
  await transact('readwrite', (store) => store.delete(FOLDER_RECORD));
}

export async function saveKeys(keys: StoredKeys): Promise<void> {
  await transact('readwrite', (store) => store.put(keys, KEYS_RECORD));
}

/** The keys record as stored: plain, or sealed with the key passphrase (FR-10.4). */
export type KeyRecord = { kind: 'plain'; keys: StoredKeys } | { kind: 'sealed'; sealed: SealedKeys } | { kind: 'damaged' };

export async function loadKeyRecord(): Promise<KeyRecord> {
  const saved = await transact<unknown>('readonly', (store) => store.get(KEYS_RECORD));
  if (isSealedKeys(saved)) return { kind: 'sealed', sealed: saved };
  // Encrypted keys that can't be read any more: never taken as plain keys, never written over quietly.
  if (isDamagedSealedKeys(saved)) return { kind: 'damaged' };
  return { kind: 'plain', keys: await loadKeys() };
}

/** Stores the keys sealed. The passphrase and the AES key are never stored. */
export async function saveSealedKeys(sealed: SealedKeys): Promise<void> {
  await transact('readwrite', (store) => store.put(sealed, KEYS_RECORD));
}

/** Whether the browser promised to keep this site's data when space runs low. */
export type Persistence = 'granted' | 'denied' | 'unsupported';

export async function readPersistence(): Promise<Persistence> {
  if (!navigator.storage?.persisted) return 'unsupported';
  return (await navigator.storage.persisted()) ? 'granted' : 'denied';
}

/** Asks the browser to keep the data. Called on the first save (AC-9.1). */
export async function requestPersistence(): Promise<Persistence> {
  if (!navigator.storage?.persist) return 'unsupported';
  return (await navigator.storage.persist()) ? 'granted' : 'denied';
}
