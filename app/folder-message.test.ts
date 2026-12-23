import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkFirst, folderSaveMessage, folderSaveWithMerge, importDialogWords, importMessage, judgedChanged, judgedChangedMessage, saveCheckFirst, versionsMessage, type SaveOutcome } from './folder-message';
import type { MergeSummary } from './backup';
import { strings } from './strings';

const outcome = (change: Partial<SaveOutcome>): SaveOutcome => ({ wrote: 0, backedUp: false, keptAsWritten: 0, blockedRows: 0, heldPeople: 0, cvLeft: 0, cvHeldBack: 0, cvNotWritten: 0, added: 0, copied: 0, ...change });

describe('the words after a Save to the folder (FIX 1)', () => {
  it('says nothing changed only when nothing was written and nothing was left', () => {
    expect(folderSaveMessage(outcome({}), '2026-11-30')).toBe('Your folder already has everything here. Nothing was changed.');
  });

  it('says what was left when nothing was written', () => {
    const text = folderSaveMessage(outcome({ cvLeft: 1 }), '2026-11-30');
    expect(text).toMatch(/^Nothing was written to your folder\. 1 CV file or row in your folder was changed outside this browser/);
    expect(text).toContain('may still hold details of a person you deleted here');
    expect(text).not.toContain('already has everything');
  });

  it('names the backup folder when a later Save of the day kept copies of files it wrote over', () => {
    const text = folderSaveMessage(outcome({ wrote: 1, copied: 1 }), '2026-11-30');
    expect(text).toBe('Saved 1 file to your folder. A copy of each file it wrote over is in .get-me-hired/backups/2026-11-30.');
    // The day's first copy says it its own way, and a Save that copied nothing says nothing about copies.
    expect(folderSaveMessage(outcome({ wrote: 1, backedUp: true, copied: 1 }), '2026-11-30')).toBe('Saved 1 file to your folder. A copy of the files from before is in .get-me-hired/backups/2026-11-30.');
    expect(folderSaveMessage(outcome({ wrote: 1 }), '2026-11-30')).toBe('Saved 1 file to your folder.');
  });

  it('says a kept row keeps the text of each cell, not that nothing changed', () => {
    expect(folderSaveMessage(outcome({ wrote: 1, keptAsWritten: 2 }), '2026-11-30')).toBe('Saved 1 file to your folder. 2 rows the app can’t read in full were kept, with the text of each cell as it was.');
  });

  it('says what was written and what was left', () => {
    const text = folderSaveMessage(outcome({ wrote: 2, cvLeft: 1, backedUp: true }), '2026-11-30');
    expect(text).toMatch(/^Saved 2 files to your folder\./);
    expect(text).toContain('.get-me-hired/backups/2026-11-30');
    expect(text).toContain('1 CV file or row in your folder was changed outside this browser');
  });
});

