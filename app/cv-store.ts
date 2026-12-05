// A CV version in an application's record (FR-14.1, FRD D24): plain code with
// no React and no storage, so every case can be tested.
//
// The version lives in the record beside the post and the brief, as the
// `CvVersion` core/cv.ts holds. It is set or cleared through
// `RecordChange.versions` (storage.ts), or it comes in with a record that an
// import makes or writes over (backup.ts); storage keeps the data's list of
// such records in the same save.
//
// Two checks stand before a save, and they are kept apart because they answer
// different questions:
// - the format: the version can be written as cv.json and read back. That is
//   about the version alone, and holds for every version ever stored here.
// - the bank: cvProblems finds nothing against the bank as it is now. That is
//   about this bank at this moment. A bank edit, or a bank from a backup, can
//   break a stored version in place, and nothing rewrites it then. A version
//   from a backup is stored without this check: it is the user's own file
//   coming back, and the import says which ones to check first.
// So a stored version is never known to be sound: whoever shows or prints one
// asks cvProblems again, against the bank in force. And cvProblems itself
// never means "safe to print" (see core/cv.ts).
//
// Delete a person changes no version (the owner's choice, 2026-12-04): it
// holds ids, the bank's skill names and words only the user typed, as the bank
// and the notes do, and nothing copied from a lead or a post.

import { emptyBank, type Bank } from '@/core/bank';
import { CV_VERSION, cvProblems, readCv, writeCv, type CvVersion } from '@/core/cv';
import { addsNoProblem } from '@/core/cv-edit';
import type { AppData } from './data';
import type { ApplicationRecord, RecordChange } from './storage';
import type { WriteOutcome } from './tab-sync';

/**
 * What a record holds as its CV version:
 * - `none`: no version.
 * - `ok`: one this app reads, with the paths of the fields it doesn't know (kept, as in a file).
 * - `unreadable`: something is stored there that this app can't read as a version. It is left in the record as
 *   it is: never read in part, never written back by a read, never deleted. A screen says so.
 */
export type StoredCv = { kind: 'none' } | { kind: 'ok'; cv: CvVersion; unknown: string[] } | { kind: 'unreadable' };

/**
 * Reads a record's CV version by cv.json's own shape rules (readCv), as if it were its file: storage gives back
 * whatever was put there, and cvProblems and lineWords would throw on a value of another shape. The stored
 * value has no `version` of its own and is read as the current one; one that does carry a `version` is read by it.
 * The version given is a copy: the record is not changed.
 */
export function storedCv(record: Pick<ApplicationRecord, 'cv'>): StoredCv {
  const held = record.cv;
  if (held === undefined) return { kind: 'none' };
  // Anything else that is not a version fails readCv below: a list, an empty object, a text.
  if (typeof held !== 'object' || held === null) return { kind: 'unreadable' };
  let text: string;
  try {
    text = JSON.stringify({ version: CV_VERSION, ...held });
  } catch {
    return { kind: 'unreadable' };
  }
  const read = readCv(text);
  return read.kind === 'ok' ? { kind: 'ok', cv: read.cv, unknown: read.unknown } : { kind: 'unreadable' };
}

/**
 * Why a version can't be written as cv.json and read back, each naming the path of a field. Empty: it can.
 * "Read back" means readCv reads the file. What it reads is not compared with the version given.
 */
export function cvFormatProblems(cv: CvVersion): string[] {
  let text: string;
  try {
    text = writeCv(cv);
  } catch {
    return ['cv: can not be written as cv.json'];
  }
  const read = readCv(text);
  if (read.kind === 'ok') return [];
  return read.kind === 'invalid' ? read.problems : [`cv.version: ${read.version} is newer than this app reads`];
}

/** Whether a version may be saved now: `format` and `bank` are the two checks above, never mixed. */
export type CvCheck = { kind: 'ok' } | { kind: 'refused'; why: 'format' | 'bank'; problems: string[] };

/**
 * What the bank check asks of a version (E2b1, FRD D24):
 * - `full`: no problem at all against the bank (the button's save, Replace).
 * - `keep`: no problem `allow` didn't already have (an edit: `allow` is the version it was made from). So a
 *   version a bank change broke can be edited, and an edit may end a problem, never add one.
 * - `none`: no bank check (an Undo: it puts back what was stored one write earlier, which may hold problems the
 *   bank has made since). The format check still runs.
 */
export type BankRule = { kind: 'full' } | { kind: 'keep'; allow: CvVersion } | { kind: 'none' };

/**
 * Checks a version before it is saved, against the bank as it is now (none: an empty one), by `rule` (`full`
 * when none is given). Clearing (`null`) needs no check. The bank is looked at only for a version the format check
 * passed, and format problems are never allowed.
 */
