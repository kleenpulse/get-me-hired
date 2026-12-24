// What a press says, and where it stands: right beside what takes the focus after it, on the screen (DESIGN.md, Focus).
//
// When something left a list (a card on Today, a row on the do-not-contact list), the focus goes to what stands at its
// place now, and so does the sentence that says what happened. That place is worked out from what is shown now, each
// time it is drawn: another tab's save or a filter can take the next one away as well.

import { focusLost } from './focus';

/** The room kept around a sentence brought on the screen. The bottom bar's own is the page's (styles/global.css). */
export const SAID_ROOM = 'scroll-my-2';

/** Something on the page that can say whether the focus is in it: an element, or a stand-in in a test. */
type Place = { contains: (other: Element | null) => boolean } | null | undefined;

/**
 * True when the user holds the focus in a place of their own: not on the page, nor on the main content, nor in any of
 * the places the words belong to (`near`: what took the focus after the press, the control that was pressed, the
 * sentence itself). A slow save can answer when the user already types somewhere else.
 */
export function heldElsewhere(active: Element | null, body: Element | null, near: readonly Place[]): boolean {
  if (focusLost(active, body) || active?.id === 'main') return false;
  return !near.some((place) => place?.contains(active));
}

/**
 * Brings what has the focus on the screen, then the sentence beside it, each by the least scroll. The sentence comes
 * last, so it is the one seen whole when both don't fit: a focus can be found again, a sentence passes once. The page
 * stays where it is when the user holds the focus elsewhere: the words are drawn and read out all the same, and never
 * take the field they type in off the screen.
 */
export function showBoth(target: Element | null | undefined, sentence: Element | null | undefined): void {
  if (heldElsewhere(document.activeElement, document.body, [target, sentence])) return;
  target?.scrollIntoView({ block: 'nearest' });
  sentence?.scrollIntoView({ block: 'nearest' });
}

/**
 * What a press says is seen, not only read out: gives the focus to `target`, then brings both on the screen. Both are
 * drawn already (flushSync). The focus alone isn't enough: a browser doesn't scroll for one that is on the screen, and
 * a sentence just above its top edge would stay there.
 */
export function focusAndShow(target: HTMLElement | null | undefined, sentence: HTMLElement | null | undefined): void {
  target?.focus();
  showBoth(target, sentence);
}

/** The index of what stands at the place of `left`: right after the nearest one above it still shown. Null when nothing is. */
export function indexAfterLeave(left: string, before: readonly string[], shown: readonly string[]): number | null {
  if (shown.length === 0) return null;
  const above = before.slice(0, Math.max(0, before.indexOf(left))).findLast((key) => shown.includes(key));
  return Math.min(above === undefined ? 0 : shown.indexOf(above) + 1, shown.length - 1);
}

/** The key of what the sentence stands above, or null: nothing is shown, so it stands in the line at the top. */
export function keyAfterLeave(left: { key: string; before: readonly string[] } | null | undefined, shown: readonly string[]): string | null {
  if (!left) return null;
  const at = indexAfterLeave(left.key, left.before, shown);
  return at === null ? null : (shown[at] ?? null);
}
