// The app's own saves: a hunt's marker, its progress and its result (FR-4.15), and the cost of a drafted profile.
// When one is refused because another tab saved first, nobody is there to press again, so it is made again here, on
// the data read in. No React: state.tsx gives it `commit`.

import type { AppData } from './data';
import type { WriteOutcome } from './tab-sync';

/** What a commit did: written, kept in memory (saving is off), or not saved. */
export type CommitOutcome = WriteOutcome | 'memory';

export type Change = (current: AppData) => AppData;

/** After this many refusals in a row, the app says that the change wasn't saved, and the work goes on without it. */
export const TRIES = 5;

/**
 * Saves the steps of one piece of work, one after another: each waits for the one before it to end, so a save made
 * again never lands over a newer one. A change must be safe to make again: when the data already holds it, it returns
 * the data it was given.
 *
 * `commit` is told whether a refusal is to be said to the user: only the last one is. `stands` is `TabSync.hold`'s
 * answer: once everything was deleted, nothing more is saved.
 */
export function keeper(commit: (change: Change, say: boolean) => Promise<CommitOutcome>, stands: () => boolean): (change: Change) => Promise<CommitOutcome> {
  let before: Promise<unknown> = Promise.resolve();

  const save = async (change: Change): Promise<CommitOutcome> => {
    for (let tries = 1; stands(); tries += 1) {
      const outcome = await commit(change, tries === TRIES);
      // 'failed' stays on screen and goes with this tab's next save, as any other change does.
      if (outcome !== 'dropped' || tries === TRIES) return outcome;
    }
    return 'dropped';
  };

  return (change) => {
    const next = before.then(() => save(change));
    before = next.catch(() => {});
    return next;
  };
}
