import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APPLICATIONS_CSV_HEADER, type ApplicationRow } from '@/core/applications';
import { emptyBank } from '@/core/bank';
import type { Brief } from '@/core/brief';
import { cvProblems, writeCv, type CvVersion } from '@/core/cv';
import { proposeVersion } from '@/core/cv-propose';
import type { Lead } from '@/core/lead';
import { isDeletableCopy } from '@/core/person-in-files';
import type { Posting } from '@/core/posting';
import { sampleBank } from '@/fixtures/bank';
import { fakeIndexedDb } from '@/fixtures/idb';
import { memFolder } from '@/fixtures/mem-folder';
import { removeFrom } from './application-remove';
import { backupFiles, mergeBackup, readBackupFiles } from './backup';
import { cvChange, cvCheck, cvFormatProblems, cvSaved, saveCvThrough, storedCv, type CvSaveDeps } from './cv-store';
import { emptyData, FILE_FORMAT_VERSION, FORMAT_VERSION, formatVersionFor, withDefaults, type AppApplication, type AppData } from './data';
import { postingErasure } from './erase';
import { writeFolder } from './folder-write';
import { applyInMemory, editInMemory } from './memory-records';
import { applyRetention } from './retention';
import {
  clearData,
  loadApplicationRecords,
  loadData,
  loadSavedState,
  recordKey,
  saveData,
  saveRecordEdits,
  StaleDataError,
  StaleRecordError,
  type ApplicationRecord,
} from './storage';
import { needsRekey, TabSync } from './tab-sync';

// A CV version in an application's record (FR-14.1, FRD D24, §11.4): where it
// lives, what keeps it there, and the stamp that keeps an older app away from it.
// Nothing here is a real person: the bank is the fixture's invented one.

const ACME = '2026-12-01-acme-frontend-engineer';
const BIRCH = '2026-12-02-birch-designer';
const DAY = '2026-12-04';
const JSON_FILE = 'get-me-hired.json';

const enc = (text: string) => new TextEncoder().encode(text);
const dec = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : '');

/** A version that fits the fixture bank: one role in full, one as a line, one project. */
const version = (change: Partial<CvVersion> = {}): CvVersion => ({
  revision: 1,
  bankVersionAt: '2026-12-04T10:00:00.000Z',
  template: 'plain',
  pageBudget: 1,
  touch: 'choose-order',
  headline: 'Frontend engineer',
  summary: { from: 's_main', text: '' },
  sections: ['summary', 'experience', 'projects', 'skills'],
  roles: [
    { id: 'r_own', mode: 'line', facts: [] },
    { id: 'r_acme', mode: 'full', facts: [{ factIds: ['f_acme-checkout'], backs: ['q1'] }] },
  ],
  projects: [{ id: 'p_tide-chart', facts: [{ factIds: ['f_tide-components'], backs: [] }] }],
  skills: [{ name: 'React', shownAs: 'React.js' }],
  waivers: [],
  ...change,
});

const blank = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow;
const app = (folder: string, change: Partial<ApplicationRow> = {}): AppApplication => ({
  row: { ...blank, created_on: folder.slice(0, 10), company: 'Acme', role: 'Frontend engineer', status: 'draft', ats: 'unknown', folder, ...change },
  extraFields: [],
  needsReview: [],
});
const post = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-12-01T09:00:00.000Z', text });
const brief = (label = 'React'): Brief => ({ requirements: [{ id: 'q1', kind: 'must', label, quote: '3+ years of React', skills: [] }], knockouts: [] });
const record = (folder: string, extra: Partial<ApplicationRecord> = {}): ApplicationRecord => ({ folder, posting: post('We need 3+ years of React.'), brief: brief(), writtenAt: 1, ...extra });
const stored = (): AppData => ({ ...emptyData(), bank: sampleBank(), applications: [app(ACME), app(BIRCH, { company: 'Birch' })] });

const setUp = (initial: Record<string, unknown>) => {
  const idb = fakeIndexedDb(initial);
  vi.stubGlobal('indexedDB', idb.factory);
  vi.stubGlobal('IDBKeyRange', idb.keyRange);
  return idb;
};
/** Stored data at revision 1 with both records, neither holding a version. */
const fresh = () => setUp({ data: { ...stored(), formatVersion: 2, revision: 1 }, [recordKey(ACME)]: record(ACME), [recordKey(BIRCH)]: record(BIRCH) });
/** The same, with a version on ACME, saved the way the app saves one. */
const withVersion = async () => {
  const idb = fresh();
  await saveData(stored(), 1, cvChange(ACME, 1, version()));
  return idb;
};
const dataIn = (idb: ReturnType<typeof setUp>) => idb.records.get('data') as AppData & { revision: number };
const recordIn = (idb: ReturnType<typeof setUp>, folder: string) => idb.records.get(recordKey(folder)) as ApplicationRecord;
const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the fixture', () => {
  it('is a version the bank has nothing against', () => {
    expect(cvProblems(version(), sampleBank())).toEqual([]);
  });
});

