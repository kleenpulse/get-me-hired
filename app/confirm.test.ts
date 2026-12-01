import { afterEach, describe, expect, it, vi } from 'vitest';
import { askConfirm, askThenAct, dropAll, fallbackClose, MAX_ASKS, setConfirmHost, type ConfirmRequest } from './confirm';

// A fake host: it keeps what it was shown and lets the test answer, or drop the request without an answer.
function fakeHost() {
  const shown: { request: ConfirmRequest; answer: (yes: boolean) => void }[] = [];
  const stop = setConfirmHost((request, answer) => shown.push({ request, answer }));
  return { shown, stop };
}

const ask = (title: string) => askConfirm({ title, body: `${title}?`, confirm: 'Delete', origin: null });

let stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  dropAll();
});

describe('askConfirm', () => {
  it('says no when nothing can show the dialog, never a silent yes', async () => {
    expect(await ask('Delete it')).toBe(false);
  });

  it('is true only for the yes button, and false for any other answer', async () => {
    const host = fakeHost();
    stops.push(host.stop);
    const yes = ask('One');
    host.shown[0]!.answer(true);
    expect(await yes).toBe(true);
    const no = ask('Two');
    host.shown[1]!.answer(false);
    expect(await no).toBe(false);
  });

  it('shows one request at a time, first come first asked', async () => {
    const host = fakeHost();
    stops.push(host.stop);
    const first = ask('First');
    const second = ask('Second');
    expect(host.shown.map((item) => item.request.title)).toEqual(['First']);
    host.shown[0]!.answer(false);
    expect(await first).toBe(false);
    expect(host.shown.map((item) => item.request.title)).toEqual(['First', 'Second']);
    host.shown[1]!.answer(true);
    expect(await second).toBe(true);
  });

  it('takes only the first answer: a second call, as from a close event after a click, changes nothing', async () => {
    const host = fakeHost();
    stops.push(host.stop);
    const asked = ask('Once');
    host.shown[0]!.answer(true);
    host.shown[0]!.answer(false);
    expect(await asked).toBe(true);
  });

  it('answers the open and every waiting ask no when the screen is left, and asks again afterwards', async () => {
    const host = fakeHost();
    stops.push(host.stop);
    const asks = [ask('A'), ask('B'), ask('C')];
    dropAll();
    expect(await Promise.all(asks)).toEqual([false, false, false]);
    // The dropped request's late answer is ignored.
    host.shown[0]!.answer(true);
    const after = ask('D');
    expect(host.shown.at(-1)?.request.title).toBe('D');
    host.shown.at(-1)!.answer(true);
    expect(await after).toBe(true);
  });

  it('answers every ask no when the host goes away, and no after that', async () => {
    const host = fakeHost();
    const asks = [ask('A'), ask('B')];
    host.stop();
    expect(await Promise.all(asks)).toEqual([false, false]);
    expect(await ask('C')).toBe(false);
  });

  it('a host that ends a request without a choice (a close event) lets the next one through', async () => {
    const host = fakeHost();
    stops.push(host.stop);
    const first = ask('Escaped');
    const second = ask('Next');
    host.shown[0]!.answer(false);
    expect(await first).toBe(false);
    expect(host.shown[1]?.request.title).toBe('Next');
    host.shown[1]!.answer(true);
    expect(await second).toBe(true);
  });

  it('keeps the plain tone unless told, and a given box as the origin', async () => {
    const host = fakeHost();
    stops.push(host.stop);
    const box = { x: 1, y: 2, width: 3, height: 4, top: 2, left: 1, right: 4, bottom: 6, toJSON: () => ({}) } as DOMRect;
    void askConfirm({ title: 'T', body: 'B', confirm: 'Go', origin: box });
    void askConfirm({ title: 'T', body: 'B', confirm: 'Go', tone: 'destructive', origin: null });
    host.shown[0]!.answer(false);
    expect(host.shown[0]?.request).toMatchObject({ tone: 'plain', origin: box });
    expect(host.shown[1]?.request).toMatchObject({ tone: 'destructive', origin: null });
  });

  it('grows from a passed control and gives the focus back to it, even when the click focused nothing', async () => {
    const host = fakeHost();
    stops.push(host.stop);
    const box = { x: 5, y: 6, width: 7, height: 8, top: 6, left: 5, right: 12, bottom: 14, toJSON: () => ({}) } as DOMRect;
    const control = { isConnected: true, getBoundingClientRect: () => box } as unknown as Element;
    void askConfirm({ title: 'T', body: 'B', confirm: 'Go', origin: control });
    expect(host.shown[0]?.request.origin).toBe(box);
    expect(host.shown[0]?.request.returnTo).toBe(control);
  });

  it('pops plainly from a control that left the page, never from its all-zero box, and keeps no hold on it', async () => {
    const host = fakeHost();
    stops.push(host.stop);
    const zero = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) } as DOMRect;
    // The asking button, unmounted when another tab's save replaced its screen before the ask again.
    const gone = { isConnected: false, getBoundingClientRect: () => zero } as unknown as Element;
    void askConfirm({ title: 'T', body: 'B', confirm: 'Go', origin: gone });
    expect(host.shown[0]?.request.origin).toBeNull();
    expect(host.shown[0]?.request.returnTo).not.toBe(gone);
  });
});

