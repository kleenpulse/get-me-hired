import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyData, type AppData } from './data';
import { NewerDataError, revisionOf, StaleDataError, StaleRecordError } from './storage';
import { needsRekey, TabSync, type SyncStorage } from './tab-sync';

/** One stored record shared by "tabs", with saveData's check: write only over the revision you have. */
function sharedStorage(initial: AppData | null) {
  let record: AppData | null = initial;
  let gate: Promise<void> = Promise.resolve();
  let newer = false;
  let saves = 0;
  let failing = 0;
  let unreadable = 0;
  const storage: SyncStorage = {
    load: async () => {
      await gate;
      if (unreadable > 0) {
        unreadable -= 1;
        throw new Error('The read failed');
      }
      // Like loadData on a record stamped with a version this app doesn't read.
      if (newer) throw new NewerDataError();
      return record;
    },
    save: async (data, base) => {
      saves += 1;
      if (failing > 0) {
        failing -= 1;
        throw new Error('The save failed');
      }
      if (revisionOf(record) !== base) throw new StaleDataError();
      record = { ...data, revision: base + 1 };
      return base + 1;
    },
  };
  return {
    storage,
    record: () => record,
    /** How many times a save reached storage. */
    saves: () => saves,
    /** The next `count` saves fail for a reason that isn't another tab (a plain Error), as a broken store would. */
    failSaves: (count: number) => {
      failing = count;
    },
    /** The next `count` reads fail, as when the browser won't open the store. */
    failReads: (count: number) => {
      unreadable = count;
    },
    /** Another tab, running a newer app, saves data in a format this one can't read. */
    newerTabSaves: () => {
      record = { ...(record ?? emptyData()), formatVersion: 99, revision: revisionOf(record) + 1 };
      newer = true;
    },
    /** Everything is deleted, here (as the work of `clear`) or in another tab. */
    empty: async () => {
      record = null;
    },
    /** Another tab saves. */
    otherTabSaves: (change: Partial<AppData>) => {
      record = { ...(record ?? emptyData()), ...change, revision: revisionOf(record) + 1 };
    },
    /** Holds reads until `release` is called, like a slow IndexedDB read. */
    holdReads: () => {
      let release = () => {};
      gate = new Promise((done) => {
        release = done;
      });
      return () => release();
    },
  };
}

function tab(storage: SyncStorage) {
  const shown: AppData[] = [];
  const deleted: boolean[] = [];
  const restored: AppData[] = [];
  let dropped = 0;
  let newer = 0;
  const sync = new TabSync(storage, {
    replace: (data, gone) => {
      shown.push(data);
      deleted.push(gone);
    },
    dropped: () => (dropped += 1),
    newer: () => (newer += 1),
    restore: (data) => restored.push(data),
  });
  return { sync, shown, deleted, restored, dropped: () => dropped, newer: () => newer };
}

const at = (revision: number, dailyTarget = 20): AppData => ({
  ...emptyData(),
  settings: { ...emptyData().settings, dailyTarget },
  revision,
});

