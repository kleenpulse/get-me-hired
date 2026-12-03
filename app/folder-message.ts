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
  /** Leads from the folder added here. */
  added: number;
}

/**
 * "Nothing was changed" only when nothing was written and nothing was left: a
 * copy left in place is the one case the user must hear about, since it may
 * still hold a person deleted here.
 */
export function folderSaveMessage(outcome: SaveOutcome, today: string): string {
  const left = outcome.cvLeft > 0 ? f.cvLeft(outcome.cvLeft) : '';
  if (outcome.wrote === 0) return outcome.cvLeft === 0 ? f.nothingToSave : [f.nothingWritten, left].join(' ');
  const backup = outcome.backedUp ? { day: today, kind: 'first' as const } : outcome.copied > 0 ? { day: today, kind: 'written-over' as const } : null;
  return [f.saved(outcome.wrote, backup, outcome.keptAsWritten, outcome.blockedRows, outcome.added, outcome.heldPeople), left].filter(Boolean).join(' ');
}

/** Whether bringing files in changed what the user had judged: the message is then a "check first" one. */
export function judgedChanged(summary: Pick<MergeSummary, 'applications'>): boolean {
  return summary.applications.reset + summary.applications.marked > 0;
}

/** Whether the message after bringing files in is a "check first" one: the user's judgement changed, or report files were left out. */
export function checkFirst(summary: Pick<MergeSummary, 'applications' | 'reportsKeptAway'>): boolean {
  return judgedChanged(summary) || summary.reportsKeptAway.length > 0;
}

/**
 * Whether the message after a backup or a folder Read is a "check first" one: as checkFirst, or an application
 * was left out because its name is on the list of removed applications (FR-19.8). The names are matched by
 * folder name only, so the user is asked to check. A folder Save does not repeat this at every Save: the list
 * in Applications is the standing record.
 */
export function importCheckFirst(summary: Pick<MergeSummary, 'applications' | 'reportsKeptAway'>): boolean {
  return checkFirst(summary) || summary.applications.removedLeftOut.length > 0;
}

/** The sentence on applications left out because their name is on the list of removed applications, by name. */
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
    removedLeftOutMessage(summary.applications),
    notesTakenMessage(summary.applications),
    judgedChangedMessage(summary.applications),
    summary.needsReview > 0 ? b.reviewDone(summary.needsReview) : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The words after a Save to the folder, with what bringing the folder in changed here, when it did. */
export function folderSaveWithMerge(outcome: SaveOutcome, today: string, merged: Pick<MergeSummary, 'applications' | 'reportsKeptAway'> | null): string {
  return [folderSaveMessage(outcome, today), merged ? keptAwayMessage(merged) : '', merged ? notesTakenMessage(merged.applications) : '', merged ? judgedChangedMessage(merged.applications) : '']
    .filter(Boolean)
    .join(' ');
}
