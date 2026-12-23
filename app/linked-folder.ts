// Whether a folder is linked (FR-9.3), apart from the code that reads and writes one: the delete dialog asks this on
// Today and the Board, and the first page load carries none of the rest.

import type { LinkedFolder } from './folder';
import { loadFolderHandle } from './storage';

/** True in browsers that can link a folder (Chrome and Edge today). */
export function canLinkFolder(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

/** The linked folder, read only when asked for: a Board of cards doesn't each open storage. Fails as the read does. */
export async function linkedFolder(): Promise<LinkedFolder | null> {
  if (!canLinkFolder()) return null;
  return ((await loadFolderHandle()) as LinkedFolder | null | undefined) ?? null;
}
