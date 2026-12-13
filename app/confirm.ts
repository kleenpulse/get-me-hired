// Asking before an action, in the app's own dialog instead of window.confirm.
// Plain code with no React, so a test can reach it; components/ConfirmDialog.tsx
// is the host that draws the one request open at a time.
//
// The rules:
// - No host means no: an ask with nothing to show it resolves false, never a
//   silent yes.
// - One at a time, first come first asked: a second ask waits for the first.
// - Every way a request ends without the yes button is a no. The host calls
//   `answer` once; `dropAll` (a screen left, the host gone) answers every open
//   and waiting ask with no.
// - The page keeps running while the dialog is open (window.confirm froze it),
//   so a sentence can go stale before the yes. `askThenAct` asks again when the
//   action finds its sentence changed, and never does more than the sentence
//   said yes to.

import { strings } from './strings';

export type ConfirmTone = 'destructive' | 'plain';

export interface ConfirmRequest {
  title: string;
  body: string;
  /** The yes button's verb, like "Delete". */
  confirm: string;
  /** The no button's words. Left out, "Cancel". */
  keep?: string;
  tone: ConfirmTone;
  /** Where the dialog grows from: the clicked control's box, or null for a plain pop. */
  origin: DOMRect | null;
  /**
   * The control that asked, to give the focus back to: the one passed, else the focused one. A click doesn't
   * focus a button in Safari or in Firefox on a Mac, so the focused element alone can be the page itself.
   */
  returnTo: Element | null;
}

/** Shows one request. It calls `answer` once, with true only for the yes button. */
export type ConfirmHost = (request: ConfirmRequest, answer: (yes: boolean) => void) => void;

interface Pending {
  request: ConfirmRequest;
  resolve: (yes: boolean) => void;
  done: boolean;
}

let host: ConfirmHost | null = null;
let open: Pending | null = null;
const waiting: Pending[] = [];

function finish(pending: Pending, yes: boolean): void {
  if (pending.done) return;
  pending.done = true;
  if (open === pending) open = null;
  pending.resolve(yes);
}

function next(): void {
  if (open || !host) return;
  const pending = waiting.shift();
  if (!pending) return;
  open = pending;
  host(pending.request, (yes) => {
    finish(pending, yes);
    next();
  });
}

/** Registers the host. The returned function removes it and answers every ask no. */
export function setConfirmHost(show: ConfirmHost): () => void {
  host = show;
  next();
  return () => {
    if (host !== show) return;
    host = null;
    dropAll();
  };
}

/** Answers the open ask and every waiting one with no: the screen was left, or the host is gone. */
export function dropAll(): void {
  const all = [...(open ? [open] : []), ...waiting.splice(0)];
  for (const pending of all) finish(pending, false);
}

/** The focused element, unless it is the page itself (or there is no document). */
function focused(): Element | null {
  if (typeof document === 'undefined') return null;
  const element = document.activeElement;
  return element && element !== document.body ? element : null;
}

/** The box to grow from and the control to give the focus back to, from what the caller passed. */
function originOf(from: Element | DOMRect | null | undefined): { origin: DOMRect | null; returnTo: Element | null } {
  if (from && 'getBoundingClientRect' in from) {
    // Gone from the page (another tab's save replaced the screen before an ask again): its box is all zeros,
    // so grow from nowhere, and give the focus back to what holds it now.
    if (!from.isConnected) return { origin: null, returnTo: focused() };
    return { origin: from.getBoundingClientRect(), returnTo: from };
  }
  if (from) return { origin: from, returnTo: focused() };
  if (from === null) return { origin: null, returnTo: focused() };
  const element = focused();
  return { origin: element ? element.getBoundingClientRect() : null, returnTo: element };
}

export interface ConfirmOptions extends Omit<ConfirmRequest, 'origin' | 'returnTo' | 'tone'> {
  tone?: ConfirmTone;
  /** The clicked control (or its box). Left out, the focused element's box; null, a plain pop. */
  origin?: Element | DOMRect | null;
}

/** Asks in the app's dialog. True only when the user picked the yes button. */
export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  const { origin, tone = 'plain', ...rest } = options;
  if (!host) return Promise.resolve(false);
  return new Promise((resolve) => {
    waiting.push({ request: { ...rest, tone, ...originOf(origin) }, resolve, done: false });
    next();
  });
}

/** What an action did after a yes: done, refused (already said by the screen), or found its sentence changed. */
export type ActOutcome = { kind: 'done' } | { kind: 'refused' } | { kind: 'changed'; body: string };

/** How many times a changing sentence is asked again before the app stops and says so. */
export const MAX_ASKS = 3;

/**
 * Asks with `body`, then runs `act`, which checks the sentence against the
 * newest data in the same step as the change and does nothing when it differs.
 * A changed sentence is asked again, up to MAX_ASKS asks in all. "no" means the
 * user said no; "too-often" means it kept changing and nothing was done.
 */
export async function askThenAct(
  ask: (body: string) => Promise<boolean>,
  body: string,
  act: (shown: string) => Promise<ActOutcome>,
): Promise<'done' | 'refused' | 'no' | 'too-often'> {
  let shown = body;
  for (let asks = 1; ; asks++) {
    if (!(await ask(shown))) return 'no';
    const outcome = await act(shown);
    if (outcome.kind !== 'changed') return outcome.kind;
    if (asks >= MAX_ASKS) return 'too-often';
    shown = outcome.body;
  }
}

/**
 * A decided dialog's last resort: takes away its shrinking ghost `ms` later if the shrink never ended, but only
 * while request `id`'s ghost is still the one shown. A newer request's ghost (an ask again, decided at once) must
 * never be taken away by a timer left from the old one. Returns the cancel, for when the ghost goes on its own.
 */
export function fallbackClose(id: number, openId: () => number | null, close: () => void, ms: number): () => void {
  const timer = setTimeout(() => {
    if (openId() === id) close();
  }, ms);
  return () => clearTimeout(timer);
}

/**
 * Asks before typed words are lost: leaving a screen, switching a tab or a form, or a form's own Cancel
 * ('discard'). The body is the screen's own sentence. True: go ahead; every other answer keeps the words.
 */
export function askLeave(body: string, origin?: Element | DOMRect | null, verb: 'leave' | 'discard' = 'leave'): Promise<boolean> {
  const words = strings.confirm.leave;
  return askConfirm({ title: words.title, body, confirm: verb === 'discard' ? words.discard : words.verb, keep: words.keep, tone: 'destructive', origin });
}
