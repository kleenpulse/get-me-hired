import { describe, expect, it } from 'vitest';
import type { Bank } from './bank';
import { cvProblemList, cvProblems, readCv, writeCv, type CvLine, type CvSection, type CvVersion } from './cv';
import {
  addsNoProblem,
  changeCount,
  hideLine,
  hideSection,
  hideSkill,
  masterVersion,
  moveLine,
  moveProject,
  moveSection,
  moveSkill,
  oneLineOnly,
  putOn,
  setHeadline,
  setSummary,
  showFact,
  showSection,
  showSkill,
  spellSkill,
  swapLine,
  takeOff,
  type EditCv,
  type EntryAt,
  type LineAt,
} from './cv-edit';
import { briefOf, deepFreeze, fact, proposalBank } from '@/fixtures/proposal';

// Adjusting a CV version by hand, and its distance from the master CV (FR-14.10, FR-14.11, FR-16.3, FR-16.5).
// Nobody here is real. Newest first the fixture's roles are r_now, r_acme, r_old.

const AT = '2026-12-05T10:00:00.000Z';

const master = (bank: Bank = proposalBank()): CvVersion => {
  const version = masterVersion(bank, AT);
  if (!version) throw new Error('the fixture bank has facts a CV may use');
  return version;
};

const ok = (result: EditCv): CvVersion => {
  if (result.kind !== 'ok') throw new Error(`refused: ${result.code}`);
  return result.cv;
};
const code = (result: EditCv) => (result.kind === 'invalid' ? result.code : 'ok');

/** The address of a line as the version shows it. */
const lineAt = (cv: CvVersion, entry: 'role' | 'project', id: string, line: number): LineAt => {
  const list = entry === 'role' ? cv.roles : cv.projects;
  const index = list.findIndex((held) => held.id === id);
  const held = list[index];
  if (!held) throw new Error(`no ${entry} ${id}`);
  return { entry, index, id, line, factIds: [...(held.facts[line]?.factIds ?? [])] };
};
const entryAt = (cv: CvVersion, entry: 'role' | 'project', id: string): EntryAt => ({ entry, index: (entry === 'role' ? cv.roles : cv.projects).findIndex((held) => held.id === id), id });
const factsOf = (cv: CvVersion, id: string) => [...cv.roles, ...cv.projects].find((entry) => entry.id === id)?.facts.map((line) => line.factIds.join('+'));

/** The fixture bank with two more facts under Acme, so a line can be dragged three places. */
const widerBank = (): Bank => {
  const bank = proposalBank();
  bank.facts.push(fact('f_acme-c', 'r_acme', 3), fact('f_acme-d', 'r_acme', 4));
  return bank;
};

describe('the master CV (FRD §9.7)', () => {
  it('holds every role newest first and every project, each with every fact a CV may use: "always show" first, then the bank order', () => {
    const cv = master();
    expect(cv.roles.map((role) => [role.id, role.mode])).toEqual([
      ['r_now', 'full'],
      ['r_acme', 'full'],
      ['r_old', 'full'],
    ]);
    expect(factsOf(cv, 'r_acme')).toEqual(['f_acme-checkout', 'f_acme-forms']);
    // f_now-counts is second in the bank's order, and marked "always show".
    expect(factsOf(cv, 'r_now')).toEqual(['f_now-counts', 'f_now-a']);
    expect(cv.projects.map((project) => project.id)).toEqual(['p_tide', 'p_lint']);
    expect(cv.headline).toBe('Frontend engineer');
    expect(cvProblems(cv, proposalBank())).toEqual([]);
  });

  it('is none when no fact may go on a CV', () => {
    const bank = proposalBank();
    bank.facts = bank.facts.map((held) => ({ ...held, flags: { notForCv: true } }));
    expect(masterVersion(bank, AT)).toBeNull();
  });
});

