// Words typed in a note just before the page goes (FR-6.7, FR-19.7). A note's save reads the store before it writes, so
// one started as the page goes never lands, and a write that reads nothing waits behind any other tab's save and is
// thrown away with the page. localStorage waits for nobody. So a closing page leaves its unsaved words there, one record
// per page, and the next open puts them on their notes and removes the record.
//
// Only these words are kept there, only until the next open, and never in a backup or a linked folder. Delete
// everything removes them.

import type { AppData } from './data';
import { putLeft, type LeftNote, type NoteNews } from './owed-notes';
import { revisionOf, takeOnce } from './storage';

const PREFIX = 'get-me-hired:left-notes:';

/** The shape of a record. A higher one, from a newer app, is left where it is. */
export const LEFT_VERSION = 1;

interface Left {
  /** This record's own: it is taken in once (storage.ts, takeOnce), and one page may leave another after it. */
  id: string;
  /** The revision of the data the page last read or wrote. */
  revision: number;
  notes: LeftNote[];
}

const randomId = () => [...crypto.getRandomValues(new Uint32Array(4))].map((part) => part.toString(36)).join('');

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage refused: nothing was kept there either.
  }
}

/** What waits in localStorage, as text. */
function waiting(): { key: string; text: string }[] {
  const keys = Array.from({ length: localStorage.length }, (_, at) => localStorage.key(at) ?? '');
  return keys.filter((key) => key.startsWith(PREFIX)).map((key) => ({ key, text: localStorage.getItem(key) ?? '' }));
}

export interface LeftNotes {
  /** The page is going: leaves every edit still owed, over what this page left before. */
  leave(notes: readonly LeftNote[], revision: number): void;
  /**
   * The page came back from the browser's cache. `mine`: what it left is removed, and its words are for this page to
   * save. `taken`: what it left is gone, so another tab took it in, or deleted everything: they must not be saved again.
   */
  back(): 'mine' | 'taken';
}

/** One page's own record. */
export function leftNotes(): LeftNotes {
  // Another tab takes a record in, then removes its key when the text is still the one it read. No tab can do both in one
  // step, and it sees this page's writes late (4.2 ms at most, measured in Chrome on one machine: not a bound). So a page
  // that came back leaves its next words under a new key, where no such remove is on its way. Within one leaving, the
  // boxes and the page still write over each other under one key: that short window stays.
  let key = PREFIX + randomId();
  let wrote = false;
  return {
    leave: (notes, revision) => {
      if (notes.length === 0) return;
      try {
        // A new id each time: what this page left before may have been taken in, and must not end these words too.
        localStorage.setItem(key, JSON.stringify({ version: LEFT_VERSION, id: randomId(), revision, notes }));
        wrote = true;
      } catch {
        // Storage refused or full: the words are lost, and there is nobody left to tell.
      }
    },
    back: () => {
      if (!wrote) return 'mine';
      wrote = false;
      const old = key;
      key = PREFIX + randomId();
      try {
        if (localStorage.getItem(old) === null) return 'taken';
      } catch {
        // It can't be read, so nobody else could read it either.
      }
      remove(old);
      return 'mine';
    },
  };
}

/** Delete everything: whatever any page left, a newer app's too. */
export function clearLeftNotes(): void {
  try {
    for (const { key } of waiting()) remove(key);
  } catch {
    // Storage refused: nothing was kept there either.
  }
}

const isText = (value: unknown): value is string => typeof value === 'string';

function isLeftNote(value: unknown): value is LeftNote {
  if (typeof value !== 'object' || value === null) return false;
  const { home, from, typed } = value as { home?: { kind?: unknown; key?: unknown; folder?: unknown }; from?: unknown; typed?: unknown };
  const known = home?.kind === 'lead' ? isText(home.key) : home?.kind === 'application' && isText(home.folder);
  return known && isText(from) && isText(typed);
}

/** What a record holds. `newer`: a newer app's, not ours to read. Null: damaged. */
function readLeft(text: string): Left | 'newer' | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { version, id, revision, notes } = value as { version?: unknown; id?: unknown; revision?: unknown; notes?: unknown };
  if (typeof version === 'number' && version > LEFT_VERSION) return 'newer';
  if (version !== LEFT_VERSION || !isText(id) || typeof revision !== 'number' || !Array.isArray(notes) || !notes.every(isLeftNote)) return null;
  return { id, revision, notes };
}

/**
 * Puts what pages left behind on the saved data. Words are dropped unsaid when there is no data, or when it was saved
 * fewer times than their page had seen: everything was deleted since (tab-sync.ts knows it the same way).
 */
export function takeIn(saved: AppData | null, records: readonly Left[]): { data: AppData | null; news: NoteNews } {
  if (!saved) return { data: null, news: null };
  return putLeft(saved, records.filter(({ revision }) => revisionOf(saved) >= revision).flatMap(({ notes }) => notes));
}

/**
 * Takes in what pages left behind, before the first read of the data. `wrote`: the data changed, so other tabs must read
 * it again. Rejects when it couldn't be done: the records then wait for the next open.
 */
export async function takeLeftNotes(): Promise<{ wrote: boolean; news: NoteNews }> {
  const records = waiting().flatMap(({ key, text }) => {
    const left = readLeft(text);
    return left === 'newer' ? [] : [{ key, text, left }];
  });
  if (records.length === 0) return { wrote: false, news: null };
  const lefts = records.flatMap(({ left }) => left ?? []);
  const taken = await takeOnce(lefts.map(({ id }) => id), (saved, fresh) => takeIn(saved, lefts.filter(({ id }) => fresh.has(id))));
  // The data is in a newer format: this app reads nothing, and leaves everything.
  if (!taken) return { wrote: false, news: null };
  // Its page may have left more words under the same key since.
  for (const { key, text } of records) if (localStorage.getItem(key) === text) remove(key);
  return taken;
}
