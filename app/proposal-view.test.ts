import { describe, expect, it } from 'vitest';
import type { Bank, Fact } from '@/core/bank';
import { resolveEvidence, type Brief, type Evidence, type Requirement, type RequirementKind, type Strength } from '@/core/brief';
import { rankFacts } from '@/core/cv-propose';
import { proposalView, type LineView, type ProposalView } from './proposal-view';
import { strings } from './strings';

// An invented person. Newest first the roles are r_now, r_acme, r_old.
const fact = (id: string, parent: string, order: number, extra: Partial<Fact> = {}): Fact => ({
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

type Row = [id: string, kind: RequirementKind, factIds: string[], strength?: Strength | null, extra?: Partial<Requirement>];
/** A brief from rows: each a requirement and its evidence entry (a gap when it has no fact and no strength). */
const brief = (...rows: Row[]): Brief => ({
  requirements: rows.map(([id, kind, , , extra]): Requirement => ({ id, kind, label: `Label of ${id}`, quote: `the words of ${id}`, skills: [], ...extra })),
  knockouts: [],
  evidence: rows.map(([id, , factIds, strength]): Evidence => ({ requirementId: id, factIds, strength: strength ?? (factIds.length > 0 ? null : 'gap') })),
});

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
};

const view = (of: Brief | undefined, over: { bank?: Bank; post?: string; title?: string } = {}): ProposalView => {
  const made = proposalView({ bank: over.bank ?? bank(), brief: of, post: over.post ?? '', title: over.title ?? 'Frontend Engineer' });
  if (!made) throw new Error('expected a view');
  return made;
};
const allLines = (made: ProposalView): LineView[] => [...made.roles, ...made.projects].flatMap((entry) => entry.lines);
const lineOf = (made: ProposalView, factId: string): LineView => {
  const found = allLines(made).find((line) => line.factId === factId);
  if (!found) throw new Error(`no line for ${factId}`);
  return found;
};
const marksOf = (line: LineView) => line.links.map((link) => [link.requirementId, link.mark]);

describe('the words of a link row', () => {
  const { link, marks } = strings.applications.proposal;

  it('names the requirement first, then the mark as one the user made', () => {
    expect(link('Must have', 'React.js and TypeScript', marks.backed)).toBe('Must have: React.js and TypeScript. You marked it backed.');
    expect(link('Duty', 'Clear docs', marks.undecided)).toBe('Duty: Clear docs. Not decided yet.');
  });

  it('adds no second full stop to a label that ends its own sentence, and keeps the mark the label ends with', () => {
    expect(link('Must have', 'You have built things with React.', marks.backed)).toBe('Must have: You have built things with React. You marked it backed.');
    expect(link('Nice to have', 'Do you know Figma?', marks.partly)).toBe('Nice to have: Do you know Figma? You marked it partly backed.');
    expect(link('Duty', 'Ship it!  ', marks.undecided)).toBe('Duty: Ship it! Not decided yet.');
    expect(link('Duty', 'And more…', marks.undecided)).toBe('Duty: And more… Not decided yet.');
  });
});

describe('proposalView', () => {
  it('is null with no bank, and with a bank that has no fact a CV may use', () => {
    expect(proposalView({ bank: null, brief: undefined, post: '', title: '' })).toBeNull();
    expect(proposalView({ bank: undefined, brief: undefined, post: '', title: '' })).toBeNull();
    expect(proposalView({ bank: { ...bank(), facts: [] }, brief: undefined, post: '', title: '' })).toBeNull();
    const onlyPrivate = { ...bank(), facts: bank().facts.filter((held) => held.flags.notForCv) };
    expect(proposalView({ bank: onlyPrivate, brief: undefined, post: '', title: '' })).toBeNull();
  });

  it('with nothing linked shows the whole bank and says so: every role in full, every project, no link on any line', () => {
    for (const of of [undefined, brief(), brief(['m1', 'must', []])]) {
      const made = view(of);
      expect(made.master).toBe(true);
      expect(made.roles.map((role) => [role.id, role.mode, role.lines.map((line) => line.factId)])).toEqual([
        ['r_now', 'full', ['f_now-counts', 'f_now-a']],
        ['r_acme', 'full', ['f_acme-checkout', 'f_acme-forms']],
        ['r_old', 'full', ['f_old-a']],
      ]);
      expect(made.projects.map((project) => [project.id, project.name, project.lines.map((line) => line.factId)])).toEqual([
        ['p_tide', 'Tide Chart', ['f_tide-components', 'f_tide-docs']],
        ['p_lint', 'Map Lint', ['f_lint-rule']],
      ]);
      expect(allLines(made).every((line) => line.links.length === 0)).toBe(true);
      expect(lineOf(made, 'f_now-counts').why).toBe('always');
      expect(lineOf(made, 'f_old-a').why).toBe('fill');
      expect(made.counts).toEqual({ lines: 8, rolesFull: 3, roles: 3, projects: 2, skills: 3, undecided: 0, cantShow: 0 });
      expect(made.projectsFirst).toBe(false);
    }
  });

  it('gives the bank\'s own values: role fields, the fact\'s master wording, the closest headline, the first usable summary', () => {
    const made = view(undefined, { title: 'Senior Product Engineer' });
    expect(made.roles[0]).toMatchObject({ id: 'r_now', employer: 'Self', title: 'Freelance developer', start: '2025-04', end: 'present' });
    expect(lineOf(made, 'f_acme-forms').text).toBe('Did a thing (f_acme-forms).');
    expect(made.headline).toBe('Product engineer');
    expect(made.summary).toBe('Frontend engineer who ships checkout flows.');
    expect(made.education).toBe(1);
    expect(made.awards).toBe(1);
    const bare = view(undefined, { bank: { ...bank(), headlines: [], summaries: [], education: [], awards: [] } });
    expect(bare.headline).toBe('');
    expect(bare.summary).toBeNull();
    expect([bare.education, bare.awards]).toEqual([0, 0]);
  });

  it('never shows a fact marked "not for CVs", linked or not', () => {
    const made = view(brief(['m1', 'must', ['f_acme-private', 'f_acme-forms'], 'backed']));
    expect(JSON.stringify(made)).not.toContain('secret');
    expect(allLines(made).map((line) => line.factId)).not.toContain('f_acme-private');
    // The user judged it on a fact that can't be used, so the mark is theirs no more: not decided.
    expect(marksOf(lineOf(made, 'f_acme-forms'))).toEqual([['m1', null]]);
  });

  it('gives each link the mark of its own requirement, in the brief\'s order, never the line\'s other marks', () => {
    const made = view(
      brief(
        ['m_open', 'must', ['f_acme-forms']],
        ['m_backed', 'must', ['f_acme-forms', 'f_old-a'], 'backed'],
        ['n_partly', 'nice', ['f_acme-forms'], 'partly'],
        ['d_open', 'duty', ['f_old-a']],
      ),
    );
    expect(lineOf(made, 'f_acme-forms').links).toEqual([
      { requirementId: 'm_open', kind: 'must', label: 'Label of m_open', mark: null },
      { requirementId: 'm_backed', kind: 'must', label: 'Label of m_backed', mark: 'backed' },
      { requirementId: 'n_partly', kind: 'nice', label: 'Label of n_partly', mark: 'partly' },
    ]);
    expect(marksOf(lineOf(made, 'f_old-a'))).toEqual([
      ['m_backed', 'backed'],
      ['d_open', null],
    ]);
    expect(made.master).toBe(false);
  });

  it('counts a line with any link not judged, also when another of its links is backed; a line with only judged links is not counted', () => {
    const made = view(
      brief(
        ['m_open', 'must', ['f_acme-forms']],
        ['m_backed', 'must', ['f_acme-forms', 'f_old-a'], 'backed'],
        ['n_partly', 'nice', ['f_now-a'], 'partly'],
        ['n_open', 'nice', ['f_tide-docs']],
      ),
    );
    // f_acme-forms (backed and not judged) and f_tide-docs (not judged). f_old-a and f_now-a are judged.
    expect(made.counts.undecided).toBe(2);
    expect(view(brief(['m_backed', 'must', ['f_acme-forms'], 'backed'], ['n_partly', 'nice', ['f_now-a'], 'partly'])).counts.undecided).toBe(0);
  });

  it('shows a mark as not decided when the user\'s judgement no longer stands: a link lost, or a gap that holds links', () => {
    // Backed on two facts, one of them gone from the bank.
    expect(marksOf(lineOf(view(brief(['m1', 'must', ['f_acme-forms', 'f_gone'], 'backed'])), 'f_acme-forms'))).toEqual([['m1', null]]);
    expect(marksOf(lineOf(view(brief(['m1', 'must', ['f_acme-forms', 'f_gone'], 'partly'])), 'f_acme-forms'))).toEqual([['m1', null]]);
    // A file can hold a gap with a link: a gap backs nothing, so the link is not decided.
    expect(marksOf(lineOf(view(brief(['m1', 'must', ['f_acme-forms'], 'gap'])), 'f_acme-forms'))).toEqual([['m1', null]]);
  });

  it('gives no link for a gap, and none for a requirement under review, which is counted', () => {
    const made = view(
      brief(
        ['m_gap', 'must', []],
        ['m_review', 'must', ['f_acme-forms'], 'backed', { needsReview: true }],
        ['n_review', 'nice', ['f_old-a'], null, { needsReview: true }],
        ['m_ok', 'must', ['f_now-a'], 'backed'],
      ),
    );
    expect(made.toCheck).toBe(2);
    expect(allLines(made).flatMap((line) => line.links.map((link) => link.requirementId))).toEqual(['m_ok']);
    expect(view(brief(['m_ok', 'must', ['f_now-a'], 'backed'])).toCheck).toBe(0);
  });

  it('keeps a role nothing was picked for as one line, and says which step took each line', () => {
    const made = view(brief(['m1', 'must', ['f_acme-forms', 'f_acme-checkout'], 'backed'], ['d1', 'duty', ['f_tide-docs']]));
    expect(made.roles.map((role) => [role.id, role.mode, role.lines.map((line) => [line.factId, line.why])])).toEqual([
      // "Always show" brings r_now in; the fill then takes its unlinked fact.
      ['r_now', 'full', [['f_now-counts', 'always'], ['f_now-a', 'fill']]],
      ['r_acme', 'full', [['f_acme-checkout', 'must'], ['f_acme-forms', 'linked']]],
      ['r_old', 'line', []],
    ]);
    expect(made.projects.map((project) => [project.id, project.lines.map((line) => [line.factId, line.why])])).toEqual([['p_tide', [['f_tide-docs', 'linked']]]]);
    expect(made.counts).toMatchObject({ lines: 5, rolesFull: 2, roles: 3, projects: 1 });
  });

  it('keeps the links of a fact marked "always show"', () => {
    const made = view(brief(['m1', 'must', ['f_now-counts'], 'partly']));
    expect(lineOf(made, 'f_now-counts')).toMatchObject({ why: 'always', links: [{ requirementId: 'm1', mark: 'partly' }] });
    expect(made.master).toBe(false);
  });

  it('says when projects stand above experience, and only then', () => {
    const first = view(brief(['m1', 'must', ['f_tide-docs'], 'backed'], ['m2', 'must', ['f_tide-components']], ['m3', 'must', ['f_acme-forms']]));
    expect(first.projectsFirst).toBe(true);
    expect(view(brief(['m1', 'must', ['f_tide-docs'], 'backed'], ['m3', 'must', ['f_acme-forms']])).projectsFirst).toBe(false);
    // No roles at all: there is no experience section to stand above.
    const noRoles: Bank = { ...bank(), roles: [], facts: bank().facts.filter((held) => held.parent.startsWith('p_')) };
    expect(view(brief(['m1', 'must', ['f_tide-docs'], 'backed']), { bank: noRoles }).projectsFirst).toBe(false);
  });

  it('gives the skills with a fact a CV may use, in the job\'s spelling, and the others as left out', () => {
    const made = view(undefined, { post: 'We use React.js and TypeScript.' });
    expect(made.skills).toEqual([
      { name: 'React', shownAs: 'React.js' },
      { name: 'TypeScript', shownAs: 'TypeScript' },
      { name: 'Next.js', shownAs: 'Next.js' },
    ]);
    // Figma has no fact; Kubernetes has only a fact marked "not for CVs".
    expect(made.skillsLeftOut).toEqual(['Figma', 'Kubernetes']);
    expect(made.counts.skills).toBe(3);
  });

  it('never gives the version object out: no stand-in time or template in the result', () => {
    const text = JSON.stringify(view(brief(['m1', 'must', ['f_acme-forms'], 'backed'])));
    expect(text).not.toContain('not kept');
    for (const key of ['bankVersionAt', 'template', 'pageBudget', 'touch', 'revision', 'waivers']) expect(text).not.toContain(`"${key}"`);
  });

  it('changes neither the bank nor the brief', () => {
    const held = deepFreeze(bank());
    const of = deepFreeze(brief(['m1', 'must', ['f_acme-forms', 'f_gone'], 'backed'], ['n1', 'nice', ['f_tide-docs']]));
    expect(() => proposalView({ bank: held, brief: of, post: 'React.js', title: 'Frontend Engineer' })).not.toThrow();
  });

  it('over seeded banks and briefs: every pick is a line, no line is dropped, and no link carries a mark the evidence in force does not', () => {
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
    let views = 0;
    let unjudged = 0;

    for (let run = 0; run < 250; run += 1) {
      const roles: Bank['roles'] = Array.from({ length: upTo(4) }, (_, at) => {
        const start = month();
        return { id: `r_${at}`, employer: `Employer ${at}`, title: 'Developer', start, end: random() < 0.3 ? 'present' : start, kind: 'employee', stack: [] };
      });
      const projects: Bank['projects'] = Array.from({ length: upTo(3) }, (_, at) => ({ id: `p_${at}`, name: `Project ${at}`, tagline: '', date: pick(['2024', '2025-06', undefined]), stack: [] }));
      const parents = [...roles.map((role) => role.id), ...projects.map((project) => project.id)];
      const facts: Fact[] =
        parents.length === 0 ? [] : Array.from({ length: upTo(12) }, (_, at) => fact(`f_${at}`, pick(parents), upTo(3), { skills: some(['React', 'TS', 'Figma'], 0.2), flags: pick([{}, {}, {}, { alwaysShow: true }, { notForCv: true }]) }));
      const factIds = facts.map((held) => held.id);
      const held: Bank = { ...bank(), roles, projects, facts, headlines: some(['Frontend engineer', 'Product engineer'], 0.6), summaries: some([{ id: 's_a', text: 'Builds things people use.', factIds: [] }], 0.6) };
      const requirements: Requirement[] = Array.from({ length: upTo(6) }, (_, at) => ({
        id: `q_${at}`,
        kind: pick(['must', 'must', 'nice', 'duty'] as const),
        label: `q_${at}`,
        quote: pick(['Strong React.js', 'TS', 'Works well with others']),
        skills: [],
        ...(random() < 0.15 ? { needsReview: true } : {}),
      }));
      const evidence: Evidence[] = some(requirements, 0.8).map((requirement) => {
        const linked = some([...factIds, 'f_gone'], 0.3);
        return { requirementId: requirement.id, factIds: linked, strength: linked.length === 0 ? 'gap' : pick(['backed', 'partly', 'gap', null] as const) };
      });
      const of: Brief = { requirements, knockouts: [], evidence };
      const made = proposalView({ bank: deepFreeze(held), brief: deepFreeze(of), post: pick(['', 'React.js and TS']), title: pick(['Frontend Engineer', '']) });

      const usable = facts.filter((item) => !item.flags.notForCv);
      if (usable.length === 0) {
        expect(made).toBeNull();
        continue;
      }
      if (!made) throw new Error('expected a view');
      views += 1;
      const picks = rankFacts(held, of);
      const lines = allLines(made);
      expect(made.counts.cantShow).toBe(0);
      expect(lines.map((line) => line.factId).sort()).toEqual(picks.map((item) => item.factId).sort());
      expect(made.counts.lines).toBe(lines.length);
      for (const role of made.roles) expect(role.mode === 'full').toBe(role.lines.length > 0);
      for (const project of made.projects) expect(project.lines.length).toBeGreaterThan(0);

      const inForce = new Map(resolveEvidence(of, held).evidence.map((entry) => [entry.requirementId, entry]));
      const open = new Map(requirements.filter((requirement) => !requirement.needsReview).map((requirement) => [requirement.id, requirement]));
      for (const line of lines) {
        const held = usable.find((item) => item.id === line.factId);
        expect(line.text).toBe(held?.text);
        // The line's links are exactly the open requirements whose evidence in force holds the fact.
        expect(line.links.map((link) => link.requirementId)).toEqual([...open.keys()].filter((id) => inForce.get(id)?.factIds.includes(line.factId)));
        for (const link of line.links) {
          const entry = inForce.get(link.requirementId);
          // Backed or partly only where the evidence in force says exactly that; all else is not decided.
          expect(link.mark).toBe(entry?.strength === 'backed' || entry?.strength === 'partly' ? entry.strength : null);
          expect(link.kind).toBe(open.get(link.requirementId)?.kind);
          if (link.mark === null) unjudged += 1;
        }
      }
      expect(made.counts.undecided).toBe(lines.filter((line) => line.links.some((link) => link.mark === null)).length);
      expect(made.master).toBe(lines.every((line) => line.links.length === 0));
      expect(made.toCheck).toBe(requirements.length - open.size);
    }
    // The run is not vacuous.
    expect(views).toBeGreaterThan(150);
    expect(unjudged).toBeGreaterThan(50);
  });
});