describe('the change count (FR-14.10)', () => {
  it('is all zeros but the shown lines on the master', () => {
    expect(changeCount(master(), proposalBank())).toEqual({ masterLines: 8, shown: 8, shownIn: { experience: 5, projects: 3 }, inText: 0, hidden: 0, moved: 0, cvLines: 8, reworded: 0, ownWords: 0, other: 0 });
  });

  it('counts a hidden line', () => {
    const bank = proposalBank();
    const cv = ok(hideLine(master(bank), bank, lineAt(master(bank), 'role', 'r_acme', 0)));
    expect(changeCount(cv, bank)).toMatchObject({ masterLines: 8, shown: 7, hidden: 1, moved: 0, cvLines: 7 });
  });

  it('counts one line dragged three places as one moved', () => {
    const bank = widerBank();
    let cv = master(bank);
    expect(factsOf(cv, 'r_acme')).toEqual(['f_acme-checkout', 'f_acme-forms', 'f_acme-c', 'f_acme-d']);
    for (let line = 3; line > 0; line -= 1) cv = ok(moveLine(cv, bank, lineAt(cv, 'role', 'r_acme', line), 'up'));
    expect(factsOf(cv, 'r_acme')).toEqual(['f_acme-d', 'f_acme-checkout', 'f_acme-forms', 'f_acme-c']);
    expect(changeCount(cv, bank).moved).toBe(1);
  });

  it('counts no line moved when a section or a project moves', () => {
    const bank = proposalBank();
    let cv = ok(moveSection(master(bank), bank, 'projects', 'up'));
    expect(cv.sections.indexOf('projects')).toBeLessThan(cv.sections.indexOf('experience'));
    cv = ok(moveProject(cv, bank, entryAt(cv, 'project', 'p_lint'), 'up'));
    expect(changeCount(cv, bank).moved).toBe(0);
  });

  it('counts a reword holding two master facts as two in text, and a line marked as the user own apart', () => {
    const bank = proposalBank();
    const base = master(bank);
    const reword: CvLine = { factIds: ['f_acme-checkout', 'f_acme-forms'], text: 'Built checkout and forms.', backs: [] };
    const typed: CvLine = { factIds: [], text: 'Wrote my own line.', writtenByUser: true, backs: [] };
    const cv: CvVersion = { ...base, touch: 'reword', roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: [reword, typed] } : role)) };
    expect(changeCount(cv, bank)).toMatchObject({ masterLines: 8, shown: 6, inText: 2, hidden: 0, reworded: 1, ownWords: 1, other: 0, cvLines: 8 });
  });

  it('counts a repeated fact once as shown and once as other', () => {
    const bank = proposalBank();
    const base = master(bank);
    const twice: CvLine = { factIds: ['f_old-a'], backs: [] };
    const cv: CvVersion = { ...base, roles: base.roles.map((role) => (role.id === 'r_old' ? { ...role, facts: [twice, { ...twice }] } : role)) };
    expect(changeCount(cv, bank)).toMatchObject({ shown: 8, other: 1, cvLines: 9 });
  });

  it('counts a line whose fact now belongs to another entry as other, and leaves it out of moved', () => {
    const bank = proposalBank();
    const cv = master(bank);
    const moved = { ...bank, facts: bank.facts.map((held) => (held.id === 'f_old-a' ? { ...held, parent: 'r_acme', order: 9 } : held)) };
    expect(changeCount(cv, moved)).toMatchObject({ masterLines: 8, shown: 7, hidden: 1, other: 1, moved: 0, cvLines: 8 });
  });

  it('never throws on a version with problems, or with no bank to read', () => {
    const cv = master();
    const empty: Bank = { ...proposalBank(), roles: [], projects: [], facts: [], skills: [], headlines: [], summaries: [] };
    expect(changeCount(cv, empty)).toEqual({ masterLines: 0, shown: 0, shownIn: { experience: 0, projects: 0 }, inText: 0, hidden: 0, moved: 0, cvLines: 8, reworded: 0, ownWords: 0, other: 8 });
  });
});

