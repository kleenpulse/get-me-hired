// Delete a person on a fresh posts lead (FR-9.5, FRD D26). A LinkedIn post's address holds the poster's name
// as a slug, and Delete a person leaves addresses as they are: the dialog says so, and these tests pin the
// limit. Every person, company, handle and post ID here is invented.

import { describe, expect, it } from 'vitest';
import { applyBlockList, personEntry } from '@/core/block';
import type { HuntStep } from '@/core/hunt';
import type { Lead, Person } from '@/core/lead';
import { leadKey } from '@/core/lead-key';
import { DEFAULT_CADENCE } from '@/core/lifecycle';
import { emptyData, type AppData, type RunRecord } from './data';
import { deleteStays } from './delete-dialog';
import { deletePerson, reportsStillNaming } from './erase';
import { writeRunReport } from './run-report';
import { strings } from './strings';

const d = strings.lead.deleteDialog;
const POST = 'https://www.linkedin.com/posts/ada-okoro-invented_hiring-activity-7535281884364801234-ab1c';
const X_POST = 'https://x.com/ada_invented/status/1997000000000000001';
const HN = 'https://news.ycombinator.com/item?id=90000101';

function poster(name: string, url: string): Person {
  return {
    name,
    role: 'Posted on LinkedIn',
    contacts: [
      { method: 'email', value: 'ada@tidewell.example', label: 'published', evidence: url },
      { method: 'dm', value: url },
    ],
    emailedOn: [],
    followupsSent: [],
  };
}

function postLead(url: string, people: Person[], kind: 'post' | 'community' | 'funding' = 'post'): Lead {
  return {
    key: leadKey(url, 'Tidewell'),
    foundOn: '2026-12-06',
    type: kind === 'funding' ? 'funding' : 'post',
    company: 'Tidewell',
    companyUrl: '',
    about: 'Builds tide charts.',
    role: 'Founding engineer',
    fit: 'They want React.',
    postedAt: '2026-12-06T09:00:00.000Z',
    postedAtApprox: false,
    likes: 'unknown',
    round: '',
    location: 'Lagos',
    people,
    hooks: [{ text: 'Just shipped tide alerts', url }],
    sources: [{ kind, url, seen: '2026-12-06', ...(kind === 'post' ? { readFrom: 'search-preview' as const } : {}) }],
    signals: ['pay-unknown'],
    tier: 'A',
    status: 'new',
    statusHistory: [{ status: 'new', at: '2026-12-06T09:00:00.000Z' }],
    snoozeUntil: null,
    attention: null,
    notes: '',
    sample: false,
  };
}

const STEPS: HuntStep[] = [{ id: 'posts', state: 'done', count: 1 }];
const report = (lead: Lead) =>
  writeRunReport({ date: '2026-12-06', status: 'completed', sample: false, provider: 'gemini', kept: [lead], dropped: [], steps: STEPS, failedSources: [], unread: 0, usage: null, leads: [lead], cadence: DEFAULT_CADENCE });
const run = (text: string, at = '2026-12-06T10:00:00.000Z', reportName = '2026-12-06.md'): RunRecord => ({
  at,
  date: at.slice(0, 10),
  status: 'completed',
  kept: 1,
  dropped: [],
  sample: false,
  report: text,
  reportName,
});
const withData = (lead: Lead, runs: RunRecord[]): AppData => ({ ...emptyData(), leads: [lead], runs });