describe('fallbackClose: the last-resort close of a decided dialog', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('closes the decided request when its shrink never ends', () => {
    vi.useFakeTimers();
    const close = vi.fn();
    fallbackClose(1, () => 1, close, 1000);
    vi.advanceTimersByTime(999);
    expect(close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('never closes a newer request: an ask again opened inside that second stays open', () => {
    vi.useFakeTimers();
    let open: number | null = 1;
    const close = vi.fn();
    fallbackClose(1, () => open, close, 1000);
    // The shrink ended: request 1 closed, and the ask again opened request 2 at once.
    open = 2;
    vi.advanceTimersByTime(1000);
    expect(close).not.toHaveBeenCalled();
  });

  it('never closes an unrelated ask opened inside that second (Cancel on one delete, then another)', async () => {
    vi.useFakeTimers();
    const host = fakeHost();
    stops.push(host.stop);
    // The host's ids, as ConfirmHost counts them: one per request shown.
    let open: number | null = null;
    const first = ask('Delete A');
    open = 1;
    const close = vi.fn(() => {
      host.shown[(open ?? 1) - 1]!.answer(false);
      open = null;
    });
    // Cancel on A: decided, and its shrink ended at once, so A closed normally before its fallback fired.
    fallbackClose(1, () => open, close, 1000);
    host.shown[0]!.answer(false);
    open = null;
    expect(await first).toBe(false);
    const second = ask('Delete B');
    open = 2;
    vi.advanceTimersByTime(1000);
    expect(close).not.toHaveBeenCalled();
    host.shown[1]!.answer(true);
    expect(await second).toBe(true);
  });

  it('does nothing once cancelled by a normal close, or with nothing open', () => {
    vi.useFakeTimers();
    const close = vi.fn();
    const cancel = fallbackClose(1, () => 1, close, 1000);
    cancel();
    fallbackClose(2, () => null, close, 1000);
    vi.advanceTimersByTime(5000);
    expect(close).not.toHaveBeenCalled();
  });
});

describe('askThenAct: never more than the sentence said yes to', () => {
  // A store whose sentence a test can change between the ask and the yes.
  function store(initial: number) {
    const state = { count: initial, acted: 0 };
    const sentence = () => `Delete ${state.count} things?`;
    const act = async (shown: string) => {
      if (sentence() !== shown) return { kind: 'changed' as const, body: sentence() };
      state.acted += 1;
      return { kind: 'done' as const };
    };
    return { state, sentence, act };
  }

  it('acts once when the sentence still holds', async () => {
    const s = store(2);
    expect(await askThenAct(async () => true, s.sentence(), s.act)).toBe('done');
    expect(s.state.acted).toBe(1);
  });

  it('does nothing on a no', async () => {
    const s = store(2);
    expect(await askThenAct(async () => false, s.sentence(), s.act)).toBe('no');
    expect(s.state.acted).toBe(0);
  });

  it('asks again with the new sentence when the data changed between the ask and the yes, and acts only on that', async () => {
    const s = store(2);
    const asked: string[] = [];
    const answer = async (body: string) => {
      asked.push(body);
      if (asked.length === 1) s.state.count = 5; // another tab saved while the dialog was open
      return true;
    };
    expect(await askThenAct(answer, s.sentence(), s.act)).toBe('done');
    expect(asked).toEqual(['Delete 2 things?', 'Delete 5 things?']);
    expect(s.state.acted).toBe(1);
  });

  it('does nothing when the user says no to the new sentence', async () => {
    const s = store(2);
    let asks = 0;
    const answer = async () => {
      asks += 1;
      if (asks === 1) s.state.count = 5;
      return asks === 1;
    };
    expect(await askThenAct(answer, s.sentence(), s.act)).toBe('no');
    expect(s.state.acted).toBe(0);
  });

  it(`stops after ${MAX_ASKS} asks when the sentence keeps changing, and does nothing`, async () => {
    const s = store(1);
    let asks = 0;
    const answer = async () => {
      asks += 1;
      s.state.count += 1;
      return true;
    };
    expect(await askThenAct(answer, s.sentence(), s.act)).toBe('too-often');
    expect(asks).toBe(MAX_ASKS);
    expect(s.state.acted).toBe(0);
  });

  it('passes a refusal through: the screen has said why, and nothing was done', async () => {
    expect(await askThenAct(async () => true, 'Delete it?', async () => ({ kind: 'refused' }))).toBe('refused');
  });
});