describe('problems as keys (FIX 1)', () => {
  it('lets a version with a fact in two lines be edited, though the paths in the problem move', () => {
    const bank = proposalBank();
    const base = master(bank);
    const checkout: CvLine = { factIds: ['f_acme-checkout'], backs: [] };
    const cv: CvVersion = { ...base, roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: [{ factIds: ['f_acme-forms'], backs: [] }, checkout, { ...checkout }] } : role)) };
    const hidden = ok(hideLine(cv, bank, lineAt(cv, 'role', 'r_acme', 0)));
    // The problem's words name a path that moved, so a check on words alone would call it new.
    expect(cvProblems(hidden, bank)).not.toEqual(cvProblems(cv, bank));
    expect(cvProblemList(hidden, bank).map((problem) => problem.key)).toEqual(cvProblemList(cv, bank).map((problem) => problem.key));
    expect(code(moveLine(cv, bank, lineAt(cv, 'role', 'r_acme', 1), 'up'))).toBe('ok');
    expect(code(moveLine(cv, bank, lineAt(cv, 'role', 'r_acme', 1), 'down'))).toBe('ok');
  });

  it('keeps cvProblems word for word, as the map of cvProblemList', () => {
    const bank = proposalBank();
    const cv: CvVersion = { ...master(bank), headline: 'Chief wizard', skills: [{ name: 'Rust', shownAs: 'Rust' }] };
    expect(cvProblems(cv, bank)).toEqual(['cv.headline: "Chief wizard" is not one of the bank\'s headlines', 'cv.skills[0].name: "Rust" is not a skill\'s own name in the bank']);
    expect(cvProblemList(cv, bank).map((problem) => `${problem.path}: ${problem.what}`)).toEqual(cvProblems(cv, bank));
  });

  it('gives each problem a key with its code and ids, and no place', () => {
    const bank = proposalBank();
    const base = master(bank);
    const line = (factIds: string[], extra: Partial<CvLine> = {}): CvLine => ({ factIds, backs: [], ...extra });
    const cv: CvVersion = {
      ...base,
      headline: 'Chief wizard',
      summary: { from: 's_gone', text: 'Copied words.' },
      roles: [
        { id: 'r_now', mode: 'line', facts: [line(['f_now-a'])] },
        { id: 'r_acme', mode: 'full', facts: [line(['f_old-a']), line(['f_acme-private']), line(['f_nobody']), line(['f_acme-forms', 'f_acme-checkout']), line(['f_acme-forms']), line([], { text: ' ' }), line([], { writtenByUser: true }), line([], { text: 'Reworded.' })] },
        { id: 'r_gone', mode: 'line', facts: [] },
        { id: 'r_acme', mode: 'line', facts: [] },
      ],
      projects: [
        { id: 'p_gone', facts: [] },
        { id: 'p_lint', facts: [] },
        { id: 'p_lint', facts: [] },
      ],
      skills: [
        { name: 'React', shownAs: 'ReactJS' },
        { name: 'Rust', shownAs: 'Rust' },
        { name: 'React', shownAs: 'React' },
      ],
    };
    const k = (...parts: string[]) => JSON.stringify(parts);
    expect(cvProblemList(cv, bank).map((problem) => problem.key)).toEqual([
      k('headline', 'Chief wizard'),
      k('summary-missing', 's_gone'),
      k('summary-text'),
      k('line-holds-lines', 'r_now'),
      k('fact-parent', 'f_old-a', 'r_acme'),
      k('fact-not-for-cv', 'f_acme-private'),
      k('fact-missing', 'f_nobody'),
      k('line-facts', 'r_acme'),
      k('twice', 'f_acme-forms'),
      k('text-empty', 'r_acme'),
      k('reword-no-fact', 'r_acme'),
      k('reword-touch', 'r_acme'),
      k('user-no-text', 'r_acme'),
      k('reword-no-fact', 'r_acme'),
      k('reword-touch', 'r_acme'),
      k('role-missing', 'r_gone'),
      k('role-twice', 'r_acme'),
      k('project-missing', 'p_gone'),
      k('project-twice', 'p_lint'),
      k('skill-spelling', 'React', 'ReactJS'),
      k('skill-missing', 'Rust'),
      k('skill-twice', 'React'),
    ]);
    const unusable = { ...bank, summaries: [{ id: 's_main', text: 'Ships 99 things.', factIds: [] }] };
    expect(cvProblemList({ ...base, summary: { from: 's_main', text: '' } }, unusable).map((problem) => problem.key)).toEqual([k('summary-unusable', 's_main')]);
    expect(cvProblemList({ ...base, roles: [...base.roles].reverse() }, bank).map((problem) => problem.key)).toEqual([k('order', 'r_acme', 'r_old'), k('order', 'r_now', 'r_acme')]);
  });

  it('builds keys no id can fake', () => {
    // Joined with ":", both would read "skill-spelling:a:b:c".
    const bank = { ...proposalBank(), skills: [...proposalBank().skills, { name: 'a', aliases: [], group: 'tool' as const, factIds: [] }, { name: 'a:b', aliases: [], group: 'tool' as const, factIds: [] }] };
    const a: CvVersion = { ...master(bank), skills: [{ name: 'a:b', shownAs: 'c' }] };
    const b: CvVersion = { ...master(bank), skills: [{ name: 'a', shownAs: 'b:c' }] };
    expect(addsNoProblem(a, b, bank)).toBe(false);
  });

  it('says a second broken fact is new, a shifted one is not, and a fixed one is fine', () => {
    const bank = proposalBank();
    const cv = master(bank);
    const broken = { ...bank, facts: bank.facts.filter((held) => held.id !== 'f_acme-forms' && held.id !== 'f_old-a') };
    const one = { ...cv, roles: cv.roles.map((role) => (role.id === 'r_old' ? { ...role, facts: [] as CvLine[], mode: 'line' as const } : role)) };
    expect(addsNoProblem(one, cv, broken)).toBe(false);
    expect(addsNoProblem(cv, one, broken)).toBe(true);
    expect(addsNoProblem(cv, cv, broken)).toBe(true);
  });
});

describe('sections (FIX 2)', () => {
  it('brings its section with the first project shown, and keeps it through hide and show', () => {
    const noProjects = proposalBank();
    noProjects.facts = noProjects.facts.filter((held) => !held.parent.startsWith('p_'));
    const cv = master(noProjects);
    expect(cv.sections).not.toContain('projects');
    const bank = proposalBank();
    const shown = ok(showFact(cv, bank, 'f_tide-docs', undefined));
    expect(shown.sections).toEqual(['summary', 'experience', 'projects', 'skills', 'education', 'awards']);
    const hidden = ok(hideSection(shown, bank, 'projects'));
    expect(hidden.sections).not.toContain('projects');
    expect(hidden.projects).toEqual(shown.projects);
    expect(ok(showSection(hidden, bank, 'projects'))).toEqual(shown);
  });

  it('brings Experience back with a role fact or a role put on', () => {
    const bank = proposalBank();
    let cv = master(bank);
    for (const role of [...cv.roles]) cv = ok(takeOff(cv, bank, entryAt(cv, 'role', role.id)));
    cv = ok(hideSection(cv, bank, 'experience'));
    expect(ok(showFact(cv, bank, 'f_old-a', undefined)).sections).toEqual(master(bank).sections);
    expect(ok(putOn(cv, bank, 'r_old')).sections).toEqual(master(bank).sections);
  });

  it('puts a section back after the last one listed before it, also when projects come first', () => {
    const bank = proposalBank();
    let cv = ok(moveSection(master(bank), bank, 'projects', 'up'));
    cv = ok(hideSection(cv, bank, 'skills'));
    expect(ok(showSection(cv, bank, 'skills')).sections).toEqual(['summary', 'projects', 'experience', 'skills', 'education', 'awards']);
    cv = ok(hideSection(cv, bank, 'summary'));
    expect(ok(showSection(cv, bank, 'summary')).sections[0]).toBe('summary');
  });

  it('shows a hidden section again when something is put in it', () => {
    const bank = proposalBank();
    const cv = ok(hideSection(ok(hideSkill(master(bank), bank, { index: 0, name: master(bank).skills[0]?.name ?? '' })), bank, 'skills'));
    expect(ok(showSkill(cv, bank, 'Figma')).sections).toContain('skills');
  });

  it('refuses to show a section with nothing in it, and never touches "How I work"', () => {
    const bank = { ...proposalBank(), education: [] };
    const cv = ok(hideSection(master(bank), bank, 'awards'));
    expect(code(showSection({ ...cv, sections: cv.sections.filter((held) => held !== 'education') }, bank, 'education'))).toBe('empty');
    for (const edit of [showSection, hideSection]) expect(code(edit(cv, bank, 'how-i-work'))).toBe('how-i-work');
    expect(code(moveSection(cv, bank, 'how-i-work', 'up'))).toBe('how-i-work');
  });
});

