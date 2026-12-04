import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APPLICATIONS_CSV_HEADER, type ApplicationRow } from '@/core/applications';
import type { Brief } from '@/core/brief';
import { writeBrief } from '@/core/brief';
import { cvProblems, writeCv, type CvVersion } from '@/core/cv';
import { isDeletableCopy, isKeptCopy, type PersonToFind } from '@/core/person-in-files';
import { writePostingMd, type Posting } from '@/core/posting';
import { sampleBank } from '@/fixtures/bank';
import { fakeIndexedDb } from '@/fixtures/idb';
import { memFolder } from '@/fixtures/mem-folder';
import { backupFiles, cvForFolder, mergeBackup, readBackupFiles, type Incoming, type MergeSummary } from './backup';
import { emptyData, FILE_FORMAT_VERSION, type AppApplication, type AppData } from './data';
import { readFolder, type LinkedFolder } from './folder';
import { clearCopies, scanForPerson } from './folder-clear';
import { folderSaveMessage, folderSaveWithMerge, type SaveOutcome } from './folder-message';
import { saveToLinkedFolder } from './folder-save';
import { baseAfterRead, emptyBase, sha256, type FolderBase } from './folder-sync';
import { planFolderWrite, writeFolder, type WritableFolder } from './folder-write';
import { isFolderBase, loadApplicationRecords, loadData, loadFolderBase, loadSavedState, recordKey, saveData, saveRecordEdits, type ApplicationRecord } from './storage';
import { strings } from './strings';
import { TabSync } from './tab-sync';

// A CV version in the linked folder (FR-9.3, FR-14.1, FRD D24, §11.4, §11.8): cv.json is read under the names
// the app makes, merged by a backup's rules, and written only over the copy this browser last settled, beside
// this browser's post and brief. Nothing here is a real person: the bank is the fixture's invented one.

const ACME = '2026-12-01-acme-frontend-engineer';
const BIRCH = '2026-12-02-birch-designer';
const DAY = '2026-12-04';
const NEXT_DAY = '2026-12-05';
const JSON_FILE = 'get-me-hired.json';
const B = '.get-me-hired/backups';
const CV = (folder: string) => `applications/${folder}/cv.json`;
const POST_FILE = (folder: string) => `applications/${folder}/posting.md`;
const BRIEF_FILE = (folder: string) => `applications/${folder}/brief.json`;
const f = strings.data.folder;
const b = strings.data.backup;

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
const OTHER = version({ revision: 2 });
const THIRD = version({ revision: 3 });
const UNREADABLE = { nope: true };

const blank = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow;
const app = (folder: string, change: Partial<ApplicationRow> = {}): AppApplication => ({
  row: { ...blank, created_on: folder.slice(0, 10), company: 'Acme', role: 'Frontend engineer', status: 'draft', ats: 'unknown', folder, ...change },
  extraFields: [],
  needsReview: [],
});
const POST = 'We need 3+ years of React and some TypeScript.';
const post = (text = POST): Posting => ({ link: '', source: 'paste', receivedAt: '2026-12-01T09:00:00.000Z', text });
const brief = (requirements: [id: string, quote: string][] = [['q1', '3+ years of React']]): Brief => ({
  requirements: requirements.map(([id, quote]) => ({ id, kind: 'must', label: quote, quote, skills: /React/.test(quote) ? ['React'] : [] })),
  knockouts: [],
});
const record = (folder: string, extra: Partial<ApplicationRecord> = {}): ApplicationRecord => ({ folder, posting: post(), brief: brief(), writtenAt: 1, ...extra });
const stored = (change: Partial<AppData> = {}): AppData => ({ ...emptyData(), bank: sampleBank(), applications: [app(ACME), app(BIRCH, { company: 'Birch' })], ...change });

/** A folder as another browser's Save left it: the files a backup of that browser would hold. */
const folderOf = (records: readonly ApplicationRecord[], data: AppData = stored()) => new Map(backupFiles(data, records, { versions: true }).map((file) => [file.name, file.data]));
/** A folder that holds the two applications, the first with this cv.json text put there by hand. */
const folderWithCv = (text: string, records: readonly ApplicationRecord[] = [record(ACME), record(BIRCH)]) => {
  const files = new Map(backupFiles(stored(), records).map((file) => [file.name, file.data]));
  files.set(CV(ACME), enc(text));
  return files;
};
const numberIn = (files: Map<string, Uint8Array>) => (JSON.parse(dec(files.get(JSON_FILE))) as { format_version: number }).format_version;
const own = (files: Map<string, Uint8Array>) => [...files.keys()].filter((name) => !name.startsWith('.get-me-hired/'));
const save = async (files: Map<string, Uint8Array>, records: readonly ApplicationRecord[], base?: FolderBase, day = DAY, data: AppData = stored()) => {
  const made = memFolder(files);
  const result = await writeFolder(made.folder, data, day, { records, base });
  if (!result.ok) throw new Error(result.problem);
  return { result, log: made.log };
};
const incomingOf = async (files: Map<string, Uint8Array>): Promise<Incoming> => {
  const read = await readFolder(memFolder(files).folder);
  if (!read.ok) throw new Error(read.problem);
  return read.incoming;
};

const setUp = (initial: Record<string, unknown>) => {
  const idb = fakeIndexedDb(initial);
  vi.stubGlobal('indexedDB', idb.factory);
  vi.stubGlobal('IDBKeyRange', idb.keyRange);
  return idb;
};
const recordIn = (idb: ReturnType<typeof setUp>, folder: string) => idb.records.get(recordKey(folder)) as ApplicationRecord | undefined;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the fixtures', () => {
  it('are versions the bank has nothing against, and they differ in their bytes', () => {
    for (const cv of [version(), OTHER, THIRD]) expect(cvProblems(cv, sampleBank())).toEqual([]);
    expect(new Set([version(), OTHER, THIRD].map(writeCv)).size).toBe(3);
  });
});

