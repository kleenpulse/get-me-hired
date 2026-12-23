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
// - Delete everything, here or in another tab, starts a new generation too, and nothing is said about the copies
//   built before it: they were deleted. Work that ends later asks `hold` first.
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
  /**
   * Another tab's data was read in: show it. `deleted`: that tab deleted everything first, so nothing of what this tab
   * held may stay, or be saved again.
   */
  replace: (data: AppData, deleted: boolean) => void;
  /** A copy made here wasn't saved, because another tab saved first. */
  dropped: (copy: AppData) => void;
  /** Another tab saved data in a newer format: this tab must be reloaded. Fired once. */
  newer: () => void;
  /**
   * A change was taken back (TakeBack): show this copy, the one from before the change. Not another tab's data, so
   * the screens stay as they are, with the caller's own "not saved" sentence. Called only for a write given a
   * TakeBack, so a tab that never passes one may leave it out.
   */
  restore?: (data: AppData) => void;
}

/**
 * For a change that tells the user when it wasn't saved: when its write doesn't land, the change comes off the
 * screen, and no copy holding it is ever written. `to` is the copy the change was made on. `unstored`: no write was
 * handed `to` yet, so it is retried as after a failed write.
 */
export interface TakeBack {
  to: AppData;
  unstored: boolean;
}

/**
 * `newer`: nothing was written, because the saved data is in a newer format (see `SyncEvents.newer`).
 * `stale`: nothing was written, because a record the change sets a CV version on is gone or was written since
 * it was read (storage.ts, `RecordChange.versions`). The data itself was not behind: this tab's copy stands.
 */
export type WriteOutcome = 'saved' | 'dropped' | 'failed' | 'newer' | 'stale';