describe('roles out of order (a version a bank change broke)', () => {
  // Newest first the bank is r_now (A), r_acme (C), r_old (B); this version holds B, A, C.
  const misordered = () => {
    const cv = master();
    const by = (id: string) => cv.roles.find((role) => role.id === id) ?? cv.roles[0];
    return { ...cv, roles: [by('r_old'), by('r_now'), by('r_acme')].filter((role) => role !== undefined) };
  };

  it('has one problem, and refuses a take-off that makes another', () => {
    const bank = proposalBank();
    const cv = misordered();
    expect(cvProblemList(cv, bank).map((problem) => problem.key)).toEqual([JSON.stringify(['order', 'r_now', 'r_old'])]);
    expect(code(takeOff(cv, bank, entryAt(cv, 'role', 'r_now')))).toBe('adds-problem');
  });

  it('is put right by taking off the role out of place and putting it on again, at its place', () => {
    const bank = proposalBank();
    const off = ok(takeOff(misordered(), bank, entryAt(misordered(), 'role', 'r_old')));
    expect(cvProblems(off, bank)).toEqual([]);
    const on = ok(putOn(off, bank, 'r_old'));
    expect(on.roles.map((role) => [role.id, role.mode])).toEqual([
      ['r_now', 'full'],
      ['r_acme', 'full'],
      ['r_old', 'line'],
    ]);
  });
});

