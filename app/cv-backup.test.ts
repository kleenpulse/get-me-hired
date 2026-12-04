import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APPLICATIONS_CSV_HEADER, type ApplicationRow } from '@/core/applications';
import type { Bank } from '@/core/bank';
import type { Brief } from '@/core/brief';
import { backedIds, cvProblems, namesTheSame, writeCv, type CvVersion } from '@/core/cv';
import type { Posting } from '@/core/posting';
import { sampleBank } from '@/fixtures/bank';
import { fakeIndexedDb } from '@/fixtures/idb';
import { memFolder } from '@/fixtures/mem-folder';
import { backupFiles, backupZip, cvFile, cvsNotInBackup, mergeBackup, readBackup, readBackupFiles, type Incoming } from './backup';
import { storedCv } from './cv-store';
import { emptyData, type AppApplication, type AppData } from './data';
import { readFolder } from './folder';
import { checkFirst, importMessage, versionsMessage } from './folder-message';
import { writeFolder } from './folder-write';
import { inflateRaw } from './inflate';
import { applyInMemory } from './memory-records';
import { loadApplicationRecords, loadData, loadSavedState, recordKey, saveData, saveRecordEdits, StaleDataError, StaleRecordError, type ApplicationRecord, type RecordChange } from './storage';
import { strings } from './strings';
import { TabSync } from './tab-sync';

// A CV version in a backup (FR-14.1, FRD D24, §11.4, §11.8): the ZIP's cv.json,
// what an import does with it, and the linked folder still carrying none.
// Nothing here is a real person: the bank is the fixture's invented one.

const ACME = '2026-12-01-acme-frontend-engineer';
const BIRCH = '2026-12-02-birch-designer';
const CEDAR = '2026-12-03-cedar-engineer';
const DAY = '2026-12-04';
const NOW = new Date('2026-12-04T12:00:00Z');
const JSON_FILE = 'get-me-hired.json';
const CV_FILE = (folder: string) => `applications/${folder}/cv.json`;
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
/** The same version with its one backed line pointing at other requirements. */
const backing = (backs: string[]): CvVersion =>
  version({
    roles: [
      { id: 'r_own', mode: 'line', facts: [] },
      { id: 'r_acme', mode: 'full', facts: [{ factIds: ['f_acme-checkout'], backs }] },
    ],
  });
const OTHER = version({ revision: 2 });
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
  // The skills are the ones the fixture bank finds in the quote, as a brief checked on import holds them.
  requirements: requirements.map(([id, quote]) => ({ id, kind: 'must', label: quote, quote, skills: /React/.test(quote) ? ['React'] : [] })),
  knockouts: [],
});
const record = (folder: string, extra: Partial<ApplicationRecord> = {}): ApplicationRecord => ({ folder, posting: post(), brief: brief(), writtenAt: 1, ...extra });
const stored = (change: Partial<AppData> = {}): AppData => ({ ...emptyData(), bank: sampleBank(), applications: [app(ACME), app(BIRCH, { company: 'Birch' })], ...change });

/** The files of a backup ZIP, and what the ZIP's reader makes of them. */
const zipFiles = (data: AppData, records: readonly ApplicationRecord[]) => backupFiles(data, records, { versions: true });
const incomingOf = (files: ReturnType<typeof zipFiles>): Incoming => {
  const read = readBackupFiles(files, { versions: true });
  if (!read.ok) throw new Error(read.problem);
  return read.incoming;
};
/** A backup of two applications, the first with a version. */
const theirs = (cv: unknown = version(), extra: Partial<ApplicationRecord> = {}) => incomingOf(zipFiles(stored(), [record(ACME, { cv, ...extra }), record(BIRCH)]));
/** The same backup with no version for the first. */
const theirsWithout = (extra: Partial<ApplicationRecord> = {}) => incomingOf(zipFiles(stored(), [record(ACME, extra), record(BIRCH)]));
const jsonOf = (files: ReturnType<typeof zipFiles>) => JSON.parse(dec(files.find((file) => file.name === JSON_FILE)?.data)) as { format_version: number };
const names = (files: ReturnType<typeof zipFiles>) => files.map((file) => file.name);

/** Every folder a change names, by the step that names it. */
const folders = (change: RecordChange) => ({
  create: (change.create ?? []).map((entry) => entry.folder),
  replace: (change.replace ?? []).map((entry) => entry.folder),
  versions: (change.versions ?? []).map((entry) => entry.folder),
});

const setUp = (initial: Record<string, unknown>) => {
  const idb = fakeIndexedDb(initial);
  vi.stubGlobal('indexedDB', idb.factory);
  vi.stubGlobal('IDBKeyRange', idb.keyRange);
  return idb;
};
const dataIn = (idb: ReturnType<typeof setUp>) => idb.records.get('data') as AppData & { revision: number };
const recordIn = (idb: ReturnType<typeof setUp>, folder: string) => idb.records.get(recordKey(folder)) as ApplicationRecord | undefined;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the fixtures', () => {
  it('are versions the bank has nothing against, and the other one differs in its bytes', () => {
    expect(cvProblems(version(), sampleBank())).toEqual([]);
    expect(cvProblems(OTHER, sampleBank())).toEqual([]);
    expect(writeCv(OTHER)).not.toBe(writeCv(version()));
    expect(storedCv({ cv: UNREADABLE }).kind).toBe('unreadable');
  });
});

