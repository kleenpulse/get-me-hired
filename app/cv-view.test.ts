import { describe, expect, it } from 'vitest';
import type { Bank } from '@/core/bank';
import type { Brief } from '@/core/brief';
import { cvProblems, NO_TEMPLATE, type CvVersion } from '@/core/cv';
import { proposeVersion } from '@/core/cv-propose';
import { briefOf, deepFreeze, proposalBank } from '@/fixtures/proposal';
import { drawnProposal, versionView, type DrawnCv, type DrawnLine, type VersionView } from './cv-view';
import { proposalView } from './proposal-view';

// A CV version as a card draws it (FR-14.1, FRD D24): read against the bank and
// the evidence in force, every time. Nobody here is real.

const AT = '2026-12-04T10:00:00.000Z';
const TITLE = 'Frontend Engineer';

/** The version the app proposes for a brief, with a real time: what the Save button stores. */
const made = (brief: Brief | undefined, bank: Bank = proposalBank()): CvVersion =>
  proposeVersion({ bank, brief, post: '', title: TITLE, at: AT, template: NO_TEMPLATE, pageBudget: 1, touch: 'choose-order' }).version;

const linesOf = (cv: DrawnCv): DrawnLine[] => [...cv.roles, ...cv.projects].flatMap((entry) => entry.lines);
const lineSaying = (view: VersionView, factId: string): DrawnLine | undefined => linesOf(view.cv).find((line) => line.text === `Did a thing (${factId}).`);
const marksOf = (line: DrawnLine | undefined) => (line?.links ?? []).map((link) => [link.requirementId, link.mark]);
/**
 * A drawn CV without the list keys and the proposal's own "why": what a reader sees. Of a skill's proof, only
 * whether the card says it has no fact a CV may use.
 */
const seen = (cv: DrawnCv) => {
  const lines = (held: readonly DrawnLine[]) => held.map(({ text, words, links }) => ({ text, words, links }));
  return {
    ...cv,
    // Where an entry stands in the version is for edit mode, never read.
    skills: cv.skills.map(({ name, shownAs, proof }) => ({ name, shownAs, noProof: proof?.facts === 0 })),
    roles: cv.roles.map(({ key: _key, at: _at, held: _held, lines: held, ...role }) => ({ ...role, lines: lines(held) })),
    projects: cv.projects.map(({ key: _key, at: _at, lines: held, ...project }) => ({ ...project, lines: lines(held) })),
  };
};

const BRIEFS: [string, Brief | undefined][] = [
  ['no brief: the whole bank', undefined],
  ['links, none judged', briefOf(['q1', 'must', ['f_acme-checkout']], ['q2', 'nice', ['f_tide-components', 'f_acme-checkout']])],
  ['links with marks', briefOf(['q1', 'must', ['f_acme-checkout'], 'backed'], ['q2', 'must', ['f_tide-components', 'f_tide-docs'], 'partly'], ['q3', 'duty', []])],
  ['projects ahead of roles', briefOf(['q1', 'must', ['f_tide-components'], 'backed'], ['q2', 'must', ['f_tide-docs'], 'backed'], ['q3', 'nice', ['f_acme-forms']])],
];

describe('a version the button saved, drawn again', () => {
  it.each(BRIEFS)('reads as the proposal it was saved from (%s)', (_name, brief) => {
    const bank = proposalBank();
    const view = versionView(made(brief), bank, brief);
    const proposal = proposalView({ bank, brief, post: '', title: TITLE });
    if (!proposal) throw new Error('expected a proposal');
    expect(seen(view.cv)).toEqual(seen(drawnProposal(proposal)));
    expect(view.counts).toMatchObject({ lines: proposal.counts.lines, rolesFull: proposal.counts.rolesFull, roles: proposal.counts.roles, projects: proposal.counts.projects, skills: proposal.counts.skills });
    expect(view.counts).toMatchObject({ undecided: proposal.counts.undecided, cantShow: 0, gone: 0, rewords: 0 });
    expect(view.problems).toBe(0);
    expect(linesOf(view.cv).every((line) => line.words === 'master')).toBe(true);
  });

  it('gives the version’s own time, the one the bank was read at', () => {
    expect(versionView(made(undefined), proposalBank(), undefined).madeAt).toBe(AT);
  });

  it('holds no word of soundness: only what is drawn, the time, a count of problems and the counts', () => {
    const view = versionView(made(undefined), proposalBank(), undefined);
    expect(Object.keys(view).sort()).toEqual(['changes', 'counts', 'cv', 'goneEntries', 'heldBack', 'madeAt', 'offCv', 'problems']);
    expect(JSON.stringify(view)).not.toMatch(/sound|checked|valid|"ok"|safe/i);
  });
});

