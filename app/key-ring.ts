// The stored keys as this tab holds them (FR-2.4, FR-10.4): the record last read or written, the keys in it while
// they can be read, and the lock. Tabs share one record. A key saved or a passphrase set here is written only over the
// record this tab's keys came from: anything else would drop a key saved next door, or put plain keys over encrypted
// ones. The keys live only here, never in React state or context (see AppState.keyProviders).

import { newPassphrase, openKeys, sealedKeyIds, sealKeys, unlock, WrongPassphraseError, type SealedKeys, type Unlocked } from '@/core/key-crypto';
import { PROVIDER_IDS, type KeyId, type ProviderId } from '@/core/providers';
import { readKeyRecord, StaleKeysError, type KeyRecord, type StoredKeys } from './storage';

/**
 * How the stored keys are kept: `none`, plain; `locked`, encrypted, and this tab hasn't been given the passphrase;
 * `unlocked`, it has; `damaged`, encrypted, and they can't be read.
 */
export type KeyLock = 'none' | 'locked' | 'unlocked' | 'damaged';

export function providersWithKeys(keys: StoredKeys): ProviderId[] {
  return PROVIDER_IDS.filter((id) => Boolean(keys[id]));
}

/** Everything that has a key: the providers, then Firecrawl. */
export function keyIdsWith(keys: StoredKeys): KeyId[] {
  return [...providersWithKeys(keys), ...(keys.firecrawl ? (['firecrawl'] as const) : [])];
}

export interface KeyRingParts {
  load: () => Promise<KeyRecord>;
  /** Writes `next` over the record `over` (as it is stored), or rejects with StaleKeysError and writes nothing. */
  write: (next: StoredKeys | SealedKeys, over: unknown) => Promise<void>;
  /** This tab's one queue for storage work (TabSync.run). Every read and write here goes through it, one at a time. */
  queue: <T>(work: () => Promise<T>) => Promise<T>;
  /** Whether what was pressed now may still be saved later: false once everything was deleted (TabSync.hold). */
  hold: () => () => boolean;
  /** The lock and what has a key, for the screen. */
  shown: (lock: KeyLock, ids: KeyId[]) => void;
  /** Another tab changed the passphrase, so the keys that were unlocked here are locked. */
  relocked: () => void;
}

/** What this tab held when the user pressed. */
interface Press {
  stands: () => boolean;
  lock: KeyLock;
  held: Unlocked | null;
  keys: StoredKeys;
}

interface Kept {
  keys: StoredKeys;
  /** What they are sealed with. Null: stored plain. */
  held: Unlocked | null;
}

export class KeyRing {
  private record: KeyRecord = readKeyRecord(undefined);
  /** The AES key derived from the passphrase, while unlocked. In memory only, so each tab asks once and a reload asks again. */
  private held: Unlocked | null = null;
  private opened: StoredKeys = {};

  constructor(private readonly parts: KeyRingParts) {}

  /** From the record held, never from what is on screen: that is the lock as last drawn. */
  get lock(): KeyLock {
    if (this.record.kind === 'plain') return 'none';
    if (this.record.kind === 'damaged') return 'damaged';
    return this.held ? 'unlocked' : 'locked';
  }

  /** The keys, as far as this tab can read them. */
  get keys(): StoredKeys {
    if (this.record.kind === 'plain') return this.record.keys;
    return this.lock === 'unlocked' ? this.opened : {};
  }

  /** Reads the record again, after another tab saved. */
  refresh(): Promise<void> {
    return this.parts.queue(() => this.read());
  }

  /** Adds a key, or replaces it. Resolves with the keys as they were written. */
  async save(id: KeyId, value: string): Promise<StoredKeys> {
    return this.change(this.press(), ({ keys, held }) => ({ keys: { ...keys, [id]: value }, held }));
  }

  /** Removes a key: the one held at the press. A key saved in its place next door stays. */
  async remove(id: KeyId): Promise<StoredKeys> {
    const press = this.press();
    return this.change(press, ({ keys, held }) => {
      const { [id]: value, ...rest } = keys;
      if (value !== undefined && value !== press.keys[id]) throw new StaleKeysError();
      return { keys: rest, held };
    });
  }

  /** Encrypts the keys with a new passphrase, or changes it while unlocked. */
  async setPassphrase(passphrase: string, iterations?: number): Promise<void> {
    const press = this.press();
    // Takes 0.2 to 0.3 seconds, so not in the queue. What it seals is read after it.
    const held = await newPassphrase(passphrase, iterations);
    await this.change(press, ({ keys }) => ({ keys, held }));
  }

  /** Stores the keys without a passphrase again. */
  async removePassphrase(): Promise<void> {
    const press = this.press();
    if (press.lock !== 'unlocked') throw new Error('Unlock the keys first');
    await this.change(press, ({ keys }) => ({ keys, held: null }));
  }

