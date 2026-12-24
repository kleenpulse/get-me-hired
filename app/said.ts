// What a press says, and where it stands: right beside what takes the focus after it, on the screen (DESIGN.md, Focus).
//
// When something left a list (a card on Today, a row on the do-not-contact list), the focus goes to what stands at its
// place now, and so does the sentence that says what happened. That place is worked out from what is shown now, each
// time it is drawn: another tab's save or a filter can take the next one away as well.

import { focusLost } from './focus';
import { lastPress, type LastPress } from './last-press';

/** The room kept around a sentence brought on the screen. The bottom bar's own is the page's (styles/global.css). */
export const SAID_ROOM = 'scroll-my-2';

/** Something on the page that can say whether the focus is in it: an element, or a stand-in in a test. */
type Place = { contains: (other: Element | null) => boolean; closest?: (selector: string) => Element | null } | null | undefined;

/**
 * True when the user holds the focus in a place of their own: not on the page, nor on the main content, nor in any of
 * the places the words belong to (`near`: what took the focus after the press, the control that was pressed, the
 * sentence itself). A slow save can answer when the user already types somewhere else. The page is no such place: a
 * browser that gives a clicked button no focus names it as what was pressed, and everything is in it.
 */
export function heldElsewhere(active: Element | null, body: Element | null, near: readonly Place[]): boolean {
  if (focusLost(active, body) || active?.id === 'main') return false;
  return !near.some((place) => place !== body && place?.contains(active));
}

/**
 * What the user did since the press an answer belongs to. An answer can take seconds, and by then they may have gone on:
 * - `elsewhere`: what they pressed or went to last stands in another card. The words are not brought to them.
 * - `scrolled`: they scrolled, and the place of the press has left the screen. Both are asked: a trackpad's last wheel
 *   events come right after a click, and a page that gets shorter moves with no user in it.
 * - `here`: neither. What was pressed may be gone, with its row or with the question it was a yes to.
 * A press in the same card, beside the answer's own places, is no going on: the words are said there.
 */
export function wentOn(last: LastPress | null, body: Element | null, near: readonly Place[], view: { scrollY: number; innerHeight: number }): 'here' | 'scrolled' | 'elsewhere' {
  if (!last) return 'here';
  const box = last.on.isConnected ? last.on.getBoundingClientRect() : null;
  // A closed dialog keeps its buttons on the page, with no size.
  const stands = box !== null && box.bottom > box.top;
  const beside = (place: Place) => !!place && place !== body && (place.contains(last.on) || !!place.closest?.('dialog, article, section')?.contains(last.on));
  if (stands && !near.some(beside)) return 'elsewhere';
  if (!last.scrolled) return 'here';
  const { top, bottom } = stands ? box : { top: last.top - view.scrollY, bottom: last.bottom - view.scrollY };
  return bottom > 0 && top < view.innerHeight ? 'here' : 'scrolled';
}

/** The one gate: what an answer may still move. The words are drawn, and read out, in every case. */
function mayMove(near: readonly Place[]): 'focus and page' | 'focus' | 'nothing' {
  if (heldElsewhere(document.activeElement, document.body, near)) return 'nothing';
  const went = wentOn(lastPress(), document.body, near, window);
  return went === 'here' ? 'focus and page' : went === 'scrolled' ? 'focus' : 'nothing';
}

/**
 * Brings what has the focus on the screen, then the sentence beside it, each by the least scroll. The sentence comes
 * last, so it is the one seen whole when both don't fit: a focus can be found again, a sentence passes once. The page
 * stays where it is when the user went on since the press (`wentOn`), or holds the focus elsewhere: the words are drawn
 * and read out all the same, and never take what the user is at off the screen. `pressed` is the part the press was made
 * in: Enter in a field leaves the focus there, so the field is brought on the screen in place of `target`.
 */
export function showBoth(target: Element | null | undefined, sentence: Element | null | undefined, pressed?: Element | null): void {
  if (mayMove([target, sentence, pressed]) !== 'focus and page') return;
  const active = document.activeElement;
  const stayed = !focusLost(active, document.body) && pressed?.contains(active);
  (stayed ? active : target)?.scrollIntoView({ block: 'nearest' });
  sentence?.scrollIntoView({ block: 'nearest' });
}

/**
 * What a press says is seen, not only read out: gives the focus to `target`, then brings both on the screen. Both are
 * drawn already (flushSync). The focus alone isn't enough: a browser doesn't scroll for one that is on the screen, and
 * a sentence just above its top edge would stay there.
 *
 * Neither when the user holds the focus elsewhere by now, or pressed something else: a late answer never takes it from
 * them. When they only scrolled on, the focus has its place again and the page stays. `pressed` is the control that was
 * pressed, or the part it stands in, given where it can still stand on the page after the change: the focus on it is the
 * press's own.
 */
export function focusAndShow(target: HTMLElement | null | undefined, sentence: HTMLElement | null | undefined, pressed?: Element | null): void {
  const may = mayMove([target, sentence, pressed]);
  if (may === 'nothing') return;
  target?.focus({ preventScroll: may === 'focus' });
  if (may === 'focus and page') showBoth(target, sentence);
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
