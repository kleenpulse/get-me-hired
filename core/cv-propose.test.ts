import { describe, expect, it } from 'vitest';
import type { Bank, Fact } from './bank';
import { resolveEvidence, type Brief, type Evidence, type Requirement, type RequirementKind, type Strength } from './brief';
import { cvProblems, readCv, rolesNewestFirst, writeCv } from './cv';
import { closestHeadline, proposeVersion, rankFacts, type FactPick, type ProposalInput } from './cv-propose';
import { listedNoProof, skillFacts } from './skills-gap';

// An invented person. Roles are held out of date order on purpose; newest first they are r_now, r_acme, r_old.
const fact = (id: string, parent: string, order: number, extra: Partial<Fact> = {}): Fact => ({
  id,
  parent,
  text: extra.numbers?.length ? `Did ${extra.numbers.join(' and ')} things (${id}).` : `Did a thing (${id}).`,
  skills: [],
  numbers: [],
  from: { kind: 'self', ref: 'typed in the app' },
  flags: {},
  order,
  ...extra,
});

const bank = (): Bank => ({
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
    fact('f_acme-checkout', 'r_acme', 0, { numbers: ['18'], skills: ['Next.js'] }),
    fact('f_acme-forms', 'r_acme', 1, { numbers: ['12'], skills: ['React'] }),
    fact('f_acme-tests', 'r_acme', 2, { skills: ['TS'] }),
    fact('f_acme-private', 'r_acme', 3, { skills: ['Kubernetes'], flags: { notForCv: true } }),
    fact('f_old-a', 'r_old', 0, { skills: ['Git'] }),
    fact('f_old-b', 'r_old', 1),
    fact('f_now-a', 'r_now', 0, { skills: ['CSS'] }),
    fact('f_now-b', 'r_now', 1, { numbers: ['3'] }),
    fact('f_now-counts', 'r_now', 2, { numbers: ['540'], flags: { alwaysShow: true } }),
    fact('f_tide-components', 'p_tide', 0, { numbers: ['42'], skills: ['React'] }),
    fact('f_tide-docs', 'p_tide', 1),
    fact('f_lint-rule', 'p_lint', 0, { skills: ['TypeScript'] }),
  ],
  skills: [
    { name: 'Figma', aliases: [], group: 'tool', factIds: [] },
    { name: 'React', aliases: ['React.js', 'ReactJS'], group: 'framework', factIds: [] },
    { name: 'Next.js', aliases: [], group: 'framework', factIds: [] },
    { name: 'TypeScript', aliases: ['TS'], group: 'language', factIds: [] },
    { name: 'Kubernetes', aliases: [], group: 'platform', factIds: [] },
    { name: 'Go', aliases: [], group: 'language', factIds: [] },
    { name: 'CSS', aliases: [], group: 'language', factIds: [] },
    { name: 'Git', aliases: [], group: 'tool', factIds: [] },
  ],
  education: [{ school: 'Lakeside University', field: 'Computer science', degree: 'BSc', start: '2015', end: '2019' }],
  awards: [{ text: 'Hack week first prize', year: '2021' }],
  voice: { avoid: [], maxChars: 0, samples: [] },
});

type Row = [id: string, kind: RequirementKind, factIds: string[], strength?: Strength | null, quote?: string];
/** A brief from rows: each a requirement and, when it has facts or a strength, its evidence entry. */
const brief = (...rows: Row[]): Brief => ({
  requirements: rows.map(([id, kind, , , quote]): Requirement => ({ id, kind, label: id, quote: quote ?? `the words of ${id}`, skills: [] })),
  knockouts: [],
  evidence: rows.map(([id, , factIds, strength]): Evidence => ({ requirementId: id, factIds, strength: strength ?? (factIds.length > 0 ? null : 'gap') })),
});

const ids = (picks: FactPick[]) => picks.map((pick) => pick.factId);
const input = (over: Partial<ProposalInput> = {}): ProposalInput => ({
  bank: bank(),
  brief: undefined,
  post: '',
  title: 'Frontend Engineer',
  at: '2026-12-04T09:00:00.000Z',
  template: 'plain',
  pageBudget: 1,
  touch: 'choose-order',
  ...over,
});

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
};

// Used by several tests: every mark on a must and on a nice-to-have, in an order that is not the marks' order.
const MARKED = () =>
  brief(
    ['m1', 'must', ['f_acme-tests'], null],
    ['m2', 'must', ['f_old-a'], 'partly'],
    ['m3', 'must', ['f_acme-forms'], 'backed'],
    ['n1', 'nice', ['f_now-b'], null],
    ['n2', 'nice', ['f_tide-docs'], 'backed'],
  );

