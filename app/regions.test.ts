// Funding regions in the app (FR-10.3, FRD D27): what a hunt will read with each region on or off, what the
// cap counts, what the Firecrawl key card and Today say, and what state.tsx hands to core.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_REGIONS, MAX_CONFIRMS, type RegionSwitches } from '@/core/funding-sources';
import { huntEstimate } from '@/core/budget';
import { PROVIDERS } from '@/core/providers';
import { capState } from './cap';
import { emptyData, type AppData } from './data';
import { anySourceOn, DEFAULT_SOURCES, fundingPagesAtMost, huntListings, huntSources, stepsWhenLoadFailed } from './sources';
import { strings } from './strings';

const NONE: RegionSwitches = { worldwide: false, uk: false, france: false };
const settings = (regions: RegionSwitches, funding = true) => ({ ...emptyData().settings, sources: { ...DEFAULT_SOURCES, funding }, fundingRegions: regions });
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('what a hunt will read', () => {
  it('runs funding news only with a key, the switch on and a region on', () => {
    expect(huntSources(settings(DEFAULT_REGIONS), true).funding).toBe(true);
    expect(huntSources(settings({ ...NONE, france: true }), true).funding).toBe(true);
    expect(huntSources(settings(NONE), true)).toEqual({ funding: false, community: true, posts: true });
    expect(huntSources(settings(DEFAULT_REGIONS), false).funding).toBe(false);
    expect(huntSources(settings(DEFAULT_REGIONS, false), true).funding).toBe(false);
  });

  it('counts no source on when funding has no region and the rest are off', () => {
    const only = (regions: RegionSwitches) => ({ sources: { community: false, funding: true, posts: false }, fundingRegions: regions });
    expect(anySourceOn(only(NONE), true)).toBe(false);
    expect(anySourceOn(only(DEFAULT_REGIONS), true)).toBe(true);
  });

  it('counts the listings that will be read, none when funding will not run', () => {
    expect(huntListings(settings(DEFAULT_REGIONS), true)).toBe(4);
    expect(huntListings(settings({ ...NONE, worldwide: true }), true)).toBe(2);
    expect(huntListings(settings({ ...NONE, uk: true }), true)).toBe(1);
    expect(huntListings(settings(NONE), true)).toBe(0);
    expect(huntListings(settings(DEFAULT_REGIONS), false)).toBe(0);
    expect(huntListings(settings(DEFAULT_REGIONS, false), true)).toBe(0);
  });
});

describe("the cap's estimate", () => {
  it('grows with each listing on, and drops funding with no region', () => {
    const model = PROVIDERS.gemini.model;
    const data = (regions: RegionSwitches): AppData => ({ ...emptyData(), settings: settings(regions) });
    const estimate = (regions: RegionSwitches) => {
      const state = capState(data(regions), 'gemini', '2026-12-06', huntListings(data(regions).settings, true), false);
      return state.kind === 'ok' ? state.estimate : null;
    };
    expect(estimate(DEFAULT_REGIONS)).toBeCloseTo(huntEstimate(model, 4) ?? 0);
    expect(estimate({ ...DEFAULT_REGIONS, france: false })).toBeCloseTo(huntEstimate(model, 3) ?? 0);
    expect(estimate(NONE)).toBeCloseTo(huntEstimate(model, 0) ?? 0);
    expect(estimate(DEFAULT_REGIONS) ?? 0).toBeGreaterThan(estimate({ ...DEFAULT_REGIONS, france: false }) ?? 0);
  });
});

describe('the Firecrawl key card', () => {
  it('counts the pages of the regions on, and none while funding is off or no region is on', () => {
    expect(fundingPagesAtMost(settings(DEFAULT_REGIONS))).toBe(4 + MAX_CONFIRMS);
    expect(fundingPagesAtMost(settings({ ...DEFAULT_REGIONS, france: false }))).toBe(3 + MAX_CONFIRMS);
    expect(fundingPagesAtMost(settings(NONE))).toBe(0);
    expect(fundingPagesAtMost(settings(DEFAULT_REGIONS, false))).toBe(0);
  });

  it('says the pages, or that none are read', () => {
    expect(strings.settings.reader.credits(6, 10)).toContain('reads up to 10 pages for funding news');
    expect(strings.settings.reader.credits(6, 0)).toContain('It reads no pages for funding news while funding news is off or no region is on.');
    expect(strings.settings.reader.credits(6, 0)).not.toContain('up to 0');
  });

  it('is what the card shows, from the switches, not from huntSources (it shows before a key is saved)', () => {
    expect(read('./screens/Settings.tsx')).toContain('{t.reader.credits(MAX_POST_SEARCHES, fundingPagesAtMost(data.settings))}');
  });
});

describe('a hunt that could not load', () => {
  const funding = (switches = DEFAULT_SOURCES, readerKey = true, regions = NONE) =>
    stepsWhenLoadFailed(switches, readerKey, regions).find((step) => step.id === 'funding');

  it('says no region is on only after "switched off" and "needs a key", as core does', () => {
    expect(funding()).toMatchObject({ state: 'skipped', skipReason: 'no-region' });
    expect(funding(DEFAULT_SOURCES, false)).toMatchObject({ state: 'skipped', skipReason: 'needs-page-reader' });
    expect(funding({ ...DEFAULT_SOURCES, funding: false })).toMatchObject({ state: 'skipped', skipReason: 'switched-off' });
    expect(funding(DEFAULT_SOURCES, true, DEFAULT_REGIONS)).toMatchObject({ state: 'failed' });
  });
});

describe('what Today says', () => {
  const ready = strings.today.huntReady;
  const all = { posts: true, funding: true, community: true };

  it('says funding news has no region on when it is switched on with a key but will not run', () => {
    expect(ready({ ...all, funding: false }, all, true)).toBe(
      'This hunt reads fresh hiring posts and the Hacker News hiring thread. Funding news: no region is on in Settings.',
    );
    // Not when it is switched off, or when the key is what is missing.
    expect(ready({ ...all, funding: false }, { ...all, funding: false }, true)).not.toContain('region');
    expect(ready({ posts: false, funding: false, community: true }, all, false)).not.toContain('region');
  });

  it('names the region when funding news is the one switch on and has no region, never only "every source is off"', () => {
    const off = strings.today.sourcesOff;
    expect(off(true)).toBe('Funding news has no region on, and the other sources are off. Turn one on in Settings.');
    expect(off(false)).toBe('Every source is off. Turn one on in Settings.');
    // Those settings: Hacker News and fresh posts off, funding news on with a key, no region on.
    const data = { ...settings(NONE), sources: { community: false, funding: true, posts: false } };
    expect(anySourceOn(data, true)).toBe(false);
    const running = huntSources(data, true);
    expect(data.sources.funding && !running.funding).toBe(true);
    // Today asks with the same test as huntReady's.
    expect(read('./screens/Today.tsx')).toContain('t.sourcesOff(readerKey && data.settings.sources.funding && !running.funding)');
  });

  it('has words for the step', () => {
    expect(strings.hunt.skipReasons['no-region']).toBe('No region on');
  });
});

describe('what state.tsx hands to core', () => {
  it('the listings of the regions on, beside the raw switches', () => {
    const code = read('./state.tsx');
    expect(code).toContain('fundingListings: fundingListings(latest.current.settings.fundingRegions),');
    expect(code).toContain('stepsWhenLoadFailed(latest.current.settings.sources, Boolean(readerKeyValue), latest.current.settings.fundingRegions);');
  });
});
