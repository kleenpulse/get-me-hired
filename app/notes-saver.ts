// Saves a lead's notes (FR-6.7), or an application's (FR-19.7), as they're typed, so at most a moment of typing
// is ever at risk: after a short pause, when the box loses focus, when the page
// is hidden or closed, and when the card goes away (another tab's data read in,
// or a move to another screen). It saves only a real change, so mounting the
// card twice in a row (React's dev check) saves nothing.

import { notesFolders } from '@/core/applications';
import { cleanNotes } from '@/core/lead';
import type { AppData } from './data';

/** The pause after typing before notes are saved. */
export const NOTES_SAVE_DELAY_MS = 800;

export interface NotesSaver {
  /** The text in the box changed. Saves after a pause. */
  change: (text: string) => void;
  /** Saves now if the text differs from what is saved. True when it saved. */
  flush: () => boolean;
  /**
   * Like flush, but through `saveNow`, which writes to storage at once: for the page
   * being hidden or closed, when there may be no render to save in. Only from a DOM
   * event, never from inside React's render or an effect cleanup.
   */
  flushNow: () => boolean;
  /** The notes saved on the lead changed (an import, another tab): what "unchanged" means now. */
  saved: (notes: string) => void;
  /** Saves now if needed, and stops the timer. The card is going away. */
  dispose: () => void;
}

export interface Timers {
  set: (run: () => void, ms: number) => number;
  clear: (id: number) => void;
}

/** `save` gets the notes typed and what they were typed over: the notes this box last saved or was given. */
export function createNotesSaver(
  save: (notes: string, from: string) => void,
  initial: string,
  timers: Timers,
  saveNow: (notes: string, from: string) => void = save,
): NotesSaver {
  let text = initial;
  let stored = cleanNotes(initial);
  let timer: number | null = null;

  const stop = () => {
    if (timer !== null) timers.clear(timer);
    timer = null;
  };

  const flushWith = (write: (notes: string, from: string) => void) => {
    stop();
    const next = cleanNotes(text);
    if (next === stored) return false;
    const from = stored;
    stored = next;
    write(next, from);
    return true;
  };
  const flush = () => flushWith(save);

  return {
    change: (next) => {
      text = next;
      stop();
      timer = timers.set(flush, NOTES_SAVE_DELAY_MS);
    },
    flush,
    flushNow: () => flushWith(saveNow),
    saved: (notes) => {
      stored = notes;
      text = notes;
    },
    dispose: () => {
      flush();
      stop();
    },
  };
}

/**
 * The data with one lead's notes set. A functional update on the data as it is
 * now, so notes typed while another tab's data was read in land on that data.
 */
export function withNotes(data: AppData, key: string, notes: string): AppData {
  const next = cleanNotes(notes);
  let changed = false;
  const leads = data.leads.map((lead) => {
    if (lead.key !== key || lead.notes === next) return lead;
    changed = true;
    return { ...lead, notes: next };
  });
  return changed ? { ...data, leads } : data;
}

/**
 * The data with one application's notes set (FR-19.7), found by folder, on the
 * data as it is now. Nothing changes when the folder can't hold notes
 * (notesFolders: a name the app makes, named by one row). Empty notes take the
 * property away, so an entry with no notes is the object it was before notes.
 */
export function withApplicationNotes(data: AppData, folder: string, notes: string): AppData {
  const held = data.applications ?? [];
  if (!notesFolders(held.map((application) => application.row)).has(folder)) return data;
  const next = cleanNotes(notes);
  let changed = false;
  const applications = held.map((application) => {
    if (application.row.folder !== folder || (application.notes ?? '') === next) return application;
    changed = true;
    const { notes: _old, ...rest } = application;
    return next ? { ...rest, notes: next } : rest;
  });
  return changed ? { ...data, applications } : data;
}
