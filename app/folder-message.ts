// The words after a Save to the linked folder (FR-9.3, FRD D24), apart from the
// screen so the three cases can be tested: nothing to do, nothing written but
// copies left, and files written.

import { strings } from './strings';

const f = strings.data.folder;

export interface SaveOutcome {
  wrote: number;
  backedUp: boolean;
  keptAsWritten: number;
  blockedRows: number;
  heldPeople: number;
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
  return [f.saved(outcome.wrote, outcome.backedUp ? today : null, outcome.keptAsWritten, outcome.blockedRows, outcome.added, outcome.heldPeople), left].filter(Boolean).join(' ');
}