describe('what goes to the folder for a stored version (cvForFolder)', () => {
  it('a version the app reads is the file writeCv gives; no version is none', () => {
    expect(cvForFolder({ cv: version() })).toEqual({ kind: 'file', text: writeCv(version()) });
    expect(cvForFolder({})).toEqual({ kind: 'none' });
  });

  it('a stored value the app can’t read as a version, or that JSON can’t carry, is not written there', () => {
    // A backup writes the first as it is held (cvFile); the folder gets neither.
    expect(cvForFolder({ cv: UNREADABLE })).toEqual({ kind: 'unwritable' });
    expect(cvForFolder({ cv: 'just text' })).toEqual({ kind: 'unwritable' });
    expect(cvForFolder({ cv: new Date(0) })).toEqual({ kind: 'unwritable' });
    expect(cvForFolder({ cv: { ...version(), extra: new Map([['a', 1]]) } })).toEqual({ kind: 'unwritable' });
  });
});

describe('reading a folder', () => {
  it('reads cv.json only under a name the app makes, one level down', async () => {
    const files = folderWithCv(writeCv(version()));
    files.set('cv.json', enc(writeCv(OTHER)));
    files.set('applications/Not A Folder/cv.json', enc(writeCv(OTHER)));
    files.set('applications/notes/cv.json', enc(writeCv(OTHER)));
    files.set(`applications/${ACME}/deeper/cv.json`, enc(writeCv(OTHER)));
    const incoming = await incomingOf(files);
    expect(incoming.versions).toEqual([{ folder: ACME, cv: version() }]);
    expect(incoming).toMatchObject({ versionsRefused: 0, versionsNewer: 0 });
  });

  it('a folder that says 7 is read, and one that says more is refused whole', async () => {
    const files = folderOf([record(ACME, { cv: version() }), record(BIRCH)]);
    expect(numberIn(files)).toBe(7);
    expect((await incomingOf(files)).versions).toEqual([{ folder: ACME, cv: version() }]);
    files.set(JSON_FILE, enc(dec(files.get(JSON_FILE)).replace('"format_version": 7', `"format_version": ${FILE_FORMAT_VERSION + 1}`)));
    expect(await readFolder(memFolder(files).folder)).toEqual({ ok: false, problem: 'newer' });
  });

  it('a damaged cv.json and one from a newer app are left out alone: the rest is read', async () => {
    const damaged = await incomingOf(folderWithCv('{ not json'));
    expect(damaged).toMatchObject({ versions: [], versionsRefused: 1, versionsNewer: 0 });
    expect(damaged.postings.map((entry) => entry.folder)).toEqual([ACME, BIRCH]);
    const newer = await incomingOf(folderWithCv(writeCv(version()).replace('"version": 1', '"version": 2')));
    expect(newer).toMatchObject({ versions: [], versionsRefused: 0, versionsNewer: 1 });
  });

  it('reading never writes', async () => {
    const made = memFolder(folderWithCv(writeCv(version())));
    await readFolder(made.folder);
    expect(made.log).toEqual([]);
  });
});

describe('a Read is merged by a backup’s rules (the owner’s answer, 2026-12-04)', () => {
  const merge = async (mine: readonly ApplicationRecord[], files: Map<string, Uint8Array>, tick: boolean) => {
    const merged = mergeBackup(stored(), await incomingOf(files), false, false, { records: mine, replace: tick });
    return { applications: merged.summary.applications, change: merged.records };
  };
  const theirs = () => folderOf([record(ACME, { cv: version() }), record(BIRCH)]);

  it.each([false, true])('a version comes in for an application held here with none (tick %s)', async (tick) => {
    const { applications, change } = await merge([record(ACME), record(BIRCH)], theirs(), tick);
    expect(applications).toMatchObject({ same: 2, versions: 1, versionsReplaced: 0, versionsToCheck: 0 });
    expect(change.versions).toEqual([{ folder: ACME, readAt: 1, cv: version() }]);
  });

  it('where both hold one and they differ, mine is kept without the tick', async () => {
    const { applications, change } = await merge([record(ACME, { cv: OTHER }), record(BIRCH)], theirs(), false);
    expect(applications).toMatchObject({ kept: 1, versions: 0, versionsReplaced: 0 });
    expect(change.versions).toBeUndefined();
    expect(change.replace).toEqual([]);
  });

  it('with the tick, the folder’s version is written over mine and counted apart', async () => {
    const { applications, change } = await merge([record(ACME, { cv: OTHER }), record(BIRCH)], theirs(), true);
    expect(applications).toMatchObject({ replaced: 1, versions: 0, versionsReplaced: 1 });
    expect(change.replace?.map((entry) => [entry.folder, entry.cv])).toEqual([[ACME, version()]]);
  });

  it('a folder with no cv.json never takes mine, tick or no tick', async () => {
    for (const tick of [false, true]) {
      const { applications, change } = await merge([record(ACME, { cv: OTHER }), record(BIRCH)], folderOf([record(ACME), record(BIRCH)]), tick);
      expect(applications).toMatchObject({ same: 2, versions: 0, versionsReplaced: 0 });
      expect(change.versions).toBeUndefined();
      expect(change.replace).toEqual([]);
    }
  });
});

