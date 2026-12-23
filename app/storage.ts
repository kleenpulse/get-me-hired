// Browser storage (FR-9.1). Everything is one record in IndexedDB, written in
// one transaction, so a closed tab can never leave half a save behind (NFR-7).

import { isDamagedSealedKeys, isSealedKeys, type SealedKeys } from '@/core/key-crypto';
import { isKeyId, type KeyId } from '@/core/providers';
import type { Brief } from '@/core/brief';
import type { CvVersion } from '@/core/cv';
import type { Posting } from '@/core/posting';
import { FORMAT_VERSION, formatVersionFor, withDefaults, type AppData } from './data';
import { stable } from './stable';

const DATABASE = 'get-me-hired';
const STORE = 'app';
const RECORD = 'data';
const KEYS_RECORD = 'keys';
const FOLDER_RECORD = 'folder';
const FOLDER_SYNC_RECORD = 'folder-sync';
const TAKEN_RECORD = 'left-notes-taken';
/**
 * How many ids of what was taken in are kept (takeOnce). What an id stands for is removed right after its take, so an
 * old one matters only when the browser stopped in between, or another tab was taking the same thing at that moment.
 */
const TAKEN_KEPT = 100;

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

/** An application's files (FRD §11.1, D24), in a record of their own: `application/<folder>`. */
export interface ApplicationRecord {
  folder: string;
  posting: Posting;
  /** The brief the user marked by hand (FR-12.5), when there is one. */
  brief?: Brief;
  /**
   * The CV version for this job (FR-14.1, FRD D24), when there is one: a `CvVersion` as core/cv.ts holds it,
   * with no `version` of its own, so its shape is told by the data's format stamp. Typed as what storage
   * gives, not as what was put there: read it through `storedCv` (cv-store.ts), which checks it by cv.json's
   * own shape rules. Set by `RecordChange.versions`, or by a `create` or `replace` entry that carries a
   * backup's own version (only the import's merge builds one); cleared only by `versions` or with the record.
   * The data's `cvFolders` follows in the same save. Every other write of a record keeps it as it is, one
   * this app can't read included.
   */
  cv?: unknown;
  /** Counts the writes of this record, so a copy read before a later write can be told apart. */
  writtenAt: number;
}

const RECORD_PREFIX = 'application/';
export const recordKey = (folder: string) => `${RECORD_PREFIX}${folder}`;
// Every key that starts with the prefix: "￿" sorts after any character a folder name can hold.
const recordRange = () => IDBKeyRange.bound(RECORD_PREFIX, `${RECORD_PREFIX}￿`);

export function isApplicationRecord(value: unknown): value is ApplicationRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Partial<ApplicationRecord>;
  return typeof record.folder === 'string' && typeof record.writtenAt === 'number' && typeof record.posting === 'object' && record.posting !== null;
}

/** What a change to every record may set on one: its post, its brief, or both. Never its CV version. */
export type RecordPatch = Partial<Pick<ApplicationRecord, 'posting' | 'brief'>>;

/** Thrown when a record changed, or went, since this tab read it: nothing was written. */
export class StaleRecordError extends Error {
  constructor() {
    super('The application changed in another tab');
    this.name = 'StaleRecordError';
  }
}

/** A change to one record on its own, over the copy this tab read (`readAt`, its writtenAt then). */
export interface RecordEdit {
  folder: string;
  readAt: number;
  brief: Brief;
}

/**
 * Saves records on their own, with no write to the data, so another tab's
 * saves (a hunt's, say) never stand in the way (FRD D24). Guarded as tightly
 * as a data save, in one transaction:
 * - each record must still be the copy this tab read (its writtenAt), else
 *   StaleRecordError, and nothing is written;
 * - a record that is gone (Delete everything in another tab) is a refusal, never
 *   brought back;
 * - the data record is read, never written: when another tab saved it in a newer
 *   format, NewerDataError, and nothing is written.
 */