describe('reading what a record holds as its version (storedCv)', () => {
  it('says none for a record with no version', () => {
    expect(storedCv(record(ACME))).toEqual({ kind: 'none' });
    expect(storedCv({ cv: undefined })).toEqual({ kind: 'none' });
  });

  it('gives a stored version back as a copy, and leaves the record as it is', () => {
    const held = deepFreeze(record(ACME, { cv: version() }));
    const read = storedCv(held);
    expect(read).toEqual({ kind: 'ok', cv: version(), unknown: [] });
    if (read.kind === 'ok') expect(read.cv).not.toBe(held.cv);
  });

  it('keeps and lists a field it does not know, as a file read does', () => {
    const read = storedCv({ cv: { ...version(), mood: 'calm', roles: [{ id: 'r_own', mode: 'line', facts: [], pinned: true }] } });
    expect(read).toMatchObject({ kind: 'ok', unknown: ['cv.mood', 'cv.roles[0].pinned'] });
    if (read.kind === 'ok') expect(read.cv).toMatchObject({ mood: 'calm', roles: [{ pinned: true }] });
  });

  it('reads a stored value by its own version when it carries one', () => {
    expect(storedCv({ cv: { ...version(), version: 1 } })).toEqual({ kind: 'ok', cv: version(), unknown: [] });
    expect(storedCv({ cv: { ...version(), version: 2 } })).toEqual({ kind: 'unreadable' });
  });

  it('says unreadable, and never throws, for anything that is not a version', () => {
    const { roles: _roles, ...noRoles } = version();
    const loop: Record<string, unknown> = { ...version() };
    loop.self = loop;
    const holed = { ...version(), roles: new Array(2) as unknown[] };
    const odd: unknown[] = [
      null,
      'a version',
      7,
      [version()],
      {},
      noRoles,
      holed,
      loop,
      { ...version(), revision: 0 },
      { ...version(), roles: [{ id: 'r_own', mode: 'line', facts: [null] }] },
      { ...version(), summary: null },
      new Map([['revision', 1]]),
    ];
    for (const cv of odd) expect(storedCv({ cv })).toEqual({ kind: 'unreadable' });
  });

  it('what it passes never makes cvProblems throw, whatever the bank', () => {
    const read = storedCv({ cv: { ...version(), roles: [{ id: 'gone', mode: 'full', facts: [{ factIds: ['f_gone'], backs: [] }] }] } });
    if (read.kind !== 'ok') throw new Error(read.kind);
    expect(cvProblems(read.cv, emptyBank()).length).toBeGreaterThan(0);
  });
});

describe('the two checks before a save (cvCheck)', () => {
  it('passes a version that fits the bank, and clearing needs no check', () => {
    expect(cvCheck(sampleBank(), version())).toEqual({ kind: 'ok' });
    expect(cvCheck(null, null)).toEqual({ kind: 'ok' });
    expect(cvCheck(undefined, null)).toEqual({ kind: 'ok' });
  });

  it('refuses a version that can not be written and read back, as the format', () => {
    expect(cvCheck(sampleBank(), version({ revision: 0 }))).toEqual({ kind: 'refused', why: 'format', problems: ['cv.revision: must be a whole number from 1'] });
    expect(cvCheck(sampleBank(), version({ template: ' ' }))).toMatchObject({ kind: 'refused', why: 'format' });
    const noRoles = { ...version(), roles: undefined } as unknown as CvVersion;
    expect(cvFormatProblems(noRoles)).toEqual(['cv: can not be written as cv.json']);
    expect(cvCheck(sampleBank(), noRoles)).toMatchObject({ kind: 'refused', why: 'format' });
  });

  it('refuses a version the bank has something against, as the bank, with what cvProblems says', () => {
    const wrong = version({ headline: 'Rocket scientist' });
    expect(cvCheck(sampleBank(), wrong)).toEqual({ kind: 'refused', why: 'bank', problems: cvProblems(wrong, sampleBank()) });
    // No bank is an empty bank: every id the version names is missing from it.
    expect(cvCheck(null, version())).toEqual({ kind: 'refused', why: 'bank', problems: cvProblems(version(), emptyBank()) });
    const empty = version({ headline: '', summary: { from: 'written', text: '' }, roles: [], projects: [], skills: [] });
    expect(cvCheck(null, empty)).toEqual({ kind: 'ok' });
  });

  it('keeps the two apart: a version wrong in both is refused as the format, and the bank is not asked', () => {
    const both = version({ revision: 0, headline: 'Rocket scientist' });
    expect(cvCheck(sampleBank(), both)).toEqual({ kind: 'refused', why: 'format', problems: ['cv.revision: must be a whole number from 1'] });
  });

  it('passes a proposal made with a real time, and refuses the card’s stand-in for it', () => {
    const input = { bank: sampleBank(), brief: undefined, post: '', title: 'Frontend engineer', template: 'plain', pageBudget: 1 as const, touch: 'choose-order' as const };
    expect(cvCheck(sampleBank(), proposeVersion({ ...input, at: '2026-12-04T10:00:00.000Z' }).version)).toEqual({ kind: 'ok' });
    // app/proposal-view.ts builds its version with 'not kept' for the time: that one can not be stored.
    expect(cvCheck(sampleBank(), proposeVersion({ ...input, at: 'not kept' }).version)).toEqual({ kind: 'refused', why: 'format', problems: ['cv.bankVersionAt: must be a time'] });
  });

  it('changes neither the version nor the bank', () => {
    const cv = deepFreeze(version());
    const bank = deepFreeze(sampleBank());
    expect(cvCheck(bank, cv)).toEqual({ kind: 'ok' });
  });
});

describe('what a save came to (cvSaved)', () => {
  it('says saved with the record’s new count, also with saving off', () => {
    expect(cvSaved('saved', 4)).toEqual({ outcome: 'saved', writtenAt: 5 });
    expect(cvSaved('memory', 1)).toEqual({ outcome: 'saved', writtenAt: 2 });
  });

  it('says stale for a record that moved and for a save another tab beat, and passes the rest on', () => {
    expect(cvSaved('stale', 4)).toEqual({ outcome: 'stale' });
    expect(cvSaved('dropped', 4)).toEqual({ outcome: 'stale' });
    expect(cvSaved('newer', 4)).toEqual({ outcome: 'newer' });
    expect(cvSaved('failed', 4)).toEqual({ outcome: 'failed' });
  });
});

