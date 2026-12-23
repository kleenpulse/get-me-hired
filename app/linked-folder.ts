// Whether a folder is linked (FR-9.3), apart from the code that reads and writes one: the delete dialog asks this on
// Today and the Board, and the first page load carries none of the rest.

import type { LinkedFolder } from './folder';
import { loadFolderHandle, loadLink, type FolderBase, type StoredLink } from './storage';

/** True in browsers that can link a folder (Chrome and Edge today). */
export function canLinkFolder(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

/** The linked folder, read only when asked for: a Board of cards doesn't each open storage. Fails as the read does. */
export async function linkedFolder(): Promise<LinkedFolder | null> {
  if (!canLinkFolder()) return null;
  return ((await loadFolderHandle()) as LinkedFolder | null | undefined) ?? null;
}

/**
 * Whether `link` links `folder`, which the caller knows by the link `id` (null when it knows none). The same id is the
 * same link. Another one can still be the same folder, unlinked and linked again.
 */
export async function linksTo(link: StoredLink, folder: LinkedFolder, id: string | null): Promise<boolean> {
  if (!link.handle) return false;
  if (id !== null && link.id === id) return true;
  return folder.isSameEntry(link.handle as LinkedFolder).catch(() => false);
}

/**
 * Whether `folder` is the linked one at this moment, with its link's id and settled copies. Asked at each press, never
 * kept from when it was drawn: another tab can have unlinked it, or linked another one.
 */
export async function linkNow(folder: LinkedFolder, id: string | null): Promise<{ is: 'same'; id: string | null; base: FolderBase } | { is: 'changed' | 'unread' }> {
  const link = await loadLink().catch(() => null);
  if (!link) return { is: 'unread' };
  return (await linksTo(link, folder, id)) ? { is: 'same', id: link.id, base: link.base } : { is: 'changed' };
}
