// How loading behaves when the browser won't store data. Tests run in Node,
// which has no IndexedDB, so each test puts in a stand-in.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import { fakeIndexedDb } from '@/fixtures/idb';
import type { Posting } from '@/core/posting';
import type { Brief } from '@/core/brief';
import { applyInMemory, editInMemory } from './memory-records';
import { TabSync } from './tab-sync';
import { emptyData, FORMAT_VERSION, type AppData } from './data';
import { newPassphrase, sealKeys } from '@/core/key-crypto';
import { clearLink, emptyBase, loadApplicationRecord, loadApplicationRecords, loadData, loadLink, loadSavedState, saveFolderBase, saveLink, saveRecordEdits, StaleRecordError, loadKeyRecord, NewerDataError, recordKey, revisionOf, saveData, StaleDataError, StorageBlockedError } from './storage';

/** A stand-in for `indexedDB.open` that fails the way a blocking browser does. */
function failingOpen(error: DOMException): Pick<IDBFactory, 'open'> {
  return {
    open: () => {
      const request = { error } as unknown as IDBOpenDBRequest;
      queueMicrotask(() => request.onerror?.(new Event('error')));
      return request;
    },
  };
}

/** A stand-in that opens, and holds one saved record. */
function openWith(saved: unknown): Pick<IDBFactory, 'open'> {
  const store = {
    get: () => {
      const request = { result: saved } as IDBRequest;
      return request;
    },
  };
  const database = {
    transaction: () => {
      const transaction = { objectStore: () => store } as unknown as IDBTransaction;
      queueMicrotask(() => transaction.oncomplete?.(new Event('complete')));
      return transaction;
    },
    close: () => {},
  };
  return {
    open: () => {
      const request = { result: database } as unknown as IDBOpenDBRequest;
      queueMicrotask(() => request.onsuccess?.(new Event('success')));
      return request;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loading saved data', () => {
  it('reports blocked storage when there is no IndexedDB at all', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(loadData()).rejects.toBeInstanceOf(StorageBlockedError);
  });

  it('reports blocked storage when opening throws (site data blocked)', async () => {
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new DOMException('denied', 'SecurityError');
      },
    });
    await expect(loadData()).rejects.toBeInstanceOf(StorageBlockedError);
  });

  it('reports blocked storage when opening fails (user denied permission)', async () => {
    vi.stubGlobal('indexedDB', failingOpen(new DOMException('The user denied permission', 'UnknownError')));
    await expect(loadData()).rejects.toBeInstanceOf(StorageBlockedError);
  });

  it('refuses data from a newer version of the app', async () => {
    vi.stubGlobal('indexedDB', openWith({ formatVersion: 99, leads: [], settings: {}, runs: [] }));
    await expect(loadData()).rejects.toBeInstanceOf(NewerDataError);
  });

  it('fills in the profile for data saved before it existed', async () => {
    vi.stubGlobal('indexedDB', openWith({ formatVersion: 1, leads: [], settings: { welcomeDone: true }, runs: [] }));
    const data = await loadData();
    expect(data?.profile).toBeNull();
    expect(data?.settings.welcomeDone).toBe(true);
    expect(data?.settings.dailyTarget).toBe(20);
  });

  it('returns null on a first visit', async () => {
    vi.stubGlobal('indexedDB', openWith(undefined));
    expect(await loadData()).toBeNull();
  });
});

describe('loading keys', () => {
  it('keeps only known providers with a key', async () => {
    vi.stubGlobal('indexedDB', openWith({ gemini: 'key-a', openrouter: 5, someone: 'key-b', anthropic: '' }));
    expect(await loadKeyRecord()).toMatchObject({ kind: 'plain', keys: { gemini: 'key-a' } });
  });

  it('has no keys on a first visit', async () => {
    vi.stubGlobal('indexedDB', openWith(undefined));
    expect(await loadKeyRecord()).toEqual({ kind: 'plain', raw: undefined, keys: {} });
  });
});

