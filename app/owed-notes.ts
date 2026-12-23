// Notes the user typed (FR-6.7, FR-19.7) that no write has stored yet. A note saves itself, so when its save is
// refused because another tab saved first, nobody is there to press again: the words are put on the data read in,
// and saved again. Pure: no React, no DOM.
//
// The other tab may have changed the same note. Its words are never written over unseen: the note then keeps both.

import { notesFolders } from '@/core/applications';
import { cleanNotes, NOTES_MAX } from '@/core/lead';
import type { AppApplication, AppData } from './data';
import { withApplicationNotes, withNotes } from './notes-saver';

/** Where a note lives. */
export type NoteHome = { kind: 'lead'; key: string } | { kind: 'application'; folder: string };

/** What the user must hear: `both`, the note now holds both texts; `theirs`, what was typed here isn't kept. */
export type NoteNews = 'both' | 'theirs' | null;

interface Met {
  notes: string;
  news: NoteNews;
}

/** Between two texts kept in one note. */
const GAP = '\n\n';

const hasLines = (text: string, lines: string) => `\n${text}\n`.includes(`\n${lines}\n`);

/** The one run of lines that differs: lines `at` to `end` of the old text became `lines`. */
interface Change {
  at: number;
  end: number;
  lines: string[];
}

function changeOf(old: string[], now: string[]): Change {
  const shorter = Math.min(old.length, now.length);
  let at = 0;
  while (at < shorter && old[at] === now[at]) at += 1;
  let below = 0;
  while (below < shorter - at && old.at(-1 - below) === now.at(-1 - below)) below += 1;
  return { at, end: old.length - below, lines: now.slice(at, now.length - below) };
}

/** Two texts for the same place in a note, theirs first. Where one side only took lines out, the other's stay. */
function bothOf(theirs: string, mine: string, old: string): string {
  if (!theirs || !mine) return theirs || mine;
  if (hasLines(theirs, mine)) return theirs;
  // Both went on from its last word. A word made longer ("Call", "Callers") is a change, not an addition.
  const wentOn = (text: string) => text.startsWith(old) && /^\s/.test(text.slice(old.length));
  return theirs + GAP + (wentOn(theirs) && wentOn(mine) ? mine.slice(old.length).trimStart() : mine);
}

/**
 * What a note becomes when words typed over `from` meet what it holds now. All three are cleaned notes.
 * - When one side changed nothing, or one text already holds all of the other, that settles it.
 * - Else each side's change goes in its own place, by lines. Where both changed the same lines, both are kept, theirs
 *   first. So the lines nobody changed are never in the note twice, which would take a long one over its limit.
 * - What the user took out stays when the other tab changed those lines, and that is said.
 * - When the result is too long for a note, the note stays, and that is said.
 */
export function meetNotes(held: string, from: string, typed: string): Met {
  if (typed === from) return { notes: held, news: null };
  if (held === from || typed.includes(held)) return { notes: typed, news: null };
  if (typed.includes(from) && hasLines(held, typed)) return { notes: held, news: null };

  const old = from.split('\n');
  const theirs = changeOf(old, held.split('\n'));
  const mine = changeOf(old, typed.split('\n'));
  const at = Math.min(theirs.at, mine.at);
  const end = Math.max(theirs.end, mine.end);
  const inPlace = (change: Change) => [...old.slice(at, change.at), ...change.lines, ...old.slice(change.end, end)].join('\n');
  const apart = (upper: Change, lower: Change) => [...upper.lines, ...old.slice(upper.end, lower.at), ...lower.lines];

  let middle: string[];
  if (theirs.end <= mine.at) middle = apart(theirs, mine);
  else if (mine.end <= theirs.at) middle = apart(mine, theirs);
  else middle = [bothOf(inPlace(theirs), inPlace(mine), old.slice(at, end).join('\n'))];

  const notes = [...old.slice(0, at), ...middle, ...old.slice(end)].join('\n').replace(/^\n+/, '').trimEnd();
  if (notes === held || notes.length > NOTES_MAX) return { notes: held, news: 'theirs' };
  // Theirs is above the old text, whole: said when it came in, and once is enough.
  return { notes, news: held.endsWith(GAP + from) ? null : 'both' };
}

/** The note as the data holds it, or null when it has no home there: the lead is gone, or the folder can't hold notes. */
function notesAt(data: AppData, home: NoteHome): string | null {
  if (home.kind === 'lead') {
    const lead = data.leads.find((one) => one.key === home.key);
    return lead ? cleanNotes(lead.notes) : null;
  }
  const held = data.applications ?? [];
  if (!notesFolders(held.map((application) => application.row)).has(home.folder)) return null;
  return cleanNotes(held.find((application) => application.row.folder === home.folder)?.notes ?? '');
}

const homeId = (home: NoteHome) => (home.kind === 'lead' ? `lead ${home.key}` : `application ${home.folder}`);

/** Words typed over a note. */
export interface LeftNote {
  home: NoteHome;
  /** What the note held before the first edit still owed: what a read gives back when nobody else changed it. */
  from: string;
  typed: string;
}

interface Owed extends LeftNote {
  /** The edit's number. A copy made at or after it carries this number for the note, or a later one. */
  edit: number;
}