describe('writing a backup', () => {
  it('with no version, every file is byte for byte what it is with the option off', () => {
    const records = [record(ACME), record(BIRCH)];
    for (const data of [stored(), stored({ removedApplications: [CEDAR] }), stored({ applications: [{ ...app(ACME), notes: 'Mine' }] }), emptyData()]) {
      const off = backupFiles(data, records);
      const on = zipFiles(data, records);
      expect(on.map((file) => [file.name, dec(file.data)])).toEqual(off.map((file) => [file.name, dec(file.data)]));
    }
  });

  it('a version is written as cv.json after its post and brief, by writeCv, and the file says 7', () => {
    const files = zipFiles(stored(), [record(BIRCH), record(ACME, { cv: version() })]);
    expect(names(files).filter((name) => name.startsWith('applications/'))).toEqual([
      `applications/${ACME}/posting.md`,
      `applications/${ACME}/brief.json`,
      CV_FILE(ACME),
      `applications/${BIRCH}/posting.md`,
      `applications/${BIRCH}/brief.json`,
    ]);
    expect(dec(files.find((file) => file.name === CV_FILE(ACME))?.data)).toBe(writeCv(version()));
    expect(jsonOf(files).format_version).toBe(7);
  });

  it('7 wins over the notes’ 5 and the removed list’s 6, and the JSON gains no key', () => {
    const data = stored({ applications: [{ ...app(ACME), notes: 'Mine' }], removedApplications: [CEDAR] });
    const withCv = zipFiles(data, [record(ACME, { cv: version() })]);
    const without = zipFiles(data, [record(ACME)]);
    expect(jsonOf(without).format_version).toBe(6);
    expect(jsonOf(withCv).format_version).toBe(7);
    expect(Object.keys(jsonOf(withCv))).toEqual(Object.keys(jsonOf(without)));
    expect(dec(withCv.find((file) => file.name === JSON_FILE)?.data)).not.toMatch(/cvFolders|bankVersionAt/);
  });

  it('with the option off, the same records give no cv.json and never 7', () => {
    const files = backupFiles(stored({ cvFolders: [ACME] }), [record(ACME, { cv: version() })]);
    expect(names(files)).not.toContain(CV_FILE(ACME));
    expect(jsonOf(files).format_version).toBe(2);
  });

  it('a version held with a field this app doesn’t know keeps it in the file', () => {
    const files = zipFiles(stored(), [record(ACME, { cv: { ...version(), shade: 'ink' } })]);
    expect(JSON.parse(dec(files.find((file) => file.name === CV_FILE(ACME))?.data))).toMatchObject({ version: 1, shade: 'ink' });
  });

  it('something stored there that the app can’t read is written as held, and the file says 7 for it', () => {
    const files = zipFiles(stored(), [record(ACME, { cv: UNREADABLE })]);
    expect(dec(files.find((file) => file.name === CV_FILE(ACME))?.data)).toBe('{\n  "nope": true\n}\n');
    expect(jsonOf(files).format_version).toBe(7);
    expect(cvsNotInBackup([record(ACME, { cv: UNREADABLE })])).toBe(0);
    // An import refuses that one file and brings the rest in.
    const merged = mergeBackup(emptyData(), incomingOf(files), false);
    expect(merged.summary.applications).toMatchObject({ added: 2, refused: 1, versions: 0, versionsNewer: 0 });
    expect(merged.records.create?.every((entry) => entry.cv === undefined)).toBe(true);
  });

  it('a stored value from a newer app is written as held, and an import says it is newer', () => {
    const files = zipFiles(stored(), [record(ACME, { cv: { version: 2, future: true } })]);
    expect(incomingOf(files)).toMatchObject({ versions: [], versionsNewer: 1, versionsRefused: 0 });
  });

  it('a version the app reads, holding a field JSON can’t carry, is not written with that field flattened', () => {
    // storedCv reads through JSON: a map comes out as {} and a date as text, so each of these passes the read.
    for (const extra of [new Map([['a', 1]]), new Date(0), [new Set([1])], { deep: { n: Number.NaN } }]) {
      const held = { ...version(), extra };
      expect(storedCv({ cv: held }).kind).toBe('ok');
      expect(cvFile({ cv: held })).toEqual({ kind: 'lost' });
      const files = zipFiles(stored(), [record(ACME, { cv: held }), record(BIRCH)]);
      expect(names(files)).not.toContain(CV_FILE(ACME));
      expect(jsonOf(files).format_version).toBe(2);
      expect(cvsNotInBackup([record(ACME, { cv: held }), record(BIRCH, { cv: version() })])).toBe(1);
    }
    // A line whose words are not set holds nothing JSON would lose: the version is written, by writeCv.
    const unset = version();
    const line = unset.roles[1]?.facts[0];
    if (!line) throw new Error('the fixture has no line');
    line.text = undefined;
    expect(cvFile({ cv: unset })).toEqual({ kind: 'file', text: writeCv(version()) });
    expect(cvFile({ cv: { ...version(), extra: { kept: [1, 'two', null] } } }).kind).toBe('file');
  });

  it('what JSON can’t carry whole is not written, is counted for the download, and makes no file say 7', () => {
    const cycle: Record<string, unknown> = { a: 1 };
    cycle.self = cycle;
    const shared = { a: 1 };
    const gap: unknown[] = [];
    gap[1] = 1;
    for (const held of [new Map([['a', 1]]), 10n, new Date(0), cycle, [undefined], gap, { n: Number.NaN }, [new Set([1])]]) {
      expect(cvFile({ cv: held }).kind).toBe('lost');
      const files = zipFiles(stored(), [record(ACME, { cv: held })]);
      expect(names(files)).not.toContain(CV_FILE(ACME));
      expect(jsonOf(files).format_version).toBe(2);
      expect(cvsNotInBackup([record(ACME, { cv: held }), record(BIRCH, { cv: version() })])).toBe(1);
    }
    // The same object twice is no cycle, and plain values of every kind are carried.
    expect(cvFile({ cv: { one: shared, two: shared, list: [null, true, 'x', 1.5] } }).kind).toBe('file');
    expect(cvFile({ cv: 'just text' })).toEqual({ kind: 'file', text: '"just text"\n' });
    // A key that holds nothing is left out by JSON, and nothing is lost with it.
    expect(cvFile({ cv: { a: undefined, b: 1 } })).toEqual({ kind: 'file', text: '{\n  "b": 1\n}\n' });
    expect(cvFile({})).toEqual({ kind: 'none' });
    expect(cvsNotInBackup([record(ACME), record(BIRCH, { cv: version() }), record(CEDAR, { cv: UNREADABLE })])).toBe(0);
    // A record under a name the app doesn't make is in no backup at all, so it is not counted as a CV left out.
    expect(cvsNotInBackup([record('Not A Folder', { cv: new Date(0) })])).toBe(0);
  });

  it('the download counts them, and state.tsx hands the count to the screen', () => {
    const state = readFileSync(new URL('./state.tsx', import.meta.url), 'utf8');
    expect(state).toContain('return { cvsLeftOut: cvsNotInBackup(records) };');
    const screen = readFileSync(new URL('./screens/Data.tsx', import.meta.url), 'utf8');
    expect(screen).toContain("if (cvsLeftOut > 0) setMessage({ tone: 'warning', text: b.cvsNotInBackup(cvsLeftOut) });");
  });
});

