// Removing an application (FR-19.8, FRD D24): plain code with no React and no
// storage, so every case can be tested.
//
// Remove deletes the application from this browser: its row, and with the last
// row on a folder name its record (the post, the brief and a saved CV) and its
// notes. The folder name then goes on a list, `removedApplications`, so a
// backup or the linked folder never brings the application back. Nothing here
// touches a file: the linked folder's own files stay as they are.
//
// The three cases, by what else this browser holds:
// - "listed": the only row on a folder name the app made. The row and the
//   record go, and the name joins the list.
// - "unlisted": the only row on a folder name the app did not make. Such a name
//   has no record and can't be listed, so only the row goes, and a file that
//   still holds the row may bring it back.
// - "shared": other rows here name the same folder. Only this row goes; the
//   record, a saved CV in it included, stays with the rows left, and the name
//   is not listed.
//
// The rule both lists keep: they share no name, and neither names a folder a
// row here has. A record's folder is covered by the callers: a record is
// deleted in the same save that lists its name, and bringing files in leaves
// out every record under a listed name.

import { isApplicationFolder, writeApplicationsCsv } from '@/core/applications';
import type { AppApplication, AppData } from './data';
import { strings } from './strings';

/** The application to remove, as the screen shows it: its place in the list and the entry there. */
export interface RemoveTarget {
  index: number;
  application: Pick<AppApplication, 'row' | 'extraFields'>;
}

export type RemoveCase = 'listed' | 'unlisted' | 'shared';

const rowBytes = (application: Pick<AppApplication, 'row' | 'extraFields'>) => writeApplicationsCsv([application]);
const sorted = (names: Iterable<string>) => [...new Set(names)].sort();

/** A list of names as the data keeps it: the key is there only when the list holds a name. */
function withLists(data: AppData, removed: readonly string[], allowed: readonly string[]): AppData {
  const { removedApplications: _removed, allowedAgain: _allowed, ...rest } = data;
  return { ...rest, ...(removed.length > 0 ? { removedApplications: sorted(removed) } : {}), ...(allowed.length > 0 ? { allowedAgain: sorted(allowed) } : {}) };
}

/**
 * Which case a removal is, from the applications held now, or null when the entry at that place is no longer
 * the one shown: another tab changed, moved or removed it, so nothing may be removed on the old screen's word.
 */
export function removeCase(applications: readonly AppApplication[], target: RemoveTarget): RemoveCase | null {
  const held = applications[target.index];
  if (!held || rowBytes(held) !== rowBytes(target.application)) return null;
  const folder = held.row.folder;
  if (applications.some((other, at) => at !== target.index && other.row.folder === folder)) return 'shared';
  return isApplicationFolder(folder) ? 'listed' : 'unlisted';
}

/**
 * The confirm's sentence for a removal, from the applications held now, or null when the entry is no longer the
 * one shown. It says what goes, what stays, and whether a file can bring the application back. `linked` is
 * whether a folder is linked: then it names the folder's files, which are never changed.
 */
export function removeSentence(applications: readonly AppApplication[], target: RemoveTarget, linked: boolean): string | null {
  const kind = removeCase(applications, target);
  const held = applications[target.index];
  if (kind === null || !held) return null;
  const words = strings.applications.remove;
  const notes = Boolean(held.notes);
  if (kind === 'shared') return words.shared(notes);
  if (kind === 'unlisted') return words.unlisted;
  return linked ? words.listedLinked(held.row.folder, notes) : words.listed(held.row.folder);
}

export interface Removal {
  data: AppData;
  kind: RemoveCase;
  /** The records to delete in the same save: the folder, for the last row on a name the app made. */
  records: string[];
  /** The entry taken out and its place, so a save that failed can put it back (putBack). */
  index: number;
  entry: AppApplication;
}

/**
 * The data with the application removed, or null when the entry at that place is no longer the one shown.
 * The data passed in is not changed.
 */
