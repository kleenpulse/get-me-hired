// Which sources a hunt reads (FR-4.12, FR-10.3). Only the ones that can run
// are switches. Funding news runs through Firecrawl, the page reader (FR-2.3),
// so without a Firecrawl key it shows as off with its reason. Fresh posts need
// web search, so they always show that way for now, never as a switch that
// does nothing.

import type { Settings } from './data';

export interface SourceSwitches {
  /** The Hacker News "Who is hiring?" thread. */
  community: boolean;
  /** Funding news. It runs only with a Firecrawl key saved. */
  funding: boolean;
}

export const DEFAULT_SOURCES: SourceSwitches = { community: true, funding: true };

/** The sources a real hunt runs with, for createRealHunt. */
export function huntSources(settings: Pick<Settings, 'sources'>, readerKey: boolean): { funding: boolean; community: boolean } {
  return { funding: readerKey && settings.sources.funding, community: settings.sources.community };
}

/** False when every source is off, so a hunt would search nothing. */
export function anySourceOn(settings: Pick<Settings, 'sources'>, readerKey: boolean): boolean {
  const on = huntSources(settings, readerKey);
  return on.funding || on.community;
}

/** A saved set of switches. Data saved before the funding switch existed has only `community`. */
export function isSourceSwitches(value: unknown): value is Pick<SourceSwitches, 'community'> & { funding?: boolean } {
  if (typeof value !== 'object' || value === null) return false;
  const switches = value as { community?: unknown; funding?: unknown };
  return typeof switches.community === 'boolean' && (switches.funding === undefined || typeof switches.funding === 'boolean');
}

/** The switches from saved data or a backup: only what they hold, funding on when they don't say. */
export function readSources(value: unknown): SourceSwitches | null {
  if (!isSourceSwitches(value)) return null;
  return { community: value.community, funding: value.funding ?? DEFAULT_SOURCES.funding };
}