describe('reading a backup', () => {
  it('the ZIP round trip gives the version back, by readCv', async () => {
    const read = await readBackup(backupZip(stored(), NOW, [record(ACME, { cv: version() }), record(BIRCH)]), inflateRaw);
    if (!read.ok) throw new Error(read.problem);
    expect(read.incoming.versions).toEqual([{ folder: ACME, cv: version() }]);
    expect(read.incoming).toMatchObject({ versionsRefused: 0, versionsNewer: 0 });
    expect(read.incoming.postings.map((entry) => entry.folder)).toEqual([ACME, BIRCH]);
  });

  it('a ZIP that says 8 is refused whole', async () => {
    const files = zipFiles(stored(), [record(ACME, { cv: version() })]).map((file) =>
      file.name === JSON_FILE ? { name: file.name, data: enc(dec(file.data).replace('"format_version": 7', '"format_version": 8')) } : file,
    );
    expect(readBackupFiles(files, { versions: true })).toEqual({ ok: false, problem: 'newer' });
  });

  it('cv.json is read whatever number the JSON says, and with no JSON at all', () => {
    const files = zipFiles(stored(), [record(ACME, { cv: version() })]);
    const saysTwo = files.map((file) => (file.name === JSON_FILE ? { name: file.name, data: enc(dec(file.data).replace('"format_version": 7', '"format_version": 2')) } : file));
    expect(incomingOf(saysTwo).versions).toHaveLength(1);
    expect(incomingOf(files.filter((file) => file.name !== JSON_FILE)).versions).toHaveLength(1);
  });

  const withCvFiles = (...texts: [name: string, text: string][]) => [
    ...zipFiles(stored(), [record(ACME), record(BIRCH)]),
    ...texts.map(([name, text]) => ({ name, data: enc(text) })),
  ];

  it('a newer cv.json is left out alone and counted apart', () => {
    const incoming = incomingOf(withCvFiles([CV_FILE(ACME), writeCv(version()).replace('"version": 1', '"version": 2')], [CV_FILE(BIRCH), writeCv(version())]));
    expect(incoming.versions?.map((entry) => entry.folder)).toEqual([BIRCH]);
    expect(incoming).toMatchObject({ versionsNewer: 1, versionsRefused: 0 });
    expect(incoming.postings).toHaveLength(2);
    expect(mergeBackup(emptyData(), incoming, false).summary.applications).toMatchObject({ added: 2, refused: 0, versions: 1, versionsNewer: 1 });
  });

  it('a damaged one, one under a name the app doesn’t make, and a repeat are each left out alone', () => {
    const incoming = incomingOf(
      withCvFiles(
        [CV_FILE(ACME), '{'],
        [CV_FILE('Not A Folder'), writeCv(version())],
        [CV_FILE(BIRCH), writeCv(version())],
        [CV_FILE(BIRCH), writeCv(OTHER)],
      ),
    );
    expect(incoming.versions).toEqual([{ folder: BIRCH, cv: version() }]);
    expect(incoming).toMatchObject({ versionsRefused: 3, versionsNewer: 0 });
    expect(mergeBackup(emptyData(), incoming, false).summary.applications).toMatchObject({ added: 2, refused: 3, versions: 1 });
  });

  it('a version whose shape is wrong is refused by readCv, never read in part', () => {
    const noRoles = writeCv(version()).replace('"roles"', '"rolls"');
    expect(incomingOf(withCvFiles([CV_FILE(ACME), noRoles]))).toMatchObject({ versions: [], versionsRefused: 1 });
  });

  it('with the option off no cv.json is read, and a file that says 7 is refused', () => {
    const files = zipFiles(stored(), [record(ACME, { cv: version() })]);
    expect(readBackupFiles(files)).toEqual({ ok: false, problem: 'newer' });
    const saysSix = files.map((file) => (file.name === JSON_FILE ? { name: file.name, data: enc(dec(file.data).replace('"format_version": 7', '"format_version": 6')) } : file));
    const read = readBackupFiles(saysSix);
    if (!read.ok) throw new Error(read.problem);
    expect(read.incoming).toMatchObject({ versions: [], versionsRefused: 0, versionsNewer: 0 });
  });

  it('only the ZIP’s reader and writer turn the option on', () => {
    const backup = readFileSync(new URL('./backup.ts', import.meta.url), 'utf8');
    expect(backup.match(/versions: true/g)).toHaveLength(2);
    expect(backup).toContain('return readBackupFiles(files, { versions: true });');
    expect(backup).toContain('return writeZip(backupFiles(data, records, { versions: true }), now);');
    for (const name of ['./folder.ts', './folder-write.ts', './folder-save.ts', './folder-clear.ts', './state.tsx']) {
      expect(readFileSync(new URL(name, import.meta.url), 'utf8')).not.toMatch(/versions: true/);
    }
  });
});

