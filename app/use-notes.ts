// The box for the user's own notes, on a lead (FR-6.7) and on an application (FR-19.7): what it shows, and when it
// saves (notes-saver.ts). One hook, so both boxes treat typed words and a note changed elsewhere the same way.

import { useEffect, useRef, useState } from 'react';
import { cleanNotes } from '@/core/lead';
import { createNotesSaver, type NotesSaver } from './notes-saver';

/** Saves notes typed over `from`, and gives what the note now holds: more than was typed when another tab changed it too. */
export type SaveNotes = (notes: string, from: string) => string;

export interface NotesBox {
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
  // Saves as you type, after a pause, and when the box, the page or the card goes away. Only a real change is saved.
  const saver = useRef<NotesSaver | null>(null);
  if (!saver.current) {
    const through = (write: SaveNotes) => (notes: string, from: string) => {
      const now = write(notes, from);
      lastSaved.current = now;
      // Another tab changed this note too: the box takes in what the note became.
      if (now !== notes) saver.current?.saved(now);
      if (!mounted.current) return;
      if (now !== notes) setText(now);
      setSaved(now === notes);
    };
    saver.current = createNotesSaver(
      through(save),
      held,
      { set: (run, ms) => window.setTimeout(run, ms), clear: (timer) => window.clearTimeout(timer) },
      through(leave),
    );
  }

  useEffect(() => {
    if (held === lastSaved.current) return;
    // Words still waiting to be saved meet the changed note first (owed-notes.ts), and the box shows what comes of it.
    if (saver.current?.flush()) return;
    lastSaved.current = held;
    saver.current?.saved(held);
    setText(held);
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