export async function saveRecordEdits(edits: readonly RecordEdit[]): Promise<void> {
  const database = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      let refusal: Error | null = null;
      const refuse = (error: Error) => {
        refusal = error;
        transaction.abort();
      };
      const run = (index: number) => {
        const edit = edits[index];
        if (!edit) return;
        const found = store.get(recordKey(edit.folder));
        found.onsuccess = () => {
          if (!isApplicationRecord(found.result) || found.result.writtenAt !== edit.readAt) return refuse(new StaleRecordError());
          store.put({ ...found.result, brief: edit.brief, writtenAt: found.result.writtenAt + 1 } satisfies ApplicationRecord, recordKey(edit.folder));
          run(index + 1);
        };
      };
      const data = store.get(RECORD);
      data.onsuccess = () => {
        const saved = data.result as { formatVersion?: number } | undefined;
        if (!saved) return refuse(new StaleRecordError());
        if ((saved.formatVersion ?? 0) > FORMAT_VERSION) return refuse(new NewerDataError());
        run(0);
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('The save failed'));
      transaction.onabort = () => reject(refusal ?? transaction.error ?? new Error('The save was stopped'));
    });
  } finally {
    database.close();
  }
}

/** The stored data's own list of the records that hold a CV version: every text in it, whatever the name. */
function storedCvFolders(saved: unknown): string[] {
  const list = typeof saved === 'object' && saved !== null ? (saved as { cvFolders?: unknown }).cvFolders : undefined;
  return Array.isArray(list) ? list.filter((name): name is string => typeof name === 'string') : [];
}

/** Records written together with the data, in its transaction (FRD D24). */
export interface RecordChange {
  /**
   * New records. The whole save is refused when a key is already used. `cv` is a backup's own CV version
   * coming in with its application (see `replace`); a record made any other way starts with none.
   */
  create?: { folder: string; posting: Posting; brief?: Brief; cv?: CvVersion }[];
  /**
   * Records written over, as the user chose (a backup's copy). `writtenAt` is the
   * count of the copy the change was built from: the whole save is refused when
   * the stored record has moved since (a brief saved on its own in another tab).
   * The post and the brief are written over. The stored record's CV version stays
   * unless the entry carries `cv`, the backup's own version, which then takes its
   * place. Only the import's merge builds an entry with `cv` (backup.ts). Such a
   * version was read by readCv, so its format is sound, and it is never checked
   * against the bank here: it is the user's own file coming back, and cvProblems
   * may find things in it that `saveCv` would refuse (cv-store.ts).
   */
  replace?: { folder: string; posting: Posting; brief?: Brief; cv?: CvVersion; writtenAt?: number }[];
  /**
   * A CV version set on one record, or cleared from it with `null`, over the copy this tab read (`readAt`, its
   * writtenAt then). When the record is gone or has moved since, the whole save is refused with
   * StaleRecordError. The folder joins or leaves the stored data's `cvFolders` in the same save.
   */
  versions?: { folder: string; readAt: number; cv: CvVersion | null }[];
  /**
   * A change to every stored record, made inside the transaction (erasure). Null leaves a record as it is.
   * A record's CV version is never changed here, whatever the patch holds.
   */
  each?: (record: ApplicationRecord) => RecordPatch | null;
  /**
   * Records deleted, by folder: an application the user removed (FR-19.8). Only this browser's own store is
   * touched, never a file. A folder with no record is no error. Deleted before `each` runs, and whatever the
   * record's `writtenAt` is: the user removed the application, a brief saved a moment ago included.
   */
  remove?: string[];
}

/**
 * The last step of a save: writes the data with the list of the folders that hold a CV version, stamped with the
 * format version its contents need, records included, so an older app refuses data it would be blind to (FRD D24).
 */
function putData(store: IDBObjectStore, data: AppData, holds: ReadonlySet<string>, revision: number): void {
  const records = store.count(recordRange());
  records.onsuccess = () => {
    const { cvFolders: _tabs, ...rest } = data;
    const kept: AppData = holds.size > 0 ? { ...rest, cvFolders: [...holds].sort() } : rest;
    store.put({ ...kept, formatVersion: formatVersionFor(kept, records.result > 0), revision }, RECORD);
  };
}

