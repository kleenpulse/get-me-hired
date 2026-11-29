// A real hunt on the user's own key. It runs the stages that need no search
// provider, in the order of the steps in hunt.ts, and speaks that file's
// shape, so the screens are the same as for the sample hunt.
//
//   posts, freshness  skipped: they need web search (FRD §19)
//   funding           core/funding.ts: news listings, read through Firecrawl (FR-2.3)
//   community         core/hn-hunt.ts: the Hacker News "Who is hiring?" thread
//
// Load this module with a dynamic import: it sets up Zod before any schema
// exists (see loadSdk in providers.ts).

import { applyBlockList, type BlockEntry } from './block';
import { Budget, type CallBound } from './budget';
import { readPage, type ReadOptions, type ReadResult } from './firecrawl';
import {
  waitingSteps,
  type DroppedLead,
  type FundingSkip,
  type FundingSkipCount,
  type HuntResult,
  type HuntRunner,
  type HuntStep,
  type HuntStepId,
} from './hunt';
import type { Lead } from './lead';
import type { Profile } from './profile';
import { addUsage, NO_USAGE, type Usage } from './prices';
import { classifyProviderError, loadModel, loadSdk, PROVIDERS, type KeyProblem, type ProviderId } from './providers';

export interface RealHuntSettings {
  provider: ProviderId;
  key: string;
  profile: Profile;
  fetch: typeof globalThis.fetch;
  /** Keys of leads already saved, so a known one is reported as a duplicate. */
  knownKeys: ReadonlySet<string>;
  /** Sources can be switched off (FR-4.12). Both are on unless set to false. */
  sources?: { funding?: boolean; community?: boolean };
  /** The funding listing pages to read. Defaults to FUNDING_LISTINGS in funding.ts. */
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
  /** The page reader stopped working (a wrong key, no credits). Recorded for the message and the report. */
  setReaderProblem: (problem: KeyProblem) => void;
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
    let unread = 0;
    let usage: Usage = NO_USAGE;
    let readerCredits = 0;
    let readsMade = false;
    let readerProblem: KeyProblem | null = null;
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
      usage,
      chargedUsd: budget.runCost(usage),
      ...(readsMade ? { readerCredits } : {}),
      ...(readerProblem ? { readerProblem } : {}),
    });

    // Fresh posts and their age check need web search, which no free key has (FRD §19).
    set('posts', { state: 'skipped', skipReason: 'needs-search' });
    set('freshness', { state: 'skipped', skipReason: 'needs-search' });

    let sdk: StageContext['sdk'];
    let model: StageContext['model'];
    try {
      sdk = await loadSdk();
      model = await loadModel(settings.provider, settings.key, settings.fetch);
    } catch (error) {
      // Nothing could run, so no step is left "waiting" beside the failure (a failed
      // download of the SDK while offline reads as no connection). A stage that is
      // switched off says so, as in the stage loop below: it didn't fail, it wasn't run.
      const on = { funding: settings.sources?.funding !== false, community: settings.sources?.community !== false };
      for (const id of ['funding', 'community'] as const) {
        set(id, on[id] ? { state: 'failed' } : { state: 'skipped', skipReason: 'switched-off' });
      }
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
        const sourceUrl = found.sources[0]?.url ?? '';
        // Blocked domains are dropped, and blocked people and addresses taken off (FR-5.7).
        // The drop keeps only the company and its source, never a blocked name or address (§13).
        const blocked = applyBlockList(found, settings.blockList ?? []);
        if (blocked.kind === 'drop') {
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
      setReaderProblem: (problem) => {
        readerProblem = problem;
      },
    };

    const stages: [HuntStepId, boolean, () => Promise<StageEnd>][] = [
      ['funding', settings.sources?.funding !== false, async () => (await import('./funding')).runFundingStage(context)],
      ['community', settings.sources?.community !== false, async () => (await import('./hn-hunt')).runHnStage(context)],
    ];
    for (const [id, on, run] of stages) {
      if (!on) {
        set(id, { state: 'skipped', skipReason: 'switched-off' });
        continue;
      }
      if (signal.aborted) return finish('cancelled');
      const end = await run();
      if (end === 'cancelled') return finish('cancelled');
      if (end !== 'done') return finish('failed', end.stop);
    }

    set('contacts', { state: 'done', count: leads.reduce((total, lead) => total + lead.people.length, 0) });
    return finish('completed');
  };
}
