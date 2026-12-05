// Editing a saved CV by hand on the Saved CV card (FR-14.11, FR-16.3, FR-16.5, FRD D24): the plain parts, with no
// React and no storage, so every case can be tested.
//
// - readOf is the one maker of a RecordRead: a record's writtenAt and the version it held then.
// - editToSave is the one maker of what an edit saves, and undoToSave of what an Undo saves. The card passes
//   'edit' and 'undo' to saveCv only with what these two return: storage checks only the read's writtenAt, so
//   what an edit was made from, and what an Undo puts back, is these functions' word (cv-store.ts, SaveKind).
// - offers says which controls a version allows, by a dry run of each edit itself, so no button offers what the
//   save would refuse. Its "before" keys are worked out once per version (core/cv-edit.ts keeps them).
// - editSentence gives every refusal and every save that wrote nothing its sentence.

import type { Bank } from '@/core/bank';
import type { Brief } from '@/core/brief';
import { holdsUnknown, type CvLine, type CvVersion } from '@/core/cv';
import {
  hideLine,
  moveLine,
  moveProject,
  oneLineOnly,
  putOn,
  showFact,
  swapLine,
  takeOff,
  type CvEditProblem,
  type EditCv,
  type EntryAt,
  type LineAt,
  type Way,
} from '@/core/cv-edit';
import { storedCv, type CvSaved, type RecordRead } from './cv-store';
import type { ApplicationRecord } from './storage';
import { strings } from './strings';

type BriefPart = Pick<Brief, 'requirements' | 'evidence'>;

/** One read of a record: its writtenAt and the version it held then (null: none, or one this app can't read). */
export function readOf(record: Pick<ApplicationRecord, 'cv' | 'writtenAt'>): RecordRead {
  const stored = storedCv(record);
  return { writtenAt: record.writtenAt, cv: stored.kind === 'ok' ? stored.cv : null };
}

/** One edit the card offers in E2b1, with what it is addressed by. */
export type CvEdit =
  | { edit: 'hideLine'; at: LineAt }
  | { edit: 'moveLine'; at: LineAt; way: Way }
  | { edit: 'swapLine'; at: LineAt; factId: string }
  | { edit: 'showFact'; factId: string }
  | { edit: 'oneLineOnly'; at: EntryAt }
  | { edit: 'takeOff'; at: EntryAt }
  | { edit: 'putOn'; roleId: string }
  | { edit: 'moveProject'; at: EntryAt; way: Way };

/** Runs one edit on a version, against a bank. */
export function runEdit(cv: CvVersion, bank: Bank, brief: BriefPart | undefined, edit: CvEdit): EditCv {
  switch (edit.edit) {
    case 'hideLine':
      return hideLine(cv, bank, edit.at);
    case 'moveLine':
      return moveLine(cv, bank, edit.at, edit.way);
    case 'swapLine':
      return swapLine(cv, bank, edit.at, edit.factId, brief);
    case 'showFact':
      return showFact(cv, bank, edit.factId, brief);
    case 'oneLineOnly':
      return oneLineOnly(cv, bank, edit.at);
    case 'takeOff':
      return takeOff(cv, bank, edit.at);
    case 'putOn':
      return putOn(cv, bank, edit.roleId);
    case 'moveProject':
      return moveProject(cv, bank, edit.at, edit.way);
  }
}

export type ToSave = { kind: 'ok'; cv: CvVersion; before: CvVersion } | { kind: 'refused'; code: CvEditProblem };

/**
 * What an edit saves: the edit run on the version the read holds, against the bank given, with `bankVersionAt`
 * set to the click's time (`at`, the owner's choice of 2026-12-05). `before` is the read's own version, kept for
 * Undo. A read with no version this app can read gives no edit at all.
 */
export function editToSave(read: RecordRead, bank: Bank | null | undefined, brief: BriefPart | undefined, edit: CvEdit, at: string): ToSave {
  if (!read.cv || !bank) return { kind: 'refused', code: 'moved' };
  const result = runEdit(read.cv, bank, brief, edit);
  if (result.kind === 'invalid') return { kind: 'refused', code: result.code };
  return { kind: 'ok', cv: { ...result.cv, bankVersionAt: at }, before: read.cv };
}

