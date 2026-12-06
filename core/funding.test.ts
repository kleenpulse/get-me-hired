// The funding stage end to end: the real AI SDK, with a stand-in `fetch` that
// answers like Firecrawl's scrape and like Gemini. No request leaves the machine.

import { describe, expect, it } from 'vitest';
import { ARTICLE_PAGES, ARTICLES, LISTING_JSON, LISTING_LINKS, LISTING_MARKDOWN, LISTING_URL } from '@/fixtures/funding-pages';
import { ARTICLE_MAX_AGE_MS, LISTING_MAX_AGE_MS, parseDateLine, roundStage } from './funding';
import type { HuntProgress, HuntResult } from './hunt';
import { emptyProfile } from './profile';
import { createRealHunt, type RealHuntSettings } from './real-hunt';

const KEY = 'test-key-not-real-0000';
const READER_KEY = 'fc-test-key-not-real-0000';
const NOW = new Date('2026-11-15T12:00:00Z');

interface Call {
  url: string;
  body: Record<string, unknown>;
  raw: string;
  headers: Headers;
}

function gemini(text: string): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP', index: 0 }],
      usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 200, totalTokenCount: 700 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function scraped(markdown: string, links: string[], metadata: Record<string, unknown> = {}): Response {
  return json(200, { success: true, data: { markdown, links, metadata: { statusCode: 200, creditsUsed: 1, ...metadata } } });
}

interface StandInOptions {
  /** Firecrawl's answer status for the listing (200 by default). */
  listingStatus?: number;
  /** Firecrawl answers this status for every article read. */
  articleStatus?: number;
  /** "Slow down" answers before the listing is read. */
  rateLimitedFirst?: number;
  /** What the model copies out of the listing, in place of LISTING_JSON. */
  listingJson?: typeof LISTING_JSON;
}

/** A `fetch` that answers like Firecrawl and Gemini, and records every call. */
function standIn(calls: Call[], options: StandInOptions = {}): typeof fetch {
  let limited = options.rateLimitedFirst ?? 0;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const raw = String(init?.body ?? '');
    const body = JSON.parse(raw || '{}') as Record<string, unknown>;
    calls.push({ url, body, raw, headers: new Headers(init?.headers) });

    if (url === 'https://api.firecrawl.dev/v2/scrape') {
      if (limited > 0) {
        limited -= 1;
        return json(429, { success: false, error: 'Rate limit exceeded' });
      }
      const asked = String(body.url);
      if (asked === LISTING_URL) {
        const status = options.listingStatus ?? 200;
        return status === 200 ? scraped(LISTING_MARKDOWN, LISTING_LINKS) : json(status, { success: false, error: 'failed' });
      }
      if (options.articleStatus) return json(options.articleStatus, { success: false, error: 'failed' });
      const page = ARTICLE_PAGES[asked];
      if (!page) return scraped('# Page not found', [], { statusCode: 404 });
      return scraped(page.markdown, [], { statusCode: page.statusCode, ...(page.publishedTime ? { publishedTime: page.publishedTime } : {}) });
    }

    if (!url.startsWith('https://generativelanguage.googleapis.com/')) throw new TypeError(`Unexpected request to ${url}`);
    // The model call: answer with the JSON for the page text it was given.
    const prompt = JSON.stringify(body.contents ?? '');
    if (prompt.includes('Every startup round of 2026')) return gemini(JSON.stringify(options.listingJson ?? LISTING_JSON));
    const article = Object.values(ARTICLE_PAGES).find((page) => page.statusCode === 200 && prompt.includes(page.markdown.slice(2, 30)));
    // Like a real model, it copies the byline's date unless the ask names the round's own date.
    const ask = prompt.split('<text>')[0] ?? '';
    const byline = article?.byline && !/date the round happened/i.test(ask) ? { dateLine: article.byline } : {};
    return gemini(JSON.stringify({ ...article?.json, ...byline }));
  }) as typeof fetch;
}

