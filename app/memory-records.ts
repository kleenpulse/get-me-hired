// Application records held in memory, for a session the browser won't let the
// app store anything in ("Continue without saving"). The rows live in memory in
// AppData, so their files live beside them, by the same rules as storage.ts:
// a new record's folder must be free, and `writtenAt` counts each write. They
// go when the tab closes, as the rows do (FRD D24).

import type { ApplicationRecord, RecordChange, RecordEdit, RecordPatch } from './storage';

/**
 * Applies the change to the records, or returns false and changes nothing when a
 * new record's folder is taken, or named twice in the change, as storage refuses;
 * or when a record a CV version is set on or cleared from is not the copy read, or
 * is removed or written over by the same change.
 *
 * Nothing here keeps the data's `cvFolders`, as storage does: this takes no
 * data, and data that is never stored is never stamped.
 */
export function applyInMemory(records: Map<string, ApplicationRecord>, change: RecordChange): boolean {
  const created = (change.create ?? []).map(({ folder }) => folder);
  if (created.some((folder) => records.has(folder)) || new Set(created).size !== created.length) return false;
  if ((change.replace ?? []).some(({ folder, writtenAt }) => writtenAt !== undefined && records.get(folder)?.writtenAt !== writtenAt)) return false;
  const moved = new Set([...(change.replace ?? []).map(({ folder }) => folder), ...(change.remove ?? [])]);
  if ((change.versions ?? []).some(({ folder, readAt }) => moved.has(folder) || records.get(folder)?.writtenAt !== readAt)) return false;
  for (const { folder, posting, brief, cv } of change.create ?? []) records.set(folder, { folder, posting, ...(brief ? { brief } : {}), ...(cv ? { cv } : {}), writtenAt: 1 });
  for (const { folder, posting, brief, cv: theirs } of change.replace ?? []) {
    const held = records.get(folder);
    // A backup's own CV version takes the place of the one held; with none, the one held stays, as in storage.ts.
    const cv = theirs ? { cv: theirs } : held && held.cv !== undefined ? { cv: held.cv } : {};
    records.set(folder, { folder, posting, ...(brief ? { brief } : {}), ...cv, writtenAt: (held?.writtenAt ?? 0) + 1 });
  }
  for (const folder of change.remove ?? []) records.delete(folder);
  for (const { folder, cv } of change.versions ?? []) {
    const held = records.get(folder);
    if (!held) continue;
    const { cv: _held, ...rest } = held;
    records.set(folder, { ...rest, ...(cv ? { cv } : {}), writtenAt: held.writtenAt + 1 });
  }
  if (change.each) {
    for (const record of [...records.values()]) {
      const patch = change.each(record);
      if (!patch) continue;
      // Only `versions` changes a CV version, as in storage.ts.
      const { cv: _never, ...allowed } = patch as RecordPatch & { cv?: unknown };
      records.set(record.folder, { ...record, ...allowed, writtenAt: record.writtenAt + 1 });
    }
  }
  return true;
}

/** Record edits on their own, by the same rule as storage: each must still be the copy read, or nothing changes. */
export function editInMemory(records: Map<string, ApplicationRecord>, edits: readonly RecordEdit[]): boolean {
  if (edits.some((edit) => records.get(edit.folder)?.writtenAt !== edit.readAt)) return false;
  for (const edit of edits) {
    const record = records.get(edit.folder);
    if (record) records.set(edit.folder, { ...record, brief: edit.brief, writtenAt: record.writtenAt + 1 });
  }
  return true;
}
