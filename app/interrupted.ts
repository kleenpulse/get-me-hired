// A hunt that stopped partway, because its tab closed or the browser ended it
// (FR-4.15, FRD §10.2 "Interrupted hunt found on open"). Its checkpoint holds
// what it found and spent so far. Settling it records it as a cancelled run on
// the day it ran, with that cost and those leads, so the monthly cap and
// History stay true and nothing it found is dropped. Running it again is then
// an ordinary new hunt.

import type { HuntCheckpointData, HuntResult, HuntStep } from '@/core/hunt';
import type { AppData, HuntCheckpoint } from './data';
import { addFound } from './found';

/**
 * The data with a hunt marked as in progress. One that stopped partway earlier is recorded first, so its cost and leads
 * aren't lost. The same data when this hunt is marked already: made again after a refused save (keep.ts), it changes nothing.
 */
export function markHunt(data: AppData, marker: HuntCheckpoint): AppData {
  if (data.huntInProgress?.at === marker.at) return data;
  return { ...settleInterrupted(data), huntInProgress: marker };
}

/** What the hunt marked `at` has found and spent so far. The same data without that marker, or when it holds as much. */
export function markProgress(data: AppData, at: string, found: HuntCheckpointData, steps: HuntStep[]): AppData {
  const marker = data.huntInProgress;
  if (marker?.at !== at || marker.usage.calls >= found.usage.calls) return data;
  return { ...data, huntInProgress: { ...marker, ...found, steps } };
}

/** The data with a stopped hunt recorded as a run. The same data when there is none. */
export function settleInterrupted(data: AppData): AppData {
  const checkpoint = data.huntInProgress;
  if (!checkpoint) return data;
  const result: HuntResult = {
    status: 'cancelled',
    leads: checkpoint.leads,
    dropped: checkpoint.dropped,
    steps: checkpoint.steps,
    usage: checkpoint.usage,
    chargedUsd: checkpoint.chargedUsd,
  };
  // Dated when it ran, so its cost lands in that month. addFound clears the checkpoint.
  return addFound(data, result, new Date(checkpoint.at), false, checkpoint.provider);
}
