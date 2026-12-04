// Clearing the daily copies in a linked folder that still hold a person the user
// deleted (FR-9.5, FRD D24). Approved by the owner on 2026-11-30, with the exact
// list of what may go:
//
// - Only inside .get-me-hired/backups/, only in a folder isOurDayFolder accepts,
//   and only the copied files isDeletableCopy names, when they hold the person.
//   Never .complete, the profile.md, bank.json and cv.json copies, a directory, a file
//   the app didn't write, or anything outside backups/. Each file is removed on
//   its own, never with recursive: true.
// - The folder's own files are scanned too, never changed here: an old report is
//   never written over and a row a Save keeps as written stays, so the result
//   names what still holds the person.
// - A file that can't be read is left and named, never deleted unread. Between
//   the user's confirm and each removal, the day folder is checked again and the
//   file's bytes must still be the ones that were checked.
// - The name and addresses are only held by the caller, for this flow.

import { isApplicationFolder } from '@/core/applications';
import { checkFile, isDeletableCopy, isKeptCopy, BACKUP_DAY, type PersonToFind } from '@/core/person-in-files';
import { ZIP_LIMITS, type ZipFile } from '@/core/zip';
import { collectFolderFiles, type FolderHandle } from './folder';
import { sha256 } from './folder-sync';
import { BACKUP_FOLDER, isOurDayFolder, type WritableFolder } from './folder-write';

/** One copied file that holds the person: its day, its path inside the day folder, and the hash of the bytes checked. */
export interface CopyFound {
  day: string;
  path: string;
  hash: string;
}

export interface PersonScan {
  /** The folder's own files that hold the person: the app leaves them (old reports, rows kept as written). */
  live: string[];
  /** Copies that may be deleted, in day order then path order. */
  copies: CopyFound[];
  /** profile.md, bank.json and cv.json copies that hold the person: kept, the owner's choice. */
  kept: string[];
  /** Files that couldn't be checked: not UTF-8, not parseable as their kind, or too big. Never deleted. */
  unreadable: string[];
}

/** How deep a day folder is walked: day/, day/runs/, day/applications/<folder>/. */
const MAX_DEPTH = 3;

