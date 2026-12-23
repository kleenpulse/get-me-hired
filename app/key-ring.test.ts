import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newPassphrase, openKeys, sealKeys, unlock, type SealedKeys } from '@/core/key-crypto';
import { fakeIndexedDb } from '@/fixtures/idb';
import { emptyData } from './data';
import { KeyRing, type KeyLock } from './key-ring';
import { clearData, loadKeyRecord, StaleKeysError, writeKeyRecord } from './storage';
import { TabSync } from './tab-sync';

/** Runs once, while a tab is opening its keys. */
const during = vi.hoisted(() => ({ opening: null as (() => void) | null }));
vi.mock('@/core/key-crypto', async (original) => {
  const real = await original<typeof import('@/core/key-crypto')>();
  const openKeys: typeof real.openKeys = async (...given) => {
    const keys = await real.openKeys(...given);
    during.opening?.();
    during.opening = null;
    return keys;
  };
  return { ...real, openKeys };
});

// Invented keys and passphrases. Few rounds, so the tests are quick; the record says how many it took.
const ROUNDS = 1_000;
const A = { gemini: 'not-a-real-key-a' };
const BOTH = { gemini: 'not-a-real-key-a', firecrawl: 'not-a-real-key-b' };

let idb: ReturnType<typeof fakeIndexedDb>;
const stored = () => idb.records.get('keys');
const isSealed = () => typeof stored() === 'object' && 'kdf' in (stored() as object);
/** The keys in the stored record, opened with the passphrase. */
const opened = async (passphrase: string) => openKeys(stored() as SealedKeys, await unlock(stored() as SealedKeys, passphrase));
const sealed = async (keys: Record<string, string>, passphrase: string) => sealKeys(keys, await newPassphrase(passphrase, ROUNDS));

beforeEach(() => {
  idb = fakeIndexedDb();
  vi.stubGlobal('indexedDB', idb.factory);
});
afterEach(() => vi.unstubAllGlobals());

/** One tab: its own keeper and its own real queue, over the store the tabs share. It hears of another tab when told to. */
function tab() {
  const sync = new TabSync(
    { load: async () => null, save: async () => 1, saveRecords: async () => ({}) as never },
    { replace: () => {}, dropped: () => {}, newer: () => {}, restore: () => {} } as never,
  );
  sync.start(emptyData());
  const now = { lock: 'none' as KeyLock, ids: [] as string[], relocked: 0, writes: 0 };
  let deleted = false;
  /** Runs once, right before the next write reaches the store: another tab was a moment earlier. */
  let before: (() => Promise<unknown>) | null = null;
  /** Steps still let through before one waits, and what it waits for. */
  let gate: { after: number; open: Promise<void>; arrived: () => void } | null = null;
  const ring = new KeyRing({
    load: loadKeyRecord,
    write: async (next, over) => {
      const first = before;
      before = null;
      await first?.();
      await writeKeyRecord(next, over);
      now.writes += 1;
    },
    queue: async (work) => {
      const waits = gate && gate.after-- === 0 ? gate : null;
      if (waits) {
        gate = null;
        waits.arrived();
        await waits.open;
      }
      return sync.run(work);
    },
    hold: () => () => !deleted,
    shown: (lock, ids) => Object.assign(now, { lock, ids }),
    relocked: () => (now.relocked += 1),
  });
  return { ring, now, startOver: () => ((deleted = true), ring.clear()), beforeWrite: (work: () => Promise<unknown>) => (before = work), slow };

  /**
   * The next step of this tab, or the one after `after` more, waits for `done`: the time a passphrase takes to work
   * out, as long as the test wants. What is asked of the tab meanwhile goes ahead of it. `arrived`: it is waiting now.
   */
  function slow(after = 0) {
    let done = () => {};
    let here = () => {};
    const open = new Promise<void>((ok) => (done = ok));
    const arrived = new Promise<void>((ok) => (here = ok));
    gate = { after, open, arrived: () => here() };
    return { done: () => done(), arrived };
  }
}
/** Two tabs that both have read the store. */
async function two(record?: unknown, passphrase?: string) {
  if (record !== undefined) idb.records.set('keys', structuredClone(record));
  const [one, other] = [tab(), tab()];
  for (const { ring } of [one, other]) {
    await ring.refresh();
    if (passphrase) expect(await ring.unlock(passphrase)).toBe('unlocked');
  }
  return [one, other] as const;
}

