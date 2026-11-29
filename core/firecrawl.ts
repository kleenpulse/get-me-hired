// Firecrawl, the optional page reader (FR-2.3). It hands the app the page
// itself, as Markdown with each item's own link, so what a model says about a
// page can be checked in code against the page's own words (FRD §19 finding 12).
//
// Called directly, not through the AI SDK (CLAUDE.md): it is not an AI provider.
// Browser access with a real key was confirmed on 2026-11-29 (FRD §19 question 1).
//
// Nothing here reads browser globals. The caller passes `fetch` in (NFR-12).

import type { KeyProblem, KeyTestResult } from './providers';

export const FIRECRAWL_API = 'https://api.firecrawl.dev/v2';
export const FIRECRAWL_NAME = 'Firecrawl';
export const FIRECRAWL_KEY_URL = 'https://www.firecrawl.dev/app/api-keys';

/** A page read that takes longer than this is given up. Firecrawl's own limit is set a little lower. */
const SCRAPE_TIMEOUT_MS = 45_000;
/** Pages longer than this are cut, so one page can't fill a model call. */
export const MAX_PAGE_CHARS = 40_000;
/** On "slow down", wait this long and try again, up to twice (FRD §12, Appendix B: one at a time, about 10 s apart). */
const RATE_LIMIT_WAIT_MS = 10_000;
const RATE_LIMIT_RETRIES = 2;

export interface ReadPage {
  /** The page as Markdown, cut at MAX_PAGE_CHARS. */
  markdown: string;
  /** Every absolute web link on the page: Firecrawl's list and the Markdown's own `[text](url)` links. */
  links: string[];
  /** The page's own publish time, from its page data (`article:published_time`), when it states one. */
  published?: string;
}

/** Where Firecrawl's page data may carry a publish time, from the page's own meta tags. */
const PUBLISHED_FIELDS = ['publishedTime', 'article:published_time', 'og:published_time', 'datePublished'];

function publishedOf(metadata: Json): string | undefined {
  for (const field of PUBLISHED_FIELDS) {
    const raw = metadata[field];
    // A meta tag can appear twice, and then comes as a list. Two different times say nothing.
    const values = (Array.isArray(raw) ? raw : [raw]).filter((value): value is string => typeof value === 'string' && value.trim() !== '');
    if (values.length > 0 && values.every((value) => value === values[0])) return values[0]?.trim();
  }
  return undefined;
}

/**
 * How one page read ended, with the credits it used.
 * `stop`: a key or account problem that would fail every later read too.
 * `failed`: this page couldn't be read (blocked, missing, too slow). Others may still work.
 */
export type ReadResult =
  | { kind: 'ok'; page: ReadPage; credits: number }
  | { kind: 'failed'; credits: number }
  | { kind: 'cancelled'; credits: number }
  | { kind: 'stop'; problem: KeyProblem; credits: number };

export interface ReadOptions {
  key: string;
  url: string;
  /** The oldest cached copy Firecrawl may answer with, in milliseconds. */
  maxAgeMs: number;
  fetch: typeof globalThis.fetch;
  signal: AbortSignal;
  /** Waits before a retry. Passed in so tests don't wait. Resolves `false` when cancelled. */
  wait?: (ms: number, signal: AbortSignal) => Promise<boolean>;
}

/** Waits `ms`, and ends early with `false` when the signal aborts. */
export function abortableWait(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(false);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * What an answer's status means. Only what would fail every later call stops
 * the reads: a wrong key, no credits left. Anything else is about this page,
 * 403 included: Firecrawl answers it for a site it won't read.
 */
function statusProblem(status: number): KeyProblem | 'rate-limited' | 'page' {
  if (status === 401) return 'wrong-key';
  if (status === 402) return 'no-credit';
  if (status === 429) return 'rate-limited';
  return 'page';
}

function isTimeout(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'TimeoutError';
}

const MARKDOWN_LINK = /\]\((https?:\/\/[^)\s]+)\)/g;

