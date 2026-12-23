// A small stand-in for IndexedDB, for tests in Node: one database, one store,
// keys as strings. Requests in a transaction run one at a time, in the order
// they were made (requests made in a callback join the end), and their writes
// land only when the transaction completes. An abort drops them all, like the
// real thing. Transactions wait for each other as in a browser: a readwrite one
// starts once every one made before it is over, a readonly one once every
// readwrite one made before it is. Enough for app/storage.ts, nothing more.

type Value = unknown;

interface Range {
  lower: string;
  upper: string;
}

const inRange = (key: string, query: string | Range | undefined) =>
  query === undefined ? true : typeof query === 'string' ? key === query : key >= query.lower && key <= query.upper;

export function fakeIndexedDb(initial: Record<string, Value> = {}) {
  const records = new Map<string, Value>(Object.entries(initial));
  let transactions = 0;
  /** The transactions that are not over yet, in the order they were made. */
  const live: { writes: boolean; start: (() => void) | null }[] = [];
  const schedule = () => {
    for (const [at, waiting] of live.entries()) {
      if (live.slice(0, at).some((before) => waiting.writes || before.writes)) continue;
      const { start } = waiting;
      waiting.start = null;
      start?.();
    }
  };

  // With no mode a browser gives a readonly one. Here it is a readwrite one, since a wrapper in a test may pass none on.
  // That the app always names its mode is pinned in app/idb-queue.test.ts.
  const transaction = (_store?: string, mode: IDBTransactionMode = 'readwrite') => {
    transactions += 1;
    const writes = new Map<string, Value | typeof DELETE>();
    const queue: (() => void)[] = [];
    let aborted = false;
    let started = false;
    let running = false;
    const over = () => {
      const at = live.indexOf(self);
      if (at >= 0) live.splice(at, 1);
      schedule();
    };
    const read = (key: string) => (writes.has(key) ? writes.get(key) : records.get(key));
    const keys = () => [...new Set([...records.keys(), ...writes.keys()])].filter((key) => read(key) !== DELETE && read(key) !== undefined).sort();

    const tx = {
      oncomplete: null as ((event: Event) => void) | null,
      onerror: null as ((event: Event) => void) | null,
      onabort: null as ((event: Event) => void) | null,
      error: null,
      abort: () => {
        aborted = true;
        queue.length = 0;
        queueMicrotask(() => tx.onabort?.(new Event('abort')));
        over();
      },
      objectStore: () => store,
    };

    const request = <T>(work: () => T) => {
      const req = { result: undefined as T | undefined, onsuccess: null as ((event: Event) => void) | null, onerror: null };
      queue.push(() => {
        req.result = work();
        req.onsuccess?.(new Event('success'));
      });
      pump();
      return req;
    };

    const pump = () => {
      if (running || !started) return;
      running = true;
      setTimeout(function step() {
        if (aborted) return;
        const next = queue.shift();
        if (next) {
          try {
            next();
          } catch (error) {
            // A browser ends the transaction. Left open, it would hold back every one after it, and hide the error.
            if (!aborted) tx.abort();
            throw error;
          }
          setTimeout(step, 0);
          return;
        }
        for (const [key, value] of writes) {
          if (value === DELETE) records.delete(key);
          else records.set(key, value);
        }
        over();
        tx.oncomplete?.(new Event('complete'));
      }, 0);
    };

    const write = <T>(work: () => T) => {
      if (mode === 'readonly') throw new DOMException('The transaction is read-only.', 'ReadOnlyError');
      return request(work);
    };

    const store = {
      get: (key: string) => request(() => {
        const value = read(key);
        return value === DELETE ? undefined : structuredClone(value);
      }),
      put: (value: Value, key: string) => write(() => {
        writes.set(key, structuredClone(value));
        return key;
      }),
      delete: (key: string) => write(() => {
        writes.set(key, DELETE);
        return undefined;
      }),
      count: (query?: string | Range) => request(() => keys().filter((key) => inRange(key, query)).length),
      getAll: (query?: string | Range) => request(() => keys().filter((key) => inRange(key, query)).map((key) => structuredClone(read(key)))),
      clear: () => write(() => {
        for (const key of keys()) writes.set(key, DELETE);
        return undefined;
      }),
    };
    // One with no request still completes, once it has started.
    const self = {
      writes: mode !== 'readonly',
      start: () => {
        started = true;
        pump();
      },
    };
    live.push(self);
    schedule();
    return tx;
  };

  const database = { transaction, close: () => {} };
  return {
    factory: {
      open: () => {
        const req = { result: database, onsuccess: null as ((event: Event) => void) | null, onerror: null, onupgradeneeded: null };
        queueMicrotask(() => req.onsuccess?.(new Event('success')));
        return req;
      },
    },
    keyRange: { bound: (lower: string, upper: string): Range => ({ lower, upper }) },
    records,
    transactions: () => transactions,
  };
}

const DELETE = Symbol('delete');