describe('one tab in step with the others (NFR-7)', () => {
  it('saves over the revision it read, and keeps the generation out of storage', async () => {
    const shared = sharedStorage(at(2));
    const { sync } = tab(shared.storage);
    const mine = sync.start(at(2));
    expect(await sync.write({ ...mine!, settings: { ...mine!.settings, dailyTarget: 30 } })).toBe('saved');
    expect(shared.record()).toMatchObject({ revision: 3, settings: { dailyTarget: 30 } });
    expect(shared.record()).not.toHaveProperty('tabGeneration');
  });

  it('never writes over a save from another tab, and reads it in instead', async () => {
    const shared = sharedStorage(at(2));
    const one = tab(shared.storage);
    const mine = one.sync.start(at(2))!;
    shared.otherTabSaves({ notes: 'theirs' } as Partial<AppData>);
    expect(await one.sync.write({ ...mine, settings: { ...mine.settings, dailyTarget: 30 } })).toBe('dropped');
    expect(shared.record()).toMatchObject({ revision: 3, settings: { dailyTarget: 20 } });
    expect(one.shown.at(-1)).toMatchObject({ revision: 3 });
    expect(one.dropped()).toBe(1);
  });

  it('drops a copy built before a reload, even though the revision would let it through', async () => {
    const shared = sharedStorage(at(1));
    const one = tab(shared.storage);
    const old = one.sync.start(at(1))!;
    // Another tab saves (revision 2), and this tab starts reading it in. The read is slow.
    shared.otherTabSaves({ settings: { ...at(1).settings, monthlyCap: 9 } });
    const release = shared.holdReads();
    const reading = one.sync.reload();
    // Meanwhile a change is made here on the old copy, and queued behind the read.
    const writing = one.sync.write({ ...old, settings: { ...old.settings, dailyTarget: 33 } });
    release();
    await reading;
    expect(await writing).toBe('dropped');
    // Storage still holds the other tab's save, untouched.
    expect(shared.record()).toMatchObject({ revision: 2, settings: { monthlyCap: 9, dailyTarget: 20 } });
    expect(one.dropped()).toBe(1);
  });

  it('saves a change built on the data it read in', async () => {
    const shared = sharedStorage(at(1));
    const one = tab(shared.storage);
    one.sync.start(at(1));
    shared.otherTabSaves({ settings: { ...at(1).settings, monthlyCap: 9 } });
    await one.sync.reload();
    const fresh = one.shown.at(-1)!;
    expect(await one.sync.write({ ...fresh, settings: { ...fresh.settings, dailyTarget: 33 } })).toBe('saved');
    expect(shared.record()).toMatchObject({ revision: 3, settings: { monthlyCap: 9, dailyTarget: 33 } });
  });

  it('changes nothing on a reload when nothing was saved elsewhere', async () => {
    const shared = sharedStorage(at(4));
    const one = tab(shared.storage);
    const mine = one.sync.start(at(4))!;
    await one.sync.reload();
    expect(one.shown).toEqual([]);
    expect(await one.sync.write(mine)).toBe('saved');
  });

  it('starts over when another tab deleted everything', async () => {
    const shared = sharedStorage(at(4, 50));
    const one = tab(shared.storage);
    const mine = one.sync.start(at(4, 50))!;
    const cleared = sharedStorage(null);
    // The same tab, now reading a store that was cleared.
    const sync = new TabSync(cleared.storage, { replace: (data) => one.shown.push(data), dropped: () => {}, newer: () => {} });
    sync.start(at(4, 50));
    await sync.reload();
    expect(one.shown.at(-1)?.settings.dailyTarget).toBe(emptyData().settings.dailyTarget);
    expect(await sync.write(mine)).toBe('dropped');
    expect(cleared.record()).toBeNull();
  });
});

