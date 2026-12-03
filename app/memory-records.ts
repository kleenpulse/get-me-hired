// Application records held in memory, for a session the browser won't let the
// app store anything in ("Continue without saving"). The rows live in memory in
// AppData, so their files live beside them, by the same rules as storage.ts:
// a new record's folder must be free, and `writtenAt` counts each write. They
// go when the tab closes, as the rows do (FRD D24).

import type { ApplicationRecord, RecordChange, RecordEdit } from './storage';

/**
 * Applies the change to the records, or returns false and changes nothing when a
 * new record's folder is taken, or named twice in the change, as storage refuses.
 */
export function applyInMemory(records: Map<string, ApplicationRecord>, change: RecordChange): boolean {
  const created = (change.create ?? []).map(({ folder }) => folder);
  if (created.some((folder) => records.has(folder)) || new Set(created).size !== created.length) return false;
  if ((change.replace ?? []).some(({ folder, writtenAt }) => writtenAt !== undefined && records.get(folder)?.writtenAt !== writtenAt)) return false;
  for (const { folder, posting, brief } of change.create ?? []) records.set(folder, { folder, posting, ...(brief ? { brief } : {}), writtenAt: 1 });
  for (const { folder, posting, brief } of change.replace ?? []) {
    records.set(folder, { folder, posting, ...(brief ? { brief } : {}), writtenAt: (records.get(folder)?.writtenAt ?? 0) + 1 });
  }
  for (const folder of change.remove ?? []) records.delete(folder);
  if (change.each) {
    for (const record of [...records.values()]) {
      const patch = change.each(record);
      if (patch) records.set(record.folder, { ...record, ...patch, writtenAt: record.writtenAt + 1 });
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