describe('saved display settings', () => {
  it('falls back to the defaults when the saved theme or text size is unknown', async () => {
    vi.stubGlobal('indexedDB', openWith({ formatVersion: 1, leads: [], settings: { display: { theme: 'neon', textSize: 'huge' } }, runs: [] }));
    expect((await loadData())?.settings.display).toEqual({ theme: 'system', textSize: 'normal' });
  });
});

/**
 * A stand-in that holds one record across transactions, with a readwrite
 * transaction that reads, writes and can be aborted, like IndexedDB's.
 */
function memoryDatabase(initial: unknown): { factory: Pick<IDBFactory, 'open'>; record: () => unknown } {
  const idb = fakeIndexedDb(initial === undefined ? {} : { data: initial });
  vi.stubGlobal('IDBKeyRange', idb.keyRange);
  return { factory: idb.factory as unknown as Pick<IDBFactory, 'open'>, record: () => idb.records.get('data') };
}

describe('reading the application records', () => {
  it.each([
    { what: 'every record', read: () => loadApplicationRecords() },
    { what: 'one record', read: () => loadApplicationRecord('2026-11-30-acme-engineer') },
  ])('fails when the browser stops the read of $what with no error of its own, and never waits for good', async ({ read }) => {
    const idb = fakeIndexedDb({ data: emptyData() });
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    // 'abort' fires alone, with no 'error' before it.
    const open = () => {
      const request = idb.factory.open();
      const { transaction } = request.result;
      return Object.assign(request, {
        result: {
          ...request.result,
          transaction: () => {
            const made = transaction();
            setTimeout(() => made.abort(), 0);
            return made;
          },
        },
      });
    };
    vi.stubGlobal('indexedDB', { open });
    const waited = new Promise((resolve) => setTimeout(() => resolve('still waiting'), 200));
    await expect(Promise.race([read(), waited])).rejects.toThrow('The read was stopped');
  });
});

describe('saving over another tab (NFR-7)', () => {
  const data = (marker: string): AppData => ({ ...emptyData(), notes: marker }) as unknown as AppData;

  it('writes when the stored revision is the one this tab has, and counts it up', async () => {
    const memory = memoryDatabase({ ...emptyData(), revision: 4 });
    vi.stubGlobal('indexedDB', memory.factory);
    expect(await saveData(data('mine'), 4)).toBe(5);
    expect(memory.record()).toMatchObject({ notes: 'mine', revision: 5 });
  });

  it('refuses to write over a newer save from another tab, and leaves it as it is', async () => {
    const theirs = { ...emptyData(), notes: 'theirs', revision: 4 };
    const memory = memoryDatabase(theirs);
    vi.stubGlobal('indexedDB', memory.factory);
    await expect(saveData(data('stale'), 3)).rejects.toBeInstanceOf(StaleDataError);
    expect(memory.record()).toBe(theirs);
  });

  it('refuses to bring data back after another tab deleted everything', async () => {
    const memory = memoryDatabase(undefined);
    vi.stubGlobal('indexedDB', memory.factory);
    await expect(saveData(data('stale'), 7)).rejects.toBeInstanceOf(StaleDataError);
    expect(memory.record()).toBeUndefined();
  });

  it('makes the first save on a first visit', async () => {
    const memory = memoryDatabase(undefined);
    vi.stubGlobal('indexedDB', memory.factory);
    expect(await saveData(data('first'), 0)).toBe(1);
    expect(revisionOf(memory.record())).toBe(1);
  });

  it('reads the revision of data from before revisions as 0', () => {
    expect(revisionOf({ formatVersion: 1 })).toBe(0);
    expect(revisionOf({ revision: -2 })).toBe(0);
    expect(revisionOf({ revision: 'five' })).toBe(0);
    expect(revisionOf(null)).toBe(0);
    expect(revisionOf({ revision: 9 })).toBe(9);
  });
});

