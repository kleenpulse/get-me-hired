import { describe, expect, it } from 'vitest';
import type { Bank } from '@/core/bank';
import { NO_TEMPLATE, readCv, writeCv, type CvLine, type CvVersion } from '@/core/cv';
import { masterVersion, type CvEditProblem, type LineAt } from '@/core/cv-edit';
import { fact, proposalBank } from '@/fixtures/proposal';
import { doneSentence, editSentence, editToSave, entryKey, lineKey, offers, outcomeOfSave, readOf, undoToSave, type CvEdit, type EditOutcome } from './cv-edit-screen';
import type { ApplicationRecord } from './storage';
import { strings } from './strings';

// Editing a saved CV by hand (E2b1): the one maker of what an edit and an Undo save, what a version allows, and a
// sentence for every way an edit ends without a save. Nobody here is real.

const AT = '2026-12-05T10:00:00.000Z';
const CLICK = '2026-12-05T11:30:00.000Z';
const FOLDER = '2026-12-05-acme-frontend-engineer';

const master = (bank: Bank = proposalBank()): CvVersion => {
  const version = masterVersion(bank, AT);
  if (!version) throw new Error('the fixture bank has facts a CV may use');
  return version;
};
const recordOf = (cv: unknown, writtenAt = 3): ApplicationRecord =>
  ({ folder: FOLDER, posting: { text: 'A post.', link: '', foundOn: '' }, writtenAt, ...(cv === undefined ? {} : { cv }) }) as unknown as ApplicationRecord;
const lineAt = (cv: CvVersion, id: string, line: number): LineAt => {
  const index = cv.roles.findIndex((role) => role.id === id);
  return { entry: 'role', index, id, line, factIds: [...(cv.roles[index]?.facts[line]?.factIds ?? [])] };
};

describe('one read of a record (readOf)', () => {
  it('gives the record’s writtenAt and the version it holds', () => {
    const cv = master();
    expect(readOf(recordOf(cv, 7))).toEqual({ writtenAt: 7, cv });
  });

  it('gives no version for a record with none, or one this app can’t read', () => {
    expect(readOf(recordOf(undefined, 2))).toEqual({ writtenAt: 2, cv: null });
    expect(readOf(recordOf({ roles: 'not a list' }, 2))).toEqual({ writtenAt: 2, cv: null });
  });
});

