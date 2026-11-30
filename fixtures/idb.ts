// A small stand-in for IndexedDB, for tests in Node: one database, one store,
// keys as strings. Requests in a transaction run one at a time, in the order
// they were made (requests made in a callback join the end), and their writes
// land only when the transaction completes. An abort drops them all, like the
// real thing. Enough for app/storage.ts, nothing more.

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

  const transaction = () => {
    transactions += 1;
    const writes = new Map<string, Value | typeof DELETE>();
    const queue: (() => void)[] = [];
    let aborted = false;
    let running = false;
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
      if (running) return;
      running = true;
      setTimeout(function step() {
        if (aborted) return;
        const next = queue.shift();
        if (next) {
          next();
          setTimeout(step, 0);
          return;
        }
        for (const [key, value] of writes) {
          if (value === DELETE) records.delete(key);
          else records.set(key, value);
        }
        tx.oncomplete?.(new Event('complete'));
      }, 0);
    };

    const store = {
      get: (key: string) => request(() => {
        const value = read(key);
        return value === DELETE ? undefined : structuredClone(value);
      }),
      put: (value: Value, key: string) => request(() => {
        writes.set(key, structuredClone(value));
        return key;
      }),
      delete: (key: string) => request(() => {
        writes.set(key, DELETE);
        return undefined;
      }),
      count: (query?: string | Range) => request(() => keys().filter((key) => inRange(key, query)).length),
      getAll: (query?: string | Range) => request(() => keys().filter((key) => inRange(key, query)).map((key) => structuredClone(read(key)))),
      clear: () => request(() => {
        for (const key of keys()) writes.set(key, DELETE);
        return undefined;
      }),
    };
    // A transaction with no request still completes.
    pump();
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