describe('the keys record (FR-10.4)', () => {
  it('reads plain keys as plain, and sealed keys as sealed without opening them', async () => {
    vi.stubGlobal('indexedDB', openWith({ gemini: 'test-key-not-real-0000' }));
    expect(await loadKeyRecord()).toEqual({ kind: 'plain', raw: { gemini: 'test-key-not-real-0000' }, keys: { gemini: 'test-key-not-real-0000' } });

    const sealed = await sealKeys({ gemini: 'test-key-not-real-0000' }, await newPassphrase('correct horse', 1_000));
    vi.stubGlobal('indexedDB', openWith(sealed));
    const record = await loadKeyRecord();
    expect(record.kind).toBe('sealed');
    expect(JSON.stringify(record)).not.toContain('test-key-not-real');
  });

  it('reads a damaged sealed record as damaged, never as plain keys', async () => {
    const sealed = await sealKeys({ gemini: 'test-key-not-real-0000' }, await newPassphrase('correct horse', 1_000));
    vi.stubGlobal('indexedDB', openWith({ ...sealed, salt: '!!not base64!!' }));
    expect(await loadKeyRecord()).toEqual({ kind: 'damaged', raw: { ...sealed, salt: '!!not base64!!' } });
  });

  it('never reads a sealed record as plain keys', async () => {
    const sealed = await sealKeys({ gemini: 'test-key-not-real-0000' }, await newPassphrase('correct horse', 1_000));
    vi.stubGlobal('indexedDB', openWith(sealed));
    expect(await loadKeyRecord()).toEqual({ kind: 'sealed', raw: sealed, sealed });
  });
});

describe('the format version each save is stamped with (FRD §11.4, D24)', () => {
  it('stamps 1 with no bank, 2 with one, and 1 again when the bank goes, whatever the copy in memory says', async () => {
    const memory = memoryDatabase({ ...emptyData(), revision: 1 });
    vi.stubGlobal('indexedDB', memory.factory);
    await saveData({ ...emptyData(), formatVersion: 2 }, 1);
    expect(memory.record()).toMatchObject({ formatVersion: 1 });
    await saveData({ ...emptyData(), bank: sampleBank() }, 2);
    expect(memory.record()).toMatchObject({ formatVersion: 2, bank: sampleBank() });
    await saveData({ ...emptyData(), formatVersion: 2, bank: null }, 3);
    expect(memory.record()).toMatchObject({ formatVersion: 1 });
  });

  it('opens data with a bank, and refuses data newer than this app reads', async () => {
    vi.stubGlobal('indexedDB', openWith({ ...emptyData(), formatVersion: 2, bank: sampleBank() }));
    expect((await loadData())?.bank).toEqual(sampleBank());
    vi.stubGlobal('indexedDB', openWith({ ...emptyData(), formatVersion: FORMAT_VERSION + 1 }));
    await expect(loadData()).rejects.toBeInstanceOf(NewerDataError);
  });

  it('reads data saved before the bank as having none', async () => {
    vi.stubGlobal('indexedDB', openWith({ formatVersion: 1, leads: [], settings: {}, runs: [] }));
    expect((await loadData())?.bank).toBeNull();
  });
});