describe('a line’s links are the evidence in force, never the version’s own record', () => {
  const saved = briefOf(['q1', 'must', ['f_acme-checkout'], 'backed'], ['q2', 'nice', ['f_acme-forms']]);

  it('shows the user’s mark on each requirement, and an unjudged link as not decided', () => {
    const view = versionView(made(saved), proposalBank(), saved);
    expect(marksOf(lineSaying(view, 'f_acme-checkout'))).toEqual([['q1', 'backed']]);
    expect(marksOf(lineSaying(view, 'f_acme-forms'))).toEqual([['q2', null]]);
    expect(view.counts.undecided).toBe(1);
  });

  it('follows the evidence after the save: a mark changed, a link taken away, a link added', () => {
    const cv = made(saved);
    const later = briefOf(['q1', 'must', ['f_acme-checkout'], 'partly'], ['q2', 'nice', []], ['q3', 'must', ['f_acme-forms', 'f_now-a'], 'backed']);
    const view = versionView(cv, proposalBank(), later);
    expect(marksOf(lineSaying(view, 'f_acme-checkout'))).toEqual([['q1', 'partly']]);
    // q2's link is gone though the version still records it; q3 is new though the version never heard of it.
    expect(marksOf(lineSaying(view, 'f_acme-forms'))).toEqual([['q3', 'backed']]);
    expect(marksOf(lineSaying(view, 'f_now-a'))).toEqual([['q3', 'backed']]);
  });

  it('changes nothing on screen when only `backs` changes', () => {
    const cv = made(saved);
    const rewritten: CvVersion = {
      ...cv,
      roles: cv.roles.map((role) => ({ ...role, facts: role.facts.map((line) => ({ ...line, backs: ['q9', 'q1', 'q2'] })) })),
      projects: cv.projects.map((project) => ({ ...project, facts: project.facts.map((line) => ({ ...line, backs: [] })) })),
    };
    expect(versionView(rewritten, proposalBank(), saved)).toEqual(versionView(cv, proposalBank(), saved));
  });

  it('gives no link for a requirement under review, and none with no brief', () => {
    const review = briefOf(['q1', 'must', ['f_acme-checkout'], 'backed', { needsReview: true }]);
    expect(marksOf(lineSaying(versionView(made(saved), proposalBank(), review), 'f_acme-checkout'))).toEqual([]);
    const none = versionView(made(saved), proposalBank(), undefined);
    expect(linesOf(none.cv).every((line) => line.links.length === 0)).toBe(true);
    expect(none.cv.noLinks).toBe(true);
  });

  it('lists the links in the brief’s order', () => {
    const brief = briefOf(['q2', 'nice', ['f_acme-checkout']], ['q1', 'must', ['f_acme-checkout'], 'backed']);
    expect(marksOf(lineSaying(versionView(made(brief), proposalBank(), brief), 'f_acme-checkout'))).toEqual([
      ['q2', null],
      ['q1', 'backed'],
    ]);
  });
});