describe('what an edit saves (editToSave)', () => {
  const bank = proposalBank();

  it('runs the edit on the read’s version, sets the click’s time, and keeps the read’s own version for Undo', () => {
    const read = readOf(recordOf(master(bank)));
    const made = editToSave(read, bank, undefined, { edit: 'hideLine', at: lineAt(read.cv as CvVersion, 'r_acme', 0) }, CLICK);
    if (made.kind !== 'ok') throw new Error('refused');
    expect(made.cv.bankVersionAt).toBe(CLICK);
    expect(made.cv.roles.find((role) => role.id === 'r_acme')?.facts).toHaveLength(1);
    expect(made.before).toBe(read.cv);
  });

  it('builds no edit over a record with no version, or one it can’t read, or with no bank', () => {
    const at = lineAt(master(bank), 'r_acme', 0);
    expect(editToSave(readOf(recordOf(undefined)), bank, undefined, { edit: 'hideLine', at }, CLICK)).toEqual({ kind: 'refused', code: 'moved' });
    expect(editToSave(readOf(recordOf({ roles: 1 })), bank, undefined, { edit: 'hideLine', at }, CLICK)).toEqual({ kind: 'refused', code: 'moved' });
    expect(editToSave(readOf(recordOf(master(bank))), null, undefined, { edit: 'hideLine', at }, CLICK)).toEqual({ kind: 'refused', code: 'moved' });
  });

  it('passes an edit’s refusal on, by its code', () => {
    const read = readOf(recordOf(master(bank)));
    expect(editToSave(read, bank, undefined, { edit: 'showFact', factId: 'f_acme-private' }, CLICK)).toEqual({ kind: 'refused', code: 'not-for-cv' });
    expect(editToSave(read, bank, undefined, { edit: 'moveLine', at: lineAt(read.cv as CvVersion, 'r_acme', 0), way: 'up' }, CLICK)).toEqual({ kind: 'refused', code: 'edge' });
  });

  it('makes every kind of edit it names', () => {
    const cv = master(bank);
    const read = readOf(recordOf(cv));
    const off = editToSave(read, bank, undefined, { edit: 'takeOff', at: { entry: 'role', index: 2, id: 'r_old' } }, CLICK);
    if (off.kind !== 'ok') throw new Error('refused');
    const edits: [CvEdit, CvVersion][] = [
      [{ edit: 'hideLine', at: lineAt(cv, 'r_acme', 0) }, cv],
      [{ edit: 'moveLine', at: lineAt(cv, 'r_acme', 0), way: 'down' }, cv],
      [{ edit: 'oneLineOnly', at: { entry: 'role', index: 1, id: 'r_acme' } }, cv],
      [{ edit: 'takeOff', at: { entry: 'project', index: 1, id: 'p_lint' } }, cv],
      [{ edit: 'moveProject', at: { entry: 'project', index: 1, id: 'p_lint' }, way: 'up' }, cv],
      [{ edit: 'putOn', roleId: 'r_old' }, off.cv],
      [{ edit: 'showFact', factId: 'f_old-a' }, off.cv],
    ];
    for (const [edit, on] of edits) expect(editToSave(readOf(recordOf(on)), bank, undefined, edit, CLICK).kind).toBe('ok');
    const hidden = editToSave(read, bank, undefined, { edit: 'hideLine', at: lineAt(cv, 'r_acme', 1) }, CLICK);
    if (hidden.kind !== 'ok') throw new Error('refused');
    expect(editToSave(readOf(recordOf(hidden.cv)), bank, undefined, { edit: 'swapLine', at: lineAt(hidden.cv, 'r_acme', 0), factId: 'f_acme-forms' }, CLICK).kind).toBe('ok');
  });
});

describe('what an Undo saves (undoToSave)', () => {
  const bank = proposalBank();

  it('puts back the version the edit was made from, only while the record is still at the edit’s own write', () => {
    const before = master(bank);
    const made = editToSave(readOf(recordOf(before, 3)), bank, undefined, { edit: 'hideLine', at: lineAt(before, 'r_acme', 0) }, CLICK);
    if (made.kind !== 'ok') throw new Error('refused');
    const ticket = { folder: FOLDER, before: made.before, madeAt: 4 };
    expect(undoToSave(ticket, recordOf(made.cv, 4))).toEqual({ read: { writtenAt: 4, cv: made.cv }, cv: before });
    expect(undoToSave(ticket, recordOf(made.cv, 5))).toBeNull();
    expect(undoToSave(ticket, { ...recordOf(made.cv, 4), folder: 'another' })).toBeNull();
  });

  it('after an edit and its Undo, the version is the one stored before, fields this app doesn’t know and all', () => {
    const json = JSON.parse(writeCv(master(bank))) as Record<string, unknown> & { roles: { facts: object[] }[] };
    json['x-top'] = 1;
    json.roles[0] = { ...json.roles[0], 'x-role': 1 } as { facts: object[] };
    const read = readCv(JSON.stringify(json));
    if (read.kind !== 'ok') throw new Error('reads');
    const stored = read.cv;
    const made = editToSave(readOf(recordOf(stored, 3)), bank, undefined, { edit: 'moveLine', at: lineAt(stored, 'r_acme', 0), way: 'down' }, CLICK);
    if (made.kind !== 'ok') throw new Error('refused');
    const undo = undoToSave({ folder: FOLDER, before: made.before, madeAt: 4 }, recordOf(made.cv, 4));
    expect(undo && writeCv(undo.cv)).toBe(writeCv(stored));
  });
});