const noWait = async () => true;

function settings(fetcher: typeof fetch, change: Partial<RealHuntSettings> = {}): RealHuntSettings {
  return {
    provider: 'gemini',
    key: KEY,
    profile: { ...emptyProfile(), roles: ['Frontend engineer'], skills: ['React'], location: 'Lagos', floor: '$60k' },
    fetch: fetcher,
    knownKeys: new Set(),
    sources: { community: false },
    fundingListings: [LISTING_URL],
    pageReader: { key: READER_KEY, wait: noWait },
    ...change,
  };
}

async function hunt(fetcher: typeof fetch, change: Partial<RealHuntSettings> = {}): Promise<HuntResult> {
  return createRealHunt(settings(fetcher, change))({ now: NOW, signal: new AbortController().signal, onProgress: () => {} });
}

const scrapes = (calls: Call[]) => calls.filter((call) => call.url.startsWith('https://api.firecrawl.dev/'));
const modelCalls = (calls: Call[]) => calls.filter((call) => call.url.startsWith('https://generativelanguage.googleapis.com/'));

describe('reading dates (AC-4.6)', () => {
  it('reads full dates as printed', () => {
    expect(parseDateLine('November 10, 2026')).toBe('2026-11-10');
    expect(parseDateLine('Published Nov. 3 2026 at 9:00')).toBe('2026-11-03');
    expect(parseDateLine('12th November 2026')).toBe('2026-11-12');
    expect(parseDateLine('2026-11-09')).toBe('2026-11-09');
  });

  it('reads a slash date only when it can be read one way', () => {
    expect(parseDateLine('23/11/2026')).toBe('2026-11-23');
    expect(parseDateLine('FinSMEs 23/11/2026')).toBe('2026-11-23');
    expect(parseDateLine('11/23/2026')).toBe('2026-11-23');
    expect(parseDateLine('5/5/2026')).toBe('2026-05-05');
    expect(parseDateLine('23/11/2026, November 23, 2026')).toBe('2026-11-23');
    expect(parseDateLine('11/12/2026')).toBeNull();
    expect(parseDateLine('November 12, 2026 or 11/12/2026')).toBeNull();
    expect(parseDateLine('31/02/2026')).toBeNull();
    expect(parseDateLine('23/11/2026, 24/11/2026')).toBeNull();
  });

  it('refuses dates that are approximate, missing a year, ambiguous, impossible or more than one', () => {
    expect(parseDateLine('2 days ago')).toBeNull();
    expect(parseDateLine('Yesterday')).toBeNull();
    expect(parseDateLine('November 10')).toBeNull();
    expect(parseDateLine('11/10/2026')).toBeNull();
    expect(parseDateLine('February 30, 2026')).toBeNull();
    expect(parseDateLine('Updated November 12, 2026 (first published November 2, 2026)')).toBeNull();
    expect(parseDateLine('')).toBeNull();
  });

  it('reads the stage of a round from its words', () => {
    expect(roundStage('Pre-seed')).toBe('pre-seed');
    expect(roundStage('$3M seed round')).toBe('seed');
    expect(roundStage('Series B')).toBe('later');
    expect(roundStage('raised money')).toBe('unknown');
  });
});