describe('a version read against a bank that changed since', () => {
  const without = (bank: Bank, factId: string): Bank => ({ ...bank, facts: bank.facts.filter((fact) => fact.id !== factId) });

  it('counts a line whose fact is gone, never drops it quietly, and counts problems', () => {
    const cv = made(undefined);
    const before = versionView(cv, proposalBank(), undefined);
    const after = versionView(cv, without(proposalBank(), 'f_acme-forms'), undefined);
    expect(after.counts.cantShow).toBe(1);
    expect(after.counts.lines).toBe(before.counts.lines - 1);
    expect(lineSaying(after, 'f_acme-forms')).toBeUndefined();
    expect(after.problems).toBeGreaterThan(0);
  });

  it('counts a line whose fact was marked not for CVs', () => {
    const bank = proposalBank();
    const marked: Bank = { ...bank, facts: bank.facts.map((fact) => (fact.id === 'f_old-a' ? { ...fact, flags: { notForCv: true } } : fact)) };
    const view = versionView(made(undefined), marked, undefined);
    expect(view.counts.cantShow).toBe(1);
    expect(view.problems).toBeGreaterThan(0);
  });

  it('counts a role and a project the bank no longer holds, with their lines out of the lines', () => {
    const bank = proposalBank();
    const cv = made(undefined);
    const fewer: Bank = { ...bank, roles: bank.roles.filter((role) => role.id !== 'r_old'), projects: bank.projects.filter((project) => project.id !== 'p_lint') };
    const view = versionView(cv, fewer, undefined);
    expect(view.counts.gone).toBe(2);
    expect(view.cv.roles.map((role) => role.employer)).toEqual(['Self', 'Acme']);
    expect(view.cv.projects.map((project) => project.name)).toEqual(['Tide Chart']);
    expect(view.problems).toBeGreaterThan(0);
  });

  it('prints the bank’s words as they are now, never a copy', () => {
    const bank = proposalBank();
    const reworded: Bank = { ...bank, facts: bank.facts.map((fact) => (fact.id === 'f_now-a' ? { ...fact, text: 'New words for the same fact.' } : fact)) };
    const view = versionView(made(undefined), reworded, undefined);
    expect(linesOf(view.cv).some((line) => line.text === 'New words for the same fact.')).toBe(true);
    expect(lineSaying(view, 'f_now-a')).toBeUndefined();
  });

  it('asks cvProblems at every build, against the bank it is given', () => {
    const cv = made(undefined);
    const banks = [proposalBank(), without(proposalBank(), 'f_acme-forms'), { ...proposalBank(), headlines: [] }];
    for (const bank of banks) expect(versionView(cv, bank, undefined).problems).toBe(cvProblems(cv, bank).length);
    expect(versionView(cv, banks[2], undefined).problems).toBeGreaterThan(0);
  });

  it('with no bank at all, shows nothing, counts everything as gone, and does not throw', () => {
    const cv = made(undefined);
    for (const bank of [null, undefined]) {
      const view = versionView(cv, bank, undefined);
      expect(linesOf(view.cv)).toEqual([]);
      expect(view.counts.gone).toBe(cv.roles.length + cv.projects.length);
      expect(view.cv.summary).toBeNull();
      expect(view.problems).toBeGreaterThan(0);
    }
  });
});

describe('words that are not the bank’s own', () => {
  const withLines = (): CvVersion => {
    const cv = made(undefined);
    return {
      ...cv,
      touch: 'reword',
      roles: cv.roles.map((role) =>
        role.id === 'r_acme'
          ? {
              ...role,
              facts: [
                { factIds: ['f_acme-checkout'], text: 'Rebuilt the checkout.', backs: [] },
                { factIds: [], text: 'I also mentor two juniors.', writtenByUser: true, backs: [] },
                { factIds: ['f_acme-forms'], backs: [] },
              ],
            }
          : role.id === 'r_old'
            ? { ...role, facts: role.facts.map((line) => ({ ...line, text: 'Kept the old site running.' })) }
            : role,
      ),
    };
  };

  it('names a reword as a reword, and a line marked as the user’s as theirs', () => {
    const view = versionView(withLines(), proposalBank(), briefOf(['q1', 'must', ['f_acme-checkout'], 'backed']));
    const acme = view.cv.roles.find((role) => role.employer === 'Acme');
    expect(acme?.lines.map((line) => [line.text, line.words])).toEqual([
      ['Rebuilt the checkout.', 'reword'],
      ['I also mentor two juniors.', 'user'],
      ['Did a thing (f_acme-forms).', 'master'],
    ]);
    // Two rewords and one line of the user's: the count is of rewords only.
    expect(view.counts.rewords).toBe(2);
    expect(linesOf(view.cv).filter((line) => line.words === 'user')).toHaveLength(1);
    // A reword keeps its fact's links; a line with no fact has none.
    expect(marksOf(acme?.lines[0])).toEqual([['q1', 'backed']]);
    expect(marksOf(acme?.lines[1])).toEqual([]);
  });

  it('says when the summary is the file’s own text, and shows none when the bank’s is gone', () => {
    const cv = made(undefined);
    const own = versionView({ ...cv, summary: { from: 'written', text: 'I build calm software.' } }, proposalBank(), undefined);
    expect([own.cv.summary, own.cv.summaryOwn]).toEqual(['I build calm software.', true]);
    const banks = versionView(cv, proposalBank(), undefined);
    expect([banks.cv.summary, banks.cv.summaryOwn]).toEqual(['Frontend engineer who ships checkout flows.', false]);
    const gone = versionView(cv, { ...proposalBank(), summaries: [] }, undefined);
    expect([gone.cv.summary, gone.cv.summaryOwn]).toEqual([null, false]);
    const empty = versionView({ ...cv, summary: { from: 'written', text: '' } }, proposalBank(), undefined);
    expect([empty.cv.summary, empty.cv.summaryOwn]).toEqual([null, false]);
  });
});