/**
 * Saves the data over revision `base`, the one this tab last read or wrote, and
 * resolves with the new revision. The check and the writes are one transaction,
 * so no other tab can save in between, and a closed tab never leaves half a
 * save. When the stored revision isn't `base`, or a new record's key is taken,
 * nothing is written and it rejects with `StaleDataError`.
 *
 * Records in `change` are written in the same transaction, each counting its
 * `writtenAt` up, and the records it removes are deleted there too, so a
 * refused save deletes nothing. The data is written last, stamped with the format version its
 * contents need, records included (FRD D24).
 *
 * A CV version is saved only here, never by saveRecordEdits: the save that sets the first one must also stamp
 * the data 7, so both are one transaction. The list the stamp is worked out from, `cvFolders`, is kept here
 * and nowhere else: the stored list, plus each folder a version is set on in this save (by `versions`, or by
 * a `create` or `replace` that carries one), less each one it is cleared from or whose record is removed. The list in `data` is never read, so a tab's copy, however it was
 * built, can't take a record's mark away or add one (FRD D24). (Once a folder is listed, a later save of its
 * version changes no data. A save of the record alone, which only checks that the data still lists the
 * folder, would then do, and would not wait on another tab's hunt. Not built: nothing saves a version often.)
 */
export async function saveData(data: AppData, base: number, change: RecordChange = {}): Promise<number> {
  const database = await open();
  try {
    return await new Promise<number>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      const next = base + 1;
      let refusal: Error | null = null;
      const refuse = (error: Error = new StaleDataError()) => {
        refusal = error;
        transaction.abort();
      };
      // Each step runs when the one before it is done, so the last one sees every record written.
      const steps: ((done: () => void) => void)[] = [];
      for (const { folder, posting, brief, cv } of change.create ?? []) {
        steps.push((done) => {
          const found = store.count(recordKey(folder));
          found.onsuccess = () => {
            if (found.result > 0) return refuse();
            store.put({ folder, posting, ...(brief ? { brief } : {}), ...(cv ? { cv } : {}), writtenAt: 1 } satisfies ApplicationRecord, recordKey(folder));
            done();
          };
        });
      }
      for (const { folder, posting, brief, cv: theirs, writtenAt: builtOn } of change.replace ?? []) {
        steps.push((done) => {
          const old = store.get(recordKey(folder));
          old.onsuccess = () => {
            const stored = isApplicationRecord(old.result) ? old.result : undefined;
            const held = stored?.writtenAt;
            if (builtOn !== undefined && held !== builtOn) return refuse();
            const writtenAt = held !== undefined ? held + 1 : 1;
            // The backup's own CV version takes the place of this browser's. With none in the entry, this
            // browser's stays (the data's cvFolders still lists it): a backup's silence deletes nothing. It was
            // chosen against the post and brief written over here, so its `backs` may name requirements the
            // new brief doesn't hold: nothing reads `backs` as evidence (FRD §11.8).
            const cv = theirs ? { cv: theirs } : stored && stored.cv !== undefined ? { cv: stored.cv } : {};
            store.put({ folder, posting, ...(brief ? { brief } : {}), ...cv, writtenAt } satisfies ApplicationRecord, recordKey(folder));
            done();
          };
        });
      }
      for (const folder of change.remove ?? []) {
        steps.push((done) => {
          const gone = store.delete(recordKey(folder));
          gone.onsuccess = () => done();
        });
      }
      for (const { folder, readAt, cv } of change.versions ?? []) {
        steps.push((done) => {
          const found = store.get(recordKey(folder));
          found.onsuccess = () => {
            if (!isApplicationRecord(found.result) || found.result.writtenAt !== readAt) return refuse(new StaleRecordError());
            const { cv: _held, ...rest } = found.result;
            store.put({ ...rest, ...(cv ? { cv } : {}), writtenAt: readAt + 1 } satisfies ApplicationRecord, recordKey(folder));
            done();
          };
        });
      }
      const each = change.each;
      if (each) {
        steps.push((done) => {
          const all = store.getAll(recordRange());
          all.onsuccess = () => {
            for (const record of all.result) {
              if (!isApplicationRecord(record)) continue;
              const patch = each(record);
              if (!patch) continue;
              // Only `versions` changes a CV version: one a patch carries is left out, so the record's stays.
              const { cv: _never, ...allowed } = patch as RecordPatch & { cv?: unknown };
              store.put({ ...record, ...allowed, writtenAt: record.writtenAt + 1 } satisfies ApplicationRecord, recordKey(record.folder));
            }
            done();
          };
        });
      }
      /** The folders the stored data lists as holding a CV version, as read at the start of this save. */
      let listed: string[] = [];
      steps.push(() => {
        const holds = new Set(listed);
        // A record made or written over with a backup's version holds one now. One written over with none
        // keeps what it held, so its place in the list stays as it was.
        for (const { folder, cv } of [...(change.create ?? []), ...(change.replace ?? [])]) if (cv) holds.add(folder);
        for (const { folder, cv } of change.versions ?? []) {
          if (cv) holds.add(folder);
          else holds.delete(folder);
        }
        for (const folder of change.remove ?? []) holds.delete(folder);
        putData(store, data, holds, next);
      });
      const run = (index: number) => steps[index]?.(() => run(index + 1));

      const read = store.get(RECORD);
      read.onsuccess = () => {
        if (revisionOf(read.result) !== base) return refuse();
        listed = storedCvFolders(read.result);
        run(0);
      };
      transaction.oncomplete = () => resolve(next);
      transaction.onerror = () => reject(transaction.error ?? new Error('The save failed'));
      transaction.onabort = () => reject(refusal ?? transaction.error ?? new Error('The save was stopped'));
    });
  } finally {
    database.close();
  }
}

