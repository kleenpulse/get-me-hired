import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APPLICATIONS_CSV_HEADER, applicationFolder, folderNames, writeApplicationsCsv, type ApplicationRow } from '@/core/applications';
import type { Brief } from '@/core/brief';
import type { Posting } from '@/core/posting';
import { fakeIndexedDb } from '@/fixtures/idb';
import { memFolder } from '@/fixtures/mem-folder';
import { allowAgainIn, putBack, removeCase, removeFrom, removeIfSaid, removeSentence, reservedFolders, settledLists, type RemoveTarget } from './application-remove';
import { backupFiles, backupZip, mergeApplications, mergeBackup, readBackupFiles, type Incoming, type MergeSummary } from './backup';
import { emptyData, FILE_FORMAT_VERSION, FORMAT_VERSION, formatVersionFor, withDefaults, type AppApplication, type AppData } from './data';
import { checkFirst, folderSaveWithMerge, importMessage } from './folder-message';
import { writeFolder } from './folder-write';
import { applyInMemory } from './memory-records';
import { loadApplicationRecords, recordKey, saveData, saveRecordEdits, StaleDataError, StaleRecordError, type ApplicationRecord } from './storage';
import { strings } from './strings';

// Removing an application (FR-19.8, FRD D24, §11.3, §11.4): it goes from this
// browser, its folder name is remembered, and no file ever brings it back or is
// changed by the removal.

const NOW = new Date('2026-12-03T12:00:00Z');
const DAY = '2026-12-03';
const ACME = '2026-12-01-acme-frontend-engineer';
const BIRCH = '2026-12-02-birch-designer';
const CEDAR = '2026-12-03-cedar-engineer';
const ODD = '../odd';
const JSON_FILE = 'get-me-hired.json';
const r = strings.applications.remove;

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
const brief = (): Brief => ({ requirements: [{ id: 'q1', kind: 'must', label: 'React', quote: '3+ years of React', skills: [] }], knockouts: [] });
const record = (folder: string, withBrief = false): ApplicationRecord => ({ folder, posting: post('We need 3+ years of React.'), ...(withBrief ? { brief: brief() } : {}), writtenAt: 1 });
const jsonOf = (data: AppData, records: readonly ApplicationRecord[] = []) => backupFiles(data, records).find((file) => file.name === JSON_FILE)?.data;
const parsed = (bytes: Uint8Array | undefined) => JSON.parse(dec(bytes)) as Record<string, unknown>;
const target = (data: AppData, index: number): RemoveTarget => {
  const application = data.applications?.[index];
  if (!application) throw new Error(`no application at ${index}`);
  return { index, application };
};
const folders = (data: AppData) => (data.applications ?? []).map((application) => application.row.folder);
const read = (data: AppData, records: readonly ApplicationRecord[] = []): Incoming => {
  const result = readBackupFiles(backupFiles(data, records));
  if (!result.ok) throw new Error(result.problem);
  return result.incoming;
};
/** A file with these rows and this object as its get-me-hired.json. */
const readWith = (applications: AppApplication[], extras: Record<string, unknown>): Incoming => {
  const result = readBackupFiles([
    { name: 'applications.csv', data: enc(writeApplicationsCsv(applications)) },
    { name: JSON_FILE, data: enc(`${JSON.stringify(extras, null, 2)}\n`) },
  ]);
  if (!result.ok) throw new Error(result.problem);
  return result.incoming;
};
const removed = (data: AppData, ...names: string[]): AppData => ({ ...data, removedApplications: names });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the three cases of a removal', () => {
  const data = withApps(app(ACME, {}, 'My notes'), app(BIRCH, { company: 'Birch' }));

  it('the only row on a name the app made: the row goes, its record is named for deletion, and the name is listed', () => {
    const before = Object.freeze({ ...data });
    const removal = removeFrom(before, target(before, 0));
    expect(removal?.kind).toBe('listed');
    expect(folders(removal!.data)).toEqual([BIRCH]);
    expect(removal?.data.removedApplications).toEqual([ACME]);
    expect(removal?.records).toEqual([ACME]);
    // The data passed in is not changed.
    expect(folders(before)).toEqual([ACME, BIRCH]);
    expect(before.removedApplications).toBeUndefined();
  });

  it('keeps the list sorted, each name once', () => {
    const first = removeFrom(data, target(data, 1))!.data;
    const second = removeFrom(first, target(first, 0))!.data;
    expect(second.removedApplications).toEqual([ACME, BIRCH]);
    expect(second.applications).toEqual([]);
  });

  it('the only row on a name the app did not make: only the row goes, nothing is listed and no record is named', () => {
    const odd = withApps(app(ODD), app(ACME));
    expect(removeCase(odd.applications ?? [], target(odd, 0))).toBe('unlisted');
    const removal = removeFrom(odd, target(odd, 0));
    expect(folders(removal!.data)).toEqual([ACME]);
    expect(removal?.data.removedApplications).toBeUndefined();
    expect(removal?.records).toEqual([]);
  });

  it('one of several rows on a folder: only the row at that place goes, the record stays and the name is not listed', () => {
    const shared = withApps(app(BIRCH, {}, 'Typed before the second row came'), app(ACME), app(BIRCH, { role: 'Designer' }));
    expect(removeCase(shared.applications ?? [], target(shared, 0))).toBe('shared');
    const first = removeFrom(shared, target(shared, 0));
    expect(first?.data.applications?.map((application) => application.row.role)).toEqual(['Frontend engineer', 'Designer']);
    expect(first?.data.removedApplications).toBeUndefined();
    expect(first?.records).toEqual([]);
    // The other one of the two, by its place.
    const second = removeFrom(shared, target(shared, 2));
    expect(second?.data.applications?.map((application) => application.row.folder)).toEqual([BIRCH, ACME]);
    expect(second?.data.applications?.[0]?.notes).toBe('Typed before the second row came');
    expect(second?.records).toEqual([]);
  });

  it('the last row left on a shared name is then the only one: it goes with the record, and the name is listed', () => {
    const shared = withApps(app(BIRCH), app(BIRCH, { role: 'Designer' }));
    const one = removeFrom(shared, target(shared, 0))!.data;
    const removal = removeFrom(one, target(one, 0));
    expect(removal?.kind).toBe('listed');
    expect(removal?.records).toEqual([BIRCH]);
    expect(removal?.data.removedApplications).toEqual([BIRCH]);
  });

  it.each([
    ['another application sits at that place', (now: AppData) => ({ ...now, applications: [app(CEDAR, { company: 'Cedar' }), ...(now.applications ?? []).slice(1)] })],
    ['no application sits at that place', (now: AppData) => ({ ...now, applications: [] })],
    ['the one at that place was moved on since', (now: AppData) => ({ ...now, applications: (now.applications ?? []).map((known, at) => (at === 0 ? { ...known, row: { ...known.row, status: 'applied' as const } } : known)) })],
    ['an earlier one went, so every place moved up', (now: AppData) => ({ ...now, applications: (now.applications ?? []).slice(1) })],
    ['the row there is a twin on the same folder with another role', (now: AppData) => ({ ...now, applications: [app(ACME, { role: 'Designer' }), ...(now.applications ?? [])] })],
  ])('refuses a stale screen and changes nothing: %s', (_, change) => {
    const shown = target(data, 0);
    const now = change(data);
    expect(removeCase(now.applications ?? [], shown)).toBeNull();
    expect(removeSentence(now.applications ?? [], shown, false)).toBeNull();
    expect(removeFrom(now, shown)).toBeNull();
    expect(removeIfSaid(now, shown, false, r.listed(ACME))).toEqual({ kind: 'gone' });
  });

  it('a change to the notes alone is no other application: the row is still the one shown', () => {
    const shown = target(data, 0);
    const now = withApps(app(ACME, {}, 'Other notes'), app(BIRCH, { company: 'Birch' }));
    expect(removeCase(now.applications ?? [], shown)).toBe('listed');
  });

  it('a failed save is taken back exactly: the entry at its place and the list as it was', () => {
    for (const [start, index] of [
      [data, 0],
      [data, 1],
      [withApps(app(ODD), app(ACME)), 0],
      [withApps(app(BIRCH, {}, 'Notes'), app(ACME), app(BIRCH, { role: 'Designer' })), 2],
      [removed(data, CEDAR), 0],
    ] as const) {
      const removal = removeFrom(start, target(start, index))!;
      expect(putBack(removal.data, removal)).toEqual(start);
    }
  });

  it('putting back changes nothing when a row on that folder is here again', () => {
    const removal = removeFrom(data, target(data, 0))!;
    const again = { ...removal.data, applications: [...(removal.data.applications ?? []), app(ACME)] };
    expect(putBack(again, removal)).toBe(again);
  });
});

