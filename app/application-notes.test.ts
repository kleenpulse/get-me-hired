import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { APPLICATIONS_CSV_HEADER, notesFolders, writeApplicationsCsv, type ApplicationRow } from '@/core/applications';
import { NOTES_MAX } from '@/core/lead';
import { checkFile } from '@/core/person-in-files';
import type { Posting } from '@/core/posting';
import { buildSampleFinds } from '@/core/sample-leads';
import { memFolder } from '@/fixtures/mem-folder';
import { backupFiles, mergeApplications, mergeBackup, readBackupFiles, type Incoming } from './backup';
import { emptyData, FOLDER_FORMAT_VERSION, FORMAT_VERSION, formatVersionFor, type AppApplication, type AppData } from './data';
import { deletePerson } from './erase';
import { planFolderWrite, writeFolder } from './folder-write';
import { withApplicationNotes } from './notes-saver';
import type { ApplicationRecord } from './storage';

// Notes on an application (FR-19.7, FRD D24, §11.3, §11.4): kept on the entry in
// the browser, written to get-me-hired.json by folder, and never lost to a file.

const NOW = new Date('2026-12-03T12:00:00Z');
const DAY = '2026-12-03';
const ACME = '2026-12-01-acme-frontend-engineer';
const BIRCH = '2026-12-02-birch-designer';
const JSON_FILE = 'get-me-hired.json';

const enc = (text: string) => new TextEncoder().encode(text);
const dec = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : '');
const sha = (bytes: Uint8Array | undefined) => createHash('sha256').update(bytes ?? new Uint8Array()).digest('hex');

const blank = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow;
const app = (folder: string, change: Partial<ApplicationRow> = {}, notes?: string): AppApplication => ({
  row: { ...blank, created_on: folder.slice(0, 10), company: 'Acme', role: 'Frontend engineer', status: 'draft', ats: 'unknown', folder, ...change },
  extraFields: [],
  needsReview: [],
  ...(notes === undefined ? {} : { notes }),
});
const withApps = (...applications: AppApplication[]): AppData => ({ ...emptyData(), applications });
const post = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-12-01T09:00:00.000Z', text });
const jsonOf = (data: AppData, records: readonly ApplicationRecord[] = []) => backupFiles(data, records).find((file) => file.name === JSON_FILE)?.data;
const parsed = (bytes: Uint8Array | undefined) => JSON.parse(dec(bytes)) as Record<string, unknown>;
/** A folder's or a backup's files, with the given object as its get-me-hired.json. */
const filesWith = (applications: AppApplication[], extras: Record<string, unknown>) => [
  { name: 'applications.csv', data: enc(writeApplicationsCsv(applications)) },
  { name: JSON_FILE, data: enc(`${JSON.stringify(extras, null, 2)}\n`) },
];
const read = (applications: AppApplication[], extras: Record<string, unknown>): Incoming => {
  const result = readBackupFiles(filesWith(applications, extras));
  if (!result.ok) throw new Error(result.problem);
  return result.incoming;
};
const notesOf = (applications: readonly AppApplication[]) => applications.map((application) => application.notes);
const incoming = (applications: AppApplication[], postings: Incoming['postings'] = []) => ({ applications, postings, briefs: [], applicationsDamaged: false, postingsRefused: 0, briefsRefused: 0 });

describe('which applications can hold notes', () => {
  it('only a folder name the app makes, named by exactly one row', () => {
    const rows = [{ folder: ACME }, { folder: BIRCH }, { folder: BIRCH }, { folder: '../odd' }, { folder: '' }];
    expect([...notesFolders(rows)]).toEqual([ACME]);
    expect([...notesFolders([])]).toEqual([]);
  });

  it('counts the rows itself: the first row of a shared folder is not usable either', () => {
    // A file marks only the second row 'shared-folder', so the mark can't be what decides.
    const first = app(BIRCH);
    const second = { ...app(BIRCH, { role: 'Designer' }), needsReview: ['shared-folder' as const] };
    expect(notesFolders([first.row, second.row]).has(BIRCH)).toBe(false);
  });
});