async function bytesOf(dir: FolderHandle, name: string): Promise<Uint8Array | 'too-big'> {
  const file = await (await dir.getFileHandle(name)).getFile();
  if (file.size > ZIP_LIMITS.entryBytes) return 'too-big';
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Every file in a day folder, by its path inside it, at most MAX_DEPTH deep and ZIP_LIMITS.entries in all. `cut`:
 * the folder held more, so some files were never looked at.
 */
async function filesIn(day: FolderHandle): Promise<{ files: { path: string; dir: FolderHandle; name: string }[]; cut: boolean }> {
  const out: { path: string; dir: FolderHandle; name: string }[] = [];
  let cut = false;
  const walk = async (dir: FolderHandle, prefix: string, depth: number) => {
    for await (const entry of dir.values()) {
      if (out.length >= ZIP_LIMITS.entries) {
        cut = true;
        return;
      }
      const path = `${prefix}${entry.name}`;
      if (entry.kind === 'file') out.push({ path, dir, name: entry.name });
      else if (depth < MAX_DEPTH) await walk(await dir.getDirectoryHandle(entry.name), `${path}/`, depth + 1);
    }
  };
  await walk(day, '', 1);
  return { files: out, cut };
}

/** An application copy only counts under a folder name the app makes. */
const underOurName = (path: string) => {
  const parts = path.split('/');
  return parts[0] !== 'applications' || parts.length !== 3 || isApplicationFolder(parts[1] ?? '');
};
const deletable = (path: string) => isDeletableCopy(path) && underOurName(path);
/** A copy that is read and named, never deleted: profile.md, bank.json, and an application's cv.json. */
const kept = (path: string) => isKeptCopy(path) && underOurName(path);

/** Looks for the person in the folder's own files and in every day folder of its backups. Changes nothing. */
export async function scanForPerson(folder: FolderHandle, person: PersonToFind): Promise<PersonScan | { problem: 'unreadable' }> {
  const scan: PersonScan = { live: [], copies: [], kept: [], unreadable: [] };
  const own = await collectFolderFiles(folder);
  if (!own.ok) return { problem: 'unreadable' };
  for (const file of own.files) {
    const check = checkFile(file.name, file.data, person);
    if (check === 'holds') scan.live.push(file.name);
    else if (check === 'unreadable') scan.unreadable.push(file.name);
  }

  let backups: FolderHandle;
  try {
    backups = await (await folder.getDirectoryHandle(BACKUP_FOLDER)).getDirectoryHandle('backups');
  } catch {
    return scan;
  }
  const days: string[] = [];
  for await (const entry of backups.values()) if (entry.kind === 'directory' && BACKUP_DAY.test(entry.name)) days.push(entry.name);
  for (const day of days.sort()) {
    if (!(await isOurDayFolder(backups, day))) continue;
    const { files, cut } = await filesIn(await backups.getDirectoryHandle(day));
    // A day folder too big to read whole is named as not checked, so no "none left" can cover what wasn't read.
    if (cut) scan.unreadable.push(`${day}/`);
    for (const { path, dir, name } of files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
      const copy = deletable(path);
      if (!copy && !kept(path)) continue;
      const bytes = await bytesOf(dir, name).catch(() => null);
      const check = bytes === null || bytes === 'too-big' ? 'unreadable' : checkFile(path, bytes, person);
      if (check === 'unreadable') scan.unreadable.push(`${day}/${path}`);
      else if (check === 'holds' && copy && bytes instanceof Uint8Array) scan.copies.push({ day, path, hash: await sha256(bytes) });
      else if (check === 'holds') scan.kept.push(`${day}/${path}`);
    }
  }
  return scan;
}

export interface ClearResult {
  deleted: string[];
  /** Left because the day folder or the file changed since the check, or the file wasn't in it any more. */
  changed: string[];
  /** Left because the folder refused the removal. */
  failed: string[];
}

/**
 * Deletes the copies the user confirmed, one file at a time (removeEntry on its own directory, never recursive).
 * Before each: the day folder still passes isOurDayFolder, the path is still one isDeletableCopy allows, and the
 * bytes still hash to what was checked. Anything else is left and named.
 */
export async function clearCopies(folder: WritableFolder, confirmed: readonly CopyFound[]): Promise<ClearResult> {
  const result: ClearResult = { deleted: [], changed: [], failed: [] };
  let backups: WritableFolder;
  try {
    backups = await (await folder.getDirectoryHandle(BACKUP_FOLDER)).getDirectoryHandle('backups');
  } catch {
    result.changed.push(...confirmed.map((copy) => `${copy.day}/${copy.path}`));
    return result;
  }
  for (const copy of confirmed) {
    const where = `${copy.day}/${copy.path}`;
    try {
      if (!deletable(copy.path) || !(await isOurDayFolder(backups, copy.day))) {
        result.changed.push(where);
        continue;
      }
      const parts = copy.path.split('/');
      const name = parts.pop() ?? '';
      let dir = await backups.getDirectoryHandle(copy.day);
      for (const part of parts) dir = await dir.getDirectoryHandle(part);
      const bytes = await bytesOf(dir, name);
      if (bytes === 'too-big' || (await sha256(bytes)) !== copy.hash) {
        result.changed.push(where);
        continue;
      }
      try {
        await dir.removeEntry(name);
        result.deleted.push(where);
      } catch {
        result.failed.push(where);
      }
    } catch {
      result.changed.push(where);
    }
  }
  return result;
}

/**
 * The files this browser would write to the folder (backupFiles of what is saved) that hold the person. After the
 * flow's own Save, a report the folder held that this browser never read has come in whole, naming them, and the
 * app writes it to the folder again on each Save: the result says so apart from the folder's own files.
 */
export function heldByThisBrowser(files: readonly ZipFile[], person: PersonToFind): string[] {
  return files.filter((file) => checkFile(file.name, file.data, person) === 'holds').map((file) => file.name);
}
