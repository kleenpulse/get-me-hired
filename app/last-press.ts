// What the user did last: what they pressed or went to, and whether they scrolled since.
//
// An answer can take seconds: a key tested over the network, a save on a slow machine. By then the user may be somewhere
// else, and the focus alone doesn't tell: a button that is off holds none, and WebKit gives a clicked one none. So the
// page keeps this one note, and whatever brings an answer on the screen asks it first (app/said.ts).

/** The last press, key or focus: where it was made, in px from the top of the page, since what was pressed can be gone. */
export interface LastPress {
  on: Element;
  top: number;
  bottom: number;
  /** The user scrolled after it. The page moving by itself, as when it gets shorter, is not that. */
  scrolled: boolean;
}

let last: LastPress | null = null;

export const lastPress = (): LastPress | null => last;

/** Keys that scroll the page. One that moves a caret instead counts too, and changes nothing: the field stays in sight. */
const SCROLL_KEYS = new Set([' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']);
/** The card something stands in, as app/said.ts asks for it. */
const cardOf = (at: Element) => at.closest('dialog, article, section');

/** Keys that do nothing alone, or go with one that does nothing to the page (copy, find). */
const QUIET_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta']);

const onScrollbar = (target: Element) => target.closest('.scrollbar') !== null;

/**
 * What one event changes in the note. `down` is what the pointer went down on before it: a press can end elsewhere, as when
 * an option is chosen with the button held down, and the browser gives its click to whatever holds both ends.
 */
export function noteOf(before: LastPress | null, event: Event, down: Element | null = null): LastPress | null {
  const on = event.target as Partial<Element> | null;
  const scrolled = before && { ...before, scrolled: true };
  if (event.type === 'wheel' || event.type === 'touchmove') return scrolled;
  // The page itself, and a click made by code (a file box opened, a download), are no place the user went to.
  if (typeof on?.closest !== 'function' || !event.isTrusted) return before;
  const target = on as Element;
  // The page's own bar: a drag or a click there scrolls.
  if (event.type === 'pointerdown') return onScrollbar(target) ? scrolled : before;
  if (event.type === 'click' && onScrollbar(target)) return before;
  if (event.type === 'keydown') {
    const { key, ctrlKey, metaKey, altKey } = event as KeyboardEvent;
    if (SCROLL_KEYS.has(key)) return scrolled;
    if (QUIET_KEYS.has(key) || ctrlKey || metaKey || altKey) return before;
  }
  // The page and the main content hold the focus when nothing else does. A click on an empty part of them is a press.
  if (event.type !== 'click' && (target.id === 'main' || target.tagName === 'BODY')) return before;
  // A press that began in a card and ended outside it was made in that card, whatever the browser gives its click to: the
  // page, or the gap between two cards. A click that a key made has no pointer (detail 0), and the last one says nothing.
  const pressed = event.type === 'click' && (event as MouseEvent).detail > 0 && down && target.contains(down) && cardOf(down) !== cardOf(target) ? down : target;
  const box = pressed.getBoundingClientRect();
  // The app moves the focus too, and gives it back with no scroll to a user who scrolled on: that ends nothing.
  return { on: pressed, top: box.top + scrollY, bottom: box.bottom + scrollY, scrolled: event.type === 'focusin' && before !== null && before.scrolled };
}

/** Starts the note for the whole page, dialogs included. It only listens. */
export function mountLastPress(page: Pick<Document, 'addEventListener'> = document): void {
  let down: Element | null = null;
  const note = (event: Event) => {
    last = noteOf(last, event, down);
    if (event.type === 'pointerdown') down = event.target as Element;
  };
  for (const type of ['click', 'keydown', 'focusin', 'pointerdown', 'wheel', 'touchmove']) page.addEventListener(type, note, { capture: true, passive: true });
}