describe('what a Read settles (baseAfterRead)', () => {
  it('every cv.json read is settled, whichever side the user kept, in the form writeCv gives', async () => {
    const incoming = await incomingOf(folderOf([record(ACME, { cv: version() }), record(BIRCH, { cv: OTHER })]));
    const base = await baseAfterRead(incoming, emptyBase());
    expect(base.cvs).toEqual({ [ACME]: await sha256(writeCv(version())), [BIRCH]: await sha256(writeCv(OTHER)) });
  });

  it('a cv.json that only differs in spacing settles to the same hash', async () => {
    const spaced = JSON.stringify(JSON.parse(writeCv(version())));
    expect(spaced).not.toBe(writeCv(version()));
    const base = await baseAfterRead(await incomingOf(folderWithCv(spaced)), emptyBase());
    expect(base.cvs).toEqual({ [ACME]: await sha256(writeCv(version())) });
  });

  it('one the reader refused sets nothing, and entries from before stay', async () => {
    const before: FolderBase = { ...emptyBase(), cvs: { [ACME]: 'settled-before', [BIRCH]: 'also-before' } };
    for (const text of ['{ not json', writeCv(version()).replace('"version": 1', '"version": 2')]) {
      expect((await baseAfterRead(await incomingOf(folderWithCv(text)), before)).cvs).toEqual(before.cvs);
    }
  });

  it('a base stored before versions were carried has none, and is read as none', async () => {
    const old = { bank: null, rows: {}, posts: { [ACME]: 'x' }, briefs: {} };
    expect(isFolderBase(old)).toBe(true);
    expect(isFolderBase({ ...old, cvs: { [ACME]: 1 } })).toBe(false);
    setUp({ 'folder-sync': old });
    expect(await loadFolderBase()).toEqual({ ...old, cvs: {} });
    const base = await baseAfterRead(await incomingOf(folderOf([record(ACME, { cv: version() }), record(BIRCH)])), old as unknown as FolderBase);
    expect(base.cvs).toEqual({ [ACME]: await sha256(writeCv(version())) });
    expect(emptyBase().cvs).toEqual({});
  });
});

describe('a Save writes a version', () => {
  it('into an empty folder: cv.json after its post and brief, the JSON last and saying 7, and the copy settled', async () => {
    const files = new Map<string, Uint8Array>();
    const { result, log } = await save(files, [record(ACME, { cv: version() }), record(BIRCH)]);
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(version()));
    expect(own(files).filter((name) => name.endsWith('cv.json'))).toEqual([CV(ACME)]);
    expect(numberIn(files)).toBe(7);
    const at = (name: string) => log.indexOf(`write ${name}`);
    expect(at(POST_FILE(ACME))).toBeGreaterThanOrEqual(0);
    expect(at(BRIEF_FILE(ACME))).toBeGreaterThan(at(POST_FILE(ACME)));
    expect(at(CV(ACME))).toBeGreaterThan(at(BRIEF_FILE(ACME)));
    expect(at(JSON_FILE)).toBe(log.length - 1);
    expect(result.nextBase.cvs).toEqual({ [ACME]: await sha256(writeCv(version())) });
    expect(result).toMatchObject({ cvLeft: 0, cvNotWritten: 0 });
  });

  it('with no version on either side, no cv.json is written, nothing is settled, and the number is what it was', async () => {
    const files = new Map<string, Uint8Array>();
    const { result } = await save(files, [record(ACME), record(BIRCH)]);
    expect(own(files).some((name) => name.endsWith('cv.json'))).toBe(false);
    expect(numberIn(files)).toBe(2);
    expect(result.nextBase.cvs).toEqual({});
    // The same folder, saved again by a browser that holds no version: not one byte moves.
    const before = new Map([...files].map(([name, data]) => [name, dec(data)]));
    const again = await save(files, [record(ACME), record(BIRCH)], result.nextBase);
    expect(again.result.wrote).toBe(0);
    expect(new Map([...files].map(([name, data]) => [name, dec(data)]))).toEqual(before);
  });

  it('the same version again writes nothing and stays settled', async () => {
    const files = new Map<string, Uint8Array>();
    const records = [record(ACME, { cv: version() }), record(BIRCH)];
    const first = await save(files, records);
    const second = await save(files, records, first.result.nextBase);
    expect(second.result.wrote).toBe(0);
    expect(second.log.filter((line) => line.startsWith('write '))).toEqual([]);
    expect(second.result.nextBase.cvs).toEqual(first.result.nextBase.cvs);
  });

  it('a folder’s cv.json that only differs in spacing is the same: skipped and settled, never written over', async () => {
    const spaced = JSON.stringify(JSON.parse(writeCv(version())));
    const files = folderWithCv(spaced);
    const { result } = await save(files, [record(ACME, { cv: version() }), record(BIRCH)]);
    expect(dec(files.get(CV(ACME)))).toBe(spaced);
    expect(result.nextBase.cvs).toEqual({ [ACME]: await sha256(writeCv(version())) });
    expect(result.cvLeft).toBe(0);
  });

  it('my changed version goes over the copy this browser settled, and the old bytes are in the day’s copy first', async () => {
    const files = new Map<string, Uint8Array>();
    const first = await save(files, [record(ACME, { cv: version() }), record(BIRCH)]);
    const second = await save(files, [record(ACME, { cv: OTHER }), record(BIRCH)], first.result.nextBase, NEXT_DAY);
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(OTHER));
    expect(dec(files.get(`${B}/${NEXT_DAY}/${CV(ACME)}`))).toBe(writeCv(version()));
    expect(second.log.indexOf(`write ${B}/${NEXT_DAY}/${CV(ACME)}`)).toBeGreaterThanOrEqual(0);
    expect(second.log.indexOf(`write ${B}/${NEXT_DAY}/${CV(ACME)}`)).toBeLessThan(second.log.indexOf(`write ${CV(ACME)}`));
    expect(second.result.nextBase.cvs).toEqual({ [ACME]: await sha256(writeCv(OTHER)) });
    // A second change the same day: the day's first copy stays, and the bytes written over go beside it.
    const third = await save(files, [record(ACME, { cv: THIRD }), record(BIRCH)], second.result.nextBase, NEXT_DAY);
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(THIRD));
    expect(dec(files.get(`${B}/${NEXT_DAY}/${CV(ACME)}`))).toBe(writeCv(version()));
    const beside = [...files.keys()].filter((name) => new RegExp(`^${B}/${NEXT_DAY}/applications/${ACME}/cv-[0-9a-f]{8}\\.json$`).test(name));
    expect(beside.map((name) => dec(files.get(name)))).toEqual([writeCv(OTHER)]);
    expect(third.result.copied).toBe(1);
  });

  it('a cv.json changed outside this browser is left as it is and counted, with or without a base', async () => {
    const settled: FolderBase = { ...emptyBase(), cvs: { [ACME]: await sha256(writeCv(version())) } };
    for (const base of [settled, emptyBase(), undefined]) {
      const files = folderWithCv(writeCv(THIRD));
      const { result } = await save(files, [record(ACME, { cv: OTHER }), record(BIRCH)], base);
      expect(dec(files.get(CV(ACME)))).toBe(writeCv(THIRD));
      expect(result.cvLeft).toBe(1);
      expect(result.nextBase.cvs).toEqual(base?.cvs ?? {});
      expect([...files.keys()].some((name) => name.startsWith(`${B}/`) && /cv-[0-9a-f]+\.json$/.test(name))).toBe(false);
    }
  });

  it.each([
    ['damaged', '{ not json'],
    ['from a newer app', writeCv(version()).replace('"version": 1', '"version": 2')],
  ])('a cv.json that is %s is never written over, even when its bytes are the settled ones', async (_what, text) => {
    // The base can't name it: only a text readCv read is ever settled. Any entry there is for another text.
    const files = folderWithCv(text);
    const base: FolderBase = { ...emptyBase(), cvs: { [ACME]: await sha256(text) } };
    const { result } = await save(files, [record(ACME, { cv: OTHER }), record(BIRCH)], base);
    expect(dec(files.get(CV(ACME)))).toBe(text);
    expect(result.cvLeft).toBe(1);
    expect(result.nextBase.cvs).toEqual(base.cvs);
  });
});