describe('Delete everything (FR-9.5)', () => {
  const mark = (data: AppData, dailyTarget: number): AppData => ({ ...data, settings: { ...data.settings, dailyTarget } });

  it('never writes a copy built before it, whatever made the copy, and says nothing of it', async () => {
    const shared = sharedStorage(at(4));
    const one = tab(shared.storage);
    const old = one.sync.start(at(4))!;
    // A hunt's cancelled run, made on the old copy while the delete is still running: its write waits behind it.
    const clearing = one.sync.clear(shared.empty);
    const late = one.sync.write(mark(old, 31));
    await clearing;
    expect(await late).toBe('dropped');
    // A change with a take-back, and one that sets a CV version, are no different.
    expect(await one.sync.write(mark(old, 32), undefined, { to: old, unstored: false })).toBe('dropped');
    expect(await one.sync.write(mark(old, 33), { versions: [{ folder: 'a', readAt: 1, cv: null }] })).toBe('dropped');
    expect(await one.sync.settle(old)).toEqual({ outcome: 'dropped', wrote: false });
    expect(shared.record()).toBeNull();
    expect(shared.saves()).toBe(0);
    expect([one.dropped(), one.restored, one.shown]).toEqual([0, [], []]);
    // The copy the tab starts over from is an ordinary one, and the first one stored.
    expect(await one.sync.write(mark(one.sync.stamp(emptyData()), 34))).toBe('saved');
    expect(shared.record()).toMatchObject({ revision: 1, settings: { dailyTarget: 34 } });
  });

  it('covers a copy older than the last read too', async () => {
    const shared = sharedStorage(at(1));
    const one = tab(shared.storage);
    const oldest = one.sync.start(at(1))!;
    shared.otherTabSaves({});
    await one.sync.reload();
    await one.sync.clear(shared.empty);
    expect(await one.sync.write(mark(oldest, 31))).toBe('dropped');
    expect([shared.record(), one.dropped()]).toEqual([null, 0]);
  });

  it('writes what was queued before it, then deletes that as well', async () => {
    const shared = sharedStorage(at(1));
    const one = tab(shared.storage);
    const mine = one.sync.start(at(1))!;
    const before = one.sync.write(mark(mine, 31));
    await one.sync.clear(shared.empty);
    expect(await before).toBe('saved');
    expect(shared.record()).toBeNull();
  });

  it('changes nothing when it fails: the data stays, and is still saved', async () => {
    const shared = sharedStorage(at(4));
    const one = tab(shared.storage);
    const mine = one.sync.start(at(4))!;
    const stands = one.sync.hold();
    const clearing = one.sync.clear(() => Promise.reject(new Error('The browser refused')));
    const late = one.sync.write(mark(mine, 31));
    await expect(clearing).rejects.toThrow('The browser refused');
    expect(await late).toBe('saved');
    expect(stands()).toBe(true);
    expect(shared.record()).toMatchObject({ revision: 5, settings: { dailyTarget: 31 } });
  });

  it('is told to work that ends later, here and in another tab, and to nothing started since', async () => {
    const shared = sharedStorage(at(4));
    const here = tab(shared.storage);
    const there = tab(shared.storage);
    here.sync.start(at(4));
    there.sync.start(at(4));
    const [huntHere, huntThere] = [here.sync.hold(), there.sync.hold()];
    await here.sync.clear(shared.empty);
    expect([huntHere(), huntThere()]).toEqual([false, true]);
    await there.sync.reload();
    expect(huntThere()).toBe(false);
    expect([here.sync.hold()(), there.sync.hold()()]).toEqual([true, true]);
    expect(there.deleted).toEqual([true]);
  });

  it('is not said for another tab’s save, a refused one or a change taken back', async () => {
    const shared = sharedStorage(at(4));
    const one = tab(shared.storage);
    const mine = one.sync.start(at(4))!;
    const stands = one.sync.hold();
    shared.otherTabSaves({});
    expect(await one.sync.write(mark(mine, 31))).toBe('dropped');
    shared.failSaves(1);
    const held = one.shown.at(-1)!;
    expect(await one.sync.write(mark(held, 32), undefined, { to: held, unstored: false })).toBe('failed');
    shared.otherTabSaves({});
    await one.sync.reload();
    expect(stands()).toBe(true);
    expect(one.deleted).toEqual([false, false]);
    expect(one.dropped()).toBe(1);
  });

  it('found by a refused save, when no message came: the change goes with the rest, and nothing is said', async () => {
    const shared = sharedStorage(at(4));
    const one = tab(shared.storage);
    const mine = one.sync.start(at(4))!;
    const stands = one.sync.hold();
    await shared.empty();
    expect(await one.sync.write(mark(mine, 31), undefined, { to: mine, unstored: false })).toBe('dropped');
    expect([stands(), one.deleted, one.dropped(), one.restored]).toEqual([false, [true], 0, []]);
    expect(shared.record()).toBeNull();
    expect(one.shown.at(-1)).toMatchObject({ leads: [], settings: { dailyTarget: emptyData().settings.dailyTarget } });
  });

  it('is seen when the other tab saved again since, by the lower count of saves', async () => {
    const shared = sharedStorage(at(4));
    const one = tab(shared.storage);
    const mine = one.sync.start(at(4))!;
    await shared.empty();
    shared.otherTabSaves({ settings: { ...emptyData().settings, dailyTarget: 11 } });
    expect(await one.sync.write(mark(mine, 31))).toBe('dropped');
    expect([one.deleted, one.dropped()]).toEqual([[true], 0]);
    expect(one.shown.at(-1)).toMatchObject({ revision: 1, settings: { dailyTarget: 11 } });
    expect(shared.record()).toMatchObject({ revision: 1, settings: { dailyTarget: 11 } });
  });

  it('can’t be told from another tab’s saves once there are more of them than before the delete (a stated limit)', async () => {
    const shared = sharedStorage(at(1));
    const one = tab(shared.storage);
    one.sync.start(at(1));
    await shared.empty();
    shared.otherTabSaves({});
    shared.otherTabSaves({});
    await one.sync.reload();
    expect(one.deleted).toEqual([false]);
  });

  describe('in the app (state.tsx)', () => {
    const code = readFileSync(new URL('./state.tsx', import.meta.url), 'utf8');
    const part = (from: string, to: string) => {
      const start = code.indexOf(from);
      expect(start, from).toBeGreaterThan(-1);
      return code.slice(start, code.indexOf(to, start));
    };

    it('a hunt asks before each thing it shows or saves after its first', () => {
      const hunt = part('const huntWith = useCallback(', '\n    [],\n');
      const held = hunt.indexOf('const stands = tabSync.hold();');
      expect(held).toBeGreaterThan(-1);
      expect(held).toBeLessThan(hunt.indexOf('setData('));
      for (const step of ['onProgress: (progress) => {', '.then((result) => {', '.catch((error: unknown) => {']) {
        expect(hunt.slice(hunt.indexOf(step) + step.length).trimStart().startsWith('if (!stands()) return;'), step).toBe(true);
      }
    });

    it('a hunt stopped while it waited for the lock, or for the read of run on open, never starts', () => {
      const start = part('withHuntLock(locks, async () => {', '}).then(');
      expect(start.trimEnd().endsWith('if (control.signal.aborted) return giveUp(null);\n      await hunt();')).toBe(true);
    });

    it('a drafted profile’s cost is not saved on what the tab starts over from', () => {
      expect(part('draftProfile: async (document, signal) => {', 'readPortfolio:')).toContain('if (stands()) void commit((current) => addExtraSpend(current, record));');
    });

    it('both ways to learn of it start over by the same function, which stops the hunt', () => {
      expect(part('const startOver = useCallback(', '}, []);')).toContain('huntControl.current?.abort();');
      expect(part('if (deleted) {', 'return;')).toContain('startOver(read);');
      const body = part('deleteEverything: async () => {', '\n      },');
      expect(body.indexOf('await tabSync.clear(')).toBeLessThan(body.indexOf('startOver(fresh);'));
      // Nothing of the tab's changes before the delete is done: one that fails leaves everything as it was.
      expect(body.slice(0, body.indexOf('await tabSync.clear('))).not.toMatch(/abort|setData|clear\(\)/);
    });
  });
});