describe('bringing a backup in', () => {
  const held = (extra: Partial<ApplicationRecord> = {}) => [record(ACME, extra), record(BIRCH)];
  const merge = (current: AppData, records: readonly ApplicationRecord[], incoming: Incoming, replace = false) => mergeBackup(current, incoming, false, false, { records, replace });

  it('into an empty browser: the version comes in on its new record, as readCv gave it', () => {
    const merged = merge(emptyData(), [], theirs());
    expect(merged.records.create?.map((entry) => [entry.folder, entry.cv])).toEqual([
      [ACME, version()],
      [BIRCH, undefined],
    ]);
    expect(folders(merged.records)).toMatchObject({ replace: [], versions: [] });
    expect(merged.summary.applications).toMatchObject({ added: 2, versions: 1, versionsReplaced: 0, versionsToCheck: 0, versionsNewer: 0 });
    expect(merged.data.cvFolders).toBeUndefined();
  });

  it('the same version on both sides is the same application', () => {
    const merged = merge(stored(), held({ cv: version() }), theirs());
    expect(merged.records).toEqual({ create: [], replace: [] });
    expect(merged.summary.applications).toMatchObject({ same: 2, kept: 0, versions: 0, versionsReplaced: 0, versionsToCheck: 0 });
  });

  it('held with no version: it comes in with no tick, over the copy read, and the application still counts as the same', () => {
    const merged = merge(stored(), held({ writtenAt: 4 }), theirs());
    expect(merged.records).toEqual({ create: [], replace: [], versions: [{ folder: ACME, readAt: 4, cv: version() }] });
    expect(merged.summary.applications).toMatchObject({ same: 2, kept: 0, replaced: 0, versions: 1, versionsReplaced: 0, versionsToCheck: 0 });
  });

  it('held with no version and another post: mine is kept, and the version still comes in', () => {
    const merged = merge(stored(), held({ posting: post(`${POST} Remote.`) }), theirs());
    expect(merged.records).toEqual({ create: [], replace: [], versions: [{ folder: ACME, readAt: 1, cv: version() }] });
    expect(merged.summary.applications).toMatchObject({ same: 1, kept: 1, versions: 1, versionsReplaced: 0 });
  });

  it('both hold one and they differ: mine is kept with no tick, and nothing is written', () => {
    const merged = merge(stored(), held({ cv: OTHER }), theirs());
    expect(merged.records).toEqual({ create: [], replace: [] });
    expect(merged.summary.applications).toMatchObject({ same: 1, kept: 1, versions: 0, versionsReplaced: 0, versionsToCheck: 0 });
  });

  it('both hold one and they differ: under the tick the backup’s is written over mine, and counted apart', () => {
    const merged = merge(stored(), held({ cv: OTHER, writtenAt: 3 }), theirs(), true);
    expect(merged.records.replace).toEqual([{ folder: ACME, posting: post(), brief: brief(), cv: version(), writtenAt: 3 }]);
    expect(folders(merged.records)).toMatchObject({ create: [], versions: [] });
    expect(merged.summary.applications).toMatchObject({ same: 1, replaced: 1, versions: 0, versionsReplaced: 1, versionsToCheck: 0 });
  });

  it('under the tick, a backup with no version for the job leaves mine: the record written over carries none', () => {
    const merged = merge(stored(), held({ cv: OTHER }), theirsWithout({ posting: post(`${POST} Remote.`) }), true);
    expect(merged.records.replace).toHaveLength(1);
    expect(merged.records.replace?.[0]).not.toHaveProperty('cv');
    expect(merged.summary.applications).toMatchObject({ replaced: 1, versions: 0, versionsReplaced: 0 });
  });

  it('a backup with no version for the job is no difference at all', () => {
    const merged = merge(stored(), held({ cv: OTHER }), theirsWithout());
    expect(merged.records).toEqual({ create: [], replace: [] });
    expect(merged.summary.applications).toMatchObject({ same: 2, kept: 0 });
  });

  it('one this app can’t read counts as held: kept with no tick, written over and counted under it, left alone by a backup with none', () => {
    const kept = merge(stored(), held({ cv: UNREADABLE }), theirs());
    expect(kept.records).toEqual({ create: [], replace: [] });
    expect(kept.summary.applications).toMatchObject({ kept: 1, versions: 0, versionsReplaced: 0 });
    const over = merge(stored(), held({ cv: UNREADABLE }), theirs(), true);
    expect(over.records.replace?.map((entry) => [entry.folder, entry.cv])).toEqual([[ACME, version()]]);
    expect(over.summary.applications).toMatchObject({ replaced: 1, versions: 0, versionsReplaced: 1 });
    const none = merge(stored(), held({ cv: UNREADABLE }), theirsWithout(), true);
    expect(none.records).toEqual({ create: [], replace: [] });
  });

  it('a field this app doesn’t know, on one side only, is a difference; on both, it is the same', () => {
    const shaded = { ...version(), shade: 'ink' };
    expect(merge(stored(), held({ cv: version() }), theirs(shaded)).summary.applications).toMatchObject({ same: 1, kept: 1 });
    expect(merge(stored(), held({ cv: shaded }), theirs()).summary.applications).toMatchObject({ same: 1, kept: 1 });
    expect(merge(stored(), held({ cv: shaded }), theirs(shaded)).summary.applications).toMatchObject({ same: 2, kept: 0 });
    // Taken, it is stored with the field.
    expect(merge(emptyData(), [], theirs(shaded)).records.create?.[0]?.cv).toMatchObject({ shade: 'ink' });
  });

  it('only the row differs, under the tick: the row is replaced, the record is not, and a version it lacks still comes in', () => {
    const current = stored({ applications: [app(ACME, { role: 'Staff engineer' }), app(BIRCH, { company: 'Birch' })] });
    const merged = merge(current, held(), theirs(), true);
    expect(merged.records).toEqual({ create: [], replace: [], versions: [{ folder: ACME, readAt: 1, cv: version() }] });
    expect(merged.summary.applications).toMatchObject({ replaced: 1, versions: 1, versionsReplaced: 0 });
  });

  it('a cv.json with no post anywhere is refused: a record is its post first', () => {
    const files = zipFiles(stored({ applications: [] }), [record(ACME, { cv: version() })]).filter((file) => !/posting\.md$|brief\.json$/.test(file.name));
    const merged = merge(emptyData(), [], incomingOf(files));
    expect(folders(merged.records)).toEqual({ create: [], replace: [], versions: [] });
    expect(merged.summary.applications).toMatchObject({ added: 0, orphans: 0, refused: 1, versions: 0 });
  });

  it('a cv.json alone for a record held here with none comes in', () => {
    const files = zipFiles(stored({ applications: [] }), [record(ACME, { cv: version() })]).filter((file) => !/posting\.md$|brief\.json$/.test(file.name));
    const merged = merge(stored(), held(), incomingOf(files));
    expect(folders(merged.records)).toEqual({ create: [], replace: [], versions: [ACME] });
    expect(merged.summary.applications).toMatchObject({ refused: 0, versions: 1 });
  });

  it('a post with no row, for a record held here: the version comes in with no tick, and the backup’s is written over mine under it', () => {
    const rowless = (cv: CvVersion) => incomingOf(zipFiles(stored({ applications: [] }), [record(ACME, { cv, posting: post(`${POST} Remote.`) })]));
    const none = merge(stored(), held(), rowless(version()));
    expect(none.records).toEqual({ create: [], replace: [], versions: [{ folder: ACME, readAt: 1, cv: version() }] });
    expect(none.summary.applications).toMatchObject({ kept: 1, versions: 1, versionsReplaced: 0 });
    const over = merge(stored(), held({ cv: OTHER }), rowless(version()), true);
    expect(over.records.replace?.map((entry) => [entry.folder, entry.cv])).toEqual([[ACME, version()]]);
    expect(folders(over.records).versions).toEqual([]);
    expect(over.summary.applications).toMatchObject({ replaced: 1, versions: 0, versionsReplaced: 1 });
  });

  it('a post with no row brings its version with it', () => {
    const merged = merge(emptyData(), [], incomingOf(zipFiles(stored({ applications: [] }), [record(ACME, { cv: version() })])));
    expect(merged.records.create?.map((entry) => [entry.folder, entry.cv])).toEqual([[ACME, version()]]);
    expect(merged.summary.applications).toMatchObject({ orphans: 1, versions: 1 });
  });

  it('a removed application’s version stays out with the rest of it, with and without a row', () => {
    const removed = { ...emptyData(), removedApplications: [ACME] };
    for (const incoming of [theirs(), incomingOf(zipFiles(stored({ applications: [app(BIRCH)] }), [record(ACME, { cv: version() }), record(BIRCH)]))]) {
      const merged = merge(removed, [], incoming);
      expect(folders(merged.records)).toEqual({ create: [BIRCH], replace: [], versions: [] });
      expect(merged.summary.applications).toMatchObject({ removedLeftOut: [ACME], versions: 0, versionsToCheck: 0 });
    }
  });

  it('a row held here with no record gets no version without its post: kept with no tick, both under it', () => {
    const kept = merge(stored(), [record(BIRCH)], theirs());
    expect(kept.records).toEqual({ create: [], replace: [] });
    expect(kept.summary.applications).toMatchObject({ kept: 1, versions: 0 });
    const taken = merge(stored(), [record(BIRCH)], theirs(), true);
    expect(taken.records.create?.map((entry) => [entry.folder, entry.cv])).toEqual([[ACME, version()]]);
    expect(taken.summary.applications).toMatchObject({ replaced: 1, versions: 1 });
  });

  it('never repairs a version and never refuses one for what cvProblems finds', () => {
    const broken = version({ projects: [{ id: 'p_tide-chart', facts: [{ factIds: ['f_gone'], backs: [] }] }] });
    expect(cvProblems(broken, sampleBank())).not.toEqual([]);
    const merged = merge(emptyData(), [], theirs(broken));
    expect(merged.records.create?.[0]?.cv).toEqual(broken);
    expect(merged.summary.applications).toMatchObject({ versions: 1, versionsToCheck: 1 });
  });

  it('never changes what it was given', () => {
    const current = Object.freeze(stored());
    const records = Object.freeze(held({ cv: Object.freeze(OTHER) }));
    const incoming = theirs();
    const before = JSON.stringify(incoming);
    merge(current, records, incoming, true);
    expect(JSON.stringify(incoming)).toBe(before);
  });

  // Every way one application can stand on both sides: the version always lands where the owner's two answers say,
  // and one folder is never named by two steps of the change.
  describe('every case of one application', () => {
    const MINE = { none: undefined, same: version(), other: OTHER, unreadable: UNREADABLE } as const;
    const cases = (['none', 'same', 'other', 'unreadable'] as const).flatMap((cv) =>
      [false, true].flatMap((otherPost) => [false, true].flatMap((otherRow) => [false, true].map((tick) => ({ cv, otherPost, otherRow, tick })))),
    );

    it.each(cases)('mine: $cv, another post: $otherPost, another row: $otherRow, tick: $tick', ({ cv, otherPost, otherRow, tick }) => {
      const current = stored({ applications: [app(ACME, otherRow ? { role: 'Staff engineer' } : {}), app(BIRCH, { company: 'Birch' })] });
      const mine = held({ ...(cv === 'none' ? {} : { cv: MINE[cv] }), ...(otherPost ? { posting: post(`${POST} Remote.`) } : {}) });
      const merged = merge(current, mine, theirs(), tick);
      const named = folders(merged.records);
      expect(named.create).toEqual([]);
      // One folder, one step.
      expect(named.replace.filter((folder) => named.versions.includes(folder))).toEqual([]);
      expect(named.replace.length + named.versions.length).toBeLessThanOrEqual(1);

      const held2 = cv === 'other' || cv === 'unreadable';
      const writtenOver = tick && (otherPost || held2);
      expect(named.replace).toEqual(writtenOver ? [ACME] : []);
      // The version lands: always for a record with none, only under the tick over one of mine, never over the same one.
      const rides = merged.records.replace?.[0]?.cv;
      if (cv === 'none') expect(writtenOver ? rides : merged.records.versions?.[0]?.cv).toEqual(version());
      if (cv === 'same') expect([rides, named.versions]).toEqual([undefined, []]);
      if (held2) expect([rides, named.versions]).toEqual([tick ? version() : undefined, []]);
      expect(merged.summary.applications).toMatchObject({
        versions: cv === 'none' ? 1 : 0,
        versionsReplaced: held2 && tick ? 1 : 0,
        versionsToCheck: 0,
      });
      // The application's own count: a version that comes in for a record with none is no difference.
      const differs = otherPost || otherRow || held2;
      expect(merged.summary.applications).toMatchObject({ same: differs ? 1 : 2, kept: differs && !tick ? 1 : 0, replaced: differs && tick ? 1 : 0 });
    });
  });
});

