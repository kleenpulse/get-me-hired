// A double click presses once, unless it stays on the same thing.
//
// A press can change what stands under the pointer: the row goes and the next one takes its place, a dialog or a list of
// options opens or closes, a button becomes another one. The second press of a double click, or of a double tap, then
// falls on something the user never aimed at. On the X of a list it removed the next entry too, with no Undo.
//
// So a press is stopped when it comes right after another one, at the same place, and what was pressed there is not
// there any more. The same thing pressed twice (an arrow, a checkbox, a word selected by a double click) is as the
// browser gives it, and so is a neighbour the pointer went to while the page stayed as it was. A press can go down on
// one thing and come up on another (a slip, words selected by dragging, an option chosen with the button held down), so
// both ends are looked at, each with what stood there then.
//
// It is decided as the pointer goes down, not at the click: the browser gives the focus then, and the next X would have
// it, one Enter away. The keyboard has a rule of its own (held-enter.ts).
//
// The time is the one a question has to be seen before a press is its answer (question.ts), since this is the same case:
// something new stands under the pointer. What it costs: someone who clears a list with the pointer still, faster than
// one press in 0.6 s, has presses skipped, and nothing says so.

import { isAnswer } from './question';

/** How far apart the two presses of a double click are at most, in px. A finger is less exact than a mouse. */
const NEAR = 24;

const CONTROLS = 'button, a, input, select, textarea, label, summary, [role="option"], [role="tab"], [role="menuitem"], [draggable="true"]';

/** The page's own scrollbar (scrollbar.ts). It brings its thumb under the pointer on purpose. */
const SCROLLBAR = '.scrollbar';

/** A place on the screen, and the thing that stood there. Null outside the window. */
interface Spot {
  on: Element | null;
  x: number;
  y: number;
}

/** A press the page took: the thing it went down on, what that thing was then, and where and when it came up. */
export interface Press extends Spot {
  on: Element;
  as: string;
  end: Spot;
  at: number;
}

/** What stands at a place of the screen now, as `document.elementFromPoint` gives it. */
type Under = (x: number, y: number) => Element | null;

const thingAt = (target: Element) => target.closest(CONTROLS) ?? target;

const spotAt = (x: number, y: number, under: Under): Spot => {
  const there = under(x, y);
  return { on: there && thingAt(there), x, y };
};

/**
 * What a control is, beside being the same element: a list whose rows have no id gives the next entry the element of the
 * one that left. Its name tells most of them apart. `data-one-of`, the count of the list, tells the rest: an X that is
 * named by its row's number, and two entries that say the same.
 */
function asOf(thing: Element): string {
  if (!thing.matches(CONTROLS)) return '';
  return JSON.stringify([thing.getAttribute('aria-label') ?? thing.textContent, thing.getAttribute('data-one-of')]);
}

/** A press as it goes down on `target`: until it comes up, it ends where it began. */
export function pressOn(target: Element, x: number, y: number, at: number): Press {
  const on = thingAt(target);
  return { on, as: asOf(on), x, y, end: { on, x, y }, at };
}

/**
 * The same press once it came up. What stands there is asked, never the event's target: a finger's is what it went down
 * on, wherever it is lifted.
 */
export const pressUp = (press: Press, x: number, y: number, at: number, under: Under): Press => ({ ...press, end: spotAt(x, y, under), at });

/** True for a press on what slid under the pointer since the last one: the thing at either end of it stands there no more. */
export function slidUnder(last: Press | null, press: Press, under: Under): boolean {
  if (!last || isAnswer(last.at, press.at)) return false;
  if (Math.hypot(press.x - last.end.x, press.y - last.end.y) > NEAR) return false;
  if (press.on === last.on) return press.as !== last.as;
  return [last, last.end].some(({ on, x, y }) => spotAt(x, y, under).on !== on);
}

type Page = Pick<Window, 'addEventListener'> & { document: Pick<Document, 'elementFromPoint'> };

/** Starts the rule for the whole page, dialogs included. On the window, so it hears a press before any other listener. */
export function mountSecondPress(page: Page = window): void {
  let last: Press | null = null;
  let stopped = false;

  const under: Under = (x, y) => page.document.elementFromPoint(x, y);
  const listen = (type: string, heard: (event: PointerEvent) => void) => page.addEventListener(type, heard as EventListener, { capture: true });
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  listen('pointerdown', (event) => {
    // A second finger is no part of a double tap, and another button of the mouse none of a double click.
    if (!event.isPrimary) return;
    stopped = false;
    if (event.button !== 0) return;
    // The page's bar: a click on its track, then a drag of the thumb that came there. Whoever presses it moves the page
    // themselves, so what stands elsewhere after it is no surprise either.
    if ((event.target as Element).closest(SCROLLBAR)) {
      last = null;
      return;
    }
    const press = pressOn(event.target as Element, event.clientX, event.clientY, event.timeStamp);
    stopped = slidUnder(last, press, under);
    // One that is stopped isn't kept: the time runs from the press the page took, so the next real one is never far.
    if (stopped) event.stopImmediatePropagation();
    else last = press;
  });
  listen('pointerup', (event) => {
    if (!event.isPrimary) return;
    if (stopped) event.stopImmediatePropagation();
    // The page changes as a press ends, so this is heard while it is still as the user saw it.
    else if (last && event.button === 0) last = pressUp(last, event.clientX, event.clientY, event.timeStamp, under);
  });
  // The rest of the press goes with it, the focus included.
  for (const type of ['mousedown', 'mouseup']) listen(type, (event) => stopped && stop(event));
  // Its last event. A click that a key or the code makes has no pointer (detail 0) and is never stopped.
  listen('click', (event) => {
    if (stopped && event.detail > 0) stop(event);
    stopped = false;
  });
  // A finger that went on to scroll pressed nothing, and moved the page itself.
  listen('pointercancel', () => {
    last = null;
    stopped = false;
  });
}