/** JSON with object keys in order, so two copies built in different ways compare equal. */
export function stable(value: unknown): string {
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
 * make the screens keyed by reads (App.tsx) start over, clearing typed values.
 * Nor must storage's own list of the records that hold a CV version, which no
 * screen reads and which this tab's copy lacks after its own save.
 */
export function needsRekey(before: AppData, after: AppData): boolean {
  const shown = ({ huntInProgress: _hunt, revision: _revision, tabGeneration: _generation, tabNotes: _notes, cvFolders: _cv, ...rest }: AppData) => rest;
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
  /** Generations a take-back left: a copy built in one is never written, and says nothing (the caller said it). */
  private readonly takenBack = new Set<number>();
  /** The last generation before everything was deleted. A copy built in it, or earlier, is never written, silently. */
  private deletedThrough = -1;
  /** The copy this tab last gave the screen from here (start, replace, restore). */
  private lastShown: AppData | null = null;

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

  /**
   * For work that ends later than it starts (a hunt, a folder save): the answer says whether what it ends with may
   * still be shown and saved. False for good once everything was deleted, here or in another tab.
   */
  hold(): () => boolean {
    const at = this.deletedThrough;
    return () => this.deletedThrough === at;
  }

  /** The first read, when the app opens. */
  start(saved: AppData | null): AppData | null {
    this.revision = revisionOf(saved);
    this.lastShown = saved ? this.stamp(saved) : null;
    return this.lastShown;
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

  /**
   * Runs a read of what is stored that is not this class's own, such as the applications' records. It fails as the
   * read does; one that found data in a newer format marks this tab first, as a reload does, so the screen that says
   * to reload shows, and never only a "try again" that can't work.
   */
  async reading<T>(read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error) {
      if (error instanceof NewerDataError) await this.reload().catch(() => {});
      throw error;
    }
  }

  /**
   * Writes a copy of the data. Never over another tab's newer save, and never a copy built before a reload. With
   * `takeBack`, a write that doesn't land takes its change back in the same queue run (TakeBack).
   */
  write(data: AppData, change?: RecordChange, takeBack?: TakeBack): Promise<WriteOutcome> {
    return this.run(() => this.writeNow(data, change, takeBack));
  }

  /**
   * For a change that changed nothing: in the queue, after everything before it. Writes nothing, unless this tab's
   * last write failed: then its copy is not stored, so it is written now (saving again is the only retry there is).
   * `wrote` says whether a write was tried.
   *
   * A copy that is no longer this tab's (a read replaced it, or a take-back dropped it, before this ran) is answered
   * `dropped`: what the change left alone is not what the tab shows now, so "saved" could be untrue. Nothing is
   * written and nothing is said (no `dropped` event): no change of the user's was lost, and the caller says it.
   */
  settle(data: AppData): Promise<{ outcome: WriteOutcome; wrote: boolean }> {
    return this.run(async () => {
      if (this.outdated) return { outcome: 'newer' as const, wrote: false };
      if ((data.tabGeneration ?? 0) !== this.generation) return { outcome: 'dropped' as const, wrote: false };
      if (!this.failed) return { outcome: 'saved' as const, wrote: false };
      return { outcome: await this.writeNow(data), wrote: true };
    });
  }

  private async writeNow(data: AppData, change?: RecordChange, takeBack?: TakeBack): Promise<WriteOutcome> {
    // Read here, in the queue, so a write queued before this one that failed counts.
    const failedBefore = this.failed;
    const back = (to?: AppData, owed?: boolean) => takeBack && this.takeBack(to ?? takeBack.to, owed ?? (failedBefore || takeBack.unstored));
    if (this.outdated) {
      back();
      return 'newer';
    }
    const generation = data.tabGeneration ?? 0;
    if (generation !== this.generation) {
      // A take-back already took this copy's change off the screen, and its caller said so. Or everything was deleted.
      if (this.takenBack.has(generation) || generation <= this.deletedThrough) return 'dropped';
      this.events.dropped(data);
      // Built before a read the screen may not show yet: what was rendered since was built on this change too (React
      // runs it again on the newer data), so it goes, and the screen shows the copy last read. That copy is what
      // storage holds, so no write is owed for it (`unstored` was about the old copy).
      back(this.lastShown ?? this.stamp(emptyData()), failedBefore);
      return 'dropped';
    }
    const { tabGeneration: _generation, tabNotes: _notes, ...stored } = data;
    try {
      this.revision = await this.storage.save(stored, this.revision, change);
      this.failed = false;
      return 'saved';
    } catch (error) {
      if (error instanceof StaleRecordError) {
        back();
        return 'stale';
      }
      if (!(error instanceof StaleDataError)) {
        this.failed = true;
        back();
        return 'failed';
      }
      const before = this.generation;
      try {
        await this.readNow();
      } catch {
        // The other tab's save can't be read either. The revision is still the old one, so the next write is refused
        // too, and reads again.
        this.failed = true;
        back();
        return 'failed';
      }
      if (this.outdated) {
        back();
        return 'newer';
      }
      // The other tab deleted everything, this change with it: there is nothing to say.
      if (generation <= this.deletedThrough) return 'dropped';
      // A read that replaced nothing: storage is at this tab's revision, but refused the records (a record moved).
      if (this.generation === before) back();
      this.events.dropped(data);
      return 'dropped';
    }
  }

  /**
   * Takes a change back: every copy built in this generation is dropped, and the screen shows `to`. Nothing is read:
   * work this tab holds unstored stays, and `failed` says whether a write is still owed.
   */
  private takeBack(to: AppData, failed: boolean): void {
    this.takenBack.add(this.generation);
    this.generation += 1;
    this.failed = failed;
    const shown = this.stamp(to);
    this.lastShown = shown;
    this.events.restore?.(shown);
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

  /**
   * Clears the stored data (Delete everything): the next write starts again from revision 0, and no copy built before
   * is ever written, one already waiting in the queue included. When the work fails, nothing changes.
   */
  clear(work: () => Promise<void>): Promise<void> {
    return this.run(async () => {
      await work();
      this.revision = 0;
      this.failed = false;
      // The screen starts over empty (state.tsx), so a take-back from before the clear brings nothing back.
      this.lastShown = null;
      this.deleted();
    });
  }

  private deleted(): void {
    this.deletedThrough = this.generation;
    this.generation += 1;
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
    // Every save counts up, so no record, or a lower count, means another tab chose Delete everything.
    const deleted = revisionOf(saved) < this.revision;
    this.revision = revisionOf(saved);
    if (deleted) this.deleted();
    else this.generation += 1;
    // This tab's copy is replaced by what is stored, so nothing of it is left unwritten.
    this.failed = false;
    this.lastShown = this.stamp(saved ?? emptyData());
    this.events.replace(this.lastShown, deleted);
  }
}