describe('namesTheSame: what a version names, read in two banks', () => {
  const without = (change: (bank: Bank) => void): Bank => {
    const bank = sampleBank();
    change(bank);
    return bank;
  };

  it('the same bank twice reads the same', () => {
    expect(namesTheSame(version(), sampleBank(), sampleBank())).toBe(true);
  });

  it.each([
    ['a fact', (bank: Bank) => void (bank.facts = bank.facts.filter((fact) => fact.id !== 'f_acme-checkout'))],
    ['a role', (bank: Bank) => void (bank.roles = bank.roles.filter((role) => role.id !== 'r_own'))],
    ['a project', (bank: Bank) => void (bank.projects = [])],
    ['the summary', (bank: Bank) => void (bank.summaries = [])],
  ])('%s missing from either bank is a difference', (_what, change) => {
    expect(namesTheSame(version(), without(change), sampleBank())).toBe(false);
    expect(namesTheSame(version(), sampleBank(), without(change))).toBe(false);
    expect(namesTheSame(version(), without(change), without(change))).toBe(false);
  });

  it('what the version does not name is not asked', () => {
    const other = without((bank) => {
      bank.headlines = [];
      bank.skills = [];
      bank.person.name = 'Someone Else';
      bank.facts.push({ id: 'f_new', parent: 'r_own', text: 'A new fact.', skills: [], numbers: [], from: { kind: 'self', ref: 'typed in the app' }, flags: {}, order: 0 });
    });
    expect(namesTheSame(version(), sampleBank(), other)).toBe(true);
    expect(namesTheSame(version({ roles: [], projects: [], summary: { from: 'written', text: 'Mine' } }), without((bank) => void (bank.facts = [])), sampleBank())).toBe(true);
  });
});

describe('which versions are counted to check', () => {
  const held = (extra: Partial<ApplicationRecord> = {}) => [record(ACME, extra), record(BIRCH)];
  const toCheck = (current: AppData, records: readonly ApplicationRecord[], incoming: Incoming, replace = false) => {
    const merged = mergeBackup(current, incoming, false, false, { records, replace });
    return [merged.summary.applications.versions + merged.summary.applications.versionsReplaced, merged.summary.applications.versionsToCheck];
  };
  const withBank = (change: (bank: Bank) => void): AppData => {
    const bank = sampleBank();
    change(bank);
    return stored({ bank });
  };

  it('the backup’s own bank in force, added or the same: not counted', () => {
    expect(toCheck(emptyData(), [], theirs())).toEqual([1, 0]);
    expect(toCheck(stored(), held(), theirs())).toEqual([1, 0]);
  });

  it('my bank kept, and it reads the same wherever the version looks: not counted', () => {
    const mine = withBank((bank) => {
      bank.headlines.push('Design engineer');
      bank.skills.push({ name: 'Svelte', aliases: [], group: 'framework', factIds: [] });
    });
    expect(mergeBackup(mine, theirs(), false, false, { records: held(), replace: false }).summary.bank).toBe('kept');
    expect(toCheck(mine, held(), theirs())).toEqual([1, 0]);
  });

  it.each([
    ['a fact’s words', (bank: Bank) => void (bank.facts[1]!.text = 'Built a chart library of 42 parts.')],
    ['a fact’s numbers', (bank: Bank) => void (bank.facts[0]!.numbers = ['18', '3'])],
    ['a fact’s parent', (bank: Bank) => void (bank.facts[1]!.parent = 'r_own')],
    ['a role’s employer', (bank: Bank) => void (bank.roles[0]!.employer = 'Acme Ltd')],
    ['a role’s title', (bank: Bank) => void (bank.roles[0]!.title = 'Senior frontend engineer')],
    ['a role’s start', (bank: Bank) => void (bank.roles[1]!.start = '2025-05')],
    ['a role’s end', (bank: Bank) => void (bank.roles[0]!.end = '2025-04')],
    ['a role’s link', (bank: Bank) => void (bank.roles[0]!.link = 'https://acme.example')],
    ['a role’s stack', (bank: Bank) => void bank.roles[0]!.stack.push('React')],
    ['a project’s name', (bank: Bank) => void (bank.projects[0]!.name = 'Tide Charts')],
    ['a project’s tagline', (bank: Bank) => void (bank.projects[0]!.tagline = 'Tide tables')],
    ['a project’s link', (bank: Bank) => void (bank.projects[0]!.link = 'https://tides.example')],
    ['a project’s source', (bank: Bank) => void (bank.projects[0]!.source = 'https://code.example/tides')],
    ['a project’s date', (bank: Bank) => void (bank.projects[0]!.date = '2025-07')],
    ['a project’s stack', (bank: Bank) => void bank.projects[0]!.stack.push('Svelte')],
    ['the summary’s words', (bank: Bank) => void (bank.summaries[0]!.text = 'Frontend engineer who ships checkout flows fast.')],
  ])('my bank kept, and %s differ: counted', (_what, change) => {
    const mine = withBank(change);
    expect(namesTheSame(version(), sampleBank(), mine.bank!)).toBe(false);
    expect(toCheck(mine, held(), theirs())).toEqual([1, 1]);
  });

  it('my bank kept, and it lacks a fact the version names: counted', () => {
    const mine = withBank((bank) => void bank.facts.pop());
    expect(toCheck(mine, held(), theirs())).toEqual([1, 1]);
  });

  it('the backup’s bank lacks something the version names, and mine holds it: counted', () => {
    const theirBank = sampleBank();
    theirBank.facts = theirBank.facts.filter((fact) => fact.id !== 'f_tide-components');
    for (const skill of theirBank.skills) skill.factIds = skill.factIds.filter((id) => id !== 'f_tide-components');
    const incoming = incomingOf(zipFiles(stored({ bank: theirBank }), [record(ACME, { cv: version() }), record(BIRCH)]));
    // The backup's bank is one the app reads, and mine has nothing against the version: only the comparison counts it.
    expect(incoming).toMatchObject({ bankProblem: null });
    expect(incoming.bank?.facts.map((fact) => fact.id)).toEqual(['f_acme-checkout']);
    expect(cvProblems(version(), sampleBank())).toEqual([]);
    expect(toCheck(stored(), held(), incoming)).toEqual([1, 1]);
  });

  it('a summary in the user’s own words is looked up in no bank', () => {
    const written = version({ summary: { from: 'written', text: 'I build checkout flows.' } });
    const mine = withBank((bank) => void (bank.summaries[0]!.text = 'Other words.'));
    expect(toCheck(mine, held(), theirs(written))).toEqual([1, 0]);
  });

  it('the backup carried no bank this app could use: counted', () => {
    const files = zipFiles(stored(), [record(ACME, { cv: version() }), record(BIRCH)]);
    const noBank = incomingOf(files.filter((file) => file.name !== 'bank.json'));
    const damaged = incomingOf(files.map((file) => (file.name === 'bank.json' ? { name: file.name, data: enc('{') } : file)));
    expect(toCheck(stored(), held(), noBank)).toEqual([1, 1]);
    expect(toCheck(stored(), held(), damaged)).toEqual([1, 1]);
  });

  it('cvProblems finds something against the bank in force: counted, whichever bank that is', () => {
    const broken = version({ skills: [{ name: 'Rust', shownAs: 'Rust' }] });
    expect(toCheck(stored(), held(), theirs(broken))).toEqual([1, 1]);
  });

  it('a version written over mine under the tick is counted by the same rule', () => {
    const mine = withBank((bank) => void (bank.facts[0]!.text = 'Rebuilt the checkout.'));
    expect(toCheck(mine, held({ cv: OTHER }), theirs(), true)).toEqual([1, 1]);
    expect(toCheck(stored(), held({ cv: OTHER }), theirs(), true)).toEqual([1, 0]);
  });

  describe('the brief it lands beside', () => {
    const two = brief([
      ['q1', '3+ years of React'],
      ['q2', 'some TypeScript'],
    ]);
    const backup = (cv: CvVersion) => theirs(cv, { brief: two });

    it('a line backs a requirement my brief doesn’t hold, with no tick: taken, and counted', () => {
      const merged = mergeBackup(stored(), backup(backing(['q2'])), false, false, { records: held(), replace: false });
      expect(folders(merged.records)).toEqual({ create: [], replace: [], versions: [ACME] });
      expect(merged.summary.applications).toMatchObject({ kept: 1, versions: 1, versionsToCheck: 1 });
    });

    it('the same id with other words in my brief: counted', () => {
      const mine = held({ brief: brief([['q1', 'some TypeScript']]) });
      expect(toCheck(stored(), mine, backup(backing(['q1'])))).toEqual([1, 1]);
    });

    it('the requirements it backs read the same in both briefs: not counted, though the briefs differ', () => {
      expect(toCheck(stored(), held(), backup(backing(['q1'])))).toEqual([1, 0]);
    });

    it('it backs nothing: the briefs are not asked', () => {
      expect(backedIds(backing([]))).toEqual([]);
      expect(toCheck(stored(), held({ brief: brief([['q9', 'some TypeScript']]) }), backup(backing([])))).toEqual([1, 0]);
    });

    it('the same id and words as another kind of requirement: counted', () => {
      const nice: Brief = { requirements: [{ id: 'q1', kind: 'nice', label: '3+ years of React', quote: '3+ years of React', skills: ['React'] }], knockouts: [] };
      expect(toCheck(stored(), held({ brief: nice }), theirs())).toEqual([1, 1]);
    });

    it('a project’s line is asked too', () => {
      const onProject = version({ projects: [{ id: 'p_tide-chart', facts: [{ factIds: ['f_tide-components'], backs: ['q2'] }] }] });
      expect(backedIds(onProject)).toEqual(['q1', 'q2']);
      expect(toCheck(stored(), held(), backup(onProject))).toEqual([1, 1]);
    });

    it('the record holds no brief, or the backup brought none: counted when a line backs anything', () => {
      const { brief: _none, ...bare } = record(ACME);
      expect(toCheck(stored(), [bare, record(BIRCH)], backup(backing(['q1'])))).toEqual([1, 1]);
      const files = zipFiles(stored(), [record(ACME, { cv: version() }), record(BIRCH)]).filter((file) => file.name !== `applications/${ACME}/brief.json`);
      expect(toCheck(stored(), held(), incomingOf(files))).toEqual([1, 1]);
    });

    it('under the tick the backup’s brief comes with it: not counted', () => {
      expect(toCheck(stored(), held(), backup(backing(['q2'])), true)).toEqual([1, 0]);
    });

    it('a backup whose own brief lacks what its version backs: counted, also into an empty browser', () => {
      expect(toCheck(emptyData(), [], theirs(backing(['q7'])))).toEqual([1, 1]);
    });
  });
});