describe('what a version allows (offers)', () => {
  const bank = proposalBank();

  it('offers each line only the moves, hides and swaps its edits allow, never one at the edge', () => {
    const cv = master(bank);
    const allowed = offers(cv, bank);
    const first = allowed.lines.get(lineKey(lineAt(cv, 'r_acme', 0)));
    const last = allowed.lines.get(lineKey(lineAt(cv, 'r_acme', 1)));
    expect(first).toMatchObject({ up: false, down: true, hide: true, kept: null });
    expect(last).toMatchObject({ up: true, down: false, hide: true });
    // Every fact of the role a CV may use is on the CV: nothing to swap.
    expect(first?.swap).toEqual([]);
    for (const [key, can] of allowed.lines) {
      const [entry, index, id, line] = key.split('/');
      const role = entry === 'role' ? cv.roles[Number(index)] : cv.projects[Number(index)];
      const at: LineAt = { entry: entry as 'role' | 'project', index: Number(index), id: id as string, line: Number(line), factIds: [...(role?.facts[Number(line)]?.factIds ?? [])] };
      for (const way of ['up', 'down'] as const)
        expect(editToSave(readOf(recordOf(cv)), bank, undefined, { edit: 'moveLine', at, way }, CLICK).kind === 'ok').toBe(can[way]);
    }
  });

  it('offers a swap and a show for a fact of the role the CV doesn’t hold', () => {
    const cv = master(bank);
    const made = editToSave(readOf(recordOf(cv)), bank, undefined, { edit: 'hideLine', at: lineAt(cv, 'r_acme', 1) }, CLICK);
    if (made.kind !== 'ok') throw new Error('refused');
    const allowed = offers(made.cv, bank);
    expect(allowed.lines.get(lineKey(lineAt(made.cv, 'r_acme', 0)))?.swap.map((choice) => choice.factId)).toEqual(['f_acme-forms']);
    expect(allowed.entries.get(entryKey({ entry: 'role', index: 1, id: 'r_acme' }))?.show.map((choice) => choice.factId)).toEqual(['f_acme-forms']);
  });

  it('says why a line holding its own wording, or unknown data, can’t be hidden, by its kind', () => {
    const base = master(bank);
    const typed: CvLine = { factIds: [], text: 'A line I typed.', writtenByUser: true, backs: [] };
    const reword: CvLine = { factIds: ['f_acme-forms'], text: 'Built the forms.', backs: [] };
    const odd = { factIds: ['f_acme-checkout'], backs: [], note: 'x' } as CvLine;
    const cv: CvVersion = { ...base, touch: 'reword', roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: [odd, reword, typed] } : role)) };
    const allowed = offers(cv, bank);
    const kept = (line: number) => allowed.lines.get(lineKey(lineAt(cv, 'r_acme', line)));
    expect(kept(0)).toMatchObject({ hide: 'unknown', kept: 'unknown', swap: [] });
    expect(kept(1)).toMatchObject({ hide: 'reworded', kept: 'reworded', swap: [] });
    expect(kept(2)).toMatchObject({ hide: 'typed', kept: 'typed', swap: [] });
    // The edits ask for own wording first, and the first such line here is a reword.
    expect(allowed.entries.get(entryKey({ entry: 'role', index: 1, id: 'r_acme' }))).toMatchObject({ oneLine: 'reworded', takeOff: 'reworded' });
    // A role whose only kept part is unknown data says so.
    const onlyOdd: CvVersion = { ...base, roles: base.roles.map((role) => (role.id === 'r_acme' ? { ...role, facts: [odd] } : role)) };
    expect(offers(onlyOdd, bank).entries.get(entryKey({ entry: 'role', index: 1, id: 'r_acme' }))).toMatchObject({ oneLine: 'unknown', takeOff: 'unknown' });
  });

  it('lists the roles to put on and the projects to show, only those an edit allows', () => {
    const cv = master(bank);
    const off = editToSave(readOf(recordOf(cv)), bank, undefined, { edit: 'takeOff', at: { entry: 'role', index: 2, id: 'r_old' } }, CLICK);
    if (off.kind !== 'ok') throw new Error('refused');
    const lint = editToSave(readOf(recordOf(off.cv)), bank, undefined, { edit: 'takeOff', at: { entry: 'project', index: 1, id: 'p_lint' } }, CLICK);
    if (lint.kind !== 'ok') throw new Error('refused');
    const allowed = offers(lint.cv, bank);
    expect(allowed.rolesOff.map((role) => role.roleId)).toEqual(['r_old']);
    expect(allowed.projectsOff).toEqual([{ projectId: 'p_lint', name: 'Map Lint', show: [{ factId: 'f_lint-rule', text: 'Did a thing (f_lint-rule).' }] }]);
    expect(offers(cv, bank).rolesOff).toEqual([]);
  });

  it('works out a CV of 40 lines with 6 swap options each (a measure for the PR, not a clock test)', () => {
    const wide: Bank = { ...proposalBank(), facts: [...Array.from({ length: 46 }, (_, at) => fact(`f_w${at}`, 'r_acme', at))] };
    const cv = master(wide);
    const made = (() => {
      let held = cv;
      for (let at = 45; at >= 40; at -= 1) {
        const result = editToSave(readOf(recordOf(held)), wide, undefined, { edit: 'hideLine', at: lineAt(held, 'r_acme', at) }, CLICK);
        if (result.kind !== 'ok') throw new Error('refused');
        held = result.cv;
      }
      return held;
    })();
    const started = performance.now();
    const allowed = offers(made, wide);
    const took = performance.now() - started;
    expect(allowed.lines.size).toBe(40);
    expect([...allowed.lines.values()].every((can) => can.swap.length === 6)).toBe(true);
    console.info(`offers on 40 lines × 6 swap options: ${took.toFixed(1)} ms`);
  });
});

