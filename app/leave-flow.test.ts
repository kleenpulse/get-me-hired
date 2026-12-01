// Leaving a screen with unsaved words (app/leave-flow.ts), with a fake history and fake guards: the code router.tsx
// runs, without a window. A Back is the browser moving the address, then the popstate listener calling onPopState.

import { describe, expect, it } from 'vitest';
import { createLeaveFlow, type FlowGuards, type HistoryPort } from './leave-flow';

/** The browser's history: the address, and every write the flow made, in order. */
function fakeHistory(start: string) {
  const state = { at: start, writes: [] as string[] };
  const port: HistoryPort = {
    path: () => state.at,
    push: (path) => {
      state.at = path;
      state.writes.push(`put back ${path}`);
    },
    show: (path) => {
      state.at = path;
      state.writes.push(`show ${path}`);
    },
  };
  return { state, port };
}

/** Guards whose one ask is answered by the test. */
function fakeGuards(guarded = true) {
  const state = { guarded, asks: 0, origins: [] as (Element | null)[], answer: (_yes: boolean) => undefined as void };
  const guards: FlowGuards = {
    has: () => state.guarded,
    ask: (origin) => {
      state.asks += 1;
      state.origins.push(origin);
      return new Promise<boolean>((resolve) => (state.answer = resolve));
    },
  };
  return { state, guards };
}

/** One screen per path; a hash stays on the same screen. */
const routeOf = (path: string) => path.split('#')[0] ?? path;

/** Lets the flow's awaits run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(start = '/bank', guarded = true) {
  const history = fakeHistory(start);
  const ask = fakeGuards(guarded);
  const flow = createLeaveFlow(history.port, routeOf, ask.guards);
  /** The user presses Back (or Forward) to `path`: the browser moves, then the listener runs. */
  const back = (path: string) => {
    history.state.at = path;
    return flow.onPopState();
  };
  return { history: history.state, ask: ask.state, flow, back };
}

describe('Back and Forward with unsaved words', () => {
  it('(a) puts the address back before the listener returns, so no screen sees the change, and opens one ask', () => {
    const { history, ask, back } = setup();
    expect(back('/')).toBe('undone');
    expect(history.writes).toEqual(['put back /bank']);
    expect(history.at).toBe('/bank');
    expect(ask.asks).toBe(1);
    // Back has no control to grow from.
    expect(ask.origins).toEqual([null]);
  });

  it('(b) moves to where the user was going on a yes, once', async () => {
    const { history, ask, back } = setup();
    back('/');
    ask.answer(true);
    await settle();
    expect(history.writes).toEqual(['put back /bank', 'show /']);
    expect(history.at).toBe('/');
  });

  it('(c) stays on a no: nothing moves, and the guard is still there for the next try', async () => {
    const { history, ask, back } = setup();
    back('/');
    ask.answer(false);
    await settle();
    expect(history.writes).toEqual(['put back /bank']);
    expect(history.at).toBe('/bank');
    expect(ask.guarded).toBe(true);
    expect(back('/')).toBe('undone');
    expect(ask.asks).toBe(2);
  });

  it('(d) puts back a second Back while the ask is open, asks nothing more, and the first target wins', async () => {
    const { history, ask, back } = setup('/bank');
    back('/');
    expect(back('/history')).toBe('undone');
    expect(history.at).toBe('/bank');
    expect(ask.asks).toBe(1);
    ask.answer(true);
    await settle();
    expect(history.writes).toEqual(['put back /bank', 'put back /bank', 'show /']);
    expect(history.at).toBe('/');
  });

  it('(e) does nothing on a link click while the ask is open', async () => {
    const { history, ask, back, flow } = setup();
    back('/');
    expect(await flow.navigate('/data')).toBe('busy');
    expect(history.writes).toEqual(['put back /bank']);
    expect(ask.asks).toBe(1);
  });

  it('(f) moves nowhere on a yes when something else changed the address during the ask', async () => {
    const { history, ask, back } = setup();
    back('/');
    history.at = '/settings';
    ask.answer(true);
    await settle();
    expect(history.writes).toEqual(['put back /bank']);
    expect(history.at).toBe('/settings');
  });

  it('(g) with no guard, lets Back through and moves a link at once, as before', () => {
    const { history, ask, back, flow } = setup('/bank', false);
    expect(back('/')).toBe('pass');
    void flow.navigate('/data');
    // Synchronous: the move is made before navigate's promise settles.
    expect(history.writes).toEqual(['show /data']);
    expect(ask.asks).toBe(0);
  });

  it('(h) still decides on the answer when the guard stopped during its own ask, and a yes moves', async () => {
    const { history, ask, back } = setup();
    back('/');
    // The form was saved while the dialog was open.
    ask.guarded = false;
    ask.answer(true);
    await settle();
    expect(history.writes).toEqual(['put back /bank', 'show /']);
    expect(history.at).toBe('/');
  });

  it('follows a Back made with no guard, so the next guarded Back is put back to the right address', () => {
    const { history, ask, back } = setup('/bank', false);
    back('/');
    ask.guarded = true;
    expect(back('/history')).toBe('undone');
    expect(history.writes).toEqual(['put back /']);
    expect(history.at).toBe('/');
  });

  it('never asks for a move inside the same screen', async () => {
    const { history, ask, back, flow } = setup();
    expect(back('/bank#import')).toBe('pass');
    expect(await flow.navigate('/bank')).toBe('same');
    expect(history.writes).toEqual([]);
    expect(ask.asks).toBe(0);
  });
});

describe('a link click with unsaved words', () => {
  it('asks from the clicked link, and moves on a yes', async () => {
    const { history, ask, flow } = setup();
    const link = { tagName: 'A' } as unknown as Element;
    const moving = flow.navigate('/data', link);
    expect(ask.origins).toEqual([link]);
    expect(history.writes).toEqual([]);
    ask.answer(true);
    expect(await moving).toBe('moved');
    expect(history.writes).toEqual(['show /data']);
  });

  it('stays on a no', async () => {
    const { history, ask, flow } = setup();
    const moving = flow.navigate('/data');
    ask.answer(false);
    expect(await moving).toBe('stayed');
    expect(history.writes).toEqual([]);
    expect(history.at).toBe('/bank');
  });
});