describe('each edit', () => {
  const bank = proposalBank();
  const cv = master(bank);

  it('hides a line, and a role left with none becomes one line; a project stays, empty', () => {
    const one = ok(hideLine(cv, bank, lineAt(cv, 'role', 'r_old', 0)));
    expect(one.roles.find((role) => role.id === 'r_old')).toEqual({ id: 'r_old', mode: 'line', facts: [] });
    const empty = ok(hideLine(cv, bank, lineAt(cv, 'project', 'p_lint', 0)));
    expect(empty.projects.find((project) => project.id === 'p_lint')).toEqual({ id: 'p_lint', facts: [] });
  });

  it('refuses a stale address, never editing what sits there now', () => {
    const at = { ...lineAt(cv, 'role', 'r_acme', 0), factIds: ['f_acme-forms'] };
    expect(code(hideLine(cv, bank, at))).toBe('moved');
    expect(code(moveLine(cv, bank, { ...lineAt(cv, 'role', 'r_acme', 0), id: 'r_old' }, 'down'))).toBe('moved');
    expect(code(hideSkill(cv, bank, { index: 0, name: 'Figma' }))).toBe('moved');
    expect(code(takeOff(cv, bank, { entry: 'role', index: 0, id: 'r_acme' }))).toBe('moved');
  });

  it('shows a fact at the end of its own role, with backs from the evidence in force', () => {
    const off = ok(hideLine(cv, bank, lineAt(cv, 'role', 'r_acme', 0)));
    const brief = briefOf(['q_must', 'must', ['f_acme-checkout'], 'backed'], ['q_gap', 'nice', []]);
    const back = ok(showFact(off, bank, 'f_acme-checkout', brief));
    expect(factsOf(back, 'r_acme')).toEqual(['f_acme-forms', 'f_acme-checkout']);
    expect(back.roles.find((role) => role.id === 'r_acme')?.facts[1]).toEqual({ factIds: ['f_acme-checkout'], backs: ['q_must'] });
  });

  it('shows a fact of a role the CV shows as one line, in full; and of a role it lacks, at its place', () => {
    const line = ok(oneLineOnly(cv, bank, entryAt(cv, 'role', 'r_acme')));
    expect(ok(showFact(line, bank, 'f_acme-forms', undefined)).roles.find((role) => role.id === 'r_acme')?.mode).toBe('full');
    const off = ok(takeOff(cv, bank, entryAt(cv, 'role', 'r_acme')));
    expect(ok(showFact(off, bank, 'f_acme-forms', undefined)).roles.map((role) => role.id)).toEqual(['r_now', 'r_acme', 'r_old']);
  });

  it('refuses a fact not in the bank, not for CVs, or on the CV already', () => {
    expect(code(showFact(cv, bank, 'f_nobody', undefined))).toBe('not-in-bank');
    expect(code(showFact(cv, bank, 'f_acme-private', undefined))).toBe('not-for-cv');
    expect(code(showFact(cv, bank, 'f_acme-forms', undefined))).toBe('on-cv');
  });

  it('swaps a line for another fact of the same role only, as a new line', () => {
    const off = ok(hideLine(cv, bank, lineAt(cv, 'role', 'r_acme', 1)));
    const swapped = ok(swapLine(off, bank, lineAt(off, 'role', 'r_acme', 0), 'f_acme-forms', undefined));
    expect(factsOf(swapped, 'r_acme')).toEqual(['f_acme-forms']);
    const back = ok(hideLine(cv, bank, lineAt(cv, 'role', 'r_old', 0)));
    expect(code(swapLine(back, bank, lineAt(back, 'role', 'r_acme', 0), 'f_old-a', undefined))).toBe('other-entry');
    expect(code(swapLine(cv, bank, lineAt(cv, 'role', 'r_acme', 0), 'f_acme-forms', undefined))).toBe('on-cv');
    expect(code(swapLine(cv, bank, lineAt(cv, 'role', 'r_acme', 0), 'f_acme-private', undefined))).toBe('not-for-cv');
  });

  it('moves lines, projects, sections and skills, and refuses at the edge', () => {
    expect(code(moveLine(cv, bank, lineAt(cv, 'role', 'r_acme', 0), 'up'))).toBe('edge');
    expect(code(moveProject(cv, bank, entryAt(cv, 'project', 'p_tide'), 'up'))).toBe('edge');
    expect(code(moveSection(cv, bank, 'summary', 'up'))).toBe('edge');
    expect(code(moveSkill(cv, bank, { index: cv.skills.length - 1, name: cv.skills.at(-1)?.name ?? '' }, 'down'))).toBe('edge');
    expect(ok(moveSkill(cv, bank, { index: 0, name: cv.skills[0]?.name ?? '' }, 'down')).skills[1]).toEqual(cv.skills[0]);
  });

  it('puts a role on as one line, and refuses one on the CV or not in the bank', () => {
    expect(code(putOn(cv, bank, 'r_acme'))).toBe('on-cv');
    expect(code(putOn(cv, bank, 'r_nowhere'))).toBe('not-in-bank');
  });

  it('picks a headline of the bank or none, also over one the bank lost', () => {
    expect(ok(setHeadline(cv, bank, 'Product engineer')).headline).toBe('Product engineer');
    expect(ok(setHeadline(cv, bank, '')).headline).toBe('');
    expect(code(setHeadline(cv, bank, 'Chief wizard'))).toBe('not-in-bank');
    const lost = { ...bank, headlines: ['Product engineer'] };
    expect(ok(setHeadline(cv, lost, 'Product engineer')).headline).toBe('Product engineer');
  });

  it('picks a usable summary or none, and never over the summary own words or unknown fields', () => {
    const none = ok(setSummary(cv, bank, null));
    expect(none.summary).toEqual({ from: 'written', text: '' });
    expect(ok(setSummary(none, bank, 's_main')).summary).toEqual({ from: 's_main', text: '' });
    expect(code(setSummary(cv, bank, 's_nobody'))).toBe('not-usable');
    expect(code(setSummary(cv, bank, 'written'))).toBe('not-usable');
    // A file can give a summary the id "written", but a version reads that word as the user's own text.
    const named = { ...bank, summaries: [...bank.summaries, { id: 'written', text: 'Frontend engineer.', factIds: ['f_acme-checkout'] }] };
    expect(code(setSummary(cv, named, 'written'))).toBe('not-usable');
    const hidden = ok(hideSection(none, bank, 'summary'));
    expect(ok(setSummary(hidden, bank, 's_main')).sections[0]).toBe('summary');
    expect(code(setSummary({ ...cv, summary: { from: 'written', text: 'My own words.' } }, bank, 's_main'))).toBe('own-words');
    expect(code(setSummary({ ...cv, summary: { from: 's_main', text: '', note: 'x' } as CvVersion['summary'] }, bank, null))).toBe('unknown-fields');
  });

  it('shows any bank skill, one with no proof too, by its names only', () => {
    expect(ok(showSkill(cv, bank, 'Figma')).skills.at(-1)).toEqual({ name: 'Figma', shownAs: 'Figma' });
    expect(code(showSkill(cv, bank, 'React'))).toBe('on-cv');
    expect(code(showSkill(cv, bank, 'Rust'))).toBe('not-in-bank');
    expect(code(showSkill(cv, bank, 'Figma', 'figma'))).toBe('not-a-name');
    const react = cv.skills.findIndex((skill) => skill.name === 'React');
    expect(ok(spellSkill(cv, bank, { index: react, name: 'React' }, 'React.js')).skills[react]).toEqual({ name: 'React', shownAs: 'React.js' });
    expect(code(spellSkill(cv, bank, { index: react, name: 'React' }, 'ReactJS'))).toBe('not-a-name');
  });

  it('hides or moves a skill the bank lost, and refuses to respell it', () => {
    const lost: CvVersion = { ...cv, skills: [...cv.skills, { name: 'Rust', shownAs: 'Rust' }] };
    const at = { index: lost.skills.length - 1, name: 'Rust' };
    expect(ok(hideSkill(lost, bank, at)).skills).toEqual(cv.skills);
    expect(code(moveSkill(lost, bank, at, 'up'))).toBe('ok');
    expect(code(spellSkill(lost, bank, at, 'Rust'))).toBe('not-in-bank');
  });

  it('takes off a role the bank no longer holds', () => {
    const gone = { ...bank, roles: bank.roles.filter((role) => role.id !== 'r_old'), facts: bank.facts.filter((held) => held.parent !== 'r_old') };
    const off = ok(takeOff(cv, gone, entryAt(cv, 'role', 'r_old')));
    expect(cvProblems(off, gone)).toEqual([]);
  });
});