describe('application records, saved with the data (FRD D24)', () => {
  const posting = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });
  const setUp = (initial: Record<string, unknown> = { data: { ...emptyData(), revision: 1 } }) => {
    const idb = fakeIndexedDb(initial);
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    return idb;
  };

  it('writes a new record and its row in one transaction, at format version 2', async () => {
    const idb = setUp();
    const row = { row: { folder: '2026-11-30-acme-engineer' }, extraFields: [], needsReview: [] } as never;
    expect(await saveData({ ...emptyData(), applications: [row] }, 1, { create: [{ folder: '2026-11-30-acme-engineer', posting: posting('One') }] })).toBe(2);
    expect(idb.records.get(recordKey('2026-11-30-acme-engineer'))).toEqual({ folder: '2026-11-30-acme-engineer', posting: posting('One'), writtenAt: 1 });
    expect(idb.records.get('data')).toMatchObject({ formatVersion: 2, revision: 2 });
    expect(await loadApplicationRecord('2026-11-30-acme-engineer')).toEqual({ revision: 2, record: { folder: '2026-11-30-acme-engineer', posting: posting('One'), writtenAt: 1 } });
  });

  it('refuses the whole save, row and record, when the data is stale', async () => {
    const idb = setUp({ data: { ...emptyData(), revision: 3 } });
    await expect(saveData(emptyData(), 2, { create: [{ folder: 'f', posting: posting('One') }] })).rejects.toBeInstanceOf(StaleDataError);
    expect(idb.records.has(recordKey('f'))).toBe(false);
    expect(idb.records.get('data')).toMatchObject({ revision: 3 });
  });

  it('refuses the whole save when the key of a new record is taken, even by a record with no row', async () => {
    const idb = setUp({ data: { ...emptyData(), revision: 1 }, [recordKey('f')]: { folder: 'f', posting: posting('Theirs'), writtenAt: 4 } });
    await expect(saveData({ ...emptyData(), bank: sampleBank() }, 1, { create: [{ folder: 'f', posting: posting('Mine') }] })).rejects.toBeInstanceOf(StaleDataError);
    expect(idb.records.get(recordKey('f'))).toMatchObject({ posting: { text: 'Theirs' }, writtenAt: 4 });
    expect(idb.records.get('data')).toMatchObject({ revision: 1 });
  });

  it('changes every record in the transaction, counting writtenAt up only where something changed', async () => {
    const idb = setUp({
      data: { ...emptyData(), revision: 1 },
      [recordKey('a')]: { folder: 'a', posting: posting('Jane'), writtenAt: 2 },
      [recordKey('b')]: { folder: 'b', posting: posting('Other'), writtenAt: 5 },
    });
    await saveData(emptyData(), 1, { each: (record) => (record.posting.text === 'Jane' ? { posting: posting('(removed)') } : null) });
    expect(idb.records.get(recordKey('a'))).toMatchObject({ posting: { text: '(removed)' }, writtenAt: 3 });
    expect(idb.records.get(recordKey('b'))).toMatchObject({ posting: { text: 'Other' }, writtenAt: 5 });
  });

  it('stamps version 2 for a record with no row, and 1 with no CV data at all', async () => {
    const idb = setUp({ data: { ...emptyData(), revision: 1 }, [recordKey('a')]: { folder: 'a', posting: posting('Orphan'), writtenAt: 1 } });
    await saveData({ ...emptyData(), formatVersion: 1 }, 1);
    expect(idb.records.get('data')).toMatchObject({ formatVersion: 2 });
    idb.records.delete(recordKey('a'));
    await saveData({ ...emptyData(), formatVersion: 2 }, 2);
    expect(idb.records.get('data')).toMatchObject({ formatVersion: 1 });
  });

  it('replaces a record as asked, counting writtenAt up, and reads every record back', async () => {
    setUp({ data: { ...emptyData(), revision: 1 }, [recordKey('a')]: { folder: 'a', posting: posting('Mine'), writtenAt: 2 } });
    await saveData(emptyData(), 1, { replace: [{ folder: 'a', posting: posting('Backup') }] });
    expect(await loadApplicationRecords()).toEqual([{ folder: 'a', posting: posting('Backup'), writtenAt: 3 }]);
  });
});

describe('reading what is saved for a backup (one read)', () => {
  it('gives the data and every record from the same read, and refuses data from a newer app', async () => {
    const idb = fakeIndexedDb({ data: { ...emptyData(), revision: 4, formatVersion: 2 }, [recordKey('a')]: { folder: 'a', posting: { link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text: 'One' }, writtenAt: 1 } });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    const saved = await loadSavedState();
    expect(saved.data).toMatchObject({ revision: 4 });
    expect(saved.records.map((record) => record.folder)).toEqual(['a']);
    idb.records.set('data', { ...emptyData(), formatVersion: FORMAT_VERSION + 1 });
    await expect(loadSavedState()).rejects.toBeInstanceOf(NewerDataError);
  });
});

