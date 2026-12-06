// Which portfolio addresses are read, and what each ending says (FR-3.1, FRD D28).

import { describe, expect, it } from 'vitest';
import { isLinkedInHost } from '@/core/post-url';
import { creditsLine, portfolioAddress, readNote } from './portfolio';
import { strings } from './strings';

const p = strings.profile.fromCv.page;

describe('the address to read', () => {
  it('reads a web address, with https when none is typed', () => {
    expect(portfolioAddress(' ada.example/work ')).toEqual({ kind: 'ok', url: 'https://ada.example/work' });
    expect(portfolioAddress('http://ada.example')).toEqual({ kind: 'ok', url: 'http://ada.example/' });
    expect(portfolioAddress('https://ada.example/cv.pdf.html')).toEqual({ kind: 'ok', url: 'https://ada.example/cv.pdf.html' });
  });

  it('refuses what is not a web address', () => {
    for (const value of ['', 'ada', 'ftp://ada.example', 'https://user:pw@ada.example', 'javascript:alert(1)', 'ada example.com']) {
      expect(portfolioAddress(value)).toEqual({ kind: 'not-web' });
    }
  });

  it('refuses LinkedIn and its short links, and nothing named like them', () => {
    for (const value of ['linkedin.com/in/someone', 'https://www.linkedin.com/in/someone', 'https://uk.linkedin.com/in/x', 'lnkd.in/abc', 'https://www.lnkd.in/abc']) {
      expect(portfolioAddress(value)).toEqual({ kind: 'linkedin' });
    }
    expect(isLinkedInHost('https://linkedin.com.evil.example/in/x')).toBe(false);
    expect(isLinkedInHost('https://notlinkedin.com/')).toBe(false);
    expect(portfolioAddress('https://linkedin.com./in/x')).toEqual({ kind: 'linkedin' });
    expect(portfolioAddress('https://www.lnkd.in./abc')).toEqual({ kind: 'linkedin' });
    expect(portfolioAddress('https://ada.example/linkedin.com')).toEqual({ kind: 'ok', url: 'https://ada.example/linkedin.com' });
  });

  it('refuses an address whose path ends in .pdf, whatever its case, query or fragment', () => {
    for (const value of ['ada.example/cv.pdf', 'https://ada.example/CV.PDF?v=2', 'https://ada.example/files/cv.pdf#page=2']) {
      expect(portfolioAddress(value)).toEqual({ kind: 'pdf' });
    }
  });
});

describe('what each ending of a read says', () => {
  it('says the credits used on every ending that used any', () => {
    expect(creditsLine(0)).toEqual([]);
    expect(creditsLine(1)).toEqual(['Used 1 Firecrawl credit.']);
    expect(creditsLine(3)).toEqual(['Used 3 Firecrawl credits.']);
  });

  it('says why a read failed, and the credits it still used', () => {
    expect(readNote({ kind: 'failed', credits: 1 })).toEqual({ tone: 'failure', lines: [p.failed, 'Used 1 Firecrawl credit.'] });
    expect(readNote({ kind: 'failed', credits: 1, why: 'not-a-page' }).lines).toEqual([p.notPage, 'Used 1 Firecrawl credit.']);
    expect(readNote({ kind: 'failed', credits: 1, why: 'linkedin' }).lines).toEqual([p.endedOnLinkedIn, 'Used 1 Firecrawl credit.']);
    expect(readNote({ kind: 'failed', credits: 0 }).lines).toEqual([p.failed]);
    expect(readNote({ kind: 'stop', problem: 'no-credit', credits: 0 }).lines).toEqual([p.reader['no-credit']]);
  });

  it('says a stopped read may still be counted', () => {
    expect(readNote({ kind: 'cancelled', credits: 0 })).toEqual({ tone: 'info', lines: [p.stoppedReading] });
  });

  it('names what is missing when nothing was asked of Firecrawl', () => {
    expect(readNote({ kind: 'no-reader' }).lines).toEqual([p.needsReader]);
    expect(readNote({ kind: 'cap-reached' }).lines).toEqual([p.capReached]);
    expect(readNote({ kind: 'not-loaded' })).toEqual({ tone: 'failure', lines: [p.notLoaded] });
    expect(readNote({ kind: 'locked' }).lines).toEqual([strings.profile.fromCv.locked]);
    expect(readNote({ kind: 'no-key' }).lines).toEqual([strings.profile.fromCv.noKey]);
  });
});