describe('storage: a record made or written over with a backup’s version', () => {
  const base = (): AppData => stored();
  const fresh = (acme: Partial<ApplicationRecord> = {}) => setUp({ data: { ...base(), formatVersion: 2, revision: 1 }, [recordKey(ACME)]: record(ACME, acme), [recordKey(BIRCH)]: record(BIRCH) });

  it('a new record with one holds it, is listed, and the data is stamped 7', async () => {
    const idb = fresh();
    await saveData(base(), 1, { create: [{ folder: CEDAR, posting: post(), cv: version() }] });
    expect(recordIn(idb, CEDAR)).toEqual({ folder: CEDAR, posting: post(), cv: version(), writtenAt: 1 });
    expect(dataIn(idb)).toMatchObject({ cvFolders: [CEDAR], formatVersion: 7, revision: 2 });
  });

  it('a new record with none holds none and is not listed', async () => {
    const idb = fresh();
    await saveData(base(), 1, { create: [{ folder: CEDAR, posting: post() }] });
    expect(recordIn(idb, CEDAR)).not.toHaveProperty('cv');
    expect(dataIn(idb).cvFolders).toBeUndefined();
    expect(dataIn(idb).formatVersion).toBe(2);
  });

  it('a record written over with one takes it: over none, and over one of its own', async () => {
    const idb = fresh();
    await saveData(base(), 1, { replace: [{ folder: ACME, posting: post('Other'), cv: version(), writtenAt: 1 }] });
    expect(recordIn(idb, ACME)).toEqual({ folder: ACME, posting: post('Other'), cv: version(), writtenAt: 2 });
    expect(dataIn(idb)).toMatchObject({ cvFolders: [ACME], formatVersion: 7 });
    await saveData(base(), 2, { replace: [{ folder: ACME, posting: post('Other'), cv: OTHER, writtenAt: 2 }] });
    expect(recordIn(idb, ACME)).toMatchObject({ cv: OTHER, writtenAt: 3 });
    expect(dataIn(idb)).toMatchObject({ cvFolders: [ACME], formatVersion: 7 });
  });

  it('a record written over with none keeps the version it held, and its place in the list', async () => {
    const idb = fresh();
    await saveData(base(), 1, { versions: [{ folder: ACME, readAt: 1, cv: version() }] });
    await saveData(base(), 2, { replace: [{ folder: ACME, posting: post('Other'), writtenAt: 2 }] });
    expect(recordIn(idb, ACME)).toEqual({ folder: ACME, posting: post('Other'), cv: version(), writtenAt: 3 });
    expect(dataIn(idb)).toMatchObject({ cvFolders: [ACME], formatVersion: 7 });
  });

  it('the list is sorted, and holds each folder once', async () => {
    const idb = fresh();
    await saveData(base(), 1, { create: [{ folder: CEDAR, posting: post(), cv: version() }], replace: [{ folder: BIRCH, posting: post(), cv: version(), writtenAt: 1 }], versions: [{ folder: ACME, readAt: 1, cv: version() }] });
    expect(dataIn(idb).cvFolders).toEqual([ACME, BIRCH, CEDAR]);
    await saveData(base(), 2, { replace: [{ folder: BIRCH, posting: post(), cv: OTHER, writtenAt: 2 }] });
    expect(dataIn(idb).cvFolders).toEqual([ACME, BIRCH, CEDAR]);
  });

  it('a record made with a version and removed in the same save is not listed', async () => {
    const idb = fresh();
    await saveData(base(), 1, { create: [{ folder: CEDAR, posting: post(), cv: version() }], remove: [CEDAR] });
    expect(recordIn(idb, CEDAR)).toBeUndefined();
    expect(dataIn(idb).cvFolders).toBeUndefined();
  });

  it('a refused save writes nothing: a stale record written over, and a new record whose name is taken', async () => {
    const idb = fresh();
    await saveData(base(), 1, { versions: [{ folder: BIRCH, readAt: 1, cv: version() }] });
    const before = JSON.stringify([...idb.records]);
    await expect(saveData(base(), 2, { replace: [{ folder: ACME, posting: post('Other'), cv: version(), writtenAt: 7 }] })).rejects.toBeInstanceOf(StaleDataError);
    await expect(saveData(base(), 2, { create: [{ folder: ACME, posting: post(), cv: version() }] })).rejects.toBeInstanceOf(StaleDataError);
    expect(JSON.stringify([...idb.records])).toBe(before);
    expect(dataIn(idb).cvFolders).toEqual([BIRCH]);
  });

  it('one folder named by `replace` and by `versions` over the same copy is refused whole', async () => {
    const idb = fresh();
    const before = JSON.stringify([...idb.records]);
    const both: RecordChange = { replace: [{ folder: ACME, posting: post('Other'), writtenAt: 1 }], versions: [{ folder: ACME, readAt: 1, cv: version() }] };
    await expect(saveData(base(), 1, both)).rejects.toBeInstanceOf(StaleRecordError);
    expect(JSON.stringify([...idb.records])).toBe(before);
    const records = new Map([[ACME, record(ACME)]]);
    expect(applyInMemory(records, both)).toBe(false);
    expect(records.get(ACME)).toEqual(record(ACME));
  });

  describe('with saving off, the records in memory follow the same rules', () => {
    const held = (acme: Partial<ApplicationRecord> = {}) => new Map<string, ApplicationRecord>([[ACME, record(ACME, acme)], [BIRCH, record(BIRCH)]]);

    it('a new record with a version, and one written over with one', () => {
      const records = held({ cv: OTHER });
      expect(applyInMemory(records, { create: [{ folder: CEDAR, posting: post(), cv: version() }], replace: [{ folder: ACME, posting: post('Other'), cv: version(), writtenAt: 1 }] })).toBe(true);
      expect(records.get(CEDAR)).toEqual({ folder: CEDAR, posting: post(), cv: version(), writtenAt: 1 });
      expect(records.get(ACME)).toEqual({ folder: ACME, posting: post('Other'), cv: version(), writtenAt: 2 });
    });

    it('one written over with none keeps what it held, and a new one with none holds none', () => {
      const records = held({ cv: OTHER });
      expect(applyInMemory(records, { create: [{ folder: CEDAR, posting: post() }], replace: [{ folder: ACME, posting: post('Other'), writtenAt: 1 }] })).toBe(true);
      expect(records.get(ACME)).toEqual({ folder: ACME, posting: post('Other'), cv: OTHER, writtenAt: 2 });
      expect(records.get(CEDAR)).not.toHaveProperty('cv');
    });

    it('a stale record written over changes nothing', () => {
      const records = held();
      expect(applyInMemory(records, { create: [{ folder: CEDAR, posting: post(), cv: version() }], replace: [{ folder: ACME, posting: post('Other'), cv: version(), writtenAt: 9 }] })).toBe(false);
      expect([...records.keys()]).toEqual([ACME, BIRCH]);
      expect(records.get(ACME)).toEqual(record(ACME));
    });
  });
});

