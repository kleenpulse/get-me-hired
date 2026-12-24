// A lead card can leave Today's list while focus is in it: its last person blocked or deleted leaves no one to
// write to, and any other move (marked emailed, skipped) can take it off too. What the card shows goes with it.
// Plain code, so a test reaches the two decisions Today makes.
//
// The rules:
// - Focus moves only when the card that held it left and focus is now on the page itself: to the card now at its
//   place, the one before it when it was the last, or the main content when none is left.
// - A card's outcome (a block or a delete: its sentence and its notes) arrives after the commit that decided whether
//   the card stays: a block commits at once (flushSync in LeadCard), a delete commits inside its save. Today shows it
//   only when that card is gone; a card still shown shows it itself. An outcome has one owner, and it is handed over
//   whole.
// - Today shows it right above the card that is at its place now, the one the focus goes to, and at the top when no
//   card is left (app/said.ts).
// - Today shows an outcome until the next one it is handed, or until Today is left. A card that leaves without one
//   changes nothing there. An outcome is never handed over twice, so an old one is never said again.
// - The offer to clear a linked folder's copies is no part of it: the screen holds it from the start (useClearOffer),
//   whether the card stays or not, since the card can also go later, while the offer is open.

import { indexAfterLeave } from './said';

/**
 * Where focus goes after a commit: the index of a card title, the main content, or nowhere (leave it). `held` is the
 * card that held the focus, `before` the cards as last drawn and `shown` as drawn now. Its place is right after the
 * nearest card above it that is still there: one save from another tab can take out more than this card.
 */
export function focusAfterLeave(held: string | null, before: readonly string[], shown: readonly string[], focusOnPage: boolean): number | 'main' | null {
  if (held === null || shown.includes(held) || !focusOnPage) return null;
  return indexAfterLeave(held, before, shown) ?? 'main';
}

/** What Today takes when a card's outcome arrives: the whole outcome when its card is gone, else nothing. */
export function outcomeForToday<T extends { said: string }>(key: string, outcome: T, shownKeys: ReadonlySet<string>): T | null {
  return outcome.said && !shownKeys.has(key) ? outcome : null;
}