describe('what the view leaves alone', () => {
  it('changes neither the version, the bank nor the brief', () => {
    const brief = deepFreeze(briefOf(['q1', 'must', ['f_acme-checkout'], 'backed']));
    const bank = deepFreeze(proposalBank());
    const cv = deepFreeze(made(brief, bank));
    expect(() => versionView(cv, bank, brief)).not.toThrow();
  });

  it('puts projects first only when the version’s sections do', () => {
    const cv = made(undefined);
    expect(versionView(cv, proposalBank(), undefined).cv.projectsFirst).toBe(false);
    const swapped: CvVersion = { ...cv, sections: ['summary', 'projects', 'experience', 'skills', 'education', 'awards'] };
    expect(versionView(swapped, proposalBank(), undefined).cv.projectsFirst).toBe(true);
    // A version with no projects section has none to put first.
    const none: CvVersion = { ...cv, sections: ['summary', 'experience', 'skills'] };
    expect(versionView(none, proposalBank(), undefined).cv.projectsFirst).toBe(false);
  });

  it('shows each skill as the version spells it, with the bank’s own name kept beside it', () => {
    const skills = [
      { name: 'React', shownAs: 'React.js' },
      { name: 'TypeScript', shownAs: 'TypeScript' },
    ];
    const view = versionView({ ...made(undefined), skills }, proposalBank(), undefined);
    expect(view.cv.skills.map(({ name, shownAs }) => ({ name, shownAs }))).toEqual(skills);
    expect(view.counts.skills).toBe(2);
  });

  it('counts education and awards only for a version that has the section', () => {
    const cv = made(undefined);
    expect(versionView(cv, proposalBank(), undefined).cv.order.at(-1)).toEqual({ kind: 'fixed', education: 1, awards: 1 });
    const fewer: CvVersion = { ...cv, sections: cv.sections.filter((section) => section !== 'education' && section !== 'awards') };
    expect(versionView(fewer, proposalBank(), undefined).cv.order.some((section) => section.kind === 'fixed')).toBe(false);
  });
});

