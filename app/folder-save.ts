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
import type { WritableFolder } from './folder-write';
import { loadFolderBase, saveFolderBase, type ApplicationRecord } from './storage';
import { strings } from './strings';

const f = strings.data.folder;

export interface FolderSaveActions {
  savedSnapshot: () => Promise<{ data: AppData; records: ApplicationRecord[]; stands: () => boolean }>;
  importBackup: (incoming: Incoming, replaceProfile: boolean, replaceBank: boolean) => Promise<ImportOutcome>;
}

export type FolderSaveOutcome = { ok: true; tone: 'info' | 'warning'; text: string } | { ok: false; text: string };

export async function saveToLinkedFolder(folder: LinkedFolder, actions: FolderSaveActions, today: string): Promise<FolderSaveOutcome> {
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
  try {
    // What was last settled with this folder (FRD D24).
    const base = await loadFolderBase().catch(() => undefined);
    const result = await writeFolder(folder as unknown as WritableFolder, snapshot.data, today, { records: snapshot.records, base });
    // The first write was refused (a folder moved or deleted since, a full disk): none of the user's files changed.
    if (!result.ok && result.problem === 'write-failed' && result.wrote === 0) return { ok: false, text: f.notStarted };
    if (!result.ok) return { ok: false, text: f.writeProblems[result.problem] };
    // Everything was deleted in this browser meanwhile: what the folder holds must not come back into it on its own.
    if (!snapshot.stands()) return { ok: false, text: f.mergeNotRead };
    // Stored only now: the whole save is done.
    await saveFolderBase(result.nextBase).catch(() => {});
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