describe('rankFacts (§9.7)', () => {
  it('with no brief gives the master CV: "always show" first, then every role and project filled round by round', () => {
    const picks = rankFacts(bank(), undefined);
    expect(ids(picks)).toEqual([
      'f_now-counts',
      // Round 1: roles newest first, then projects in the bank's order.
      'f_now-a',
      'f_acme-checkout',
      'f_old-a',
      'f_tide-components',
      'f_lint-rule',
      // Round 2.
      'f_now-b',
      'f_acme-forms',
      'f_old-b',
      'f_tide-docs',
      // Round 3.
      'f_acme-tests',
    ]);
    expect(picks[0]).toEqual({ factId: 'f_now-counts', why: 'always', backs: [] });
    expect(picks.slice(1).every((pick) => pick.why === 'fill' && pick.backs.length === 0 && pick.strength === undefined)).toBe(true);
  });

  it('never takes a fact marked "not for CVs", also when it is marked "always show" in a file', () => {
    const held = bank();
    held.facts[3]!.flags = { notForCv: true, alwaysShow: true };
    expect(ids(rankFacts(held, undefined))).not.toContain('f_acme-private');
  });

  it('takes "always show" facts in the bank\'s order, before any must', () => {
    const held = bank();
    held.facts[0]!.flags = { alwaysShow: true };
    const picks = rankFacts(held, brief(['m1', 'must', ['f_old-a'], 'backed']));
    expect(ids(picks).slice(0, 3)).toEqual(['f_acme-checkout', 'f_now-counts', 'f_old-a']);
    expect(picks.slice(0, 2).map((pick) => pick.why)).toEqual(['always', 'always']);
  });

  it('walks musts by the user\'s mark, backed, partly, then not decided, and then nice-to-haves the same way', () => {
    const picks = rankFacts(bank(), MARKED());
    expect(picks.slice(0, 6)).toEqual([
      { factId: 'f_now-counts', why: 'always', backs: [] },
      { factId: 'f_acme-forms', why: 'must', strength: 'backed', backs: ['m3'] },
      { factId: 'f_old-a', why: 'must', strength: 'partly', backs: ['m2'] },
      { factId: 'f_acme-tests', why: 'must', strength: null, backs: ['m1'] },
      { factId: 'f_tide-docs', why: 'nice', strength: 'backed', backs: ['n2'] },
      { factId: 'f_now-b', why: 'nice', strength: null, backs: ['n1'] },
    ]);
    // Fill: only facts linked to nothing, of roles that have a pick, newest role first. No project is filled.
    expect(picks.slice(6)).toEqual([
      { factId: 'f_now-a', why: 'fill', backs: [] },
      { factId: 'f_acme-checkout', why: 'fill', backs: [] },
      { factId: 'f_old-b', why: 'fill', backs: [] },
    ]);
  });

  it('keeps the brief\'s order inside one mark', () => {
    const picks = rankFacts(bank(), brief(['m1', 'must', ['f_old-a'], 'backed'], ['m2', 'must', ['f_now-a'], 'backed'], ['m3', 'must', ['f_acme-tests'], 'backed']));
    expect(ids(picks).slice(1, 4)).toEqual(['f_old-a', 'f_now-a', 'f_acme-tests']);
  });

  describe('the strongest fact for a requirement', () => {
    const mustPicks = (held: Bank, of: Brief) => ids(rankFacts(held, of).filter((pick) => pick.why === 'must'));

    it('is the one linked to the most musts, and a must whose strongest fact is taken adds no second one', () => {
      const picks = rankFacts(bank(), brief(['m1', 'must', ['f_old-a', 'f_old-b']], ['m2', 'must', ['f_old-b']]));
      expect(picks.filter((pick) => pick.why === 'must')).toEqual([{ factId: 'f_old-b', why: 'must', strength: null, backs: ['m1', 'm2'] }]);
      // The other linked fact comes in at the next step, not as a second fact for the must.
      expect(picks[2]).toEqual({ factId: 'f_old-a', why: 'linked', kind: 'must', strength: null, backs: ['m1'] });
    });

    it('then the one linked to the most requirements', () => {
      expect(mustPicks(bank(), brief(['m1', 'must', ['f_old-a', 'f_old-b']], ['n1', 'nice', ['f_old-b']]))).toEqual(['f_old-b']);
      expect(mustPicks(bank(), brief(['m1', 'must', ['f_old-a', 'f_old-b']], ['d1', 'duty', ['f_old-b']]))).toEqual(['f_old-b']);
    });

    it('musts count before requirements', () => {
      // f_old-a: two musts. f_old-b: one must and two more requirements.
      const of = brief(['m1', 'must', ['f_old-a', 'f_old-b']], ['m2', 'must', ['f_old-a']], ['n1', 'nice', ['f_old-b']], ['d1', 'duty', ['f_old-b']]);
      expect(mustPicks(bank(), of)).toEqual(['f_old-a']);
    });

    it('a tie goes to the newer role: by end month, a role still held first', () => {
      expect(mustPicks(bank(), brief(['m1', 'must', ['f_old-b', 'f_acme-tests']]))).toEqual(['f_acme-tests']);
      expect(mustPicks(bank(), brief(['m1', 'must', ['f_acme-tests', 'f_now-a']]))).toEqual(['f_now-a']);
    });

    it('then by start month when two roles end together', () => {
      const held = bank();
      held.roles[1] = { ...held.roles[1]!, start: '2023-05', end: '2025-03' };
      // r_acme and r_old both end 2025-03; r_acme started 2024-09, later than 2023-05.
      expect(mustPicks(held, brief(['m1', 'must', ['f_old-b', 'f_acme-tests']]))).toEqual(['f_acme-tests']);
      held.roles[1] = { ...held.roles[1]!, start: '2024-11' };
      expect(mustPicks(held, brief(['m1', 'must', ['f_old-b', 'f_acme-tests']]))).toEqual(['f_old-b']);
    });

    it('dates a project by its date, read as a month, a day or a year, and puts one with no date last', () => {
      // p_tide is dated 2025-06, after r_acme's end (2025-03).
      expect(mustPicks(bank(), brief(['m1', 'must', ['f_acme-tests', 'f_tide-docs']]))).toEqual(['f_tide-docs']);
      const dated = (date: string | undefined) => {
        const held = bank();
        held.projects[0] = { ...held.projects[0]!, date };
        return mustPicks(held, brief(['m1', 'must', ['f_acme-tests', 'f_tide-docs']]));
      };
      expect(dated('2025-06-14')).toEqual(['f_tide-docs']);
      expect(dated('2026')).toEqual(['f_tide-docs']);
      // A bare year sorts before any month of it: 2025 is not known to be after March 2025.
      expect(dated('2025')).toEqual(['f_acme-tests']);
      // Not a date by its shape: no date, even when a later year stands in it.
      expect(dated('June 2025')).toEqual(['f_acme-tests']);
      expect(dated('June 2026')).toEqual(['f_acme-tests']);
      expect(dated('2026 or so')).toEqual(['f_acme-tests']);
      // A month that is no month is no date: never read as its year, or as a year and a day.
      expect(dated('2026-15')).toEqual(['f_acme-tests']);
      expect(dated('2026-00-10')).toEqual(['f_acme-tests']);
      expect(dated(undefined)).toEqual(['f_acme-tests']);
      // p_lint has no date: older than the oldest role.
      expect(mustPicks(bank(), brief(['m1', 'must', ['f_lint-rule', 'f_old-b']]))).toEqual(['f_old-b']);
    });

    it('then to the fact with a number in it, then to the bank\'s order', () => {
      // Same role: f_now-b holds a number and stands after f_now-a in the bank.
      expect(mustPicks(bank(), brief(['m1', 'must', ['f_now-a', 'f_now-b']]))).toEqual(['f_now-b']);
      // Same role, no number in either: the bank's order, whatever order the evidence lists them in.
      expect(mustPicks(bank(), brief(['m1', 'must', ['f_old-b', 'f_old-a']]))).toEqual(['f_old-a']);
    });
  });

  describe('every other linked fact (step 4)', () => {
    it('takes a project\'s fact linked only to a duty, so the user\'s link is never lost', () => {
      const picks = rankFacts(bank(), brief(['d1', 'duty', ['f_tide-docs'], 'backed']));
      expect(picks[1]).toEqual({ factId: 'f_tide-docs', why: 'linked', kind: 'duty', strength: 'backed', backs: ['d1'] });
      const { version } = proposeVersion(input({ brief: brief(['d1', 'duty', ['f_tide-docs'], 'backed']) }));
      expect(version.projects).toEqual([{ id: 'p_tide', facts: [{ factIds: ['f_tide-docs'], backs: ['d1'] }] }]);
    });

    it('takes a project\'s fact linked to a backed must when another fact is that must\'s strongest', () => {
      const picks = rankFacts(bank(), brief(['m1', 'must', ['f_acme-forms', 'f_tide-docs'], 'backed'], ['m2', 'must', ['f_acme-forms']]));
      expect(picks.slice(1, 3)).toEqual([
        { factId: 'f_acme-forms', why: 'must', strength: 'backed', backs: ['m1', 'm2'] },
        { factId: 'f_tide-docs', why: 'linked', kind: 'must', strength: 'backed', backs: ['m1'] },
      ]);
    });

    it('puts a linked fact before a fact that backs nothing, so the cut list drops the unlinked one first (FR-14.8)', () => {
      // r_acme: f_acme-checkout (order 0) is linked to nothing. f_acme-tests (order 2) is linked to a backed must
      // whose strongest fact is f_now-b.
      const picks = ids(rankFacts(bank(), brief(['m1', 'must', ['f_acme-tests', 'f_now-b'], 'backed'], ['m2', 'must', ['f_now-b']])));
      expect(picks).toEqual(['f_now-counts', 'f_now-b', 'f_acme-tests', 'f_now-a', 'f_acme-checkout', 'f_acme-forms']);
      expect(picks.indexOf('f_acme-tests')).toBeLessThan(picks.indexOf('f_acme-checkout'));
    });

    it('orders them by their best requirement: must, nice-to-have, duty, then mark, then the brief\'s order', () => {
      // f_now-b is linked to everything, so it is every requirement's strongest fact and the rest are "linked".
      const of = brief(
        ['d1', 'duty', ['f_now-b', 'f_old-a'], 'backed'],
        ['n1', 'nice', ['f_now-b', 'f_old-b'], 'backed'],
        ['m1', 'must', ['f_now-b', 'f_acme-tests'], null],
        ['m2', 'must', ['f_now-b', 'f_acme-forms'], 'partly'],
        ['m3', 'must', ['f_now-b', 'f_acme-checkout'], 'backed'],
        ['m4', 'must', ['f_now-b', 'f_tide-docs'], 'backed'],
      );
      expect(rankFacts(bank(), of)).toEqual([
        { factId: 'f_now-counts', why: 'always', backs: [] },
        { factId: 'f_now-b', why: 'must', strength: 'backed', backs: ['d1', 'n1', 'm1', 'm2', 'm3', 'm4'] },
        { factId: 'f_acme-checkout', why: 'linked', kind: 'must', strength: 'backed', backs: ['m3'] },
        { factId: 'f_tide-docs', why: 'linked', kind: 'must', strength: 'backed', backs: ['m4'] },
        { factId: 'f_acme-forms', why: 'linked', kind: 'must', strength: 'partly', backs: ['m2'] },
        { factId: 'f_acme-tests', why: 'linked', kind: 'must', strength: null, backs: ['m1'] },
        { factId: 'f_old-b', why: 'linked', kind: 'nice', strength: 'backed', backs: ['n1'] },
        { factId: 'f_old-a', why: 'linked', kind: 'duty', strength: 'backed', backs: ['d1'] },
        { factId: 'f_now-a', why: 'fill', backs: [] },
      ]);
    });

    it('a must not decided yet is a better requirement than a backed nice-to-have', () => {
      const of = brief(['n1', 'nice', ['f_now-b', 'f_old-a'], 'backed'], ['m1', 'must', ['f_now-b', 'f_old-a'], null], ['m2', 'must', ['f_now-b']]);
      expect(rankFacts(bank(), of)[2]).toEqual({ factId: 'f_old-a', why: 'linked', kind: 'must', strength: null, backs: ['n1', 'm1'] });
    });

    it('breaks a tie between two linked facts as the strongest rule does', () => {
      // Both are linked to m1 only as their best; f_acme-tests is in a newer role than f_old-b.
      const of = brief(['m1', 'must', ['f_now-b', 'f_old-b', 'f_acme-tests']], ['m2', 'must', ['f_now-b']]);
      expect(ids(rankFacts(bank(), of)).slice(2, 4)).toEqual(['f_acme-tests', 'f_old-b']);
      // And the one linked to more requirements stands first, whatever the roles.
      const more = brief(['m1', 'must', ['f_now-b', 'f_old-b', 'f_acme-tests']], ['m2', 'must', ['f_now-b']], ['d1', 'duty', ['f_old-b']]);
      expect(ids(rankFacts(bank(), more)).slice(2, 4)).toEqual(['f_old-b', 'f_acme-tests']);
    });
  });

  it('a fact that is a partly must\'s strongest sits there, though it is also linked to a backed must it was not the strongest for', () => {
    // A stated limit, not a bug: a mark belongs to a requirement. f_acme-forms is the backed must's strongest
    // (three musts), so f_old-a is first taken for the partly one.
    const of = brief(['mp', 'must', ['f_old-a'], 'partly'], ['mb', 'must', ['f_acme-forms', 'f_old-a'], 'backed'], ['m3', 'must', ['f_acme-forms']], ['m4', 'must', ['f_acme-forms']]);
    const picks = rankFacts(bank(), of);
    expect(picks.slice(1, 3)).toEqual([
      { factId: 'f_acme-forms', why: 'must', strength: 'backed', backs: ['mb', 'm3', 'm4'] },
      { factId: 'f_old-a', why: 'must', strength: 'partly', backs: ['mp', 'mb'] },
    ]);
  });

  describe('the fill (step 5)', () => {
    it('fills only roles that have a fact from the earlier steps: a role nothing links to gets none', () => {
      const picks = rankFacts(bank(), brief(['m1', 'must', ['f_acme-forms'], 'backed']));
      // r_now has its "always show" fact and r_acme the must's; r_old has nothing, and no project is filled.
      expect(ids(picks)).toEqual(['f_now-counts', 'f_acme-forms', 'f_now-a', 'f_acme-checkout', 'f_now-b', 'f_acme-tests']);
      expect(picks.slice(2).every((pick) => pick.why === 'fill')).toBe(true);
    });

    it('a fact linked only to a duty keeps its role filled', () => {
      const picks = ids(rankFacts(bank(), brief(['d1', 'duty', ['f_old-b']])));
      expect(picks).toEqual(['f_now-counts', 'f_old-b', 'f_now-a', 'f_old-a', 'f_now-b']);
    });

    it('takes a role\'s facts by their order under it, then by the bank\'s order', () => {
      const held = bank();
      held.facts[0]!.order = 5;
      held.facts[2]!.order = 1;
      // r_acme: forms (1) and tests (1) tie on order and stand as the bank has them; checkout (5) is last.
      expect(ids(rankFacts(held, undefined)).filter((id) => id.startsWith('f_acme'))).toEqual(['f_acme-forms', 'f_acme-tests', 'f_acme-checkout']);
    });
  });

  it('takes nothing from a requirement under review, a gap, or a link the bank no longer backs: that is the master CV', () => {
    const of = brief(['m1', 'must', ['f_old-a'], 'backed'], ['m2', 'must', []], ['m3', 'must', ['f_acme-private', 'f_999'], 'backed']);
    of.requirements[0]!.needsReview = true;
    of.evidence!.push({ requirementId: 'm_gone', factIds: ['f_old-b'], strength: 'backed' });
    const picks = rankFacts(bank(), of);
    expect(ids(picks)).toEqual(ids(rankFacts(bank(), undefined)));
    expect(picks.every((pick) => pick.backs.length === 0)).toBe(true);
  });

  it('a requirement under review is in no line\'s backs', () => {
    const of = brief(['m1', 'must', ['f_old-a'], 'backed'], ['m2', 'must', ['f_old-a'], 'backed']);
    of.requirements[0]!.needsReview = true;
    expect(rankFacts(bank(), of)[1]).toEqual({ factId: 'f_old-a', why: 'must', strength: 'backed', backs: ['m2'] });
  });

  it('takes no fact twice, and every linked fact once', () => {
    const picks = ids(rankFacts(bank(), MARKED()));
    expect(new Set(picks).size).toBe(picks.length);
  });

  it('changes neither the bank nor the brief', () => {
    const held = deepFreeze(bank());
    const of = deepFreeze(MARKED());
    expect(rankFacts(held, of)).toHaveLength(9);
    expect(held).toEqual(bank());
    expect(of).toEqual(MARKED());
  });
});