describe('a version stays with its post and its brief', () => {
  const mine = (extra: Partial<ApplicationRecord> = {}) => [record(ACME, { cv: version(), ...extra }), record(BIRCH)];

  it('a post the folder changed is left, and its version is not written beside it', async () => {
    const files = folderOf([record(ACME, { posting: post('Changed by hand in the folder.'), brief: undefined }), record(BIRCH)]);
    const { result } = await save(files, mine({ brief: undefined }));
    expect(own(files)).not.toContain(CV(ACME));
    expect(dec(files.get(POST_FILE(ACME)))).toBe(writePostingMd(post('Changed by hand in the folder.')));
    expect(result.nextBase.cvs).toEqual({});
    // The post and the version are both counted: neither is in the folder as this browser has it.
    expect(result.cvLeft).toBe(2);
    expect(numberIn(files)).toBeLessThan(7);
  });

  it('a brief the folder changed is left, and its version is not written beside it', async () => {
    const files = folderOf([record(ACME, { brief: brief([['q1', 'some TypeScript']]) }), record(BIRCH)]);
    const { result } = await save(files, mine());
    expect(own(files)).not.toContain(CV(ACME));
    expect(dec(files.get(BRIEF_FILE(ACME)))).toBe(writeBrief(brief([['q1', 'some TypeScript']])));
    expect(result.nextBase.cvs).toEqual({});
    expect(result.cvLeft).toBe(2);
  });

  it('a brief in the folder that this browser never took in keeps the version out too', async () => {
    const files = folderOf([record(ACME), record(BIRCH)]);
    const { result } = await save(files, mine({ brief: undefined }));
    expect(own(files)).not.toContain(CV(ACME));
    expect(result.nextBase.cvs).toEqual({});
    expect(result.cvLeft).toBe(2);
  });

  it('a brief.json the app can’t read keeps the version out', async () => {
    const files = folderOf([record(ACME), record(BIRCH)]);
    files.set(BRIEF_FILE(ACME), enc('{ not json'));
    await save(files, mine());
    expect(own(files)).not.toContain(CV(ACME));
  });

  it('with no brief on either side, the version is written beside the post', async () => {
    const files = folderOf([record(ACME, { brief: undefined }), record(BIRCH)]);
    const { result } = await save(files, mine({ brief: undefined }));
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(version()));
    expect(result.cvLeft).toBe(0);
  });

  it('where the folder’s cv.json is already mine but its post was left, nothing is counted for the version and nothing is settled', async () => {
    const files = folderOf([record(ACME, { posting: post('Changed by hand in the folder.'), cv: version() }), record(BIRCH)]);
    const { result } = await save(files, mine());
    // Only the post: the brief and the version are already this browser's, and stay as they are with it.
    expect(result.cvLeft).toBe(1);
    expect(result.nextBase.cvs).toEqual({});
  });

  it('a post that can’t be written at write time takes its brief and its version with it', async () => {
    // Another case of the folder's name, on a disk that ignores case: never read, so never written over.
    const upper = ACME.replace('acme', 'ACME');
    const byHand = writePostingMd(post('Written by hand.'));
    const files = new Map<string, Uint8Array>([
      [POST_FILE(upper), enc(byHand)],
      [BRIEF_FILE(upper), enc(writeBrief(brief([['q1', 'some TypeScript']])))],
      [CV(upper), enc(writeCv(THIRD))],
    ]);
    const made = memFolder(files, { caseless: true });
    const result = await writeFolder(made.folder, stored(), DAY, { records: mine() });
    if (!result.ok) throw new Error(result.problem);
    expect(dec(files.get(POST_FILE(upper)))).toBe(byHand);
    expect(dec(files.get(CV(upper)))).toBe(writeCv(THIRD));
    expect(made.log.filter((line) => /^write applications\/[^/]+\/(?:posting\.md|brief\.json|cv\.json)$/.test(line) && line.toLowerCase().includes('acme'))).toEqual([]);
    expect(result.nextBase.cvs[ACME]).toBeUndefined();
    expect(result.nextBase.briefs[ACME]).toBeUndefined();
    expect(result.nextBase.posts[ACME]).toBeUndefined();
    expect(result.cvLeft).toBe(3);
  });

  it('with no brief to write, a post that can’t be written at write time still takes its version with it', async () => {
    const upper = ACME.replace('acme', 'ACME');
    const files = new Map<string, Uint8Array>([[POST_FILE(upper), enc(writePostingMd(post('Written by hand.')))]]);
    const made = memFolder(files, { caseless: true });
    const result = await writeFolder(made.folder, stored(), DAY, { records: mine({ brief: undefined }) });
    if (!result.ok) throw new Error(result.problem);
    expect([...files.keys()].some((name) => name.toLowerCase() === CV(ACME))).toBe(false);
    expect(result.nextBase.cvs[ACME]).toBeUndefined();
    expect(result.cvLeft).toBe(2);
  });

  it('a brief that can’t be written at write time takes its version with it', async () => {
    const files = new Map<string, Uint8Array>();
    const made = memFolder(files);
    // The brief appears after the folder was read: there, never read, so never written over.
    let planted = false;
    const folder: WritableFolder = {
      ...made.folder,
      getDirectoryHandle: async (name, options) => {
        // The first directory the writer makes is for its writes: the read is over.
        if (options?.create && !planted) {
          planted = true;
          files.set(BRIEF_FILE(ACME), enc(writeBrief(brief([['q1', 'some TypeScript']]))));
        }
        return made.folder.getDirectoryHandle(name, options);
      },
    };
    const result = await writeFolder(folder, stored(), DAY, { records: mine() });
    if (!result.ok) throw new Error(result.problem);
    expect(planted).toBe(true);
    expect(dec(files.get(BRIEF_FILE(ACME)))).toBe(writeBrief(brief([['q1', 'some TypeScript']])));
    expect(own(files)).not.toContain(CV(ACME));
    expect(result.nextBase.cvs[ACME]).toBeUndefined();
    expect(result.nextBase.briefs[ACME]).toBeUndefined();
    expect(result.nextBase.posts[ACME]).toBeDefined();
    expect(result.cvLeft).toBe(2);
  });
});