describe('setting notes in the browser', () => {
  const data = withApps(app(ACME), app(BIRCH, { company: 'Birch' }));

  it('sets them on the one application, cleaned and capped', () => {
    const next = withApplicationNotes(data, ACME, 'Call Dana on Friday.\r\nAsk about the team.   ');
    expect(notesOf(next.applications ?? [])).toEqual(['Call Dana on Friday.\nAsk about the team.', undefined]);
    expect(next.applications?.[1]).toBe(data.applications?.[1]);
    const long = withApplicationNotes(data, ACME, 'x'.repeat(NOTES_MAX + 50));
    expect(long.applications?.[0]?.notes).toHaveLength(NOTES_MAX);
  });

  it('takes the property away when the notes are cleared, so the entry is what it was', () => {
    const noted = withApplicationNotes(data, ACME, 'Something');
    const cleared = withApplicationNotes(noted, ACME, '   ');
    expect(cleared.applications?.[0]).toEqual(data.applications?.[0]);
    expect(Object.hasOwn(cleared.applications?.[0] ?? {}, 'notes')).toBe(false);
  });

  it('changes nothing for the same notes, a folder that is not here, a shared one or one the app did not make', () => {
    const noted = withApplicationNotes(data, ACME, 'Something');
    expect(withApplicationNotes(noted, ACME, 'Something  ')).toBe(noted);
    expect(withApplicationNotes(data, '2026-12-01-nobody-here', 'x')).toBe(data);
    const shared = withApps(app(BIRCH), app(BIRCH, { role: 'Designer' }));
    expect(withApplicationNotes(shared, BIRCH, 'x')).toBe(shared);
    const odd = withApps(app('../odd'));
    expect(withApplicationNotes(odd, '../odd', 'x')).toBe(odd);
  });

  it('never changes the leads or the data passed in', () => {
    const leads = buildSampleFinds(NOW).community;
    const before = Object.freeze({ ...data, leads });
    const next = withApplicationNotes(before, ACME, 'Something');
    expect(next.leads).toBe(leads);
    expect(before.applications?.[0]?.notes).toBeUndefined();
  });
});

describe('the format version (FRD §11.4)', () => {
  it('is 5 for stored data while any application holds notes, and what the rest needs once they are cleared', () => {
    // The newest format the app reads is at least the one notes need (the exact number is pinned in retired-ids.test.ts).
    expect(FORMAT_VERSION).toBeGreaterThanOrEqual(5);
    const data = withApps(app(ACME));
    expect(formatVersionFor(data)).toBe(2);
    const noted = withApplicationNotes(data, ACME, 'Something');
    expect(formatVersionFor(noted)).toBe(5);
    expect(formatVersionFor(withApplicationNotes(noted, ACME, ''))).toBe(2);
  });

  it('is 5 for stored data even when the notes sit on an entry the file cannot name', () => {
    // An app that reads only 4 would drop them from the browser all the same.
    const shared = withApps(app(BIRCH, {}, 'Typed before a second row shared the folder'), app(BIRCH, { role: 'Designer' }));
    expect(formatVersionFor(shared)).toBe(5);
  });

  it('a file with notes says 5, which an app that reads only 4 refuses by the comparison readBackupFiles uses', () => {
    const version = parsed(jsonOf(withApps(app(ACME, {}, 'Something')))).format_version as number;
    expect(version).toBe(5);
    // app/backup.ts: `if (version > FORMAT_VERSION) return { ok: false, problem: 'newer' }`, with FORMAT_VERSION 4 there.
    expect(version > 4).toBe(true);
    const newer = readBackupFiles(filesWith([app(ACME)], { format_version: FOLDER_FORMAT_VERSION + 1, applications: { [ACME]: { notes: 'x' } } }));
    expect(newer).toEqual({ ok: false, problem: 'newer' });
  });
});