/**
 * Takes in what was left outside the store, once (left-notes.ts). `take` gets the saved data and which of `ids` no take
 * has had before. Those ids, and the data when it changed, are written in one transaction, so two tabs that open
 * together, or one that stops halfway, never take the same thing twice. The data is written as a save writes it. With
 * no data there is nothing to write to, and nothing is. Null when the data is in a newer format: nothing is taken.
 */
export async function takeOnce<News>(
  ids: readonly string[],
  take: (saved: AppData | null, fresh: ReadonlySet<string>) => { data: AppData | null; news: News },
): Promise<{ wrote: boolean; news: News } | null> {
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      let outcome: { wrote: boolean; news: News } | null = null;
      const list = store.get(TAKEN_RECORD);
      const read = store.get(RECORD);
      read.onsuccess = () => {
        const stored = read.result as AppData | undefined;
        if (stored && stored.formatVersion > FORMAT_VERSION) return;
        const before = Array.isArray(list.result) ? (list.result as unknown[]) : [];
        const fresh = new Set(ids.filter((id) => !before.includes(id)));
        const saved = stored ? withDefaults(stored) : null;
        const { data, news } = take(saved, fresh);
        const wrote = data !== null && data !== saved;
        if (wrote) putData(store, data, new Set(storedCvFolders(stored)), revisionOf(stored) + 1);
        if (saved && fresh.size > 0) store.put([...before, ...fresh].slice(-TAKEN_KEPT), TAKEN_RECORD);
        outcome = { wrote, news };
      };
      transaction.oncomplete = () => resolve(outcome);
      transaction.onerror = () => reject(transaction.error ?? new Error('The save failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('The save was stopped'));
    });
  } finally {
    database.close();
  }
}

/** One application's record, with the revision of the data it was read with, in one read (FRD D24). */
export async function loadApplicationRecord(folder: string): Promise<{ revision: number; record: ApplicationRecord | null }> {
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readonly');
      const store = transaction.objectStore(STORE);
      const data = store.get(RECORD);
      const record = store.get(recordKey(folder));
      transaction.oncomplete = () => resolve({ revision: revisionOf(data.result), record: isApplicationRecord(record.result) ? record.result : null });
      transaction.onerror = () => reject(transaction.error ?? new Error('The read failed'));
      // As in loadSavedState: a read the browser stops may fire this alone.
      transaction.onabort = () => reject(transaction.error ?? new Error('The read was stopped'));
    });
  } finally {
    database.close();
  }
}