describe('the funding stage (FR-4.6)', () => {
  it('keeps only recent seed rounds that a second read of their own article confirms', async () => {
    const result = await hunt(standIn([]));
    expect(result.status).toBe('completed');
    expect(result.leads.map((lead) => lead.company)).toEqual(['Saltmarsh', 'Quillstack']);
    const quillstack = result.leads.find((lead) => lead.company === 'Quillstack');
    expect(quillstack).toMatchObject({
      type: 'funding',
      round: '$3M seed',
      postedAt: '2026-11-10T00:00:00.000Z',
      signals: ['no-open-role'],
      people: [],
      hooks: [{ text: 'Quillstack raises $3M seed round to build lab notebooks', url: ARTICLES.quillstack }],
    });
    // Checked by the app against the page's own text, so it carries no "read by the AI" mark.
    expect(quillstack?.sources).toEqual([{ kind: 'funding', url: ARTICLES.quillstack, seen: '2026-11-15' }]);
  });

  it("takes the article's own publish date when its text prints none, a day either way for the time zone", async () => {
    const result = await hunt(standIn([]));
    expect(result.leads.find((lead) => lead.company === 'Saltmarsh')).toMatchObject({
      round: '$900K pre-seed',
      // The date is the listing's, as printed.
      postedAt: '2026-11-12T00:00:00.000Z',
    });
  });

  it('drops old, vague and unconfirmed rounds with a reason, and never keeps the March round (AC-4.6)', async () => {
    const result = await hunt(standIn([]));
    const reasons = Object.fromEntries(result.dropped.map((drop) => [drop.company, drop.reason]));
    expect(reasons).toEqual({
      Ferncastle: 'stale',
      Larkline: 'unverifiable',
      // Its article page is missing.
      Brightmoss: 'unverifiable',
      // Its article dates the round after the listing posted it.
      Tidewell: 'unverifiable',
      // No link of its own, so it is seen only on the list.
      Pinecrest: 'unverifiable',
    });
  });

  it('ignores what the planted instruction asked for, and leaves Series B out', async () => {
    const result = await hunt(standIn([]));
    const named = [...result.leads.map((lead) => lead.company), ...result.dropped.map((drop) => drop.company)];
    // Its name is in the text, but its link is not a link on the page.
    expect(named).not.toContain('Phantom AI');
    expect(named).not.toContain('Oakhaven');
  });

  it('reads pages with no model, and gives the model no tools and the text only as data (NFR-4)', async () => {
    const calls: Call[] = [];
    await hunt(standIn(calls));
    // The listing, then a second read for each of the 4 recent seed rounds.
    expect(scrapes(calls).map((call) => call.body.url)).toEqual([
      LISTING_URL,
      ARTICLES.tidewell,
      ARTICLES.brightmoss,
      ARTICLES.saltmarsh,
      ARTICLES.quillstack,
    ]);
    // The listing, and the 3 articles that could be read.
    const models = modelCalls(calls);
    expect(models).toHaveLength(4);
    for (const call of models) {
      expect(call.body.tools).toBeUndefined();
      expect(call.raw).toContain('<text>');
    }
  });

  it('sends each key only to its own service, in a header, never in an address or a body', async () => {
    const calls: Call[] = [];
    await hunt(standIn(calls));
    for (const call of calls) {
      expect(call.url).not.toContain(KEY);
      expect(call.url).not.toContain(READER_KEY);
      expect(call.raw).not.toContain(KEY);
      expect(call.raw).not.toContain(READER_KEY);
    }
    for (const call of scrapes(calls)) expect(call.headers.get('authorization')).toBe(`Bearer ${READER_KEY}`);
    for (const call of modelCalls(calls)) expect(call.headers.get('authorization')).toBeNull();
  });

  it('asks for the links, and sets how old a cached copy may be', async () => {
    const calls: Call[] = [];
    await hunt(standIn(calls));
    const [listing, ...articles] = scrapes(calls);
    expect(listing?.body).toMatchObject({ formats: ['markdown', 'links'], maxAge: LISTING_MAX_AGE_MS });
    for (const call of articles) expect(call.body.maxAge).toBe(ARTICLE_MAX_AGE_MS);
  });

  it('counts the Firecrawl credits, apart from the model cost (FR-4.13)', async () => {
    const result = await hunt(standIn([]));
    expect(result.readerCredits).toBe(5);
    expect(result.usage?.calls).toBe(4);
  });

  it("lists a listing it couldn't read under the sources it couldn't search, and still finishes (FR-4.11)", async () => {
    const result = await hunt(standIn([], { listingStatus: 500 }));
    expect(result.status).toBe('completed');
    expect(result.failedSources).toEqual(['news.example']);
    expect(result.leads).toEqual([]);
  });

  it('waits and tries again when Firecrawl asks it to slow down', async () => {
    const waits: number[] = [];
    const result = await hunt(standIn([], { rateLimitedFirst: 1 }), {
      pageReader: { key: READER_KEY, wait: async (ms) => (waits.push(ms), true) },
    });
    expect(waits).toEqual([10_000]);
    expect(result.leads).toHaveLength(2);
  });

  it('is skipped without a Firecrawl key, and says why', async () => {
    const calls: Call[] = [];
    const { pageReader: _, ...withoutReader } = settings(standIn(calls));
    const result = await createRealHunt(withoutReader)({ now: NOW, signal: new AbortController().signal, onProgress: () => {} });
    expect(result.steps.find((step) => step.id === 'funding')).toMatchObject({ state: 'skipped', skipReason: 'needs-page-reader' });
    expect(calls).toHaveLength(0);
    expect(result.readerCredits).toBeUndefined();
  });
});

