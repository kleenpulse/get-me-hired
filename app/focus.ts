// Where the keyboard's focus stands. Kept apart from the screens' helpers so the first load (components/ui.tsx)
// pays for nothing else.

/** True when the focus has fallen to the page: nothing holds it, or the page itself does. */
export function focusFell(active: Element | null, body: Element | null): boolean {
  return active === null || active === body;
}

/**
 * True when the focus is where no key can use it: it fell to the page, or the control holding it went disabled.
 * Chrome drops the focus from a button that goes disabled; a browser that leaves it there has lost it as well.
 * A control that only says it is disabled (`aria-disabled`) still holds the focus, and is not counted.
 */
export function focusLost(active: Element | null, body: Element | null): boolean {
  return focusFell(active, body) || (active as { disabled?: unknown }).disabled === true;
}

/**
 * True when a blur means the focus left `target` for another place on the page, or for none. False when the window was
 * left: the page keeps its place then, and has it again on the way back.
 */
export function focusLeft(target: EventTarget, active: Element | null): boolean {
  return active !== target;
}