describe('a version this browser doesn’t hold', () => {
  it('a readable cv.json for a record with none here is not written, not counted and not settled; the merge brings it', async () => {
    const files = folderWithCv(writeCv(version()));
    expect(numberIn(files)).toBe(2);
    const { result, log } = await save(files, [record(ACME), record(BIRCH)]);
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(version()));
    // Nothing touches the folder's own cv.json. The day's first whole copy holds every cv.json that was read.
    expect(log.filter((line) => line.endsWith(` ${CV(ACME)}`))).toEqual([]);
    expect(dec(files.get(`${B}/${DAY}/${CV(ACME)}`))).toBe(writeCv(version()));
    expect(result.cvLeft).toBe(0);
    expect(result.nextBase.cvs).toEqual({});
    expect(result.incoming?.versions).toEqual([{ folder: ACME, cv: version() }]);
    expect(result.summary?.applications).toMatchObject({ versions: 1, versionsToCheck: 0 });
    // The number says what the folder holds, never what this browser holds: a cv.json was read there.
    expect(numberIn(files)).toBe(7);
  });

  it('once the merge has landed, the next Save finds both the same and settles it', async () => {
    const files = folderWithCv(writeCv(version()));
    const first = await save(files, [record(ACME), record(BIRCH)]);
    const second = await save(files, [record(ACME, { cv: version() }), record(BIRCH)], first.result.nextBase);
    expect(second.log.filter((line) => line.endsWith(` ${CV(ACME)}`))).toEqual([]);
    expect(second.result.nextBase.cvs).toEqual({ [ACME]: await sha256(writeCv(version())) });
  });

  it('a cv.json the reader couldn’t read, for a record with none here, stays and is counted', async () => {
    const files = folderWithCv('{ not json');
    const { result } = await save(files, [record(ACME), record(BIRCH)]);
    expect(dec(files.get(CV(ACME)))).toBe('{ not json');
    expect(result.cvLeft).toBe(1);
    expect(numberIn(files)).toBe(7);
  });

  it('nothing here ever deletes a cv.json: a browser with no version leaves the folder’s where it is', async () => {
    const files = folderOf([record(ACME, { cv: version() }), record(BIRCH)]);
    const settled: FolderBase = { ...emptyBase(), cvs: { [ACME]: await sha256(writeCv(version())) } };
    const { log } = await save(files, [record(ACME), record(BIRCH)], settled);
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(version()));
    expect(log.filter((line) => line.startsWith('remove '))).toEqual([]);
  });
});

describe('a stored value the folder never gets (the owner’s choice, 2026-12-04)', () => {
  it.each([
    ['one the app can’t read as a version', UNREADABLE],
    ['one JSON can’t carry', new Date(0)],
  ])('%s is not written and is counted; the number stays as it was', async (_what, held) => {
    const files = new Map<string, Uint8Array>();
    const { result } = await save(files, [record(ACME, { cv: held }), record(BIRCH)]);
    expect(own(files).some((name) => name.endsWith('cv.json'))).toBe(false);
    expect(result).toMatchObject({ cvNotWritten: 1, cvLeft: 0 });
    expect(result.nextBase.cvs).toEqual({});
    expect(numberIn(files)).toBe(2);
  });

  it('what the folder holds there stays as it is, even where this browser settled it', async () => {
    const files = folderOf([record(ACME, { cv: version() }), record(BIRCH)]);
    const settled: FolderBase = { ...emptyBase(), cvs: { [ACME]: await sha256(writeCv(version())) } };
    const { result } = await save(files, [record(ACME, { cv: UNREADABLE }), record(BIRCH, { cv: new Date(0) })], settled);
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(version()));
    expect(own(files)).not.toContain(CV(BIRCH));
    expect(result.cvNotWritten).toBe(2);
    expect(result.nextBase.cvs).toEqual(settled.cvs);
  });
});