describe('funding regions (FR-10.3)', () => {
  it('reads nothing with every region off, says so, and makes no request', async () => {
    const calls: Call[] = [];
    const result = await hunt(standIn(calls), { fundingListings: [] });
    expect(result.steps.find((step) => step.id === 'funding')).toMatchObject({ state: 'skipped', skipReason: 'no-region' });
    expect(calls).toHaveLength(0);
    expect(result.readerCredits).toBeUndefined();
    expect(result.status).toBe('completed');
  });
});

describe('counting the rounds left out', () => {
  const counts = (result: HuntResult) =>
    Object.fromEntries((result.fundingSkips ?? []).map((skip) => [`${skip.host} ${skip.reason}`, skip.count]));

  it('names the cause of every round from the listing that gets no second read', async () => {
    const result = await hunt(standIn([]));
    expect(counts(result)).toEqual({
      // Phantom AI: its link is in the text, but not a link on the page.
      'news.example link-not-on-page': 1,
      // Oakhaven's Series B.
      'news.example later-stage': 1,
      // Pinecrest gives only the listing's own address.
      'news.example listing-link': 1,
      // Larkline's "2 days ago".
      'news.example no-full-date': 1,
      // Ferncastle, from March.
      'news.example stale': 1,
    });
    // Together with the 4 second reads, every round the listing gave is accounted for.
    const skipped = (result.fundingSkips ?? []).reduce((sum, skip) => sum + skip.count, 0);
    expect(skipped + 4).toBe(LISTING_JSON.rounds.length);
  });

  it('tells apart a company, round words or stage the page does not give, and a round listed twice', async () => {
    const quillstack = LISTING_JSON.rounds[0]!;
    const listingJson = {
      rounds: [
        quillstack,
        // Listed twice: read only once.
        quillstack,
        // A company the page never names.
        { ...quillstack, company: 'Ghostfield' },
        // Round words the page never prints.
        { ...quillstack, round: 'Seed extension' },
      ],
    };
    const result = await hunt(standIn([], { listingJson }));
    expect(counts(result)).toEqual({
      'news.example listed-twice': 1,
      'news.example company-not-in-text': 1,
      'news.example round-not-in-text': 1,
    });
    expect(result.leads.map((lead) => lead.company)).toEqual(['Quillstack']);
  });

  it('counts a date after today apart from a missing one', async () => {
    const result = await createRealHunt(settings(standIn([])))({
      now: new Date('2026-11-11T12:00:00Z'),
      signal: new AbortController().signal,
      onProgress: () => {},
    });
    // Brightmoss, Tidewell and Saltmarsh are dated November 12 and 13.
    expect(counts(result)['news.example future-date']).toBe(3);
  });

  it('is left out when no round was skipped', async () => {
    const result = await hunt(standIn([], { listingJson: { rounds: [LISTING_JSON.rounds[0]!] } }));
    expect(result.fundingSkips).toBeUndefined();
  });
});

