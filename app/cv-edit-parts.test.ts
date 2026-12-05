import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Bank } from '@/core/bank';
import { readCv, writeCv, type CvLine, type CvSection, type CvVersion } from '@/core/cv';
import { holdsContent, masterVersion, type EntryAt, type LineAt } from '@/core/cv-edit';
import { proposeVersion } from '@/core/cv-propose';
import { NO_TEMPLATE } from '@/core/cv';
import { briefOf, fact, proposalBank } from '@/fixtures/proposal';
import { doneSentence, editSentence, editToSave, offers, readOf, runChange, sectionNote, undoToSave, type CvEdit } from './cv-edit-screen';
import type { ApplicationRecord } from './storage';
import { strings } from './strings';

// Edit mode, part 2 (E2b2): the headline, the summary, sections and skills by hand, and the one test that decides
// whether an edit changes the CV (FIX 1 on E2b2's plan). Nobody here is real.

const AT = '2026-12-05T10:00:00.000Z';
const CLICK = '2026-12-05T11:30:00.000Z';
const FOLDER = '2026-12-05-acme-frontend-engineer';
const e = strings.applications.savedCv.edit;

const master = (bank: Bank = proposalBank()): CvVersion => {
  const version = masterVersion(bank, AT);
  if (!version) throw new Error('the fixture bank has facts a CV may use');
  return version;
};
const recordOf = (cv: unknown, writtenAt = 3): ApplicationRecord =>
  ({ folder: FOLDER, posting: { text: 'A post.', link: '', foundOn: '' }, writtenAt, ...(cv === undefined ? {} : { cv }) }) as unknown as ApplicationRecord;
const save = (cv: CvVersion, bank: Bank, edit: CvEdit) => editToSave(readOf(recordOf(cv)), bank, undefined, edit, CLICK);
const apply = (cv: CvVersion, bank: Bank, edit: CvEdit): CvVersion => {
  const made = save(cv, bank, edit);
  if (made.kind !== 'ok') throw new Error(`refused: ${made.code} for ${JSON.stringify(edit)}`);
  return made.cv;
};

/** Every control offers gives for a version, as the edit its press names. */
function everyOffered(cv: CvVersion, bank: Bank): CvEdit[] {
  const allowed = offers(cv, bank);
  const out: CvEdit[] = [];
  const entryOf = (key: string): EntryAt => {
    const [entry, index, id] = key.split('/');
    return { entry: entry as 'role' | 'project', index: Number(index), id: id as string };
  };
  for (const [key, can] of allowed.lines) {
    const where = entryOf(key);
    const line = Number(key.split('/')[3]);
    const list = where.entry === 'role' ? cv.roles : cv.projects;
    const at: LineAt = { ...where, line, factIds: [...(list[where.index]?.facts[line]?.factIds ?? [])] };
    if (can.up) out.push({ edit: 'moveLine', at, way: 'up' });
    if (can.down) out.push({ edit: 'moveLine', at, way: 'down' });
    if (can.hide === true) out.push({ edit: 'hideLine', at });
    for (const choice of can.swap) out.push({ edit: 'swapLine', at, factId: choice.factId });
  }
  for (const [key, can] of allowed.entries) {
    const at = entryOf(key);
    if (can.up) out.push({ edit: 'moveProject', at, way: 'up' });
    if (can.down) out.push({ edit: 'moveProject', at, way: 'down' });
    if (can.oneLine === true) out.push({ edit: 'oneLineOnly', at });
    if (can.takeOff === true) out.push({ edit: 'takeOff', at });
    for (const choice of can.show) out.push({ edit: 'showFact', factId: choice.factId });
  }
  for (const role of allowed.rolesOff) out.push({ edit: 'putOn', roleId: role.roleId });
  for (const project of allowed.projectsOff) for (const choice of project.show) out.push({ edit: 'showFact', factId: choice.factId });
  for (const headline of allowed.headline.choices) out.push({ edit: 'setHeadline', headline });
  if (allowed.summary.kind === 'pick') for (const choice of allowed.summary.choices) out.push({ edit: 'setSummary', id: choice.id });
  for (const row of allowed.sections) {
    if (row.up) out.push({ edit: 'moveSection', section: row.section, way: 'up' });
    if (row.down) out.push({ edit: 'moveSection', section: row.section, way: 'down' });
    if (row.hide) out.push({ edit: 'hideSection', section: row.section });
    if (row.show) out.push({ edit: 'showSection', section: row.section });
  }
  for (const [key, can] of allowed.skills) {
    const [index, ...name] = key.split('/');
    const at = { index: Number(index), name: name.join('/') };
    if (can.up) out.push({ edit: 'moveSkill', at, way: 'up' });
    if (can.down) out.push({ edit: 'moveSkill', at, way: 'down' });
    if (can.hide === true) out.push({ edit: 'hideSkill', at });
    for (const shownAs of can.names) out.push({ edit: 'spellSkill', at, shownAs });
  }
  for (const skill of allowed.skillsOff) out.push({ edit: 'showSkill', name: skill.name });
  return out;
}