describe('the Delete a person dialog on a post lead', () => {
  it('says the link stays and may hold the poster’s name, right after the notes line, when it names an account', () => {
    const [first, ...rest] = d.stays;
    for (const url of [POST, X_POST]) {
      expect(deleteStays({}, false, postLead(url, [poster('Ada Okoro', url)]))).toEqual([first, d.postLink, ...rest]);
    }
    expect(d.postLink).toBe('The link to the post is kept on this lead and in your saved reports, so you can still open it. The link may hold the poster’s name.');
  });

  it('says it for a stand-in poster too, who has no name to match', () => {
    expect(deleteStays({}, false, postLead(POST, [poster('LinkedIn poster', POST)]))).toContain(d.postLink);
  });

  it('says nothing about a link for a Hacker News or funding lead, or a post address that names no account', () => {
    expect(deleteStays({}, false, postLead(HN, [poster('Ada Okoro', HN)], 'community'))).not.toContain(d.postLink);
    expect(deleteStays({}, false, postLead('https://news.example/tidewell-raises-seed', [], 'funding'))).not.toContain(d.postLink);
    expect(deleteStays({}, false, postLead('https://x.com/i/status/1997000000000000001', []))).not.toContain(d.postLink);
    expect(deleteStays({}, false, postLead('https://www.linkedin.com/feed/update/urn:li:activity:7535281884364801234/', []))).not.toContain(d.postLink);
    expect(deleteStays({}, false)).not.toContain(d.postLink);
  });

  it('reads a hook’s address too', () => {
    const lead = { ...postLead(HN, [], 'community'), hooks: [{ text: 'A post', url: POST }] };
    expect(deleteStays({}, false, lead)).toContain(d.postLink);
  });
});

describe('Delete a person leaves a post lead’s addresses as they are (the stated limit, FRD D26)', () => {
  it('takes the person out, and keeps the source link, the hook’s link and the key, slug and all', () => {
    const lead = postLead(POST, [poster('Ada Okoro', POST)]);
    const after = deletePerson(withData(lead, []), lead.key, 0, 'Ada Okoro');
    const kept = after?.leads[0];
    expect(kept?.people).toEqual([]);
    expect(kept?.sources).toEqual(lead.sources);
    expect(kept?.hooks.map((hook) => hook.url)).toEqual([POST]);
    expect(kept?.key).toBe(lead.key);
    expect(kept?.key).toContain('ada-okoro-invented');
  });

  it('lists no saved report whose only trace of the person is the slug in a link line', () => {
    const lead = postLead(POST, [poster('Ada Okoro', POST)]);
    const text = report(lead);
    expect(text).toContain(`- Post: ${POST}`);
    expect(text).toContain('Ada Okoro');
    // The app wrote every line naming her, so the scrub takes them out; the slug in the link is not her name.
    expect(reportsStillNaming(withData(lead, [run(text)]), lead.key, 0, 'Ada Okoro')).toEqual([]);
  });

  it('still lists a report that names the person in its own words', () => {
    const lead = postLead(POST, [poster('Ada Okoro', POST)]);
    const skill = '# Hunt: 2026-12-06\n\n- Tidewell: write to Ada Okoro, who posted the role.\n';
    expect(reportsStillNaming(withData(lead, [run(skill)]), lead.key, 0, 'Ada Okoro').map((shown) => shown.reportName)).toEqual(['2026-12-06.md']);
  });
});

describe("Don't contact on a stand-in poster (a stated limit, FRD D26)", () => {
  it('blocks the stand-in name at that company, so every later post lead there loses its poster, a different person each time', () => {
    const first = postLead(POST, [poster('LinkedIn poster', POST)]);
    const entry = personEntry('LinkedIn poster', first, '2026-12-06');
    expect(entry).toEqual({ kind: 'person', value: 'linkedin poster', at: 'tidewell', addedOn: '2026-12-06' });
    const later = postLead('https://www.linkedin.com/posts/bo-invented_hiring-activity-7535281884364809999-cd2e', [
      poster('LinkedIn poster', 'https://www.linkedin.com/posts/bo-invented_hiring-activity-7535281884364809999-cd2e'),
    ]);
    const kept = applyBlockList(later, [entry!]);
    expect(kept.kind).toBe('keep');
    expect(kept.kind === 'keep' ? kept.lead.people : null).toEqual([]);
    // Another company's stand-in, and an X stand-in at the same company, are untouched.
    const elsewhere = { ...later, company: 'Pinecrest' };
    expect(applyBlockList(elsewhere, [entry!])).toEqual({ kind: 'keep', lead: elsewhere });
    const onX = postLead(X_POST, [poster('X poster', X_POST)]);
    expect(applyBlockList(onX, [entry!])).toEqual({ kind: 'keep', lead: onX });
  });
});
