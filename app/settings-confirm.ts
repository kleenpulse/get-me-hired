// The two Settings confirms that carry a count (app/confirm.ts): saving follow-up
// rules that close emailed leads, and a shorter retention period that clears
// details now. The sentence is worked out on the newest data inside the save's
// own update (saveSettingsIf in app/state.tsx), with the clock that update closes
// and clears by, and a different one is asked again (askThenAct), so a save never
// closes or clears more than the user said yes to. Null: nothing would change, so
// there's nothing to ask.

import type { Cadence } from '@/core/lifecycle';
import { closedByCadence } from '@/core/lifecycle';
import type { Lead } from '@/core/lead';
import type { AppData } from './data';
import { askThenAct } from './confirm';
import { retentionDue } from './retention';
import { strings } from './strings';

export function closesSentence(leads: readonly Lead[], today: string, now: Date, cadence: Cadence): string | null {
  const closing = closedByCadence(leads, today, now, cadence);
  return closing > 0 ? strings.settings.day.closes(closing) : null;
}

export function retentionSentence(data: Pick<AppData, 'leads' | 'runs'>, today: string, days: number): string | null {
  const due = retentionDue(data, today, days);
  return due.leads > 0 || due.reports > 0 ? strings.settings.retention.confirm(due.leads, due.reports) : null;
}

/** The sentence a save would ask with, on the given data and clock. */
export type SentenceOf<D> = (data: D, today: string, moment: Date) => string | null;

/** One guarded save: `keep` decides on the newest data and the save's clock. Refused, it returns what keep saw. */
export type SaveIf<D> = (keep: (current: D, today: string, moment: Date) => boolean) => { saved: true } | { saved: false; current: D; today: string; moment: Date };

/**
 * Saves a setting that changes data now, asking first when its sentence says it would. Every check runs inside
 * the save: the first saves at once only when nothing would change, and each yes saves only while the sentence is
 * still the one shown (or nothing would change any more). Refused, it asks again with the sentence the save saw.
 */
export async function askThenSave<D>(ask: (body: string) => Promise<boolean>, sentenceOf: SentenceOf<D>, saveIf: SaveIf<D>): Promise<'saved' | 'no' | 'too-often'> {
  /** Saves if the sentence is null or `allowed`. Null when saved; else the sentence the save refused on. */
  const attempt = (allowed: string | null): string | null => {
    const result = saveIf((current, today, moment) => {
      const sentence = sentenceOf(current, today, moment);
      return sentence === null || sentence === allowed;
    });
    return result.saved ? null : sentenceOf(result.current, result.today, result.moment);
  };
  const first = attempt(null);
  if (first === null) return 'saved';
  const outcome = await askThenAct(ask, first, async (shown) => {
    const latest = attempt(shown);
    return latest === null ? { kind: 'done' } : { kind: 'changed', body: latest };
  });
  return outcome === 'done' ? 'saved' : outcome === 'too-often' ? 'too-often' : 'no';
}

/** A card's status line, and what was saved, given to whichever copy of the card is on screen. */
export interface StatusSlot<T> {
  /** Gives the outcome to the card attached now. With none attached (Settings was left), it goes nowhere. */
  say: (outcome: T) => void;
  /** Called by a mounted card with its own handler. Returns the detach, which removes only this handler. */
  attach: (show: (outcome: T) => void) => () => void;
}

/**
 * Settings can be left and opened again while a card's work runs, and the new card reads its fields from the data it was
 * drawn with. An outcome can arrive after that, so it goes through a slot to the card the user sees, with the values
 * saved: the card shows them, never fields that disagree with the store.
 */
export function statusSlot<T>(): StatusSlot<T> {
  let shown: ((outcome: T) => void) | null = null;
  return {
    say: (outcome) => shown?.(outcome),
    attach: (show) => {
      shown = show;
      return () => {
        if (shown === show) shown = null;
      };
    },
  };
}

/** One slot for each card, never shared, so a line never lands on another card. */
export const dayStatus = statusSlot<{ text: string; cadence?: Cadence }>();
export const retentionStatus = statusSlot<{ text: string; days?: number }>();
/**
 * The passphrase card's line: its tone and words only, never a passphrase or a key. `encrypted` is how the keys are
 * stored while the words are true, left out when they don't depend on it.
 */
export interface PassphraseLine {
  tone: 'info' | 'failure';
  text: string;
  encrypted?: boolean;
}
export const passphraseStatus = statusSlot<PassphraseLine>();

/** Whether a piece of work is running, outside any card, so a card drawn while it runs reads it on mount. */
export interface BusyFlag {
  get: () => boolean;
  subscribe: (listener: () => void) => () => void;
  /** Runs `work` while nothing else runs under this flag. False, without running it, when something does. */
  run: (work: () => Promise<void>) => Promise<boolean>;
}

export function busyFlag(): BusyFlag {
  let busy = false;
  const listeners = new Set<() => void>();
  const set = (next: boolean) => {
    busy = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => busy,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    run: async (work) => {
      if (busy) return false;
      set(true);
      try {
        await work();
        return true;
      } finally {
        set(false);
      }
    },
  };
}

/**
 * The passphrase actions (set, change, remove, unlock, forget) run one at a time. Settings can be left and
 * opened again mid-run; without this, the new card's buttons would be on, and a Remove during a Set would end with the
 * passphrase set again after "removed".
 */
export const passphraseWork = busyFlag();