describe("another tab's hunt progress (FR-4.15)", () => {
  const base: AppData = { ...emptyData(), revision: 3 };
  const marker = {
    at: '2026-11-15T09:00:00.000Z',
    date: '2026-11-15',
    provider: 'gemini' as const,
    steps: [],
    leads: [],
    dropped: [],
    usage: { calls: 1, inputTokens: 10, outputTokens: 10, unreported: 0 },
    chargedUsd: 0.001,
  };

  it("doesn't make the screens start over when only the hunt's progress changed", () => {
    expect(needsRekey(base, { ...base, huntInProgress: marker, revision: 4 })).toBe(false);
    expect(needsRekey({ ...base, huntInProgress: marker }, { ...base, huntInProgress: { ...marker, chargedUsd: 0.002 }, revision: 5, tabGeneration: 2 })).toBe(false);
  });

  it('ignores the order keys were written in', () => {
    const reordered = Object.fromEntries(Object.entries(base).reverse()) as AppData;
    expect(needsRekey(base, reordered)).toBe(false);
  });

  it('does when anything a screen shows changed', () => {
    expect(needsRekey(base, { ...base, settings: { ...base.settings, dailyTarget: 33 } })).toBe(true);
    expect(needsRekey(base, { ...base, runs: [{ at: 'x', date: '2026-11-15', status: 'completed', kept: 0, dropped: [], sample: false }] })).toBe(true);
  });
});

describe('another tab saved data in a newer format (FRD §11.4, D24)', () => {
  it('is found by a read of the records too, said once, and the read still fails', async () => {
    const shared = sharedStorage(emptyData());
    const one = tab(shared.storage);
    await one.sync.reload();
    shared.newerTabSaves();
    const read = () => Promise.reject(new NewerDataError());
    await expect(one.sync.reading(read)).rejects.toBeInstanceOf(NewerDataError);
    expect(one.newer()).toBe(1);
    await expect(one.sync.reading(read)).rejects.toBeInstanceOf(NewerDataError);
    expect(one.newer()).toBe(1);
  });

  it('is not said for a read that failed for another reason, which gives its own error', async () => {
    const shared = sharedStorage(emptyData());
    const one = tab(shared.storage);
    // A save a reload would show: none is made for this failure.
    shared.otherTabSaves({});
    await expect(one.sync.reading(() => Promise.reject(new Error('The read failed')))).rejects.toThrow('The read failed');
    expect([one.newer(), one.shown.length]).toEqual([0, 0]);
    await expect(one.sync.reading(async () => 'read')).resolves.toBe('read');
  });

  it('says so once, writes nothing, and every later write comes back unsaved', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    shared.newerTabSaves();
    const before = shared.record();

    expect(await mine.sync.write({ ...data, settings: { ...data.settings, dailyTarget: 30 } })).toBe('newer');
    expect(mine.newer()).toBe(1);
    expect(mine.dropped()).toBe(0);
    expect(mine.shown).toEqual([]);
    expect(shared.record()).toBe(before);

    const saves = shared.saves();
    expect(await mine.sync.write({ ...data, settings: { ...data.settings, dailyTarget: 40 } })).toBe('newer');
    await mine.sync.reload();
    expect(await mine.sync.write(data)).toBe('newer');
    expect(mine.newer()).toBe(1);
    expect(shared.saves()).toBe(saves);
    expect(shared.record()).toBe(before);
  });

  it('says so once when a reload finds it, and the reload resolves', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    shared.newerTabSaves();
    await expect(mine.sync.reload()).resolves.toBeUndefined();
    await mine.sync.reload();
    expect(mine.newer()).toBe(1);
    expect(await mine.sync.write(data)).toBe('newer');
    expect(shared.saves()).toBe(0);
  });

  it('still fails a write for any other reason as before', async () => {
    const mine = tab({ load: async () => null, save: async () => Promise.reject(new Error('disk full')) });
    const data = mine.sync.start(null) ?? mine.sync.stamp(emptyData());
    expect(await mine.sync.write(data)).toBe('failed');
    expect(mine.newer()).toBe(0);
  });

  it('settles a change that changed nothing as newer, writing nothing', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    shared.newerTabSaves();
    expect(await mine.sync.write(data)).toBe('newer');
    const saves = shared.saves();
    expect(await mine.sync.settle(data)).toEqual({ outcome: 'newer', wrote: false });
    expect(shared.saves()).toBe(saves);
  });
});

