import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Brief } from '@/core/brief';
import { fakeIndexedDb } from '@/fixtures/idb';
import { emptyData, type AppData } from './data';
import { loadData, recordKey, saveData, saveRecordEdits, StaleDataError, StaleKeysError, StaleRecordError, takeOnce, writeKeyRecord } from './storage';

// A browser runs the store's writes one after another, whichever tab asks for them. The app's guards against two tabs
// rest on that: each reads what is stored and writes over it in one transaction. So the stand-in for IndexedDB has to
// do the same, or two tabs could both "save" in a test, and a guard that broke would go unseen.

afterEach(() => vi.unstubAllGlobals());

const opened = async (initial: Record<string, unknown> = {}) => {
  const fake = fakeIndexedDb(initial);
  const database = await new Promise<ReturnType<typeof fake.factory.open>['result']>((resolve) => {
    const request = fake.factory.open();
    request.onsuccess = () => resolve(request.result);
  });
  return { ...fake, begin: (mode: IDBTransactionMode) => database.transaction('app', mode) };
};
type Tx = ReturnType<Awaited<ReturnType<typeof opened>>['begin']>;
/** Settles with how the transaction ended. */
const ended = (tx: Tx) =>
  new Promise<'completed' | 'aborted'>((resolve) => {
    tx.oncomplete = () => resolve('completed');
    tx.onabort = () => resolve('aborted');
  });
/** Reads `n` and writes one more, in one transaction. */
const add = (tx: Tx) => {
  const store = tx.objectStore();
  const read = store.get('n');
  read.onsuccess = () => store.put((read.result as number) + 1, 'n');
  return ended(tx);
};
const reads = (tx: Tx) => {
  const read = tx.objectStore().get('n');
  return ended(tx).then(() => read.result);
};

describe('the stand-in for IndexedDB', () => {
  it('runs overlapping writes one after another, in the order they were made', async () => {
    const { begin, records } = await opened({ n: 0 });
    await Promise.all(Array.from({ length: 5 }, () => add(begin('readwrite'))));
    expect(records.get('n')).toBe(5);
  });

  it('a read sees every write made before it, and none made after it', async () => {
    const { begin } = await opened({ n: 0 });
    const before = reads(begin('readonly'));
    const write = add(begin('readwrite'));
    const after = reads(begin('readonly'));
    expect([await before, await write, await after]).toEqual([0, 'completed', 1]);
  });

  it('reads overlap, and a write waits for every read made before it', async () => {
    const { begin } = await opened({ n: 0 });
    const steps: string[] = [];
    // Three requests in a row each, so that one after another they would not mix.
    const longRead = (name: string) => {
      const tx = begin('readonly');
      const store = tx.objectStore();
      const step = (left: number) => {
        store.get('n').onsuccess = () => {
          steps.push(name);
          if (left > 1) step(left - 1);
        };
      };
      step(3);
      return ended(tx);
    };
    const first = longRead('a');
    const second = longRead('b');
    const write = begin('readwrite');
    write.objectStore().put(1, 'n').onsuccess = () => steps.push('write');
    await Promise.all([first, second, ended(write)]);
    expect(steps.at(-1)).toBe('write');
    expect(steps.slice(0, 6).join('')).not.toMatch(/^(a{3}b{3}|b{3}a{3})$/);
    expect(steps).toHaveLength(7);
  });

  it('one that is aborted writes nothing and lets the next one go', async () => {
    const { begin, records } = await opened({ n: 0 });
    const stopped = begin('readwrite');
    const store = stopped.objectStore();
    store.put(10, 'n').onsuccess = () => stopped.abort();
    const next = add(begin('readwrite'));
    expect([await ended(stopped), await next, records.get('n')]).toEqual(['aborted', 'completed', 1]);
  });

  it('one that is aborted while it waits never runs, and holds nothing back', async () => {
    const { begin, records } = await opened({ n: 0 });
    const first = add(begin('readwrite'));
    const waiting = begin('readwrite');
    const ran = vi.fn();
    waiting.objectStore().put(10, 'n').onsuccess = ran;
    waiting.abort();
    const last = add(begin('readwrite'));
    expect([await ended(waiting), await first, await last]).toEqual(['aborted', 'completed', 'completed']);
    expect(ran).not.toHaveBeenCalled();
    expect(records.get('n')).toBe(2);
  });

  it('what is asked of one that waits runs in its order, once it starts', async () => {
    const { begin, records } = await opened({ n: 0 });
    const first = add(begin('readwrite'));
    const waiting = begin('readwrite');
    const store = waiting.objectStore();
    const seen: unknown[] = [];
    for (const n of [5, 6]) {
      store.get('n').onsuccess = (event) => seen.push(event.type);
      const read = store.get('n');
      read.onsuccess = () => seen.push(read.result);
      store.put(n, 'n');
    }
    expect([await first, await ended(waiting)]).toEqual(['completed', 'completed']);
    expect(seen).toEqual(['success', 1, 'success', 5]);
    expect(records.get('n')).toBe(6);
  });

  it('a readonly one takes no write', async () => {
    const { begin, records } = await opened({ n: 0 });
    const tx = begin('readonly');
    const store = tx.objectStore();
    for (const write of [() => store.put(1, 'n'), () => store.delete('n'), () => store.clear()]) expect(write).toThrow('The transaction is read-only.');
    expect(await ended(tx)).toBe('completed');
    expect(records.get('n')).toBe(0);
  });

  it('an error in a callback ends its transaction, comes out as it is, and holds nothing back', async () => {
    const surfaced: unknown[] = [];
    const real = setTimeout;
    // Thrown from a timer, it would fail the whole run, which is what a test with a real mistake wants.
    vi.stubGlobal('setTimeout', (work: () => void, ms: number) =>
      real(() => {
        try {
          work();
        } catch (error) {
          surfaced.push(error);
        }
      }, ms),
    );
    const { begin, records } = await opened({ n: 0 });
    const mistake = new Error('a mistake in the code under test');
    const broken = begin('readwrite');
    broken.objectStore().put(10, 'n').onsuccess = () => {
      throw mistake;
    };
    const next = add(begin('readwrite'));
    expect([await ended(broken), await next]).toEqual(['aborted', 'completed']);
    expect(surfaced).toEqual([mistake]);
    expect(records.get('n')).toBe(1);
  });
});