/** Every application record. */
export async function loadApplicationRecords(): Promise<ApplicationRecord[]> {
  return (await loadSavedState()).records;
}

/**
 * The saved data and every application record, in one read, so a backup holds
 * one save and never rows from one with posts from another. Data from a newer
 * version is refused, as by loadData.
 */
export async function loadSavedState(): Promise<{ data: AppData | null; records: ApplicationRecord[] }> {
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readonly');
      const store = transaction.objectStore(STORE);
      const data = store.get(RECORD);
      const all = store.getAll(recordRange());
      transaction.oncomplete = () => {
        const saved = data.result as AppData | undefined;
        if (saved && saved.formatVersion > FORMAT_VERSION) return reject(new NewerDataError());
        resolve({ data: saved ? withDefaults(saved) : null, records: (all.result as unknown[]).filter(isApplicationRecord) });
      };
      transaction.onerror = () => reject(transaction.error ?? new Error('The read failed'));
      // One stopped after its requests were answered fires no error, and a caller would wait on it for good.
      transaction.onabort = () => reject(transaction.error ?? new Error('The read was stopped'));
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

/**
 * The keys record as one read gave it: `raw`, as it is stored (undefined when there is none), and what that is: plain
 * keys, or keys sealed with the key passphrase (FR-10.4).
 */
export type KeyRecord = { raw: unknown } & ({ kind: 'plain'; keys: StoredKeys } | { kind: 'sealed'; sealed: SealedKeys } | { kind: 'damaged' });

export function readKeyRecord(raw: unknown): KeyRecord {
  if (isSealedKeys(raw)) return { kind: 'sealed', raw, sealed: raw };
  // Encrypted keys that can't be read any more: never taken as plain keys, never written over quietly.
  if (isDamagedSealedKeys(raw)) return { kind: 'damaged', raw };
  const keys: StoredKeys = {};
  for (const [id, value] of typeof raw === 'object' && raw !== null ? Object.entries(raw) : []) {
    if (isKeyId(id) && typeof value === 'string' && value) keys[id] = value;
  }
  return { kind: 'plain', raw, keys };
}

export async function loadKeyRecord(): Promise<KeyRecord> {
  return readKeyRecord(await transact<unknown>('readonly', (store) => store.get(KEYS_RECORD)));
}

/** Thrown when the stored keys are no longer the ones the write was made from: another tab changed them. Nothing was written. */
export class StaleKeysError extends Error {
  constructor() {
    super('The keys were changed in another tab');
    this.name = 'StaleKeysError';
  }
}

/**
 * Stores the keys, plain or sealed, over the record `over` (as it is stored, undefined for none), checked by value in
 * the same transaction. The passphrase and the AES key are never stored.
 */
export async function writeKeyRecord(next: StoredKeys | SealedKeys, over: unknown): Promise<void> {
  const database = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      let stale = false;
      const read = store.get(KEYS_RECORD);
      read.onsuccess = () => {
        stale = stable(read.result) !== stable(over);
        if (stale) transaction.abort();
        else store.put(next, KEYS_RECORD);
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('The save failed'));
      transaction.onabort = () => reject(stale ? new StaleKeysError() : (transaction.error ?? new Error('The save was stopped')));
    });
  } finally {
    database.close();
  }
}

/**
 * The linked folder's handle (FR-9.3), in its own record, never in AppData, so it is
 * never in a backup. It's a permission, not data. Delete everything clears it too.
 */
export async function loadFolderHandle(): Promise<unknown> {
  return transact<unknown>('readonly', (store) => store.get(FOLDER_RECORD));
}

/** What this browser last settled with its linked folder (see folder-sync.ts). Kept here, so loading it loads nothing else. */
export interface FolderBase {
  /** bank.json. */
  bank: string | null;
  /** Each applications.csv row, by its folder name. */
  rows: Record<string, string>;
  /** Each posting.md, by its folder name. */
  posts: Record<string, string>;
  /** Each brief.json, by its folder name, in the form it was read (before checkBrief). */
  briefs: Record<string, string>;
  /** Each cv.json, by its folder name, in the form writeCv gives what was read. */
  cvs: Record<string, string>;
}

