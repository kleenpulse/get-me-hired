// Where the keyboard's focus stands. Kept apart from the screens' helpers so the first load (components/ui.tsx)
// pays for nothing else.

/** True when the focus has fallen to the page: nothing holds it, or the page itself does. */
export function focusFell(active: Element | null, body: Element | null): boolean {
  return active === null || active === body;
}
