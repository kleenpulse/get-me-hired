// The Firecrawl page reader and key test, against recorded answer shapes
// (FRD §19 question 1). No request leaves the machine.

import { describe, expect, it } from 'vitest';
import { abortableWait, MAX_PAGE_CHARS, readPage, testFirecrawlKey, type ReadOptions } from './firecrawl';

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