export function cvCheck(bank: Bank | null | undefined, cv: CvVersion | null, rule: BankRule = { kind: 'full' }): CvCheck {
  if (cv === null) return { kind: 'ok' };
  const format = cvFormatProblems(cv);
  if (format.length > 0) return { kind: 'refused', why: 'format', problems: format };
  if (rule.kind === 'none') return { kind: 'ok' };
  const held = bank ?? emptyBank();
  if (rule.kind === 'keep' && addsNoProblem(rule.allow, cv, held)) return { kind: 'ok' };
  const against = cvProblems(cv, held);
  return against.length > 0 ? { kind: 'refused', why: 'bank', problems: against } : { kind: 'ok' };
}

/**
 * One read of one record's version: its `writtenAt` and the version it held then (`cv` null when it held none,
 * or one this app can't read). Made only by `readOf` in cv-edit-screen.ts, never put together from two values.
 */
export interface RecordRead {
  writtenAt: number;
  cv: CvVersion | null;
}

/**
 * Who saves, and so which bank check runs:
 * - `button`: the Save button and Replace. The full check.
 * - `edit`: an edit by hand, made from `read.cv`. Only the problems `read.cv` already had.
 * - `undo`: an Undo. No bank check.
 * Storage checks only `read.writtenAt`, never `read.cv`: that an edit was made from `read.cv`, and that an Undo
 * puts back the version stored one write earlier, is the caller's word. Only editToSave and undoToSave
 * (cv-edit-screen.ts) make what an edit or an Undo saves.
 */
export type SaveKind = 'button' | 'edit' | 'undo';

const ruleOf = (kind: SaveKind, read: RecordRead): BankRule => {
  if (kind === 'undo') return { kind: 'none' };
  if (kind === 'edit' && read.cv) return { kind: 'keep', allow: read.cv };
  return { kind: 'full' };
};

/** The record change that sets a version on one record, or clears it, over the copy read (its writtenAt then). */
export function cvChange(folder: string, readAt: number, cv: CvVersion | null): RecordChange {
  return { versions: [{ folder, readAt, cv }] };
}

/**
 * What saving a version came to:
 * - `saved`: written, and `writtenAt` is the record's new count.
 * - `stale`: nothing was written. The record changed or went since it was read, or another tab saved the data
 *   first. Read the application again.
 * - `newer`: nothing was written: the saved data is in a newer format, and this tab saves nothing more.
 * - `failed`: nothing was written: storage failed.
 * - `refused`: the record was not written: the version did not pass a check. When it fails only in the step
 *   that saves (the newest bank no longer takes it), that step still saves the data, unchanged.
 */
export type CvSaved =
  | { outcome: 'saved'; writtenAt: number }
  | { outcome: 'stale' | 'newer' | 'failed' }
  | { outcome: 'refused'; why: 'format' | 'bank'; problems: string[] };

/** A save's outcome as the caller of saveCv hears it. `memory` is a save with saving off. */
export function cvSaved(outcome: WriteOutcome | 'memory', readAt: number): CvSaved {
  if (outcome === 'saved' || outcome === 'memory') return { outcome: 'saved', writtenAt: readAt + 1 };
  // `dropped`: another tab saved first and its data was read in here, or, with saving off, the record held in
  // memory is not the copy read. Either way the caller reads again, as for a record that moved (`stale`).
  if (outcome === 'dropped') return { outcome: 'stale' };
  return { outcome };
}

/** What saveCvThrough needs from the app's state (state.tsx), so the whole save can be run without React. */
export interface CvSaveDeps {
  /** The bank in the newest data this tab holds. */
  bank: () => Bank | null | undefined;
  /**
   * Applies a change to the newest data and writes it, with the records `records` gives, in one transaction.
   * `records` is called after the change, so it can use what the change found.
   */
  commit: (change: (current: AppData) => AppData, records: () => RecordChange | undefined) => Promise<WriteOutcome | 'memory'>;
  /** Tells the other tabs that a record changed. */
  tell: () => void;
}

/**
 * Sets a version on an application's record, or clears it with null, over the copy read (`read.writtenAt`). The
 * version is checked before anything is saved, and again in the step that saves, against the bank as it is then,
 * by the rule `kind` gives (SaveKind): one that fails either time is refused, and the record is not written. The
 * data itself is not changed here; storage keeps its own list of the records that hold a version.
 */
export async function saveCvThrough(deps: CvSaveDeps, folder: string, read: RecordRead, cv: CvVersion | null, kind: SaveKind): Promise<CvSaved> {
  const readAt = read.writtenAt;
  const rule = ruleOf(kind, read);
  const early = cvCheck(deps.bank(), cv, rule);
  if (early.kind === 'refused') return { outcome: 'refused', why: early.why, problems: early.problems };
  const holder: { check: CvCheck } = { check: early };
  const outcome = await deps.commit(
    (current) => {
      holder.check = cvCheck(current.bank, cv, rule);
      return current;
    },
    () => (holder.check.kind === 'ok' ? cvChange(folder, readAt, cv) : undefined),
  );
  const late = holder.check;
  if (late.kind === 'refused') return { outcome: 'refused', why: late.why, problems: late.problems };
  // The data's revision moved, but nothing a screen shows did: an application open in another tab reads its
  // record again only when told. With saving off there is no other tab to tell.
  if (outcome === 'saved') deps.tell();
  return cvSaved(outcome, readAt);
}
