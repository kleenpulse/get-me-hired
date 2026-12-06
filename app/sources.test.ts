import { describe, expect, it } from 'vitest';
import { emptyData, withDefaults } from './data';
import { DEFAULT_REGIONS } from '@/core/funding-sources';
import { createRealHunt } from '@/core/real-hunt';
import { emptyProfile } from '@/core/profile';
import { anySourceOn, DEFAULT_SOURCES, huntSources, isSourceSwitches, readSources, sourcesForFile, stepsWhenLoadFailed, type SourceSwitches } from './sources';

const settings = (community: boolean, funding = true, posts = true) => ({ ...emptyData().settings, sources: { community, funding, posts } });

describe('sources (FR-10.3)', () => {
  it('are on by default, fresh posts too (FRD D26)', () => {
    expect(emptyData().settings.sources).toEqual({ community: true, funding: true, posts: true });
  });

  it('run funding news and fresh posts only with a Firecrawl key, and only while switched on (FR-2.3)', () => {
    expect(huntSources(settings(true), false)).toEqual({ funding: false, community: true, posts: false });
    expect(huntSources(settings(true), true)).toEqual({ funding: true, community: true, posts: true });
    expect(huntSources(settings(false, false), true)).toEqual({ funding: false, community: false, posts: true });
    expect(huntSources(settings(false, false, false), true)).toEqual({ funding: false, community: false, posts: false });
  });

  it('say when every source is off, so a hunt would search nothing', () => {
    expect(anySourceOn(settings(true), false)).toBe(true);
    expect(anySourceOn(settings(false), false)).toBe(false);
    expect(anySourceOn(settings(false), true)).toBe(true);
    expect(anySourceOn(settings(false, false), true)).toBe(true);
    expect(anySourceOn(settings(false, false, false), true)).toBe(false);
    expect(anySourceOn(settings(false, true, false), true)).toBe(true);
  });

  it('take only a real true or false', () => {
    expect(isSourceSwitches({ community: false })).toBe(true);
    expect(isSourceSwitches({ community: false, funding: false })).toBe(true);
    expect(isSourceSwitches({ community: false, funding: false, posts: false })).toBe(true);
    for (const bad of [null, 'on', {}, { community: 'false' }, { community: 1 }, { community: true, funding: 'yes' }, { community: true, posts: 'no' }, { community: true, posts: 0 }]) {
      expect(isSourceSwitches(bad)).toBe(false);
    }
  });

  it('fall back to the defaults when saved data holds something else', () => {
    const saved = (sources: unknown) =>
      withDefaults({ ...emptyData(), settings: { ...emptyData().settings, sources: sources as SourceSwitches } }).settings.sources;
    expect(saved({ community: false, funding: false, posts: false })).toEqual({ community: false, funding: false, posts: false });
    // Saved before the funding switch existed: funding is on, and so are fresh posts.
    expect(saved({ community: false })).toEqual({ community: false, funding: true, posts: true });
    // Saved before the fresh posts switch: they are on.
    expect(saved({ community: true, funding: false })).toEqual({ community: true, funding: false, posts: true });
    expect(saved({ community: 'no', extra: true })).toEqual(DEFAULT_SOURCES);
    expect(saved(undefined)).toEqual(DEFAULT_SOURCES);
    expect(readSources({ community: true, funding: true, posts: false })).toEqual({ community: true, funding: true, posts: false });
  });

  it('are written to a file with `posts` only when it is off, so default settings keep their bytes', () => {
    expect(sourcesForFile(DEFAULT_SOURCES)).toEqual({ community: true, funding: true });
    expect(JSON.stringify(sourcesForFile(DEFAULT_SOURCES))).toBe('{"community":true,"funding":true}');
    expect(JSON.stringify(sourcesForFile({ community: false, funding: true, posts: false }))).toBe('{"community":false,"funding":true,"posts":false}');
  });
});

describe('what a hunt that could not load says about each step', () => {
  const rows = (switches: SourceSwitches, readerKey: boolean, regions = DEFAULT_REGIONS) =>
    stepsWhenLoadFailed(switches, readerKey, regions).map((step) => [step.id, step.state, step.skipReason]);

  it('says funding and fresh posts need a Firecrawl key when there is none, not that they are off', () => {
    expect(rows(DEFAULT_SOURCES, false)).toEqual([
      ['posts', 'skipped', 'needs-page-reader'],
      ['freshness', 'skipped', 'needs-page-reader'],
      ['funding', 'skipped', 'needs-page-reader'],
      ['community', 'failed', undefined],
      ['contacts', 'failed', undefined],
    ]);
  });

  it('says a switched-off source is off, key or no key, and marks the rest failed', () => {
    for (const readerKey of [false, true]) {
      expect(rows({ community: false, funding: false, posts: false }, readerKey)).toEqual([
        ['posts', 'skipped', 'switched-off'],
        ['freshness', 'skipped', 'switched-off'],
        ['funding', 'skipped', 'switched-off'],
        ['community', 'skipped', 'switched-off'],
        ['contacts', 'failed', undefined],
      ]);
    }
    expect(rows(DEFAULT_SOURCES, true).map(([, state]) => state)).toEqual(['failed', 'failed', 'failed', 'failed', 'failed']);
  });
});

