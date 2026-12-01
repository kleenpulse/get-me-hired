// The leave guards (app/leave-guards.ts): one entry per guard, the newest asked, once.

import { afterEach, describe, expect, it } from 'vitest';
import { hasGuard, mayLeave, setLeaveGuard, unsavedScreen, type LeaveGuard } from './leave-guards';

/** A guard that counts how often it was asked and answers as told. */
function guard(answer: boolean) {
  const asked = { count: 0 };
  return {
    asked,
    fn: async () => {
      asked.count += 1;
      return answer;
    },
  };
}

const stops: (() => void)[] = [];
const set = (fn: LeaveGuard, screen: Parameters<typeof setLeaveGuard>[1]) => {
  const stop = setLeaveGuard(fn, screen);
  stops.push(stop);
  return stop;
};

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

describe('the leave guards', () => {
  it('lets the user leave with no guard, and names no screen', async () => {
    expect(await mayLeave()).toBe(true);
    expect(unsavedScreen()).toBeNull();
  });

  it('asks one guard once, and returns its answer', async () => {
    const stay = guard(false);
    set(stay.fn, 'profile');
    expect(unsavedScreen()).toBe('profile');
    expect(await mayLeave()).toBe(false);
    expect(stay.asked.count).toBe(1);
  });

  it('keeps the import\'s guard when a form on another tab is saved (the reviewer\'s sequence)', async () => {
    const importGuard = guard(false);
    const formGuard = guard(true);
    set(importGuard.fn, 'bank');
    const stopForm = set(formGuard.fn, 'bank');
    stopForm();
    // A single slot was empty here, and the waiting suggestions were left with no ask.
    expect(unsavedScreen()).toBe('bank');
    expect(await mayLeave()).toBe(false);
    expect(importGuard.asked.count).toBe(1);
    expect(formGuard.asked.count).toBe(0);
  });

  it('keeps whichever form is still typed in, in either order, and none once both stop', async () => {
    const a = guard(false);
    const b = guard(false);
    const stopA = set(a.fn, 'bank');
    const stopB = set(b.fn, 'bank');
    stopB();
    await mayLeave();
    expect([a.asked.count, b.asked.count]).toEqual([1, 0]);
    const stopB2 = set(b.fn, 'bank');
    stopA();
    await mayLeave();
    expect([a.asked.count, b.asked.count]).toEqual([1, 1]);
    stopB2();
    expect(await mayLeave()).toBe(true);
    expect(unsavedScreen()).toBeNull();
  });

  it('asks only the newest guard, never two', async () => {
    const older = guard(false);
    const newer = guard(true);
    set(older.fn, 'applications');
    set(newer.fn, 'applications');
    expect(await mayLeave()).toBe(true);
    expect([older.asked.count, newer.asked.count]).toEqual([0, 1]);
  });

  it('removes only its own entry, wherever it sits, and a second stop does nothing', async () => {
    const one = guard(true);
    const two = guard(true);
    const three = guard(false);
    const stopOne = set(one.fn, 'bank');
    const stopTwo = set(two.fn, 'bank');
    set(three.fn, 'bank');
    stopTwo();
    stopTwo();
    expect(await mayLeave()).toBe(false);
    expect(three.asked.count).toBe(1);
    stopOne();
    stopOne();
    expect(await mayLeave()).toBe(false);
    expect(three.asked.count).toBe(2);
    expect(one.asked.count).toBe(0);
  });

  it('gives the same guard registered twice two entries, each removed by its own stop', async () => {
    const same = guard(false);
    const first = set(same.fn, 'bank');
    const second = set(same.fn, 'bank');
    first();
    expect(await mayLeave()).toBe(false);
    second();
    expect(await mayLeave()).toBe(true);
  });

  it('is empty once every guard has stopped, so a screen with nothing typed never asks', async () => {
    const asked = guard(false);
    const stoppers = [set(asked.fn, 'bank'), set(asked.fn, 'profile'), set(asked.fn, 'applications')];
    for (const stop of [stoppers[1], stoppers[0], stoppers[2]]) stop?.();
    expect(unsavedScreen()).toBeNull();
    expect(await mayLeave()).toBe(true);
    expect(asked.asked.count).toBe(0);
  });

  it('says whether any guard is set, and a guard stopped during its own ask still gives its answer', async () => {
    expect(hasGuard()).toBe(false);
    let answer: (yes: boolean) => void = () => undefined;
    const stop = set(() => new Promise<boolean>((resolve) => (answer = resolve)), 'bank');
    expect(hasGuard()).toBe(true);
    const asked = mayLeave();
    // The form was saved while the dialog was open.
    stop();
    expect(hasGuard()).toBe(false);
    answer(true);
    expect(await asked).toBe(true);
  });
});