describe('the number counts a cv.json only under a name the app makes', () => {
  it('one anywhere else is not the app’s file: it is not read, and it does not make the folder say 7', () => {
    const existing = [...folderOf([record(ACME), record(BIRCH)])].map(([name, data]) => ({ name, data }));
    for (const name of ['cv.json', 'applications/Not A Folder/cv.json', 'applications/notes/cv.json', `applications/${ACME}/deeper/cv.json`]) {
      const plan = planFolderWrite([...existing, { name, data: enc(writeCv(version())) }], stored(), { records: [record(ACME), record(BIRCH)], hashOf: (text) => text });
      expect(plan.writes.map((file) => file.name)).not.toContain(JSON_FILE);
    }
    // Under the application's own name it does: the JSON is written again, saying 7.
    const plan = planFolderWrite([...existing, { name: CV(ACME), data: enc(writeCv(version())) }], stored(), { records: [record(ACME), record(BIRCH)], hashOf: (text) => text });
    expect((JSON.parse(dec(plan.writes.find((file) => file.name === JSON_FILE)?.data)) as { format_version: number }).format_version).toBe(7);
  });
});

describe('two stated limits of the number (FRD D24)', () => {
  it('a Save that stops before get-me-hired.json can leave a cv.json in a folder that says less than 7', async () => {
    const files = folderOf([record(ACME), record(BIRCH)]);
    expect(numberIn(files)).toBe(2);
    const made = memFolder(files, { failOn: JSON_FILE });
    const result = await writeFolder(made.folder, stored(), DAY, { records: [record(ACME, { cv: version() }), record(BIRCH)] });
    expect(result).toMatchObject({ ok: false, problem: 'write-failed' });
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(version()));
    expect(numberIn(files)).toBe(2);
  });

  it('a cv.json write skipped at write time can leave a 7 with no cv.json under that exact name', async () => {
    const upper = ACME.replace('acme', 'ACME');
    const files = new Map<string, Uint8Array>([[POST_FILE(upper), enc(writePostingMd(post('Written by hand.')))]]);
    const made = memFolder(files, { caseless: true });
    const result = await writeFolder(made.folder, stored(), DAY, { records: [record(ACME, { cv: version() }), record(BIRCH)] });
    if (!result.ok) throw new Error(result.problem);
    expect([...files.keys()].some((name) => name.toLowerCase() === CV(ACME))).toBe(false);
    expect(numberIn(files)).toBe(7);
  });
});

describe('what a Save says', () => {
  const outcome = (change: Partial<SaveOutcome>): SaveOutcome => ({ wrote: 0, backedUp: false, keptAsWritten: 0, blockedRows: 0, heldPeople: 0, cvLeft: 0, cvNotWritten: 0, added: 0, copied: 0, ...change });
  const merged = (change: Partial<MergeSummary['applications']>): Pick<MergeSummary, 'applications' | 'reportsKeptAway'> => {
    const read = readBackupFiles(backupFiles(emptyData(), []));
    if (!read.ok) throw new Error(read.problem);
    return { reportsKeptAway: [], applications: { ...mergeBackup(emptyData(), read.incoming, false).summary.applications, ...change } };
  };

  it('the two sentences, word for word', () => {
    expect(f.cvsNotSaved(1)).toBe('1 CV wasn’t saved to your folder: this browser holds it in a form the app can’t read.');
    expect(f.cvsNotSaved(2)).toBe('2 CVs weren’t saved to your folder: this browser holds them in a form the app can’t read.');
    expect(f.cvsToCheck(1)).toBe('Check 1 CV from your folder before you use it: it was made with facts or a brief that differ from yours.');
    expect(f.cvsToCheck(2)).toBe('Check 2 CVs from your folder before you use them: they were made with facts or a brief that differ from yours.');
  });

  it('a version kept back is said, and "nothing was changed" is never said with it', () => {
    expect(folderSaveMessage(outcome({ cvNotWritten: 1 }), DAY)).toBe(`${f.nothingWritten} ${f.cvsNotSaved(1)}`);
    expect(folderSaveMessage(outcome({ cvNotWritten: 2, cvLeft: 1 }), DAY)).toBe(`${f.nothingWritten} ${f.cvLeft(1)} ${f.cvsNotSaved(2)}`);
    expect(folderSaveMessage(outcome({ cvLeft: 1 }), DAY)).toBe(`${f.nothingWritten} ${f.cvLeft(1)}`);
    expect(folderSaveMessage(outcome({}), DAY)).toBe(f.nothingToSave);
    const wrote = folderSaveMessage(outcome({ wrote: 3, cvNotWritten: 1 }), DAY);
    expect(wrote.startsWith('Saved 3 files to your folder.')).toBe(true);
    expect(wrote.endsWith(f.cvsNotSaved(1))).toBe(true);
    expect(folderSaveMessage(outcome({ wrote: 3 }), DAY)).not.toContain('CV');
  });

  it('a version to check first is said in the folder’s words, and nothing else of the versions that came in', () => {
    const text = folderSaveWithMerge(outcome({ wrote: 1 }), DAY, merged({ versions: 3, versionsReplaced: 1, versionsNewer: 2, versionsToCheck: 2 }));
    expect(text.endsWith(f.cvsToCheck(2))).toBe(true);
    expect(text).not.toMatch(/backup’s|the backup|newer version|brought in/);
    expect(folderSaveWithMerge(outcome({ wrote: 1 }), DAY, merged({ versions: 3, versionsNewer: 2 }))).not.toContain('CV');
    expect(folderSaveWithMerge(outcome({ wrote: 1 }), DAY, null)).not.toContain('CV');
    // A Read's message is the backup's, with the backup's own sentences.
    expect(b.cvsToCheck(1)).toContain('from the backup');
  });
});