describe('what an edit never removes', () => {
  const bank = proposalBank();
  const typed: CvLine = { factIds: [], text: 'My own line.', writtenByUser: true, backs: [] };
  const withTyped = (): CvVersion => {
    const cv = master(bank);
    return { ...cv, roles: cv.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: [...role.facts, typed] } : role)) };
  };

  it('never removes or replaces a line holding its own words', () => {
    const cv = withTyped();
    expect(code(hideLine(cv, bank, lineAt(cv, 'role', 'r_acme', 2)))).toBe('own-words');
    const off = ok(hideLine(cv, bank, lineAt(cv, 'role', 'r_acme', 1)));
    expect(code(swapLine(off, bank, lineAt(off, 'role', 'r_acme', 1), 'f_acme-forms', undefined))).toBe('own-words');
    expect(code(oneLineOnly(cv, bank, entryAt(cv, 'role', 'r_acme')))).toBe('own-words');
    expect(code(takeOff(cv, bank, entryAt(cv, 'role', 'r_acme')))).toBe('own-words');
    expect(code(moveLine(cv, bank, lineAt(cv, 'role', 'r_acme', 2), 'up'))).toBe('ok');
  });

  it('keeps fields this app does not know on what it keeps, and refuses to remove what holds them', () => {
    const base = master(bank);
    const json = JSON.parse(writeCv(base)) as Record<string, unknown> & { roles: { facts: object[] }[]; projects: { facts: object[] }[]; skills: object[]; summary: object };
    json['x-top'] = 1;
    json.summary = { ...json.summary, 'x-summary': 1 };
    // r_now holds a field of its own; r_acme only on its first line, so taking it off is refused for the line.
    json.roles[0] = { ...json.roles[0], 'x-role': 1 } as { facts: object[] };
    (json.roles[1] as { facts: object[] }).facts[0] = { ...(json.roles[1] as { facts: object[] }).facts[0], 'x-line': 1 };
    json.projects[1] = { ...json.projects[1], 'x-project': 1 } as { facts: object[] };
    json.skills[0] = { ...json.skills[0], 'x-skill': 1 };
    const read = readCv(JSON.stringify(json));
    if (read.kind !== 'ok') throw new Error('the version reads');
    const cv = read.cv;
    expect(read.unknown).toHaveLength(6);

    const moved = ok(moveLine(cv, bank, lineAt(cv, 'role', 'r_acme', 0), 'down'));
    const shown = ok(showSkill(ok(hideLine(moved, bank, lineAt(moved, 'role', 'r_old', 0))), bank, 'Figma'));
    const again = readCv(writeCv(shown));
    expect(again.kind === 'ok' && again.unknown.length).toBe(6);

    expect(code(hideLine(cv, bank, lineAt(cv, 'role', 'r_acme', 0)))).toBe('unknown-fields');
    expect(code(swapLine(cv, bank, lineAt(cv, 'role', 'r_acme', 0), 'f_nobody', undefined))).toBe('unknown-fields');
    expect(code(oneLineOnly(cv, bank, entryAt(cv, 'role', 'r_acme')))).toBe('unknown-fields');
    expect(code(takeOff(cv, bank, entryAt(cv, 'role', 'r_acme')))).toBe('unknown-fields');
    expect(code(takeOff(cv, bank, entryAt(cv, 'role', 'r_now')))).toBe('unknown-fields');
    expect(code(takeOff(cv, bank, entryAt(cv, 'project', 'p_lint')))).toBe('unknown-fields');
    expect(code(takeOff(cv, bank, entryAt(cv, 'project', 'p_tide')))).toBe('ok');
    expect(code(hideSkill(cv, bank, { index: 0, name: cv.skills[0]?.name ?? '' }))).toBe('unknown-fields');
    expect(code(setSummary(cv, bank, null))).toBe('unknown-fields');
  });

  it('refuses a swap of a line holding unknown fields', () => {
    const base = master(bank);
    const off = ok(hideLine(base, bank, lineAt(base, 'role', 'r_acme', 1)));
    const cv: CvVersion = { ...off, roles: off.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: role.facts.map((line) => ({ ...line, note: 'x' })) } : role)) };
    expect(code(swapLine(cv, bank, lineAt(cv, 'role', 'r_acme', 0), 'f_acme-forms', undefined))).toBe('unknown-fields');
  });
});