/** A tab that is working out the passphrase "the first": pressed, and nothing written until `done`. */
async function working(one: ReturnType<typeof tab>) {
  const { done, arrived } = one.slow();
  const set = one.ring.setPassphrase('the first', ROUNDS);
  // Answered for by the test, later.
  set.catch(() => {});
  await arrived;
  return { done, set };
}

describe('keys written in a tab that has not heard of another one yet', () => {
  it("a key saved over a passphrase just set there: the other tab's record stays, byte for byte", async () => {
    const [one, other] = await two(A);
    await other.ring.setPassphrase('set next door', ROUNDS);
    const theirs = structuredClone(stored());
    await expect(one.ring.save('firecrawl', BOTH.firecrawl)).rejects.toBeInstanceOf(StaleKeysError);
    expect(stored()).toEqual(theirs);
    expect(one.now).toMatchObject({ lock: 'locked', ids: ['gemini'], relocked: 0, writes: 0 });
    expect(one.ring.keys).toEqual({});
  });

  it('a key removed over a passphrase just set there: the record stays, and nothing is written plain', async () => {
    const [one, other] = await two(BOTH);
    await other.ring.setPassphrase('set next door', ROUNDS);
    const theirs = structuredClone(stored());
    await expect(one.ring.remove('gemini')).rejects.toBeInstanceOf(StaleKeysError);
    expect(stored()).toEqual(theirs);
  });

  it('a key saved in both: both are stored, plain or sealed, and the keys written are given back', async () => {
    const [one, other] = await two({});
    await other.ring.save('gemini', A.gemini);
    expect(await one.ring.save('firecrawl', BOTH.firecrawl)).toEqual(BOTH);
    expect(stored()).toEqual(BOTH);

    const [three, four] = await two(await sealed({}, 'the same one'), 'the same one');
    await four.ring.save('gemini', A.gemini);
    expect(await three.ring.save('firecrawl', BOTH.firecrawl)).toEqual(BOTH);
    expect(await opened('the same one')).toEqual(BOTH);
    expect(three.now).toMatchObject({ lock: 'unlocked', ids: ['gemini', 'firecrawl'], relocked: 0 });
  });

  it('a key removed, another saved next door: only the one asked for goes', async () => {
    const [one, other] = await two(A);
    await other.ring.save('firecrawl', BOTH.firecrawl);
    expect(await one.ring.remove('gemini')).toEqual({ firecrawl: BOTH.firecrawl });
    expect(stored()).toEqual({ firecrawl: BOTH.firecrawl });
  });

  it('a key removed that was replaced next door: the new one stays, heard of or not', async () => {
    const [one, other] = await two(BOTH);
    await other.ring.save('gemini', 'the new one');
    await expect(one.ring.remove('gemini')).rejects.toBeInstanceOf(StaleKeysError);
    expect(stored()).toEqual({ ...BOTH, gemini: 'the new one' });
    // The next press is about the new one, so it goes.
    expect(await one.ring.remove('gemini')).toEqual({ firecrawl: BOTH.firecrawl });
  });

  it('a key removed that was removed next door too: it is gone, and nothing failed', async () => {
    const [one, other] = await two(BOTH);
    await other.ring.remove('gemini');
    expect(await one.ring.remove('gemini')).toEqual({ firecrawl: BOTH.firecrawl });
    expect(stored()).toEqual({ firecrawl: BOTH.firecrawl });
  });

  it('a passphrase removed that was changed next door: the keys stay sealed with the new one', async () => {
    const [one, other] = await two(await sealed(BOTH, 'the old one'), 'the old one');
    await other.ring.setPassphrase('the new one', ROUNDS);
    const theirs = structuredClone(stored());
    await expect(one.ring.removePassphrase()).rejects.toBeInstanceOf(StaleKeysError);
    expect(stored()).toEqual(theirs);
    expect(one.now).toMatchObject({ lock: 'locked', relocked: 1 });
  });

  it('a passphrase removed, a key saved next door under the same one: every key is stored plain', async () => {
    const [one, other] = await two(await sealed(A, 'the same one'), 'the same one');
    await other.ring.save('firecrawl', BOTH.firecrawl);
    await one.ring.removePassphrase();
    expect(stored()).toEqual(BOTH);
    expect(one.now.lock).toBe('none');
  });

  it('a key saved by a tab unlocked with a passphrase that was removed next door: it is not stored plain', async () => {
    const [one, other] = await two(await sealed(A, 'the old one'), 'the old one');
    await other.ring.removePassphrase();
    await expect(one.ring.save('firecrawl', BOTH.firecrawl)).rejects.toBeInstanceOf(StaleKeysError);
    expect(stored()).toEqual(A);
  });

  it('stale twice: refused, and what is stored is held', async () => {
    const [one, other] = await two({});
    await other.ring.save('gemini', A.gemini);
    let turns = 0;
    const again = async () => {
      turns += 1;
      idb.records.set('keys', { gemini: `turn ${turns}` });
      one.beforeWrite(again);
    };
    one.beforeWrite(again);
    await expect(one.ring.save('firecrawl', BOTH.firecrawl)).rejects.toBeInstanceOf(StaleKeysError);
    expect(turns).toBe(2);
    expect(one.ring.keys).toEqual({ gemini: 'turn 2' });
  });

  it('every key forgotten over a record that changed: nothing is deleted, and it is not tried again', async () => {
    const [one, other] = await two(await sealed(BOTH, 'the old one'));
    expect(one.now.lock).toBe('locked');
    await other.ring.unlock('the old one');
    await other.ring.save('gemini', 'the new one');
    const theirs = structuredClone(stored());
    await expect(one.ring.forget()).rejects.toBeInstanceOf(StaleKeysError);
    expect(stored()).toEqual(theirs);
    // Asked again, over what is stored now.
    await one.ring.forget();
    expect(stored()).toEqual({});
    expect(one.now).toMatchObject({ lock: 'none', ids: [] });
  });

  it('the same, and the change is heard of before its turn: the yes was still given over the old record', async () => {
    const [one, other] = await two(await sealed(A, 'the old one'));
    await other.ring.unlock('the old one');
    const { done, arrived } = one.slow();
    const forgetting = one.ring.forget();
    forgetting.catch(() => {});
    await arrived;
    await other.ring.save('firecrawl', BOTH.firecrawl);
    await one.ring.refresh();
    done();
    await expect(forgetting).rejects.toBeInstanceOf(StaleKeysError);
    expect(await opened('the old one')).toEqual(BOTH);
  });
});