describe('a Save and a Read through the tab’s queue', () => {
  const linked = (files: Map<string, Uint8Array>) => {
    const made = memFolder(files);
    const allowed = async () => 'granted' as const;
    return { ...made, folder: { ...made.folder, queryPermission: allowed, requestPermission: allowed } as unknown as LinkedFolder };
  };
  const holding = (acme: Partial<ApplicationRecord> = {}) => setUp({ data: { ...stored(), formatVersion: 2, revision: 1 }, [recordKey(ACME)]: record(ACME, acme), [recordKey(BIRCH)]: record(BIRCH) });
  /** A tab, and the two actions a Save needs, built on it as state.tsx builds them. `between` runs after the records are read. */
  const tab = async () => {
    const sync = new TabSync({ load: loadData, save: saveData, saveRecords: saveRecordEdits }, { replace: () => {}, dropped: () => {}, newer: () => {} });
    const first = sync.start(await loadData());
    if (!first) throw new Error('no data');
    const held = { current: first, between: async () => {} };
    const actions = {
      savedSnapshot: async () => {
        const saved = await loadSavedState();
        if (!saved.data) throw new Error('nothing saved');
        return { data: saved.data, records: saved.records };
      },
      importBackup: async (incoming: Incoming, replaceProfile: boolean, replaceBank: boolean) => {
        const records = await loadApplicationRecords();
        await held.between();
        const merged = mergeBackup(held.current, incoming, replaceProfile, replaceBank, { records, replace: false });
        const outcome = await sync.write(merged.data, merged.records);
        if (outcome === 'saved') held.current = merged.data;
        return { ...merged.summary, saved: outcome === 'saved' };
      },
    };
    return { sync, held, actions };
  };

  it('a Save brings the folder’s version into a record with none, settles nothing for it yet, and the next Save settles it', async () => {
    const idb = holding();
    const files = folderWithCv(writeCv(version()));
    const { folder } = linked(files);
    const { actions } = await tab();
    const first = await saveToLinkedFolder(folder, actions, DAY);
    expect(first).toMatchObject({ ok: true, tone: 'info' });
    expect(recordIn(idb, ACME)).toMatchObject({ cv: version(), writtenAt: 2 });
    expect((await loadData())?.cvFolders).toEqual([ACME]);
    expect((await loadFolderBase()).cvs).toEqual({});
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(version()));
    const second = await saveToLinkedFolder(folder, actions, DAY);
    expect(second).toMatchObject({ ok: true, tone: 'info' });
    expect((await loadFolderBase()).cvs).toEqual({ [ACME]: await sha256(writeCv(version())) });
  });

  it('a record that moved before the merge landed: the Save says so, nothing is settled for its cv.json, and a later Save leaves that file', async () => {
    const idb = holding();
    const files = folderWithCv(writeCv(version()));
    const { folder } = linked(files);
    const { sync, held, actions } = await tab();
    // Another tab saves the record between the read and the import: the same brief, so only its count moves.
    held.between = async () => {
      await saveRecordEdits([{ folder: ACME, readAt: 1, brief: brief() }]);
    };
    const first = await saveToLinkedFolder(folder, actions, DAY);
    expect(first).toEqual({ ok: false, text: f.mergeNotSaved });
    expect(recordIn(idb, ACME)).not.toHaveProperty('cv');
    expect(recordIn(idb, ACME)?.writtenAt).toBe(2);
    expect((await loadFolderBase()).cvs).toEqual({});
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(version()));

    // The record gets another version, another way. The folder's cv.json was never held here, so it is not
    // this browser's to write over: it is left, counted, and its bytes stay.
    held.between = async () => {};
    expect(await sync.write(held.current, { versions: [{ folder: ACME, readAt: 2, cv: OTHER }] })).toBe('saved');
    expect(recordIn(idb, ACME)).toMatchObject({ cv: OTHER });
    const second = await saveToLinkedFolder(folder, actions, DAY);
    expect(second.ok).toBe(true);
    expect(second.text).toContain(f.cvLeft(1));
    expect(dec(files.get(CV(ACME)))).toBe(writeCv(version()));
    expect(recordIn(idb, ACME)).toMatchObject({ cv: OTHER });
    expect((await loadFolderBase()).cvs).toEqual({});
  });

  it('a version to check first turns the Save’s message into a check-first one, with the folder’s sentence', async () => {
    holding();
    // Its line backs a requirement neither brief holds: counted to check (backup.ts, versionToCheck).
    const odd = version({ roles: [{ id: 'r_own', mode: 'line', facts: [] }, { id: 'r_acme', mode: 'full', facts: [{ factIds: ['f_acme-checkout'], backs: ['q9'] }] }] });
    const { folder } = linked(folderWithCv(writeCv(odd)));
    const { actions } = await tab();
    const saved = await saveToLinkedFolder(folder, actions, DAY);
    expect(saved).toMatchObject({ ok: true, tone: 'warning' });
    expect(saved.text.endsWith(f.cvsToCheck(1))).toBe(true);
  });

  it('a version kept back turns the Save’s message into a check-first one too', async () => {
    holding({ cv: UNREADABLE });
    const files = new Map<string, Uint8Array>();
    const { folder } = linked(files);
    const { actions } = await tab();
    const saved = await saveToLinkedFolder(folder, actions, DAY);
    expect(saved).toMatchObject({ ok: true, tone: 'warning' });
    expect(saved.text.endsWith(f.cvsNotSaved(1))).toBe(true);
    expect(own(files).some((name) => name.endsWith('cv.json'))).toBe(false);
  });

  it('a Read whose record moved first is refused whole: stale, nothing changed, and the base is left alone', async () => {
    const idb = holding();
    const { sync, held } = await tab();
    const incoming = await incomingOf(folderWithCv(writeCv(version())));
    const merged = mergeBackup(held.current, incoming, false, false, { records: await loadApplicationRecords(), replace: false });
    expect(merged.records.versions).toEqual([{ folder: ACME, readAt: 1, cv: version() }]);
    await saveRecordEdits([{ folder: ACME, readAt: 1, brief: brief() }]);
    const before = JSON.stringify([...idb.records]);
    expect(await sync.write(merged.data, merged.records)).toBe('stale');
    expect(JSON.stringify([...idb.records])).toBe(before);
    expect(recordIn(idb, ACME)).not.toHaveProperty('cv');
    // The screen says nothing was brought in, and settles nothing: afterSaved comes after the check.
    const screen = readFileSync(new URL('./screens/Data.tsx', import.meta.url), 'utf8');
    const refused = screen.indexOf("if (!summary.saved) return onDone({ tone: 'failure', text: b.notSaved });");
    const settles = screen.indexOf('await afterSaved?.(pending)');
    expect(refused).toBeGreaterThan(0);
    expect(settles).toBeGreaterThan(refused);
    expect(screen).toContain('afterSaved={async (incoming) => saveFolderBase(await baseAfterRead(incoming, await loadFolderBase()))}');
  });
});