describe('a brief saved on its own (the record-only path, FRD D24)', () => {
  const FOLDER = '2026-11-30-acme-engineer';
  const post = { link: '', source: 'paste' as const, receivedAt: '2026-11-30T09:00:00.000Z', text: 'We need 3+ years of React.' };
  const brief = (label: string): Brief => ({ requirements: [{ id: 'q1', kind: 'must', label, quote: '3+ years of React', skills: [] }], knockouts: [] });
  const setUp = (data: Record<string, unknown> = { ...emptyData(), formatVersion: 2, revision: 1 }) => {
    const idb = fakeIndexedDb({ data, [recordKey(FOLDER)]: { folder: FOLDER, posting: post, writtenAt: 1 } });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    return idb;
  };

  it('(a) refuses a save over a copy another tab changed since, and keeps that tab\'s brief', async () => {
    const idb = setUp();
    // Both tabs read the record at writtenAt 1; tab B saves first.
    await saveRecordEdits([{ folder: FOLDER, readAt: 1, brief: brief('Tab B') }]);
    await expect(saveRecordEdits([{ folder: FOLDER, readAt: 1, brief: brief('Tab A') }])).rejects.toBeInstanceOf(StaleRecordError);
    expect(idb.records.get(recordKey(FOLDER))).toMatchObject({ brief: brief('Tab B'), writtenAt: 2 });
  });

  it('(b) lands after 20 saves of the data from another tab, since it reads no data revision', async () => {
    const idb = setUp();
    for (let revision = 1; revision <= 20; revision++) await saveData({ ...emptyData(), huntInProgress: null }, revision);
    await saveRecordEdits([{ folder: FOLDER, readAt: 1, brief: brief('Mine') }]);
    expect(idb.records.get(recordKey(FOLDER))).toMatchObject({ brief: brief('Mine'), writtenAt: 2 });
    expect(idb.records.get('data')).toMatchObject({ revision: 21 });
  });

  it('(c) refuses a save over a copy read before an erasure, and keeps the scrubbed one', async () => {
    const idb = setUp();
    await saveData(emptyData(), 1, { each: () => ({ brief: brief('(removed)') }) });
    await expect(saveRecordEdits([{ folder: FOLDER, readAt: 1, brief: brief('Jane Doe') }])).rejects.toBeInstanceOf(StaleRecordError);
    expect(idb.records.get(recordKey(FOLDER))).toMatchObject({ brief: brief('(removed)'), writtenAt: 2 });
  });

  it('(d) refuses a save after Delete everything, and never brings the record back', async () => {
    const idb = setUp();
    idb.records.clear();
    await expect(saveRecordEdits([{ folder: FOLDER, readAt: 1, brief: brief('Mine') }])).rejects.toBeInstanceOf(StaleRecordError);
    expect(idb.records.size).toBe(0);
  });

  it('(e) refuses a save over data in a newer format: the newer event fires once, nothing is written', async () => {
    const idb = setUp({ ...emptyData(), formatVersion: FORMAT_VERSION + 1, revision: 5 });
    let newer = 0;
    const sync = new TabSync({ load: loadData, save: saveData, saveRecords: saveRecordEdits }, { replace: () => {}, dropped: () => {}, newer: () => (newer += 1) });
    expect(await sync.writeRecords([{ folder: FOLDER, readAt: 1, brief: brief('Mine') }])).toBe('newer');
    expect(await sync.writeRecords([{ folder: FOLDER, readAt: 1, brief: brief('Again') }])).toBe('newer');
    expect(newer).toBe(1);
    expect(idb.records.get(recordKey(FOLDER))).toEqual({ folder: FOLDER, posting: post, writtenAt: 1 });
  });

  it('in memory, with saving off, by the same rule', () => {
    const records = new Map([[FOLDER, { folder: FOLDER, posting: post, writtenAt: 1 }]]);
    expect(editInMemory(records, [{ folder: FOLDER, readAt: 1, brief: brief('Mine') }])).toBe(true);
    expect(editInMemory(records, [{ folder: FOLDER, readAt: 1, brief: brief('Stale') }])).toBe(false);
    expect(editInMemory(records, [{ folder: 'gone', readAt: 1, brief: brief('Gone') }])).toBe(false);
    expect(records.get(FOLDER)).toMatchObject({ brief: brief('Mine'), writtenAt: 2 });
  });
});

