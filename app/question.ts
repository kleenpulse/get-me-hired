// A question the app asks, inside the page or in a dialog, whose yes sends, changes or deletes something.
//
// The press that opened it can be followed by a second one that was never an answer: a double click, or a double tap,
// on a button whose place the question's own button took. So a press counts as a yes only once the question has been
// open long enough to be seen. The question stays open meanwhile, and the next press answers it. Take the opening's
// time right after it is shown, and one for each opening.

/** How long a question is open before a press can answer it. A double click is at most half a second on Windows by default. */
export const SEEN_AFTER_MS = 600;

/** Whether a press made at `pressedAt` can be an answer to a question opened at `openedAt`, both on the page's own clock. */
export function isAnswer(openedAt: number, pressedAt: number): boolean {
  return pressedAt - openedAt >= SEEN_AFTER_MS;
}
