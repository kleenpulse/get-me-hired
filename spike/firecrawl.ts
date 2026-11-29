// Firecrawl with a real key, from a real page (FRD §19 question 1, FR-2.3).
//
// The first pass only saw Firecrawl's 401 answers. This checks that a browser
// page can read a successful answer too, and what a scrape and a search look
// like, so the funding stage can read listing pages with their links in code.
//
// It spends free-plan credits: one scrape (1 credit) and one search of 3
// results (about 2). The balance is read before and after, which is free.
// Only shapes and counts are reported, never page text, so nothing from a
// real page lands in the repo by accident.

import { providerKey, snippet } from './keys';

const API = 'https://api.firecrawl.dev/v2';
const TIMEOUT_MS = 60_000;

/** A listing page the funding stage reads (core/funding.ts, FUNDING_LISTINGS). */
export const SCRAPE_URL = 'https://www.thesaasnews.com/';
const SEARCH_QUERY = 'startup raises seed round';

export interface FirecrawlCheck {
  step: string;
  /** `readable`: the page could read the answer. `blocked`: the browser hid it (CORS). */
  access: 'readable' | 'blocked' | 'timeout';
  status: number | null;
  ms: number;
  /** Counts and field names only. */
  shape: Record<string, unknown>;
}

export interface FirecrawlReport {
  origin: string;
  ranAt: string;
  key: 'real' | 'dummy';
  checks: FirecrawlCheck[];
  creditsBefore: number | null;
  creditsAfter: number | null;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

async function call(step: string, path: string, body?: Json): Promise<{ check: FirecrawlCheck; json: Json | null }> {
  const key = providerKey('firecrawl');
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  try {
    const response = await fetch(`${API}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${key.value}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    let json: Json | null = null;
    try {
      const parsed: unknown = JSON.parse(text);
      json = isObject(parsed) ? parsed : null;
    } catch {
      // Not JSON: the snippet below says what came back.
    }
    const shape: Json = json ? { topLevel: Object.keys(json) } : { notJson: snippet(text, key.value) };
    if (!response.ok) shape.error = snippet(text, key.value);
    return { check: { step, access: 'readable', status: response.status, ms: ms(), shape }, json };
  } catch (error) {
    const timeout = error instanceof DOMException && error.name === 'TimeoutError';
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return { check: { step, access: timeout ? 'timeout' : 'blocked', status: null, ms: ms(), shape: { error: reason } }, json: null };
  }
}

function remaining(json: Json | null): number | null {
  const data = json && isObject(json.data) ? json.data : null;
  const value = data?.remainingCredits ?? data?.remaining_credits;
  return typeof value === 'number' ? value : null;
}

export async function runFirecrawlChecks(): Promise<FirecrawlReport> {
  const checks: FirecrawlCheck[] = [];

  const before = await call('credit usage (before)', '/team/credit-usage');
  before.check.shape.data = isObject(before.json?.data) ? Object.keys(before.json.data) : null;
  checks.push(before.check);

  const scrape = await call('scrape a funding listing', '/scrape', {
    url: SCRAPE_URL,
    formats: ['markdown', 'links'],
    onlyMainContent: true,
  });
  const page = isObject(scrape.json?.data) ? scrape.json.data : null;
  if (page) {
    const markdown = typeof page.markdown === 'string' ? page.markdown : '';
    const links = Array.isArray(page.links) ? page.links.filter((link): link is string => typeof link === 'string') : [];
    const host = new URL(SCRAPE_URL).host;
    const metadata = isObject(page.metadata) ? page.metadata : {};
    Object.assign(scrape.check.shape, {
      data: Object.keys(page),
      markdownChars: markdown.length,
      // Links written into the markdown itself, as [text](url).
      markdownLinks: (markdown.match(/\]\(https?:\/\/[^)\s]+\)/g) ?? []).length,
      links: links.length,
      sameHostLinks: links.filter((link) => link.includes(host)).length,
      absoluteLinks: links.filter((link) => /^https?:\/\//.test(link)).length,
      // A full printed date, such as "November 27, 2026" or "27 Nov 2026": can code read dates from the text?
      fullDates: (markdown.match(/\b(?:[A-Z][a-z]{2,8}\.? \d{1,2},? \d{4}|\d{1,2} [A-Z][a-z]{2,8}\.? \d{4})\b/g) ?? []).length,
      metadata: Object.keys(metadata),
      statusCode: metadata.statusCode ?? null,
      creditsUsed: metadata.creditsUsed ?? null,
    });
  }
  checks.push(scrape.check);

  const search = await call('search the past day', '/search', { query: SEARCH_QUERY, limit: 3, tbs: 'qdr:d' });
  const data = search.json?.data;
  const web = isObject(data) && Array.isArray(data.web) ? data.web : Array.isArray(data) ? data : [];
  Object.assign(search.check.shape, {
    data: isObject(data) ? Object.keys(data) : Array.isArray(data) ? 'array' : null,
    results: web.length,
    resultFields: isObject(web[0]) ? Object.keys(web[0]) : [],
    creditsUsed: search.json?.creditsUsed ?? null,
  });
  checks.push(search.check);

  const after = await call('credit usage (after)', '/team/credit-usage');
  checks.push(after.check);

  return {
    origin: location.origin,
    ranAt: new Date().toISOString(),
    key: providerKey('firecrawl').kind,
    checks,
    creditsBefore: remaining(before.json),
    creditsAfter: remaining(after.json),
  };
}