describe('a version saved in the data’s transaction (storage.ts)', () => {
  it('goes into the record beside the post and the brief, counts the write, lists the folder and stamps 7', async () => {
    const idb = fresh();
    expect(await saveData(stored(), 1, cvChange(ACME, 1, version()))).toBe(2);
    expect(recordIn(idb, ACME)).toEqual({ ...record(ACME), cv: version(), writtenAt: 2 });
    expect(recordIn(idb, BIRCH)).toEqual(record(BIRCH));
    expect(dataIn(idb)).toMatchObject({ formatVersion: 7, revision: 2, cvFolders: [ACME] });
    expect(storedCv(recordIn(idb, ACME))).toEqual({ kind: 'ok', cv: version(), unknown: [] });
  });

  it('keeps the list sorted, each name once, over later saves of the same version', async () => {
    // The later name first, so the order stored is not the order saved.
    const idb = fresh();
    await saveData(stored(), 1, cvChange(BIRCH, 1, version({ revision: 3 })));
    await saveData(stored(), 2, cvChange(ACME, 1, version()));
    expect(dataIn(idb).cvFolders).toEqual([ACME, BIRCH]);
    await saveData(stored(), 3, cvChange(ACME, 2, version({ revision: 2 })));
    expect(dataIn(idb).cvFolders).toEqual([ACME, BIRCH]);
    expect(recordIn(idb, ACME)).toMatchObject({ cv: { revision: 2 }, writtenAt: 3 });
  });

  it('clearing takes the version out, the folder off the list, and the stamp back down', async () => {
    const idb = await withVersion();
    await saveData(stored(), 2, cvChange(ACME, 2, null));
    expect(recordIn(idb, ACME)).toEqual({ ...record(ACME), writtenAt: 3 });
    expect(Object.hasOwn(recordIn(idb, ACME), 'cv')).toBe(false);
    expect(Object.hasOwn(dataIn(idb), 'cvFolders')).toBe(false);
    expect(dataIn(idb)).toMatchObject({ formatVersion: 2, revision: 3 });
  });

  it('clearing one of two leaves the other listed, and the stamp at 7', async () => {
    const idb = await withVersion();
    await saveData(stored(), 2, cvChange(BIRCH, 1, version()));
    await saveData(stored(), 3, cvChange(ACME, 2, null));
    expect(dataIn(idb)).toMatchObject({ formatVersion: 7, cvFolders: [BIRCH] });
  });

  it('refuses the whole save when the record moved since it was read, and writes nothing', async () => {
    const idb = fresh();
    await saveRecordEdits([{ folder: ACME, readAt: 1, brief: brief('Tab B') }]);
    const before = structuredClone([...idb.records]);
    await expect(saveData({ ...stored(), leads: [] }, 1, cvChange(ACME, 1, version()))).rejects.toBeInstanceOf(StaleRecordError);
    expect([...idb.records]).toEqual(before);
    expect(dataIn(idb)).toMatchObject({ formatVersion: 2, revision: 1 });
  });

  it('refuses it when the record is gone, and never makes one', async () => {
    const idb = setUp({ data: { ...stored(), formatVersion: 2, revision: 1 } });
    await expect(saveData(stored(), 1, cvChange(ACME, 1, version()))).rejects.toBeInstanceOf(StaleRecordError);
    expect(idb.records.has(recordKey(ACME))).toBe(false);
    expect(dataIn(idb).revision).toBe(1);
    // Removed in the same save: gone by the time the version is set.
    const two = fresh();
    await expect(saveData(stored(), 1, { remove: [ACME], ...cvChange(ACME, 1, version()) })).rejects.toBeInstanceOf(StaleRecordError);
    expect(recordIn(two, ACME)).toEqual(record(ACME));
  });

  it('refuses it as stale data when another tab saved the data first, and leaves the record alone', async () => {
    const idb = setUp({ data: { ...stored(), formatVersion: 2, revision: 2 }, [recordKey(ACME)]: record(ACME) });
    await expect(saveData(stored(), 1, cvChange(ACME, 1, version()))).rejects.toBeInstanceOf(StaleDataError);
    expect(recordIn(idb, ACME)).toEqual(record(ACME));
  });

  it('a version set twice in one save is refused: the second is over a copy the first moved', async () => {
    const idb = fresh();
    const twice = { versions: [...cvChange(ACME, 1, version()).versions!, ...cvChange(ACME, 1, null).versions!] };
    await expect(saveData(stored(), 1, twice)).rejects.toBeInstanceOf(StaleRecordError);
    expect(recordIn(idb, ACME)).toEqual(record(ACME));
  });
});