/** What a saved edit leaves for Undo: the folder, the version it was made from, and the writtenAt its save returned. */
export interface UndoTicket {
  folder: string;
  before: CvVersion;
  madeAt: number;
}

/**
 * What an Undo saves: `before`, over a read of the record, only while the record is still at the edit's own
 * write. Every record write moves writtenAt, so a record still at `madeAt` holds what the edit saved. Else null:
 * the CV changed since.
 */
export function undoToSave(ticket: UndoTicket, record: Pick<ApplicationRecord, 'cv' | 'writtenAt' | 'folder'>): { read: RecordRead; cv: CvVersion } | null {
  if (record.folder !== ticket.folder || record.writtenAt !== ticket.madeAt) return null;
  return { read: readOf(record), cv: ticket.before };
}

/** Why a part can't be taken off or changed here: its own words, by their kind, or fields this app doesn't know. */
export type Kept = 'typed' | 'reworded' | 'unknown';

const keptLine = (line: CvLine): Kept | null => (line.writtenByUser === true ? 'typed' : line.text !== undefined ? 'reworded' : holdsUnknown(line, 'line') ? 'unknown' : null);

/** A fact the bank holds for one role or project, by its words. */
export interface FactChoice {
  factId: string;
  text: string;
}

/** What a line allows. */
export interface LineOffers {
  up: boolean;
  down: boolean;
  /** True, or why it can't be hidden. */
  hide: true | Kept | false;
  /** The facts it can be swapped for. */
  swap: FactChoice[];
  /** Set when the line can't be hidden or swapped: why. */
  kept: Kept | null;
}

/** What a role or project allows. */
export interface EntryOffers {
  up: boolean;
  down: boolean;
  oneLine: true | Kept | false;
  takeOff: true | Kept | false;
  /** The entry's facts the CV doesn't hold that can be shown. */
  show: FactChoice[];
}

export interface Offers {
  /** By lineKey. */
  lines: Map<string, LineOffers>;
  /** By entryKey. */
  entries: Map<string, EntryOffers>;
  /** The bank's roles the CV doesn't hold that can be put on, with their words. */
  rolesOff: { roleId: string; employer: string; title: string }[];
  /** The bank's projects the CV doesn't hold, with the facts of each that can be shown. */
  projectsOff: { projectId: string; name: string; show: FactChoice[] }[];
}

export const entryKey = (at: Pick<EntryAt, 'entry' | 'index' | 'id'>) => `${at.entry}/${at.index}/${at.id}`;
export const lineKey = (at: LineAt) => `${entryKey(at)}/${at.line}`;

/** Whether an edit is allowed, or which kept reason stops it. Other refusals: not offered. */
const tri = (result: EditCv, kept: Kept | null): true | Kept | false => (result.kind === 'ok' ? true : kept && (result.code === 'own-words' || result.code === 'unknown-fields') ? kept : false);

/**
 * The controls a version allows against a bank, each found by running its edit (no brief: `backs` is in no
 * problem, so the refusals are the save's). Lines a role shown as one line holds, and lines that can't be shown,
 * are offered only what their own edits allow.
 */
