// A held Enter presses a button once.
//
// A browser presses the focused button again for every repeat of a held Enter. After many actions this app moves the
// focus to the next button on purpose (Send when its question opens, Undo after a change, the next row's X), so a key
// held a moment too long would press that one too: it would send something without the question being read.
//
// Only the repeats stop. The first press, a new press after the key goes up, and Space (which presses when it goes up)
// are as the browser gives them. A held Enter in a text area still makes new lines.

/** True for a repeat of a held Enter on a button, or on something inside one. */
export function repeatsPress(event: Pick<KeyboardEvent, 'key' | 'repeat' | 'target'>): boolean {
  if (!event.repeat || event.key !== 'Enter') return false;
  const target = event.target as Partial<Element> | null;
  return typeof target?.closest === 'function' && target.closest('button') !== null;
}

/** Starts the rule for the whole page, dialogs included. Handlers still see the key: only the browser's press stops. */
export function mountHeldEnter(page: Pick<Document, 'addEventListener'> = document): void {
  page.addEventListener(
    'keydown',
    (event) => {
      if (repeatsPress(event)) event.preventDefault();
    },
    { capture: true },
  );
}