describe("the app's path to a real hunt: core gets the user's own switches", () => {
  const PROFILE = { ...emptyProfile(), roles: ['Frontend engineer'], skills: ['React'], location: 'Lagos', floor: '$60k' };
  const run = async (sources: SourceSwitches, readerKey: boolean) => {
    const asked: string[] = [];
    const fetcher = (async (input: RequestInfo | URL) => {
      asked.push(String(input));
      throw new TypeError('offline in this test');
    }) as typeof fetch;
    const result = await createRealHunt({
      provider: 'gemini',
      key: 'test-key-not-real-0000',
      profile: PROFILE,
      fetch: fetcher,
      knownKeys: new Set(),
      // As app/state.tsx passes them.
      sources: { ...sources },
      ...(readerKey ? { pageReader: { key: 'fc-test-key-not-real-0000', wait: async () => true } } : {}),
    })({ now: new Date('2026-12-06T12:00:00Z'), signal: new AbortController().signal, onProgress: () => {} });
    return { asked, result };
  };
  const firecrawl = (asked: readonly string[]) => asked.filter((url) => url.startsWith('https://api.firecrawl.dev/'));

  it('with no Firecrawl key and default switches, both steps say they need one, and nothing goes to Firecrawl', async () => {
    const { asked, result } = await run(DEFAULT_SOURCES, false);
    expect(firecrawl(asked)).toEqual([]);
    expect(result.steps.map((step) => [step.id, step.state, step.skipReason]).slice(0, 3)).toEqual([
      ['posts', 'skipped', 'needs-page-reader'],
      ['freshness', 'skipped', 'needs-page-reader'],
      ['funding', 'skipped', 'needs-page-reader'],
    ]);
  });

  it('searches with a Firecrawl key, and makes no search with fresh posts switched off', async () => {
    const on = await run(DEFAULT_SOURCES, true);
    expect(on.asked.some((url) => url.includes('/v2/search'))).toBe(true);
    const off = await run({ ...DEFAULT_SOURCES, posts: false }, true);
    expect(off.asked.filter((url) => url.includes('/v2/search'))).toEqual([]);
    expect(off.asked.some((url) => url.startsWith('https://api.firecrawl.dev/'))).toBe(true);
    expect(off.result.steps.slice(0, 2).map((step) => [step.id, step.state, step.skipReason])).toEqual([
      ['posts', 'skipped', 'switched-off'],
      ['freshness', 'skipped', 'switched-off'],
    ]);
  });

  it('the cap and "any source on" still count only what will run', () => {
    expect(huntSources(emptyData().settings, false)).toEqual({ funding: false, community: true, posts: false });
    expect(anySourceOn({ sources: { community: false, funding: true, posts: true }, fundingRegions: DEFAULT_REGIONS }, false)).toBe(false);
  });

  it('is what state.tsx passes: the switches themselves, not huntSources', async () => {
    const { readFileSync } = await import('node:fs');
    const code = readFileSync(new URL('./state.tsx', import.meta.url), 'utf8');
    expect(code).toContain('sources: { ...latest.current.settings.sources },');
    expect(code).not.toMatch(/sources: huntSources\(/);
  });

  it("is what the cap's callers pass: the stages that will run, fresh posts included", async () => {
    const { readFileSync } = await import('node:fs');
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(read('./state.tsx')).toContain('capState(latest.current, provider, today, huntListings(settings, Boolean(readerKeyValue)), running.posts)');
    expect(read('./screens/Today.tsx')).toContain('capState(data, provider, today, huntListings(data.settings, readerKey), running.posts)');
    expect(read('./run-on-open.ts')).toContain('capState(data, provider, today, huntListings(settings, readerKey), running.posts)');
    // Every caller reads the listings from the one helper, never from the regions alone.
    for (const path of ['./state.tsx', './screens/Today.tsx', './run-on-open.ts']) expect(read(path)).not.toMatch(/capState\([^)]*fundingListings\(/);
  });
});