describe('Delete a person: a cv.json is never deleted, and never passed over unread', () => {
  const ana: PersonToFind = { name: 'Ana Okoro', addresses: ['ana@okoro.example'], byName: true };
  const naming = writeCv(version({ summary: { from: 'written', text: 'I built the checkout with Ana Okoro.' } }));
  const OLD = '2026-12-03';

  it('no cv.json and no copy of one is on the list of files the app may delete; its copies are on the kept list', () => {
    const copies = [CV(ACME), `applications/${ACME}/cv-a1b2c3d4.json`, `applications/${ACME}/cv-${'a'.repeat(64)}.json`];
    for (const path of copies) {
      expect(isDeletableCopy(path)).toBe(false);
      expect(isKeptCopy(path)).toBe(true);
    }
    for (const path of ['cv.json', `applications/${ACME}/deeper/cv.json`, 'applications/Not A Folder/cv.json', `applications/${ACME}/cv (1).json`, `applications/${ACME}/cv.json.bak`]) {
      expect(isDeletableCopy(path)).toBe(false);
      expect(isKeptCopy(path)).toBe(false);
    }
    // The post and brief copies are still the ones that may go.
    expect(isDeletableCopy(POST_FILE(ACME))).toBe(true);
    expect(isDeletableCopy(BRIEF_FILE(ACME))).toBe(true);
  });

  it('the folder’s own cv.json is named when it holds them, its day copies are read and named as kept, and none is deleted', async () => {
    const files = new Map<string, Uint8Array>([
      [POST_FILE(ACME), enc(writePostingMd(post()))],
      [CV(ACME), enc(naming)],
      [POST_FILE(BIRCH), enc(writePostingMd(post()))],
      [CV(BIRCH), enc(writeCv(version()))],
      [`${B}/${OLD}/.complete`, enc('')],
      [`${B}/${OLD}/${POST_FILE(ACME)}`, enc(writePostingMd(post('Write to ana@okoro.example')))],
      [`${B}/${OLD}/${CV(ACME)}`, enc(naming)],
      [`${B}/${OLD}/applications/${ACME}/cv-a1b2c3d4.json`, enc(naming)],
      [`${B}/${OLD}/${CV(BIRCH)}`, enc(writeCv(version()))],
      // Under a name the app doesn't make: not the app's copy, so not looked at, and never offered for deleting.
      [`${B}/${OLD}/applications/kettle/cv.json`, enc(naming)],
      [`${B}/${OLD}/applications/kettle/posting.md`, enc(writePostingMd(post('Write to ana@okoro.example')))],
    ]);
    const removed: string[] = [];
    const { folder } = memFolder(files, {
      onRemove: (path, recursive, isDirectory) => {
        if (recursive || isDirectory) throw new Error(`removeEntry on ${path}`);
        removed.push(path);
      },
    });
    const scan = await scanForPerson(folder, ana);
    if ('problem' in scan) throw new Error('unreadable');
    expect(scan.live).toEqual([CV(ACME)]);
    expect(scan.copies.map((copy) => `${copy.day}/${copy.path}`)).toEqual([`${OLD}/${POST_FILE(ACME)}`]);
    expect(scan.kept).toEqual([`${OLD}/applications/${ACME}/cv-a1b2c3d4.json`, `${OLD}/${CV(ACME)}`]);
    expect(scan.unreadable).toEqual([]);
    const result = await clearCopies(folder, scan.copies);
    expect(result.deleted).toEqual([`${OLD}/${POST_FILE(ACME)}`]);
    expect(removed).toEqual([`${B}/${OLD}/${POST_FILE(ACME)}`]);
    for (const name of [CV(ACME), `${B}/${OLD}/${CV(ACME)}`, `${B}/${OLD}/applications/${ACME}/cv-a1b2c3d4.json`, `${B}/${OLD}/${CV(BIRCH)}`]) expect(files.has(name)).toBe(true);
  });

  it('a copied cv.json that can’t be read is named as not checked', async () => {
    const files = new Map<string, Uint8Array>([
      [POST_FILE(ACME), enc(writePostingMd(post()))],
      [`${B}/${OLD}/.complete`, enc('')],
      [`${B}/${OLD}/${CV(ACME)}`, enc('{ not json')],
    ]);
    const scan = await scanForPerson(memFolder(files).folder, ana);
    if ('problem' in scan) throw new Error('unreadable');
    expect(scan.unreadable).toEqual([`${OLD}/${CV(ACME)}`]);
    expect(scan.kept).toEqual([]);
  });

  it('the dialog’s two sentences name the CV copies among the kept ones', () => {
    const c = strings.lead.clearCopies;
    expect(c.kept).toBe('Kept by your choice, the profile.md, bank.json and cv.json copies:');
    expect(c.confirmBody).toBe('They are in .get-me-hired/backups in your folder. Each day’s profile.md, bank.json and cv.json copies are kept, so a day’s copy will be partial. This can’t be undone.');
  });
});