/** A small seeded generator (mulberry32), so a failing case can be run again. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('the edits as a property, on seeded random runs from sound and broken versions', () => {
  const full = widerBank();
  const sound = master(full);
  /** A start with a reword, a typed line and unknown fields on a line and a skill, at touch "reword". */
  const marked: CvVersion = {
    ...sound,
    touch: 'reword',
    roles: sound.roles.map((role) =>
      role.id === 'r_acme'
        ? { ...role, facts: [{ ...(role.facts[0] as CvLine), 'x-note': 1 } as CvLine, ...role.facts.slice(1), { factIds: ['f_acme-c'], text: 'Did c, reworded.', backs: [] }] }
        : role.id === 'r_now'
          ? { ...role, facts: [...role.facts, { factIds: [], text: 'A line I typed.', writtenByUser: true, backs: [] }] }
          : role,
    ),
    skills: sound.skills.map((skill, at) => (at === 0 ? ({ ...skill, 'x-note': 1 } as typeof skill) : skill)),
  };
  const without = (ids: string[]) => ({ ...full, facts: full.facts.filter((held) => !ids.includes(held.id)) });
  const starts: [string, CvVersion, Bank][] = [
    ['sound', sound, full],
    ['marked', marked, full],
    ['a fact deleted', sound, without(['f_acme-forms'])],
    ['a fact not for CVs', sound, { ...full, facts: full.facts.map((held) => (held.id === 'f_tide-docs' ? { ...held, flags: { notForCv: true } } : held)) }],
    ['a headline removed', sound, { ...full, headlines: ['Product engineer'] }],
    ['a role deleted', sound, { ...without(full.facts.filter((held) => held.parent === 'r_old').map((held) => held.id)), roles: full.roles.filter((role) => role.id !== 'r_old') }],
    ['a fact moved to another role', sound, { ...full, facts: full.facts.map((held) => (held.id === 'f_old-a' ? { ...held, parent: 'r_acme', order: 9 } : held)) }],
  ];

  const factIds = [...full.facts.map((held) => held.id), 'f_nobody'];
  const skillNames = [...full.skills.map((skill) => skill.name), 'Rust'];
  const sections: CvSection[] = ['summary', 'experience', 'projects', 'skills', 'education', 'awards', 'how-i-work'];

  /** One random edit, its address read from the version as shown, now and then made stale. */
  function randomEdit(next: () => number, cv: CvVersion, bank: Bank): EditCv {
    const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(next() * list.length)];
    const way = next() < 0.5 ? 'up' : 'down';
    const entries: EntryAt[] = [...cv.roles.map((role, index) => ({ entry: 'role' as const, index, id: role.id })), ...cv.projects.map((project, index) => ({ entry: 'project' as const, index, id: project.id }))];
    const lines: LineAt[] = entries.flatMap((at) => {
      const list = at.entry === 'role' ? cv.roles : cv.projects;
      return (list[at.index]?.facts ?? []).map((line, index) => ({ ...at, line: index, factIds: [...line.factIds] }));
    });
    const stale = <T extends object>(at: T): T => (next() < 0.1 ? { ...at, index: 0, line: 0 } : at);
    const line = pick(lines);
    const entry = pick(entries);
    const skillIndex = Math.floor(next() * (cv.skills.length + 1));
    const skill = { index: skillIndex, name: cv.skills[skillIndex]?.name ?? 'Rust' };
    const fact = pick(factIds) ?? 'f_nobody';
    const brief = briefOf(['q_one', 'must', [fact], 'backed']);
    switch (Math.floor(next() * 18)) {
      case 0:
        return line ? hideLine(cv, bank, stale(line)) : showFact(cv, bank, fact, brief);
      case 1:
        return showFact(cv, bank, fact, brief);
      case 2:
        return line ? moveLine(cv, bank, stale(line), way) : putOn(cv, bank, pick(full.roles)?.id ?? '');
      case 3:
        return line ? swapLine(cv, bank, stale(line), fact, brief) : showFact(cv, bank, fact, undefined);
      case 4:
        return entry ? oneLineOnly(cv, bank, stale(entry)) : putOn(cv, bank, 'r_acme');
      case 5:
        return entry ? takeOff(cv, bank, stale(entry)) : putOn(cv, bank, 'r_old');
      case 6:
        return putOn(cv, bank, pick([...full.roles.map((role) => role.id), 'r_nowhere']) ?? '');
      case 7:
        return entry ? moveProject(cv, bank, stale(entry), way) : setHeadline(cv, bank, '');
      case 8:
        return setHeadline(cv, bank, pick([...full.headlines, '', 'Chief wizard']) ?? '');
      case 9:
        return setSummary(cv, bank, pick(['s_main', 's_nobody', 'written', null]) ?? null);
      case 10:
        return showSection(cv, bank, pick(sections) ?? 'summary');
      case 11:
        return hideSection(cv, bank, pick(sections) ?? 'summary');
      case 12:
        return moveSection(cv, bank, pick(sections) ?? 'summary', way);
      case 13:
        return showSkill(cv, bank, pick(skillNames) ?? 'Rust', next() < 0.3 ? 'React.js' : undefined);
      case 14:
        return hideSkill(cv, bank, skill);
      case 15:
        return moveSkill(cv, bank, skill, way);
      case 16:
        return spellSkill(cv, bank, skill, pick(['React.js', 'TS', 'React', 'TypeScript', 'figma']) ?? 'TS');
      default:
        return showFact(cv, bank, fact, undefined);
    }
  }

  const fixed = (cv: CvVersion) => [cv.touch, cv.template, cv.pageBudget, cv.waivers, cv.revision, cv.bankVersionAt];
  const texts = (cv: CvVersion) =>
    [...cv.roles, ...cv.projects]
      .flatMap((entry) => entry.facts)
      .flatMap((line) => (line.text === undefined ? [] : [line.text]))
      .sort();
  const unknownCount = (cv: CvVersion) => (writeCv(cv).match(/"x-note"/g) ?? []).length;

  for (const [name, start, bank] of starts)
    it(`from ${name}: no edit adds a problem, removes own words or unknown fields, or changes what it may not`, () => {
      let edits = 0;
      for (let seed = 1; seed <= 40; seed += 1) {
        const next = random(seed * 7919 + name.length);
        let cv = deepFreeze(structuredClone(start));
        for (let step = 0; step < 40; step += 1) {
          const result = randomEdit(next, cv, bank);
          if (result.kind !== 'ok') continue;
          edits += 1;
          const after = result.cv;
          expect(addsNoProblem(cv, after, bank)).toBe(true);
          // Not by addsNoProblem alone: a new problem would make the list longer.
          expect(cvProblems(after, bank).length).toBeLessThanOrEqual(cvProblems(cv, bank).length);
          expect(fixed(after)).toEqual(fixed(start));
          expect(texts(after)).toEqual(texts(start));
          expect(unknownCount(after)).toBe(unknownCount(start));
          const read = readCv(writeCv(after));
          expect(read.kind === 'ok' && writeCv(read.cv)).toBe(writeCv(after));
          const count = changeCount(after, bank);
          expect(count.shown + count.inText + count.hidden).toBe(count.masterLines);
          expect(count.shownIn.experience + count.shownIn.projects).toBe(count.shown);
          expect(count.shown + count.reworded + count.ownWords + count.other).toBe(count.cvLines);
          expect(count.hidden).toBeGreaterThanOrEqual(0);
          cv = deepFreeze(after);
        }
      }
      // The run must have edited, or it proves nothing.
      expect(edits).toBeGreaterThan(200);
    });
});