describe('the whole import, through the tab’s queue', () => {
  const tab = async () => {
    const events = { replaced: 0, dropped: 0, newer: 0 };
    const sync = new TabSync({ load: loadData, save: saveData, saveRecords: saveRecordEdits }, { replace: () => (events.replaced += 1), dropped: () => (events.dropped += 1), newer: () => (events.newer += 1) });
    const first = sync.start(await loadData());
    if (!first) throw new Error('no data');
    return { sync, first, events };
  };
  const holding = (acme: Partial<ApplicationRecord> = {}) => setUp({ data: { ...stored(), formatVersion: 2, revision: 1 }, [recordKey(ACME)]: record(ACME, acme), [recordKey(BIRCH)]: record(BIRCH) });

  it('a restore into an empty browser stores the version, lists the folder, stamps 7, and backs up to the same bytes', async () => {
    const original = zipFiles(stored(), [record(ACME, { cv: version() }), record(BIRCH)]);
    const idb = setUp({ data: { ...emptyData(), formatVersion: 1, revision: 1 } });
    const { sync, first } = await tab();
    const merged = mergeBackup(first, incomingOf(original), false, false, { records: await loadApplicationRecords(), replace: false });
    expect(await sync.write(merged.data, merged.records)).toBe('saved');
    expect(recordIn(idb, ACME)).toMatchObject({ cv: version(), writtenAt: 1 });
    expect(recordIn(idb, BIRCH)).not.toHaveProperty('cv');
    expect(dataIn(idb)).toMatchObject({ cvFolders: [ACME], formatVersion: 7, revision: 2 });
    const saved = await loadSavedState();
    if (!saved.data) throw new Error('nothing saved');
    const again = zipFiles(saved.data, saved.records);
    expect(dec(again.find((file) => file.name === CV_FILE(ACME))?.data)).toBe(dec(original.find((file) => file.name === CV_FILE(ACME))?.data));
    expect(jsonOf(again).format_version).toBe(7);
  });

  it('a version for a record held here lands through `versions`, in the save that brings the rest', async () => {
    const idb = holding();
    const { sync, first } = await tab();
    const merged = mergeBackup(first, theirs(), false, false, { records: await loadApplicationRecords(), replace: false });
    expect(await sync.write(merged.data, merged.records)).toBe('saved');
    expect(recordIn(idb, ACME)).toMatchObject({ cv: version(), writtenAt: 2 });
    expect(dataIn(idb)).toMatchObject({ cvFolders: [ACME], formatVersion: 7 });
  });

  it('under the tick the backup’s version is stored over mine', async () => {
    const idb = holding({ cv: OTHER });
    await saveData(stored(), 1, {});
    // The list is storage's own: put there as the app would have, by a save that set the version.
    idb.records.set('data', { ...dataIn(idb), cvFolders: [ACME], formatVersion: 7 });
    const { sync, first } = await tab();
    const merged = mergeBackup(first, theirs(), false, false, { records: await loadApplicationRecords(), replace: true });
    expect(await sync.write(merged.data, merged.records)).toBe('saved');
    expect(recordIn(idb, ACME)).toMatchObject({ cv: version(), writtenAt: 2 });
    expect(dataIn(idb)).toMatchObject({ cvFolders: [ACME], formatVersion: 7 });
  });

  it('a record that moved since the merge read it refuses the whole import: stale, and nothing changed', async () => {
    const idb = holding();
    const { sync, first, events } = await tab();
    const incoming = incomingOf(zipFiles(stored({ applications: [...(stored().applications ?? []), app(CEDAR, { company: 'Cedar' })] }), [record(ACME, { cv: version() }), record(BIRCH), record(CEDAR)]));
    const merged = mergeBackup(first, incoming, false, false, { records: await loadApplicationRecords(), replace: false });
    expect(folders(merged.records)).toEqual({ create: [CEDAR], replace: [], versions: [ACME] });
    // Another tab saves a brief on the record first.
    await saveRecordEdits([{ folder: ACME, readAt: 1, brief: brief([['q1', 'Mine']]) }]);
    const before = JSON.stringify([...idb.records]);
    expect(await sync.write(merged.data, merged.records)).toBe('stale');
    expect(JSON.stringify([...idb.records])).toBe(before);
    expect(recordIn(idb, CEDAR)).toBeUndefined();
    expect(recordIn(idb, ACME)).not.toHaveProperty('cv');
    expect(dataIn(idb).cvFolders).toBeUndefined();
    expect(dataIn(idb).applications).toHaveLength(2);
    expect(events).toEqual({ replaced: 0, dropped: 0, newer: 0 });
  });

  it('the screen then says nothing was brought in and to open the backup again', () => {
    const state = readFileSync(new URL('./state.tsx', import.meta.url), 'utf8');
    expect(state).toContain("saved: outcome === 'saved' || outcome === 'memory' };");
    const screen = readFileSync(new URL('./screens/Data.tsx', import.meta.url), 'utf8');
    expect(screen).toContain("if (!summary.saved) return onDone({ tone: 'failure', text: b.notSaved });");
    expect(b.notSaved).toMatch(/Nothing was brought in.*Open the backup again\./);
  });
});