describe('get-me-hired.json (FRD §11.3)', () => {
  it('holds the notes by folder, sorted, as its last key', () => {
    const data = withApps(app(BIRCH, { company: 'Birch' }, 'Second'), app(ACME, {}, 'First'), app('2026-12-03-cedar-engineer', { company: 'Cedar' }));
    const json = parsed(jsonOf(data));
    expect(Object.keys(json).at(-1)).toBe('applications');
    expect(JSON.stringify(json.applications)).toBe(JSON.stringify({ [ACME]: { notes: 'First' }, [BIRCH]: { notes: 'Second' } }));
    expect(json.format_version).toBe(5);
  });

  it('is byte for byte what it was before notes when no application holds any', () => {
    // These two hashes were taken from main's code (ab646a8), before notes were built.
    expect(sha(jsonOf(emptyData()))).toBe('8b90f29edf7f76b61b29a9d746b7d83a9774094a90cc9ad764b19aa08827d439');
    expect(sha(jsonOf(withApps(app(ACME), app(BIRCH, { company: 'Birch' }))))).toBe('4dd01998ec21c5caaec7d97ce594d6360abcf9c0620913579c6fca14027ec0ad');
    const json = parsed(jsonOf(withApps(app(ACME))));
    expect(json.format_version).toBe(2);
    expect(Object.hasOwn(json, 'applications')).toBe(false);
  });

  it('writes no entry for a folder two rows share: the file says 2, and is the file of the same data with no notes', () => {
    const shared = withApps(app(BIRCH, {}, 'Typed before a second row shared the folder'), app(BIRCH, { role: 'Designer' }));
    const plain = withApps(app(BIRCH), app(BIRCH, { role: 'Designer' }));
    expect(dec(jsonOf(shared))).toBe(dec(jsonOf(plain)));
    expect(parsed(jsonOf(shared)).format_version).toBe(2);
    // Stored data is still 5, and the notes stay on their entry in the browser.
    expect(formatVersionFor(shared)).toBe(5);
    expect(shared.applications?.[0]?.notes).toBe('Typed before a second row shared the folder');
  });

  it('writes the entry for the other folders when one is shared', () => {
    const data = withApps(app(BIRCH, {}, 'Not written'), app(BIRCH, { role: 'Designer' }), app(ACME, {}, 'Written'));
    expect(parsed(jsonOf(data)).applications).toEqual({ [ACME]: { notes: 'Written' } });
  });

  it('comes back from a backup as it went in', () => {
    const data = withApps(app(ACME, {}, 'Call Dana on Friday.\nAsk about the team.'), app(BIRCH, { company: 'Birch' }));
    const result = readBackupFiles(backupFiles(data));
    if (!result.ok) throw new Error(result.problem);
    expect(result.incoming.applications).toEqual(data.applications);
  });
});

describe('reading notes from a file', () => {
  const rows = [app(ACME), app(BIRCH, { company: 'Birch' })];

  it('cleans and caps what it reads', () => {
    const taken = read(rows, { format_version: 5, applications: { [ACME]: { notes: 'Line one\r\nLine two\u0007  ' }, [BIRCH]: { notes: 'y'.repeat(NOTES_MAX + 9) } } }).applications;
    expect(taken[0]?.notes).toBe('Line one\nLine two');
    expect(taken[1]?.notes).toHaveLength(NOTES_MAX);
  });

  it.each([
    ['a list', []],
    ['a string', 'notes'],
    ['null', null],
    ['an entry that is a string', { [ACME]: 'notes' }],
    ['notes that are a number', { [ACME]: { notes: 5 } }],
    ['notes that are empty', { [ACME]: { notes: '  ' } }],
    ['an entry with no notes', { [ACME]: {} }],
    ['an entry no row names', { '2026-12-01-nobody-here': { notes: 'x' } }],
    ['a key from every object', { constructor: { notes: 'x' }, __proto__: { notes: 'x' } }],
  ])('leaves out %s, and refuses nothing', (_, held) => {
    const taken = read(rows, { format_version: 5, applications: held }).applications;
    expect(notesOf(taken)).toEqual([undefined, undefined]);
    expect(taken.map((application) => Object.hasOwn(application, 'notes'))).toEqual([false, false]);
  });

  it('gives neither row the notes when two rows share the folder', () => {
    const taken = read([app(BIRCH), app(BIRCH, { role: 'Designer' }), app(ACME)], { format_version: 5, applications: { [BIRCH]: { notes: 'Whose?' }, [ACME]: { notes: 'Mine' } } }).applications;
    expect(notesOf(taken)).toEqual([undefined, undefined, 'Mine']);
  });

  it('gives a row with a folder name the app did not make no notes', () => {
    const taken = read([app('../odd')], { format_version: 5, applications: { '../odd': { notes: 'x' } } }).applications;
    expect(notesOf(taken)).toEqual([undefined]);
  });

  it.each([1, 2, 3, 4, 5])('reads the key whatever number the file says: %i', (version) => {
    // No file is written as 3 or 4. One that says so is read as 2, and its notes are read like any other's.
    const taken = read(rows, { format_version: version, applications: { [ACME]: { notes: 'Kept' } } }).applications;
    expect(notesOf(taken)).toEqual(['Kept', undefined]);
  });

  it('reads a file stamped 3 or 4 with no notes as it reads one stamped 2', () => {
    const asTwo = read(rows, { format_version: 2 });
    expect(read(rows, { format_version: 3 })).toEqual(asTwo);
    expect(read(rows, { format_version: 4 })).toEqual(asTwo);
  });
});

