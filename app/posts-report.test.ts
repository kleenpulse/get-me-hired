// What the run report, the hunt's message and Today say about fresh posts (FR-8.1, FRD D26). Every person,
// company, handle and post ID here is invented.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dropSource, type HuntResult, type HuntStep } from '@/core/hunt';
import type { Lead } from '@/core/lead';
import { leadKey } from '@/core/lead-key';
import { DEFAULT_CADENCE } from '@/core/lifecycle';
import { emptyData } from './data';
import { addFound } from './found';
import { readerProblemLines, writeRunReport, type ReportInput } from './run-report';
import { strings } from './strings';

const POST = 'https://www.linkedin.com/posts/ada-okoro-invented_hiring-activity-7535281884364801234-ab1c';
const HN = 'https://news.ycombinator.com/item?id=90000101';
const NOW = new Date('2026-12-06T12:00:00Z');

function lead(url: string, kind: 'post' | 'community', extra: Partial<Lead> = {}): Lead {
  return {
    key: leadKey(url, 'Tidewell'),
    foundOn: '2026-12-06',
    type: 'post',
    company: 'Tidewell',
    companyUrl: '',
    about: '',
    role: 'Founding engineer',
    fit: 'They want React.',
    postedAt: '2026-12-06T09:00:00.000Z',
    postedAtApprox: false,
    likes: 'unknown',
    round: '',
    location: '',
    people: [],
    hooks: [],
    sources: [{ kind, url, seen: '2026-12-06', ...(kind === 'post' ? { readFrom: 'search-preview' as const } : {}) }],
    signals: [],
    tier: 'B',
    status: 'new',
    statusHistory: [{ status: 'new', at: '2026-12-06T09:00:00.000Z' }],
    snoozeUntil: null,
    attention: null,
    notes: '',
    sample: false,
    ...extra,
  };
}

const STEPS: HuntStep[] = [
  { id: 'posts', state: 'done', count: 12 },
  { id: 'freshness', state: 'done', count: 4 },
  { id: 'funding', state: 'skipped', count: null, skipReason: 'switched-off' },
  { id: 'community', state: 'skipped', count: null, skipReason: 'switched-off' },
  { id: 'contacts', state: 'done', count: 0 },
];
const INPUT: ReportInput = {
  date: '2026-12-06',
  status: 'completed',
  sample: false,
  provider: 'gemini',
  kept: [lead(POST, 'post')],
  dropped: [],
  steps: STEPS,
  failedSources: [],
  unread: 0,
  usage: null,
  leads: [],
  cadence: DEFAULT_CADENCE,
};
const sectionOf = (report: string, heading: string) => report.split(`${heading}\n\n`)[1]?.split('\n\n')[0]?.split('\n') ?? [];

describe('a kept post in the run report', () => {
  it('says it was read from the search preview, under its post line', () => {
    const report = writeRunReport(INPUT);
    expect(sectionOf(report, '## Fresh posts')).toEqual([
      '### Tidewell: Founding engineer',
      `- Post: ${POST}`,
      "- Read from the search result's preview. The post itself wasn't opened.",
      '- Fit: They want React.',
      '- Contact: nobody found yet.',
    ]);
  });

  it('says nothing of a preview for a lead without the mark', () => {
    expect(writeRunReport({ ...INPUT, kept: [lead(POST, 'post', { sources: [{ kind: 'post', url: POST, seen: '2026-12-06' }] })] })).not.toContain('preview');
  });
});

describe('a dropped post in the run report', () => {
  it('keeps no address, and names the company when there is one', () => {
    const report = writeRunReport({
      ...INPUT,
      kept: [],
      dropped: [
        { company: 'Pinecrest', reason: 'stale', sourceUrl: '' },
        { company: '', reason: 'unverifiable', sourceUrl: '' },
        { company: 'Quillstack', reason: 'recruiter', sourceUrl: HN },
      ],
    });
    expect(sectionOf(report, '## Dropped, and why')).toEqual([
      '- Pinecrest: Too old.',
      '- A post that named no company: Could not be confirmed.',
      `- Quillstack: Posted by a recruiter. ${HN}`,
    ]);
    expect(report).not.toContain('ada-okoro');
  });
});

describe('dropSource', () => {
  it('keeps no address for a post, and keeps it for a Hacker News opening (a `post` lead with a community source)', () => {
    expect(dropSource(lead(POST, 'post'))).toBe('');
    expect(dropSource(lead(HN, 'community'))).toBe(HN);
    expect(dropSource({ sources: [{ kind: 'funding', url: 'https://news.example/a', seen: '' }], sample: false })).toBe('https://news.example/a');
    expect(dropSource({ sources: [], sample: false })).toBe('');
  });

  it('keeps a sample lead’s invented address', () => {
    expect(dropSource(lead(POST, 'post', { sample: true }))).toBe(POST);
  });

  it('is what addFound uses when a post turns out blocked or already saved', () => {
    const found = lead(POST, 'post');
    const result: HuntResult = { status: 'completed', leads: [found], dropped: [], steps: STEPS };
    const known = addFound({ ...emptyData(), leads: [found] }, result, NOW, false, 'gemini');
    expect(known.runs.at(-1)?.dropped).toEqual([{ company: 'Tidewell', reason: 'duplicate', sourceUrl: '' }]);
    const hn = lead(HN, 'community');
    const again = addFound({ ...emptyData(), leads: [hn] }, { ...result, leads: [hn] }, NOW, false, 'gemini');
    expect(again.runs.at(-1)?.dropped).toEqual([{ company: 'Tidewell', reason: 'duplicate', sourceUrl: HN }]);
  });
});

