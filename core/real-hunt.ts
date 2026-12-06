// A real hunt on the user's own key. It runs its stages in the order of the
// steps in hunt.ts, and speaks that file's shape, so the screens are the same
// as for the sample hunt.
//
//   posts, freshness  core/posts.ts: past-day searches through Firecrawl, judged from
//                     the results' previews. Only when `sources.posts` is exactly true.
//   funding           core/funding.ts: news listings, read through Firecrawl (FR-2.3)
//   community         core/hn-hunt.ts: the Hacker News "Who is hiring?" thread
//
// Every lead with a post source passes one guard at `keep`, whatever stage made
// it (FRD §15, "Fresh posts are fresh"): its post ID must decode to under 24
// hours at that moment, its age must be that decoded time, and it must carry the
// search preview mark.
//
// Load this module with a dynamic import: it sets up Zod before any schema
// exists (see loadSdk in providers.ts).

import { applyBlockList, type BlockEntry } from './block';
import { Budget, type CallBound } from './budget';
import { readPage, searchWeb, type ReadOptions, type ReadResult, type SearchResult } from './firecrawl';
import {
  dropSource,
  waitingSteps,
  type DroppedLead,
  type FundingSkip,
  type FundingSkipCount,
  type HuntResult,
  type HuntRunner,
  type HuntStep,
  type HuntStepId,
  type PostSearch,
  type PostSkip,
  type PostSkipCount,
  type ReaderProblem,
} from './hunt';
import type { Lead } from './lead';
import { checkPostAge } from './post-age';
import { isPostHost } from './post-url';
import type { Profile } from './profile';
import { addUsage, NO_USAGE, type Usage } from './prices';
import { classifyProviderError, loadModel, loadSdk, PROVIDERS, type KeyProblem, type ProviderId } from './providers';

/**
 * Why the funding stage won't run, or `null` when it will. One order everywhere (and in the app's
 * `stepsWhenLoadFailed`): switched off, then no Firecrawl key, then no region on.
 */
export function fundingSkipReason(settings: Pick<RealHuntSettings, 'sources' | 'pageReader' | 'fundingListings'>): 'switched-off' | 'needs-page-reader' | 'no-region' | null {
  if (settings.sources?.funding === false) return 'switched-off';
  if (!settings.pageReader) return 'needs-page-reader';
  if (settings.fundingListings !== undefined && settings.fundingListings.length === 0) return 'no-region';
  return null;
}

export interface RealHuntSettings {
  provider: ProviderId;
  key: string;
  profile: Profile;
  fetch: typeof globalThis.fetch;
  /** Keys of leads already saved, so a known one is reported as a duplicate. */
  knownKeys: ReadonlySet<string>;
  /**
   * Sources can be switched off (FR-4.12). Funding and community are on unless
   * set to false. Fresh posts run only when `posts` is exactly true, so a caller
   * that doesn't name them searches nothing: false shows them as switched off,
   * and leaving them out as needing web search, as before they were built.
   */
  sources?: { funding?: boolean; community?: boolean; posts?: boolean };
  /** The time now, in milliseconds, read each time a post's age is checked. `Date.now` unless a test sets it. */
  clock?: () => number;
  /**
   * The funding listing pages to read, from the regions switched on (FR-10.3). Defaults to FUNDING_LISTINGS
   * in funding-sources.ts. Empty: every region is off, and the funding step says so (`no-region`).
   */
  fundingListings?: readonly string[];
  /**
   * The page reader: a Firecrawl key (FR-2.3). Without one the funding stage is
   * skipped, and says why. `wait` is for tests, so a "slow down" retry doesn't wait.
   */
  pageReader?: { key: string; wait?: ReadOptions['wait'] };
  /** The do-not-contact list (FR-5.7), applied to every lead before it is kept. */
  blockList?: readonly BlockEntry[];
  /**
   * The monthly spending cap (AC-4.13), in US dollars at the list price, and what
   * earlier runs this month cost. Left out, nothing is checked.
   */
  cap?: { usd: number; spentUsd: number };
}

