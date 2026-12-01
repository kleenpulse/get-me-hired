// A lead card can leave Today's list while focus is in it: its last person blocked or deleted leaves no one to
// write to, and any other move (marked emailed, skipped) can take it off too. Its own status line goes with it.
// Plain code, so a test reaches the two decisions Today makes.
//
// The rules:
// - Focus moves only when the card that held it left and focus is now on the page itself: to the card now at its
//   place, the one before it when it was the last, or the main content when none is left.
// - A card's sentence (a block or a delete) arrives after the commit that decided whether the card stays: a block
//   commits at once (flushSync in LeadCard), a delete commits inside its save. Today says it only when that card
//   is gone; a card still shown says it itself. Nothing is kept for later, so an old sentence is never said again.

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

/** What Today says when a card's sentence arrives: the sentence when its card is gone, else nothing. */
export function wordToSay(key: string, text: string, shownKeys: ReadonlySet<string>): string | null {
  return text && !shownKeys.has(key) ? text : null;
}