describe('closestHeadline (FR-14.4)', () => {
  const headlines = ['Frontend engineer', 'Product engineer'];

  it('picks the headline that shares the most whole words with the job\'s title, case aside', () => {
    expect(closestHeadline(headlines, 'Senior Product Engineer')).toBe('Product engineer');
    expect(closestHeadline(headlines, 'FRONTEND ENGINEER (remote)')).toBe('Frontend engineer');
  });

  it('a tie, or no shared word, goes to the bank\'s first', () => {
    expect(closestHeadline(headlines, 'Staff Engineer')).toBe('Frontend engineer');
    expect(closestHeadline(headlines, 'Data scientist')).toBe('Frontend engineer');
    expect(closestHeadline(headlines, '')).toBe('Frontend engineer');
    expect(closestHeadline([...headlines].reverse(), 'Staff Engineer')).toBe('Product engineer');
  });

  it('gives none when the bank has none, and never a headline of its own', () => {
    expect(closestHeadline([], 'Frontend Engineer')).toBe('');
    expect(headlines).toContain(closestHeadline(headlines, 'Chief Astronaut'));
  });

  it('matches whole words only, and keeps "+", "#" and "." inside a name', () => {
    expect(closestHeadline(['Engine builder', 'Product engineer'], 'Engineer')).toBe('Product engineer');
    expect(closestHeadline(['C developer', 'C++ developer'], 'Senior C++ Developer')).toBe('C++ developer');
    expect(closestHeadline(['Node developer', 'Node.js developer'], 'Node.js Developer.')).toBe('Node.js developer');
    // A full stop after a word is not part of it.
    expect(closestHeadline(['Product manager', 'Product engineer'], 'Engineer.')).toBe('Product engineer');
  });

  it('counts small words like any other: a stated limit', () => {
    expect(closestHeadline(['Frontend engineer', 'Head of design'], 'Director of Sales')).toBe('Head of design');
  });
});

