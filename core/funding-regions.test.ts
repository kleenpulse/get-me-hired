// Funding regions (FR-10.3, FRD D27): which listings a hunt reads, the order of second reads across listings,
// and why the funding step is skipped. Every listing and round here is invented or a listing address only.

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REGIONS,
  FUNDING_LISTINGS,
  FUNDING_REGIONS,
  fundingListings,
  MAX_CONFIRMS,
  maxFundingPages,
  noRegionOn,
  readRegions,
  regionsChanged,
  REGION_ORDER,
} from './funding-sources';
import { secondReadOrder, type RoundStage } from './funding';
import { fundingSkipReason } from './real-hunt';

describe('regions', () => {
  it('are all on by default and read every listing, France included (the owner, 2026-12-06)', () => {
    expect(DEFAULT_REGIONS).toEqual({ worldwide: true, uk: true, france: true });
    expect(FUNDING_LISTINGS).toEqual([
      'https://www.thesaasnews.com/',
      'https://www.finsmes.com/',
      'https://www.finsmes.com/category/uk',
      'https://www.finsmes.com/category/france',
    ]);
    expect(maxFundingPages(FUNDING_LISTINGS.length)).toBe(10);
  });

  it('give the listings of the regions on, in the order read', () => {
    expect(fundingListings({ worldwide: false, uk: true, france: true })).toEqual([...FUNDING_REGIONS.uk, ...FUNDING_REGIONS.france]);
    expect(fundingListings({ worldwide: true, uk: false, france: false })).toEqual(FUNDING_REGIONS.worldwide);
    expect(fundingListings({ worldwide: false, uk: false, france: true })).toEqual(['https://www.finsmes.com/category/france']);
    expect(fundingListings({ worldwide: false, uk: false, france: false })).toEqual([]);
    expect(REGION_ORDER).toEqual(['worldwide', 'uk', 'france']);
  });

  it('count pages only for a listing read: none with no region on', () => {
    expect(maxFundingPages(0)).toBe(0);
    expect(maxFundingPages(1)).toBe(1 + MAX_CONFIRMS);
    expect(maxFundingPages(3)).toBe(9);
  });

  it('say when none is on, and when any differs from its default', () => {
    expect(noRegionOn({ worldwide: false, uk: false, france: false })).toBe(true);
    expect(noRegionOn({ worldwide: false, uk: false, france: true })).toBe(false);
    expect(regionsChanged(DEFAULT_REGIONS)).toBe(false);
    for (const region of REGION_ORDER) expect(regionsChanged({ ...DEFAULT_REGIONS, [region]: false }), region).toBe(true);
  });

  it('are read all or nothing: only real true or false, a missing region at its default', () => {
    expect(readRegions({ worldwide: false, uk: true, france: false })).toEqual({ worldwide: false, uk: true, france: false });
    expect(readRegions({})).toEqual(DEFAULT_REGIONS);
    expect(readRegions({ uk: false })).toEqual({ worldwide: true, uk: false, france: true });
    // Fields it doesn't know are not read, and don't spoil the rest.
    expect(readRegions({ uk: false, mars: 'x' })).toEqual({ worldwide: true, uk: false, france: true });
    for (const odd of [{ uk: false, france: 'x' }, { worldwide: 1 }, { uk: null }, 'uk', ['uk'], null, undefined, 3]) {
      expect(readRegions(odd), JSON.stringify(odd)).toBeNull();
    }
  });
});

describe('the order of second reads (secondReadOrder)', () => {
  type C = { date: string; stage: RoundStage; listing: number; id: string };
  const c = (id: string, listing: number, date: string, stage: RoundStage = 'seed'): C => ({ id, listing, date, stage });

  it("gives an older listing's round its turn before a newer listing's second round", () => {
    // The UK page (1) has six rounds newer than France's (2): France still gets the second read.
    const uk = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, index) => c(`uk-${id}`, 1, `2026-12-0${6 - (index % 5)}`));
    const order = secondReadOrder([...uk, c('fr-old', 2, '2026-11-25')]).map((one) => one.id);
    expect(order.slice(0, MAX_CONFIRMS)).toContain('fr-old');
    expect(order[0]).toBe('uk-a');
    expect(order[1]).toBe('fr-old');
  });

  it('keeps every round the listing names a stage for before any it names none for, whatever the turn', () => {
    const order = secondReadOrder([c('none-new', 0, '2026-12-06', 'unknown'), c('seed-1', 1, '2026-12-01'), c('seed-2', 1, '2026-11-30'), c('pre', 2, '2026-11-29', 'pre-seed')]);
    expect(order.map((one) => one.id)).toEqual(['seed-1', 'pre', 'seed-2', 'none-new']);
  });

  it('breaks ties by the date, then by the order the listings were read', () => {
    const order = secondReadOrder([c('two', 2, '2026-12-01'), c('zero', 0, '2026-12-01'), c('one-new', 1, '2026-12-03')]);
    expect(order.map((one) => one.id)).toEqual(['one-new', 'zero', 'two']);
  });

  it('for any rounds, the first reads of a tier come from different listings, as many as have a round there', () => {
    let seed = 20261206;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let run = 0; run < 500; run += 1) {
      const count = 1 + Math.floor(random() * 14);
      const rounds = Array.from({ length: count }, (_, index) =>
        c(`r${index}`, Math.floor(random() * 4), `2026-11-${String(10 + Math.floor(random() * 20)).padStart(2, '0')}`, random() < 0.3 ? 'unknown' : 'seed'),
      );
      const order = secondReadOrder([...rounds]);
      expect(order).toHaveLength(count);
      for (const unknown of [false, true]) {
        const tier = order.filter((one) => (one.stage === 'unknown') === unknown);
        const listings = new Set(tier.map((one) => one.listing)).size;
        const first = tier.slice(0, listings).map((one) => one.listing);
        expect(new Set(first).size, JSON.stringify(rounds)).toBe(first.length);
      }
      // The tier with a stage always comes first.
      const firstUnknown = order.findIndex((one) => one.stage === 'unknown');
      if (firstUnknown >= 0) expect(order.slice(firstUnknown).every((one) => one.stage === 'unknown')).toBe(true);
    }
  });
});

describe('why the funding step is skipped (fundingSkipReason)', () => {
  const reader = { key: 'fc-test-key-not-real-0000' };

  it('runs with a key and a listing, and when the listings are left to the default', () => {
    expect(fundingSkipReason({ pageReader: reader, fundingListings: FUNDING_LISTINGS })).toBeNull();
    expect(fundingSkipReason({ pageReader: reader })).toBeNull();
  });

  it('says switched off, then no Firecrawl key, then no region, in that order', () => {
    expect(fundingSkipReason({ sources: { funding: false }, fundingListings: [] })).toBe('switched-off');
    expect(fundingSkipReason({ sources: { funding: false }, pageReader: reader, fundingListings: [] })).toBe('switched-off');
    expect(fundingSkipReason({ fundingListings: [] })).toBe('needs-page-reader');
    expect(fundingSkipReason({ pageReader: reader, fundingListings: [] })).toBe('no-region');
  });
});