describe('a sentence for every way an edit ends without a save (FIX 1)', () => {
  // Records: a code added to either union and not listed here fails to type-check.
  const codes: Record<CvEditProblem, true> = {
    moved: true,
    'own-words': true,
    'unknown-fields': true,
    'adds-problem': true,
    'not-in-bank': true,
    'not-for-cv': true,
    'on-cv': true,
    'other-entry': true,
    edge: true,
    'not-usable': true,
    empty: true,
    'how-i-work': true,
    'not-a-name': true,
  };
  const outcomes: Record<Exclude<EditOutcome, CvEditProblem>, true> = { stale: true, newer: true, failed: true, refusedBank: true, refusedFormat: true };

  it('gives each one a sentence, for a line’s edit and for the summary’s', () => {
    for (const outcome of [...Object.keys(codes), ...Object.keys(outcomes)] as EditOutcome[])
      for (const edit of [undefined, 'hideLine', 'setSummary'] as const) expect(editSentence(outcome, edit).length).toBeGreaterThan(10);
  });

  it('a summary is never called a line, and a name the bank lost has its own sentence (E2b2)', () => {
    const e = strings.applications.savedCv.edit;
    expect(editSentence('own-words', 'setSummary')).toBe(e.refused.ownWordsSummary);
    expect(editSentence('own-words', 'setSummary')).not.toMatch(/\bline\b|your own words/i);
    expect(editSentence('own-words', 'hideLine')).toBe(e.refused.ownWords);
    expect(editSentence('not-a-name', 'spellSkill')).toBe(e.refused.notAName);
    expect(editSentence('how-i-work')).toBe(strings.applications.savedCv.changed);
  });

  it('gives a move at an edge the "changed" sentence, and an edit its own sentence for the bank and the format', () => {
    const s = strings.applications.savedCv;
    expect(editSentence('edge')).toBe(s.changed);
    expect(editSentence('refusedBank')).toBe(s.edit.refused.addsProblem);
    expect(editSentence('refusedFormat')).not.toBe(s.refusedFormat);
    expect(outcomeOfSave({ outcome: 'refused', why: 'bank', problems: [] })).toBe('refusedBank');
    expect(outcomeOfSave({ outcome: 'refused', why: 'format', problems: [] })).toBe('refusedFormat');
    expect(outcomeOfSave({ outcome: 'stale' })).toBe('stale');
  });

  it('never calls a reword the user’s own words', () => {
    const e = strings.applications.savedCv.edit;
    expect(e.kept.reworded).not.toMatch(/own words/i);
    expect(e.refused.ownWords).not.toMatch(/your own words/i);
    expect(e.kept.typed).toMatch(/your own words/i);
  });

  it('says what each saved edit did', () => {
    const cv = master();
    const at = lineAt(cv, 'r_acme', 0);
    const entry = { entry: 'role', index: 1, id: 'r_acme' } as const;
    const skill = { index: 0, name: 'React' };
    // A record: an edit added to the union and not listed here fails to type-check.
    const edits: Record<CvEdit['edit'], CvEdit> = {
      hideLine: { edit: 'hideLine', at },
      moveLine: { edit: 'moveLine', at, way: 'down' },
      swapLine: { edit: 'swapLine', at, factId: 'f_acme-forms' },
      showFact: { edit: 'showFact', factId: 'f_old-a' },
      oneLineOnly: { edit: 'oneLineOnly', at: entry },
      takeOff: { edit: 'takeOff', at: entry },
      putOn: { edit: 'putOn', roleId: 'r_old' },
      moveProject: { edit: 'moveProject', at: { entry: 'project', index: 1, id: 'p_lint' }, way: 'up' },
      setHeadline: { edit: 'setHeadline', headline: 'Product engineer' },
      setSummary: { edit: 'setSummary', id: null },
      showSection: { edit: 'showSection', section: 'projects' },
      hideSection: { edit: 'hideSection', section: 'projects' },
      moveSection: { edit: 'moveSection', section: 'projects', way: 'up' },
      showSkill: { edit: 'showSkill', name: 'Figma' },
      hideSkill: { edit: 'hideSkill', at: skill },
      moveSkill: { edit: 'moveSkill', at: skill, way: 'down' },
      spellSkill: { edit: 'spellSkill', at: skill, shownAs: 'React.js' },
    };
    for (const edit of Object.values(edits)) expect(doneSentence(edit, cv, cv)).toMatch(/\.$/);
  });
});