export function removeFrom(data: AppData, target: RemoveTarget): Removal | null {
  const applications = data.applications ?? [];
  const kind = removeCase(applications, target);
  const held = applications[target.index];
  if (kind === null || !held) return null;
  const left = applications.filter((_, at) => at !== target.index);
  if (kind !== 'listed') return { data: { ...data, applications: left }, kind, records: [], index: target.index, entry: held };
  const folder = held.row.folder;
  const removed = [...(data.removedApplications ?? []), folder];
  const allowed = (data.allowedAgain ?? []).filter((name) => name !== folder);
  return { data: withLists({ ...data, applications: left }, removed, allowed), kind, records: [folder], index: target.index, entry: held };
}

/** What a removal did: done, or nothing, because the sentence changed (ask again with it) or the entry is gone. */
export type SaidRemoval = { kind: 'ok'; removal: Removal } | { kind: 'changed'; sentence: string } | { kind: 'gone' };

/**
 * Removes the application only while the confirm sentence the user said yes to, `shown`, is still the one for
 * this data: the sentence and the removal come from the same data in one step, so never more goes than was
 * said yes to. Another tab can add or remove a row on the folder between the ask and the yes, which changes
 * the case and so the sentence. A changed sentence removes nothing and is given back, to ask again with.
 */
export function removeIfSaid(data: AppData, target: RemoveTarget, linked: boolean, shown: string): SaidRemoval {
  const sentence = removeSentence(data.applications ?? [], target, linked);
  if (sentence === null) return { kind: 'gone' };
  if (sentence !== shown) return { kind: 'changed', sentence };
  const removal = removeFrom(data, target);
  return removal ? { kind: 'ok', removal } : { kind: 'gone' };
}

/**
 * The data with a removal taken back, for a save that failed: storage still holds the row and its record, so
 * the screen must too. The entry goes back at its place, and its name leaves the list. Nothing changes when a
 * row with that folder is here again already.
 */
export function putBack(data: AppData, removal: Pick<Removal, 'kind' | 'index' | 'entry'>): AppData {
  const applications = data.applications ?? [];
  const folder = removal.entry.row.folder;
  if (removal.kind !== 'shared' && applications.some((known) => known.row.folder === folder)) return data;
  const at = Math.min(removal.index, applications.length);
  const back = { ...data, applications: [...applications.slice(0, at), removal.entry, ...applications.slice(at)] };
  if (removal.kind !== 'listed') return back;
  return withLists(
    back,
    (data.removedApplications ?? []).filter((name) => name !== folder),
    data.allowedAgain ?? [],
  );
}

/**
 * The data with a name taken off the list of removed applications, so a file can bring that application back
 * (FR-19.8). The name moves to `allowedAgain`: a file's own list then can't put it back on the list here. The
 * same data when the name is not on the list.
 */
export function allowAgainIn(data: AppData, folder: string): AppData {
  const removed = data.removedApplications ?? [];
  if (!removed.includes(folder)) return data;
  return withLists(
    data,
    removed.filter((name) => name !== folder),
    [...(data.allowedAgain ?? []), folder],
  );
}

/** The folder names no new application may take: both lists, since a file may still hold an application under either. */
export function reservedFolders(data: Pick<AppData, 'removedApplications' | 'allowedAgain'>): string[] {
  return [...(data.removedApplications ?? []), ...(data.allowedAgain ?? [])];
}

/**
 * The two lists after files were brought in (mergeBackup): `removed` is the list in force, and a name leaves
 * `allowedAgain` once a row or a record under it is held here, since it is back. A name a row or a record
 * holds is never left on the removed list.
 */
export function settledLists(data: AppData, removed: Iterable<string>, heldFolders: ReadonlySet<string>): AppData {
  const stillRemoved = sorted(removed).filter((name) => !heldFolders.has(name));
  const allowed = (data.allowedAgain ?? []).filter((name) => !heldFolders.has(name) && !stillRemoved.includes(name));
  return withLists(data, stillRemoved, allowed);
}