describe('two tabs that write at the same moment', () => {
  const setUp = (initial: Record<string, unknown>) => {
    const fake = fakeIndexedDb(initial);
    vi.stubGlobal('indexedDB', fake.factory);
    vi.stubGlobal('IDBKeyRange', fake.keyRange);
    return fake.records;
  };
  const stored = (): AppData => ({ ...emptyData(), revision: 5 });
  /** How each of the two ended: what it gave, or the name of its refusal. */
  const both = async (...writes: Promise<unknown>[]) => (await Promise.allSettled(writes)).map((end) => (end.status === 'fulfilled' ? 'saved' : (end.reason as Error).name));

  it('the data: one save lands, and the other is refused, so it never writes over what it didn’t read', async () => {
    setUp({ data: stored() });
    const mine = { ...stored(), settings: { ...stored().settings, dailyTarget: 11 } };
    const theirs = { ...stored(), settings: { ...stored().settings, dailyTarget: 12 } };
    expect(await both(saveData(mine, 5), saveData(theirs, 5))).toEqual(['saved', StaleDataError.name]);
    expect(await loadData()).toMatchObject({ revision: 6, settings: { dailyTarget: 11 } });
  });

  it('the keys: the same', async () => {
    const records = setUp({ data: stored() });
    expect(await both(writeKeyRecord({ gemini: 'invented-a' }, undefined), writeKeyRecord({ openrouter: 'invented-b' }, undefined))).toEqual(['saved', StaleKeysError.name]);
    expect(records.get('keys')).toEqual({ gemini: 'invented-a' });
  });

  it('a brief: the same', async () => {
    const posting = { link: '', source: 'paste' as const, receivedAt: '2026-12-01T09:00:00.000Z', text: 'We need React.' };
    const records = setUp({ data: stored(), [recordKey('one')]: { folder: 'one', posting, writtenAt: 1 } });
    const brief = (quote: string): Brief => ({ requirements: [{ id: 'q1', kind: 'must', label: quote, quote, skills: [] }], knockouts: [] }) as unknown as Brief;
    const edit = (quote: string) => saveRecordEdits([{ folder: 'one', readAt: 1, brief: brief(quote) }]);
    expect(await both(edit('We need'), edit('React'))).toEqual(['saved', StaleRecordError.name]);
    expect(records.get(recordKey('one'))).toMatchObject({ writtenAt: 2, brief: { requirements: [{ quote: 'We need' }] } });
  });

  it('words a closed page left behind: taken once, by the first', async () => {
    const records = setUp({ data: stored() });
    const tab = (dailyTarget: number) => takeOnce(['words'], (saved, fresh) => ({ data: saved && fresh.size > 0 ? { ...saved, settings: { ...saved.settings, dailyTarget } } : saved, news: [...fresh] }));
    expect(await Promise.all([tab(11), tab(12)])).toEqual([
      { wrote: true, news: ['words'] },
      { wrote: false, news: [] },
    ]);
    expect(await loadData()).toMatchObject({ revision: 6, settings: { dailyTarget: 11 } });
    expect(records.get('left-notes-taken')).toEqual(['words']);
  });
});

describe('the app’s own transactions', () => {
  it('each names its mode: with none, a browser would refuse its writes, and the stand-in here would not', () => {
    const source = readFileSync(new URL('./storage.ts', import.meta.url), 'utf8');
    const asked = [...source.matchAll(/\.transaction\(([^)]*)\)/g)].map(([, given]) => given);
    expect(asked.length).toBeGreaterThan(5);
    for (const given of asked) expect(given).toMatch(/^STORE, (?:'readonly'|'readwrite'|mode)$/);
  });
});
