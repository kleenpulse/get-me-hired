// The copies of the data a commit writes itself, so the save effect doesn't write them a second time, without
// their records (FRD D24). Pure: no React, no DOM.
//
// A commit runs its change inside flushSync, and React 19 runs the save effect before flushSync returns, while
// the commit has not written yet. In development React runs the change twice and keeps the first result, so
// every result of that pass is noted, not only the last. The entry closes when flushSync returns: React may run
// the change again in a later render, on top of an update that was waiting (a rebase), and that copy was never
// written by the commit, so the save effect must write it.

export interface LedgerEntry<T extends object> {
  /** Notes a result of the change while the entry is open. A result that is `current` itself changed nothing. */
  note(result: T, current: T): void;
  /** Ends the entry: later results are not the commit's to write. */
  close(): void;
}

export interface CommitLedger<T extends object> {
  /** Opens an entry for one commit that will write. */
  open(): LedgerEntry<T>;
  /** True for a copy a commit wrote itself. */
  made(data: T): boolean;
}

export function commitLedger<T extends object>(): CommitLedger<T> {
  const written = new WeakSet<T>();
  return {
    open() {
      let open = true;
      return {
        note(result, current) {
          if (open && result !== current) written.add(result);
        },
        close() {
          open = false;
        },
      };
    },
    made: (data) => written.has(data),
  };
}