describe('the sections a card draws (E2a)', () => {
  const kinds = (cv: DrawnCv) => cv.order.map((section) => (section.kind === 'fixed' ? `fixed:${section.education}/${section.awards}` : section.kind));

  it('draws the sections in the version’s order, education and awards as one sentence when next to each other', () => {
    const cv: CvVersion = { ...made(undefined), sections: ['skills', 'experience', 'summary', 'projects', 'awards', 'education'] };
    expect(kinds(versionView(cv, proposalBank(), undefined).cv)).toEqual(['skills', 'experience', 'summary', 'projects', 'fixed:1/1']);
  });

  it('draws education and awards apart at their own places, each with today’s sentence', () => {
    const cv: CvVersion = { ...made(undefined), sections: ['summary', 'education', 'experience', 'projects', 'skills', 'awards'] };
    expect(kinds(versionView(cv, proposalBank(), undefined).cv)).toEqual(['summary', 'fixed:1/0', 'experience', 'projects', 'skills', 'fixed:0/1']);
  });

  it('draws a proposal as before: an empty summary and empty skills keep their slots, at their places', () => {
    const noSummary = { ...proposalBank(), summaries: [] };
    const proposal = proposalView({ bank: noSummary, brief: undefined, post: '', title: TITLE });
    if (!proposal) throw new Error('expected a proposal');
    expect(proposal.sections).not.toContain('summary');
    expect(kinds(drawnProposal(proposal))).toEqual(['summary', 'experience', 'projects', 'skills', 'fixed:1/1']);
    expect(drawnProposal(proposal).summary).toBeNull();

    const noSkills: Bank = { ...proposalBank(), facts: proposalBank().facts.map((fact) => ({ ...fact, skills: [] })) };
    const bare = proposalView({ bank: noSkills, brief: undefined, post: '', title: TITLE });
    if (!bare) throw new Error('expected a proposal');
    expect(bare.sections).not.toContain('skills');
    expect(kinds(drawnProposal(bare))).toEqual(['summary', 'experience', 'projects', 'skills', 'fixed:1/1']);
  });

  it('puts an empty summary slot first in a proposal with projects first, as today', () => {
    const bank = { ...proposalBank(), summaries: [] };
    const brief = briefOf(['q1', 'must', ['f_tide-components'], 'backed'], ['q2', 'must', ['f_tide-docs'], 'backed']);
    const proposal = proposalView({ bank, brief, post: '', title: TITLE });
    if (!proposal) throw new Error('expected a proposal');
    expect(kinds(drawnProposal(proposal))).toEqual(['summary', 'projects', 'experience', 'skills', 'fixed:1/1']);
  });

  it('draws a proposal from a bank with education and no award with today’s one sentence', () => {
    const proposal = proposalView({ bank: { ...proposalBank(), awards: [] }, brief: undefined, post: '', title: TITLE });
    if (!proposal) throw new Error('expected a proposal');
    expect(kinds(drawnProposal(proposal)).at(-1)).toBe('fixed:1/0');
  });

  it('draws a listed summary with nothing in it as its "none" slot', () => {
    const cv: CvVersion = { ...made(undefined), summary: { from: 'written', text: '' } };
    const view = versionView(cv, proposalBank(), undefined);
    expect(kinds(view.cv)[0]).toBe('summary');
    expect(view.cv.summary).toBeNull();
    expect(view.offCv).toEqual([]);
  });

  it('names a section the version doesn’t list that holds something, with its count, and draws none of it', () => {
    const base = made(undefined);
    const cv: CvVersion = { ...base, sections: base.sections.filter((section) => section !== 'projects' && section !== 'summary') };
    const view = versionView(cv, proposalBank(), undefined);
    expect(view.offCv).toEqual([
      { section: 'summary', count: 1 },
      { section: 'projects', count: 3 },
    ]);
    expect(view.cv.projects).toEqual([]);
    expect(view.cv.summary).toBeNull();
    expect(kinds(view.cv)).toEqual(['experience', 'skills', 'fixed:1/1']);
    expect(view.counts).toMatchObject({ projects: 0, lines: 5 });
  });

  it('counts a role in one line, and a role or project with no line that can be shown, as one line', () => {
    const base = made(undefined);
    const cv: CvVersion = {
      ...base,
      sections: base.sections.filter((section) => section !== 'experience' && section !== 'projects'),
      roles: base.roles.map((role) => (role.id === 'r_old' ? { ...role, mode: 'line' as const, facts: [] } : role)),
      projects: base.projects.map((project) => (project.id === 'p_lint' ? { ...project, facts: [] } : project)),
    };
    expect(versionView(cv, proposalBank(), undefined).offCv).toEqual([
      { section: 'experience', count: 2 + 2 + 1 },
      { section: 'projects', count: 2 + 1 },
    ]);
  });

  it('counts a line that can’t be shown and a project the bank lost once, as such, also in a section not listed', () => {
    const base = made(undefined);
    const bank = proposalBank();
    const cv: CvVersion = {
      ...base,
      sections: base.sections.filter((section) => section !== 'projects'),
      projects: [...base.projects.map((project) => (project.id === 'p_tide' ? { ...project, facts: [...project.facts, { factIds: ['f_nobody'], backs: [] }] } : project)), { id: 'p_gone', facts: [] }],
    };
    const view = versionView(cv, bank, undefined);
    expect(view.counts).toMatchObject({ cantShow: 1, gone: 1 });
    expect(view.offCv).toEqual([{ section: 'projects', count: 3 }]);
  });

  it('splits the change count by the sections listed, and the parts add up to the master', () => {
    const base = made(undefined);
    const cv: CvVersion = { ...base, sections: base.sections.filter((section) => section !== 'projects') };
    const view = versionView(cv, proposalBank(), undefined);
    const { masterLines, onPage, inOffSections, inText, leftOut } = view.changes;
    expect(view.changes).toEqual({ masterLines: 8, onPage: 5, inOffSections: 3, inText: 0, leftOut: 0, moved: 0 });
    expect(onPage + inOffSections + inText + leftOut).toBe(masterLines);
    // On the page: the drawn lines that are master lines.
    expect(onPage).toBe(linesOf(view.cv).length);
  });

  it('says what the bank holds for a skill: facts a CV may use, or those kept off CVs', () => {
    const cv: CvVersion = {
      ...made(undefined),
      skills: [
        { name: 'React', shownAs: 'React' },
        { name: 'Figma', shownAs: 'Figma' },
        { name: 'Kubernetes', shownAs: 'Kubernetes' },
        { name: 'Rust', shownAs: 'Rust' },
      ],
    };
    expect(versionView(cv, proposalBank(), undefined).cv.skills.map((skill) => [skill.name, skill.proof])).toEqual([
      ['React', { facts: 2, notForCv: 0 }],
      ['Figma', { facts: 0, notForCv: 0 }],
      ['Kubernetes', { facts: 0, notForCv: 1 }],
      ['Rust', undefined],
    ]);
  });
});

