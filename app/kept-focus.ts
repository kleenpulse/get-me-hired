// A press never drops the focus on the page (DESIGN.md, Focus).
//
// A button that goes off while its change is saved drops the focus, and one that leaves the page with its change takes
// the focus with it. The next Tab would then start from the top of the page, and a screen reader loses its place. So the
// part of a card where the press was made looks after each draw, and gives a focus that fell back: to the control that
// was pressed once it works again, else to a stand-in, the card's title.
//
// A focus is given back only when it fell. One the user moved, or let go of, is theirs.
//
// Which wins after a save that was refused: the line that says why, where it takes a lost focus (`takeLostFocus` in
// components/ui.tsx). It does so as it is drawn, in the same draw that turns the button on again and before this looks,
// so by then the focus is on the line, and stays there.

import { useEffect, useLayoutEffect, useRef, type FocusEvent } from 'react';
import { focusFell, focusLeft, focusLost } from './focus';
import { focusAndShow } from './said';

/** What has become of the control that held the focus: nothing held it, it can be used, it is off, or it left the page. */
export type Held = 'nothing' | 'on' | 'off' | 'gone';

export function heldNow(control: { isConnected: boolean; disabled?: unknown } | null): Held {
  if (!control) return 'nothing';
  if (!control.isConnected) return 'gone';
  return control.disabled === true ? 'off' : 'on';
}

/**
 * True when a blur leaves the note of what held the focus as it is: the window was left (the page has its place again on
 * the way back), or the control went off and the focus fell to the page. Any other blur is the user's own.
 */
export function keptOnBlur(target: EventTarget, active: Element | null, body: Element | null): boolean {
  if (!focusLeft(target, active)) return true;
  return (target as { disabled?: unknown }).disabled === true && focusFell(active, body);
}

/**
 * Where the focus goes after a draw. `standIn` says whether there is anything to stand in: with none drawn, the card
 * itself has gone, and nothing is done.
 */
export function whereNow({ lost, held, busy, standIn }: { lost: boolean; held: Held; busy: boolean; standIn: boolean }): 'stay' | 'wait' | 'control' | 'stand-in' {
  if (!lost || held === 'nothing' || !standIn) return 'stay';
  if (busy) return 'wait';
  return held === 'on' ? 'control' : 'stand-in';
}

/**
 * Spread what this returns on the element that holds the controls to look after. Leave out the X of a list: the next one
 * can stand in its place, and a second press would remove that unread. Its own code gives the focus to words.
 */
export function useKeptFocus({
  standIn,
  busy = false,
  said,
}: {
  /** What takes the focus when the control is gone or stays off: the card's title. Never a field, never a button that deletes. */
  standIn: () => HTMLElement | null | undefined;
  /** While true the control may still come back: nothing moves. */
  busy?: boolean;
  /** The words the press said, brought on the screen beside what takes the focus. */
  said?: () => HTMLElement | null | undefined;
}) {
  const held = useRef<HTMLElement | null>(null);
  const part = useRef<HTMLElement | null>(null);

  // No list of deps: any draw can turn a button off or take it away. With the focus where it was it does nothing.
  useLayoutEffect(() => {
    const lost = focusLost(document.activeElement, document.body);
    // Noted only while it is true: an old note must never take the focus at a later draw.
    if (!lost && document.activeElement !== held.current) held.current = null;
    const instead = standIn();
    const where = whereNow({ lost, held: heldNow(held.current), busy, standIn: !!instead });
    if (where === 'control') focusAndShow(held.current, said?.(), part.current);
    if (where === 'stand-in') focusAndShow(instead, said?.(), part.current);
  });

  // The control is off, so the focus is on the page already, and no blur tells what the user did then. They pressed on an
  // empty part of the page: they let go. They went to another control, which may be off by now as well: they moved on.
  // Nothing moves here when the save lands. A drag of the page's bar, or a swipe, is neither.
  useEffect(() => {
    const letGo = (event: Event) => {
      const on = event.target as Element;
      if (held.current?.contains(on) || on.closest?.('.scrollbar')) return;
      // A focus that comes to another control of this part is noted right after this, below.
      if (event.type === 'focusin' || focusLost(document.activeElement, document.body)) held.current = null;
    };
    for (const type of ['click', 'focusin']) document.addEventListener(type, letGo, { capture: true });
    return () => {
      for (const type of ['click', 'focusin']) document.removeEventListener(type, letGo, { capture: true });
    };
  }, []);

  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      held.current = event.target;
      part.current = event.currentTarget;
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!keptOnBlur(event.target, document.activeElement, document.body)) held.current = null;
    },
  };
}
