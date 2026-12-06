// Invented search results for the fresh posts stage's tests. Every person,
// company, handle, address and post ID here is made up. The post IDs are built
// to decode to set times before NOW, the way LinkedIn and X put a millisecond
// time in the top bits of an ID (core/post-age.ts). Addresses are on `.example`.
//
// These are the results as Firecrawl's search returns them (address, title,
// preview), and the verdicts a model would give for each one.

import type { SearchHit } from '@/core/firecrawl';
import type { PostVerdict } from '@/core/posts';

export const NOW_MS = Date.parse('2026-12-06T12:00:00Z');
const HOUR = 3_600_000;
const X_EPOCH_MS = 1288834974657n;

/** A LinkedIn activity ID that decodes to `ms`, with `low` in the bits below the time. */
export function linkedinId(ms: number, low = 1234): string {
  return ((BigInt(ms) << 22n) | BigInt(low)).toString();
}

/** An X status ID that decodes to `ms`. */
export function xId(ms: number, low = 4321): string {
  return (((BigInt(ms) - X_EPOCH_MS) << 22n) | BigInt(low)).toString();
}

export const linkedinPost = (slug: string, ms: number, low?: number) =>
  `https://www.linkedin.com/posts/${slug}-activity-${linkedinId(ms, low)}-ab1c`;
export const xPost = (handle: string, ms: number, host = 'x.com') => `https://${host}/${handle}/status/${xId(ms)}`;

export const HITS = {
  /** 3 hours old: a founder's post, with an address in the preview. */
  tidewell: {
    url: linkedinPost('mara-velin-invented_hiring', NOW_MS - 3 * HOUR),
    title: "Mara Velin's Post - Founder at Tidewell",
    description:
      "We're hiring a founding frontend engineer at Tidewell (React, TypeScript). Remote in Europe, €70k to €85k. " +
      'Tidewell builds billing tools for small clinics. Email jobs@tidewell.example to apply.',
  },
  /** 5 hours old on X, also found as a twitter.com address of the same post. */
  brightloom: {
    url: xPost('jossarden_inv', NOW_MS - 5 * HOUR),
    title: 'Joss Arden on X: "we\'re hiring a React engineer at Brightloom" / X',
    description: "we're hiring a React engineer at Brightloom, remote anywhere. DM me if you ship fast.",
  },
  brightloomAgain: {
    url: xPost('jossarden_inv', NOW_MS - 5 * HOUR, 'twitter.com'),
    title: 'Joss Arden on X: "we\'re hiring a React engineer at Brightloom" / X',
    description: "we're hiring a React engineer at Brightloom, remote anywhere. DM me if you ship fast.",
  },
  /** 30 hours old: never sent to the model. */
  stale: {
    url: linkedinPost('old-news-invented', NOW_MS - 30 * HOUR),
    title: "Pell Orrin's Post - CTO at Saltmarsh",
    description: "We're hiring a frontend engineer at Saltmarsh. React and Go.",
  },
  /** A profile, with no post ID: its age can't be checked. */
  profile: {
    url: 'https://www.linkedin.com/in/someone-invented-0000',
    title: 'Someone Invented - Frontend engineer | LinkedIn',
    description: 'Frontend engineer. Open to work.',
  },
  /** An ID that decodes to the future. */
  future: {
    url: linkedinPost('time-traveller-invented', NOW_MS + 48 * HOUR),
    title: "Ivo Quarry's Post - Founder at Larkline",
    description: "We're hiring a React engineer at Larkline.",
  },
  /** The company's name is cut at the end of the preview. */
  cutName: {
    url: linkedinPost('wren-halloway-invented', NOW_MS - 2 * HOUR),
    title: "Wren Halloway's Post",
    description: "Big news! We're hiring a frontend engineer (React) to join the team at Acme Robotics...",
  },
  /** An agency post. */
  agency: {
    url: linkedinPost('talentbridge-invented', NOW_MS - 6 * HOUR),
    title: '#hiring #react | Talentbridge Partners',
    description: 'Our client, a Series B fintech, is hiring a React developer. Talentbridge Partners is a recruitment agency.',
  },
  /** An investor posting about a company they back. */
  investor: {
    url: linkedinPost('dana-fenwick-invented', NOW_MS - 8 * HOUR),
    title: "Dana Fenwick's Post - Partner at Mossgate Ventures",
    description: 'Proud to back Quillmark! Quillmark is hiring a founding React engineer in Lagos. Our portfolio company is growing fast.',
  },
} satisfies Record<string, SearchHit>;

type Verdict = Omit<PostVerdict, 'id'>;

const verdict = (change: Partial<Verdict>): Verdict => ({
  verdict: 'keep',
  reason: 'fits',
  company: '',
  role: '',
  about: '',
  location: '',
  pay: '',
  poster: 'unknown',
  posterEvidence: '',
  evidence: '',
  fit: '',
  hook: '',
  ...change,
});

/** What a model would answer for each result, by its address. */
export const VERDICTS: Record<string, Verdict> = {
  [HITS.tidewell.url]: verdict({
    company: 'Tidewell',
    role: 'founding frontend engineer',
    about: 'Tidewell builds billing tools for small clinics',
    location: 'Remote in Europe',
    pay: '€70k to €85k',
    poster: 'employee',
    posterEvidence: 'Founder at Tidewell',
    evidence: "We're hiring a founding frontend engineer",
    fit: 'A React frontend role, as in the profile.',
    hook: 'Tidewell builds billing tools for small clinics',
  }),
  [HITS.brightloom.url]: verdict({
    company: 'Brightloom',
    role: 'React engineer',
    location: 'remote anywhere',
    evidence: "we're hiring a React engineer at Brightloom",
    fit: 'React engineer, matching the React skill.',
  }),
  [HITS.stale.url]: verdict({ company: 'Saltmarsh', evidence: "We're hiring a frontend engineer at Saltmarsh" }),
  [HITS.future.url]: verdict({ company: 'Larkline', evidence: "We're hiring a React engineer at Larkline." }),
  [HITS.cutName.url]: verdict({ company: 'Acme Robotics', evidence: "We're hiring a frontend engineer (React)", fit: 'React frontend.' }),
  [HITS.agency.url]: verdict({ verdict: 'drop', reason: 'recruiter', company: 'Talentbridge Partners', evidence: 'Talentbridge Partners is a recruitment agency' }),
  [HITS.investor.url]: verdict({
    company: 'Quillmark',
    role: 'founding React engineer',
    location: 'Lagos',
    poster: 'investor',
    posterEvidence: 'Proud to back Quillmark!',
    evidence: 'Quillmark is hiring a founding React engineer',
    fit: 'A founding React role.',
  }),
};
