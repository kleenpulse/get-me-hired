// The changes the app makes to the data on its own, worked out in one place: the two automatic moves (FRD §8.2
// rule 6) and retention (FR-9.7). The provider runs them on open, when the date changes and when their settings
// change. A guarded Settings save (app/settings-confirm.ts) runs them in the same update that checked the
// sentence, with the same clock, so what closes or clears is exactly what the user said yes to.

import { applyAutomaticMoves } from '@/core/lifecycle';
import type { AppData, Settings } from './data';
import { applyRetention } from './retention';

/** The data with every automatic change due on `today` made. The same object when none is due, so it settles. */
export function settled(data: AppData, today: string, moment: Date): AppData {
  let changed = false;
  const leads = data.leads.map((lead) => {
    const next = applyAutomaticMoves(lead, today, moment, data.settings.cadence);
    if (next !== lead) changed = true;
    return next;
  });
  const moved = changed ? { ...data, leads } : data;
  return applyRetention(moved, today, moved.settings.retentionDays);
}

/** The two settings that change data the moment they are saved. Only a guarded save may change them. */
export type GuardedSettings = Partial<Pick<Settings, 'cadence' | 'retentionDays'>>;

/** Decides, on the newest data, whether a guarded save may go ahead, with the clock the save will use. */
export type SaveCheck = (current: AppData, today: string, moment: Date) => boolean;

/**
 * One guarded save, as one update: null when `keep` refuses, else the data with the change saved and settled on
 * the same `today` and `moment` that `keep` saw.
 */
export function guardedSave(current: AppData, change: GuardedSettings, keep: SaveCheck, today: string, moment: Date): AppData | null {
  if (!keep(current, today, moment)) return null;
  return settled({ ...current, settings: { ...current.settings, ...change } }, today, moment);
}
