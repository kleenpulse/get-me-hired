// An invented person's bank and a brief builder, for the tests of a CV version drawn and saved
// (app/cv-view.test.ts, app/cv-save.test.ts). Nobody here is real. Newest first the roles are r_now, r_acme, r_old.

import type { Bank, Fact } from '@/core/bank';
import type { Brief, Evidence, Requirement, RequirementKind, Strength } from '@/core/brief';

export const fact = (id: string, parent: string, order: number, extra: Partial<Fact> = {}): Fact => ({
  id,
  parent,
  text: `Did a thing (${id}).`,
  skills: [],
  numbers: [],
  from: { kind: 'self', ref: 'typed in the app' },
  flags: {},
  order,
  ...extra,
});

export const proposalBank = (): Bank => ({
  version: 1,
  person: { name: 'Ada Okoro', email: 'ada@okoro.example', phone: '', place: 'Kenya', timeZone: 'UTC+3', overlap: '', workStatus: '', yearsOfExperience: 6, links: [] },
  headlines: ['Frontend engineer', 'Product engineer'],
  summaries: [{ id: 's_main', text: 'Frontend engineer who ships checkout flows.', factIds: ['f_acme-checkout'] }],
  roles: [
    { id: 'r_acme', employer: 'Acme', title: 'Frontend engineer', start: '2024-09', end: '2025-03', kind: 'employee', stack: [] },
    { id: 'r_old', employer: 'Oldfield', title: 'Web developer', start: '2020-01', end: '2022-06', kind: 'employee', stack: [] },
    { id: 'r_now', employer: 'Self', title: 'Freelance developer', start: '2025-04', end: 'present', kind: 'own', stack: [] },
  ],
  projects: [
    { id: 'p_tide', name: 'Tide Chart', tagline: 'Tide tables for small harbours', date: '2025-06', stack: [] },
    { id: 'p_lint', name: 'Map Lint', tagline: 'A linter for map styles', stack: [] },
  ],
  facts: [
    fact('f_acme-checkout', 'r_acme', 0, { skills: ['Next.js'] }),
    fact('f_acme-forms', 'r_acme', 1, { skills: ['React'] }),
    fact('f_acme-private', 'r_acme', 2, { text: 'A secret thing nobody may print.', skills: ['Kubernetes'], flags: { notForCv: true } }),
    fact('f_old-a', 'r_old', 0),
    fact('f_now-a', 'r_now', 0, { skills: ['TS'] }),
    fact('f_now-counts', 'r_now', 1, { flags: { alwaysShow: true } }),
    fact('f_tide-components', 'p_tide', 0, { skills: ['React'] }),
    fact('f_tide-docs', 'p_tide', 1),
    fact('f_lint-rule', 'p_lint', 0),
  ],
  skills: [
    { name: 'Figma', aliases: [], group: 'tool', factIds: [] },
    { name: 'React', aliases: ['React.js'], group: 'framework', factIds: [] },
    { name: 'Next.js', aliases: [], group: 'framework', factIds: [] },
    { name: 'TypeScript', aliases: ['TS'], group: 'language', factIds: [] },
    { name: 'Kubernetes', aliases: [], group: 'platform', factIds: [] },
  ],
  education: [{ school: 'Lakeside University', field: 'Computer science', degree: 'BSc', start: '2015', end: '2019' }],
  awards: [{ text: 'Hack week first prize', year: '2021' }],
  voice: { avoid: [], maxChars: 0, samples: [] },
});

export type BriefRow = [id: string, kind: RequirementKind, factIds: string[], strength?: Strength | null, extra?: Partial<Requirement>];

/** A brief from rows: each a requirement and its evidence entry (a gap when it has no fact and no strength). */
export const briefOf = (...rows: BriefRow[]): Brief => ({
  requirements: rows.map(([id, kind, , , extra]): Requirement => ({ id, kind, label: `Label of ${id}`, quote: `the words of ${id}`, skills: [], ...extra })),
  knockouts: [],
  evidence: rows.map(([id, , factIds, strength]): Evidence => ({ requirementId: id, factIds, strength: strength ?? (factIds.length > 0 ? null : 'gap') })),
});

export const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
};
