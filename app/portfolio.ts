// A portfolio page for the profile (FR-3.1, FRD D28): which addresses are read,
// what a read can come back as, and the sentence for each ending. Nothing here
// sends anything: the Profile screen asks first (FR-3.7), then state.tsx reads
// the page through Firecrawl and the draft goes to the provider.

import type { KeyProblem } from '@/core/providers';
import type { PageDocument } from '@/core/page-text';
import { isLinkedInHost } from '@/core/post-url';
import { webAddress } from '@/core/web-address';
import { strings } from './strings';

const p = strings.profile.fromCv.page;

export type PortfolioAddress =
  | { kind: 'ok'; url: string }
  /** Not an http or https address with a named host. */
  | { kind: 'not-web' }
  /** LinkedIn or its short links: Firecrawl can't read them (FRD §19 finding 16). */
  | { kind: 'linkedin' }
  /** A path ending in .pdf: a PDF can't be read yet, and Firecrawl would charge one a page. */
  | { kind: 'pdf' };

/** What the user typed, as the address to read, or why it isn't read. No request is made for a refused one. */
export function portfolioAddress(value: string): PortfolioAddress {
  const url = webAddress(value);
  if (!url) return { kind: 'not-web' };
  if (isLinkedInHost(url)) return { kind: 'linkedin' };
  if (/\.pdf$/i.test(new URL(url).pathname)) return { kind: 'pdf' };
  return { kind: 'ok', url };
}

/** How reading the page ended, with the Firecrawl credits it used. */
export type PortfolioRead =
  | { kind: 'ok'; document: PageDocument; credits: number }
  | { kind: 'failed'; credits: number; why?: 'not-a-page' | 'linkedin' }
  | { kind: 'stop'; problem: KeyProblem; credits: number }
  | { kind: 'cancelled'; credits: number }
  /** Nothing was asked of Firecrawl: */
  | { kind: 'locked' }
  | { kind: 'no-key' }
  | { kind: 'no-reader' }
  | { kind: 'cap-reached' }
  /** The code that reads a page didn't load. */
  | { kind: 'not-loaded' };

export interface PageNote {
  tone: 'info' | 'failure';
  lines: string[];
}

/** "Used N Firecrawl credits." whenever a read used any, on every ending. */
export const creditsLine = (credits: number): string[] => (credits > 0 ? [p.creditsUsed(credits)] : []);

/** The note for a read that didn't give a page to send on. */
export function readNote(read: Exclude<PortfolioRead, { kind: 'ok' }>): PageNote {
  const c = strings.profile.fromCv;
  switch (read.kind) {
    case 'locked':
      return { tone: 'failure', lines: [c.locked] };
    case 'no-key':
      return { tone: 'failure', lines: [c.noKey] };
    case 'no-reader':
      return { tone: 'failure', lines: [p.needsReader] };
    case 'cap-reached':
      return { tone: 'failure', lines: [p.capReached] };
    case 'not-loaded':
      return { tone: 'failure', lines: [p.notLoaded] };
    case 'cancelled':
      // Stop may come after Firecrawl took the request, so it may still count it.
      return { tone: 'info', lines: [p.stoppedReading, ...creditsLine(read.credits)] };
    case 'stop':
      return { tone: 'failure', lines: [p.reader[read.problem], ...creditsLine(read.credits)] };
    case 'failed': {
      const why = read.why === 'not-a-page' ? p.notPage : read.why === 'linkedin' ? p.endedOnLinkedIn : p.failed;
      return { tone: 'failure', lines: [why, ...creditsLine(read.credits)] };
    }
  }
}