describe('what bringing files in changed in your own judgement (FRD D24)', () => {
  const apps = (reset: number, marked: number, notesTaken = 0, removedLeftOut: string[] = []) => ({ added: 0, same: 0, kept: 0, replaced: 0, orphans: 0, refused: 0, reset, marked, notesTaken, removedLeftOut, versions: 0, versionsReplaced: 0, versionsToCheck: 0, versionsNewer: 0 });
  const summary = (reset: number, marked: number, reportsKeptAway: string[] = []): MergeSummary => ({ added: 0, alreadyHere: 0, profile: 'none', runsAdded: 0, reportsKeptAway, needsReview: 0, blocked: 0, bank: 'same', applications: apps(reset, marked) });
  const ONE_RESET = 'How well a fact backs a requirement went back to “not decided” in 1 place: the fact is gone, its words changed, or the files came without a fact bank. Check it in Applications.';
  const TWO_RESET = 'How well a fact backs a requirement went back to “not decided” in 2 places: the fact is gone, its words changed, or the files came without a fact bank. Check them in Applications.';
  const ONE_MARKED = '1 quote no longer matches its job post and is marked for you to check.';
  const THREE_MARKED = '3 quotes no longer match their job posts and are marked for you to check.';

  it('says nothing when nothing was changed, and asks for a check when anything was', () => {
    expect(judgedChanged(summary(0, 0))).toBe(false);
    expect(judgedChanged(summary(1, 0))).toBe(true);
    expect(judgedChanged(summary(0, 1))).toBe(true);
    expect(judgedChangedMessage(apps(0, 0))).toBe('');
    expect(importMessage(summary(0, 0), 'backup')).toBe('Added 0 leads and 0 reports.');
  });

  it('pins each wording, alone and together', () => {
    expect(judgedChangedMessage(apps(1, 0))).toBe(ONE_RESET);
    expect(judgedChangedMessage(apps(2, 0))).toBe(TWO_RESET);
    expect(judgedChangedMessage(apps(0, 1))).toBe(ONE_MARKED);
    expect(judgedChangedMessage(apps(0, 3))).toBe(THREE_MARKED);
    expect(judgedChangedMessage(apps(2, 3))).toBe(`${TWO_RESET} ${THREE_MARKED}`);
  });

  it('a backup or folder Read says it, even when nothing else came in', () => {
    expect(importMessage(summary(1, 0), 'backup')).toBe(`Added 0 leads and 0 reports. ${ONE_RESET}`);
    expect(importMessage(summary(0, 1), 'backup')).toBe(`Added 0 leads and 0 reports. ${ONE_MARKED}`);
  });

  it('a folder Save says it after its own words, even when the folder had nothing to change', () => {
    expect(folderSaveWithMerge(outcome({}), '2026-11-30', { applications: apps(2, 0), reportsKeptAway: [] })).toBe(`Your folder already has everything here. Nothing was changed. ${TWO_RESET}`);
    expect(folderSaveWithMerge(outcome({ wrote: 1 }), '2026-11-30', { applications: apps(0, 1), reportsKeptAway: [] })).toMatch(new RegExp(`^Saved 1 file to your folder\..* ${ONE_MARKED}$`));
    expect(folderSaveWithMerge(outcome({}), '2026-11-30', null)).toBe('Your folder already has everything here. Nothing was changed.');
  });

  it('says when notes came in for applications already here, after a Read and after a Save (FR-19.7)', () => {
    const ONE_NOTED = 'Notes came in for 1 application you already had.';
    const TWO_NOTED = 'Notes came in for 2 applications you already had.';
    const noted = (count: number): MergeSummary => ({ ...summary(0, 0), applications: apps(0, 0, count) });
    expect(importMessage(noted(0), 'backup')).toBe('Added 0 leads and 0 reports.');
    expect(importMessage(noted(1), 'backup')).toBe(`Added 0 leads and 0 reports. ${ONE_NOTED}`);
    expect(importMessage({ ...summary(1, 0), applications: apps(1, 0, 2) }, 'backup')).toBe(`Added 0 leads and 0 reports. ${TWO_NOTED} ${ONE_RESET}`);
    // Notes coming in are no reason for a "check first" banner.
    expect(checkFirst(noted(2))).toBe(false);
    expect(folderSaveWithMerge(outcome({}), '2026-11-30', { applications: apps(0, 0, 1), reportsKeptAway: [] })).toBe(`Your folder already has everything here. Nothing was changed. ${ONE_NOTED}`);
  });

  // A report file left out because a deleted report here keeps its name (FRD D24): matched by name, so always said.
  const ONE_AWAY = '1 report file was left out, because a report with that name was deleted here (2026-05-01.md). The app matches by file name, so check it isn’t another report. The file itself is not changed.';
  const TWO_AWAY = '2 report files were left out, because a report with that name was deleted here (2026-05-01.md, 2026-05-02.md). The app matches by file name, so check it isn’t another report. The files themselves are not changed.';

  it('says which report files were left out, after a Read and after a Save, and asks for a check', () => {
    expect(checkFirst(summary(0, 0))).toBe(false);
    expect(checkFirst(summary(0, 0, ['2026-05-01.md']))).toBe(true);
    expect(importMessage(summary(0, 0, ['2026-05-01.md']), 'backup')).toBe(`Added 0 leads and 0 reports. ${ONE_AWAY}`);
    expect(importMessage(summary(1, 0, ['2026-05-01.md', '2026-05-02.md']), 'backup')).toBe(`Added 0 leads and 0 reports. ${TWO_AWAY} ${ONE_RESET}`);
    const saved = folderSaveWithMerge(outcome({ wrote: 1 }), '2026-11-30', { applications: apps(0, 0), reportsKeptAway: ['2026-05-01.md'] });
    expect(saved.startsWith('Saved 1 file to your folder.')).toBe(true);
    expect(saved.endsWith(` ${ONE_AWAY}`)).toBe(true);
  });
});

