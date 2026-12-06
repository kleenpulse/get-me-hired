// What the funding stage reads (FR-4.6), apart from the stage itself, so the
// Settings screen can say what a hunt costs in Firecrawl credits without
// loading the hunt.

/**
 * The regions a user can switch on or off for funding news (FR-10.3, FRD D27), in the order their
 * listings are read. A listing page names a place, not every round from it: with Worldwide on, a UK
 * or French round on finsmes.com's front page is still read there, whatever the UK or France switch says.
 */
export type FundingRegion = 'worldwide' | 'uk' | 'france';

export const REGION_ORDER: readonly FundingRegion[] = ['worldwide', 'uk', 'france'];

/**
 * Listing pages, not feeds (FRD §19 finding 6). TechCrunch's "seed funding" tag
 * is left out because it stopped in March 2026 (finding 7). finsmes.com replaced
 * tech.eu, whose items and articles never printed a stage, and finsmes.com's UK
 * page replaced TechCrunch's venture page, which gave a round now and then at
 * best (finding 12). France's page is the best EU country page that prints the
 * stage (finding 12, the EU table). Every finsmes.com page is counted under one host.
 */
export const FUNDING_REGIONS: Readonly<Record<FundingRegion, readonly string[]>> = {
  worldwide: ['https://www.thesaasnews.com/', 'https://www.finsmes.com/'],
  uk: ['https://www.finsmes.com/category/uk'],
  france: ['https://www.finsmes.com/category/france'],
};

export type RegionSwitches = Record<FundingRegion, boolean>;

/** Every region on (the owner's choice, 2026-12-06). */
export const DEFAULT_REGIONS: RegionSwitches = { worldwide: true, uk: true, france: true };

/** The listing pages of the regions switched on, in REGION_ORDER. */
export function fundingListings(regions: RegionSwitches): string[] {
  return REGION_ORDER.filter((region) => regions[region]).flatMap((region) => FUNDING_REGIONS[region]);
}

/** Every listing page, as read with the default regions. */
export const FUNDING_LISTINGS: readonly string[] = fundingListings(DEFAULT_REGIONS);

/** True when no region is switched on, so the funding stage would read nothing. */
export function noRegionOn(regions: RegionSwitches): boolean {
  return !REGION_ORDER.some((region) => regions[region]);
}

/** True when any region differs from its default. */
export function regionsChanged(regions: RegionSwitches): boolean {
  return REGION_ORDER.some((region) => regions[region] !== DEFAULT_REGIONS[region]);
}

/**
 * Saved or filed region switches: only an object whose every region it names is a real true or false,
 * all or nothing (as `readSources`). A region it doesn't name comes in at its default, so a region added
 * later starts on for data saved before it. Anything else is `null`, and the caller keeps what it has.
 */
export function readRegions(value: unknown): RegionSwitches | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const switches = value as Partial<Record<FundingRegion, unknown>>;
  if (REGION_ORDER.some((region) => switches[region] !== undefined && typeof switches[region] !== 'boolean')) return null;
  return {
    worldwide: (switches.worldwide as boolean | undefined) ?? DEFAULT_REGIONS.worldwide,
    uk: (switches.uk as boolean | undefined) ?? DEFAULT_REGIONS.uk,
    france: (switches.france as boolean | undefined) ?? DEFAULT_REGIONS.france,
  };
}

/** At most this many rounds get their second read per hunt: 1 page read and 1 model call each. */
export const MAX_CONFIRMS = 6;

/** The most pages one hunt reads through Firecrawl for these listings, at 1 credit each: none with no listing. */
export function maxFundingPages(listings: number): number {
  return listings === 0 ? 0 : listings + MAX_CONFIRMS;
}