/** What a stage gets: the settings, the SDK, and one place to keep and drop leads. */
export interface StageContext {
  settings: RealHuntSettings;
  now: Date;
  signal: AbortSignal;
  sdk: Awaited<ReturnType<typeof loadSdk>>;
  model: Awaited<ReturnType<typeof loadModel>>;
  set: (id: HuntStepId, change: Partial<HuntStep>) => void;
  /** Keeps a lead, or reports it as a duplicate of one already saved or found in this run. */
  keep: (lead: Lead) => void;
  drop: (dropped: DroppedLead) => void;
  /** Openings or items that could not be read (FR-4.11). */
  addUnread: (count: number) => void;
  /** A source that couldn't be searched today, by host name (FR-4.11). */
  addFailedSource: (host: string) => void;
  /** Counts one round a listing gave that the funding stage left out before its second read. */
  addFundingSkip: (host: string, reason: FundingSkip) => void;
  /**
   * True when a call with this bound fits under the monthly cap (AC-4.13). Ask before
   * every model call. When it's false, don't make the call: stop with `cap-reached`.
   */
  allows: (bound: CallBound) => boolean;
  /** Adds one answered model call's token counts (FR-4.13), with the bound it was allowed at. */
  addUsage: (usage: { inputTokens?: number | undefined; outputTokens?: number | undefined }, bound: CallBound) => void;
  /**
   * Reads one page through the page reader, and counts its credits. Only call it
   * when `settings.pageReader` is set. `maxAgeMs` is the oldest cached copy allowed.
   */
  readPage: (url: string, maxAgeMs: number) => Promise<ReadResult>;
  /** The page reader stopped working for a stage (a wrong key, no credits). Recorded for the message and the report. */
  setReaderProblem: (step: ReaderProblem['step'], problem: KeyProblem) => void;
  /** The time now, in milliseconds, read at the moment it's asked: a post's age is checked against it. */
  clock: () => number;
  /**
   * Searches the web for past-day pages through the page reader, and counts its
   * credits with the page reads'. Only call it when `settings.pageReader` is set.
   */
  search: (query: string, limit: number) => Promise<SearchResult>;
  /** Counts one search result the fresh posts stage left out before judging. */
  addPostSkip: (reason: PostSkip) => void;
  /** Records one fresh posts search that answered, for the run report's dry queries. */
  addPostSearch: (search: PostSearch) => void;
}

export { isPostHost } from './post-url';

/**
 * Why a lead with a post source can't be kept, or `null` when it can (FRD §15,
 * "Fresh posts are fresh"). Each post source's ID must decode to under 24 hours
 * at `nowMs`, the lead's age must be that decoded time and never a model's, and
 * the source must carry the search preview mark, since the post itself was never
 * read. A lead with no post source passes.
 */
export function postGuard(lead: Lead, nowMs: number): 'stale' | 'unverifiable' | null {
  for (const source of lead.sources) {
    if (source.kind !== 'post') continue;
    if (!isPostHost(source.url)) return 'unverifiable';
    const age = checkPostAge(source.url, nowMs);
    if (age.status !== 'fresh') return age.status === 'stale' ? 'stale' : 'unverifiable';
    if (lead.postedAt !== age.postedAt || lead.postedAtApprox || source.readFrom !== 'search-preview') return 'unverifiable';
  }
  return null;
}

/** How a stage ended. A key or account problem stops the whole hunt. */
export type StageEnd = 'done' | 'cancelled' | { stop: NonNullable<HuntResult['problem']> };

/** Problems that would fail every later call too, so the hunt stops at once. */
export function stopsTheHunt(error: unknown): KeyProblem | null {
  const problem = classifyProviderError(error);
  return problem === 'wrong-key' || problem === 'no-credit' || problem === 'no-connection' || problem === 'rate-limited'
    ? problem
    : null;
}