describe('bringing notes in: this browser’s are kept, the file’s are taken only where it has none', () => {
  const merge = (mine: AppApplication[], theirs: AppApplication[], replace: boolean, held: ApplicationRecord[] = [], postings: Incoming['postings'] = []) =>
    mergeApplications(mine, held, incoming(theirs, postings), { replace });

  it('the same row, notes in the file, none here: taken', () => {
    const { applications, summary } = merge([app(ACME)], [app(ACME, {}, 'From the file')], false);
    expect(applications).toEqual([app(ACME, {}, 'From the file')]);
    expect(summary).toMatchObject({ same: 1, kept: 0, replaced: 0, added: 0, notesTaken: 1 });
  });

  it('rows differ and this browser’s is kept: its row stays, with the file’s notes', () => {
    const mine = app(ACME, { status: 'applied', applied_on: '2026-12-02' });
    const { applications, summary } = merge([mine], [app(ACME, {}, 'From the file')], false);
    expect(applications).toEqual([{ ...mine, notes: 'From the file' }]);
    expect(summary).toMatchObject({ same: 0, kept: 1, replaced: 0, notesTaken: 1 });
  });

  it('rows differ and the user chose the backup’s: its row comes in, and the notes typed here stay', () => {
    const mine = app(ACME, { status: 'applied', applied_on: '2026-12-02' }, 'Typed here');
    const { applications, summary } = merge([mine], [app(ACME, {}, 'From the file')], true);
    expect(applications).toEqual([app(ACME, {}, 'Typed here')]);
    expect(summary).toMatchObject({ replaced: 1, kept: 0, notesTaken: 0 });
  });

  it('rows differ, the user chose the backup’s, and this browser has no notes: the file’s come in', () => {
    const mine = app(ACME, { status: 'applied', applied_on: '2026-12-02' });
    const { applications, summary } = merge([mine], [app(ACME, {}, 'From the file')], true);
    expect(applications).toEqual([app(ACME, {}, 'From the file')]);
    expect(summary).toMatchObject({ replaced: 1, notesTaken: 1 });
  });

  it('the user chose the backup’s, which has no notes: the notes typed here still stay', () => {
    const mine = app(ACME, { status: 'applied', applied_on: '2026-12-02' }, 'Typed here');
    const { applications, summary } = merge([mine], [app(ACME)], true);
    expect(applications).toEqual([app(ACME, {}, 'Typed here')]);
    expect(summary).toMatchObject({ replaced: 1, notesTaken: 0 });
  });

  it.each([false, true])('both hold notes that differ: this browser’s are kept, and notes alone are no difference (replace %s)', (replace) => {
    const mine = app(ACME, {}, 'Typed here');
    const { applications, summary } = merge([mine], [app(ACME, {}, 'From the file')], replace);
    expect(applications).toEqual([mine]);
    expect(summary).toMatchObject({ same: 1, kept: 0, replaced: 0, notesTaken: 0 });
  });

  it('notes here and none in the file: kept, and the entry is the same object', () => {
    const mine = app(ACME, {}, 'Typed here');
    const { applications, summary } = merge([mine], [app(ACME)], false);
    expect(applications[0]).toBe(mine);
    expect(summary.notesTaken).toBe(0);
  });

  it('an application new to this browser comes in with the file’s notes, and is not counted as notes taken', () => {
    const { applications, summary } = merge([app(BIRCH, { company: 'Birch' })], [app(ACME, {}, 'From the file')], false);
    expect(notesOf(applications)).toEqual([undefined, 'From the file']);
    expect(summary).toMatchObject({ added: 1, notesTaken: 0 });
  });

  it('a post held here with no row: the backup’s row comes in with its notes only when the user chose the backup’s', () => {
    const held: ApplicationRecord[] = [{ folder: ACME, posting: post('We are hiring.'), writtenAt: 1 }];
    const theirs = [app(ACME, {}, 'From the file')];
    const chosen = merge([], theirs, true, held, [{ folder: ACME, posting: post('We are hiring.') }]);
    expect(chosen.applications).toEqual(theirs);
    expect(chosen.summary).toMatchObject({ replaced: 1, notesTaken: 0 });
    // Not chosen: the row is not brought in, as before notes, so there is no entry to hold them.
    const kept = merge([], theirs, false, held, [{ folder: ACME, posting: post('We are hiring.') }]);
    expect(kept.applications).toEqual([]);
    expect(kept.summary).toMatchObject({ kept: 1, notesTaken: 0 });
  });

  it('rows that share a folder in the file come in with no notes', () => {
    const file = read([app(BIRCH), app(BIRCH, { role: 'Designer' })], { format_version: 5, applications: { [BIRCH]: { notes: 'Whose?' } } });
    const { applications, summary } = mergeApplications([], [], file, { replace: false });
    expect(notesOf(applications)).toEqual([undefined, undefined]);
    expect(summary.notesTaken).toBe(0);
  });

  it.each([false, true])('two rows share the folder here: the file’s notes are not brought in, since they could be either’s (replace %s)', (replace) => {
    const first = app(BIRCH, { status: 'applied', applied_on: '2026-12-02' });
    const second = app(BIRCH, { role: 'Designer' });
    const { applications, summary } = merge([first, second], [app(BIRCH, {}, 'From the file')], replace);
    expect(notesOf(applications)).toEqual([undefined, undefined]);
    expect(applications.map((application) => Object.hasOwn(application, 'notes'))).toEqual([false, false]);
    expect(summary).toMatchObject({ notesTaken: 0, kept: replace ? 0 : 1, replaced: replace ? 1 : 0 });
    // Under replace the file's row still comes in, as it did before notes.
    expect(applications[0]?.row.status).toBe(replace ? 'draft' : 'applied');
    expect(formatVersionFor(withApps(...applications))).toBe(2);
  });

  it('two rows share the folder here and one holds notes: its own notes stay', () => {
    const first = app(BIRCH, {}, 'Typed before the folder was shared');
    const second = app(BIRCH, { role: 'Designer' });
    const { applications, summary } = merge([first, second], [app(BIRCH, {}, 'From the file')], false);
    expect(notesOf(applications)).toEqual(['Typed before the folder was shared', undefined]);
    expect(summary.notesTaken).toBe(0);
  });

  it('never changes the entries passed in', () => {
    const mine = Object.freeze(app(ACME));
    const theirs = Object.freeze(app(ACME, {}, 'From the file'));
    merge([mine], [theirs], false);
    merge([mine], [theirs], true);
    expect(mine.notes).toBeUndefined();
  });

  it('a whole import says how many applications took notes', () => {
    const current = withApps(app(ACME), app(BIRCH, { company: 'Birch' }, 'Typed here'));
    const file = read([app(ACME), app(BIRCH, { company: 'Birch' })], { format_version: 5, applications: { [ACME]: { notes: 'From the file' }, [BIRCH]: { notes: 'Other words' } } });
    const merged = mergeBackup(current, file, false);
    expect(notesOf(merged.data.applications ?? [])).toEqual(['From the file', 'Typed here']);
    expect(merged.summary.applications.notesTaken).toBe(1);
    expect(formatVersionFor(merged.data)).toBe(5);
  });
});

