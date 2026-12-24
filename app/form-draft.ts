// What is typed in a form that closes once it is saved (a fact, a role, a headline, a new application).
//
// A save can take seconds, and it holds what the form held at the press. What was typed after it would go with the form,
// with no word about it. So the form stands still while it is being saved: its one setter changes nothing then, whatever
// control calls it, a field added later too. The text fields are read-only as well (FormSaving in components/fields.tsx),
// so nothing seems to be taken in.
//
// Every value such a form saves stands in one draft. A form keeps no other state of its own that a control changes.

import { useEffect, useState, type RefObject } from 'react';

export interface Draft<T> {
  value: T;
  dirty: boolean;
}

export type Change<T> = Partial<T> | ((held: T) => Partial<T>);

/** The draft after a change: the very same one while a save runs. */
export function changed<T extends object>(held: Draft<T>, change: Change<T>, saving: boolean): Draft<T> {
  if (saving) return held;
  return { value: { ...held.value, ...(typeof change === 'function' ? change(held.value) : change) }, dirty: true };
}

/** A form's values, with whether the user has typed since it opened. `saving` is asked at each change, not at each draw. */
export function useDraft<T extends object>(start: T | (() => T), saving: RefObject<boolean>, onDirty?: (dirty: boolean) => void) {
  const [draft, setDraft] = useState<Draft<T>>(() => ({ value: typeof start === 'function' ? (start as () => T)() : start, dirty: false }));
  const { value, dirty } = draft;
  useEffect(() => onDirty?.(dirty), [dirty, onDirty]);
  return {
    value,
    dirty,
    set: (change: Change<T>) => setDraft((held) => changed(held, change, saving.current)),
    /** Saved: with `sent`, only when the form still holds that. */
    clean: (sent?: T) => setDraft((held) => (sent !== undefined && held.value !== sent ? held : { ...held, dirty: false })),
  };
}
