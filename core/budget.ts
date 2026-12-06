// The monthly spending cap (FR-4.13, FR-10.2, AC-4.13).
//
// The cap is in US dollars at the paid list price, from the dated table in
// prices.ts, the same figures the run report uses. The app can't see whether a
// key is billed: on a free tier a hunt costs nothing, but it still counts here
// at the list price. A model whose list price is $0 never reaches the cap.
//
// Every model call is checked before it is made, against its bound: what it
// could cost at most. Its answer is capped by `maxOutputTokens`, and its prompt
// is known, so its input is at most one token per byte. A call that reads a web
// page itself (Gemini's url_context) is billed for the page too, which the app
// never sees, so it has no bound: it runs only when input costs nothing.

import { MAX_CONFIRMS } from './funding-sources';
import { PRICES, paidCost, type Usage } from './prices';

/** What one model call could cost at most, in tokens. `inputTokens: null` means it can't be known. */
export interface CallBound {
  inputTokens: number | null;
  outputTokens: number;
}

/**
 * Extra input tokens allowed beside the prompt's bytes: the answer's schema and
 * the provider's own wrapping. Generous on purpose.
 */
export const PROMPT_OVERHEAD_TOKENS = 2000;

/** The bound of a call whose whole prompt is known. Tokens never cover less than one byte. */
export function knownPromptBound(texts: readonly string[], maxOutputTokens: number): CallBound {
  const bytes = texts.reduce((total, text) => total + new TextEncoder().encode(text).length, 0);
  return { inputTokens: bytes + PROMPT_OVERHEAD_TOKENS, outputTokens: maxOutputTokens };
}

/** The bound of a call that reads a web page itself: its input can't be known. */
export function pageReadBound(maxOutputTokens: number): CallBound {
  return { inputTokens: null, outputTokens: maxOutputTokens };
}

/** The most a call could cost at the list price, or `null` when that can't be known. */
export function boundCost(model: string, bound: CallBound): number | null {
  const price = PRICES[model];
  if (!price) return null;
  const input = bound.inputTokens === null ? (price.input === 0 ? 0 : null) : bound.inputTokens * price.input;
  return input === null ? null : (input + bound.outputTokens * price.output) / 1_000_000;
}

/** True when the model costs nothing at its list price, so no cap can be reached. */
export function isFreeModel(model: string): boolean {
  const price = PRICES[model];
  return price !== undefined && price.input === 0 && price.output === 0;
}

/** What earlier runs this month cost, from the saved runs. */
export interface MonthSpend {
  /** US dollars at the list price. */
  usd: number;
  /** True when some calls didn't report their tokens, so the real total may be higher. */
  partial: boolean;
}

/** One saved run, as far as spending goes. */
export interface SpendRecord {
  /** The user's local date of the run, `YYYY-MM-DD`. */
  date: string;
  sample: boolean;
  /** The run's cost at the list price. `null` when its model has no known price. Missing on runs from before the cap. */
  listCost?: number | null;
  /** Calls in the run that didn't report their tokens. */
  unreported?: number;
}

/** What real runs in the month of `today` cost, in the user's own calendar. */
export function spentThisMonth(runs: readonly SpendRecord[], today: string): MonthSpend {
  const month = today.slice(0, 7);
  let usd = 0;
  let partial = false;
  for (const run of runs) {
    if (run.sample || run.date.slice(0, 7) !== month) continue;
    if (typeof run.listCost === 'number' && Number.isFinite(run.listCost) && run.listCost >= 0) usd += run.listCost;
    else if (run.listCost !== undefined) partial = true;
    if ((run.unreported ?? 0) > 0) partial = true;
  }
  return { usd, partial };
}

/**
 * A rough figure for one whole hunt, shown before it starts (FR-4.13). Measured
 * on 2026-11-15 on the Hacker News stage (FRD §19): 10 calls, about 35,000
 * tokens in and 11,000 out. Rounded up.
 */
export const HUNT_ESTIMATE: Usage = { calls: 10, inputTokens: 40_000, outputTokens: 15_000, unreported: 0 };

/**
 * What one funding listing page adds, when the stage runs (FRD D23, D27): one model call over the page.
 * Listings are the heavy calls. Measured on `gemini-3.1-flash-lite` (FRD §19 finding 12): one finsmes.com
 * listing and 6 articles in 7 calls took 23,840 and 25,240 tokens in and up to 1,568 out; 3 listings and 6
 * articles took 38,412 in and 3,343 out. Rounded up past every measured run of today's listings.
 */
