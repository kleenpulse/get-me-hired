// Keeps one tab's copy of the data in step with the other tabs (NFR-7). All tabs
// save one IndexedDB record whole, so a tab must never write a copy built from
// data another tab has since replaced.
//
// - Every write goes over the revision this tab last read or wrote. storage.ts
//   refuses it, inside one transaction, when another tab saved in between.
// - Reads and writes run one at a time, in order, so this tab's own writes never
//   look stale to it.
// - Each copy of the data in memory carries the generation it was read in.
//   Reading another tab's data starts a new generation, and every change made
//   after that is built on the new data, so it carries the new generation. A
//   write still carrying an older one was built before the read, from data that
//   is gone: it is dropped, even though the revision would let it through.
// - When another tab saved data in a newer format (FRD §11.4), this tab can't
//   read it, so it must never write over it: it says so once, keeps what it
//   shows, and from then on writes nothing.

import { emptyData, type AppData } from './data';
import { NewerDataError, revisionOf, StaleDataError, StaleRecordError, type RecordChange, type RecordEdit } from './storage';

export interface SyncStorage {
  load: () => Promise<AppData | null>;
  /** Writes over revision `base`, with any records in the same transaction, and resolves with the new revision, or rejects with `StaleDataError`. */
  save: (data: AppData, base: number, change?: RecordChange) => Promise<number>;
  /** Saves records on their own, over the copies read (storage.ts, saveRecordEdits). */
  saveRecords?: (edits: readonly RecordEdit[]) => Promise<void>;
}

/** `stale`: a record changed or went since it was read; nothing was written. */
export type RecordOutcome = 'saved' | 'stale' | 'newer' | 'failed';

export interface SyncEvents {
  /** Another tab's data was read in: show it. */
  replace: (data: AppData) => void;
  /** A change made here wasn't saved, because another tab saved first. */
  dropped: () => void;
  /** Another tab saved data in a newer format: this tab must be reloaded. Fired once. */
  newer: () => void;
}

/**
 * `newer`: nothing was written, because the saved data is in a newer format (see `SyncEvents.newer`).
 * `stale`: nothing was written, because a record the change sets a CV version on is gone or was written since
 * it was read (storage.ts, `RecordChange.versions`). The data itself was not behind: this tab's copy stands.
 */
export type WriteOutcome = 'saved' | 'dropped' | 'failed' | 'newer' | 'stale';

/** JSON with object keys in order, so two copies built in different ways compare equal. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : entry,
  );
}

/**
 * True when data read in from another tab differs from this tab's copy in
 * anything a screen shows. A hunt in another tab saves its progress about once
 * a second (FR-4.15): those saves change only `huntInProgress`, and must not
 * make every screen here start over, closing dialogs and clearing typed values.
 * Nor must storage's own list of the records that hold a CV version, which no
 * screen reads and which this tab's copy lacks after its own save.
 */
export function needsRekey(before: AppData, after: AppData): boolean {
  const shown = ({ huntInProgress: _hunt, revision: _revision, tabGeneration: _generation, cvFolders: _cv, ...rest }: AppData) => rest;
  return stable(shown(before)) !== stable(shown(after));
}

export class TabSync {
  private revision = 0;
  private generation = 0;
  /** Set for good once the saved data is in a newer format. */
  private outdated = false;
  /**
   * True while this tab's last write failed, so its copy is not stored. Cleared by a write that saved, and by a
   * read that replaced the copy. A record refused ('stale') or a newer format leaves it as it was.
   */
  private failed = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: SyncStorage,
    private readonly events: SyncEvents,
  ) {}

  /** The revision this tab last read or wrote. */
  currentRevision(): number {
    return this.revision;
  }

  /** Marks data as built in this tab's current generation. */
  stamp(data: AppData): AppData {
    return { ...data, tabGeneration: this.generation };
  }

  /** The first read, when the app opens. */
  start(saved: AppData | null): AppData | null {
    this.revision = revisionOf(saved);
    return saved ? this.stamp(saved) : null;
  }

  /** Runs storage work in this tab's queue, after everything queued before it. */
  run<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => {});
    return next;
  }

  /** Reads the saved data again, after another tab saved. Nothing changes when the revision is the same. */
  reload(): Promise<void> {
    return this.run(() => this.readNow());
  }

  /** Writes a copy of the data. Never over another tab's newer save, and never a copy built before a reload. */
  write(data: AppData, change?: RecordChange): Promise<WriteOutcome> {
    return this.run(() => this.writeNow(data, change));
  }

  /**
   * For a change that changed nothing: in the queue, after everything before it. Writes nothing, unless this tab's
   * last write failed: then its copy is not stored, so it is written now (saving again is the only retry there is).
   * `wrote` says whether a write was tried.
   */
  settle(data: AppData): Promise<{ outcome: WriteOutcome; wrote: boolean }> {
    return this.run(async () => {
      if (this.outdated) return { outcome: 'newer' as const, wrote: false };
      if (!this.failed) return { outcome: 'saved' as const, wrote: false };
      return { outcome: await this.writeNow(data), wrote: true };
    });
  }

  private async writeNow(data: AppData, change?: RecordChange): Promise<WriteOutcome> {
    if (this.outdated) return 'newer';
    if ((data.tabGeneration ?? 0) !== this.generation) {
      this.events.dropped();
      return 'dropped';
    }
    const { tabGeneration: _, ...stored } = data;
    try {
      this.revision = await this.storage.save(stored, this.revision, change);
      this.failed = false;
      return 'saved';
    } catch (error) {
      if (error instanceof StaleRecordError) return 'stale';
      if (!(error instanceof StaleDataError)) {
        this.failed = true;
        return 'failed';
      }
      await this.readNow();
      if (this.outdated) return 'newer';
      this.events.dropped();
      return 'dropped';
    }
  }

  /**
   * Saves record edits on their own, in this tab's queue. Refused when this tab
   * already knows the data is in a newer format; a newer format found by the
   * save itself is said once, as for a data save.
   */
  writeRecords(edits: readonly RecordEdit[]): Promise<RecordOutcome> {
    return this.run(async (): Promise<RecordOutcome> => {
      if (this.outdated) return 'newer';
      if (!this.storage.saveRecords) return 'failed';
      try {
        await this.storage.saveRecords(edits);
        return 'saved';
      } catch (error) {
        if (error instanceof NewerDataError) {
          if (!this.outdated) {
            this.outdated = true;
            this.events.newer();
          }
          return 'newer';
        }
        return error instanceof StaleRecordError ? 'stale' : 'failed';
      }
    });
  }

  /** Clears the stored data (Delete everything): the next write starts again from revision 0. */
  clear(work: () => Promise<void>): Promise<void> {
    return this.run(async () => {
      await work();
      this.revision = 0;
      this.failed = false;
    });
  }

  private async readNow(): Promise<void> {
    if (this.outdated) return;
    let saved: AppData | null;
    try {
      saved = await this.storage.load();
    } catch (error) {
      if (!(error instanceof NewerDataError)) throw error;
      // Kept as it is: this tab's copy stays on screen, and nothing is written over the newer data.
      this.outdated = true;
      this.events.newer();
      return;
    }
    // Same revision: nothing changed, including nothing stored yet on a first visit.
    if (revisionOf(saved) === this.revision) return;
    this.revision = revisionOf(saved);
    this.generation += 1;
    // This tab's copy is replaced by what is stored, so nothing of it is left unwritten.
    this.failed = false;
    // No record any more: another tab chose Delete everything.
    this.events.replace(this.stamp(saved ?? emptyData()));
  }
}
