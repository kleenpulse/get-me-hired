// A lead card can leave Today's list while focus is in it: its last person blocked or deleted leaves no one to
// write to, and any other move (marked emailed, skipped) can take it off too. What the card shows goes with it.
// Plain code, so a test reaches the two decisions Today makes.
//
// The rules:
// - Focus moves only when the card that held it left and focus is now on the page itself: to the card now at its
//   place, the one before it when it was the last, or the main content when none is left.
// - A card's outcome (a block or a delete: its sentence, its notes and, with a folder linked, the offer to clear the
//   folder's copies) arrives after the commit that decided whether the card stays: a block commits at once
//   (flushSync in LeadCard), a delete commits inside its save. Today shows it only when that card is gone; a card
//   still shown shows it itself. An outcome has one owner, and it is handed over whole.
// - Today shows an outcome until the next one it is handed, or until Today is left. A card that leaves without one
//   changes nothing there. An outcome is never handed over twice, so an old one is never said again.

export interface FocusedCard {
  key: string;
  index: number;
}

/** Where focus goes after a commit: the index of a card title, the main content, or nowhere (leave it). */
export function focusAfterLeave(focused: FocusedCard | null, shownKeys: readonly string[], focusOnPage: boolean): number | 'main' | null {
  if (!focused || shownKeys.includes(focused.key) || !focusOnPage) return null;
  if (shownKeys.length === 0) return 'main';
  return Math.min(focused.index, shownKeys.length - 1);
}

/** What Today takes when a card's outcome arrives: the whole outcome when its card is gone, else nothing. */
export function outcomeForToday<T extends { said: string }>(key: string, outcome: T, shownKeys: ReadonlySet<string>): T | null {
  return outcome.said && !shownKeys.has(key) ? outcome : null;
}
