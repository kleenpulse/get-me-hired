import { describe, expect, it } from 'vitest';
import { emptyProfile } from './profile';
import { createRealHunt } from './real-hunt';

describe('a real hunt that cannot start', () => {
  it('marks every step it could not run as failed, so none is left waiting', async () => {
    const calls: string[] = [];
    const fetcher = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      throw new TypeError('should not be called');
    }) as typeof fetch;
    // Anthropic is not offered yet, so its model can't be loaded.
    const result = await createRealHunt({
      provider: 'anthropic',
      key: 'test-key-not-real-0000',
      profile: emptyProfile(),
      fetch: fetcher,
      knownKeys: new Set(),
    })({ now: new Date('2026-11-15T12:00:00Z'), signal: new AbortController().signal, onProgress: () => {} });

    expect(result.status).toBe('failed');
    expect(result.problem).toBe('unknown');
    // With no Firecrawl key, funding would never have run: it says it needs one, as funding.ts does.
    expect(result.steps.map((step) => [step.id, step.state, step.skipReason])).toEqual([
      ['posts', 'skipped', 'needs-search'],
      ['freshness', 'skipped', 'needs-search'],
      ['funding', 'skipped', 'needs-page-reader'],
      ['community', 'failed', undefined],
      ['contacts', 'failed', undefined],
    ]);
    expect(calls).toEqual([]);
  });

  it('marks funding and fresh posts failed when they could have run, with a Firecrawl key', async () => {
    const calls: string[] = [];
    const fetcher = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      throw new TypeError('should not be called');
    }) as typeof fetch;
    const result = await createRealHunt({
      provider: 'anthropic',
      key: 'test-key-not-real-0000',
      profile: emptyProfile(),
      fetch: fetcher,
      knownKeys: new Set(),
      sources: { community: true, funding: true, posts: true },
      pageReader: { key: 'fc-test-key-not-real-0000', wait: async () => true },
    })({ now: new Date('2026-11-15T12:00:00Z'), signal: new AbortController().signal, onProgress: () => {} });
    expect(result.steps.map((step) => [step.id, step.state, step.skipReason])).toEqual([
      ['posts', 'failed', undefined],
      ['freshness', 'failed', undefined],
      ['funding', 'failed', undefined],
      ['community', 'failed', undefined],
      ['contacts', 'failed', undefined],
    ]);
    expect(calls).toEqual([]);
  });

  it('says no region is on for funding, never failed, and only after "switched off" and "needs a key" (FR-10.3)', async () => {
    const fetcher = (async () => {
      throw new TypeError('should not be called');
    }) as typeof fetch;
    const funding = async (change: { sources?: { funding?: boolean }; pageReader?: { key: string } }) => {
      const result = await createRealHunt({
        provider: 'anthropic',
        key: 'test-key-not-real-0000',
        profile: emptyProfile(),
        fetch: fetcher,
        knownKeys: new Set(),
        fundingListings: [],
        ...change,
      })({ now: new Date('2026-11-15T12:00:00Z'), signal: new AbortController().signal, onProgress: () => {} });
      const step = result.steps.find((one) => one.id === 'funding');
      return [step?.state, step?.skipReason];
    };
    const reader = { key: 'fc-test-key-not-real-0000' };
    expect(await funding({ pageReader: reader })).toEqual(['skipped', 'no-region']);
    expect(await funding({})).toEqual(['skipped', 'needs-page-reader']);
    expect(await funding({ sources: { funding: false }, pageReader: reader })).toEqual(['skipped', 'switched-off']);
  });

  it('shows a switched-off stage as off, not as failed', async () => {
    const fetcher = (async () => {
      throw new TypeError('should not be called');
    }) as typeof fetch;
    const result = await createRealHunt({
      provider: 'anthropic',
      key: 'test-key-not-real-0000',
      profile: emptyProfile(),
      fetch: fetcher,
      knownKeys: new Set(),
      sources: { funding: false },
    })({ now: new Date('2026-11-15T12:00:00Z'), signal: new AbortController().signal, onProgress: () => {} });

    expect(result.steps.map((step) => [step.id, step.state, step.skipReason ?? null])).toEqual([
      ['posts', 'skipped', 'needs-search'],
      ['freshness', 'skipped', 'needs-search'],
      ['funding', 'skipped', 'switched-off'],
      ['community', 'failed', null],
      ['contacts', 'failed', null],
    ]);
  });
});
