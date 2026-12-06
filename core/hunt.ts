// The shape of a hunt as the screens see it (FR-4.10). A real hunt and the
// sample hunt both speak this, so the screens don't care which one is running.

import type { Lead } from './lead';
import type { Usage } from './prices';
import type { KeyProblem } from './providers';

/** The stages of a hunt, in the order they run (FRD §12). */
export const HUNT_STEPS = ['posts', 'freshness', 'funding', 'community', 'contacts'] as const;
export type HuntStepId = (typeof HUNT_STEPS)[number];

/** `skipped`: the step can't run with what the user has, such as a search step with no web search. */
export type HuntStepState = 'waiting' | 'running' | 'done' | 'failed' | 'skipped';

export interface HuntStep {
  id: HuntStepId;
  state: HuntStepState;
  /** How many items the step handled. `null` until it is known. */
  count: number | null;
  /**
   * Why a `skipped` step didn't run. `needs-page-reader`: funding news needs a
   * Firecrawl key (FR-2.3). `no-cost-bound` is only in runs saved before Firecrawl.
   */
  skipReason?: 'needs-search' | 'needs-page-reader' | 'switched-off' | 'not-built' | 'no-cost-bound' | 'no-region';
}

/** Why a lead was dropped (FRD §9.1). Every dropped lead has exactly one. */
export const DROP_REASONS = [
  'stale',
  'too-popular',
  'recruiter',
  'role-mismatch',
  'location',
  'pay-below-floor',
  'skip-list',
  'do-not-contact',
  'duplicate',
  'unverifiable',
] as const;
export type DropReason = (typeof DROP_REASONS)[number];

export interface DroppedLead {
  company: string;
  reason: DropReason;
  sourceUrl: string;
}

/**
 * Why the funding stage left a round from a listing out without keeping it,
 * other than a failed check at its second read. Every round a listing gives
 * either gets one of these, or is read a second time and then kept or dropped
 * as unverifiable. Some of them also drop the round with a reason (stale,
 * unverifiable); the rest were silent before, so a dry run couldn't say why.
 *
 * `later-stage` is counted on the listing, or at the article for a round the
 * listing named no stage for. `no-stage`: neither the listing nor its article
 * named one. `stale` is counted on the listing, or at the article when the date
 * it prints is more than 14 days old (and the round is dropped as stale too).
 */
export const FUNDING_SKIPS = [
  'company-not-in-text',
  'link-not-on-page',
  'round-not-in-text',
  'later-stage',
  'no-stage',
  'listing-link',
  'no-full-date',
  'stale',
  'future-date',
  'listed-twice',
] as const;
export type FundingSkip = (typeof FUNDING_SKIPS)[number];

/** How many of one listing's rounds were left out for one cause. */
export interface FundingSkipCount {
  /** The listing's host name, as in `failedSources`. */
  host: string;
  reason: FundingSkip;
  count: number;
}

/**
 * Why the fresh posts stage left a search result out before any model saw it.
 * These are counted, not dropped as leads: none of them has a company yet.
 *
 * `stale`: its post ID decodes to more than 24 hours ago. `no-post-id`: its
 * address holds no LinkedIn or X post ID (a profile, a job page, an article),
 * so its age can't be checked. `bad-post-id`: the ID decodes to before 2010 or
 * to the future. `listed-twice`: the same post came back again.
 */
export const POST_SKIPS = ['stale', 'no-post-id', 'bad-post-id', 'listed-twice'] as const;
export type PostSkip = (typeof POST_SKIPS)[number];

export interface PostSkipCount {
  reason: PostSkip;
  count: number;
}

/** One fresh posts search, as the run report lists it: so a dry query can be seen. */
export interface PostSearch {
  query: string;
  /** Results the search gave. */
  hits: number;
  /** Of those, posts under a day old not seen before in this run. */
  fresh: number;
}

/** A page reader problem one stage met (FR-2.3). */
export interface ReaderProblem {
  step: 'posts' | 'funding';
  problem: KeyProblem;
}