describe("the stage's own lines in the run report", () => {
  it('counts the search results left out under Not searched, causes in a fixed order', () => {
    const report = writeRunReport({
      ...INPUT,
      postSkips: [
        { reason: 'listed-twice', count: 1 },
        { reason: 'stale', count: 3 },
        { reason: 'no-post-id', count: 1 },
        { reason: 'bad-post-id', count: 2 },
      ],
    });
    expect(sectionOf(report, '## Not searched')).toContain(
      '- Fresh posts: 7 search results left out: 3 older than a day, 1 no post ID in the link, 2 a post ID with an impossible date, 1 listed twice.',
    );
    expect(writeRunReport(INPUT)).not.toContain('search results left out');
    expect(writeRunReport({ ...INPUT, postSkips: [{ reason: 'stale', count: 1 }] })).toContain('- Fresh posts: 1 search result left out: 1 older than a day.');
  });

  it('lists each search that found nothing under a day old as a dry query, on one line', () => {
    const report = writeRunReport({
      ...INPUT,
      postSearches: [
        { query: 'site:linkedin.com/posts "we\'re hiring" "Frontend\nengineer"', hits: 4, fresh: 0 },
        { query: 'site:x.com "hiring" "React"', hits: 10, fresh: 3 },
        { query: 'site:x.com "we\'re hiring" "Frontend engineer"', hits: 1, fresh: 0 },
      ],
    });
    expect(sectionOf(report, '## Dry queries')).toEqual([
      '- Fresh posts search “site:linkedin.com/posts "we\'re hiring" "Frontend engineer"”: 4 results, none under a day old.',
      '- Fresh posts search “site:x.com "we\'re hiring" "Frontend engineer"”: 1 result, none under a day old.',
    ]);
  });
});

describe('when Firecrawl stopped early', () => {
  it('gives one sentence per problem, naming the stages that met it, in the order met', () => {
    expect(readerProblemLines([])).toEqual([]);
    expect(
      readerProblemLines([
        { step: 'posts', problem: 'no-credit' },
        { step: 'funding', problem: 'no-credit' },
      ]),
    ).toEqual(['Fresh posts and funding news stopped early: your Firecrawl plan is out of credits.']);
    expect(
      readerProblemLines([
        { step: 'funding', problem: 'no-connection' },
        { step: 'posts', problem: 'rate-limited' },
      ]),
    ).toEqual([
      'Funding news stopped early: we couldn’t reach Firecrawl. Check your internet connection.',
      'Fresh posts stopped early: Firecrawl asked us to slow down. Try again in a few minutes.',
    ]);
  });

  it('is said in the hunt’s message too', () => {
    const code = readFileSync(new URL('./state.tsx', import.meta.url), 'utf8');
    expect(code).toContain('...readerProblemLines(result.readerProblems ?? []),');
  });
});

describe('what Today says a hunt will read', () => {
  const ready = strings.today.huntReady;
  const all = { posts: true, funding: true, community: true };

  it('names every source that will run', () => {
    expect(ready(all, all, true)).toBe('This hunt reads fresh hiring posts, funding news and the Hacker News hiring thread.');
  });

  it('says which are off, and which need a Firecrawl key', () => {
    expect(ready({ posts: false, funding: false, community: true }, all, false)).toBe(
      'This hunt reads the Hacker News hiring thread. To read fresh hiring posts and funding news, add a Firecrawl key in Settings.',
    );
    expect(ready({ posts: true, funding: false, community: false }, { posts: true, funding: false, community: false }, true)).toBe(
      'This hunt reads fresh hiring posts. Turned off in Settings: funding news and the Hacker News hiring thread.',
    );
    expect(ready({ posts: false, funding: false, community: true }, { posts: false, funding: true, community: true }, false)).toBe(
      'This hunt reads the Hacker News hiring thread. Turned off in Settings: fresh hiring posts. To read funding news, add a Firecrawl key in Settings.',
    );
  });

  it('never says fresh posts come later', () => {
    expect(ready(all, all, true)).not.toContain('later');
  });
});

describe('the lead card', () => {
  it('shows the preview line, read from the mark, beside the readBy line', () => {
    const code = readFileSync(new URL('../components/LeadCard.tsx', import.meta.url), 'utf8');
    expect(code).toContain("const previewRead = lead.sources.some((source) => source.readFrom === 'search-preview');");
    expect(code).toContain('{previewRead && <p className="max-w-[68ch] text-ink-2 type-small">{t.previewRead}</p>}');
    expect(strings.lead.previewRead).toBe('Read from a search preview, not the post itself.');
  });
});