describe('proposeVersion', () => {
  it('lays the picks out as a version that fits the bank: roles newest first, lines in the list\'s order, no words written', () => {
    const proposal = proposeVersion(input({ brief: MARKED(), touch: 'reword' }));
    expect(proposal.take).toBe(9);
    expect(proposal.picks).toEqual(rankFacts(bank(), MARKED()));
    expect(proposal.version).toEqual({
      revision: 1,
      bankVersionAt: '2026-12-04T09:00:00.000Z',
      template: 'plain',
      pageBudget: 1,
      touch: 'reword',
      headline: 'Frontend engineer',
      summary: { from: 's_main', text: '' },
      sections: ['summary', 'experience', 'projects', 'skills', 'education', 'awards'],
      roles: [
        {
          id: 'r_now',
          mode: 'full',
          facts: [
            { factIds: ['f_now-counts'], backs: [] },
            { factIds: ['f_now-b'], backs: ['n1'] },
            { factIds: ['f_now-a'], backs: [] },
          ],
        },
        {
          id: 'r_acme',
          mode: 'full',
          facts: [
            { factIds: ['f_acme-forms'], backs: ['m3'] },
            { factIds: ['f_acme-tests'], backs: ['m1'] },
            { factIds: ['f_acme-checkout'], backs: [] },
          ],
        },
        {
          id: 'r_old',
          mode: 'full',
          facts: [
            { factIds: ['f_old-a'], backs: ['m2'] },
            { factIds: ['f_old-b'], backs: [] },
          ],
        },
      ],
      projects: [{ id: 'p_tide', facts: [{ factIds: ['f_tide-docs'], backs: ['n2'] }] }],
      skills: [
        { name: 'React', shownAs: 'React' },
        { name: 'Next.js', shownAs: 'Next.js' },
        { name: 'TypeScript', shownAs: 'TypeScript' },
        { name: 'CSS', shownAs: 'CSS' },
        { name: 'Git', shownAs: 'Git' },
      ],
      waivers: [],
    });
    expect(cvProblems(proposal.version, bank())).toEqual([]);
    expect(readCv(writeCv(proposal.version)).kind).toBe('ok');
  });

  it('picks the headline closest to the job\'s title, not the bank\'s first (FR-14.4)', () => {
    expect(proposeVersion(input({ title: 'Senior Product Engineer' })).version.headline).toBe('Product engineer');
    expect(proposeVersion(input({ bank: { ...bank(), headlines: [] } })).version.headline).toBe('');
  });

  it('carries the caller\'s time, template, budget and touch', () => {
    const { version } = proposeVersion(input({ at: '2026-01-02T03:04:05.000Z', template: 'wide', pageBudget: 2 }));
    expect([version.bankVersionAt, version.template, version.pageBudget, version.touch]).toEqual(['2026-01-02T03:04:05.000Z', 'wide', 2, 'choose-order']);
  });

  it('shows a role nothing links to as one line, and leaves out a project with no fact taken (FR-14.2)', () => {
    const { version } = proposeVersion(input({ brief: brief(['m1', 'must', ['f_acme-forms'], 'backed']) }));
    expect(version.roles.map((role) => [role.id, role.mode, role.facts.length])).toEqual([
      ['r_now', 'full', 3],
      ['r_acme', 'full', 3],
      ['r_old', 'line', 0],
    ]);
    expect(version.projects).toEqual([]);
    expect(version.sections).toEqual(['summary', 'experience', 'skills', 'education', 'awards']);
  });

  it('holds only the first `take` picks: a role with no line left is one line, a project with none is gone', () => {
    const at = (take: number) => proposeVersion(input({ brief: MARKED() }), take);
    // The first five picks: f_now-counts, f_acme-forms, f_old-a, f_acme-tests, f_tide-docs.
    expect(at(5).version.projects).toHaveLength(1);
    expect(at(4).version.projects).toEqual([]);
    expect(at(4).version.sections).not.toContain('projects');
    expect(at(2).version.roles).toEqual([
      { id: 'r_now', mode: 'full', facts: [{ factIds: ['f_now-counts'], backs: [] }] },
      { id: 'r_acme', mode: 'full', facts: [{ factIds: ['f_acme-forms'], backs: ['m3'] }] },
      { id: 'r_old', mode: 'line', facts: [] },
    ]);
    expect(at(0).version.roles.map((role) => role.mode)).toEqual(['line', 'line', 'line']);
    expect(at(0).picks).toHaveLength(9);
    for (let take = 0; take <= 9; take += 1) expect(cvProblems(at(take).version, bank())).toEqual([]);
  });

  it('reads `take` as a whole number from 0 to the list\'s length, and anything else as all of it', () => {
    const taken = (take: number | undefined) => proposeVersion(input({ brief: MARKED() }), take).take;
    expect([taken(undefined), taken(99), taken(Number.NaN), taken(Number.POSITIVE_INFINITY)]).toEqual([9, 9, 9, 9]);
    expect([taken(-3), taken(0), taken(2.9), taken(9)]).toEqual([0, 0, 2, 9]);
  });

  it('in the master case every role is in full only when every pick is taken', () => {
    expect(proposeVersion(input()).version.roles.every((role) => role.mode === 'full')).toBe(true);
    expect(proposeVersion(input()).version.projects.map((project) => project.id)).toEqual(['p_tide', 'p_lint']);
    // One pick: the "always show" fact, in r_now.
    expect(proposeVersion(input(), 1).version.roles.map((role) => role.mode)).toEqual(['full', 'line', 'line']);
  });

  describe('sections (FR-14.3)', () => {
    it('puts projects above experience only when the shown projects\' lines back more musts than the roles\' lines', () => {
      const more = brief(['m1', 'must', ['f_tide-docs'], 'backed'], ['m2', 'must', ['f_tide-components'], 'backed'], ['m3', 'must', ['f_acme-forms'], 'backed']);
      expect(proposeVersion(input({ brief: more })).version.sections).toEqual(['summary', 'projects', 'experience', 'skills', 'education', 'awards']);
      const even = brief(['m1', 'must', ['f_tide-docs'], 'backed'], ['m3', 'must', ['f_acme-forms'], 'backed']);
      expect(proposeVersion(input({ brief: even })).version.sections).toEqual(['summary', 'experience', 'projects', 'skills', 'education', 'awards']);
    });

    it('counts musts only, each once, and only on lines the version shows', () => {
      // Projects back three nice-to-haves and no must: experience stays first.
      const nice = brief(['n1', 'nice', ['f_tide-docs']], ['n2', 'nice', ['f_tide-components']], ['n3', 'nice', ['f_lint-rule']], ['m1', 'must', ['f_acme-forms']]);
      expect(proposeVersion(input({ brief: nice })).version.sections.slice(1, 3)).toEqual(['experience', 'projects']);
      // Two project lines back the one must: that is one must, as the roles' one.
      const once = brief(['m1', 'must', ['f_tide-docs', 'f_tide-components']], ['m2', 'must', ['f_acme-forms']]);
      expect(proposeVersion(input({ brief: once })).version.sections.slice(1, 3)).toEqual(['experience', 'projects']);
      // Picks: f_now-counts, f_tide-docs, f_acme-forms, f_tide-components. With all four the projects back two
      // musts and the roles one. With three, the projects' second must is on a pick past `take`: one each.
      const late = brief(['m1', 'must', ['f_tide-docs'], 'backed'], ['m2', 'must', ['f_acme-forms'], 'backed'], ['m3', 'must', ['f_tide-components'], 'backed']);
      expect(proposeVersion(input({ brief: late }), 4).version.sections.slice(1, 3)).toEqual(['projects', 'experience']);
      expect(proposeVersion(input({ brief: late }), 3).version.sections.slice(1, 3)).toEqual(['experience', 'projects']);
      // With two, only the project's line is shown: one must against none. The roles still stand, as one line each.
      expect(proposeVersion(input({ brief: late }), 2).version.sections.slice(1, 3)).toEqual(['projects', 'experience']);
    });

    it('leaves out a section with nothing in it, and never proposes "how-i-work"', () => {
      const empty: Bank = { ...bank(), summaries: [], education: [], awards: [], skills: [], roles: [], projects: [], facts: [] };
      expect(proposeVersion(input({ bank: empty })).version.sections).toEqual([]);
      const some: Bank = { ...bank(), education: [], skills: [] };
      const { sections } = proposeVersion(input({ bank: some })).version;
      expect(sections).toEqual(['summary', 'experience', 'projects', 'awards']);
      expect(proposeVersion(input({ brief: MARKED() })).version.sections).not.toContain('how-i-work');
    });
  });

  describe('the summary', () => {
    it('is the first one the bank may put on a CV, named by id with no copy of its words', () => {
      const held = bank();
      held.summaries.unshift({ id: 's_bad', text: 'Shipped 99 things.', factIds: ['f_acme-checkout'] });
      held.summaries.push({ id: 's_later', text: 'Builds forms.', factIds: ['f_acme-forms'] });
      expect(proposeVersion(input({ bank: held })).version.summary).toEqual({ from: 's_main', text: '' });
    });

    it('is none when the bank has no usable one, and the section is left out', () => {
      const held = bank();
      held.summaries = [{ id: 's_bad', text: 'Shipped 99 things.', factIds: ['f_acme-checkout'] }];
      const { version } = proposeVersion(input({ bank: held }));
      expect(version.summary).toEqual({ from: 'written', text: '' });
      expect(version.sections).not.toContain('summary');
    });

    it('never names a summary a file gave the id "written": cv.json reads that as the user\'s own text', () => {
      const held = bank();
      held.summaries = [{ id: 'written', text: 'Ships checkout flows.', factIds: ['f_acme-checkout'] }];
      const only = proposeVersion(input({ bank: held })).version;
      expect(only.summary).toEqual({ from: 'written', text: '' });
      expect(only.sections).not.toContain('summary');
      held.summaries.push({ id: 's_main', text: 'Frontend engineer who ships checkout flows.', factIds: ['f_acme-checkout'] });
      expect(proposeVersion(input({ bank: held })).version.summary).toEqual({ from: 's_main', text: '' });
    });
  });

  describe('skills (FR-14.5)', () => {
    const names = (over: Partial<ProposalInput>) => proposeVersion(input(over)).version.skills.map((skill) => skill.name);

    it('shows every bank skill with a fact a CV may use, and leaves out one with none, also when the job names it', () => {
      const of = brief(['m1', 'must', [], null, 'Strong Figma, Kubernetes and Go']);
      const proposal = proposeVersion(input({ brief: of, post: 'Strong Figma, Kubernetes and Go' }));
      expect(proposal.version.skills.map((skill) => skill.name)).toEqual(['React', 'Next.js', 'TypeScript', 'CSS', 'Git']);
      // Figma and Go: no fact. Kubernetes: its one fact is marked "not for CVs".
      expect(proposal.skillsLeftOut).toEqual(['Figma', 'Kubernetes', 'Go']);
    });

    it('counts a skill\'s facts as the Skills card does (skillFacts), so the two never disagree', () => {
      const held = bank();
      const proposal = proposeVersion(input({ bank: held }));
      expect(proposal.skillsLeftOut).toEqual(held.skills.filter((skill) => skillFacts(skill, held).facts === 0).map((skill) => skill.name));
      // "Listed, no proof" is always left out; so is a skill whose only facts are "not for CVs", which is not that.
      expect(held.skills.filter((skill) => listedNoProof(skillFacts(skill, held))).map((skill) => skill.name)).toEqual(['Figma', 'Go']);
      // A fact tagged with another name of the skill counts ("TS" for TypeScript); the skill's factIds list is not read.
      expect(skillFacts(held.skills[3]!, { facts: [held.facts[2]!] })).toEqual({ name: 'TypeScript', facts: 1, notForCv: 0 });
    });

    it('a skill still shows when its fact is not on this version', () => {
      const proposal = proposeVersion(input({ brief: MARKED() }), 0);
      expect(proposal.version.skills).toHaveLength(5);
    });

    it('orders them by the job: a must\'s, a nice-to-have\'s, a duty\'s, elsewhere in the post, then the rest in the bank\'s order', () => {
      const of = brief(['d1', 'duty', [], null, 'Use Git every day'], ['n1', 'nice', [], null, 'Next.js is a plus'], ['m1', 'must', [], null, 'Strong TypeScript']);
      const post = 'Strong TypeScript. Next.js is a plus. Use Git every day. Our CSS is hand-written.';
      expect(names({ brief: of, post })).toEqual(['TypeScript', 'Next.js', 'Git', 'CSS', 'React']);
    });

    it('a skill named by a must and a nice-to-have stands with the must\'s, in the bank\'s order there', () => {
      const of = brief(['n1', 'nice', [], null, 'Git and Next.js are a plus'], ['m1', 'must', [], null, 'Git and CSS']);
      expect(names({ brief: of, post: '' })).toEqual(['CSS', 'Git', 'Next.js', 'React', 'TypeScript']);
      // The same with the must first in the brief, and the post naming them all again.
      const turned = brief(['m1', 'must', [], null, 'Git and CSS'], ['n1', 'nice', [], null, 'Git and Next.js are a plus']);
      expect(names({ brief: turned, post: 'Git and CSS. Git and Next.js are a plus.' })).toEqual(['CSS', 'Git', 'Next.js', 'React', 'TypeScript']);
    });

    it('a requirement under review names no skill', () => {
      const of = brief(['m1', 'must', [], null, 'Strong Git']);
      of.requirements[0]!.needsReview = true;
      expect(names({ brief: of, post: '' })).toEqual(['React', 'Next.js', 'TypeScript', 'CSS', 'Git']);
    });

    it('uses the job\'s spelling when the post spells a skill as one of its other names (AC-14.5)', () => {
      const shown = (post: string) => Object.fromEntries(proposeVersion(input({ post })).version.skills.map((skill) => [skill.name, skill.shownAs]));
      expect(shown('We build in React.js with TS.')).toMatchObject({ React: 'React.js', TypeScript: 'TS', Git: 'Git' });
      // The bank's own name wins when the post holds it too.
      expect(shown('React, also written React.js.').React).toBe('React');
      // Two other names in the post: the first in the bank's order, spelled as the bank spells it.
      expect(shown('reactjs or react.js').React).toBe('React.js');
      // The post names the skill in no way: the bank's own name.
      expect(shown('We like Vue.').React).toBe('React');
    });

    it('never lists a skill twice, whatever the post says', () => {
      const listed = names({ post: 'React, React.js, ReactJS, TS and TypeScript' });
      expect(new Set(listed).size).toBe(listed.length);
      expect(listed.filter((name) => name.startsWith('React'))).toEqual(['React']);
    });
  });

  it('changes neither the bank nor the brief', () => {
    const held = deepFreeze(bank());
    const of = deepFreeze(MARKED());
    proposeVersion({ ...input(), bank: held, brief: of, post: 'React.js and TS' }, 4);
    expect(held).toEqual(bank());
    expect(of).toEqual(MARKED());
  });

  it('fits its bank whatever the bank, the brief and `take`: seeded banks and briefs (cvProblems is always empty)', () => {
    // mulberry32: the same cases on every run.
    let seed = 20261204;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const upTo = (n: number) => Math.floor(random() * (n + 1));
    const pick = <T>(items: readonly T[]): T => items[upTo(items.length - 1)] as T;
    const some = <T>(items: readonly T[], chance: number) => items.filter(() => random() < chance);
    const month = () => `20${10 + upTo(15)}-${String(1 + upTo(11)).padStart(2, '0')}`;
    const SKILLS: Bank['skills'] = [
      { name: 'React', aliases: ['React.js', 'ReactJS'], group: 'framework', factIds: [] },
      { name: 'TypeScript', aliases: ['TS'], group: 'language', factIds: [] },
      { name: 'Go', aliases: [], group: 'language', factIds: [] },
      { name: 'C++', aliases: ['cpp'], group: 'language', factIds: [] },
      { name: 'Figma', aliases: [], group: 'tool', factIds: [] },
    ];
    const TAGS = ['React', 'react.js', 'TS', 'TypeScript', 'Go', 'C++', 'cpp', 'Figma', 'Rust'];
    const WHY_ORDER = ['always', 'must', 'nice', 'linked', 'fill'];

    for (let run = 0; run < 250; run += 1) {
      const roles: Bank['roles'] = Array.from({ length: upTo(4) }, (_, at) => {
        const start = month();
        const end = random() < 0.3 ? 'present' : pick([start, month(), '2026-11']);
        return { id: `r_${at}`, employer: `Employer ${at}`, title: 'Developer', start, end: end !== 'present' && end < start ? start : end, kind: 'employee', stack: [] };
      });
      const projects: Bank['projects'] = Array.from({ length: upTo(3) }, (_, at) => ({ id: `p_${at}`, name: `Project ${at}`, tagline: '', date: pick(['2024', '2025-06', '2023-01-15', undefined, 'soon']), stack: [] }));
      const parents = [...roles.map((role) => role.id), ...projects.map((project) => project.id)];
      const facts: Fact[] = parents.length === 0 ? [] : Array.from({ length: upTo(12) }, (_, at) => fact(`f_${at}`, pick(parents), upTo(3), { numbers: random() < 0.4 ? [String(1 + upTo(90))] : [], skills: some(TAGS, 0.2), flags: pick([{}, {}, {}, { alwaysShow: true }, { notForCv: true }]) }));
      const factIds = facts.map((held) => held.id);
      const held: Bank = {
        ...bank(),
        headlines: some(['Frontend engineer', 'Product engineer', 'C++ developer'], 0.6),
        summaries: some(
          [
            { id: 's_a', text: 'Builds things people use.', factIds: some(factIds, 0.3) },
            { id: 's_b', text: 'Shipped 7 products.', factIds: some(factIds, 0.3) },
            { id: 'written', text: 'A file gave this one the id written.', factIds: some(factIds, 0.5) },
          ],
          0.6,
        ),
        roles,
        projects,
        facts,
        skills: some(SKILLS, 0.8),
        education: some(bank().education, 0.5),
        awards: some(bank().awards, 0.5),
      };
      const requirements: Requirement[] = Array.from({ length: upTo(6) }, (_, at) => ({
        id: `q_${at}`,
        kind: pick(['must', 'must', 'nice', 'duty'] as const),
        label: `q_${at}`,
        quote: pick(['Strong React.js', 'TS and Go', 'cpp or Figma', 'Works well with others', 'ReactJS']),
        skills: [],
        ...(random() < 0.15 ? { needsReview: true } : {}),
      }));
      const evidence: Evidence[] = some(requirements, 0.8).map((requirement) => {
        const linked = some([...factIds, 'f_gone'], 0.3);
        return { requirementId: requirement.id, factIds: linked, strength: linked.length === 0 ? 'gap' : pick(['backed', 'partly', null] as const) };
      });
      const of: Brief = { requirements, knockouts: [], evidence };
      const given = input({ bank: deepFreeze(held), brief: deepFreeze(of), post: pick(['', 'React.js, TS and cpp', 'ReactJS React Go Figma', 'Nothing named here']), title: pick(['Frontend Engineer', 'C++ Developer', '']) });

      const picks = rankFacts(held, of);
      const usable = facts.filter((item) => !item.flags.notForCv).map((item) => item.id);
      const linked = new Set(resolveEvidence(of, held).evidence.filter((entry) => requirements.some((requirement) => requirement.id === entry.requirementId)).flatMap((entry) => entry.factIds));
      // No fact twice, none "not for CVs", every linked fact in the list, the steps in order, fill only for the unlinked.
      expect(new Set(ids(picks)).size).toBe(picks.length);
      expect(ids(picks).every((id) => usable.includes(id))).toBe(true);
      for (const id of linked) expect(ids(picks)).toContain(id);
      const steps = picks.map((item) => WHY_ORDER.indexOf(item.why));
      expect(steps).toEqual([...steps].sort((a, b) => a - b));
      expect(picks.filter((item) => item.why === 'fill').every((item) => !linked.has(item.factId) && item.backs.length === 0)).toBe(true);
      expect(picks.filter((item) => item.why !== 'fill' && item.why !== 'always').every((item) => item.backs.length > 0)).toBe(true);
      if (linked.size === 0) expect([...ids(picks)].sort()).toEqual([...usable].sort());

      for (let take = 0; take <= picks.length; take += 1) {
        const { version, skillsLeftOut } = proposeVersion(given, take);
        expect(cvProblems(version, held)).toEqual([]);
        const lines = [...version.roles, ...version.projects].flatMap((parent) => parent.facts);
        expect(lines.map((line) => line.factIds[0])).toHaveLength(take);
        expect([...lines.map((line) => line.factIds[0])].sort()).toEqual([...ids(picks.slice(0, take))].sort());
        expect(lines.every((line) => line.text === undefined && line.writtenByUser === undefined && line.factIds.length === 1)).toBe(true);
        // No full role with no lines, no one-line role with lines, no shown project with no lines; every role there, newest first.
        expect(version.roles.every((role) => (role.mode === 'full') === role.facts.length > 0)).toBe(true);
        expect(version.projects.every((project) => project.facts.length > 0)).toBe(true);
        expect(version.roles.map((role) => role.id)).toEqual(rolesNewestFirst(held).map((role) => role.id));
        expect(version.sections).not.toContain('how-i-work');
        expect(version.sections.includes('projects')).toBe(version.projects.length > 0);
        expect([...version.skills.map((skill) => skill.name), ...skillsLeftOut].sort()).toEqual(held.skills.map((skill) => skill.name).sort());
        expect(version.skills.every((skill) => skillFacts(held.skills.find((item) => item.name === skill.name)!, held).facts > 0)).toBe(true);
        expect(readCv(writeCv(version)).kind).toBe('ok');
      }
    }
  });
});