describe('a backup replace built on a record that has moved since (FIX 2)', () => {
  it('is refused when a brief was saved on its own in between, and the newer brief stays', async () => {
    const FOLDER = '2026-11-30-acme-engineer';
    const post = { link: '', source: 'paste' as const, receivedAt: '2026-11-30T09:00:00.000Z', text: 'We need 3+ years of React.' };
    const brief = (label: string): Brief => ({ requirements: [{ id: 'q1', kind: 'must', label, quote: '3+ years of React', skills: [] }], knockouts: [] });
    const idb = fakeIndexedDb({ data: { ...emptyData(), formatVersion: 2, revision: 1 }, [recordKey(FOLDER)]: { folder: FOLDER, posting: post, brief: brief('v1'), writtenAt: 1 } });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    // The import read the held record at writtenAt 1; then another tab saved the brief on its own.
    await saveRecordEdits([{ folder: FOLDER, readAt: 1, brief: brief('v2') }]);
    await expect(saveData(emptyData(), 1, { replace: [{ folder: FOLDER, posting: { ...post, text: 'A new post.' }, brief: brief('v1'), writtenAt: 1 }] })).rejects.toBeInstanceOf(StaleDataError);
    expect(idb.records.get(recordKey(FOLDER))).toMatchObject({ brief: brief('v2'), writtenAt: 2, posting: post });
  });

  it('in memory too', () => {
    const FOLDER = 'f';
    const post = { link: '', source: 'paste' as const, receivedAt: '2026-11-30T09:00:00.000Z', text: 'x' };
    const records = new Map([[FOLDER, { folder: FOLDER, posting: post, writtenAt: 2 }]]);
    expect(applyInMemory(records, { replace: [{ folder: FOLDER, posting: { ...post, text: 'y' }, writtenAt: 1 }] })).toBe(false);
    expect(records.get(FOLDER)?.posting.text).toBe('x');
  });
});