describe('a passphrase set in two tabs at the same moment', () => {
  it('every key is still there, under one of the two, and the other tab says it failed', async () => {
    for (const heard of [false, true]) {
      const [one, other] = await two(BOTH);
      const slow = await working(one);
      await other.ring.setPassphrase('the second', ROUNDS);
      if (heard) await one.ring.refresh();
      const theirs = structuredClone(stored());
      slow.done();
      await expect(slow.set).rejects.toBeInstanceOf(StaleKeysError);
      expect(stored()).toEqual(theirs);
      expect(await opened('the second')).toEqual(BOTH);
      // It had no passphrase, so none of its own was changed: the app's banner stays away.
      expect(one.now).toMatchObject({ lock: 'locked', relocked: 0 });
    }
  });

  it('changed in both: the same, and the one that had unlocked keys is told', async () => {
    const [one, other] = await two(await sealed(BOTH, 'the old one'), 'the old one');
    const slow = await working(one);
    await other.ring.setPassphrase('the second', ROUNDS);
    slow.done();
    await expect(slow.set).rejects.toBeInstanceOf(StaleKeysError);
    expect(await opened('the second')).toEqual(BOTH);
    expect(one.now).toMatchObject({ lock: 'locked', relocked: 1 });
  });

  it('changed next door, and unlocked here with the new one meanwhile: it is not written over', async () => {
    const [one, other] = await two(await sealed(BOTH, 'the old one'), 'the old one');
    const slow = await working(one);
    await other.ring.setPassphrase('the second', ROUNDS);
    await one.ring.refresh();
    expect(await one.ring.unlock('the second')).toBe('unlocked');
    slow.done();
    await expect(slow.set).rejects.toBeInstanceOf(StaleKeysError);
    expect(await opened('the second')).toEqual(BOTH);
  });

  it('a key saved next door while the passphrase is worked out: it is sealed with the others', async () => {
    const [one, other] = await two(A);
    const slow = await working(one);
    await other.ring.save('firecrawl', BOTH.firecrawl);
    slow.done();
    await slow.set;
    expect(await opened('the first')).toEqual(BOTH);
    expect(one.now).toMatchObject({ lock: 'unlocked', ids: ['gemini', 'firecrawl'] });
  });
});