export function offers(cv: CvVersion, bank: Bank): Offers {
  const facts = bank.facts.filter((fact) => !fact.flags.notForCv);
  const onCv = new Set([...cv.roles, ...cv.projects].flatMap((entry) => entry.facts.flatMap((line) => line.factIds)));
  const choicesFor = (id: string): FactChoice[] => facts.filter((fact) => fact.parent === id && !onCv.has(fact.id)).map((fact) => ({ factId: fact.id, text: fact.text }));
  const showable = (id: string) => choicesFor(id).filter((choice) => showFact(cv, bank, choice.factId, undefined).kind === 'ok');

  const lines = new Map<string, LineOffers>();
  const entries = new Map<string, EntryOffers>();
  const walk = (entry: 'role' | 'project', list: readonly { id: string; facts: CvLine[] }[]) =>
    list.forEach((held, index) => {
      const where: EntryAt = { entry, index, id: held.id };
      // An entry's kept reason follows the refusal's own code: its own wording (by the first such line's kind) is
      // asked before unknown data, as the edits ask it.
      const wording = held.facts.map(keptLine).find((kept) => kept === 'typed' || kept === 'reworded') ?? null;
      const keptBy = (result: EditCv) => tri(result, result.kind === 'invalid' && result.code === 'own-words' ? wording : 'unknown');
      const candidates = choicesFor(held.id);
      held.facts.forEach((line, at) => {
        const address: LineAt = { ...where, line: at, factIds: [...line.factIds] };
        const kept = keptLine(line);
        const hide = tri(hideLine(cv, bank, address), kept);
        lines.set(lineKey(address), {
          up: moveLine(cv, bank, address, 'up').kind === 'ok',
          down: moveLine(cv, bank, address, 'down').kind === 'ok',
          hide,
          swap: kept ? [] : candidates.filter((choice) => swapLine(cv, bank, address, choice.factId, undefined).kind === 'ok'),
          // A line holding its own wording or unknown data is never hidden, so `kept` is set only when Hide isn't offered.
          kept,
        });
      });
      entries.set(entryKey(where), {
        // moveProject refuses a role (roles never move by hand).
        up: moveProject(cv, bank, where, 'up').kind === 'ok',
        down: moveProject(cv, bank, where, 'down').kind === 'ok',
        oneLine: entry === 'role' ? keptBy(oneLineOnly(cv, bank, where)) : false,
        takeOff: keptBy(takeOff(cv, bank, where)),
        show: showable(held.id),
      });
    });
  walk('role', cv.roles);
  walk('project', cv.projects);

  const projectIds = new Set(cv.projects.map((project) => project.id));
  return {
    lines,
    entries,
    // putOn refuses a role on the CV already, so it alone decides the list.
    rolesOff: bank.roles.filter((role) => putOn(cv, bank, role.id).kind === 'ok').map((role) => ({ roleId: role.id, employer: role.employer, title: role.title })),
    projectsOff: bank.projects
      .filter((project) => !projectIds.has(project.id))
      .map((project) => ({ projectId: project.id, name: project.name, show: showable(project.id) }))
      .filter((project) => project.show.length > 0),
  };
}

/** Every way an edit can end without a save. */
export type EditOutcome = CvEditProblem | Exclude<CvSaved['outcome'], 'saved' | 'refused'> | 'refusedBank' | 'refusedFormat';

/** What a saved CV's save that wrote nothing came to, as an EditOutcome. */
export const outcomeOfSave = (result: Exclude<CvSaved, { outcome: 'saved' }>): EditOutcome =>
  result.outcome === 'refused' ? (result.why === 'bank' ? 'refusedBank' : 'refusedFormat') : result.outcome;

const e = strings.applications.savedCv.edit;
const s = strings.applications.savedCv;

/** The sentence for every way an edit ends without a save (FIX 1 on E2b1's plan): a total table, tested. */
export function editSentence(outcome: EditOutcome): string {
  switch (outcome) {
    case 'moved':
    case 'edge':
    case 'how-i-work':
    case 'not-a-name':
      return s.changed;
    case 'own-words':
      return e.refused.ownWords;
    case 'unknown-fields':
      return e.refused.unknownFields;
    case 'adds-problem':
    case 'refusedBank':
      return e.refused.addsProblem;
    case 'not-in-bank':
      return e.refused.notInBank;
    case 'not-for-cv':
      return e.refused.notForCv;
    case 'on-cv':
      return e.refused.onCv;
    case 'other-entry':
      return e.refused.otherEntry;
    case 'not-usable':
      return e.refused.notUsable;
    case 'empty':
      return e.refused.empty;
    case 'stale':
      return s.stale;
    case 'newer':
      return s.newer;
    case 'failed':
      return s.failed;
    case 'refusedFormat':
      return e.refused.format;
  }
}

/** What the card says after a saved edit. */
export function doneSentence(edit: CvEdit['edit']): string {
  return e.done[edit];
}