describe('a change that changed nothing (one commit, one transaction)', () => {
  it('writes nothing when the last write saved, or when nothing was written yet', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    expect(await mine.sync.settle(data)).toEqual({ outcome: 'saved', wrote: false });
    expect(await mine.sync.write({ ...data, settings: { ...data.settings, dailyTarget: 30 } })).toBe('saved');
    expect(await mine.sync.settle(data)).toEqual({ outcome: 'saved', wrote: false });
    expect(shared.saves()).toBe(1);
    expect(shared.record()).toMatchObject({ revision: 3 });
  });

  it("writes this tab's copy once after a failed write, since that copy isn't stored", async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    const changed = { ...data, settings: { ...data.settings, dailyTarget: 30 } };
    shared.failSaves(1);
    expect(await mine.sync.write(changed)).toBe('failed');
    expect(shared.saves()).toBe(1);
    // Save again with nothing new: the copy goes to storage now.
    expect(await mine.sync.settle(changed)).toEqual({ outcome: 'saved', wrote: true });
    expect(shared.saves()).toBe(2);
    expect(shared.record()).toMatchObject({ revision: 3, settings: { dailyTarget: 30 } });
    // Stored now: the next one writes nothing.
    expect(await mine.sync.settle(changed)).toEqual({ outcome: 'saved', wrote: false });
    expect(shared.saves()).toBe(2);
  });

  it('keeps trying on each settle while the store still fails', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    shared.failSaves(2);
    expect(await mine.sync.write(data)).toBe('failed');
    expect(await mine.sync.settle(data)).toEqual({ outcome: 'failed', wrote: true });
    expect(await mine.sync.settle(data)).toEqual({ outcome: 'saved', wrote: true });
    expect(shared.saves()).toBe(3);
  });

  it('writes nothing after a failed write when a later write saved', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    shared.failSaves(1);
    expect(await mine.sync.write(data)).toBe('failed');
    expect(await mine.sync.write({ ...data, settings: { ...data.settings, dailyTarget: 30 } })).toBe('saved');
    expect(await mine.sync.settle(data)).toEqual({ outcome: 'saved', wrote: false });
    expect(shared.saves()).toBe(2);
  });

  it("writes nothing after a failed write when a read replaced this tab's copy", async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    shared.failSaves(1);
    expect(await mine.sync.write(data)).toBe('failed');
    shared.otherTabSaves({ settings: { ...at(2).settings, monthlyCap: 9 } });
    await mine.sync.reload();
    const fresh = mine.shown.at(-1)!;
    expect(await mine.sync.settle(fresh)).toEqual({ outcome: 'saved', wrote: false });
    expect(shared.saves()).toBe(1);
  });

  it('writes nothing after a failed write when everything was deleted', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    shared.failSaves(1);
    expect(await mine.sync.write(data)).toBe('failed');
    await mine.sync.clear(async () => {});
    expect(await mine.sync.settle(mine.sync.stamp(emptyData()))).toEqual({ outcome: 'saved', wrote: false });
    expect(shared.saves()).toBe(1);
  });

  it('answers dropped, and writes nothing, for a copy a read replaced', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    shared.otherTabSaves({ settings: { ...at(2).settings, monthlyCap: 9 } });
    await mine.sync.reload();
    // The change that changed nothing was made on the copy the read replaced: what it left alone is no longer shown.
    expect(await mine.sync.settle(data)).toEqual({ outcome: 'dropped', wrote: false });
    expect(shared.saves()).toBe(0);
    // No change of the user's was lost, so the tab is not told that one was.
    expect(mine.dropped()).toBe(0);
    expect(mine.restored).toEqual([]);
    // The copy the read put on screen is this tab's copy, and storage holds it.
    expect(await mine.sync.settle(mine.shown.at(-1)!)).toEqual({ outcome: 'saved', wrote: false });
    expect(shared.saves()).toBe(0);
  });

  it('answers dropped when the read was still in the queue as the change was made', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    shared.otherTabSaves({ settings: { ...at(2).settings, monthlyCap: 9 } });
    const release = shared.holdReads();
    const reading = mine.sync.reload();
    const settling = mine.sync.settle(data);
    release();
    await reading;
    expect(await settling).toEqual({ outcome: 'dropped', wrote: false });
    expect(shared.saves()).toBe(0);
    expect(mine.dropped()).toBe(0);
  });

  it('goes by the generation alone: a read of another tab’s hunt progress replaces the copy too', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    // Nothing a screen shows changed (needsRekey says no), but the copy is another one.
    const progress = { at: '2026-11-15T09:00:00.000Z', date: '2026-11-15', provider: 'gemini' as const, steps: [], leads: [], dropped: [], usage: { calls: 1, inputTokens: 10, outputTokens: 10, unreported: 0 }, chargedUsd: 0.001 };
    shared.otherTabSaves({ huntInProgress: progress });
    await mine.sync.reload();
    expect(needsRekey(data, mine.shown.at(-1)!)).toBe(false);
    expect(await mine.sync.settle(data)).toEqual({ outcome: 'dropped', wrote: false });
    expect(shared.saves()).toBe(0);
    expect(mine.dropped()).toBe(0);
  });

  it('resolves after everything queued before it', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    const order: string[] = [];
    const release = shared.holdReads();
    const reading = mine.sync.reload().then(() => order.push('reload'));
    const writing = mine.sync.write({ ...data, settings: { ...data.settings, dailyTarget: 30 } }).then(() => order.push('write'));
    const settling = mine.sync.settle(data).then(() => order.push('settle'));
    release();
    await Promise.all([reading, writing, settling]);
    expect(order).toEqual(['reload', 'write', 'settle']);
  });
});