describe('the list of records that hold a version is storage’s own', () => {
  it('a tab’s copy of the data can not take a record’s mark away', async () => {
    const idb = await withVersion();
    // This tab's copy was built before the version was saved: it has no list. Its saves keep the stored one.
    expect(Object.hasOwn(stored(), 'cvFolders')).toBe(false);
    await saveData({ ...stored(), leads: [] }, 2);
    expect(dataIn(idb)).toMatchObject({ formatVersion: 7, revision: 3, cvFolders: [ACME] });
    // Nor can a copy that says the list is empty, or lists another folder.
    await saveData({ ...stored(), cvFolders: [] }, 3);
    await saveData({ ...stored(), cvFolders: [BIRCH] }, 4);
    expect(dataIn(idb)).toMatchObject({ formatVersion: 7, revision: 5, cvFolders: [ACME] });
    expect(storedCv(recordIn(idb, ACME)).kind).toBe('ok');
  });

  it('nor add a mark for a record that holds none', async () => {
    const idb = fresh();
    await saveData({ ...stored(), cvFolders: [ACME, BIRCH] }, 1);
    expect(Object.hasOwn(dataIn(idb), 'cvFolders')).toBe(false);
    expect(dataIn(idb).formatVersion).toBe(2);
  });

  it('holds through every path that builds new data: an import, an erasure, retention, a read with defaults', async () => {
    const idb = await withVersion();
    const held = await loadSavedState();
    if (!held.data) throw new Error('no data');
    expect(held.data.cvFolders).toEqual([ACME]);
    expect(withDefaults(held.data).cvFolders).toEqual([ACME]);
    // The paths are run from a copy with no list at all, as a tab that saved the version itself holds.
    const { cvFolders: _list, revision: _revision, ...mine } = held.data;
    const read = readBackupFiles(backupFiles(mine, held.records));
    if (!read.ok) throw new Error(read.problem);
    const merged = mergeBackup(mine, read.incoming, false, false, { records: held.records, replace: true });
    await saveData(merged.data, 2, merged.records);
    await saveData(applyRetention(mine, DAY, 1), 3);
    await saveData({ ...mine, settings: { ...mine.settings, sampleMode: true } }, 4);
    expect(dataIn(idb)).toMatchObject({ formatVersion: 7, revision: 5, cvFolders: [ACME] });
    expect(storedCv(recordIn(idb, ACME))).toEqual({ kind: 'ok', cv: version(), unknown: [] });
  });

  it('a stored list that is not a list is read as empty, and one with odd entries keeps its texts', async () => {
    const idb = setUp({ data: { ...stored(), formatVersion: 7, revision: 1, cvFolders: 'x' } });
    await saveData(stored(), 1);
    expect(Object.hasOwn(dataIn(idb), 'cvFolders')).toBe(false);
    const two = setUp({ data: { ...stored(), formatVersion: 7, revision: 1, cvFolders: ['../odd', 7, null, ACME] } });
    await saveData(stored(), 1);
    expect(dataIn(two).cvFolders).toEqual(['../odd', ACME]);
  });

  it('no code outside storage.ts reads the list', () => {
    const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
    // tab-sync.ts names it only to leave it out of what a screen shows; data.ts declares it and stamps by it.
    for (const path of ['./state.tsx', './backup.ts', './cv-store.ts', './application-remove.ts', './erase.ts', './retention.ts', './folder-write.ts', './folder.ts', './folder-save.ts', './folder-clear.ts']) {
      expect(source(path).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')).not.toContain('cvFolders');
    }
    expect(needsRekey({ ...emptyData(), cvFolders: [ACME] }, emptyData())).toBe(false);
  });
});

describe('every other write of a record keeps its version', () => {
  it('an import that takes the backup’s post and brief keeps this browser’s version, its mark and the stamp', async () => {
    const idb = await withVersion();
    const here = stored();
    const theirs = readBackupFiles(backupFiles(here, [record(ACME, { posting: post('We need 3+ years of React. Remote.'), brief: brief('Theirs') })]));
    if (!theirs.ok) throw new Error(theirs.problem);
    const merged = mergeBackup(here, theirs.incoming, false, false, { records: await loadApplicationRecords(), replace: true });
    expect(merged.records.replace?.map((taken) => taken.folder)).toEqual([ACME]);
    await saveData(merged.data, 2, merged.records);
    expect(recordIn(idb, ACME)).toMatchObject({ posting: { text: 'We need 3+ years of React. Remote.' }, brief: { requirements: [{ label: 'Theirs' }] }, cv: version(), writtenAt: 3 });
    expect(dataIn(idb)).toMatchObject({ formatVersion: 7, cvFolders: [ACME] });
  });

  it('a record written over with no brief loses its brief and keeps its version', async () => {
    const idb = await withVersion();
    await saveData(stored(), 2, { replace: [{ folder: ACME, posting: post('New post') }] });
    expect(recordIn(idb, ACME)).toEqual({ folder: ACME, posting: post('New post'), cv: version(), writtenAt: 3 });
  });

  it('a new record has none, and one written over where none was held has none', async () => {
    const idb = setUp({ data: { ...stored(), formatVersion: 2, revision: 1 } });
    await saveData(stored(), 1, { create: [{ folder: ACME, posting: post('One') }], replace: [{ folder: BIRCH, posting: post('Two') }] });
    expect(recordIn(idb, ACME)).toEqual({ folder: ACME, posting: post('One'), writtenAt: 1 });
    expect(recordIn(idb, BIRCH)).toEqual({ folder: BIRCH, posting: post('Two'), writtenAt: 1 });
  });

  it('a brief saved on its own keeps it, and writes no data', async () => {
    const idb = await withVersion();
    await saveRecordEdits([{ folder: ACME, readAt: 2, brief: brief('Mine') }]);
    expect(recordIn(idb, ACME)).toMatchObject({ brief: { requirements: [{ label: 'Mine' }] }, cv: version(), writtenAt: 3 });
    expect(dataIn(idb).revision).toBe(2);
  });

  it('a change to every record can not set, change or clear a version, whatever its patch holds', async () => {
    const idb = await withVersion();
    const rogue = () => ({ posting: post('Scrubbed'), cv: version({ revision: 9 }) });
    await saveData(stored(), 2, { each: rogue });
    expect(recordIn(idb, ACME)).toEqual({ ...record(ACME), posting: post('Scrubbed'), cv: version(), writtenAt: 3 });
    expect(recordIn(idb, BIRCH)).toEqual({ ...record(BIRCH), posting: post('Scrubbed'), writtenAt: 2 });
    await saveData(stored(), 3, { each: () => ({ cv: undefined }) as object });
    expect(recordIn(idb, ACME)).toMatchObject({ cv: version(), writtenAt: 4 });
    expect(dataIn(idb)).toMatchObject({ formatVersion: 7, cvFolders: [ACME] });
  });

  it('Delete a person scrubs the post and leaves the version byte for byte (the owner’s choice)', async () => {
    const idb = await withVersion();
    const lead = {
      key: 'https://news.example/item?id=1|acme',
      company: 'Acme',
      people: [{ name: 'Ana Lind', role: 'Founder', contacts: [{ method: 'email', value: 'ana@acme.example', label: 'published', evidence: 'https://news.example/item?id=1' }] }],
    } as unknown as Lead;
    idb.records.set(recordKey(ACME), { ...recordIn(idb, ACME), posting: post('We need 3+ years of React. Write to ana@acme.example.') });
    const data = { ...stored(), leads: [lead] };
    const before = writeCv(version());
    const each = postingErasure(data, lead.key, 0, 'Ana Lind', DAY);
    if (!each) throw new Error('no erasure');
    await saveData(data, 2, { each });
    const after = recordIn(idb, ACME);
    expect(after.posting.text).toBe('We need 3+ years of React. Write to (removed).');
    const read = storedCv(after);
    expect(read.kind === 'ok' && writeCv(read.cv)).toBe(before);
    // The erasure's own code names no version at all.
    for (const path of ['./erase.ts', '../core/application-scrub.ts']) {
      expect(readFileSync(new URL(path, import.meta.url), 'utf8')).not.toMatch(/\bcv\b|CvVersion|storedCv/);
    }
  });

  it('something stored there that this app can not read is kept as it is by all of them, never dropped', async () => {
    const odd = { revision: 'two', note: 'from somewhere else' };
    const idb = setUp({ data: { ...stored(), formatVersion: 7, revision: 1, cvFolders: [ACME] }, [recordKey(ACME)]: record(ACME, { cv: odd }) });
    expect(storedCv(recordIn(idb, ACME))).toEqual({ kind: 'unreadable' });
    await saveRecordEdits([{ folder: ACME, readAt: 1, brief: brief('Mine') }]);
    await saveData(stored(), 1, { each: () => ({ posting: post('Scrubbed') }) });
    await saveData(stored(), 2, { replace: [{ folder: ACME, posting: post('Theirs') }] });
    expect(recordIn(idb, ACME)).toEqual({ folder: ACME, posting: post('Theirs'), cv: odd, writtenAt: 4 });
    expect(dataIn(idb)).toMatchObject({ formatVersion: 7, cvFolders: [ACME] });
    expect((await loadApplicationRecords())[0]?.cv).toEqual(odd);
  });
});

describe('a version goes with its application', () => {
  it('removing the application deletes the record, takes the folder off the list, and the stamp follows', async () => {
    const idb = await withVersion();
    const start = stored();
    const removal = removeFrom(start, { index: 0, application: start.applications![0]! })!;
    await saveData(removal.data, 2, { remove: removal.records });
    expect(idb.records.has(recordKey(ACME))).toBe(false);
    expect(Object.hasOwn(dataIn(idb), 'cvFolders')).toBe(false);
    // 6, for the list of removed applications; nothing asks for 7 any more.
    expect(dataIn(idb)).toMatchObject({ formatVersion: 6, removedApplications: [ACME] });
  });

  it('a removal that is refused deletes nothing and keeps the mark', async () => {
    const idb = await withVersion();
    const start = stored();
    const removal = removeFrom(start, { index: 0, application: start.applications![0]! })!;
    await expect(saveData(removal.data, 1, { remove: removal.records })).rejects.toBeInstanceOf(StaleDataError);
    expect(storedCv(recordIn(idb, ACME)).kind).toBe('ok');
    expect(dataIn(idb)).toMatchObject({ formatVersion: 7, cvFolders: [ACME] });
  });

  it('Delete everything leaves no record and no list, and the next save starts from nothing', async () => {
    const idb = await withVersion();
    await clearData();
    expect(idb.records.size).toBe(0);
    expect(await saveData({ ...emptyData(), cvFolders: [ACME] }, 0)).toBe(1);
    expect(dataIn(idb)).toMatchObject({ formatVersion: 1, revision: 1 });
    expect(Object.hasOwn(dataIn(idb), 'cvFolders')).toBe(false);
  });

  it('with saving off, Delete everything clears the records held in memory too', () => {
    const code = readFileSync(new URL('./state.tsx', import.meta.url), 'utf8');
    const body = code.slice(code.indexOf('deleteEverything: async () => {'));
    expect(body.slice(0, body.indexOf('\n      },'))).toContain('memoryRecords.current.clear();');
  });
});

describe('the ceilings (FRD §11.4)', () => {
  it('stored data may say 7, and so may a file, in a backup or in the linked folder', () => {
    // 8 is fresh posts switched off or a lead read from a search preview (app/posts-format.test.ts); 9 is a funding
    // region switched away from its default (app/regions-format.test.ts).
    expect(FORMAT_VERSION).toBe(9);
    expect(FILE_FORMAT_VERSION).toBe(9);
    expect(formatVersionFor({ ...emptyData(), cvFolders: [ACME] })).toBe(7);
    expect(formatVersionFor({ ...emptyData(), cvFolders: [ACME], removedApplications: [BIRCH] })).toBe(7);
    expect(formatVersionFor({ ...emptyData(), cvFolders: [] })).toBe(1);
    expect(formatVersionFor({ ...emptyData(), removedApplications: [BIRCH] })).toBe(6);
  });

  it('data stamped 7 loads, with its records, and a brief saves beside it', async () => {
    const idb = await withVersion();
    expect((await loadData())?.formatVersion).toBe(7);
    const saved = await loadSavedState();
    expect(saved.data?.cvFolders).toEqual([ACME]);
    expect(saved.records.map((held) => held.folder)).toEqual([ACME, BIRCH]);
    await saveRecordEdits([{ folder: BIRCH, readAt: 1, brief: brief('Mine') }]);
    expect(recordIn(idb, BIRCH).writtenAt).toBe(2);
  });

  it('an app that reads only 6 stops at it: 7 is above its ceiling, and the stamp is 7 from the first version on', async () => {
    // The refusals themselves are pinned for any ceiling in storage.test.ts (data stamped FORMAT_VERSION + 1 is
    // refused by loadData, loadSavedState and saveRecordEdits). Here: the app before this one had the ceiling 6
    // for stored data, and the first version saved stamps the data above it.
    const idb = fresh();
    expect(dataIn(idb).formatVersion).toBeLessThanOrEqual(6);
    await saveData(stored(), 1, cvChange(ACME, 1, version()));
    expect(dataIn(idb).formatVersion).toBeGreaterThan(6);
  });

  it('a file that says 7 is read, in a backup and in the linked folder; one that says 8 is refused, and a Save writes nothing over it', async () => {
    const file = (format: number) => [{ name: JSON_FILE, data: enc(JSON.stringify({ format_version: format })) }];
    expect(readBackupFiles(file(6)).ok).toBe(true);
    expect(readBackupFiles(file(7)).ok).toBe(true);
    expect(readBackupFiles(file(FILE_FORMAT_VERSION + 1))).toEqual({ ok: false, problem: 'newer' });
    const { folder, files } = memFolder(new Map([[JSON_FILE, enc(JSON.stringify({ format_version: FILE_FORMAT_VERSION + 1 }))]]));
    const written = await writeFolder(folder, stored(), DAY, { records: [record(ACME)] });
    expect(written).toMatchObject({ ok: false, problem: 'newer' });
    expect([...files.keys()]).toEqual([JSON_FILE]);
  });
});

describe('the linked folder and a version (its own tests: cv-folder.test.ts)', () => {
  const withCv = [record(ACME, { cv: version() }), record(BIRCH)];
  const without = [record(ACME), record(BIRCH)];

  it('backupFiles with no option, as the folder’s writer calls it, gives byte for byte the files it gives without the version and the list, and never says 7', () => {
    const plain = backupFiles(stored(), without);
    const held = backupFiles({ ...stored(), cvFolders: [ACME] }, withCv);
    expect(held.map((file) => [file.name, dec(file.data)])).toEqual(plain.map((file) => [file.name, dec(file.data)]));
    expect(held.some((file) => /cv\.json$/.test(file.name))).toBe(false);
    expect(JSON.parse(dec(held.find((file) => file.name === JSON_FILE)?.data))).toMatchObject({ format_version: 2 });
    expect(held.map((file) => dec(file.data)).join('\n')).not.toMatch(/cvFolders|bankVersionAt/);
  });

  it('a Save to the linked folder writes the version as cv.json and says 7, and never writes the list', async () => {
    const { folder, files } = memFolder(new Map());
    const saved = await writeFolder(folder, { ...stored(), cvFolders: [ACME] }, DAY, { records: withCv });
    if (!saved.ok) throw new Error(saved.problem);
    expect([...files.keys()].filter((name) => /cv\.json$/.test(name))).toEqual([`applications/${ACME}/cv.json`]);
    expect(dec(files.get(`applications/${ACME}/cv.json`))).toBe(writeCv(version()));
    expect(JSON.parse(dec(files.get(JSON_FILE)))).toMatchObject({ format_version: 7 });
    expect([...files.values()].map(dec).join('\n')).not.toMatch(/cvFolders/);
  });

  it('and no cv.json is on the list of copies the app may delete', () => {
    for (const path of [`applications/${ACME}/cv.json`, `applications/${ACME}/cv (1).json`, 'cv.json']) expect(isDeletableCopy(path)).toBe(false);
  });
});

describe('with saving off, the records in memory follow the same rules', () => {
  const held = () => new Map<string, ApplicationRecord>([[ACME, record(ACME)], [BIRCH, record(BIRCH)]]);

  it('sets and clears a version over the copy read, counting the write', () => {
    const records = held();
    expect(applyInMemory(records, cvChange(ACME, 1, version()))).toBe(true);
    expect(records.get(ACME)).toEqual({ ...record(ACME), cv: version(), writtenAt: 2 });
    expect(applyInMemory(records, cvChange(ACME, 2, null))).toBe(true);
    expect(records.get(ACME)).toEqual({ ...record(ACME), writtenAt: 3 });
    expect(Object.hasOwn(records.get(ACME)!, 'cv')).toBe(false);
  });

  it('refuses a copy that moved, a record that is gone, and one the same change removes or writes over', () => {
    const records = held();
    const before = structuredClone([...records]);
    expect(applyInMemory(records, cvChange(ACME, 2, version()))).toBe(false);
    expect(applyInMemory(records, cvChange('2026-12-03-cedar-engineer', 1, version()))).toBe(false);
    expect(applyInMemory(records, { remove: [ACME], ...cvChange(ACME, 1, version()) })).toBe(false);
    expect(applyInMemory(records, { replace: [{ folder: ACME, posting: post('Theirs') }], ...cvChange(ACME, 1, version()) })).toBe(false);
    // One refused version refuses the whole change: the other record is not touched either.
    expect(applyInMemory(records, { versions: [...cvChange(BIRCH, 1, version()).versions!, ...cvChange(ACME, 2, version()).versions!] })).toBe(false);
    expect([...records]).toEqual(before);
  });

  it('keeps a version through a record written over, a brief saved, and a change to every record', () => {
    const records = held();
    applyInMemory(records, cvChange(ACME, 1, version()));
    expect(applyInMemory(records, { replace: [{ folder: ACME, posting: post('Theirs') }, { folder: BIRCH, posting: post('Two') }] })).toBe(true);
    expect(records.get(ACME)).toEqual({ folder: ACME, posting: post('Theirs'), cv: version(), writtenAt: 3 });
    expect(records.get(BIRCH)).toEqual({ folder: BIRCH, posting: post('Two'), writtenAt: 2 });
    expect(editInMemory(records, [{ folder: ACME, readAt: 3, brief: brief('Mine') }])).toBe(true);
    const rogue = () => ({ posting: post('Scrubbed'), cv: version({ revision: 9 }) });
    expect(applyInMemory(records, { each: rogue })).toBe(true);
    expect(records.get(ACME)).toEqual({ folder: ACME, posting: post('Scrubbed'), brief: brief('Mine'), cv: version(), writtenAt: 5 });
    expect(Object.hasOwn(records.get(BIRCH)!, 'cv')).toBe(false);
  });

  it('a removed record takes its version with it', () => {
    const records = held();
    applyInMemory(records, cvChange(ACME, 1, version()));
    expect(applyInMemory(records, { remove: [ACME] })).toBe(true);
    expect([...records.keys()]).toEqual([BIRCH]);
  });
});

describe('the whole save, as state.tsx runs it (saveCvThrough)', () => {
  /** A tab over the stored data: its commit applies the change to its newest copy and writes it, as state.tsx's does. */
  const tab = async (bank: () => AppData['bank'] = () => sampleBank()) => {
    const sync = new TabSync({ load: loadData, save: saveData, saveRecords: saveRecordEdits }, { replace: () => {}, dropped: () => {}, newer: () => {} });
    const first = sync.start(await loadData());
    if (!first) throw new Error('no data');
    const seen = { data: first, commits: 0, told: 0 };
    const deps: CvSaveDeps = {
      bank,
      commit: (change, records) => {
        seen.commits += 1;
        seen.data = change(seen.data);
        return sync.write(seen.data, records());
      },
      tell: () => (seen.told += 1),
    };
    return { deps, seen };
  };

  it('saves a version through the tab’s queue into the record, stamps the data, and tells the other tabs once', async () => {
    const idb = fresh();
    const { deps, seen } = await tab();
    expect(await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, version(), 'button')).toEqual({ outcome: 'saved', writtenAt: 2 });
    expect(recordIn(idb, ACME)).toEqual({ ...record(ACME), cv: version(), writtenAt: 2 });
    expect(dataIn(idb)).toMatchObject({ formatVersion: 7, revision: 2, cvFolders: [ACME] });
    expect(seen).toMatchObject({ commits: 1, told: 1 });
    // The data the tab holds was not changed by the save: the list is storage's.
    expect(Object.hasOwn(seen.data, 'cvFolders')).toBe(false);
    // Cleared again, with the count the save gave.
    expect(await saveCvThrough(deps, ACME, { writtenAt: 2, cv: null }, null, 'button')).toEqual({ outcome: 'saved', writtenAt: 3 });
    expect(Object.hasOwn(recordIn(idb, ACME), 'cv')).toBe(false);
    expect(dataIn(idb)).toMatchObject({ formatVersion: 2, revision: 3 });
    expect(seen.told).toBe(2);
  });

  it('refuses a version that fails a check before anything is saved: no save is started, and no tab is told', async () => {
    const idb = fresh();
    const { deps, seen } = await tab();
    const wrong = version({ headline: 'Rocket scientist' });
    expect(await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, wrong, 'button')).toEqual({ outcome: 'refused', why: 'bank', problems: cvProblems(wrong, sampleBank()) });
    expect(await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, version({ revision: 0 }), 'button')).toMatchObject({ outcome: 'refused', why: 'format' });
    expect(seen).toMatchObject({ commits: 0, told: 0 });
    expect(recordIn(idb, ACME)).toEqual(record(ACME));
    expect(dataIn(idb).revision).toBe(1);
  });

  it('refuses a version the newest bank no longer takes, in the step that saves: the record is not written', async () => {
    const idb = fresh();
    // The bank this tab last drew passes the version; the newest data, the one the save is built on, holds none.
    idb.records.set('data', { ...stored(), bank: null, formatVersion: 2, revision: 1 });
    const { deps, seen } = await tab(() => sampleBank());
    expect(await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, version(), 'button')).toEqual({ outcome: 'refused', why: 'bank', problems: cvProblems(version(), emptyBank()) });
    expect(seen).toMatchObject({ commits: 1, told: 0 });
    expect(recordIn(idb, ACME)).toEqual(record(ACME));
    expect(Object.hasOwn(dataIn(idb), 'cvFolders')).toBe(false);
  });

  it('says stale for a record another tab wrote since it was read, and for a save another tab beat', async () => {
    const idb = fresh();
    const { deps, seen } = await tab();
    await saveRecordEdits([{ folder: ACME, readAt: 1, brief: brief('Tab B') }]);
    expect(await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, version(), 'button')).toEqual({ outcome: 'stale' });
    expect(Object.hasOwn(recordIn(idb, ACME), 'cv')).toBe(false);
    // Another tab saves the data: this tab's write is refused and reads again.
    await saveData({ ...stored(), leads: [] }, 1);
    expect(await saveCvThrough(deps, ACME, { writtenAt: 2, cv: null }, version(), 'button')).toEqual({ outcome: 'stale' });
    expect(Object.hasOwn(recordIn(idb, ACME), 'cv')).toBe(false);
    expect(seen.told).toBe(0);
  });

  it('with saving off, saves into the record held in memory and tells no tab; a copy that moved is stale', async () => {
    const records = new Map<string, ApplicationRecord>([[ACME, record(ACME)]]);
    let told = 0;
    const deps: CvSaveDeps = {
      bank: () => sampleBank(),
      commit: (change, change2) => {
        change(stored());
        const made = change2();
        return Promise.resolve(made && applyInMemory(records, made) ? 'memory' : 'dropped');
      },
      tell: () => (told += 1),
    };
    expect(await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, version(), 'button')).toEqual({ outcome: 'saved', writtenAt: 2 });
    expect(records.get(ACME)).toMatchObject({ cv: version(), writtenAt: 2 });
    expect(await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, version({ revision: 2 }), 'button')).toEqual({ outcome: 'stale' });
    expect(records.get(ACME)).toMatchObject({ cv: { revision: 1 }, writtenAt: 2 });
    expect(told).toBe(0);
  });

  it('checks each kind of save as its rule says (E2b1)', () => {
    const bank = sampleBank();
    const broken = version({ headline: 'Rocket scientist' });
    // A button's save: no problem at all.
    expect(cvCheck(bank, broken)).toMatchObject({ kind: 'refused', why: 'bank' });
    expect(cvCheck(bank, broken, { kind: 'full' })).toMatchObject({ kind: 'refused', why: 'bank' });
    // An edit: only the problems the version it was made from already had.
    expect(cvCheck(bank, broken, { kind: 'keep', allow: broken })).toEqual({ kind: 'ok' });
    expect(cvCheck(bank, broken, { kind: 'keep', allow: version() })).toMatchObject({ kind: 'refused', why: 'bank' });
    expect(cvCheck(bank, version(), { kind: 'keep', allow: broken })).toEqual({ kind: 'ok' });
    // An Undo: no bank check, but the format check still runs.
    expect(cvCheck(bank, broken, { kind: 'none' })).toEqual({ kind: 'ok' });
    expect(cvCheck(bank, version({ revision: 0 }), { kind: 'none' })).toMatchObject({ kind: 'refused', why: 'format' });
    expect(cvCheck(bank, version({ revision: 0 }), { kind: 'keep', allow: version({ revision: 0 }) })).toMatchObject({ kind: 'refused', why: 'format' });
  });

  it('a button save over a read that holds a version still gets the full check (E2b1)', async () => {
    fresh();
    const { deps } = await tab();
    const broken = version({ headline: 'Rocket scientist' });
    expect(await saveCvThrough(deps, ACME, { writtenAt: 1, cv: broken }, broken, 'button')).toMatchObject({ outcome: 'refused', why: 'bank' });
  });

  it('an Undo saves a version that has a problem against the bank: it has no bank check (E2b1)', async () => {
    const idb = fresh();
    const { deps } = await tab();
    const broken = version({ headline: 'Rocket scientist' });
    expect(await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, version(), 'button')).toEqual({ outcome: 'saved', writtenAt: 2 });
    expect(await saveCvThrough(deps, ACME, { writtenAt: 2, cv: version() }, broken, 'undo')).toEqual({ outcome: 'saved', writtenAt: 3 });
    expect(recordIn(idb, ACME).cv).toEqual(broken);
    // An Undo is still bound to the read: over a record that moved, it is stale.
    expect(await saveCvThrough(deps, ACME, { writtenAt: 2, cv: version() }, version(), 'undo')).toEqual({ outcome: 'stale' });
  });

  it('an edit may end a problem the version had, and never add one, early or in the step that saves (E2b1)', async () => {
    const idb = fresh();
    const { deps, seen } = await tab();
    const broken = version({ headline: 'Rocket scientist' });
    await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, broken, 'undo');
    // An edit over a broken version keeps its problem and saves (the button's check would refuse it)...
    const moved = { ...broken, skills: [] };
    expect(cvCheck(sampleBank(), moved)).toMatchObject({ kind: 'refused' });
    expect(await saveCvThrough(deps, ACME, { writtenAt: 2, cv: broken }, moved, 'edit')).toEqual({ outcome: 'saved', writtenAt: 3 });
    // ...and one that ends the problem saves too.
    expect(await saveCvThrough(deps, ACME, { writtenAt: 3, cv: moved }, version({ skills: [] }), 'edit')).toEqual({ outcome: 'saved', writtenAt: 4 });
    // Adding one is refused before anything is saved.
    const commits = seen.commits;
    expect(await saveCvThrough(deps, ACME, { writtenAt: 4, cv: version({ skills: [] }) }, version({ skills: [], headline: 'Rocket scientist' }), 'edit')).toMatchObject({ outcome: 'refused', why: 'bank' });
    expect(seen.commits).toBe(commits);
    expect(recordIn(idb, ACME)).toMatchObject({ writtenAt: 4, cv: version({ skills: [] }) });
  });

  it('an edit the newest bank would give a new problem is refused in the step that saves (E2b1)', async () => {
    const idb = fresh();
    // The bank this tab drew holds the headline; the newest data, the one the save is built on, holds none.
    idb.records.set('data', { ...stored(), bank: { ...sampleBank(), headlines: [] }, formatVersion: 2, revision: 1 });
    const { deps, seen } = await tab(() => sampleBank());
    const result = await saveCvThrough(deps, ACME, { writtenAt: 1, cv: version({ headline: '' }) }, version(), 'edit');
    expect(result).toMatchObject({ outcome: 'refused', why: 'bank' });
    expect(seen).toMatchObject({ commits: 1, told: 0 });
    expect(recordIn(idb, ACME)).toEqual(record(ACME));
  });

  it('state.tsx saves a version this way and no other', () => {
    const code = readFileSync(new URL('./state.tsx', import.meta.url), 'utf8');
    expect(code).toContain("saveCvThrough({ bank: () => latest.current.bank, commit, tell: () => channel.current?.postMessage('records') }, folder, read, cv, kind)");
    expect(code).not.toMatch(/versions:|cvChange|cvFolders/);
  });
});

