// A field that is emptied once what was typed in it is saved (a skill added, a quote marked, a key stored).
//
// A save can take seconds, and the field works meanwhile: whoever adds three skills types the second while the first is
// being saved. Emptied without a look, it lost those words, or the half of them typed by then.

/** What the field holds after the save of `sent`: nothing, unless something else was typed in it since. */
export const afterSending =
  (sent: string) =>
  (now: string): string =>
    now === sent ? '' : now;