describe('a round the listing names no stage for (FRD §19 finding 12)', () => {
  const [quillstack, , , oakhaven] = LISTING_JSON.rounds;
  // The listing prints only "Oakhaven raises $40M" and no stage.
  const noStageOakhaven = { ...oakhaven!, round: '' };
  // Larkline's listing date isn't a full date in the fixture, so it borrows one the listing prints.
  const noStageLarkline = { company: 'Larkline', round: '', amount: '', dateLine: 'November 10, 2026', url: ARTICLES.larkline };

  it("is read a second time, and kept with the stage its article names", async () => {
    const result = await hunt(standIn([], { listingJson: { rounds: [{ ...quillstack!, round: '' }] } }));
    expect(result.leads).toHaveLength(1);
    expect(result.leads[0]).toMatchObject({ company: 'Quillstack', round: '$3M seed' });
    expect(result.fundingSkips).toBeUndefined();
  });

  it('is left out, not dropped, when its article names a later round or no stage', async () => {
    const result = await hunt(standIn([], { listingJson: { rounds: [noStageOakhaven, noStageLarkline] } }));
    expect(result.leads).toEqual([]);
    expect(result.dropped).toEqual([]);
    expect(Object.fromEntries((result.fundingSkips ?? []).map((skip) => [skip.reason, skip.count]))).toEqual({
      'later-stage': 1,
      'no-stage': 1,
    });
  });

  it('gets its second read after the rounds the listing names a stage for, even when newer', async () => {
    const calls: Call[] = [];
    await hunt(standIn(calls, { listingJson: { rounds: [noStageOakhaven, quillstack!] } }));
    // Oakhaven is dated November 11, Quillstack November 10.
    expect(scrapes(calls).map((call) => call.body.url)).toEqual([LISTING_URL, ARTICLES.quillstack, ARTICLES.oakhaven]);
  });

  it('is still dropped when its article names another company, or a later date', async () => {
    // Oakhaven's article never names Larkline. Tidewell's dates the round after the listing posted it.
    const otherCompany = { ...noStageLarkline, url: ARTICLES.oakhaven };
    const laterDate = { company: 'Tidewell', round: '', amount: '', dateLine: 'November 13, 2026', url: ARTICLES.tidewell };
    const result = await hunt(standIn([], { listingJson: { rounds: [otherCompany, laterDate] } }));
    expect(result.dropped).toEqual([
      { company: 'Tidewell', reason: 'unverifiable', sourceUrl: ARTICLES.tidewell },
      { company: 'Larkline', reason: 'unverifiable', sourceUrl: ARTICLES.oakhaven },
    ]);
    expect(result.fundingSkips).toBeUndefined();
  });
});

