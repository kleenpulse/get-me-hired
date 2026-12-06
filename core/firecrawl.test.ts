// The Firecrawl page reader and key test, against recorded answer shapes
// (FRD §19 question 1). No request leaves the machine.

import { describe, expect, it } from 'vitest';
import { abortableWait, MAX_HIT_CHARS, MAX_PAGE_CHARS, readPage, searchWeb, testFirecrawlKey, type ReadOptions, type SearchOptions } from './firecrawl';

const KEY = 'fc-test-key-not-real-0000';
const PAGE = 'https://news.example/funding/';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function answering(...answers: (Response | Error)[]): { fetch: typeof fetch; requests: { url: string; init: RequestInit | undefined }[] } {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const queue = [...answers];
  return {
    requests,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), init });
      const next = queue.shift();
      if (!next) throw new Error('no more answers');
      if (next instanceof Error) throw next;
      return next;
    }) as typeof fetch,
  };
}

function options(fetcher: typeof fetch, change: Partial<ReadOptions> = {}): ReadOptions {
  return { key: KEY, url: PAGE, maxAgeMs: 3_600_000, fetch: fetcher, signal: new AbortController().signal, wait: async () => true, ...change };
}

const page = (data: Record<string, unknown>) => json(200, { success: true, data });

describe('reading a page', () => {
  it('returns the Markdown, every link on it, and the credits used', async () => {
    const { fetch, requests } = answering(
      page({
        markdown: '# Rounds\n\n[Quillstack raises seed](https://news.example/quillstack) and [about](/about)',
        links: ['https://news.example/', 'https://news.example/quillstack', 'mailto:hello@news.example'],
        metadata: { statusCode: 200, creditsUsed: 1 },
      }),
    );
    const read = await readPage(options(fetch));
    expect(read).toEqual({
      kind: 'ok',
      credits: 1,
      page: {
        markdown: '# Rounds\n\n[Quillstack raises seed](https://news.example/quillstack) and [about](/about)',
        links: ['https://news.example/', 'https://news.example/quillstack'],
      },
    });
    expect(requests[0]?.url).toBe('https://api.firecrawl.dev/v2/scrape');
    expect(JSON.parse(String(requests[0]?.init?.body))).toMatchObject({ url: PAGE, formats: ['markdown', 'links'], maxAge: 3_600_000 });
    expect(new Headers(requests[0]?.init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
  });

  it("keeps the page's own publish time, and ignores two that disagree", async () => {
    const one = await readPage(options(answering(page({ markdown: 'Text', metadata: { publishedTime: '2026-11-12T08:00:00Z' } })).fetch));
    expect(one.kind === 'ok' && one.page.published).toBe('2026-11-12T08:00:00Z');
    const two = await readPage(
      options(answering(page({ markdown: 'Text', metadata: { 'article:published_time': ['2026-11-12', '2026-10-01'] } })).fetch),
    );
    expect(two.kind === 'ok' && two.page.published).toBeUndefined();
  });

  it('cuts a long page, so one page cannot fill a model call', async () => {
    const read = await readPage(options(answering(page({ markdown: 'x'.repeat(MAX_PAGE_CHARS + 500) })).fetch));
    expect(read.kind === 'ok' && read.page.markdown.length).toBe(MAX_PAGE_CHARS);
  });

  it("counts 1 credit when Firecrawl doesn't say", async () => {
    const read = await readPage(options(answering(page({ markdown: 'Text' })).fetch));
    expect(read.credits).toBe(1);
  });

  it('fails only this page when the site answers with an error, refuses, or is empty', async () => {
    for (const answer of [
      page({ markdown: '# Not found', metadata: { statusCode: 404, creditsUsed: 1 } }),
      page({ markdown: '   ' }),
      json(403, { success: false, error: 'This website is not supported' }),
      json(500, { success: false, error: 'Scrape failed' }),
      json(400, { success: false, error: 'Bad request' }),
    ]) {
      const read = await readPage(options(answering(answer).fetch));
      expect(read.kind).toBe('failed');
    }
  });

  it('stops on a wrong key or no credits, which would fail every page', async () => {
    expect(await readPage(options(answering(json(401, { success: false })).fetch))).toEqual({ kind: 'stop', problem: 'wrong-key', credits: 0 });
    expect(await readPage(options(answering(json(402, { success: false })).fetch))).toEqual({ kind: 'stop', problem: 'no-credit', credits: 0 });
  });

  it('stops when Firecrawl cannot be reached at all', async () => {
    const read = await readPage(options(answering(new TypeError('Failed to fetch')).fetch));
    expect(read).toEqual({ kind: 'stop', problem: 'no-connection', credits: 0 });
  });

  it('fails only this page when it is too slow', async () => {
    const read = await readPage(options(answering(new DOMException('slow', 'TimeoutError')).fetch));
    expect(read.kind).toBe('failed');
  });

  it('waits longer each time it is asked to slow down, then gives up', async () => {
    const waits: number[] = [];
    const limited = () => json(429, { success: false, error: 'Rate limit exceeded' });
    const read = await readPage(options(answering(limited(), limited(), limited()).fetch, { wait: async (ms) => (waits.push(ms), true) }));
    expect(waits).toEqual([10_000, 20_000]);
    expect(read).toEqual({ kind: 'stop', problem: 'rate-limited', credits: 0 });
  });

  it('ends at once when cancelled during a wait', async () => {
    const read = await readPage(options(answering(json(429, {})).fetch, { wait: async () => false }));
    expect(read.kind).toBe('cancelled');
  });

  it('never sends a request once cancelled', async () => {
    const control = new AbortController();
    control.abort();
    const { fetch, requests } = answering();
    expect((await readPage(options(fetch, { signal: control.signal }))).kind).toBe('cancelled');
    expect(requests).toHaveLength(0);
  });
});

describe('abortableWait', () => {
  it('ends early with false when cancelled', async () => {
    const control = new AbortController();
    const waiting = abortableWait(60_000, control.signal);
    control.abort();
    expect(await waiting).toBe(false);
  });
});

describe('testing a Firecrawl key (AC-2.4)', () => {
  const test = (answer: Response | Error) => testFirecrawlKey(KEY, { fetch: answering(answer).fetch });

  it('asks for the credit balance, which costs nothing', async () => {
    const { fetch, requests } = answering(json(200, { success: true, data: { remainingCredits: 990 } }));
    expect(await testFirecrawlKey(` ${KEY} `, { fetch })).toEqual({ ok: true });
    expect(requests[0]?.url).toBe('https://api.firecrawl.dev/v2/team/credit-usage');
    expect(requests[0]?.init?.method ?? 'GET').toBe('GET');
    expect(new Headers(requests[0]?.init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
  });

  it('names why a key failed', async () => {
    expect(await test(json(401, {}))).toEqual({ ok: false, problem: 'wrong-key' });
    expect(await test(json(403, {}))).toEqual({ ok: false, problem: 'wrong-key' });
    expect(await test(json(402, {}))).toEqual({ ok: false, problem: 'no-credit' });
    expect(await test(json(200, { success: true, data: { remainingCredits: 0 } }))).toEqual({ ok: false, problem: 'no-credit' });
    expect(await test(json(503, {}))).toEqual({ ok: false, problem: 'provider-down' });
    expect(await test(new TypeError('Failed to fetch'))).toEqual({ ok: false, problem: 'no-connection' });
    expect(await test(new DOMException('slow', 'TimeoutError'))).toEqual({ ok: false, problem: 'timeout' });
  });

  it('takes "slow down" as a working key', async () => {
    expect(await test(json(429, {}))).toEqual({ ok: true });
  });
});

describe('searching the web for past-day posts', () => {
  const QUERY = 'site:linkedin.com/posts "we\'re hiring" "Frontend engineer"';
  const search = (fetcher: typeof fetch, change: Partial<SearchOptions> = {}) =>
    searchWeb({ key: KEY, query: QUERY, limit: 10, fetch: fetcher, signal: new AbortController().signal, wait: async () => true, ...change });
  const found = (web: unknown, more: Record<string, unknown> = {}) => json(200, { success: true, data: { web }, creditsUsed: 2, ...more });

  it('asks for the past day only, sends the key only in a header, and keeps each result as address, title and preview', async () => {
    const { fetch, requests } = answering(
      found([
        { url: 'https://www.linkedin.com/posts/a-activity-1', title: 'A post', description: 'We are hiring.', position: 1, extra: 'ignored' },
        { url: 'mailto:jobs@acme.example', title: 'Not a page', description: '' },
        { url: '/relative/path', title: 'Relative', description: '' },
        { url: 42, title: 'No address', description: '' },
        { url: ' https://x.com/a/status/1 ', title: 7, description: null },
      ]),
    );
    const result = await search(fetch, { key: ` ${KEY} ` });
    expect(result).toEqual({
      kind: 'ok',
      credits: 2,
      results: [
        { url: 'https://www.linkedin.com/posts/a-activity-1', title: 'A post', description: 'We are hiring.' },
        { url: 'https://x.com/a/status/1', title: '', description: '' },
      ],
    });
    expect(requests[0]?.url).toBe('https://api.firecrawl.dev/v2/search');
    expect(requests[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(requests[0]?.init?.body))).toEqual({ query: QUERY, limit: 10, tbs: 'qdr:d' });
    expect(new Headers(requests[0]?.init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
    expect(`${requests[0]?.url} ${String(requests[0]?.init?.body)}`).not.toContain(KEY);
  });

  it('cuts a long title or preview, and marks the cut so its last word is never trusted', async () => {
    const long = 'word '.repeat(200);
    const result = await search(answering(found([{ url: 'https://x.com/a/status/1', title: long, description: long }])).fetch);
    const hit = result.kind === 'ok' ? result.results[0] : undefined;
    expect(hit?.title).toBe(`${long.slice(0, MAX_HIT_CHARS)}…`);
    expect(hit?.description).toBe(`${long.slice(0, MAX_HIT_CHARS)}…`);
    const short = await search(answering(found([{ url: 'https://x.com/a/status/1', title: 'x'.repeat(MAX_HIT_CHARS), description: '' }])).fetch);
    expect(short.kind === 'ok' && short.results[0]?.title).toBe('x'.repeat(MAX_HIT_CHARS));
  });

  it('counts the credits Firecrawl names, or 2 when it names none it can use', async () => {
    expect((await search(answering(found([], { creditsUsed: 4 })).fetch)).credits).toBe(4);
    expect((await search(answering(found([], { creditsUsed: undefined })).fetch)).credits).toBe(2);
    expect((await search(answering(found([], { creditsUsed: -1 })).fetch)).credits).toBe(2);
    expect((await search(answering(found([], { creditsUsed: '3' })).fetch)).credits).toBe(2);
  });

  it('fails this search when the answer holds no list of results', async () => {
    expect(await search(answering(json(200, { success: true, data: [], creditsUsed: 2 })).fetch)).toEqual({ kind: 'failed', credits: 2 });
    expect(await search(answering(json(200, { success: false })).fetch)).toEqual({ kind: 'failed', credits: 2 });
  });

  it('follows the page reads\' rules for a wrong key, no credits, an error, a slow or missing connection', async () => {
    expect(await search(answering(json(401, {})).fetch)).toEqual({ kind: 'stop', problem: 'wrong-key', credits: 0 });
    expect(await search(answering(json(402, {})).fetch)).toEqual({ kind: 'stop', problem: 'no-credit', credits: 0 });
    expect(await search(answering(json(500, {})).fetch)).toEqual({ kind: 'failed', credits: 0 });
    expect(await search(answering(new DOMException('slow', 'TimeoutError')).fetch)).toEqual({ kind: 'failed', credits: 0 });
    expect(await search(answering(new TypeError('Failed to fetch')).fetch)).toEqual({ kind: 'stop', problem: 'no-connection', credits: 0 });
  });

  it('waits and asks again when told to slow down, then gives up', async () => {
    const waits: number[] = [];
    const wait = async (ms: number) => (waits.push(ms), true);
    const once = await search(answering(json(429, {}), found([])).fetch, { wait });
    expect(once).toEqual({ kind: 'ok', results: [], credits: 2 });
    expect(waits).toEqual([10_000]);
    waits.length = 0;
    const limited = () => json(429, {});
    expect(await search(answering(limited(), limited(), limited()).fetch, { wait })).toEqual({ kind: 'stop', problem: 'rate-limited', credits: 0 });
    expect(waits).toEqual([10_000, 20_000]);
  });

  it('never sends a request once cancelled, and ends at once when cancelled during a wait', async () => {
    const control = new AbortController();
    control.abort();
    const { fetch, requests } = answering();
    expect((await search(fetch, { signal: control.signal })).kind).toBe('cancelled');
    expect(requests).toHaveLength(0);
    expect((await search(answering(json(429, {})).fetch, { wait: async () => false })).kind).toBe('cancelled');
  });
});

describe('reading a page the user names as their own (FRD D28)', () => {
  const OWN = 'https://ada.example/';
  const body = (requests: { init: RequestInit | undefined }[]) => JSON.parse(String(requests[0]?.init?.body));

  it("leaves funding's request exactly as it was", async () => {
    const { fetch, requests } = answering(page({ markdown: 'Text', metadata: { statusCode: 200 } }));
    await readPage(options(fetch));
    expect(body(requests)).toEqual({ url: PAGE, formats: ['markdown', 'links'], onlyMainContent: true, maxAge: 3_600_000, timeout: 40_000 });
  });

  it('reads the whole page with PDF parsing off, so a PDF costs a flat 1 credit', async () => {
    const { fetch, requests } = answering(page({ markdown: 'Text', metadata: { statusCode: 200, contentType: 'text/html; charset=utf-8' } }));
    const read = await readPage(options(fetch, { url: OWN, maxAgeMs: 0, ownPage: true }));
    expect(body(requests)).toEqual({ url: OWN, formats: ['markdown', 'links'], onlyMainContent: false, parsers: [], maxAge: 0, timeout: 40_000 });
    expect(read).toEqual({ kind: 'ok', credits: 1, page: { markdown: 'Text', links: [] } });
  });

  it('takes a page with no content type, HTML, XHTML or plain text, and fails anything else with its credits', async () => {
    for (const contentType of [undefined, 'text/html', 'application/xhtml+xml', 'TEXT/PLAIN; charset=utf-8']) {
      const read = await readPage(options(answering(page({ markdown: 'Text', metadata: { contentType } })).fetch, { ownPage: true }));
      expect(read.kind).toBe('ok');
    }
    for (const contentType of ['application/pdf', 'image/png', ['text/html']]) {
      const read = await readPage(options(answering(page({ markdown: 'JVBERi0xLjQK', metadata: { contentType, creditsUsed: 1 } })).fetch, { ownPage: true }));
      expect(read).toEqual({ kind: 'failed', credits: 1, why: 'not-a-page' });
    }
  });

  it('fails a page that ended on LinkedIn, so nothing of it is sent on', async () => {
    for (const metadata of [{ url: 'https://www.linkedin.com/in/someone' }, { sourceURL: 'https://lnkd.in/abc' }]) {
      const read = await readPage(options(answering(page({ markdown: 'Text', metadata: { ...metadata, creditsUsed: 1 } })).fetch, { ownPage: true }));
      expect(read).toEqual({ kind: 'failed', credits: 1, why: 'linkedin' });
    }
  });

  it("counts the credits of a site's own error page, as Firecrawl charges for it", async () => {
    const read = await readPage(options(answering(page({ markdown: '404', metadata: { statusCode: 404, creditsUsed: 1 } })).fetch, { ownPage: true }));
    expect(read).toEqual({ kind: 'failed', credits: 1 });
  });

  it('marks a page cut at MAX_PAGE_CHARS', async () => {
    const read = await readPage(options(answering(page({ markdown: 'x'.repeat(MAX_PAGE_CHARS + 1) })).fetch, { ownPage: true }));
    expect(read.kind === 'ok' && read.page.cut).toBe(true);
    const whole = await readPage(options(answering(page({ markdown: 'x'.repeat(MAX_PAGE_CHARS) })).fetch, { ownPage: true }));
    expect(whole.kind === 'ok' && 'cut' in whole.page).toBe(false);
  });
});
