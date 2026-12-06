// Which sources a hunt reads (FR-4.12, FR-10.3). Only the ones that can run
// are switches. Funding news and fresh posts both go through Firecrawl (FR-2.3):
// funding reads news pages, fresh posts search the web (FRD D26). Without a
// Firecrawl key they show as off with their reason, never as a switch that
// does nothing.

import { waitingSteps, type HuntStep } from '@/core/hunt';
import type { Settings } from './data';

export interface SourceSwitches {
  /** The Hacker News "Who is hiring?" thread. */
  community: boolean;
  /** Funding news. It runs only with a Firecrawl key saved. */
  funding: boolean;
  /**
   * Fresh hiring posts on LinkedIn and X, found through Firecrawl's search (FRD D26). It runs only with a
   * Firecrawl key saved. Written to get-me-hired.json only when false, so a file with default settings keeps
   * its bytes (FRD §11.3), and `false` is why the data says format 8 (formatVersionFor).
   */
  posts: boolean;
}

export const DEFAULT_SOURCES: SourceSwitches = { community: true, funding: true, posts: true };

/** The sources a real hunt will run with: those switched on, funding and fresh posts only with a Firecrawl key. */
export function huntSources(settings: Pick<Settings, 'sources'>, readerKey: boolean): SourceSwitches {
  return {
    funding: readerKey && settings.sources.funding,
    community: settings.sources.community,
    posts: readerKey && settings.sources.posts,
  };
}

/** False when every source is off, so a hunt would search nothing. */
export function anySourceOn(settings: Pick<Settings, 'sources'>, readerKey: boolean): boolean {
  const on = huntSources(settings, readerKey);
  return on.funding || on.community || on.posts;
}

/**
 * A saved set of switches. Data saved before the funding switch existed has only `community`, and data
 * saved before the fresh posts switch has no `posts`.
 */
export function isSourceSwitches(value: unknown): value is Pick<SourceSwitches, 'community'> & { funding?: boolean; posts?: boolean } {
  if (typeof value !== 'object' || value === null) return false;
  const switches = value as { community?: unknown; funding?: unknown; posts?: unknown };
  return (
    typeof switches.community === 'boolean' &&
    (switches.funding === undefined || typeof switches.funding === 'boolean') &&
    (switches.posts === undefined || typeof switches.posts === 'boolean')
  );
}

/** The switches from saved data or a backup: only what they hold, funding and fresh posts on when they don't say. */
export function readSources(value: unknown): SourceSwitches | null {
  if (!isSourceSwitches(value)) return null;
  return { community: value.community, funding: value.funding ?? DEFAULT_SOURCES.funding, posts: value.posts ?? DEFAULT_SOURCES.posts };
}

/**
 * The steps of a hunt that couldn't even load (offline, say), by the same rule as real-hunt.ts: a stage
 * switched off says so, funding and fresh posts with no Firecrawl key say they need one, and the rest failed.
 */
export function stepsWhenLoadFailed(switches: SourceSwitches, readerKey: boolean): HuntStep[] {
  return waitingSteps().map((step): HuntStep => {
    const stage = step.id === 'freshness' ? 'posts' : step.id;
    if (stage !== 'contacts' && !switches[stage]) return { ...step, state: 'skipped', skipReason: 'switched-off' };
    if ((stage === 'posts' || stage === 'funding') && !readerKey) return { ...step, state: 'skipped', skipReason: 'needs-page-reader' };
    return { ...step, state: 'failed' };
  });
}

/** The switches as get-me-hired.json holds them: `posts` only when it is off, so default settings keep their bytes. */
export function sourcesForFile(sources: SourceSwitches): Pick<SourceSwitches, 'community' | 'funding'> & { posts?: false } {
  return { community: sources.community, funding: sources.funding, ...(sources.posts === false ? { posts: false as const } : {}) };
}
