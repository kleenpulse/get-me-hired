// The guards that ask before leaving a screen with unsaved work. Plain code with
// no window and no React, so a test can reach it; app/leave-flow.ts asks it
// before a move between screens, one ask at a time.
//
// The contract for a caller: register only while there is something to lose,
// and stop in the effect's cleanup, so no guard outlives its form.
//
// Each guard is an entry of its own. Stopping one removes only that entry,
// wherever it sits, so a form saved never leaves another form's words unguarded
// (a single slot did: the last one in replaced the rest, and the first one out
// cleared them all). Leaving asks the top entry only, once: the newest
// registered, which is the newest thing typed, or a guard whose effect ran again.

import type { Route } from './router';

/** Resolves true when it is fine to leave, after asking the user in the app's dialog (askLeave). */
export type LeaveGuard = (origin: Element | null) => Promise<boolean>;

const guards: { guard: LeaveGuard; screen: Route }[] = [];

/** Registers a guard for a screen. The returned function removes it, once; calling it again does nothing. */
export function setLeaveGuard(guard: LeaveGuard, screen: Route): () => void {
  const entry = { guard, screen };
  guards.push(entry);
  return () => {
    const at = guards.indexOf(entry);
    if (at !== -1) guards.splice(at, 1);
  };
}

/** The screen that has unsaved changes right now (the newest guard's), or `null`. */
export function unsavedScreen(): Route | null {
  return guards.at(-1)?.screen ?? null;
}

/** True while some screen holds unsaved words. */
export function hasGuard(): boolean {
  return guards.length > 0;
}

/** True when it is fine to leave: no guard, or the newest guard says so. Only that one is asked. */
export function mayLeave(origin: Element | null = null): Promise<boolean> {
  const top = guards.at(-1);
  return top ? top.guard(origin) : Promise.resolve(true);
}
