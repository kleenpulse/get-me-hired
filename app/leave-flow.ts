// Leaving a screen that holds unsaved words: the decisions behind a click on a
// link and the browser's Back and Forward. Plain code with no window and no
// React, so a test runs the code that ships; app/router.tsx gives it the
// browser's history as three functions.
//
// The rules:
// - With no guard, or a move inside one screen, it moves at once, as before.
// - Back and Forward can't be stopped, only undone. With a guard, the address
//   is put back before the listener returns, so no screen ever sees the change,
//   and one ask opens. Yes moves to where the user was going; no stays.
// - One ask at a time. A click or a Back while it is open is dropped: the open
//   dialog is the answer to the first try, so the first target wins.
// - The ask's answer decides even when its guard stops meanwhile (the form was
//   saved or closed), and a yes moves only while the address is still the one
//   it was asked on.

/** The browser's history, as the flow needs it. */
export interface HistoryPort {
  /** The address now. */
  path(): string;
  /** Writes an address without telling the screens: used to put one back. */
  push(path: string): void;
  /** Moves to an address and tells the screens. */
  show(path: string): void;
}

/** The leave guards, as the flow needs them (app/leave-guards.ts). */
export interface FlowGuards {
  has(): boolean;
  /** Asks the newest guard. True: fine to leave. */
  ask(origin: Element | null): Promise<boolean>;
}

export type NavigateResult = 'moved' | 'stayed' | 'busy' | 'same';

export interface LeaveFlow {
  /** Called by the popstate listener, first and synchronously. 'undone': the address was put back; stop the event. */
  onPopState(): 'pass' | 'undone';
  /** A move the app makes, like a link click. */
  navigate(path: string, origin?: Element | null): Promise<NavigateResult>;
}

export function createLeaveFlow(port: HistoryPort, routeOf: (path: string) => string, guards: FlowGuards): LeaveFlow {
  // The address the screens show.
  let shown = port.path();
  let asking = false;

  /** Asks once, then moves to `target` on a yes, if nothing else moved meanwhile. */
  const askThenMove = async (target: string, origin: Element | null): Promise<'moved' | 'stayed'> => {
    asking = true;
    const from = shown;
    let yes = false;
    try {
      yes = await guards.ask(origin);
    } finally {
      asking = false;
    }
    // In the app this address check can't fire today: every move goes through this flow, a Back during the ask is
    // put back, and router.tsx's path() is the pathname alone, so a hash move doesn't change it. It guards a move
    // made outside the flow.
    if (!yes || port.path() !== from) return 'stayed';
    shown = target;
    port.show(target);
    return 'moved';
  };

  return {
    onPopState() {
      const target = port.path();
      if (routeOf(target) === routeOf(shown) || (!asking && !guards.has())) {
        shown = target;
        return 'pass';
      }
      port.push(shown);
      if (!asking) void askThenMove(target, null);
      return 'undone';
    },

    async navigate(path, origin = null) {
      if (routeOf(port.path()) === routeOf(path)) return 'same';
      if (asking) return 'busy';
      if (!guards.has()) {
        shown = path;
        port.show(path);
        return 'moved';
      }
      return askThenMove(path, origin);
    },
  };
}