describe('deleting a person (FR-9.5)', () => {
  it('keeps the notes on every application as written, also where they name the person', () => {
    const lead = buildSampleFinds(NOW).community.map((found) => ({ ...found, sample: false })).find((found) => found.people.length > 0);
    if (!lead) throw new Error('the sample finds hold no person');
    const person = lead.people[0];
    if (!person) throw new Error('no person');
    const address = person.contacts.find((contact) => contact.method === 'email')?.value ?? 'nobody@example.com';
    const notes = `Spoke to ${person.name} (${address}) about the role.`;
    const before: AppData = { ...emptyData(), leads: [lead], applications: [app(ACME, { company: lead.company }, notes), app(BIRCH)] };
    const after = deletePerson(before, lead.key, 0, person.name);
    expect(after).not.toBeNull();
    expect(notesOf(after?.applications ?? [])).toEqual([notes, undefined]);
  });

  it('a copy of get-me-hired.json whose application note names the person is found by the copy scan', () => {
    const data = withApps(app(ACME, {}, 'Spoke to Dana Whitlock about the role.'));
    const bytes = jsonOf(data) ?? new Uint8Array();
    expect(checkFile(JSON_FILE, bytes, { name: 'Dana Whitlock', addresses: [], byName: true })).toBe('holds');
    expect(checkFile(JSON_FILE, bytes, { name: 'Someone Else', addresses: [], byName: true })).toBe('clear');
  });
});