describe('the reserved template word is never an edit’s', () => {
  it('an edit keeps the version’s template', () => {
    const bank = proposalBank();
    const cv = master(bank);
    const made = editToSave(readOf(recordOf(cv)), bank, undefined, { edit: 'hideLine', at: lineAt(cv, 'r_acme', 0) }, CLICK);
    expect(made.kind === 'ok' && made.cv.template).toBe(NO_TEMPLATE);
  });
});

describe('what offers leaves out (E2b1)', () => {
  it('offers no take-off that would add a problem, and never calls such a refusal "kept"', () => {
    // Newest first the bank is r_now, r_acme, r_old; this version holds r_old, r_now, r_acme: one problem.
    const bank = proposalBank();
    const base = master(bank);
    const by = (id: string) => base.roles.find((role) => role.id === id);
    const cv: CvVersion = { ...base, roles: [by('r_old'), by('r_now'), by('r_acme')].filter((role) => role !== undefined) };
    const allowed = offers(cv, bank);
    expect(allowed.entries.get(entryKey({ entry: 'role', index: 1, id: 'r_now' }))?.takeOff).toBe(false);
    expect(allowed.entries.get(entryKey({ entry: 'role', index: 0, id: 'r_old' }))?.takeOff).toBe(true);
  });

  it('lists no project the CV doesn’t hold when none of its facts can go on a CV', () => {
    const bank = proposalBank();
    const kept = { ...bank, facts: bank.facts.map((held) => (held.parent === 'p_lint' ? { ...held, flags: { notForCv: true } } : held)) };
    const cv = master(kept);
    expect(cv.projects.map((project) => project.id)).toEqual(['p_tide']);
    expect(offers(cv, kept).projectsOff).toEqual([]);
  });
});