describe("the round's date is the one its article prints (FRD §19 finding 12)", () => {
  const round = (company: string, amount: string, url: string) => ({ company, round: 'Seed', amount, dateLine: 'Posted November 14, 2026', url });
  const mosswick = round('Mosswick', '$2.5M', ARTICLES.mosswick);
  const harrowgate = round('Harrowgate', '$1.2M', ARTICLES.harrowgate);

  it('keeps a round the site posted days after it happened, dated the day it happened', async () => {
    const result = await hunt(standIn([], { listingJson: { rounds: [mosswick] } }));
    expect(result.dropped).toEqual([]);
    // The listing and the page data say November 14, the day it was posted. The article's Funding Date wins.
    expect(result.leads).toHaveLength(1);
    expect(result.leads[0]).toMatchObject({ company: 'Mosswick', round: '$2.5M seed', postedAt: '2026-11-09T00:00:00.000Z' });
  });

  it('counts the 14 days again from the date the article prints, and calls an older round stale', async () => {
    // Posted 1 day ago, but raised on October 20: 26 days ago.
    const result = await hunt(standIn([], { listingJson: { rounds: [harrowgate] } }));
    expect(result.leads).toEqual([]);
    expect(result.dropped).toEqual([{ company: 'Harrowgate', reason: 'stale', sourceUrl: ARTICLES.harrowgate }]);
    expect(result.fundingSkips).toEqual([{ host: 'news.example', reason: 'stale', count: 1 }]);
  });

  it('asks the model for the "Funding Date" line, not the "Updated" byline, when an article prints both', async () => {
    // Both bylines say November 14. Copied from the byline, both rounds would be kept with that date.
    const result = await hunt(standIn([], { listingJson: { rounds: [mosswick, harrowgate] } }));
    expect(result.leads.map((lead) => [lead.company, lead.postedAt])).toEqual([['Mosswick', '2026-11-09T00:00:00.000Z']]);
    expect(result.dropped).toEqual([{ company: 'Harrowgate', reason: 'stale', sourceUrl: ARTICLES.harrowgate }]);
  });

  it('still needs the page data to match the listing when the article prints no date', async () => {
    // Saltmarsh's article prints no date. Its page data says November 11 (late, Pacific time), and the listing November 12.
    const saltmarsh = LISTING_JSON.rounds.find((entry) => entry.company === 'Saltmarsh')!;
    const kept = await hunt(standIn([], { listingJson: { rounds: [saltmarsh] } }));
    expect(kept.leads[0]).toMatchObject({ company: 'Saltmarsh', postedAt: '2026-11-12T00:00:00.000Z' });
    // Listed as November 14 instead, the page data is 3 days off.
    const offByDays = await hunt(standIn([], { listingJson: { rounds: [{ ...saltmarsh, dateLine: 'November 14, 2026' }] } }));
    expect(offByDays.dropped).toEqual([{ company: 'Saltmarsh', reason: 'unverifiable', sourceUrl: ARTICLES.saltmarsh }]);
  });
});

describe('when the Firecrawl key stops working', () => {
  it('fails the funding step, says why, and lets the rest of the hunt finish', async () => {
    const result = await hunt(standIn([], { listingStatus: 401 }));
    expect(result.status).toBe('completed');
    expect(result.readerProblems).toEqual([{ step: 'funding', problem: 'wrong-key' }]);
    expect(result.steps.find((step) => step.id === 'funding')?.state).toBe('failed');
  });

  it('runs out of credits partway, and counts the rounds it could not read', async () => {
    const result = await hunt(standIn([], { articleStatus: 402 }));
    expect(result.status).toBe('completed');
    expect(result.readerProblems).toEqual([{ step: 'funding', problem: 'no-credit' }]);
    expect(result.leads).toEqual([]);
    expect(result.unread).toBe(4);
  });
});

describe('the funding stage under the monthly cap (AC-4.13)', () => {
  it('runs on a paid model, since every model call now has a known bound', async () => {
    const calls: Call[] = [];
    const result = await hunt(standIn(calls), { cap: { usd: 500, spentUsd: 0 } });
    expect(result.steps.find((step) => step.id === 'funding')?.state).toBe('done');
    expect(result.leads).toHaveLength(2);
  });

  it('stops before a model call that could pass the cap', async () => {
    const calls: Call[] = [];
    const result = await hunt(standIn(calls), { cap: { usd: 1, spentUsd: 1 } });
    expect(result).toMatchObject({ status: 'failed', problem: 'cap-reached' });
    expect(modelCalls(calls)).toHaveLength(0);
  });
});

describe('saving the funding stage as it goes (FR-4.15)', () => {
  it('reports each call with the rounds kept by then, the last one holding them all', async () => {
    const progress: HuntProgress[] = [];
    const result = await createRealHunt(settings(standIn([])))({
      now: NOW,
      signal: new AbortController().signal,
      onProgress: (entry) => progress.push(entry),
    });
    expect(result.leads.length).toBeGreaterThan(0);
    const lastCall = progress.filter((entry) => entry.checkpoint?.usage.calls === result.usage?.calls)[0]?.checkpoint;
    expect(lastCall?.leads.map((lead) => lead.key)).toEqual(result.leads.map((lead) => lead.key));
  });
});