/** Every offered control is taken by the save against the same version and bank (FIX 1). */
function expectEveryOfferedTaken(cv: CvVersion, bank: Bank) {
  const offered = everyOffered(cv, bank);
  for (const edit of offered) {
    const made = save(cv, bank, edit);
    expect(made.kind === 'ok' ? 'ok' : `${made.code} for ${JSON.stringify(edit)}`).toBe('ok');
  }
  return offered;
}

/**
 * A4: a control that lists a section the version didn't list is that section's Show, or a first item into a
 * section that held nothing.
 */
function expectNoSectionBackUnseen(cv: CvVersion, bank: Bank) {
  for (const edit of everyOffered(cv, bank)) {
    const made = save(cv, bank, edit);
    if (made.kind !== 'ok') continue;
    for (const section of made.cv.sections.filter((held) => !cv.sections.includes(held))) {
      const own = edit.edit === 'showSection' && edit.section === section;
      expect(own || !holdsContent(cv, bank, section), `${JSON.stringify(edit)} brings back ${section}`).toBe(true);
    }
  }
}

/** A small seeded random number source, so a failing run can be repeated. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('one test decides whether an edit changes the CV (runChange, FIX 1)', () => {
  const bank = proposalBank();

  it('refuses an edit that makes the same CV as `moved`, and passes every other result on', () => {
    const cv = master(bank);
    expect(runChange(cv, bank, undefined, { edit: 'showSection', section: 'projects' })).toEqual({ kind: 'invalid', code: 'moved' });
    expect(runChange(cv, bank, undefined, { edit: 'setHeadline', headline: cv.headline })).toEqual({ kind: 'invalid', code: 'moved' });
    expect(runChange(cv, bank, undefined, { edit: 'spellSkill', at: { index: 0, name: 'React' }, shownAs: 'React' })).toEqual({ kind: 'invalid', code: 'moved' });
    const hidden = apply(cv, bank, { edit: 'hideSection', section: 'projects' });
    expect(runChange(hidden, bank, undefined, { edit: 'hideSection', section: 'projects' })).toEqual({ kind: 'invalid', code: 'moved' });
    expect(runChange(cv, bank, undefined, { edit: 'moveSection', section: 'summary', way: 'up' })).toEqual({ kind: 'invalid', code: 'edge' });
    expect(runChange(cv, bank, undefined, { edit: 'hideSection', section: 'projects' }).kind).toBe('ok');
  });

  it('offers no move between two equal items, and every control it offers is taken by the save', () => {
    const base = master(bank);
    const twice: CvLine = { factIds: ['f_acme-checkout'], backs: [] };
    const tideTwice: CvLine = { factIds: ['f_tide-docs'], backs: [] };
    // Files can hold these shapes: a fact twice in a role, a project's line twice, a skill twice.
    const cv: CvVersion = {
      ...base,
      roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: [twice, { ...twice }, ...role.facts.slice(1)] } : role)),
      projects: base.projects.map((project) => (project.id === 'p_tide' ? { ...project, facts: [...project.facts, { ...tideTwice }] } : project)),
      skills: [base.skills[0] as CvVersion['skills'][number], { ...(base.skills[0] as CvVersion['skills'][number]) }, ...base.skills.slice(1)],
    };
    const allowed = offers(cv, bank);
    expect(allowed.lines.get('role/1/r_acme/0')).toMatchObject({ down: false });
    expect(allowed.lines.get('role/1/r_acme/1')).toMatchObject({ up: false, down: true });
    expect(allowed.lines.get('project/0/p_tide/1')).toMatchObject({ down: false });
    expect(allowed.lines.get('project/0/p_tide/2')).toMatchObject({ up: false });
    expect(allowed.skills.get('0/React')).toMatchObject({ up: false, down: false });
    expect(allowed.skills.get('1/React')).toMatchObject({ up: false, down: true });
    // With the old test, the save refused these: now they are never offered.
    expect(save(cv, bank, { edit: 'moveSkill', at: { index: 0, name: 'React' }, way: 'down' })).toEqual({ kind: 'refused', code: 'moved' });
    expect(expectEveryOfferedTaken(cv, bank).length).toBeGreaterThan(20);
  });

  it('every control offered on the E2b1 shapes is taken by the save', () => {
    const cv = master(bank);
    expectEveryOfferedTaken(cv, bank);
    expectEveryOfferedTaken(apply(cv, bank, { edit: 'takeOff', at: { entry: 'role', index: 2, id: 'r_old' } }), bank);
    expectEveryOfferedTaken(apply(cv, bank, { edit: 'oneLineOnly', at: { entry: 'role', index: 1, id: 'r_acme' } }), bank);
    const typed: CvLine = { factIds: [], text: 'A line I typed.', writtenByUser: true, backs: [] };
    expectEveryOfferedTaken({ ...cv, roles: cv.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: [...role.facts, typed] } : role)) }, bank);
  });

  it('over random runs of offered edits, every offered control is taken, and none brings back a section unseen (A4)', () => {
    const proposal = proposeVersion({ bank, brief: briefOf(['q1', 'must', ['f_acme-forms']]), post: 'React work', title: 'Frontend engineer', at: AT, template: NO_TEMPLATE, pageBudget: 1, touch: 'choose-order' }).version;
    let checked = 0;
    for (const [seed, start] of [
      [1, master(bank)],
      [2, proposal],
      [3, master(bank)],
      [4, proposal],
    ] as const) {
      const next = seeded(seed);
      let cv: CvVersion = start;
      for (let step = 0; step < 25; step += 1) {
        const offered = expectEveryOfferedTaken(cv, bank);
        expectNoSectionBackUnseen(cv, bank);
        checked += offered.length;
        const pick = offered[Math.floor(next() * offered.length)];
        if (!pick) break;
        cv = apply(cv, bank, pick);
      }
    }
    expect(checked).toBeGreaterThan(500);
  });
});

describe('a section not on the CV comes back only by its own Show (A4)', () => {
  const bank = proposalBank();

  it.each(['summary', 'experience', 'projects', 'skills', 'education', 'awards'] as const)('with %s not on the CV', (section: CvSection) => {
    // A role, a project and a skill off the CV first, so each list has something it must then leave out.
    const start =
      section === 'experience'
        ? apply(master(bank), bank, { edit: 'takeOff', at: { entry: 'role', index: 2, id: 'r_old' } })
        : section === 'projects'
          ? apply(master(bank), bank, { edit: 'takeOff', at: { entry: 'project', index: 1, id: 'p_lint' } })
          : master(bank);
    const before = offers(start, bank);
    if (section === 'experience') expect(before.rolesOff.length).toBeGreaterThan(0);
    if (section === 'projects') expect(before.projectsOff.length).toBeGreaterThan(0);
    if (section === 'skills') expect(before.skillsOff.length).toBeGreaterThan(0);
    const cv = apply(start, bank, { edit: 'hideSection', section });
    expectNoSectionBackUnseen(cv, bank);
    const allowed = offers(cv, bank);
    expect(allowed.sections.find((row) => row.section === section)).toMatchObject({ index: null, show: true });
    if (section === 'experience') expect(allowed.rolesOff).toEqual([]);
    if (section === 'projects') expect(allowed.projectsOff).toEqual([]);
    if (section === 'skills') expect(allowed.skillsOff).toEqual([]);
    if (section === 'summary') expect(allowed.summary).toEqual({ kind: 'off' });
    expect(allowed.showFirst).toEqual(section === 'experience' || section === 'projects' || section === 'skills' ? [section] : []);
    // An entry in a section not on the CV offers no Show either.
    if (section === 'experience' || section === 'projects')
      for (const [key, can] of allowed.entries) if (key.startsWith(section === 'experience' ? 'role/' : 'project/')) expect(can.show).toEqual([]);
  });

  it('a section that holds nothing takes a first item, and the outcome says it is back', () => {
    const bank = proposalBank();
    let cv = master(bank);
    for (const index of [2, 1, 0]) cv = apply(cv, bank, { edit: 'takeOff', at: { entry: 'role', index, id: cv.roles[index]?.id as string } });
    cv = apply(cv, bank, { edit: 'hideSection', section: 'experience' });
    expect(holdsContent(cv, bank, 'experience')).toBe(false);
    const allowed = offers(cv, bank);
    // In the bank's own order: putOn puts each at its place, newest first.
    expect(allowed.rolesOff.map((role) => role.roleId)).toEqual(bank.roles.map((role) => role.id));
    expect(allowed.showFirst).toEqual([]);
    const made = save(cv, bank, { edit: 'putOn', roleId: 'r_acme' });
    if (made.kind !== 'ok') throw new Error('refused');
    expect(made.cv.sections).toContain('experience');
    expect(doneSentence({ edit: 'putOn', roleId: 'r_acme' }, cv, made.cv)).toBe(`${e.done.putOn} ${e.sectionBack('Experience')}`);
  });

  it('a summary not on the CV that prints nothing takes a pick, and comes back with it', () => {
    let cv = apply(master(bank), bank, { edit: 'setSummary', id: null });
    cv = apply(cv, bank, { edit: 'hideSection', section: 'summary' });
    const allowed = offers(cv, bank);
    expect(allowed.summary).toEqual({ kind: 'pick', current: null, choices: [{ id: 's_main', text: 'Frontend engineer who ships checkout flows.' }] });
    const back = apply(cv, bank, { edit: 'setSummary', id: 's_main' });
    expect(back.sections).toContain('summary');
    expect(doneSentence({ edit: 'setSummary', id: 's_main' }, cv, back)).toBe(`${e.done.setSummary} ${e.sectionBack('Summary')}`);
  });
});

describe('what the headline, the summary, sections and skills allow (offers)', () => {
  const bank = proposalBank();

  it('the headline: none or another of the bank’s, and a headline the bank lost is said', () => {
    const cv = master(bank);
    expect(offers(cv, bank).headline).toEqual({ current: 'Frontend engineer', inBank: true, choices: ['', 'Product engineer'] });
    const lost = { ...cv, headline: 'Head of everything' };
    expect(offers(lost, bank).headline).toEqual({ current: 'Head of everything', inBank: false, choices: ['', 'Frontend engineer', 'Product engineer'] });
    const none = apply(cv, bank, { edit: 'setHeadline', headline: '' });
    expect(offers(none, bank).headline.choices).toEqual(['Frontend engineer', 'Product engineer']);
  });

  it('the summary: a pick, or why it is kept as it is, never calling text beside an id the user’s', () => {
    const cv = master(bank);
    expect(offers(cv, bank).summary).toEqual({ kind: 'pick', current: { id: 's_main', text: 'Frontend engineer who ships checkout flows.', usable: true }, choices: [{ id: null, text: '' }] });
    expect(offers({ ...cv, summary: { from: 'written', text: 'I build things.' } }, bank).summary).toEqual({ kind: 'kept', why: 'typed' });
    expect(offers({ ...cv, summary: { from: 's_main', text: 'Copied words.' } }, bank).summary).toEqual({ kind: 'kept', why: 'text' });
    expect(offers({ ...cv, summary: { from: 's_main', text: '', note: 1 } as CvVersion['summary'] }, bank).summary).toEqual({ kind: 'kept', why: 'unknown' });
    expect(e.kept.text).not.toMatch(/your own words/i);
    // A summary the bank lost: said, with no words to show.
    expect(offers({ ...cv, summary: { from: 's_gone', text: '' } }, bank).summary).toMatchObject({ kind: 'pick', current: { id: 's_gone', text: null, usable: false } });
  });

  it('sections: each listed one by its place, then those not listed that can be shown; How I work has no control', () => {
    const cv: CvVersion = { ...master(bank), sections: ['summary', 'how-i-work', 'experience', 'skills', 'education'] };
    const rows = offers(cv, bank).sections;
    expect(rows.map((row) => [row.section, row.index, row.up, row.down, row.hide, row.show])).toEqual([
      ['summary', 0, false, true, true, false],
      ['how-i-work', 1, false, false, false, false],
      ['experience', 2, true, true, true, false],
      ['skills', 3, true, true, true, false],
      ['education', 4, true, false, true, false],
      ['projects', null, false, false, false, true],
      ['awards', null, false, false, false, true],
    ]);
    const empty = { ...master({ ...bank, awards: [] }), sections: ['summary', 'awards'] as CvSection[] };
    expect(offers(empty, { ...bank, awards: [] }).sections.find((row) => row.section === 'awards')).toMatchObject({ index: 1, prints: false });
  });

  it('a listed section that prints nothing says why, never blaming a bank that holds plenty (FIX 1 on the diff)', () => {
    let cv = master(bank);
    for (const index of [2, 1, 0]) cv = apply(cv, bank, { edit: 'takeOff', at: { entry: 'role', index, id: cv.roles[index]?.id as string } });
    for (const index of [1, 0]) cv = apply(cv, bank, { edit: 'takeOff', at: { entry: 'project', index, id: cv.projects[index]?.id as string } });
    expect(bank.roles.length).toBeGreaterThan(0);
    const rows = offers(cv, bank).sections;
    const noteOf = (section: CvSection) => {
      const row = rows.find((held) => held.section === section);
      return row ? sectionNote(row) : 'no row';
    };
    expect(noteOf('experience')).toBe(e.printsNothingCv);
    expect(noteOf('projects')).toBe(e.printsNothingCv);
    expect(noteOf('experience')).not.toMatch(/fact bank/);
    expect(noteOf('summary')).toBeNull();
    // The roles it could hold are still offered just below.
    expect(offers(cv, bank).rolesOff.length).toBe(bank.roles.length);
    // Education and awards print as the bank holds them: with none there, that is the cause.
    const noEducation = { ...bank, education: [] };
    const listed = { ...master(noEducation), sections: ['summary', 'education'] as CvSection[] };
    const educationRow = offers(listed, noEducation).sections.find((row) => row.section === 'education');
    expect(educationRow).toMatchObject({ index: 1, prints: false });
    expect(sectionNote(educationRow as NonNullable<typeof educationRow>)).toBe(e.printsNothingBank);
    expect(sectionNote({ section: 'how-i-work', index: 1, prints: false })).toBe(e.howIWorkKept);
    expect(sectionNote({ section: 'projects', index: null, prints: false })).toBe(e.notOnCv);
  });

  it('skills: moves, hides, other names, and the bank’s skills to add with the Skills card’s counts', () => {
    const cv = master(bank);
    const allowed = offers(cv, bank);
    expect([...allowed.skills]).toEqual([
      ['0/React', { up: false, down: true, hide: true, names: ['React.js'] }],
      ['1/Next.js', { up: true, down: true, hide: true, names: [] }],
      ['2/TypeScript', { up: true, down: false, hide: true, names: ['TS'] }],
    ]);
    expect(allowed.skillsOff).toEqual([
      { name: 'Figma', proof: { facts: 0, notForCv: 0 } },
      { name: 'Kubernetes', proof: { facts: 0, notForCv: 1 } },
    ]);
    const odd: CvVersion = { ...cv, skills: cv.skills.map((skill, at) => (at === 1 ? ({ ...skill, note: 1 } as typeof skill) : skill)) };
    expect(offers(odd, bank).skills.get('1/Next.js')?.hide).toBe('unknown');
  });

  it('works out every section and 30 skills of 3 names each (a measure for the PR, not a clock test)', () => {
    const skills: Bank['skills'] = Array.from({ length: 30 }, (_, at) => ({ name: `Skill ${at}`, aliases: [`S${at}`, `Sk${at}`], group: 'tool', factIds: [] }));
    const wide: Bank = {
      ...proposalBank(),
      skills,
      // The fixture's own facts keep a project on the CV, so every section is listed.
      facts: [...proposalBank().facts, ...Array.from({ length: 40 }, (_, at) => fact(`f_w${at}`, 'r_acme', at + 10, { skills: [`Skill ${at % 30}`] }))],
    };
    const cv = master(wide);
    const started = performance.now();
    const allowed = offers(cv, wide);
    const took = performance.now() - started;
    expect(allowed.skills.size).toBe(30);
    expect([...allowed.skills.values()].every((can) => can.names.length === 2)).toBe(true);
    expect(allowed.sections.length).toBe(6);
    console.info(`offers on 40 lines, 6 sections and 30 skills × 3 names: ${took.toFixed(1)} ms`);
  });
});

describe('a save against a bank that changed after the dry run (A6)', () => {
  it('refuses each new edit with its own sentence', () => {
    const bank = proposalBank();
    const cv = master(bank);
    const changed: Bank = {
      ...bank,
      headlines: ['Frontend engineer'],
      skills: bank.skills.filter((skill) => skill.name !== 'Figma').map((skill) => (skill.name === 'TypeScript' ? { ...skill, aliases: [] } : skill)),
      summaries: [{ id: 's_other', text: 'Another.', factIds: ['f_acme-forms'] }],
    };
    const cases: [CvEdit, string][] = [
      [{ edit: 'setHeadline', headline: 'Product engineer' }, 'not-in-bank'],
      [{ edit: 'showSkill', name: 'Figma' }, 'not-in-bank'],
      [{ edit: 'spellSkill', at: { index: 2, name: 'TypeScript' }, shownAs: 'TS' }, 'not-a-name'],
      [{ edit: 'setSummary', id: 's_main' }, 'not-usable'],
    ];
    const withNone = apply(cv, bank, { edit: 'setSummary', id: null });
    for (const [edit, code] of cases) {
      expect(save(withNone, bank, edit).kind).toBe('ok');
      const made = save(withNone, changed, edit);
      expect(made).toEqual({ kind: 'refused', code });
      if (made.kind === 'refused') expect(editSentence(made.code, edit.edit)).not.toBe(strings.applications.savedCv.changed);
    }
    // Showing a section that now holds nothing.
    const offEdu = apply(cv, bank, { edit: 'hideSection', section: 'education' });
    expect(save(offEdu, { ...bank, education: [] }, { edit: 'showSection', section: 'education' })).toEqual({ kind: 'refused', code: 'empty' });
    // A summary that now holds its own text.
    expect(editSentence('own-words', 'setSummary')).toBe(e.refused.ownWordsSummary);
  });
});

describe('what the card says after a saved part edit', () => {
  const bank = proposalBank();

  it('hiding a section points at “Not on this CV”; showing one says it is back; a spelling names itself', () => {
    const cv = master(bank);
    const hidden = apply(cv, bank, { edit: 'hideSection', section: 'projects' });
    expect(doneSentence({ edit: 'hideSection', section: 'projects' }, cv, hidden)).toBe('Projects hidden. What it holds is kept, under “Not on this CV”.');
    expect(doneSentence({ edit: 'showSection', section: 'projects' }, hidden, cv)).toBe('Projects is on this CV again.');
    expect(doneSentence({ edit: 'spellSkill', at: { index: 0, name: 'React' }, shownAs: 'React.js' }, cv, cv)).toBe('Skill shown as React.js.');
    expect(doneSentence({ edit: 'moveSection', section: 'projects', way: 'up' }, cv, cv)).toBe('Section moved.');
  });

  it('names a control by its visible word first, and cuts what it acts on at 80 characters', () => {
    expect(e.named('Hide', 'Built the checkout.')).toBe('Hide: Built the checkout.');
    const long = 'x'.repeat(200);
    expect(e.named('Hide', long)).toBe(`Hide: ${'x'.repeat(79)}…`);
    expect([...e.named('Hide', long)].length).toBe('Hide: '.length + 80);
    expect(e.showNamed(long)).toBe(`Show: ${'x'.repeat(79)}…`);
    expect(e.heldBackAt(2, 3)).toBe('a line that can’t be shown, 2 of 3');
  });
});

describe('an edit and its Undo give back the stored version, fields this app doesn’t know and all', () => {
  it('for a skill shown as another name', () => {
    const bank = proposalBank();
    const json = JSON.parse(writeCv(master(bank))) as Record<string, unknown> & { skills: object[] };
    json.skills[2] = { ...json.skills[2], 'x-skill': 1 };
    const read = readCv(JSON.stringify(json));
    if (read.kind !== 'ok') throw new Error('reads');
    const stored = read.cv;
    const made = editToSave(readOf(recordOf(stored, 3)), bank, undefined, { edit: 'spellSkill', at: { index: 2, name: 'TypeScript' }, shownAs: 'TS' }, CLICK);
    if (made.kind !== 'ok') throw new Error('refused');
    expect(writeCv(made.cv)).toContain('"x-skill": 1');
    const undo = undoToSave({ folder: FOLDER, before: made.before, madeAt: 4 }, recordOf(made.cv, 4));
    expect(undo && writeCv(undo.cv)).toBe(writeCv(stored));
  });
});

describe('the one gate, read from the source (nit 1)', () => {
  const E1 = ['hideLine', 'moveLine', 'swapLine', 'showFact', 'oneLineOnly', 'takeOff', 'putOn', 'moveProject', 'setHeadline', 'setSummary', 'showSection', 'hideSection', 'moveSection', 'showSkill', 'hideSkill', 'moveSkill', 'spellSkill'];
  const source = readFileSync(new URL('./cv-edit-screen.ts', import.meta.url), 'utf8');
  const runEditBody = source.slice(source.indexOf('function runEdit('), source.indexOf('export function runChange('));

  it('calls the E1 edits only inside runEdit, which only runChange calls', () => {
    const outside = source.replace(runEditBody, '');
    for (const name of E1) expect(outside, name).not.toMatch(new RegExp(`\\b${name}\\(`));
    expect(source).not.toMatch(/export function runEdit/);
    expect(outside.match(/\brunEdit\(/g)).toHaveLength(1);
    expect(source).toContain('const result = runEdit(cv, bank, brief, edit);\n  return result.kind === \'ok\' && sameChoices(cv, result.cv)');
    // editToSave and offers both go through runChange.
    expect(source).toContain('const result = runChange(read.cv, bank, brief, edit);');
    expect(source).toContain('const run = (edit: CvEdit) => runChange(cv, bank, undefined, edit);');
  });
});