export function createRealHunt(settings: RealHuntSettings): HuntRunner {
  return async ({ now, signal, onProgress }): Promise<HuntResult> => {
    const steps: HuntStep[] = waitingSteps();
    const leads: Lead[] = [];
    const dropped: DroppedLead[] = [];
    const failedSources: string[] = [];
    const fundingSkips: FundingSkipCount[] = [];
    const postSkips: PostSkipCount[] = [];
    const postSearches: PostSearch[] = [];
    const clock = settings.clock ?? Date.now;
    let unread = 0;
    let usage: Usage = NO_USAGE;
    let readerCredits = 0;
    let readsMade = false;
    const readerProblems: ReaderProblem[] = [];
    // Kept with or without a cap: it also works out what the run cost, with calls that
    // reported nothing at their bound, for the next hunt's monthly total (AC-4.13).
    const budget = new Budget(PROVIDERS[settings.provider].model, settings.cap?.usd ?? Infinity, settings.cap?.spentUsd ?? 0);

    const report = () =>
      onProgress({
        steps: steps.map((step) => ({ ...step })),
        kept: leads.length,
        dropped: dropped.length,
        checkpoint: { leads: [...leads], dropped: [...dropped], usage, chargedUsd: budget.runCost(usage) },
      });
    const set = (id: HuntStepId, change: Partial<HuntStep>) => {
      Object.assign(steps.find((step) => step.id === id) ?? {}, change);
      report();
    };
    const finish = (status: HuntResult['status'], problem?: HuntResult['problem']): HuntResult => ({
      status,
      leads,
      dropped,
      steps: steps.map((step) => ({ ...step })),
      ...(problem ? { problem } : {}),
      ...(unread > 0 ? { unread } : {}),
      ...(failedSources.length > 0 ? { failedSources } : {}),
      ...(fundingSkips.length > 0 ? { fundingSkips: fundingSkips.map((skip) => ({ ...skip })) } : {}),
      ...(postSkips.length > 0 ? { postSkips: postSkips.map((skip) => ({ ...skip })) } : {}),
      ...(postSearches.length > 0 ? { postSearches: postSearches.map((search) => ({ ...search })) } : {}),
      usage,
      chargedUsd: budget.runCost(usage),
      ...(readsMade ? { readerCredits } : {}),
      ...(readerProblems.length > 0 ? { readerProblems: readerProblems.map((entry) => ({ ...entry })) } : {}),
    });

    // Fresh posts run only when named (see `sources`), and search through the page reader.
    const postsAsked = settings.sources?.posts;
    const postsRun = postsAsked === true && settings.pageReader !== undefined;
    if (!postsRun) {
      const skipReason = postsAsked === true ? 'needs-page-reader' : postsAsked === false ? 'switched-off' : 'needs-search';
      set('posts', { state: 'skipped', skipReason });
      set('freshness', { state: 'skipped', skipReason });
    }

    let sdk: StageContext['sdk'];
    let model: StageContext['model'];
    try {
      sdk = await loadSdk();
      model = await loadModel(settings.provider, settings.key, settings.fetch);
    } catch (error) {
      // Nothing could run, so no step is left "waiting" beside the failure (a failed
      // download of the SDK while offline reads as no connection). A stage that is
      // switched off says so, as in the stage loop below: it didn't fail, it wasn't run.
      if (postsRun) {
        set('posts', { state: 'failed' });
        set('freshness', { state: 'failed' });
      }
      // Funding that would never have run says why, as funding.ts does.
      const fundingWhy = fundingSkipReason(settings);
      set('funding', fundingWhy ? { state: 'skipped', skipReason: fundingWhy } : { state: 'failed' });
      set('community', settings.sources?.community !== false ? { state: 'failed' } : { state: 'skipped', skipReason: 'switched-off' });
      set('contacts', { state: 'failed' });
      return finish('failed', classifyProviderError(error));
    }

    const context: StageContext = {
      settings,
      now,
      signal,
      sdk,
      model,
      set,
      keep: (found) => {
        // A dropped post keeps no address: it may hold the poster's name (dropSource).
        const sourceUrl = dropSource(found);
        // A post must still be under a day old now, by its own ID, not when the hunt began.
        const notFresh = postGuard(found, clock());
        // Blocked domains are dropped, and blocked people and addresses taken off (FR-5.7).
        // The drop keeps only the company and its source, never a blocked name or address (§13).
        const blocked = applyBlockList(found, settings.blockList ?? []);
        if (notFresh) {
          dropped.push({ company: found.company, reason: notFresh, sourceUrl });
        } else if (blocked.kind === 'drop') {
          dropped.push({ company: found.company, reason: 'do-not-contact', sourceUrl });
        } else if (settings.knownKeys.has(found.key) || leads.some((lead) => lead.key === found.key)) {
          dropped.push({ company: found.company, reason: 'duplicate', sourceUrl });
        } else leads.push(blocked.lead);
        report();
      },
      drop: (entry) => {
        dropped.push(entry);
        report();
      },
      addUnread: (count) => {
        unread += count;
      },
      allows: (bound) => (settings.cap ? budget.allows(bound, usage) : true),
      addUsage: (more, bound) => {
        const next = addUsage(usage, more);
        // A call that didn't say what it used is charged at its bound, never at $0.
        if (next.unreported > usage.unreported) budget.chargeUnreported(bound);
        usage = next;
        // Each call is reported as it lands, so a tab closed mid-hunt still counts it (FR-4.15).
        report();
      },
      addFailedSource: (host) => {
        if (!failedSources.includes(host)) failedSources.push(host);
      },
      addFundingSkip: (host, reason) => {
        const known = fundingSkips.find((skip) => skip.host === host && skip.reason === reason);
        if (known) known.count += 1;
        else fundingSkips.push({ host, reason, count: 1 });
      },
      readPage: async (url, maxAgeMs) => {
        const reader = settings.pageReader;
        if (!reader) return { kind: 'failed', credits: 0 };
        readsMade = true;
        const read = await readPage({
          key: reader.key,
          url,
          maxAgeMs,
          fetch: settings.fetch,
          signal,
          ...(reader.wait ? { wait: reader.wait } : {}),
        });
        readerCredits += read.credits;
        return read;
      },
      setReaderProblem: (step, problem) => {
        readerProblems.push({ step, problem });
      },
      clock,
      search: async (query, limit) => {
        const reader = settings.pageReader;
        if (!reader) return { kind: 'failed', credits: 0 };
        readsMade = true;
        const found = await searchWeb({
          key: reader.key,
          query,
          limit,
          fetch: settings.fetch,
          signal,
          ...(reader.wait ? { wait: reader.wait } : {}),
        });
        readerCredits += found.credits;
        return found;
      },
      addPostSkip: (reason) => {
        const known = postSkips.find((skip) => skip.reason === reason);
        if (known) known.count += 1;
        else postSkips.push({ reason, count: 1 });
      },
      addPostSearch: (search) => {
        postSearches.push({ ...search });
      },
    };

    // Fresh posts come first, as in the steps' order (FRD §12). They run only when named.
    const stages: [HuntStepId, boolean, () => Promise<StageEnd>][] = [
      ['posts', postsRun, async () => (await import('./posts')).runPostsStage(context)],
      ['funding', true, async () => (await import('./funding')).runFundingStage(context)],
      ['community', settings.sources?.community !== false, async () => (await import('./hn-hunt')).runHnStage(context)],
    ];
    for (const [id, on, run] of stages) {
      // Fresh posts that don't run were marked above, with their own reason.
      if (id === 'posts' && !on) continue;
      if (!on) {
        set(id, { state: 'skipped', skipReason: 'switched-off' });
        continue;
      }
      // Funding that can't run says why, before anything else is tried for it.
      const fundingWhy = id === 'funding' ? fundingSkipReason(settings) : null;
      if (fundingWhy) {
        set('funding', { state: 'skipped', skipReason: fundingWhy });
        continue;
      }
      if (signal.aborted) return finish('cancelled');
      // A wrong Firecrawl key or no credits, met by the searches, would fail every page read
      // too: funding is marked failed without asking again. Other problems may pass, so it tries.
      const keyProblem = readerProblems.find((entry) => entry.problem === 'wrong-key' || entry.problem === 'no-credit');
      if (id === 'funding' && settings.pageReader && keyProblem) {
        set('funding', { state: 'failed', count: 0 });
        readerProblems.push({ step: 'funding', problem: keyProblem.problem });
        continue;
      }
      const end = await run();
      if (end === 'cancelled') return finish('cancelled');
      if (end !== 'done') return finish('failed', end.stop);
    }

    set('contacts', { state: 'done', count: leads.reduce((total, lead) => total + lead.people.length, 0) });
    return finish('completed');
  };
}