describe('what a section not listed, or listed and empty, draws and counts (E2a)', () => {
  const kinds = (cv: DrawnCv) => cv.order.map((section) => (section.kind === 'fixed' ? `fixed:${section.education}/${section.awards}` : section.kind));

  it('draws nothing for an empty experience, projects, education or awards section, listed or not', () => {
    const base = made(undefined);
    const bank = { ...proposalBank(), education: [] };
    const cv: CvVersion = { ...base, projects: [], sections: ['summary', 'experience', 'skills', 'education', 'projects', 'awards'] };
    const view = versionView(cv, bank, undefined);
    // Education is listed but the bank holds none; projects are listed but hold none: awards stand alone.
    expect(kinds(view.cv)).toEqual(['summary', 'experience', 'skills', 'fixed:0/1']);
    expect(view.offCv).toEqual([]);
  });

  it('keeps education and awards apart when a section that draws nothing stands between them', () => {
    const base = made(undefined);
    const cv: CvVersion = { ...base, projects: [], sections: ['summary', 'experience', 'skills', 'education', 'projects', 'awards'] };
    expect(kinds(versionView(cv, proposalBank(), undefined).cv)).toEqual(['summary', 'experience', 'skills', 'fixed:1/0', 'fixed:0/1']);
  });

  it('gives a summary slot, and names nothing, for a summary not listed that gives no words', () => {
    const base = made(undefined);
    const cv: CvVersion = { ...base, summary: { from: 's_gone', text: '' }, sections: base.sections.filter((section) => section !== 'summary') };
    const view = versionView(cv, proposalBank(), undefined);
    expect(kinds(view.cv)[0]).toBe('summary');
    expect(view.cv.summary).toBeNull();
    expect(view.offCv).toEqual([]);
  });

  it('draws no role and no skill from a section not listed', () => {
    const base = made(undefined);
    const cv: CvVersion = { ...base, sections: base.sections.filter((section) => section !== 'experience' && section !== 'skills') };
    const view = versionView(cv, proposalBank(), undefined);
    expect(view.cv.roles).toEqual([]);
    expect(view.cv.skills).toEqual([]);
    expect(view.counts).toMatchObject({ roles: 0, rolesFull: 0, skills: 0, lines: 3 });
    expect(view.offCv.map((off) => off.section)).toEqual(['experience', 'skills']);
  });

  it('adds up when a reword holds master facts', () => {
    const base = made(undefined);
    const reword = { factIds: ['f_acme-checkout', 'f_acme-forms'], text: 'Built checkout and forms.', backs: [] };
    const cv: CvVersion = { ...base, touch: 'reword', roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: [reword] } : role)) };
    const changes = versionView(cv, proposalBank(), undefined).changes;
    expect(changes).toEqual({ masterLines: 8, onPage: 6, inOffSections: 0, inText: 2, leftOut: 0, moved: 0 });
  });
});

