import { describe, expect, it } from 'vitest';
import { checkFirst, folderSaveMessage, folderSaveWithMerge, importMessage, judgedChanged, judgedChangedMessage, type SaveOutcome } from './folder-message';
import type { MergeSummary } from './backup';

const outcome = (change: Partial<SaveOutcome>): SaveOutcome => ({ wrote: 0, backedUp: false, keptAsWritten: 0, blockedRows: 0, heldPeople: 0, cvLeft: 0, cvNotWritten: 0, added: 0, copied: 0, ...change });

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
    expect(importMessage(summary(0, 0))).toBe('Added 0 leads and 0 reports.');
  });

  it('pins each wording, alone and together', () => {
    expect(judgedChangedMessage(apps(1, 0))).toBe(ONE_RESET);
    expect(judgedChangedMessage(apps(2, 0))).toBe(TWO_RESET);
    expect(judgedChangedMessage(apps(0, 1))).toBe(ONE_MARKED);
    expect(judgedChangedMessage(apps(0, 3))).toBe(THREE_MARKED);
    expect(judgedChangedMessage(apps(2, 3))).toBe(`${TWO_RESET} ${THREE_MARKED}`);
  });

  it('a backup or folder Read says it, even when nothing else came in', () => {
    expect(importMessage(summary(1, 0))).toBe(`Added 0 leads and 0 reports. ${ONE_RESET}`);
    expect(importMessage(summary(0, 1))).toBe(`Added 0 leads and 0 reports. ${ONE_MARKED}`);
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
    expect(importMessage(noted(0))).toBe('Added 0 leads and 0 reports.');
    expect(importMessage(noted(1))).toBe(`Added 0 leads and 0 reports. ${ONE_NOTED}`);
    expect(importMessage({ ...summary(1, 0), applications: apps(1, 0, 2) })).toBe(`Added 0 leads and 0 reports. ${TWO_NOTED} ${ONE_RESET}`);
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
    expect(importMessage(summary(0, 0, ['2026-05-01.md']))).toBe(`Added 0 leads and 0 reports. ${ONE_AWAY}`);
    expect(importMessage(summary(1, 0, ['2026-05-01.md', '2026-05-02.md']))).toBe(`Added 0 leads and 0 reports. ${TWO_AWAY} ${ONE_RESET}`);
    const saved = folderSaveWithMerge(outcome({ wrote: 1 }), '2026-11-30', { applications: apps(0, 0), reportsKeptAway: ['2026-05-01.md'] });
    expect(saved.startsWith('Saved 1 file to your folder.')).toBe(true);
    expect(saved.endsWith(` ${ONE_AWAY}`)).toBe(true);
  });
});