describe('a summary that gives no words (E2a)', () => {
  it('can’t be shown as a section: one the bank lost, or one it can’t use on a CV', () => {
    const bank = proposalBank();
    const cv = ok(hideSection(master(bank), bank, 'summary'));
    expect(code(showSection(cv, bank, 'summary'))).toBe('ok');
    expect(code(showSection(cv, { ...bank, summaries: [] }, 'summary'))).toBe('empty');
    const unusable = { ...bank, summaries: [{ id: 's_main', text: 'Ships 99 things.', factIds: [] }] };
    expect(code(showSection(cv, unusable, 'summary'))).toBe('empty');
  });
});

describe('a role shown as one line that still holds lines (E2b1)', () => {
  it('counts every line it holds as other, reworded and typed ones too, so their facts are left out', () => {
    const bank = proposalBank();
    const base = master(bank);
    const reword: CvLine = { factIds: ['f_acme-forms'], text: 'Built the forms.', backs: [] };
    const typed: CvLine = { factIds: [], text: 'A line I typed.', writtenByUser: true, backs: [] };
    const cv: CvVersion = { ...base, roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, mode: 'line' as const, facts: [{ factIds: ['f_acme-checkout'], backs: [] }, reword, typed] } : role)) };
    const count = changeCount(cv, bank);
    expect(count).toMatchObject({ masterLines: 8, shown: 6, inText: 0, hidden: 2, reworded: 0, ownWords: 0, other: 3, cvLines: 9 });
    expect(count.shown + count.inText + count.hidden).toBe(count.masterLines);
    expect(count.shown + count.reworded + count.ownWords + count.other).toBe(count.cvLines);
  });

  it('One line only takes the lines off, ending its problem, unless one holds its own wording', () => {
    const bank = proposalBank();
    const base = master(bank);
    const holding: CvVersion = { ...base, roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, mode: 'line' as const } : role)) };
    const at = entryAt(holding, 'role', 'r_acme');
    expect(ok(oneLineOnly(holding, bank, at)).roles[1]).toEqual({ id: 'r_acme', mode: 'line', facts: [] });
    const typed: CvLine = { factIds: [], text: 'A line I typed.', writtenByUser: true, backs: [] };
    const kept: CvVersion = { ...holding, roles: holding.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: [...role.facts, typed] } : role)) };
    expect(code(oneLineOnly(kept, bank, at))).toBe('own-words');
  });

  it('keeps the problem keys of a version as worked out once, for one version and one bank', () => {
    const bank = proposalBank();
    const cv = master(bank);
    // The same objects give the same answer, and a new bank object is asked afresh.
    expect(addsNoProblem(cv, cv, bank)).toBe(true);
    const lost = { ...bank, facts: bank.facts.filter((held) => held.id !== 'f_old-a') };
    expect(addsNoProblem(cv, cv, lost)).toBe(true);
    const off = ok(hideLine(cv, bank, lineAt(cv, 'role', 'r_old', 0)));
    expect(addsNoProblem(off, cv, lost)).toBe(false);
  });
});