describe('everything deleted', () => {
  it('while a passphrase is worked out here: nothing is written, heard of or not', async () => {
    for (const heard of [false, true]) {
      const [one] = await two(BOTH);
      const slow = await working(one);
      await clearData();
      if (heard) one.startOver();
      slow.done();
      await expect(slow.set).rejects.toBeInstanceOf(StaleKeysError);
      expect(stored()).toBeUndefined();
      expect(one.now).toMatchObject({ lock: 'none', ids: [] });
    }
  });

  it('here: a key saved after it goes in, over no record; and no record is not an empty one', async () => {
    const [one] = await two(BOTH);
    await clearData();
    one.startOver();
    expect(one.ring.keys).toEqual({});
    const fresh = tab();
    await fresh.ring.refresh();
    expect(await fresh.ring.save('gemini', A.gemini)).toEqual(A);
    await expect(writeKeyRecord({}, undefined)).rejects.toBeInstanceOf(StaleKeysError);
    await writeKeyRecord({}, A);
    await expect(writeKeyRecord(A, undefined)).rejects.toBeInstanceOf(StaleKeysError);
    expect(stored()).toEqual({});
  });
});

describe('unlocking', () => {
  /** A tab that has read the record and is working out the key for it: nothing more is read until `done`. */
  const unlocking = async (one: ReturnType<typeof tab>, passphrase: string) => {
    const { done, arrived } = one.slow(1);
    const unlocked = one.ring.unlock(passphrase);
    await arrived;
    return { done, unlocked };
  };

  it('a key saved next door meanwhile is there, not the older record', async () => {
    const [one, other] = await two(await sealed(A, 'the one'));
    await other.ring.unlock('the one');
    const slow = await unlocking(one, 'the one');
    await other.ring.save('firecrawl', BOTH.firecrawl);
    slow.done();
    expect(await slow.unlocked).toBe('unlocked');
    expect(one.ring.keys).toEqual(BOTH);
    // What it holds is what is stored, so its next change goes in at once.
    await one.ring.remove('gemini');
    expect(one.now.writes).toBe(1);
  });

  it('the passphrase is changed next door meanwhile: the old one is wrong, and the keys stay locked', async () => {
    const [one, other] = await two(await sealed(A, 'the old one'));
    await other.ring.unlock('the old one');
    const slow = await unlocking(one, 'the old one');
    await other.ring.setPassphrase('the new one', ROUNDS);
    slow.done();
    expect(await slow.unlocked).toBe('wrong');
    expect(one.now.lock).toBe('locked');
    expect(await one.ring.unlock('the new one')).toBe('unlocked');
  });

  it('the passphrase is removed next door meanwhile, or everything is deleted: what is stored is held', async () => {
    const [one, other] = await two(await sealed(A, 'the one'));
    await other.ring.unlock('the one');
    const slow = await unlocking(one, 'the one');
    await other.ring.removePassphrase();
    slow.done();
    expect(await slow.unlocked).toBe('unlocked');
    expect([one.now.lock, one.ring.keys]).toEqual(['none', A]);

    const [three] = await two(await sealed(A, 'the one'));
    const gone = await unlocking(three, 'the one');
    await clearData();
    gone.done();
    expect(await gone.unlocked).toBe('unlocked');
    expect(three.now).toMatchObject({ lock: 'none', ids: [] });
  });

  it('a wrong passphrase, and a record that can not be read: as before', async () => {
    const good = await sealed(BOTH, 'the one');
    const [one] = await two(good);
    expect(await one.ring.unlock('not the one')).toBe('wrong');
    expect(one.now).toMatchObject({ lock: 'locked', ids: ['gemini', 'firecrawl'] });
    idb.records.set('keys', { ...good, entries: { gemini: good.entries.firecrawl } });
    expect(await one.ring.unlock('the one')).toBe('damaged');
    expect(one.now).toMatchObject({ lock: 'damaged', ids: [] });
    await expect(one.ring.save('gemini', 'x')).rejects.toThrow('Unlock the keys first');
    await one.ring.forget();
    expect(stored()).toEqual({});

    // Met by a tab that is unlocked: damage, not a passphrase changed next door.
    const [again] = await two(good, 'the one');
    idb.records.set('keys', { ...good, entries: { gemini: good.entries.firecrawl } });
    await again.ring.refresh();
    expect([again.now.lock, again.now.relocked, again.ring.keys]).toEqual(['damaged', 0, {}]);
  });
});