export const emptyBase = (): FolderBase => ({ bank: null, rows: {}, posts: {}, briefs: {}, cvs: {} });

export function isFolderBase(value: unknown): value is FolderBase {
  if (typeof value !== 'object' || value === null) return false;
  const base = value as Partial<FolderBase>;
  const isMap = (map: unknown) => typeof map === 'object' && map !== null && Object.values(map).every((hash) => typeof hash === 'string');
  // A base stored before briefs, or before CV versions, were carried has none: read as {} (loadFolderBase).
  return (
    (base.bank === null || typeof base.bank === 'string') &&
    isMap(base.rows) &&
    isMap(base.posts) &&
    (base.briefs === undefined || isMap(base.briefs)) &&
    (base.cvs === undefined || isMap(base.cvs)) &&
    // The id of the link they belong to (StoredLink). None on one stored before links had ids.
    ['undefined', 'string'].includes(typeof (value as { link?: unknown }).link)
  );
}

/**
 * The folder linked now: its handle, and what was last settled with it (folder-sync.ts), told apart from any other link
 * by an id of its own. Another tab can unlink the folder or link another one at any moment, and a handle can't be
 * compared inside a transaction. The id is stored beside the settled copies, and never in a backup.
 */
export interface StoredLink {
  /** Undefined when no folder is linked. */
  handle: unknown;
  /** Null for a link stored before links had ids. */
  id: string | null;
  base: FolderBase;
}

const linkId = (saved: unknown): string | null => (isFolderBase(saved) ? ((saved as { link?: string }).link ?? null) : null);

/** The linked folder's handle, its link's id and its settled copies, from one read. */
export async function loadLink(): Promise<StoredLink> {
  let handle: IDBRequest<unknown> | undefined;
  const saved = await transact<unknown>('readonly', (store) => {
    handle = store.get(FOLDER_RECORD);
    return store.get(FOLDER_SYNC_RECORD);
  });
  const base = isFolderBase(saved) ? { bank: saved.bank, rows: saved.rows, posts: saved.posts, briefs: saved.briefs ?? {}, cvs: saved.cvs ?? {} } : emptyBase();
  return { handle: handle?.result ?? undefined, id: linkId(saved), base };
}

/** Links a folder: its handle and an empty list of settled copies, in one transaction. Returns the new link's id. */
export async function saveLink(handle: unknown): Promise<string> {
  const link = crypto.randomUUID();
  await transact('readwrite', (store) => {
    // First: a handle that can't be stored throws here, with nothing of the link before it touched.
    store.put(handle, FOLDER_RECORD);
    return store.put({ ...emptyBase(), link }, FOLDER_SYNC_RECORD);
  });
  return link;
}

/** Runs `change` only while a folder is linked by the link `id`, checked in the same transaction. False: nothing was written. */
async function whileLinked(id: string | null, change: (store: IDBObjectStore) => void): Promise<boolean> {
  const database = await open();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      let linked = false;
      const handle = store.get(FOLDER_RECORD);
      const saved = store.get(FOLDER_SYNC_RECORD);
      saved.onsuccess = () => {
        linked = handle.result != null && linkId(saved.result) === id;
        if (linked) change(store);
      };
      transaction.oncomplete = () => resolve(linked);
      transaction.onerror = () => reject(transaction.error ?? new Error('The save failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('The save was stopped'));
    });
  } finally {
    database.close();
  }
}

/** Stores what was settled with the folder linked by `id`. False when that link is gone: nothing was stored. */
export async function saveFolderBase(base: FolderBase, id: string | null): Promise<boolean> {
  return whileLinked(id, (store) => store.put(id === null ? base : { ...base, link: id }, FOLDER_SYNC_RECORD));
}

/**
 * Unlink: drops the app's handle, and the settled copies with it. The folder and its files are left as they are. False
 * when the link `id` is gone, so another tab's link is never dropped.
 */
export async function clearLink(id: string | null): Promise<boolean> {
  return whileLinked(id, (store) => {
    store.delete(FOLDER_SYNC_RECORD);
    store.delete(FOLDER_RECORD);
  });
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