describe('the folder link', () => {
  const SETTLED = { ...emptyBase(), bank: 'hash-of-the-bank' };
  const held = (sync: unknown = { ...SETTLED, link: 'one' }) => {
    const idb = fakeIndexedDb({ data: emptyData(), folder: { name: 'jobs' }, 'folder-sync': sync });
    vi.stubGlobal('indexedDB', idb.factory);
    return idb;
  };
  const link = (idb: ReturnType<typeof held>) => ({ folder: idb.records.get('folder'), sync: idb.records.get('folder-sync') });

  it('is stored with nothing settled and an id of its own, in one write, and read back in one', async () => {
    const idb = held();
    const id = await saveLink({ name: 'other' });
    expect(idb.transactions()).toBe(1);
    expect(link(idb)).toEqual({ folder: { name: 'other' }, sync: { ...emptyBase(), link: id } });
    expect(await loadLink()).toEqual({ handle: { name: 'other' }, id, base: emptyBase() });
    expect(idb.transactions()).toBe(2);
    expect(await saveLink({ name: 'other' })).not.toBe(id);
  });

  it('is none where nothing is stored, and has no id where it was stored before links had them', async () => {
    vi.stubGlobal('indexedDB', fakeIndexedDb({}).factory);
    expect(await loadLink()).toEqual({ handle: undefined, id: null, base: emptyBase() });
    for (const sync of [null, SETTLED, { bank: 1 }]) {
      held(sync);
      expect(await loadLink()).toEqual({ handle: { name: 'jobs' }, id: null, base: sync === SETTLED ? SETTLED : emptyBase() });
    }
  });

  it('keeps its id through every Save, which gives a list of settled copies with none in it', async () => {
    const idb = held();
    const id = await saveLink({ name: 'jobs' });
    for (const bank of ['first', 'second']) {
      const { base } = await loadLink();
      expect(base).not.toHaveProperty('link');
      expect(await saveFolderBase({ ...base, bank }, id)).toBe(true);
      expect(link(idb).sync).toEqual({ ...emptyBase(), bank, link: id });
    }
  });

  it('settles copies only for the link they were settled with, and for none once no folder is linked', async () => {
    for (const [sync, id] of [[{ ...SETTLED, link: 'one' }, 'two'], [{ ...SETTLED, link: 'one' }, null], [SETTLED, 'one']] as const) {
      const idb = held(sync);
      expect(await saveFolderBase(emptyBase(), id)).toBe(false);
      expect(link(idb).sync).toEqual(sync);
    }
    // One stored before links had ids is its own link still.
    const older = held(SETTLED);
    expect(await saveFolderBase(emptyBase(), null)).toBe(true);
    expect(link(older).sync).toEqual(emptyBase());
    // Nothing linked: no id there equals none here.
    const none = fakeIndexedDb({ data: emptyData() });
    vi.stubGlobal('indexedDB', none.factory);
    expect(await saveFolderBase(SETTLED, null)).toBe(false);
    expect([...none.records.keys()]).toEqual(['data']);
  });

  it('goes with what was settled with that folder, together, and nothing else', async () => {
    const idb = held();
    expect(await clearLink('one')).toBe(true);
    expect([...idb.records.keys()]).toEqual(['data']);
  });

  it('another tab’s link is never dropped by the id of the one before it', async () => {
    for (const id of ['two', null]) {
      const idb = held();
      expect(await clearLink(id)).toBe(false);
      expect(link(idb)).toEqual({ folder: { name: 'jobs' }, sync: { ...SETTLED, link: 'one' } });
    }
  });

  it('a new link that can’t be stored whole leaves the one before it whole', async () => {
    const idb = held();
    refusing(idb, 'put', 'folder-sync');
    await expect(saveLink({ name: 'other' })).rejects.toThrow('The save was stopped');
    expect(link(idb)).toEqual({ folder: { name: 'jobs' }, sync: { ...SETTLED, link: 'one' } });
  });

  it('an unlink fails when the browser refuses to forget the handle, with what was settled still there too', async () => {
    const idb = held();
    // Only the handle's delete is refused: the other one alone would go through.
    refusing(idb, 'delete', 'folder');
    await expect(clearLink('one')).rejects.toThrow('The save was stopped');
    expect([...idb.records.keys()].sort()).toEqual(['data', 'folder', 'folder-sync']);
  });

  /** A browser that stops the transaction at one change to one record. */
  function refusing(idb: ReturnType<typeof held>, change: 'put' | 'delete', record: string) {
    const open = () => {
      const request = idb.factory.open();
      const { transaction } = request.result;
      return Object.assign(request, {
        result: {
          ...request.result,
          transaction: () => {
            const made = transaction();
            const store = made.objectStore();
            const stops = {
              ...store,
              [change]: (...args: [never, never]) => {
                const asked = (store[change] as (...all: unknown[]) => unknown)(...args);
                if ((change === 'put' ? args[1] : args[0]) === record) made.abort();
                return asked;
              },
            };
            return Object.assign(made, { objectStore: () => stops });
          },
        },
      });
    };
    vi.stubGlobal('indexedDB', { open });
  }
});