describe('the confirm sentence', () => {
  const data = withApps(app(ACME, {}, 'My notes'), app(BIRCH, { company: 'Birch' }));
  const apps = (now: AppData) => now.applications ?? [];

  it('says what goes and that the name is remembered, with no folder linked', () => {
    const sentence = removeSentence(apps(data), target(data, 0), false);
    expect(sentence).toBe(r.listed(ACME));
    expect(sentence).toContain(ACME);
    expect(sentence).toContain('It can’t be undone.');
    expect(sentence).not.toContain('linked folder');
    expect(sentence).not.toContain('delete a person');
  });

  it('with a folder linked, names the folder’s files, says they are not changed, and says the notes leave the file', () => {
    const sentence = removeSentence(apps(data), target(data, 0), true) ?? '';
    expect(sentence).toBe(r.listedLinked(ACME, true));
    expect(sentence).toContain('The files in your linked folder are not changed');
    expect(sentence).toContain('applications.csv');
    expect(sentence).toContain(`applications/${ACME}`);
    expect(sentence).toContain('Your notes on it leave get-me-hired.json at the next Save.');
    // With no notes on it, the file has none to lose.
    const plain = removeSentence(apps(data), target(data, 1), true) ?? '';
    expect(plain).toBe(r.listedLinked(BIRCH, false));
    expect(plain).not.toContain('get-me-hired.json');
    // Delete a person can't reach those files once the browser holds no copy (FRD D24): said before the yes.
    for (const said of [sentence, plain]) {
      expect(said).toContain('If you delete a person later, the app can’t take them out of those files: it can only name the files that still hold them.');
    }
  });

  it('the Removed section names the linked folder only while one is linked', () => {
    const removed = strings.applications.removed;
    expect(removed.body(true)).toContain('A backup or your linked folder won’t bring them back.');
    expect(removed.body(false)).toContain('A backup won’t bring them back.');
    expect(removed.body(false)).not.toContain('folder');
    expect(removed.allowed(ACME, true)).toBe(`${ACME} is allowed again. It comes back when you bring in a backup, or read or save to your linked folder, if the file still holds it.`);
    expect(removed.allowed(ACME, false)).toBe(`${ACME} is allowed again. It comes back when you bring in a backup that still holds it.`);
  });

  it('says a file will bring the row back when the app can’t remember the name', () => {
    const odd = withApps(app(ODD));
    expect(removeSentence(apps(odd), target(odd, 0), true)).toBe(r.unlisted);
    expect(r.unlisted).toContain('will bring it back');
  });

  it('says the post and brief stay with the other application when the folder is shared', () => {
    const shared = withApps(app(BIRCH, {}, 'Notes'), app(BIRCH, { role: 'Designer' }));
    expect(removeSentence(apps(shared), target(shared, 0), false)).toBe(r.shared(true));
    expect(removeSentence(apps(shared), target(shared, 1), true)).toBe(r.shared(false));
    expect(r.shared(false)).toContain('stay with that one');
    expect(r.shared(false)).toContain('may bring it back');
  });

  it('the sentences that delete the record say every word of what goes, a saved CV included', () => {
    expect(r.listed(ACME)).toBe(
      `This deletes the application, its saved job post, its brief, any CV you saved for it and any notes you wrote on it from this browser. It can’t be undone. The app keeps its name, ${ACME}, on a list of removed applications, so a backup that still holds it won’t bring it back unless you allow it again.`,
    );
    const linked = `This deletes the application, its saved job post, its brief, any CV you saved for it and any notes you wrote on it from this browser. It can’t be undone. The files in your linked folder are not changed: its row in applications.csv and the files in applications/${ACME} stay there. The app keeps the name on a list of removed applications, so it won’t read them back in unless you allow it again. If you delete a person later, the app can’t take them out of those files: it can only name the files that still hold them.`;
    expect(r.listedLinked(ACME, false)).toBe(linked);
    expect(r.listedLinked(ACME, true)).toBe(`${linked} Your notes on it leave get-me-hired.json at the next Save.`);
  });

  it('the sentence for a shared folder name says the saved CV stays with the other application', () => {
    const tail =
      'It can’t be undone here. Another application here has the same folder name, so the saved job post, the brief and any saved CV stay with that one, and the app can’t put the name on the list of removed applications: a backup or a linked folder that still holds this row may bring it back.';
    expect(r.shared(false)).toBe(`This deletes only this row from this browser. ${tail}`);
    expect(r.shared(true)).toBe(`This deletes only this row from this browser, with your notes on it. ${tail}`);
  });

  it('the sentence for a name the app did not make names no CV: such a name has no record to hold one', () => {
    expect(r.unlisted).toBe(
      'This deletes the row from this browser. It can’t be undone here. Its folder name is not one the app made, so the app can’t put it on the list of removed applications: a backup or a linked folder that still holds the row will bring it back.',
    );
    expect(r.unlisted).not.toMatch(/CV/);
  });

  it('every sentence is a different one, so a changed case is always a changed sentence', () => {
    const all = [r.listed(ACME), r.listedLinked(ACME, false), r.listedLinked(ACME, true), r.unlisted, r.shared(false), r.shared(true)];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('the yes is for one sentence only (the removal checks it again in the same step)', () => {
  const data = withApps(app(BIRCH), app(ACME));
  const shown = target(data, 0);
  const said = removeSentence(data.applications ?? [], shown, false)!;

  it('removes while the sentence still holds', () => {
    const done = removeIfSaid(data, shown, false, said);
    expect(done.kind).toBe('ok');
    expect(done.kind === 'ok' && done.removal.data.removedApplications).toEqual([BIRCH]);
  });

  it('another tab added a row on the folder since: nothing goes, and the new sentence comes back to ask with', () => {
    const now = { ...data, applications: [...(data.applications ?? []), app(BIRCH, { role: 'Designer' })] };
    const result = removeIfSaid(now, shown, false, said);
    expect(result).toEqual({ kind: 'changed', sentence: r.shared(false) });
    // And the other way: asked as shared, the other row went in the meantime.
    const asked = removeSentence(now.applications ?? [], shown, false)!;
    expect(removeIfSaid(data, shown, false, asked)).toEqual({ kind: 'changed', sentence: r.listed(BIRCH) });
  });

  it('a folder linked or unlinked since, or notes typed since, is a changed sentence too', () => {
    expect(removeIfSaid(data, shown, true, said)).toEqual({ kind: 'changed', sentence: r.listedLinked(BIRCH, false) });
    const noted = { ...data, applications: [app(BIRCH, {}, 'Typed in another tab'), app(ACME)] };
    expect(removeIfSaid(noted, shown, true, r.listedLinked(BIRCH, false))).toEqual({ kind: 'changed', sentence: r.listedLinked(BIRCH, true) });
  });

  it('a yes to the sentence asked again removes', () => {
    const now = { ...data, applications: [...(data.applications ?? []), app(BIRCH, { role: 'Designer' })] };
    const again = removeIfSaid(now, shown, false, said);
    if (again.kind !== 'changed') throw new Error('expected a changed sentence');
    const done = removeIfSaid(now, shown, false, again.sentence);
    expect(done.kind === 'ok' && done.removal.kind).toBe('shared');
  });
});

describe('allowing a removed application again', () => {
  const data = removed(withApps(app(BIRCH)), ACME, CEDAR);

  it('moves the name to the list only this browser keeps', () => {
    const next = allowAgainIn(data, ACME);
    expect(next.removedApplications).toEqual([CEDAR]);
    expect(next.allowedAgain).toEqual([ACME]);
    expect(data.removedApplications).toEqual([ACME, CEDAR]);
  });

  it('drops the key of a list that is empty, so the data needs version 6 no longer', () => {
    const next = allowAgainIn(allowAgainIn(data, ACME), CEDAR);
    expect(Object.hasOwn(next, 'removedApplications')).toBe(false);
    expect(next.allowedAgain).toEqual([ACME, CEDAR]);
    expect(formatVersionFor(next)).toBe(2);
  });

  it('changes nothing for a name that is not on the list', () => {
    expect(allowAgainIn(data, BIRCH)).toBe(data);
    expect(allowAgainIn(data, '2026-01-01-nobody-here')).toBe(data);
  });

  it('a name on either list stays taken for a new application', () => {
    const next = allowAgainIn(data, ACME);
    expect(reservedFolders(next).sort()).toEqual([ACME, CEDAR]);
    expect(applicationFolder('2026-12-01', 'Acme', 'Frontend engineer', reservedFolders(next))).toBe(`${ACME}-2`);
    expect(applicationFolder('2026-12-03', 'Cedar', 'Engineer', reservedFolders(next))).toBe(`${CEDAR}-2`);
    expect(reservedFolders(emptyData())).toEqual([]);
  });

  it('removing an application again takes its name off the allowed list: the lists share no name', () => {
    const back = { ...allowAgainIn(data, ACME), applications: [app(ACME)] };
    const removal = removeFrom(back, target(back, 0))!;
    expect(removal.data.removedApplications).toEqual([ACME, CEDAR]);
    expect(Object.hasOwn(removal.data, 'allowedAgain')).toBe(false);
  });
});

describe('the format version (FRD §11.4)', () => {
  it('is 6 for stored data while the list holds a name, and what the rest needs once it is empty', () => {
    // The newest format the app reads is at least the one the list needs (the exact number is pinned in retired-ids.test.ts).
    expect(FORMAT_VERSION).toBeGreaterThanOrEqual(6);
    expect(formatVersionFor(removed(emptyData(), ACME))).toBe(6);
    expect(formatVersionFor(removed(withApps(app(BIRCH, {}, 'Notes')), ACME))).toBe(6);
    expect(formatVersionFor(removed(emptyData()))).toBe(1);
    expect(formatVersionFor(allowAgainIn(removed(emptyData(), ACME), ACME))).toBe(1);
  });

  it('the allowed-again list is no part of it', () => {
    const allowed = (data: AppData): AppData => ({ ...data, allowedAgain: [ACME] });
    expect(formatVersionFor(allowed(emptyData()))).toBe(1);
    expect(formatVersionFor(allowed(withApps(app(BIRCH))))).toBe(2);
    expect(formatVersionFor(allowed(withApps(app(BIRCH, {}, 'Notes'))))).toBe(5);
  });

  it('a file with the list says 6, which an app that reads only 5 refuses by the comparison readBackupFiles uses', () => {
    const version = parsed(jsonOf(removed(emptyData(), ACME))).format_version as number;
    expect(version).toBe(6);
    // app/backup.ts: `if (version > FORMAT_VERSION) return { ok: false, problem: 'newer' }`, with FORMAT_VERSION 5 there.
    expect(version > 5).toBe(true);
    const newer = readBackupFiles([{ name: JSON_FILE, data: enc(JSON.stringify({ format_version: FILE_FORMAT_VERSION + 1, removed_applications: [ACME] })) }]);
    expect(newer).toEqual({ ok: false, problem: 'newer' });
  });
});

describe('get-me-hired.json (FRD §11.3)', () => {
  it('holds the list sorted, after do_not_contact and before the notes', () => {
    const data = removed(withApps(app(BIRCH, {}, 'Notes')), CEDAR, ACME);
    const json = parsed(jsonOf(data));
    expect(json.removed_applications).toEqual([ACME, CEDAR]);
    expect(json.format_version).toBe(6);
    const keys = Object.keys(json);
    expect(keys.slice(-3)).toEqual(['do_not_contact', 'removed_applications', 'applications']);
  });

  it('is byte for byte what it was before when nothing was removed', () => {
    // The same two hashes application-notes.test.ts pins, taken from main's code before notes (ab646a8).
    expect(sha(jsonOf(emptyData()))).toBe('8b90f29edf7f76b61b29a9d746b7d83a9774094a90cc9ad764b19aa08827d439');
    expect(sha(jsonOf(withApps(app(ACME), app(BIRCH, { company: 'Birch' }))))).toBe('4dd01998ec21c5caaec7d97ce594d6360abcf9c0620913579c6fca14027ec0ad');
    expect(Object.hasOwn(parsed(jsonOf(withApps(app(ACME)))), 'removed_applications')).toBe(false);
    // An empty list, or one with no usable name, writes no key and asks for no version.
    expect(sha(jsonOf(removed(emptyData())))).toBe('8b90f29edf7f76b61b29a9d746b7d83a9774094a90cc9ad764b19aa08827d439');
    expect(sha(jsonOf(removed(emptyData(), ODD)))).toBe('8b90f29edf7f76b61b29a9d746b7d83a9774094a90cc9ad764b19aa08827d439');
  });

  it('never holds the allowed-again list: the file and the whole backup are the bytes of the same data without it', () => {
    const plain = withApps(app(ACME, {}, 'Notes'), app(BIRCH, { company: 'Birch' }));
    const allowed = { ...plain, allowedAgain: [CEDAR] };
    const records = [record(ACME, true), record(BIRCH)];
    expect(sha(jsonOf(allowed, records))).toBe(sha(jsonOf(plain, records)));
    expect(sha(backupZip(allowed, NOW, records))).toBe(sha(backupZip(plain, NOW, records)));
    // With no CV data at all, the pinned bytes again.
    expect(sha(jsonOf({ ...emptyData(), allowedAgain: [CEDAR] }))).toBe('8b90f29edf7f76b61b29a9d746b7d83a9774094a90cc9ad764b19aa08827d439');
    for (const file of backupFiles({ ...removed(allowed, '2026-11-01-dune-writer') }, records)) {
      expect(dec(file.data)).not.toContain(CEDAR);
      expect(dec(file.data)).not.toContain('allowed');
    }
  });

  it('comes back from a backup as it went in', () => {
    const data = removed(withApps(app(BIRCH)), CEDAR, ACME);
    expect(read(data).removedApplications).toEqual([ACME, CEDAR]);
  });
});

describe('reading the list', () => {
  it.each([
    ['a string', ACME],
    ['an object', { [ACME]: true }],
    ['null', null],
    ['a number', 6],
    ['no key at all', undefined],
  ])('reads %s as no list, and refuses nothing', (_, held) => {
    expect(folderNames(held)).toEqual([]);
    expect(readWith([app(BIRCH)], { format_version: 6, removed_applications: held }).removedApplications).toEqual([]);
  });

  it('keeps only names the app makes, each once, sorted', () => {
    const held = [CEDAR, ACME, CEDAR, ODD, '', 5, null, { folder: BIRCH }, 'constructor', '__proto__', 'x'.repeat(200), '2026-13-40-not-a-day'];
    expect(folderNames(held)).toEqual([ACME, CEDAR]);
    expect(readWith([], { format_version: 6, removed_applications: held }).removedApplications).toEqual([ACME, CEDAR]);
  });

  it.each([1, 2, 3, 4, 5, 6])('reads the key whatever number the file says: %i', (version) => {
    expect(readWith([app(BIRCH)], { format_version: version, removed_applications: [ACME] }).removedApplications).toEqual([ACME]);
  });

  it('stored data is read the same way: only usable names, no key for an empty list, no name on both lists', () => {
    const saved = { ...emptyData(), removedApplications: [CEDAR, ODD, ACME, ACME], allowedAgain: [ACME, BIRCH, 7] } as unknown as AppData;
    const opened = withDefaults(saved);
    expect(opened.removedApplications).toEqual([ACME, CEDAR]);
    expect(opened.allowedAgain).toEqual([BIRCH]);
    const none = withDefaults({ ...emptyData(), removedApplications: 'x', allowedAgain: [] } as unknown as AppData);
    expect(Object.hasOwn(none, 'removedApplications')).toBe(false);
    expect(Object.hasOwn(none, 'allowedAgain')).toBe(false);
    expect(Object.hasOwn(withDefaults(emptyData()), 'removedApplications')).toBe(false);
  });
});

describe('bringing files in (mergeBackup): a removed application stays removed', () => {
  const theirs = withApps(app(ACME, {}, 'Their notes'), app(BIRCH, { company: 'Birch' }));
  const theirRecords = [record(ACME, true), record(BIRCH)];
  const file = read(theirs, theirRecords);

  it.each([false, true])('leaves out its row, its post and its brief, and says its name (use the backup’s: %s)', (replace) => {
    const here = removed(emptyData(), ACME);
    const merged = mergeBackup(here, file, false, false, { records: [], replace });
    expect(folders(merged.data)).toEqual([BIRCH]);
    expect(merged.records.create?.map((made) => made.folder)).toEqual([BIRCH]);
    expect(merged.records.replace).toEqual([]);
    expect(merged.summary.applications).toMatchObject({ added: 1, removedLeftOut: [ACME], notesTaken: 0 });
    expect(merged.data.removedApplications).toEqual([ACME]);
    expect(JSON.stringify(merged.data)).not.toContain('Their notes');
  });

  it('leaves out every row under the name, a repeat too, and a post with no row', () => {
    const twice = readBackupFiles([
      { name: 'applications.csv', data: enc(writeApplicationsCsv([app(ACME), app(ACME, { role: 'Designer' }), app(BIRCH)])) },
      ...backupFiles(withApps(), [record(CEDAR, true)]).filter((entry) => entry.name.startsWith('applications/')),
    ]);
    if (!twice.ok) throw new Error(twice.problem);
    const merged = mergeBackup(removed(emptyData(), ACME, CEDAR), twice.incoming, false);
    expect(folders(merged.data)).toEqual([BIRCH]);
    expect(merged.records.create).toEqual([]);
    expect(merged.summary.applications).toMatchObject({ added: 1, orphans: 0, removedLeftOut: [ACME, CEDAR] });
  });

  it('says nothing when the file holds nothing under a removed name', () => {
    const merged = mergeBackup(removed(emptyData(), CEDAR), file, false);
    expect(merged.summary.applications.removedLeftOut).toEqual([]);
    expect(folders(merged.data)).toEqual([ACME, BIRCH]);
  });

  it('with no list anywhere, the merge is what it was', () => {
    const merged = mergeBackup(emptyData(), file, false);
    expect(folders(merged.data)).toEqual([ACME, BIRCH]);
    expect(Object.hasOwn(merged.data, 'removedApplications')).toBe(false);
    expect(Object.hasOwn(merged.data, 'allowedAgain')).toBe(false);
    expect(mergeApplications([], [], file, { replace: false }).summary.removedLeftOut).toEqual([]);
  });

  it('a file’s list is taken by a browser that doesn’t hold the application, and applies to the file’s own rows', () => {
    // The linked folder after a removal: the row and its files are still there, and the JSON lists the name.
    const folderFile = readBackupFiles([
      ...backupFiles(theirs, theirRecords).filter((entry) => entry.name !== JSON_FILE),
      { name: JSON_FILE, data: jsonOf(removed(withApps(app(BIRCH, { company: 'Birch' })), ACME)) ?? new Uint8Array() },
    ]);
    if (!folderFile.ok) throw new Error(folderFile.problem);
    const merged = mergeBackup(emptyData(), folderFile.incoming, false);
    expect(folders(merged.data)).toEqual([BIRCH]);
    expect(merged.data.removedApplications).toEqual([ACME]);
    expect(merged.records.create?.map((made) => made.folder)).toEqual([BIRCH]);
    expect(merged.summary.applications.removedLeftOut).toEqual([ACME]);
    expect(formatVersionFor(merged.data)).toBe(6);
  });

  it('a file’s list never deletes an application held here, and its name does not join the list', () => {
    const listing = readWith([], { format_version: 6, removed_applications: [ACME, BIRCH, CEDAR] });
    // ACME is held as a row, BIRCH only as a record with no row.
    const here = withApps(app(ACME, {}, 'Mine'));
    const merged = mergeBackup(here, listing, false, false, { records: [record(BIRCH)], replace: true });
    expect(merged.data.applications).toEqual(here.applications);
    expect(merged.records.remove).toBeUndefined();
    expect(merged.data.removedApplications).toEqual([CEDAR]);
  });

  it('a file that lists a name held here still merges its row for it as for any other application', () => {
    // A file from a browser that removed it and brought it back, or an odd file: the list hides nothing held here.
    const listing = readWith([app(ACME, { status: 'applied', applied_on: '2026-12-02' })], { format_version: 6, removed_applications: [ACME] });
    const here = withApps(app(ACME));
    const kept = mergeBackup(here, listing, false, false, { records: [], replace: false });
    expect(kept.summary.applications).toMatchObject({ kept: 1, removedLeftOut: [] });
    const replaced = mergeBackup(here, listing, false, false, { records: [], replace: true });
    expect(replaced.summary.applications).toMatchObject({ replaced: 1, removedLeftOut: [] });
    expect(replaced.data.applications?.[0]?.row.status).toBe('applied');
    expect(Object.hasOwn(replaced.data, 'removedApplications')).toBe(false);
  });

  it('a name allowed again is not put back on the list by a file, and its application comes in', () => {
    const folderFile = readBackupFiles([
      ...backupFiles(theirs, theirRecords).filter((entry) => entry.name !== JSON_FILE),
      { name: JSON_FILE, data: jsonOf(removed(emptyData(), ACME)) ?? new Uint8Array() },
    ]);
    if (!folderFile.ok) throw new Error(folderFile.problem);
    const here = allowAgainIn(removed(emptyData(), ACME), ACME);
    const merged = mergeBackup(here, folderFile.incoming, false);
    expect(folders(merged.data)).toEqual([ACME, BIRCH]);
    expect(merged.records.create?.map((made) => made.folder).sort()).toEqual([ACME, BIRCH]);
    expect(merged.summary.applications.removedLeftOut).toEqual([]);
    // It is back, so the name leaves the allowed list too.
    expect(Object.hasOwn(merged.data, 'allowedAgain')).toBe(false);
    expect(Object.hasOwn(merged.data, 'removedApplications')).toBe(false);
  });

  it('a name allowed again stays allowed while no file brings its application', () => {
    const here = allowAgainIn(removed(emptyData(), CEDAR), CEDAR);
    const listing = readWith([app(BIRCH)], { format_version: 6, removed_applications: [CEDAR] });
    const merged = mergeBackup(here, listing, false);
    expect(merged.data.allowedAgain).toEqual([CEDAR]);
    expect(Object.hasOwn(merged.data, 'removedApplications')).toBe(false);
  });

  it('a name leaves the allowed list when only its post comes back, with no row', () => {
    const postOnly = readBackupFiles(backupFiles(withApps(), [record(CEDAR)]));
    if (!postOnly.ok) throw new Error(postOnly.problem);
    const here = allowAgainIn(removed(emptyData(), CEDAR), CEDAR);
    const merged = mergeBackup(here, postOnly.incoming, false);
    expect(merged.records.create?.map((made) => made.folder)).toEqual([CEDAR]);
    expect(Object.hasOwn(merged.data, 'allowedAgain')).toBe(false);
  });

  it('the lists after a merge share no name and name nothing held here', () => {
    const held = new Set([ACME]);
    const settled = settledLists({ ...emptyData(), allowedAgain: [ACME, BIRCH, CEDAR] }, [ACME, CEDAR], held);
    expect(settled.removedApplications).toEqual([CEDAR]);
    expect(settled.allowedAgain).toEqual([BIRCH]);
  });

  it('never changes the data passed in', () => {
    const here = Object.freeze(removed(emptyData(), ACME));
    mergeBackup(here, file, false);
    expect(here.removedApplications).toEqual([ACME]);
    expect(here.applications).toBeUndefined();
  });
});

describe('the words after files are brought in', () => {
  const apps = (removedLeftOut: string[]) => ({ added: 0, same: 0, kept: 0, replaced: 0, orphans: 0, refused: 0, reset: 0, marked: 0, notesTaken: 0, removedLeftOut, versions: 0, versionsReplaced: 0, versionsToCheck: 0, versionsNewer: 0 });
  const summary = (removedLeftOut: string[]): MergeSummary => ({ added: 0, alreadyHere: 0, profile: 'none', runsAdded: 0, reportsKeptAway: [], needsReview: 0, blocked: 0, bank: 'same', applications: apps(removedLeftOut) });
  const outcome = { wrote: 0, backedUp: false, keptAsWritten: 0, blockedRows: 0, heldPeople: 0, copied: 0, cvLeft: 0, cvHeldBack: 0, cvNotWritten: 0, added: 0 };

  it('a backup or a folder Read names each application left out, with the way back', () => {
    const one = importMessage(summary([ACME]), 'backup');
    expect(one).toContain(
      `1 application was left out, because its name is on your list of removed applications (${ACME}). To bring it in, allow it again under Removed in Applications, then bring the file in again.`,
    );
    const two = importMessage(summary([ACME, BIRCH]), 'backup');
    expect(two).toContain(
      `2 applications were left out, because their names are on your list of removed applications (${ACME}, ${BIRCH}). To bring them in, allow them again under Removed in Applications, then bring the file in again.`,
    );
    // What was left out, the names and the way back, and no more (the owner's choice, 2026-12-03).
    expect(strings.data.backup.removedLeftOut([ACME, BIRCH]).split('. ')).toHaveLength(2);
    expect(importMessage(summary([]), 'backup')).toBe('Added 0 leads and 0 reports.');
  });

  it('it is a plain message: it asks for no check, so it is no check-first one (the owner’s choice)', () => {
    expect(checkFirst(summary([ACME]))).toBe(false);
    // Something else in the same import that does need a check still makes the message a check-first one.
    expect(checkFirst({ ...summary([ACME]), applications: { ...apps([ACME]), reset: 1 } })).toBe(true);
    // The import and the folder Read take their tone from checkFirst alone.
    expect(readFileSync('app/screens/Data.tsx', 'utf8')).toContain("tone: checkFirst(summary) ? 'warning' : 'info'");
    expect(readFileSync('app/folder-message.ts', 'utf8')).not.toContain('importCheckFirst');
  });

  it('a folder Save does not repeat it at every Save, and is no check-first message for it', () => {
    const said = folderSaveWithMerge(outcome, DAY, summary([ACME]));
    expect(said).toBe(strings.data.folder.nothingToSave);
    expect(checkFirst(summary([ACME]))).toBe(false);
  });
});

describe('a Save to the linked folder after a removal', () => {
  const start = withApps(app(ACME, {}, 'My notes'), app(BIRCH, { company: 'Birch' }));
  const records = [record(ACME, true), record(BIRCH)];
  const csv = 'applications.csv';
  const acmePost = `applications/${ACME}/posting.md`;
  const acmeBrief = `applications/${ACME}/brief.json`;

  it('changes none of the application’s files, writes the list, and never deletes; a Read keeps it out; allowing brings it back', async () => {
    const deleted: string[] = [];
    const { folder, files } = memFolder(new Map(), { onRemove: (path) => deleted.push(path) });
    const first = await writeFolder(folder, start, DAY, { records });
    if (!first.ok) throw new Error(first.problem);
    expect(parsed(files.get(JSON_FILE))).toMatchObject({ format_version: 5, applications: { [ACME]: { notes: 'My notes' } } });
    const kept = new Map([csv, acmePost, acmeBrief].map((name) => [name, dec(files.get(name))]));
    expect([...kept.values()].every((text) => text.length > 0)).toBe(true);

    // Removed in the browser: the row, the record and the notes go here, and nothing in the folder is touched.
    const removal = removeFrom(start, target(start, 0))!;
    const left = records.filter((held) => !removal.records.includes(held.folder));
    const second = await writeFolder(folder, removal.data, DAY, { records: left, base: first.nextBase });
    if (!second.ok) throw new Error(second.problem);
    for (const [name, text] of kept) expect(dec(files.get(name))).toBe(text);
    const json = parsed(files.get(JSON_FILE));
    expect(json).toMatchObject({ format_version: 6, removed_applications: [ACME] });
    expect(Object.hasOwn(json, 'applications')).toBe(false);
    expect(dec(files.get(JSON_FILE))).not.toContain('My notes');
    expect(second.summary?.applications.removedLeftOut).toEqual([ACME]);
    expect(deleted).toEqual([]);
    // The file as it was before this Save is in the day's copies, notes included.
    const copies = [...files.keys()].filter((name) => name.startsWith(`.get-me-hired/backups/${DAY}/`) && name.includes('get-me-hired'));
    expect(copies.some((name) => dec(files.get(name)).includes('My notes'))).toBe(true);

    // A Read in the same browser: the folder still holds the row and the files, and they stay out.
    const again = readBackupFiles([...files].filter(([name]) => !name.startsWith('.get-me-hired/')).map(([name, data]) => ({ name, data })));
    if (!again.ok) throw new Error(again.problem);
    const readIn = mergeBackup(removal.data, again.incoming, false, false, { records: left, replace: true });
    expect(folders(readIn.data)).toEqual([BIRCH]);
    expect(readIn.records.create).toEqual([]);
    expect(readIn.summary.applications.removedLeftOut).toEqual([ACME]);

    // Another browser that links the folder never sees the application, and remembers the name.
    const other = mergeBackup(emptyData(), again.incoming, false);
    expect(folders(other.data)).toEqual([BIRCH]);
    expect(other.data.removedApplications).toEqual([ACME]);

    // Allowed again: the next Save reads the folder first, the application is back, and the list leaves the file.
    const allowed = allowAgainIn(removal.data, ACME);
    const third = await writeFolder(folder, allowed, DAY, { records: left, base: second.nextBase });
    if (!third.ok) throw new Error(third.problem);
    expect(third.summary?.applications).toMatchObject({ added: 1, removedLeftOut: [] });
    const back = mergeBackup(allowed, third.incoming!, false, false, { records: left, replace: false });
    expect(folders(back.data)).toEqual([BIRCH, ACME]);
    expect(back.records.create?.map((made) => made.folder)).toEqual([ACME]);
    expect(Object.hasOwn(back.data, 'allowedAgain')).toBe(false);
    const after = parsed(files.get(JSON_FILE));
    expect(Object.hasOwn(after, 'removed_applications')).toBe(false);
    expect(after.format_version).toBe(2);
    for (const [name, text] of kept) expect(dec(files.get(name))).toBe(text);
    expect(deleted).toEqual([]);
    for (const [name, data] of files) if (!name.startsWith('.get-me-hired/')) expect(dec(data)).not.toContain('allowed');
  });
});

describe('the record goes in the data’s transaction (storage.ts)', () => {
  const setUp = (initial: Record<string, unknown>) => {
    const idb = fakeIndexedDb(initial);
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    return idb;
  };
  const stored = withApps(app(ACME), app(BIRCH, { company: 'Birch' }));

  it('deletes the record with the row, leaves the others, and stamps 6', async () => {
    const idb = setUp({ data: { ...stored, revision: 1 }, [recordKey(ACME)]: record(ACME, true), [recordKey(BIRCH)]: record(BIRCH) });
    const removal = removeFrom(stored, target(stored, 0))!;
    expect(await saveData(removal.data, 1, { remove: removal.records })).toBe(2);
    expect(idb.records.has(recordKey(ACME))).toBe(false);
    expect(idb.records.get(recordKey(BIRCH))).toEqual(record(BIRCH));
    expect(idb.records.get('data')).toMatchObject({ formatVersion: 6, revision: 2, removedApplications: [ACME] });
    expect((await loadApplicationRecords()).map((held) => held.folder)).toEqual([BIRCH]);
  });

  it('a row removed from a shared folder name leaves the record as it is, its saved CV included, and the stamp stays', async () => {
    // The confirm says the post, the brief and any saved CV stay with the other application. What the record
    // holds as its CV is storage's to keep, whatever it is. (A removal that deletes a record holding a version,
    // and the stamp that follows it: cv-store.test.ts, "a version goes with its application".)
    const cv = { revision: 1, bankVersionAt: '2026-12-04T10:00:00.000Z' };
    const shared = withApps(app(BIRCH), app(BIRCH, { role: 'Designer' }));
    const held = { ...record(BIRCH, true), cv };
    const idb = setUp({ data: { ...shared, formatVersion: 7, revision: 1, cvFolders: [BIRCH] }, [recordKey(BIRCH)]: held });
    const removal = removeFrom(shared, target(shared, 0))!;
    expect(removal).toMatchObject({ kind: 'shared', records: [] });
    expect(await saveData(removal.data, 1, { remove: removal.records })).toBe(2);
    expect(idb.records.get(recordKey(BIRCH))).toEqual(held);
    expect(idb.records.get('data')).toMatchObject({ formatVersion: 7, revision: 2, cvFolders: [BIRCH] });
    expect((idb.records.get('data') as AppData).removedApplications).toBeUndefined();
    expect((idb.records.get('data') as AppData).applications).toHaveLength(1);
  });

  it('deletes nothing when the save is refused because another tab saved first', async () => {
    const idb = setUp({ data: { ...stored, revision: 2 }, [recordKey(ACME)]: record(ACME, true) });
    const removal = removeFrom(stored, target(stored, 0))!;
    await expect(saveData(removal.data, 1, { remove: removal.records })).rejects.toBeInstanceOf(StaleDataError);
    expect(idb.records.get(recordKey(ACME))).toEqual(record(ACME, true));
    expect(idb.records.get('data')).toMatchObject({ revision: 2 });
    expect((idb.records.get('data') as AppData).removedApplications).toBeUndefined();
  });

  it('deletes the record whatever its count is, and a name with no record is no error', async () => {
    const idb = setUp({ data: { ...stored, revision: 1 }, [recordKey(ACME)]: { ...record(ACME, true), writtenAt: 9 } });
    await saveData(emptyData(), 1, { remove: [ACME, CEDAR] });
    expect(idb.records.has(recordKey(ACME))).toBe(false);
    expect(idb.records.get('data')).toMatchObject({ revision: 2 });
  });

  it('a brief saved from another tab after the removal is refused: the record is gone', async () => {
    setUp({ data: { ...stored, formatVersion: 2, revision: 1 }, [recordKey(ACME)]: record(ACME, true) });
    await saveData(removeFrom(stored, target(stored, 0))!.data, 1, { remove: [ACME] });
    await expect(saveRecordEdits([{ folder: ACME, readAt: 1, brief: brief() }])).rejects.toBeInstanceOf(StaleRecordError);
    expect(await loadApplicationRecords()).toEqual([]);
  });

  it('stamps by what the data holds when only the allowed-again list is there, and 6 no longer once the list is empty', async () => {
    const idb = setUp({ data: { ...emptyData(), revision: 1 } });
    await saveData({ ...emptyData(), allowedAgain: [ACME] }, 1);
    expect(idb.records.get('data')).toMatchObject({ formatVersion: 1, allowedAgain: [ACME] });
    await saveData(removed(emptyData(), ACME), 2);
    expect(idb.records.get('data')).toMatchObject({ formatVersion: 6 });
    await saveData(allowAgainIn(removed(emptyData(), ACME), ACME), 3);
    expect(idb.records.get('data')).toMatchObject({ formatVersion: 1 });
  });

  it('with saving off, the record held in memory goes the same way', () => {
    const held = new Map([
      [ACME, record(ACME, true)],
      [BIRCH, record(BIRCH)],
    ]);
    expect(applyInMemory(held, { remove: [ACME, CEDAR] })).toBe(true);
    expect([...held.keys()]).toEqual([BIRCH]);
  });
});

describe('the removal touches this browser only', () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

  it('the removal’s own code imports nothing that reads or writes a folder, and calls no delete on one', () => {
    const code = source('./application-remove.ts');
    expect(code).not.toMatch(/from '\.\/(folder|storage)/);
    expect(code).not.toContain('removeEntry');
    expect(code).not.toContain('indexedDB');
  });

  it('the folder’s code never reads the list to delete by: no file of it names the list', () => {
    for (const path of ['./folder-write.ts', './folder-clear.ts', './folder-save.ts', './folder.ts']) {
      expect(source(path)).not.toMatch(/removedApplications|removed_applications|allowedAgain/);
    }
  });
});