describe('locked by hand', () => {
  it('while a read opens the keys, or a write lands: it stays locked, and the write is kept', async () => {
    const [one] = await two(await sealed(A, 'the one'), 'the one');
    during.opening = () => one.ring.lockNow();
    await one.ring.refresh();
    expect(during.opening).toBeNull();
    expect([one.now.lock, one.ring.keys, one.now.relocked]).toEqual(['locked', {}, 0]);

    await one.ring.unlock('the one');
    one.beforeWrite(async () => one.ring.lockNow());
    await one.ring.save('firecrawl', BOTH.firecrawl);
    expect([one.now.lock, one.ring.keys]).toEqual(['locked', {}]);
    expect(await opened('the one')).toEqual(BOTH);
  });

  it('a locked tab writes nothing', async () => {
    const [one] = await two(await sealed(A, 'the one'));
    const theirs = structuredClone(stored());
    await expect(one.ring.save('firecrawl', 'x')).rejects.toThrow('Unlock the keys first');
    await expect(one.ring.remove('gemini')).rejects.toThrow('Unlock the keys first');
    await expect(one.ring.setPassphrase('the first', ROUNDS)).rejects.toThrow('Unlock the keys first');
    await expect(one.ring.removePassphrase()).rejects.toThrow('Unlock the keys first');
    expect(stored()).toEqual(theirs);
  });
});

describe('one tab alone', () => {
  it('set, change and remove a passphrase, with keys saved and removed on the way', async () => {
    const one = tab();
    await one.ring.refresh();
    expect(stored()).toBeUndefined();
    await one.ring.save('gemini', A.gemini);
    await one.ring.setPassphrase('the first', ROUNDS);
    expect(isSealed()).toBe(true);
    await one.ring.save('firecrawl', BOTH.firecrawl);
    await one.ring.setPassphrase('the second', ROUNDS);
    expect(await opened('the second')).toEqual(BOTH);
    await one.ring.remove('gemini');
    one.ring.lockNow();
    expect([one.now.lock, one.now.ids, one.ring.keys]).toEqual(['locked', ['firecrawl'], {}]);
    expect(await one.ring.unlock('the second')).toBe('unlocked');
    await one.ring.removePassphrase();
    expect(stored()).toEqual({ firecrawl: BOTH.firecrawl });
    expect(one.now).toMatchObject({ lock: 'none', ids: ['firecrawl'], relocked: 0, writes: 6 });
  });

  it('a write that fails for another reason changes nothing here, and is not tried again', async () => {
    const [one] = await two(A);
    one.beforeWrite(async () => {
      throw new Error('The disk is full');
    });
    await expect(one.ring.save('firecrawl', 'x')).rejects.toThrow('The disk is full');
    expect(one.ring.keys).toEqual(A);
    expect(one.now.writes).toBe(0);
  });
});

// It takes a browser to run the state layer whole: these hold where each rule stands.
describe('the state layer', () => {
  const state = readFileSync(new URL('./state.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const ring = readFileSync(new URL('./key-ring.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n');

  it('the keys are written through the keeper alone, in the one queue, and not at all with saving off', () => {
    expect(state.match(/writeKeyRecord\(/g)).toHaveLength(1);
    expect(state).toContain("if (savingOffRef.current) return;\n        await writeKeyRecord(next, over);\n        channel.current?.postMessage('saved');");
    expect(state).toContain('queue: (work) => tabSync.run(work),');
    expect(state).toContain('hold: () => tabSync.hold(),');
    // No lock kept from a render: after a read in the same step it would still say what was drawn before.
    expect(state).not.toContain('keyLockRef');
  });

  it('the provider in use changes only after the key was written, from the keys as they were written', () => {
    expect(state).toMatch(/await keyRing\.save\(id, key\.trim\(\)\);\n[^\n]*\n\s+if \(isProviderId\(id\)\) setData/);
    expect(state).toMatch(/const left = providersWithKeys\(await keyRing\.remove\(id\)\);\n[^\n]*\n\s+setData/);
    expect(state).toMatch(/await keyRing\.forget\(\);\n\s+setData/);
  });

  it('a tab that starts over holds no key, and a read of the data reads the keys after it', () => {
    expect(state).toContain('keyRingRef.current?.clear();');
    expect(state).toContain('await tabSync.reload();\n    await keyRing.refresh();');
  });

  it('nothing in the queue waits for the queue', () => {
    const inside = ring.slice(ring.indexOf('  private change('));
    expect(inside).not.toMatch(/this\.refresh\(|parts\.queue\((?!async \(\) => \{\n      for)/);
  });
});
