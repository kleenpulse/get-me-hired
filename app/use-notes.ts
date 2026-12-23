// The box for the user's own notes, on a lead (FR-6.7) and on an application (FR-19.7): what it shows, and when it
// saves (notes-saver.ts). One hook, so both boxes treat typed words and a note changed elsewhere the same way.

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { cleanNotes } from '@/core/lead';
import { boxAfter, placeAfter } from './note-place';
import { createNotesSaver, type NotesSaver } from './notes-saver';

/** Saves notes typed over `from`, and gives what the note now holds: more than was typed when another tab changed it too. */
export type SaveNotes = (notes: string, from: string) => string;

export interface NotesBox {
  /** For the box itself: its caret stays with its words when the note is changed elsewhere. */
  area: RefObject<HTMLTextAreaElement | null>;
  text: string;
  /** The user typed. */
  change: (text: string) => void;
  /** Saves now: the box loses focus, or Save is pressed. */
  save: () => void;
  /** The box holds words that aren't saved. */
  dirty: boolean;
  /** This box saved what it shows. */
  saved: boolean;
}

/**
 * `held` is the note as saved. `leave` is `save` for a page that is going away (left-notes.ts). Both are read once, so
 * the caller gives the component one key per note.
 */
export function useNotes(held: string, save: SaveNotes, leave: SaveNotes): NotesBox {
  const [text, setText] = useState(held);
  const [saved, setSaved] = useState(false);
  // What this box last saved, so a change made elsewhere (an import, another tab) shows here, and its own
  // save never rewrites the box while you type (a trailing space would vanish).
  const lastSaved = useRef(held);
  const mounted = useRef(true);
  const area = useRef<HTMLTextAreaElement>(null);
  // Where the selection goes once the text on its way is drawn.
  const selection = useRef<{ start: number; end: number; direction: 'forward' | 'backward' | 'none'; scrollTop: number } | null>(null);
  // Saves as you type, after a pause, and when the box, the page or the card goes away. Only a real change is saved.
  const saver = useRef<NotesSaver | null>(null);
  /**
   * Takes in what the note became elsewhere. From here on the saver counts the box as holding `now`, so the box must be
   * drawn before the next key: a key typed over the old text would take the other tab's words out again, unseen. That
   * is why the read is followed in a layout effect, and why the saver's timer draws at once.
   */
  const show = (now: string) => {
    const box = area.current;
    saver.current?.saved(now);
    if (!box || document.activeElement !== box) return setText(now);
    // The caret stays with its words, and the space just typed with it. A space inside the note is one more thing to
    // save, so it goes back only where the user is typing: not in a tab or a window behind this one.
    const spaced = boxAfter(box.value, now);
    const owed = cleanNotes(spaced) !== cleanNotes(now);
    const next = owed && !document.hasFocus() ? now : spaced;
    if (next !== box.value) {
      // Without the white space at its end when that isn't in the new text: a place in it is the end of the words then.
      const was = next === now ? box.value.trimEnd() : box.value;
      const place = (at: number) => placeAfter(was, next, Math.min(at, was.length));
      const start = place(box.selectionStart);
      selection.current = { start, end: Math.max(start, place(box.selectionEnd)), direction: box.selectionDirection, scrollTop: box.scrollTop };
    }
    if (owed && next === spaced) saver.current?.change(next);
    setText(next);
  };
  if (!saver.current) {
    const through = (write: SaveNotes) => (notes: string, from: string) => {
      const now = write(notes, from);
      lastSaved.current = now;
      // Another tab changed this note too: the box takes in what the note became.
      if (now !== notes) show(now);
      if (mounted.current) setSaved(now === notes);
    };
    saver.current = createNotesSaver(
      through(save),
      held,
      { set: (run, ms) => window.setTimeout(() => flushSync(run), ms), clear: (timer) => window.clearTimeout(timer) },
      through(leave),
    );
  }

  // Before the effect below, which can set the selection's next place in the same commit.
  useLayoutEffect(() => {
    const box = area.current;
    const to = selection.current;
    selection.current = null;
    if (!box || !to) return;
    box.setSelectionRange(to.start, to.end, to.direction);
    box.scrollTop = to.scrollTop;
  }, [text]);

  useLayoutEffect(() => {
    if (held === lastSaved.current) return;
    // Words still waiting to be saved meet the changed note first (owed-notes.ts), and the box shows what comes of it.
    if (saver.current?.flush()) return;
    lastSaved.current = held;
    show(held);
    setSaved(false);
  }, [held]);

  useEffect(() => {
    mounted.current = true;
    const onHide = () => saver.current?.leave();
    // Another tab or app is in front now. A phone may end the page there with no word, and this save still has time.
    const onHidden = () => {
      if (document.visibilityState === 'hidden') saver.current?.flush();
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      mounted.current = false;
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHidden);
      saver.current?.dispose();
    };
  }, []);

  return {
    area,
    text,
    change: (next) => {
      setText(next);
      saver.current?.change(next);
      setSaved(false);
    },
    save: () => void saver.current?.flush(),
    dirty: cleanNotes(text) !== held,
    saved,
  };
}