const withNote = (data: AppData, home: NoteHome, notes: string) =>
  home.kind === 'lead' ? withNotes(data, home.key, notes) : withApplicationNotes(data, home.folder, notes);

/** A note put on a copy, with its edit's number (AppData.tabNotes): every copy built on this one carries it on. */
function put(data: AppData, { home, typed, edit }: Owed): AppData {
  return { ...withNote(data, home, typed), tabNotes: { ...data.tabNotes, [homeId(home)]: edit } };
}

/** What a note becomes when words left for it meet what it holds. Without a home there, the words can't be kept. */
const meetHeld = (held: string | null, from: string, typed: string): Met => (held === null ? { notes: '', news: 'theirs' } : meetNotes(held, from, typed));

/** Of two pieces of news, the one to say: that words were lost, before that a note now holds both. */
const worse = (one: NoteNews, two: NoteNews): NoteNews => (one === 'theirs' ? one : (two ?? one));

/**
 * The saved data with the words that pages left behind put on it (left-notes.ts), one after another: two pages may have
 * left words for one note. The same data when it holds them already.
 */
export function putLeft(saved: AppData, notes: readonly LeftNote[]): { data: AppData; news: NoteNews } {
  let data = saved;
  let news: NoteNews = null;
  for (const { home, from, typed } of notes) {
    const held = notesAt(data, home);
    const met = meetHeld(held, cleanNotes(from), cleanNotes(typed));
    news = worse(news, met.news);
    if (held !== null && met.notes !== held) data = withNote(data, home, met.notes);
  }
  return { data, news };
}

export interface OwedNotes {
  /**
   * The user typed over `from`. `notes` is what the note becomes, `change` sets it on the data (a functional update,
   * with no effect of its own, so React may run it twice).
   */
  typed(current: AppData, home: NoteHome, notes: string, from: string): Met & { change: (data: AppData) => AppData };
  /** A copy was stored: it ends every edit made before it, whatever the copy holds of them now. */
  stored(copy: AppData): void;
  /** Another tab's data, with the notes still owed put on it. The same object when none is. */
  onto(read: AppData): { data: AppData; news: NoteNews };
  /** Every edit still owed, to be left behind when the page goes. */
  all(): LeftNote[];
  /** This tab's own earlier copy, shown again (a change taken back): the notes typed since are put back as they are. */
  again(own: AppData): AppData;
  /** Everything was deleted. */
  clear(): void;
}

export function owedNotes(): OwedNotes {
  const owed = new Map<string, Owed>();
  let edits = 0;

  return {
    typed(current, home, notes, from) {
      const typed = cleanNotes(notes);
      const id = homeId(home);
      const before = owed.get(id);
      const held = notesAt(current, home);
      // The lead went with another tab's data while the words waited to be saved.
      if (held === null) return { notes: typed, news: 'theirs', change: (data) => data };
      const met = meetNotes(before?.typed ?? held, from, typed);
      const edit: Owed = { home, from: before?.from ?? held, typed: met.notes, edit: (edits += 1) };
      owed.set(id, edit);
      return { ...met, change: (data) => put(data, edit) };
    },

    stored(copy) {
      for (const [id, { edit }] of owed) if ((copy.tabNotes?.[id] ?? 0) >= edit) owed.delete(id);
    },

    onto(read) {
      let data = read;
      let news: NoteNews = null;
      for (const [id, edit] of owed) {
        const held = notesAt(read, edit.home);
        const met = meetHeld(held, edit.from, edit.typed);
        news = worse(news, met.news);
        // Gone, or stored as it should be: nothing is left to save.
        if (held === null || met.notes === held) {
          owed.delete(id);
          continue;
        }
        const next: Owed = { ...edit, from: held, typed: met.notes };
        owed.set(id, next);
        data = put(data, next);
      }
      return { data, news };
    },

    all: () => [...owed.values()].map(({ home, from, typed }) => ({ home, from, typed })),

    again(own) {
      let data = own;
      for (const [id, edit] of owed) {
        if ((own.tabNotes?.[id] ?? 0) >= edit.edit) continue;
        if (notesAt(own, edit.home) === null) owed.delete(id);
        else data = put(data, edit);
      }
      return data;
    },

    clear: () => owed.clear(),
  };
}

function sameBut(before: object, after: object, but: readonly string[]): boolean {
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => but.includes(key) || a[key] === b[key]);
}

function sameList<T extends object>(before: readonly T[], after: readonly T[]): boolean {
  return before === after || (before.length === after.length && before.every((one, at) => one === after[at] || sameBut(one, after[at]!, ['notes'])));
}

/**
 * True when a copy differs from the one handed to a write before it by notes alone. When its write is refused, the
 * notes are put back, so nothing of the user's is lost, and "your last change wasn't saved" would be untrue.
 */
export function onlyNotesChanged(before: AppData | null, after: AppData): boolean {
  if (!before || before === after) return false;
  const none: readonly AppApplication[] = [];
  return (
    sameBut(before, after, ['leads', 'applications', 'tabNotes']) &&
    sameList(before.leads, after.leads) &&
    sameList(before.applications ?? none, after.applications ?? none)
  );
}