describe('where each part stands, for edit mode (E2b1)', () => {
  it('gives each drawn line, role and project its place in the version, not on screen', () => {
    const base = made(undefined);
    const cv: CvVersion = { ...base, sections: ['summary', 'projects', 'experience', 'skills', 'education', 'awards'] };
    const view = versionView(cv, proposalBank(), undefined);
    expect(view.cv.roles.map((role) => role.at)).toEqual(cv.roles.map((role, index) => ({ entry: 'role', index, id: role.id })));
    expect(view.cv.projects.map((project) => project.at)).toEqual(cv.projects.map((project, index) => ({ entry: 'project', index, id: project.id })));
    const acme = view.cv.roles.find((role) => role.employer === 'Acme');
    expect(acme?.lines.map((line) => line.at)).toEqual([
      { entry: 'role', index: 1, id: 'r_acme', line: 0, factIds: ['f_acme-checkout'] },
      { entry: 'role', index: 1, id: 'r_acme', line: 1, factIds: ['f_acme-forms'] },
    ]);
  });

  it('a line that can’t be shown keeps its place, with why', () => {
    const base = made(undefined);
    const odd = [
      { factIds: ['f_nobody'], backs: [] },
      { factIds: ['f_acme-private'], backs: [] },
      { factIds: [], writtenByUser: true, backs: [] },
      { factIds: ['f_acme-checkout', 'f_acme-forms'], backs: [] },
    ];
    const cv: CvVersion = { ...base, roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: odd } : role)) };
    const view = versionView(cv, proposalBank(), undefined);
    expect(view.heldBack.map((held) => [held.at.line, held.why])).toEqual([
      [0, 'gone'],
      [1, 'not-for-cv'],
      [2, 'own-words'],
      [3, 'shape'],
    ]);
    expect(view.counts.cantShow).toBe(4);
  });

  it('names a role or project the bank lost by its place', () => {
    const base = made(undefined);
    const cv: CvVersion = { ...base, projects: [...base.projects, { id: 'p_gone', facts: [] }] };
    expect(versionView(cv, proposalBank(), undefined).goneEntries).toEqual([{ at: { entry: 'project', index: 2, id: 'p_gone' } }]);
  });

  it('draws and counts none of the lines a role shown as one line still holds, and says how many', () => {
    const base = made(undefined);
    const cv: CvVersion = { ...base, roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, mode: 'line' as const } : role)) };
    const view = versionView(cv, proposalBank(), undefined);
    const acme = view.cv.roles.find((role) => role.employer === 'Acme');
    expect(acme).toMatchObject({ mode: 'line', lines: [], held: 2 });
    expect(view.counts.lines).toBe(6);
    expect(view.heldBack).toEqual([]);
    // Their facts are left out of the change count: no page prints them.
    expect(view.changes).toMatchObject({ masterLines: 8, onPage: 6, leftOut: 2 });
    expect(view.changes.onPage).toBe(linesOf(view.cv).length);
  });
});

describe('held back and lost, by kind (E2b1)', () => {
  it('a reword over a fact the bank lost is held back for its own words', () => {
    const base = made(undefined);
    const reword = { factIds: ['f_nobody'], text: 'Built a thing.', backs: [] };
    const cv: CvVersion = { ...base, touch: 'reword', roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: [reword] } : role)) };
    expect(versionView(cv, proposalBank(), undefined).heldBack.map((held) => held.why)).toEqual(['own-words']);
  });

  it('names a role the bank lost by its place, as a project', () => {
    const base = made(undefined);
    const cv: CvVersion = { ...base, roles: [...base.roles, { id: 'r_gone', mode: 'line', facts: [] }] };
    expect(versionView(cv, proposalBank(), undefined).goneEntries).toEqual([{ at: { entry: 'role', index: 3, id: 'r_gone' } }]);
  });
});

describe('where each skill stands, for edit mode (E2b2)', () => {
  it('gives each drawn skill its place in the version, a skill named twice included, and one the bank lost', () => {
    const bank = proposalBank();
    const cv = made(undefined, bank);
    const first = cv.skills[0];
    if (!first) throw new Error('the fixture proposes skills');
    const twice: CvVersion = { ...cv, skills: [...cv.skills, { ...first }, { name: 'Cobol', shownAs: 'Cobol' }] };
    const view = versionView(twice, bank, undefined);
    expect(view.cv.skills.map((skill) => skill.at)).toEqual(twice.skills.map((skill, index) => ({ index, name: skill.name })));
    expect(view.cv.skills.at(-1)).toEqual({ name: 'Cobol', shownAs: 'Cobol', at: { index: twice.skills.length - 1, name: 'Cobol' } });
  });
});
