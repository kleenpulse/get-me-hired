// One Save to the linked folder (FR-9.3), as the Data screen's Save button runs
// it: write access asked for from the click, the saved data and records from
// one read, the folder base, writeFolder, the base stored only once the whole
// save is done, and what the folder held brought into this browser by the same
// merge as Read. Shared with clearing a deleted person's copies (folder-clear.ts),
// which must Save first so today's copy can't take the person back.

import type { ImportOutcome, Incoming } from './backup';
import type { AppData } from './data';
import type { LinkedFolder } from './folder';
import { folderSaveWithMerge, saveCheckFirst } from './folder-message';
import { baseAfterRead } from './folder-sync';
import type { WritableFolder } from './folder-write';
import { linkNow } from './linked-folder';
import { loadLink, saveFolderBase, type ApplicationRecord } from './storage';
import { strings } from './strings';

const f = strings.data.folder;

export interface FolderSaveActions {
  savedSnapshot: () => Promise<{ data: AppData; records: ApplicationRecord[]; stands: () => boolean }>;
  importBackup: (incoming: Incoming, replaceProfile: boolean, replaceBank: boolean) => Promise<ImportOutcome>;
}

export type FolderSaveOutcome =
  | { ok: true; tone: 'info' | 'warning'; text: string }
  /** `changed`: the folder is no longer the linked one, and nothing was written. */
  | { ok: false; text: string; changed?: true };

/**
 * `link` is the stored link this Save was pressed for: it must still stand once the browser's own question is answered.
 * With none (the offer to clear a deleted person's copies, or a link this browser couldn't store), the Save goes on in
 * `folder` whatever is linked, and what it settles is stored only when `folder` is the linked one.
 */
export async function saveToLinkedFolder(
  folder: LinkedFolder,
  actions: FolderSaveActions,
  today: string,
  link: { id: string | null } | null = null,
): Promise<FolderSaveOutcome> {
  // Write access is asked for only here, from the click, and only when it isn't granted yet.
  let allowed = await folder.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt' as const);
  if (allowed !== 'granted') allowed = await folder.requestPermission({ mode: 'readwrite' }).catch(() => 'denied' as const);
  if (allowed !== 'granted') return { ok: false, text: f.writeDenied };
  // Apart from the save itself: a failure here comes before the folder is touched, so nothing "stopped partway".
  let writeFolder: typeof import('./folder-write')['writeFolder'];
  let snapshot: Awaited<ReturnType<FolderSaveActions['savedSnapshot']>>;
  try {
    ({ writeFolder } = await import('./folder-write'));
    // Rows and posts from one read of what is saved.
    snapshot = await actions.savedSnapshot();
  } catch {
    return { ok: false, text: f.notStarted };
  }
  // What was last settled with this folder (FRD D24), read with the link it belongs to: the browser's question can stay
  // open for as long as the user likes, and another tab can unlink the folder or link another one meanwhile.
  const now = await linkNow(folder, link?.id ?? null);
  if (link && now.is === 'unread') return { ok: false, text: f.notStarted };
  if (link && !(now.is === 'same' && now.id === link.id)) return { ok: false, changed: true, text: f.linkChanged };
  const base = now.is === 'same' ? now.base : undefined;
  try {
    const result = await writeFolder(folder as unknown as WritableFolder, snapshot.data, today, { records: snapshot.records, base });
    // The first write was refused (a folder moved or deleted since, a full disk): none of the user's files changed.
    if (!result.ok && result.problem === 'write-failed' && result.wrote === 0) return { ok: false, text: f.notStarted };
    if (!result.ok) return { ok: false, text: f.writeProblems[result.problem] };
    // Everything was deleted in this browser meanwhile: what the folder holds must not come back into it on its own.
    if (!snapshot.stands()) return { ok: false, text: f.mergeNotRead };
    // Stored only now: the whole save is done. Not when the folder isn't the linked one, now or at the start: its copies
    // are not settled with another folder.
    if (now.is === 'same') await saveFolderBase(result.nextBase, now.id).catch(() => {});
    // What the folder held comes into this browser too, by the same merge as Read.
    const merged = result.incoming ? await actions.importBackup(result.incoming, false, false) : null;
    // The save is done, but what the folder held didn't come into this browser: say so, not "saved".
    if (merged && 'notRead' in merged) return { ok: false, text: f.mergeNotRead };
    if (merged && !merged.saved) return { ok: false, text: f.mergeNotSaved };
    // A file left, kept out or not written, or a kept row that may hold a deleted person, is the user's to look at.
    return { ok: true, tone: saveCheckFirst(result, merged) ? 'warning' : 'info', text: folderSaveWithMerge({ ...result, added: result.summary?.added ?? 0 }, today, merged) };
  } catch {
    return { ok: false, text: f.writeProblems['write-failed'] };
  }
}

/**
 * After a Read the user confirmed: what they just settled from the folder is what the next Save may write over (FRD D24).
 * Stored only while the folder it was read from is linked by the same link, `link`; null for one this browser couldn't store.
 */
export async function settleRead(incoming: Incoming, link: { id: string | null } | null): Promise<void> {
  if (!link) return;
  const now = await loadLink();
  if (now.handle && now.id === link.id) await saveFolderBase(await baseAfterRead(incoming, now.base), link.id);
}