describe('the linked folder carries no version yet', () => {
  const folderWith = (format: number, cv = true) =>
    new Map([
      [JSON_FILE, enc(JSON.stringify({ format_version: format }))],
      [`applications/${ACME}/posting.md`, zipFiles(stored(), [record(ACME)]).find((file) => file.name === `applications/${ACME}/posting.md`)!.data],
      ...(cv ? ([[CV_FILE(ACME), enc(writeCv(version()))]] as [string, Uint8Array][]) : []),
    ]);

  it('a Read refuses a folder that says 7, and reads no cv.json from one that says 6', async () => {
    expect(await readFolder(memFolder(folderWith(7)).folder)).toEqual({ ok: false, problem: 'newer' });
    const read = await readFolder(memFolder(folderWith(6)).folder);
    if (!read.ok) throw new Error(read.problem);
    expect(read.incoming.postings.map((entry) => entry.folder)).toEqual([ACME]);
    expect(read.incoming).toMatchObject({ versions: [], versionsRefused: 0, versionsNewer: 0 });
  });

  it('a Save refuses a folder that says 7 and writes nothing', async () => {
    const { folder, files, log } = memFolder(folderWith(7));
    expect(await writeFolder(folder, stored(), DAY, { records: [record(ACME, { cv: version() })] })).toMatchObject({ ok: false, problem: 'newer' });
    expect([...files.keys()]).toEqual([...folderWith(7).keys()]);
    expect(log).toEqual([]);
  });

  it('a Save into a folder that holds a cv.json brings no version in, writes none, says no 7, and leaves that file as it is', async () => {
    const { folder, files } = memFolder(folderWith(6));
    const saved = await writeFolder(folder, stored({ cvFolders: [ACME] }), DAY, { records: [record(ACME, { cv: OTHER }), record(BIRCH, { cv: version() })] });
    if (!saved.ok) throw new Error(saved.problem);
    expect(saved.summary?.applications).toMatchObject({ versions: 0, versionsReplaced: 0, versionsToCheck: 0, versionsNewer: 0 });
    expect(saved.incoming).toMatchObject({ versions: [] });
    expect(dec(files.get(CV_FILE(ACME)))).toBe(writeCv(version()));
    expect([...files.keys()].filter((name) => /cv\.json$/.test(name) && !name.startsWith('.get-me-hired/'))).toEqual([CV_FILE(ACME)]);
    expect(JSON.parse(dec(files.get(JSON_FILE))).format_version).toBeLessThanOrEqual(6);
    expect(dec(files.get(JSON_FILE))).not.toMatch(/cvFolders/);
  });
});

describe('what the import says', () => {
  const counts = (change: Partial<Record<'versions' | 'versionsReplaced' | 'versionsToCheck' | 'versionsNewer', number>>) => ({ versions: 0, versionsReplaced: 0, versionsToCheck: 0, versionsNewer: 0, ...change });
  const summaryOf = (change: Parameters<typeof counts>[0]) => {
    const merged = mergeBackup(emptyData(), incomingOf(zipFiles(emptyData(), [])), false);
    return { ...merged.summary, applications: { ...merged.summary.applications, ...counts(change) } };
  };

  it('nothing about CVs when none came', () => {
    expect(versionsMessage(counts({}))).toBe('');
    expect(importMessage(summaryOf({}))).not.toMatch(/CV/);
    expect(checkFirst(summaryOf({}))).toBe(false);
  });

  it('those brought in, one and many', () => {
    expect(versionsMessage(counts({ versions: 1 }))).toBe('1 CV was brought in.');
    expect(versionsMessage(counts({ versions: 3 }))).toBe('3 CVs were brought in.');
  });

  it('mine written over is always said apart from those brought in', () => {
    expect(versionsMessage(counts({ versionsReplaced: 1 }))).toBe('1 of your CVs was replaced by the backup’s.');
    expect(versionsMessage(counts({ versions: 1, versionsReplaced: 2 }))).toBe('1 CV was brought in. 2 of your CVs were replaced by the backup’s.');
    expect(checkFirst(summaryOf({ versions: 1, versionsReplaced: 2 }))).toBe(false);
  });

  it('those to check make it a check-first message', () => {
    expect(versionsMessage(counts({ versions: 1, versionsToCheck: 1 }))).toBe(
      '1 CV was brought in. Check 1 CV from the backup before you use it: it was made with facts or a brief that differ from yours.',
    );
    expect(b.cvsToCheck(2)).toBe('Check 2 CVs from the backup before you use them: they were made with facts or a brief that differ from yours.');
    expect(checkFirst(summaryOf({ versions: 1, versionsToCheck: 1 }))).toBe(true);
    expect(importMessage(summaryOf({ versions: 1, versionsToCheck: 1 }))).toContain(b.cvsToCheck(1));
  });

  it('those left out as newer, and the one the download can’t hold', () => {
    expect(versionsMessage(counts({ versionsNewer: 1 }))).toBe('1 CV in the backup is from a newer version of Get Me Hired, so it wasn’t brought in. Update the app first.');
    expect(b.cvsNewer(2)).toBe('2 CVs in the backup are from a newer version of Get Me Hired, so they weren’t brought in. Update the app first.');
    expect(b.cvsNotInBackup(1)).toBe('1 CV couldn’t be put in the backup: this browser holds it in a form the app can’t read. Everything else is in it.');
    expect(b.cvsNotInBackup(2)).toBe('2 CVs couldn’t be put in the backup: this browser holds them in a form the app can’t read. Everything else is in it.');
  });

  it('a real import says what its merge counted', () => {
    const merged = mergeBackup(stored(), theirs(), false, false, { records: [record(ACME, { cv: OTHER }), record(BIRCH)], replace: true });
    expect(importMessage(merged.summary)).toContain('1 application was replaced by the backup’s. 1 of your CVs was replaced by the backup’s.');
  });
});