/**
 * The address a dropped lead keeps: its first source's, or none when that source is a post. A LinkedIn post's
 * address holds the poster's name (`/posts/<name>_…`), and a drop has no person for Delete a person to reach,
 * so a dropped post keeps no address, in the report or the saved run (the owner's choice, FRD D26). Told by
 * the source's kind, not the lead's type: a Hacker News opening is a lead of type `post` whose source is a
 * `community` thread, and keeps its address. Sample leads keep their invented example addresses, and sample
 * hunts build their own drops.
 */
export function dropSource(lead: Pick<Lead, 'sources' | 'sample'>): string {
  const source = lead.sources[0];
  return source?.kind === 'post' && !lead.sample ? '' : (source?.url ?? '');
}

export interface HuntProgress {
  steps: HuntStep[];
  kept: number;
  dropped: number;
  /**
   * What a real hunt has found and spent so far, so it can be saved as it goes: a
   * tab that closes mid-hunt still counts what it spent, and keeps what it found
   * (FR-4.15, AC-4.13). Sample hunts leave it out.
   */
  checkpoint?: HuntCheckpointData;
}

export interface HuntCheckpointData {
  leads: Lead[];
  dropped: DroppedLead[];
  usage: Usage;
  /** As in HuntResult: unreported calls at their bound, `null` for a model with no known price. */
  chargedUsd: number | null;
}

/**
 * Why a hunt stopped: a provider problem (AC-4.11), Hacker News not answering,
 * or this month's spending cap (AC-4.13).
 */
export type HuntProblem = KeyProblem | 'hn-down' | 'cap-reached';

export interface HuntResult {
  /** `cancelled` keeps whatever was found before the user stopped it (AC-4.10). */
  status: 'completed' | 'cancelled' | 'failed';
  leads: Lead[];
  dropped: DroppedLead[];
  steps: HuntStep[];
  /** Why a `failed` hunt stopped. */
  problem?: HuntProblem;
  /** Openings that could not be read because their batch failed. Counted apart from those checked. */
  unread?: number;
  /** Sources that couldn't be searched today, by host name (FR-4.11). The rest of the run still finished. */
  failedSources?: string[];
  /** Rounds the funding stage left out, by listing and cause (see FUNDING_SKIPS). Left out when there were none. */
  fundingSkips?: FundingSkipCount[];
  /** Search results the fresh posts stage left out before judging (see POST_SKIPS). Left out when there were none. */
  postSkips?: PostSkipCount[];
  /** Each fresh posts search that answered, in order. Left out when none ran. */
  postSearches?: PostSearch[];
  /** Model calls and tokens, summed from the SDK's reports (FR-4.13). */
  usage?: Usage;
  /**
   * Firecrawl credits the page reads and searches used (FR-4.13). They come from the user's
   * Firecrawl plan, not from the AI provider, so the monthly cap leaves them out.
   * Left out when no page was read through Firecrawl.
   */
  readerCredits?: number;
  /**
   * Why the page reader stopped early, for each stage that met a problem, in the order met: a wrong Firecrawl
   * key, no credits left, a slow-down. The rest of the hunt still ran. Funding marked failed without a call,
   * after the searches met a wrong key or no credit, is listed with that problem. Left out when there were none.
   */
  readerProblems?: ReaderProblem[];
  /**
   * What the run cost at the list price, in US dollars, with every call that
   * reported no tokens counted at the most it could have cost, never at $0.
   * `null` for a model with no known price. The monthly cap adds this up (AC-4.13).
   */
  chargedUsd?: number | null;
}

export interface HuntOptions {
  now: Date;
  /** Aborting it cancels the hunt. */
  signal: AbortSignal;
  onProgress: (progress: HuntProgress) => void;
}

export type HuntRunner = (options: HuntOptions) => Promise<HuntResult>;

export function waitingSteps(): HuntStep[] {
  return HUNT_STEPS.map((id) => ({ id, state: 'waiting', count: null }));
}
