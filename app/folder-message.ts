// The words after a Save to the linked folder (FR-9.3, FRD D24), and after a
// backup or the folder is brought in, apart from the screen so their cases can
// be tested: nothing to do, nothing written but copies left, files written, and
// what the app changed in the user's own judgement while bringing files in.

import type { ApplicationsMerge, MergeSummary } from './backup';
import { strings } from './strings';

const f = strings.data.folder;
const b = strings.data.backup;

export interface SaveOutcome {
  wrote: number;
  backedUp: boolean;
  keptAsWritten: number;
  blockedRows: number;
  heldPeople: number;
  /** Copies a save added to today's backup of files it wrote over (folder-write.ts). */
  copied: number;
  /** CV copies left as they were (folder-write.ts). */
  cvLeft: number;
  /** Stored CV versions the save didn't write: this browser holds them in a form the app can't read (folder-write.ts). */
  cvNotWritten: number;
  /** Leads from the folder added here. */
  added: number;
}

/**
 * "Nothing was changed" only when nothing was written, nothing was left and
 * nothing was kept back: a copy left in place is a case the user must hear
 * about, since it may still hold a person deleted here, and so is a CV this
 * browser holds that the save didn't write.
 */
export function folderSaveMessage(outcome: SaveOutcome, today: string): string {
  const left = outcome.cvLeft > 0 ? f.cvLeft(outcome.cvLeft) : '';
  const notSaved = outcome.cvNotWritten > 0 ? f.cvsNotSaved(outcome.cvNotWritten) : '';
  if (outcome.wrote === 0) return left || notSaved ? [f.nothingWritten, left, notSaved].filter(Boolean).join(' ') : f.nothingToSave;
  const backup = outcome.backedUp ? { day: today, kind: 'first' as const } : outcome.copied > 0 ? { day: today, kind: 'written-over' as const } : null;
  return [f.saved(outcome.wrote, backup, outcome.keptAsWritten, outcome.blockedRows, outcome.added, outcome.heldPeople), left, notSaved].filter(Boolean).join(' ');
}

/** Whether bringing files in changed what the user had judged: the message is then a "check first" one. */
export function judgedChanged(summary: Pick<MergeSummary, 'applications'>): boolean {
  return summary.applications.reset + summary.applications.marked > 0;
}

/** Whether the message after bringing files in is a "check first" one: the user's judgement changed, report files were left out, or a CV that came in is to be checked. */
export function checkFirst(summary: Pick<MergeSummary, 'applications' | 'reportsKeptAway'>): boolean {
  return judgedChanged(summary) || summary.reportsKeptAway.length > 0 || summary.applications.versionsToCheck > 0;
}

/** The sentences on CV versions a backup brought (FRD D24): those brought in, the user's own written over, those to check, those left out as newer. */
export function versionsMessage(applications: Pick<ApplicationsMerge, 'versions' | 'versionsReplaced' | 'versionsToCheck' | 'versionsNewer'>): string {
  return [
    applications.versions > 0 ? b.cvsDone(applications.versions) : '',
    applications.versionsReplaced > 0 ? b.cvsReplaced(applications.versionsReplaced) : '',
    applications.versionsToCheck > 0 ? b.cvsToCheck(applications.versionsToCheck) : '',
    applications.versionsNewer > 0 ? b.cvsNewer(applications.versionsNewer) : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * The sentence on applications left out because their name is on the list of removed applications (FR-19.8),
 * by name. It is said after a backup or a folder Read, as a plain message: it asks for no check, so it is no
 * "check first" one (the owner's choice, 2026-12-03). A folder Save does not repeat it at every Save: the list
 * in Applications is the standing record.
 */
function removedLeftOutMessage(applications: Pick<ApplicationsMerge, 'removedLeftOut'>): string {
  return applications.removedLeftOut.length > 0 ? b.removedLeftOut(applications.removedLeftOut) : '';
}

/** The sentence on report files left out because a deleted report here keeps their name, whenever there are any. */
function keptAwayMessage(summary: Pick<MergeSummary, 'reportsKeptAway'>): string {
  return summary.reportsKeptAway.length > 0 ? b.keptAway(summary.reportsKeptAway) : '';
}

/** The sentence on strengths set back and quotes marked, whenever either count is above 0: the user is always told. */
export function judgedChangedMessage(applications: Pick<ApplicationsMerge, 'reset' | 'marked'>): string {
  return b.judgedChanged(applications.reset, applications.marked);
}

/** The sentence on notes that came in for applications already here, whenever there are any (FR-19.7). */
function notesTakenMessage(applications: Pick<ApplicationsMerge, 'notesTaken'>): string {
  return applications.notesTaken > 0 ? b.notesTaken(applications.notesTaken) : '';
}

/** The words after a backup, or a folder Read, is brought in. */
export function importMessage(summary: MergeSummary): string {
  return [
    b.done(summary.added, summary.alreadyHere, summary.runsAdded),
    keptAwayMessage(summary),
    b.profileDone[summary.profile],
    b.bankDone[summary.bank],
    b.applicationsDone(summary.applications),
    versionsMessage(summary.applications),
    removedLeftOutMessage(summary.applications),
    notesTakenMessage(summary.applications),
    judgedChangedMessage(summary.applications),
    summary.needsReview > 0 ? b.reviewDone(summary.needsReview) : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * The words after a Save to the folder, with what bringing the folder in changed here, when it did.
 *
 * Of the CV versions the folder brought in, a Save says only the ones to check first, in the folder's own words:
 * it says nothing of applications that came in, so nothing of the versions that came with them, and a cv.json
 * from a newer app is already among the copies left as they are. versionsMessage is a backup's, and a Read's.
 */
export function folderSaveWithMerge(outcome: SaveOutcome, today: string, merged: Pick<MergeSummary, 'applications' | 'reportsKeptAway'> | null): string {
  return [
    folderSaveMessage(outcome, today),
    merged ? keptAwayMessage(merged) : '',
    merged ? notesTakenMessage(merged.applications) : '',
    merged ? judgedChangedMessage(merged.applications) : '',
    merged && merged.applications.versionsToCheck > 0 ? f.cvsToCheck(merged.applications.versionsToCheck) : '',
  ]
    .filter(Boolean)
    .join(' ');
}