// A backup ZIP and a folder Read go through one dialog and one merge. Each says where the files came from in
// its own words (the owner’s choice, 2026-12-04). Every sentence below is typed out here, never taken from
// strings.ts: the backup’s are the words as they were before the folder had its own, and must not move.
describe('a backup and a folder Read each name their own source', () => {
  const b = strings.data.backup;
  const r = strings.data.folder.afterRead;
  type Said = typeof r;
  const all = { added: 1, same: 1, kept: 1, replaced: 1, orphans: 1, refused: 1 };
  const twice = { added: 2, same: 2, kept: 2, replaced: 2, orphans: 2, refused: 2 };
  const none = { added: 0, same: 0, kept: 0, replaced: 0, orphans: 0, refused: 0 };
  const ROWS: [what: string, say: (w: Said) => unknown, backup: unknown, folder: unknown][] = [
    [
      'nothing could be saved',
      (w) => w.notSaved,
      'Nothing was brought in: another tab saved changes at the same moment, or this browser couldn’t save. Open the backup again.',
      'Nothing was brought in: another tab saved changes at the same moment, or this browser couldn’t save. Read the folder again.',
    ],
    ['what this browser holds couldn’t be read', (w) => w.notRead, 'Nothing was brought in. Open the backup again.', 'Nothing was brought in. Read the folder again.'],
    ['an application replaced', (w) => w.applicationsDone({ ...none, replaced: 1 }), '1 application was replaced by the backup’s.', '1 application was replaced by the folder’s.'],
    ['applications replaced', (w) => w.applicationsDone({ ...none, replaced: 2 }), '2 applications were replaced by the backup’s.', '2 applications were replaced by the folder’s.'],
    [
      'an application kept',
      (w) => w.applicationsDone({ ...none, kept: 1 }),
      '1 application in the backup differs from yours and was not brought in: yours was kept.',
      '1 application in your folder differs from yours and was not brought in: yours was kept.',
    ],
    [
      'applications kept',
      (w) => w.applicationsDone({ ...none, kept: 2 }),
      '2 applications in the backup differ from yours and were not brought in: yours were kept.',
      '2 applications in your folder differ from yours and were not brought in: yours were kept.',
    ],
    [
      'every clause on applications, one of each',
      (w) => w.applicationsDone(all),
      '1 application was added. 1 application was replaced by the backup’s. 1 application in the backup differs from yours and was not brought in: yours was kept. 1 job post with no application was brought in. 1 application file couldn’t be read and was left out.',
      '1 application was added. 1 application was replaced by the folder’s. 1 application in your folder differs from yours and was not brought in: yours was kept. 1 job post with no application was brought in. 1 application file couldn’t be read and was left out.',
    ],
    [
      'every clause on applications, two of each',
      (w) => w.applicationsDone(twice),
      '2 applications were added. 2 applications were replaced by the backup’s. 2 applications in the backup differ from yours and were not brought in: yours were kept. 2 job posts with no application were brought in. 2 application files couldn’t be read and were left out.',
      '2 applications were added. 2 applications were replaced by the folder’s. 2 applications in your folder differ from yours and were not brought in: yours were kept. 2 job posts with no application were brought in. 2 application files couldn’t be read and were left out.',
    ],
    [
      'the fact bank, every outcome',
      (w) => w.bankDone,
      {
        added: 'The fact bank was added.',
        replaced: 'Your fact bank was replaced.',
        kept: 'Your fact bank was kept. The backup’s is different, and wasn’t brought in.',
        same: '',
        none: '',
        newer: 'The backup’s fact bank is from a newer version of Get Me Hired, so it wasn’t brought in. Update the app first.',
        damaged: 'The backup’s fact bank is damaged, so it wasn’t brought in. Everything else was.',
      },
      {
        added: 'The fact bank was added.',
        replaced: 'Your fact bank was replaced.',
        kept: 'Your fact bank was kept. The folder’s is different, and wasn’t brought in.',
        same: '',
        none: '',
        newer: 'The folder’s fact bank is from a newer version of Get Me Hired, so it wasn’t brought in. Update the app first.',
        damaged: 'The folder’s fact bank is damaged, so it wasn’t brought in. Everything else was.',
      },
    ],
    ['a CV of mine replaced', (w) => w.cvsReplaced(1), '1 of your CVs was replaced by the backup’s.', '1 of your CVs was replaced by the folder’s.'],
    ['CVs of mine replaced', (w) => w.cvsReplaced(2), '2 of your CVs were replaced by the backup’s.', '2 of your CVs were replaced by the folder’s.'],
    [
      'a CV to check',
      (w) => w.cvsToCheck(1),
      'Check 1 CV from the backup before you use it: it was made with facts or a brief that differ from yours.',
      'Check 1 CV from your folder before you use it: it was made with facts or a brief that differ from yours.',
    ],
    [
      'CVs to check',
      (w) => w.cvsToCheck(2),
      'Check 2 CVs from the backup before you use them: they were made with facts or a brief that differ from yours.',
      'Check 2 CVs from your folder before you use them: they were made with facts or a brief that differ from yours.',
    ],
    [
      'a CV from a newer app',
      (w) => w.cvsNewer(1),
      '1 CV in the backup is from a newer version of Get Me Hired, so it wasn’t brought in. Update the app first.',
      '1 CV in your folder is from a newer version of Get Me Hired, so it wasn’t brought in. Update the app first.',
    ],
    [
      'CVs from a newer app',
      (w) => w.cvsNewer(2),
      '2 CVs in the backup are from a newer version of Get Me Hired, so they weren’t brought in. Update the app first.',
      '2 CVs in your folder are from a newer version of Get Me Hired, so they weren’t brought in. Update the app first.',
    ],
    [
      'an application on the removed list',
      (w) => w.removedLeftOut(['2026-12-01-acme-engineer']),
      '1 application was left out, because its name is on your list of removed applications (2026-12-01-acme-engineer). To bring it in, allow it again under Removed in Applications, then bring the file in again.',
      '1 application was left out, because its name is on your list of removed applications (2026-12-01-acme-engineer). To bring it in, allow it again under Removed in Applications, then read the folder again.',
    ],
    [
      'applications on the removed list',
      (w) => w.removedLeftOut(['2026-12-01-acme-engineer', '2026-12-02-birch-designer']),
      '2 applications were left out, because their names are on your list of removed applications (2026-12-01-acme-engineer, 2026-12-02-birch-designer). To bring them in, allow them again under Removed in Applications, then bring the file in again.',
      '2 applications were left out, because their names are on your list of removed applications (2026-12-01-acme-engineer, 2026-12-02-birch-designer). To bring them in, allow them again under Removed in Applications, then read the folder again.',
    ],
  ];

  it.each(ROWS)('%s: the backup’s words are the ones it had, and the folder has its own', (_what, say, backup, folder) => {
    expect(say(b)).toEqual(backup);
    expect(say(r)).toEqual(folder);
    expect(say(b)).not.toEqual(say(r));
  });

  it('the dialog’s title, its three choices and the refusal, for each source', () => {
    expect(importDialogWords('backup')).toEqual({
      confirmTitle: 'Bring in this backup?',
      replaceProfile: 'Replace my profile with the one in the backup',
      replaceBank: 'Replace my fact bank with the one in the backup',
      replaceApplications: 'Where an application in the backup differs from mine, use the backup’s',
      keepNote: '',
      notSaved: 'Nothing was brought in: another tab saved changes at the same moment, or this browser couldn’t save. Open the backup again.',
      notRead: 'Nothing was brought in. Open the backup again.',
    });
    expect(importDialogWords('folder')).toEqual({
      confirmTitle: 'Bring in the files from your folder?',
      replaceProfile: 'Replace my profile with the one in the folder',
      replaceBank: 'Replace my fact bank with the one in the folder',
      replaceApplications: 'Where an application in the folder differs from mine, use the folder’s',
      keepNote: 'Where you keep yours, the next Save writes yours into the folder, over the copy there.',
      notSaved: 'Nothing was brought in: another tab saved changes at the same moment, or this browser couldn’t save. Read the folder again.',
      notRead: 'Nothing was brought in. Read the folder again.',
    });
  });

  // A row found is pinned above. This is for a row not found: whatever a Read can say, with every count above
  // zero and every outcome of the bank, names no backup; and a backup names no folder.
  const full = (bank: MergeSummary['bank'], count: number): MergeSummary => ({
    added: count,
    alreadyHere: count,
    profile: 'replaced',
    runsAdded: count,
    reportsKeptAway: ['2026-05-01.md', '2026-05-02.md'].slice(0, count),
    needsReview: count,
    blocked: count,
    bank,
    applications: {
      added: count,
      same: count,
      kept: count,
      replaced: count,
      orphans: count,
      refused: count,
      reset: count,
      marked: count,
      notesTaken: count,
      removedLeftOut: ['2026-12-01-acme-engineer', '2026-12-02-birch-designer'].slice(0, count),
      versions: count,
      versionsReplaced: count,
      versionsToCheck: count,
      versionsNewer: count,
    },
  });
  const BANKS = Object.keys(b.bankDone) as MergeSummary['bank'][];

  it('nothing a folder Read can say names a backup, and nothing a backup says names a folder', () => {
    expect(BANKS).toHaveLength(7);
    for (const bank of BANKS)
      for (const count of [1, 2]) {
        const fromFolder = importMessage(full(bank, count), 'folder');
        const fromBackup = importMessage(full(bank, count), 'backup');
        expect(fromFolder).not.toMatch(/backup/i);
        expect(fromFolder).not.toContain('bring the file in');
        expect(fromBackup).not.toMatch(/folder/i);
        // Every sentence that names a source is in the message, so each was looked at.
        const counts = full(bank, count).applications;
        for (const [said, w] of [[fromBackup, b], [fromFolder, r]] as const)
          for (const sentence of [w.bankDone[bank], w.applicationsDone(counts), w.cvsReplaced(count), w.cvsToCheck(count), w.cvsNewer(count), w.removedLeftOut(counts.removedLeftOut)]) expect(said).toContain(sentence);
      }
    for (const text of Object.values(importDialogWords('folder'))) expect(text).not.toMatch(/backup/i);
    for (const text of Object.values(importDialogWords('backup'))) expect(text).not.toMatch(/folder/i);
  });

  it('the sentences on CVs take the source too', () => {
    const counts = { versions: 1, versionsReplaced: 1, versionsToCheck: 1, versionsNewer: 1 };
    expect(versionsMessage(counts, 'backup')).toBe(`1 CV was brought in. ${b.cvsReplaced(1)} ${b.cvsToCheck(1)} ${b.cvsNewer(1)}`);
    expect(versionsMessage(counts, 'folder')).toBe(`1 CV was brought in. ${r.cvsReplaced(1)} ${r.cvsToCheck(1)} ${r.cvsNewer(1)}`);
    // After a Save and after a Read, the folder says the same sentence.
    expect(strings.data.folder.cvsToCheck).toBe(r.cvsToCheck);
  });

  it('the dialog reads no word of the backup’s that names a source: only the five that name none', () => {
    const screen = readFileSync(new URL('./screens/Data.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    const start = screen.indexOf('function ImportConfirm(');
    const dialog = screen.slice(start, screen.indexOf('\nfunction ', start + 1));
    expect(start).toBeGreaterThan(0);
    expect(dialog.length).toBeGreaterThan(1000);
    const used = [...new Set([...dialog.matchAll(/\bb\.(\w+)/g)].map((match) => match[1]))].sort();
    expect(used).toEqual(['bankRefused', 'cancel', 'confirm', 'contents', 'mergeNote']);
    for (const text of [b.cancel, b.confirm, b.mergeNote, b.contents(1, 1, true), b.contents(2, 2, false), ...Object.values(b.bankRefused)]) expect(text).not.toMatch(/backup|folder/i);
    // No other door to the strings: the source’s words come through importDialogWords and importMessage alone.
    expect(dialog).not.toMatch(/\bt\.|\bstrings\.|\bf\./);
    expect(dialog).toContain('const words = importDialogWords(from);');
    expect(dialog).toContain('importMessage(summary, from)');
    // And each card says which it is.
    expect(screen.match(/<ImportConfirm[^>]*from="backup"/g)).toHaveLength(1);
    expect(screen.match(/<ImportConfirm[\s\S]{0,80}?from="folder"/g)).toHaveLength(1);
  });
});

describe('a file kept out with its post or brief, where the folder holds nothing in its place', () => {
  const f = strings.data.folder;

  it('the sentence, word for word', () => {
    expect(f.cvHeldBack(1)).toBe('1 CV file wasn’t saved to your folder: it goes with a job post or brief there that was left as it is.');
    expect(f.cvHeldBack(2)).toBe('2 CV files weren’t saved to your folder: they go with a job post or brief there that was left as it is.');
  });

  it('is said after the files that were left, and before a CV the app can’t read', () => {
    expect(folderSaveMessage(outcome({ cvLeft: 1, cvHeldBack: 2, cvNotWritten: 1 }), '2026-11-30')).toBe(`${f.nothingWritten} ${f.cvLeft(1)} ${f.cvHeldBack(2)} ${f.cvsNotSaved(1)}`);
    const wrote = folderSaveMessage(outcome({ wrote: 2, cvLeft: 1, cvHeldBack: 1 }), '2026-11-30');
    expect(wrote).toBe(`Saved 2 files to your folder. ${f.cvLeft(1)} ${f.cvHeldBack(1)}`);
    expect(folderSaveMessage(outcome({ wrote: 2, cvLeft: 1 }), '2026-11-30')).not.toContain('wasn’t saved');
  });

  it('“nothing was changed” is said in exactly the cases it was said before the count was split', () => {
    for (const wrote of [0, 1])
      for (const cvLeft of [0, 1])
        for (const cvHeldBack of [0, 1])
          for (const cvNotWritten of [0, 1]) {
            const said = folderSaveMessage(outcome({ wrote, cvLeft, cvHeldBack, cvNotWritten }), '2026-11-30');
            // Before: one count, cvLeft, held both. Nothing written, nothing in that count, nothing kept back.
            const before = wrote === 0 && cvLeft + cvHeldBack === 0 && cvNotWritten === 0;
            expect(said === f.nothingToSave).toBe(before);
            expect(said.includes(f.nothingWritten)).toBe(wrote === 0 && !before);
          }
  });

});

describe('when the message after a Save to the folder is a check-first one', () => {
  const f = strings.data.folder;
  const DAY = '2026-11-30';
  const apps = (change: Partial<MergeSummary['applications']> = {}): MergeSummary['applications'] => ({ added: 0, same: 0, kept: 0, replaced: 0, orphans: 0, refused: 0, reset: 0, marked: 0, notesTaken: 0, removedLeftOut: [], versions: 0, versionsReplaced: 0, versionsToCheck: 0, versionsNewer: 0, ...change });
  const quiet = { applications: apps(), reportsKeptAway: [] as string[] };
  const ROWS = '1 row kept as it was may still hold people you deleted here. Edit leads.csv in the folder to remove them.';

  it('a clean Save is plain, with nothing brought in and with a quiet merge', () => {
    for (const merged of [null, quiet]) {
      expect(saveCheckFirst(outcome({}), merged)).toBe(false);
      expect(saveCheckFirst(outcome({ wrote: 3 }), merged)).toBe(false);
    }
  });

  it('what a Save only states stays plain: rows kept or blocked, leads added, copies made', () => {
    for (const change of [{ keptAsWritten: 2 }, { blockedRows: 2 }, { added: 2 }, { copied: 2 }, { backedUp: true }] satisfies Partial<SaveOutcome>[]) {
      expect(saveCheckFirst(outcome({ wrote: 1, ...change }), null)).toBe(false);
      expect(saveCheckFirst(outcome(change), quiet)).toBe(false);
    }
    // A list of removed applications left out, notes that came in, CVs brought in or left as newer: no check asked.
    expect(saveCheckFirst(outcome({ wrote: 1 }), { applications: apps({ notesTaken: 1, removedLeftOut: ['x'], versions: 1, versionsReplaced: 1, versionsNewer: 1 }), reportsKeptAway: [] })).toBe(false);
  });

  it('a file left, kept out or not written makes it check-first, each alone, written or not, merge or none', () => {
    for (const change of [{ cvLeft: 1 }, { cvHeldBack: 1 }, { cvNotWritten: 1 }] satisfies Partial<SaveOutcome>[])
      for (const wrote of [0, 2])
        for (const merged of [null, quiet]) expect(saveCheckFirst(outcome({ wrote, ...change }), merged)).toBe(true);
  });

  it('the reasons of what the folder held make it check-first whatever the Save did', () => {
    const reasons = [
      { applications: apps({ reset: 1 }), reportsKeptAway: [] },
      { applications: apps({ marked: 1 }), reportsKeptAway: [] },
      { applications: apps({ versionsToCheck: 1 }), reportsKeptAway: [] },
      { applications: apps(), reportsKeptAway: ['2026-05-01.md'] },
    ];
    for (const merged of reasons) {
      expect(checkFirst(merged)).toBe(true);
      expect(saveCheckFirst(outcome({}), merged)).toBe(true);
      expect(saveCheckFirst(outcome({ wrote: 1 }), merged)).toBe(true);
    }
  });

  it('kept rows that may hold a deleted person make it check-first only when the sentence is said', () => {
    // Files were written: the sentence is in the message, and the banner asks for a check.
    expect(folderSaveMessage(outcome({ wrote: 1, keptAsWritten: 1, heldPeople: 1 }), DAY).endsWith(ROWS)).toBe(true);
    expect(saveCheckFirst(outcome({ wrote: 1, keptAsWritten: 1, heldPeople: 1 }), null)).toBe(true);
    expect(saveCheckFirst(outcome({ wrote: 1, keptAsWritten: 1, heldPeople: 1 }), quiet)).toBe(true);
    // Nothing to write: the row is still counted, the sentence is not said, and the banner stays plain.
    expect(folderSaveMessage(outcome({ keptAsWritten: 1, heldPeople: 1 }), DAY)).toBe('Your folder already has everything here. Nothing was changed.');
    expect(saveCheckFirst(outcome({ keptAsWritten: 1, heldPeople: 1 }), null)).toBe(false);
    expect(saveCheckFirst(outcome({ keptAsWritten: 1, heldPeople: 1 }), quiet)).toBe(false);
    // Rows kept with nobody deleted: a statement.
    expect(saveCheckFirst(outcome({ wrote: 1, keptAsWritten: 1 }), null)).toBe(false);
  });

  it('the tone never outruns the words: with nothing brought in, a Save is check-first exactly when its message holds a reason', () => {
    for (const wrote of [0, 1])
      for (const heldPeople of [0, 1])
        for (const cvLeft of [0, 1])
          for (const cvHeldBack of [0, 1])
            for (const cvNotWritten of [0, 1]) {
              const made = outcome({ wrote, keptAsWritten: heldPeople, heldPeople, cvLeft, cvHeldBack, cvNotWritten });
              const said = folderSaveMessage(made, DAY);
              const reason = said.includes(ROWS) || said.includes(f.cvLeft(1)) || said.includes(f.cvHeldBack(1)) || said.includes(f.cvsNotSaved(1));
              expect(saveCheckFirst(made, null)).toBe(reason);
              if (said === f.nothingToSave) expect(saveCheckFirst(made, null)).toBe(false);
            }
  });

  it('the Save asks this one function for its tone, and a backup and a Read keep theirs', () => {
    const save = readFileSync('app/folder-save.ts', 'utf8');
    expect(save).toContain("tone: saveCheckFirst(result, merged) ? 'warning' : 'info'");
    expect(save.match(/'warning'/g)).toHaveLength(2);
    expect(save).not.toMatch(/\bcheckFirst\(/);
    const screen = readFileSync('app/screens/Data.tsx', 'utf8');
    expect(screen).toContain("tone: checkFirst(summary) ? 'warning' : 'info'");
    expect(screen).not.toContain('saveCheckFirst');
    // The mark that goes with the tint: every message banner on the Data screen draws it for anything but a plain message.
    expect(screen.match(/<Banner tone=\{(message|line)\.tone\} icon=\{\1\.tone === 'info' \? Check : TriangleAlert\}>/g)).toHaveLength(3);
    expect(screen).toContain("setMessage(outcome.ok ? { tone: outcome.tone, text: outcome.text } : { tone: 'failure', text: outcome.text });");
  });
});