  /** Deletes every key, when they can't be opened. Never tried again: the yes was given over the record held then. */
  async forget(): Promise<void> {
    const { raw } = this.record;
    await this.parts.queue(async () => {
      await this.write({}, raw);
      this.land(readKeyRecord({}));
    });
  }

  /** Opens the keys with the passphrase. `wrong`: it isn't right; `damaged`: the stored keys can't be read. */
  async unlock(passphrase: string): Promise<'unlocked' | 'wrong' | 'damaged'> {
    let held: Unlocked | null = null;
    for (;;) {
      // Read again after each derivation: it takes long enough for another tab to save a key or set a new passphrase.
      const met = await this.parts.queue(() => this.openWith(held));
      if (typeof met === 'string') return met;
      try {
        held = await unlock(met, passphrase);
      } catch (error) {
        if (error instanceof WrongPassphraseError) return 'wrong';
        this.land({ kind: 'damaged', raw: met });
        return 'damaged';
      }
    }
  }

  /** Forgets the keys in this tab until the passphrase is entered again. */
  lockNow(): void {
    if (this.lock === 'unlocked') this.land(this.record);
  }

  /** Everything was deleted, here or in another tab: nothing is stored any more. */
  clear(): void {
    this.land(readKeyRecord(undefined));
  }

  private press(): Press {
    if (this.lock === 'locked' || this.lock === 'damaged') throw new Error('Unlock the keys first');
    return { stands: this.parts.hold(), lock: this.lock, held: this.held, keys: this.keys };
  }

  /**
   * One change, made of the keys as they are when its turn comes. When another tab saved first and that wasn't heard
   * yet, it is made once more on what is stored now, but only under the lock the user pressed under: a key typed over
   * plain keys is never written over encrypted ones, nor a passphrase over another tab's new one.
   */
  private change(press: Press, make: (now: Kept) => Kept): Promise<StoredKeys> {
    return this.parts.queue(async () => {
      for (let again = false; ; again = true) {
        if (!press.stands() || this.lock !== press.lock || this.held !== press.held) throw new StaleKeysError();
        const over = this.record.raw;
        const next = make({ keys: this.keys, held: this.held });
        const record = next.held ? await sealKeys(next.keys, next.held) : next.keys;
        try {
          await this.write(record, over);
        } catch (error) {
          // No record any more: everything was deleted next door, so nothing is put back.
          if (!(error instanceof StaleKeysError) || again || this.record.raw === undefined) throw error;
          continue;
        }
        // Locked by hand while it was written: it stays locked.
        this.land(readKeyRecord(record), this.held === press.held ? next.held : null, next.keys);
        return next.keys;
      }
    });
  }

  /** Writes over the record `over`. Refused, this tab holds what is stored now, and the refusal goes on. */
  private async write(next: StoredKeys | SealedKeys, over: unknown): Promise<void> {
    try {
      await this.parts.write(next, over);
    } catch (error) {
      if (error instanceof StaleKeysError) await this.read();
      throw error;
    }
  }

  /**
   * Takes in the record as stored. Sealed keys open only with the key this tab already holds for that same record.
   * Runs in the queue. Never call `refresh` or TabSync.reload from here on: they would wait for the step they are in.
   */
  private async read(): Promise<void> {
    const record = await this.parts.load();
    const { held } = this;
    if (record.kind !== 'sealed' || !held) return this.land(record);
    let opened: StoredKeys;
    try {
      opened = await openKeys(record.sealed, held);
    } catch (error) {
      // The held key fits the record but an entry won't open: damaged, not changed elsewhere.
      if (!(error instanceof WrongPassphraseError)) return this.land({ kind: 'damaged', raw: record.raw });
      this.land(record);
      return this.parts.relocked();
    }
    // Locked by hand while they were being opened: they stay locked.
    this.land(record, this.held === held ? held : null, opened);
  }

  /** Opens what is stored with `held`. Gives the sealed record back when that isn't its key. */
  private async openWith(held: Unlocked | null): Promise<'unlocked' | 'damaged' | SealedKeys> {
    const record = await this.parts.load();
    if (record.kind !== 'sealed') {
      this.land(record);
      return record.kind === 'damaged' ? 'damaged' : 'unlocked';
    }
    if (!held) return record.sealed;
    try {
      this.land(record, held, await openKeys(record.sealed, held));
      return 'unlocked';
    } catch (error) {
      if (error instanceof WrongPassphraseError) return record.sealed;
      // The check entry proved the passphrase right, so any failure from here is damage.
      this.land({ kind: 'damaged', raw: record.raw });
      return 'damaged';
    }
  }

  /** The one place where the record, the key and the keys change: always together, in one step. */
  private land(record: KeyRecord, held: Unlocked | null = null, opened: StoredKeys = {}): void {
    this.record = record;
    this.held = record.kind === 'sealed' ? held : null;
    this.opened = this.held ? opened : {};
    this.parts.shown(this.lock, this.lock === 'locked' && record.kind === 'sealed' ? sealedKeyIds(record.sealed) : keyIdsWith(this.keys));
  }
}