describe('a change that says it was not saved takes itself back', () => {
  /** The copy without the generation the tab stamps on it. */
  const plain = ({ tabGeneration: _, ...rest }: AppData) => rest;
  const target = (data: AppData, dailyTarget: number): AppData => ({ ...data, settings: { ...data.settings, dailyTarget } });

  /** Storage that answers each save from a script: an error to throw, or undefined to save. Counts loads and saves. */
  function scripted(initial: AppData, errors: (Error | undefined)[]) {
    let record = initial;
    let loads = 0;
    let saves = 0;
    const storage: SyncStorage = {
      load: async () => {
        loads += 1;
        return record;
      },
      save: async (data, base) => {
        saves += 1;
        const error = errors.shift();
        if (error) throw error;
        record = { ...data, revision: base + 1 };
        return base + 1;
      },
    };
    return { storage, record: () => record, loads: () => loads, saves: () => saves };
  }

  it('shows the copy the change was made on, not what storage holds, and reads nothing', async () => {
    const stored = at(5, 99);
    let loads = 0;
    let saves = 0;
    const mine = tab({
      load: async () => {
        loads += 1;
        return stored;
      },
      save: async () => {
        saves += 1;
        throw new Error('disk full');
      },
    });
    const before = mine.sync.start(at(2))!;
    // A change kept on screen that storage never took (a full disk): the banner is up.
    expect(await mine.sync.write(before)).toBe('failed');
    const changed = target(before, 30);
    expect(await mine.sync.write(changed, undefined, { to: before, unstored: false })).toBe('failed');
    expect(mine.restored).toHaveLength(1);
    const shown = mine.restored[0]!;
    expect(plain(shown)).toEqual(plain(before));
    expect(shown.tabGeneration).not.toBe(before.tabGeneration);
    expect(loads).toBe(0);
    // The copy before the change is still not stored: saving again writes it.
    expect(await mine.sync.settle(shown)).toEqual({ outcome: 'failed', wrote: true });
    // The changed copy is never written, and says nothing more: its caller said it.
    const count = saves;
    expect(await mine.sync.write(changed)).toBe('dropped');
    expect(saves).toBe(count);
    expect(mine.dropped()).toBe(0);
    expect(mine.shown).toEqual([]);
  });

  it('owes no write when storage held the copy before the change', async () => {
    const shared = scripted(at(2), [new Error('disk full')]);
    const mine = tab(shared.storage);
    const before = mine.sync.start(at(2))!;
    expect(await mine.sync.write(target(before, 30), undefined, { to: before, unstored: false })).toBe('failed');
    const shown = mine.restored[0]!;
    expect(plain(shown)).toEqual(plain(before));
    expect(await mine.sync.settle(shown)).toEqual({ outcome: 'saved', wrote: false });
    // A second take-back change queued behind it was built on the change too: dropped, silently, nothing restored.
    expect(await mine.sync.write(target(before, 40), undefined, { to: before, unstored: false })).toBe('dropped');
    expect(mine.restored).toHaveLength(1);
    expect(mine.dropped()).toBe(0);
    expect(shared.saves()).toBe(1);
    expect(shared.loads()).toBe(0);
  });

  it('answers dropped for a change that changed nothing, made on the copy a take-back dropped', async () => {
    const shared = scripted(at(2), [new Error('disk full')]);
    const mine = tab(shared.storage);
    const before = mine.sync.start(at(2))!;
    const changed = target(before, 30);
    expect(await mine.sync.write(changed, undefined, { to: before, unstored: false })).toBe('failed');
    expect(mine.restored).toHaveLength(1);
    // Made while the change was still on screen, and queued behind its write: the copy it left alone was taken back.
    expect(await mine.sync.settle(changed)).toEqual({ outcome: 'dropped', wrote: false });
    expect(shared.saves()).toBe(1);
    expect(shared.loads()).toBe(0);
    // It says nothing more, and restores nothing more: the take-back's caller said it.
    expect(mine.dropped()).toBe(0);
    expect(mine.restored).toHaveLength(1);
    expect(mine.shown).toEqual([]);
  });

  it('writes the copy before the change when no write was handed it yet', async () => {
    const shared = scripted(at(2), [new Error('disk full')]);
    const mine = tab(shared.storage);
    const before = target(mine.sync.start(at(2))!, 25);
    expect(await mine.sync.write(target(before, 30), undefined, { to: before, unstored: true })).toBe('failed');
    const shown = mine.restored[0]!;
    expect(await mine.sync.settle(shown)).toEqual({ outcome: 'saved', wrote: true });
    expect(shared.record()).toMatchObject({ revision: 3, settings: { dailyTarget: 25 } });
  });

  it('reads the failure before it in the queue, not at the call', async () => {
    const shared = scripted(at(2), [new Error('disk full'), new Error('disk full')]);
    const mine = tab(shared.storage);
    const data = mine.sync.start(at(2))!;
    const before = target(data, 25);
    const first = mine.sync.write(before);
    const second = mine.sync.write(target(before, 30), undefined, { to: before, unstored: false });
    expect(await Promise.all([first, second])).toEqual(['failed', 'failed']);
    const shown = mine.restored[0]!;
    expect(plain(shown)).toEqual(plain(before));
    // The first copy failed, so the one on screen is owed a write.
    expect(await mine.sync.settle(shown)).toEqual({ outcome: 'saved', wrote: true });
    expect(shared.record()).toMatchObject({ settings: { dailyTarget: 25 } });
  });

  it('takes back a change whose record moved, and leaves a failed write owed as it was', async () => {
    const shared = scripted(at(2), [new StaleRecordError()]);
    const mine = tab(shared.storage);
    const before = mine.sync.start(at(2))!;
    expect(await mine.sync.write(target(before, 30), undefined, { to: before, unstored: false })).toBe('stale');
    expect(mine.restored.map(plain)).toEqual([plain(before)]);
    expect(await mine.sync.settle(mine.restored[0]!)).toEqual({ outcome: 'saved', wrote: false });
    expect(shared.loads()).toBe(0);
  });

  it('keeps today’s answer without a take-back', async () => {
    const shared = scripted(at(2), [new StaleRecordError(), new Error('disk full')]);
    const mine = tab(shared.storage);
    const before = mine.sync.start(at(2))!;
    expect(await mine.sync.write(target(before, 30))).toBe('stale');
    expect(await mine.sync.write(target(before, 30))).toBe('failed');
    expect(mine.restored).toEqual([]);
    expect(mine.shown).toEqual([]);
    expect(shared.loads()).toBe(0);
  });

  it('takes back a change refused at the same revision (a record moved), and says it as before', async () => {
    const shared = scripted(at(2), [new StaleDataError()]);
    const mine = tab(shared.storage);
    const before = mine.sync.start(at(2))!;
    expect(await mine.sync.write(target(before, 30), undefined, { to: before, unstored: false })).toBe('dropped');
    expect(mine.restored.map(plain)).toEqual([plain(before)]);
    expect(mine.shown).toEqual([]);
    expect(mine.dropped()).toBe(1);
    expect(shared.loads()).toBe(1);
  });

  it('shows the other tab’s data when the revision moved, and restores nothing', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const before = mine.sync.start(at(2))!;
    shared.otherTabSaves({ settings: { ...at(2).settings, monthlyCap: 9 } });
    expect(await mine.sync.write(target(before, 30), undefined, { to: before, unstored: false })).toBe('dropped');
    expect(mine.shown).toHaveLength(1);
    expect(mine.restored).toEqual([]);
    expect(mine.dropped()).toBe(1);
  });

  it('is a failed write when the read after a refusal fails, and the next writes read and land', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const before = mine.sync.start(at(2))!;
    shared.otherTabSaves({ settings: { ...at(2).settings, monthlyCap: 9 } });
    shared.failReads(1);
    expect(await mine.sync.write(target(before, 30), undefined, { to: before, unstored: false })).toBe('failed');
    expect(mine.restored.map(plain)).toEqual([plain(before)]);
    expect([mine.shown.length, mine.dropped()]).toEqual([0, 0]);

    // The tab still holds the old revision: it never writes over the other tab's save, it reads it in.
    const again = mine.restored[0]!;
    expect(await mine.sync.write(target(again, 30), undefined, { to: again, unstored: false })).toBe('dropped');
    expect(mine.shown[0]).toMatchObject({ settings: { monthlyCap: 9 } });
    expect(await mine.sync.write(target(mine.shown[0]!, 30))).toBe('saved');
    expect(shared.record()).toMatchObject({ settings: { monthlyCap: 9, dailyTarget: 30 } });
  });

  it('that failed read owes a write, for a change nobody takes back', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const changed = target(mine.sync.start(at(2))!, 30);
    shared.otherTabSaves({ settings: { ...at(2).settings, monthlyCap: 9 } });
    shared.failReads(1);
    expect(await mine.sync.write(changed)).toBe('failed');
    expect(await mine.sync.settle(changed)).toEqual({ outcome: 'dropped', wrote: true });
    expect(mine.dropped()).toBe(1);
  });

  it('takes back a change when the data is in a newer format, before the save and when the save finds it', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const before = mine.sync.start(at(2))!;
    shared.newerTabSaves();
    const record = shared.record();
    // Found by the save: refused, read, newer.
    expect(await mine.sync.write(target(before, 30), undefined, { to: before, unstored: false })).toBe('newer');
    expect(mine.restored).toHaveLength(1);
    const shown = mine.restored[0]!;
    expect(plain(shown)).toEqual(plain(before));
    // Already known: nothing tried.
    const saves = shared.saves();
    expect(await mine.sync.write(target(shown, 40), undefined, { to: shown, unstored: false })).toBe('newer');
    expect(mine.restored.map(plain)).toEqual([plain(before), plain(before)]);
    expect(mine.newer()).toBe(1);
    expect(shared.saves()).toBe(saves);
    expect(shared.record()).toBe(record);
  });

  it('takes back a change built before a read, drops what was built on it since, and shows the copy read', async () => {
    const shared = sharedStorage(at(2));
    const mine = tab(shared.storage);
    const old = mine.sync.start(at(2))!;
    shared.otherTabSaves({ settings: { ...at(2).settings, monthlyCap: 9 } });
    await mine.sync.reload();
    const read = mine.shown[0]!;
    // Made on the old copy (the sync render skipped the read); React then runs the change again on the copy read.
    expect(await mine.sync.write(target(old, 30), undefined, { to: old, unstored: false })).toBe('dropped');
    expect(mine.dropped()).toBe(1);
    expect(mine.restored).toHaveLength(1);
    const shown = mine.restored[0]!;
    expect(plain(shown)).toEqual(plain(read));
    // The change run again on the copy read, as the save effect would write it: never stored.
    const saves = shared.saves();
    expect(await mine.sync.write(target(read, 30))).toBe('dropped');
    expect(shared.saves()).toBe(saves);
    expect(mine.dropped()).toBe(1);
    expect(shown.tabGeneration).not.toBe(old.tabGeneration);
    expect(shown.tabGeneration).not.toBe(read.tabGeneration);
    // The copy shown is what storage holds: saving again with nothing new writes nothing.
    expect(await mine.sync.settle(shown)).toEqual({ outcome: 'saved', wrote: false });
    expect(shared.saves()).toBe(saves);
    // A change made on what the screen shows now saves.
    expect(await mine.sync.write(target(shown, 35))).toBe('saved');
    expect(shared.record()).toMatchObject({ settings: { dailyTarget: 35, monthlyCap: 9 } });
  });
});

describe('telling the other tabs of records written with the data (state.tsx)', () => {
  const code = readFileSync(new URL('./state.tsx', import.meta.url), 'utf8');

  it('says it once, in the one place that writes the data: after "saved", and only for a save that landed with records', () => {
    expect(code).toMatch(/await tabSync\.write\(next, records, takeBack\);\s+wrote\(outcome\);\s+if \(outcome === 'saved' && records\) channel\.current\?\.postMessage\('records'\);/);
    expect(code.match(/tabSync\.write\(/g)).toHaveLength(1);
    // The other one is a brief saved on its own (saveBrief), which writes no data.
    expect(code.match(/postMessage\('records'\)/g)).toHaveLength(2);
  });
});