/** Every absolute web link: Firecrawl's list, then the Markdown's own. */
function linksOf(data: Json, markdown: string): string[] {
  const listed = Array.isArray(data.links) ? data.links.filter((link): link is string => typeof link === 'string') : [];
  const inline = [...markdown.matchAll(MARKDOWN_LINK)].map((match) => match[1] ?? '');
  return [...new Set([...listed, ...inline])].filter((link) => /^https?:\/\//i.test(link) && URL.canParse(link));
}

/**
 * Reads one page through Firecrawl's scrape (`formats: markdown, links`). The key
 * goes only in the Authorization header, never in the address. Costs 1 credit a
 * page on the free plan, cached copies included.
 */
export async function readPage(options: ReadOptions): Promise<ReadResult> {
  const wait = options.wait ?? abortableWait;
  let credits = 0;
  for (let attempt = 0; ; attempt += 1) {
    if (options.signal.aborted) return { kind: 'cancelled', credits };
    let response: Response;
    try {
      response = await options.fetch(`${FIRECRAWL_API}/scrape`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${options.key.trim()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: options.url,
          formats: ['markdown', 'links'],
          onlyMainContent: true,
          maxAge: options.maxAgeMs,
          timeout: SCRAPE_TIMEOUT_MS - 5_000,
        }),
        signal: AbortSignal.any([options.signal, AbortSignal.timeout(SCRAPE_TIMEOUT_MS)]),
      });
    } catch (error) {
      if (options.signal.aborted) return { kind: 'cancelled', credits };
      // Too slow is about this page. No answer at all is the connection, for every page.
      return isTimeout(error) ? { kind: 'failed', credits } : { kind: 'stop', problem: 'no-connection', credits };
    }

    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Not JSON: judged by the status alone.
    }
    const data = isObject(body) && isObject(body.data) ? body.data : null;
    const metadata = data && isObject(data.metadata) ? data.metadata : {};
    // A page that was read costs what Firecrawl says, or 1 when it doesn't say.
    if (response.ok) credits += typeof metadata.creditsUsed === 'number' ? metadata.creditsUsed : 1;

    if (!response.ok) {
      const problem = statusProblem(response.status);
      if (problem === 'rate-limited') {
        if (attempt >= RATE_LIMIT_RETRIES) return { kind: 'stop', problem, credits };
        if (!(await wait(RATE_LIMIT_WAIT_MS * (attempt + 1), options.signal))) return { kind: 'cancelled', credits };
        continue;
      }
      if (problem === 'page') return { kind: 'failed', credits };
      return { kind: 'stop', problem, credits };
    }

    // The site itself answered with an error page: nothing on it is the item.
    const siteStatus = typeof metadata.statusCode === 'number' ? metadata.statusCode : 200;
    const markdown = data && typeof data.markdown === 'string' ? data.markdown : '';
    if (!data || siteStatus >= 400 || !markdown.trim()) return { kind: 'failed', credits };
    const cut = markdown.slice(0, MAX_PAGE_CHARS);
    const published = publishedOf(metadata);
    return { kind: 'ok', page: { markdown: cut, links: linksOf(data, cut), ...(published ? { published } : {}) }, credits };
  }
}

/**
 * Tests a Firecrawl key with a request that costs no credits: the team's credit
 * balance. A key with no credits left works, but can't read a page, so it says so.
 */
export async function testFirecrawlKey(
  key: string,
  options: { fetch: typeof globalThis.fetch; timeoutMs?: number; signal?: AbortSignal },
): Promise<KeyTestResult> {
  const signals = [AbortSignal.timeout(options.timeoutMs ?? 10_000), options.signal].filter(
    (signal): signal is AbortSignal => signal !== undefined,
  );
  let response: Response;
  try {
    response = await options.fetch(`${FIRECRAWL_API}/team/credit-usage`, {
      headers: { Authorization: `Bearer ${key.trim()}` },
      signal: AbortSignal.any(signals),
    });
  } catch (error) {
    if (isTimeout(error)) return { ok: false, problem: 'timeout' };
    if (error instanceof DOMException && error.name === 'AbortError') return { ok: false, problem: 'unknown' };
    return { ok: false, problem: 'no-connection' };
  }
  if (!response.ok) {
    // No site is read here, so a refusal can only be about the key.
    const problem = response.status === 403 ? 'wrong-key' : statusProblem(response.status);
    // Firecrawl knew the key and only asked us to wait, so the key works.
    if (problem === 'rate-limited') return { ok: true };
    if (problem === 'page') return { ok: false, problem: response.status >= 500 ? 'provider-down' : 'unknown' };
    return { ok: false, problem };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    return { ok: false, problem: 'unknown' };
  }
  const data = isObject(body) && isObject(body.data) ? body.data : {};
  const remaining = data.remainingCredits ?? data.remaining_credits;
  if (typeof remaining === 'number' && remaining <= 0) return { ok: false, problem: 'no-credit' };
  return { ok: true };
}