export const FUNDING_LISTING_ESTIMATE: Usage = { calls: 1, inputTokens: 10_000, outputTokens: 1_200, unreported: 0 };

/** What one article's second read adds: one model call over the article. See FUNDING_LISTING_ESTIMATE. */
export const FUNDING_ARTICLE_ESTIMATE: Usage = { calls: 1, inputTokens: 3_000, outputTokens: 300, unreported: 0 };

/**
 * What the funding stage adds at its most, for this many listing pages: each listing, then the cap of
 * second reads (MAX_CONFIRMS). None with no listing, since the stage then reads nothing.
 */
export function fundingEstimate(listings: number): Usage {
  if (listings <= 0) return { calls: 0, inputTokens: 0, outputTokens: 0, unreported: 0 };
  const listing = FUNDING_LISTING_ESTIMATE;
  const article = FUNDING_ARTICLE_ESTIMATE;
  return {
    calls: listings * listing.calls + MAX_CONFIRMS * article.calls,
    inputTokens: listings * listing.inputTokens + MAX_CONFIRMS * article.inputTokens,
    outputTokens: listings * listing.outputTokens + MAX_CONFIRMS * article.outputTokens,
    unreported: 0,
  };
}

/**
 * At most this many fresh posts searches a hunt: 2 credits each when Firecrawl's price holds (FRD §19, the posts
 * probe). Here, not in posts.ts, so the Settings screen can name it without loading the hunt.
 */
export const MAX_POST_SEARCHES = 6;

/**
 * What the fresh posts stage adds, when it runs: worked out from its most, 40
 * posts in batches of 10, so 4 calls of about 4,000 tokens in and up to 2,000
 * out. The smoke test of 2026-12-06 (FRD §19 finding 16) made 1 call, 504
 * tokens in and 75 out, far below it, so it is kept as the bound.
 */
export const POSTS_ESTIMATE: Usage = { calls: 4, inputTokens: 16_000, outputTokens: 8_000, unreported: 0 };

/**
 * The rough cost of one hunt at the list price, or `null` for a model with no
 * known price. `fundingListings`: the funding listing pages that will be read
 * (0 when funding won't run). `posts`: fresh posts will run too.
 */
export function huntEstimate(model: string, fundingListings = 0, posts = false): number | null {
  const hn = paidCost(model, HUNT_ESTIMATE);
  const extras = [fundingListings > 0 ? paidCost(model, fundingEstimate(fundingListings)) : 0, posts ? paidCost(model, POSTS_ESTIMATE) : 0];
  if (hn === null || extras.includes(null)) return null;
  return extras.reduce<number>((total, extra) => total + (extra ?? 0), hn);
}

/** Why a hunt can't start, or `null` when it can. `fundingListings`, `posts`: as in `huntEstimate`. */
export function capBlocksStart(
  model: string,
  spent: MonthSpend,
  capUsd: number,
  fundingListings = 0,
  posts = false,
): 'cap-reached' | 'over-cap' | 'no-price' | null {
  if (isFreeModel(model)) return null;
  const estimate = huntEstimate(model, fundingListings, posts);
  if (estimate === null) return 'no-price';
  if (spent.usd >= capUsd) return 'cap-reached';
  return spent.usd + estimate > capUsd ? 'over-cap' : null;
}

/**
 * Keeps one hunt under the cap. `spent` is what earlier runs this month cost.
 * A call that answered without its token counts is charged at its bound, so
 * an unknown cost is never taken as $0.
 */
export class Budget {
  private reserved = 0;

  constructor(
    private readonly model: string,
    private readonly capUsd: number,
    private readonly spent: number,
  ) {}

  /**
   * What this run has cost so far, with unreported calls at their bound. This is
   * what the run saves, so the next hunt counts those calls too. `null` for a
   * model with no known price.
   */
  runCost(usage: Usage): number | null {
    const paid = paidCost(this.model, usage);
    return paid === null ? null : paid + this.reserved;
  }

  /** True when a call with this bound can't take the month past the cap. */
  allows(bound: CallBound, usage: Usage): boolean {
    if (isFreeModel(this.model)) return true;
    const most = boundCost(this.model, bound);
    const soFar = this.runCost(usage);
    return most !== null && soFar !== null && this.spent + soFar + most <= this.capUsd;
  }

  /** A call answered without its token counts: charge it at its bound. */
  chargeUnreported(bound: CallBound): void {
    this.reserved += boundCost(this.model, bound) ?? 0;
  }
}
