// What the funding stage reads (FR-4.6), apart from the stage itself, so the
// Settings screen can say what a hunt costs in Firecrawl credits without
// loading the hunt.

/**
 * Listing pages, not feeds (FRD §19 finding 6). TechCrunch's "seed funding" tag
 * is left out because it stopped in March 2026 (finding 7). finsmes.com replaced
 * tech.eu, whose items and articles never printed a stage, and finsmes.com's UK
 * page replaced TechCrunch's venture page, which gave a round now and then at
 * best (finding 12). Both finsmes.com pages are counted under one host.
 */
export const FUNDING_LISTINGS = ['https://www.thesaasnews.com/', 'https://www.finsmes.com/', 'https://www.finsmes.com/category/uk'];

/** At most this many rounds get their second read per hunt: 1 page read and 1 model call each. */
export const MAX_CONFIRMS = 6;

/** The most pages one hunt reads through Firecrawl, at 1 credit each. */
export const MAX_FUNDING_PAGES = FUNDING_LISTINGS.length + MAX_CONFIRMS;