describe('the tab’s queue (tab-sync.ts)', () => {
  const tab = () => {
    const events = { replaced: 0, dropped: 0, newer: 0 };
    const sync = new TabSync({ load: loadData, save: saveData, saveRecords: saveRecordEdits }, { replace: () => (events.replaced += 1), dropped: () => (events.dropped += 1), newer: () => (events.newer += 1) });
    return { sync, events };
  };

  it('saves a version, and says stale for a record that moved: nothing is read again and nothing counts as dropped', async () => {
    const idb = fresh();
    const { sync, events } = tab();
    const first = sync.start(await loadData());
    if (!first) throw new Error('no data');
    expect(await sync.write(first, cvChange(ACME, 1, version()))).toBe('saved');
    expect(sync.currentRevision()).toBe(2);
    // The copy read at count 1 is no longer the record.
    expect(await sync.write(first, cvChange(ACME, 1, version({ revision: 2 })))).toBe('stale');
    expect(events).toEqual({ replaced: 0, dropped: 0, newer: 0 });
    expect(sync.currentRevision()).toBe(2);
    expect(recordIn(idb, ACME)).toMatchObject({ cv: { revision: 1 }, writtenAt: 2 });
    // The tab is not behind: its next write lands.
    expect(await sync.write(first, cvChange(ACME, 2, version({ revision: 2 })))).toBe('saved');
    expect(recordIn(idb, ACME)).toMatchObject({ cv: { revision: 2 }, writtenAt: 3 });
  });

  it('the list coming and going makes no screen start over', () => {
    const before = { ...stored(), revision: 2 };
    expect(needsRekey(before, { ...before, cvFolders: [ACME], revision: 3 })).toBe(false);
    expect(needsRekey({ ...before, cvFolders: [ACME] }, before)).toBe(false);
    expect(needsRekey(before, { ...before, cvFolders: [ACME], applications: [] })).toBe(true);
  });
});