describe('a Save to the linked folder', () => {
  const folderJson = (files: Map<string, Uint8Array>) => parsed(files.get(JSON_FILE));

  it('writes the notes, and the folder reads back as the browser holds them', async () => {
    const data = withApps(app(ACME, {}, 'Typed here'));
    const { folder, files } = memFolder(new Map());
    const result = await writeFolder(folder, data, DAY);
    expect(result.ok).toBe(true);
    expect(folderJson(files)).toMatchObject({ format_version: 5, applications: { [ACME]: { notes: 'Typed here' } } });
  });

  it('another browser with a moved status and no notes keeps the folder’s notes in the file it writes', async () => {
    // Browser A saved its notes. Browser B holds the same application, moved on, with no notes.
    const a = withApps(app(ACME, {}, 'A’s notes'));
    const { folder, files } = memFolder(new Map(backupFiles(a).map((file) => [file.name, file.data])));
    const b = withApps(app(ACME, { status: 'applied', applied_on: '2026-12-02' }));
    const result = await writeFolder(folder, b, DAY);
    if (!result.ok) throw new Error(result.problem);
    expect(folderJson(files)).toMatchObject({ format_version: 5, applications: { [ACME]: { notes: 'A’s notes' } } });
    expect(result.summary?.applications).toMatchObject({ kept: 1, notesTaken: 1 });
  });

  it('the plan for that browser, once the folder is merged in, still holds the notes', () => {
    const a = withApps(app(ACME, {}, 'A’s notes'));
    const existing = backupFiles(a);
    const file = readBackupFiles(existing);
    if (!file.ok) throw new Error(file.problem);
    const b = withApps(app(ACME, { status: 'applied', applied_on: '2026-12-02' }));
    const merged = mergeBackup(b, file.incoming, false, false, { records: [], replace: false }).data;
    const plan = planFolderWrite(existing, merged);
    const written = plan.writes.find((entry) => entry.name === JSON_FILE)?.data ?? existing.find((entry) => entry.name === JSON_FILE)?.data;
    expect(parsed(written)).toMatchObject({ format_version: 5, applications: { [ACME]: { notes: 'A’s notes' } } });
  });

  it('never lowers a 5: the version stays when CV files are left in the folder', () => {
    const data = withApps(app(ACME, {}, 'Typed here'));
    // A posting.md this browser has no record for is left where it is, which is when the plan may raise a version to 2.
    const existing = [{ name: `applications/${BIRCH}/posting.md`, data: enc('---\nsource: paste\nreceived_at: 2026-12-02T09:00:00.000Z\n---\n\nA post.\n') }];
    const plan = planFolderWrite(existing, data);
    expect(parsed(plan.writes.find((entry) => entry.name === JSON_FILE)?.data).format_version).toBe(5);
  });

  it('writes nothing at all into a folder whose file is from a newer app: no file, no copy, no folder made or removed', async () => {
    const newer = `${JSON.stringify({ format_version: FOLDER_FORMAT_VERSION + 1, applications: { [ACME]: { notes: 'From a newer app' } } }, null, 2)}\n`;
    const start = new Map<string, Uint8Array>([
      [JSON_FILE, enc(newer)],
      ['applications.csv', enc(writeApplicationsCsv([app(ACME)]))],
      [`applications/${ACME}/posting.md`, enc('---\nsource: paste\nreceived_at: 2026-12-01T09:00:00.000Z\n---\n\nA post.\n')],
      ['.get-me-hired/backups/2026-01-01/.complete', new Uint8Array()],
      ['.get-me-hired/backups/2026-01-01/leads.csv', enc('old')],
    ]);
    const removed: string[] = [];
    const { folder, log, files } = memFolder(new Map(start), { onRemove: (path) => removed.push(path) });
    const data = withApps(app(ACME, { status: 'applied', applied_on: '2026-12-02' }, 'Typed here'));
    const result = await writeFolder(folder, data, DAY, { records: [{ folder: ACME, posting: post('Another post.'), writtenAt: 1 }] });
    expect(result).toMatchObject({ ok: false, problem: 'newer' });
    expect(log).toEqual([]);
    expect(removed).toEqual([]);
    expect([...files.keys()].sort()).toEqual([...start.keys()].sort());
    for (const [name, bytes] of start) expect(dec(files.get(name))).toBe(dec(bytes));
  });
});
