import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CvEditLists, cvEditSlots, CvSectionsBlock } from '@/components/CvEditor';
import { CvSections } from '@/components/CvSections';
import type { Bank } from '@/core/bank';
import { SUMMARY_WRITTEN, type CvVersion } from '@/core/cv';
import { masterVersion } from '@/core/cv-edit';
import { proposalBank } from '@/fixtures/proposal';
import { editRows, holdsOf, rowKey, rowSaying, type EditRow } from './cv-edit-rows';
import { offers, runChange, type CvEdit } from './cv-edit-screen';
import { versionView } from './cv-view';
import { strings } from './strings';

// Where the answer to a press in edit mode is said (app/cv-edit-rows.ts): in exactly one row, or under the title.

const bank = proposalBank();
const master = (from: Bank = bank): CvVersion => {
  const cv = masterVersion(from, '2026-12-05T10:00:00.000Z');
  if (!cv) throw new Error('the fixture bank has facts a CV may use');
  return cv;
};
const after = (cv: CvVersion, ...edits: ((cv: CvVersion) => CvEdit)[]): CvVersion =>
  edits.reduce((held, next) => {
    const made = runChange(held, bank, undefined, next(held));
    if (made.kind !== 'ok') throw new Error(JSON.stringify([made, next(held)]));
    return made.cv;
  }, cv);

const entryOf = (cv: CvVersion, id: string) => {
  const entry = cv.roles.some((role) => role.id === id) ? 'role' : 'project';
  return { entry, id, index: (entry === 'role' ? cv.roles : cv.projects).findIndex((held) => held.id === id) } as const;
};
const lineOf = (cv: CvVersion, factId: string) => {
  for (const [entry, list] of [['role', cv.roles], ['project', cv.projects]] as const)
    for (const [index, held] of list.entries()) for (const [line, { factIds }] of held.facts.entries()) if (factIds.includes(factId)) return { entry, index, id: held.id, line, factIds: [...factIds] };
  throw new Error(`no line holds ${factId}`);
};
const hide = (factId: string) => (cv: CvVersion): CvEdit => ({ edit: 'hideLine', at: lineOf(cv, factId) });

/** What only a file gives: lines and entries the bank can't show, one fact, one skill and one role twice, a one-line role with lines. */
const odd = (): CvVersion => {
  const cv = master();
  const old = cv.roles.find((role) => role.id === 'r_old')!;
  const acme = cv.roles.find((role) => role.id === 'r_acme')!;
  return {
    ...cv,
    headline: 'Gone headline',
    roles: [
      ...cv.roles.map((role) =>
        role.id === 'r_acme'
          ? { ...role, facts: [...role.facts, structuredClone(role.facts[0]!), { factIds: ['f_gone'], backs: [] }, { factIds: ['f_gone2'], backs: [] }, { factIds: ['f_acme-forms'], backs: [], text: 'My own words.', writtenByUser: true }] }
          : role.id === 'r_old'
            ? { ...role, mode: 'line' as const }
            : role,
      ),
      { ...structuredClone(acme), facts: [] },
      { ...structuredClone(old), id: 'r_gone' },
      // Gone too, and never taken off: it holds the user's own words.
      { ...structuredClone(old), id: 'r_typed', facts: [{ factIds: ['f_lost'], backs: [], text: 'My own words.', writtenByUser: true }] },
    ],
    projects: [...cv.projects, { ...structuredClone(cv.projects[0]!), id: 'p_gone' }],
    skills: [...cv.skills, structuredClone(cv.skills[0]!)],
  };
};

const bare: Bank = { ...bank, headlines: [], summaries: [] };
const CASES: [string, CvVersion, Bank?][] = [
  ['the master', master()],
  ['lines, a role, a project and a skill off', after(master(), hide('f_acme-checkout'), hide('f_tide-docs'), (cv) => ({ edit: 'takeOff', at: entryOf(cv, 'r_old') }), (cv) => ({ edit: 'takeOff', at: entryOf(cv, 'p_lint') }), (cv) => ({ edit: 'hideSkill', at: { index: 0, name: cv.skills[0]!.name } }))],
  ['sections off', after(master(), () => ({ edit: 'hideSection', section: 'projects' }), () => ({ edit: 'hideSection', section: 'skills' }), () => ({ edit: 'hideSection', section: 'summary' }))],
  ['a role as one line', after(master(), (cv) => ({ edit: 'oneLineOnly', at: entryOf(cv, 'r_acme') }))],
  ['a file’s own', odd()],
  ['nothing in it', { ...master(), headline: '', roles: [], projects: [], skills: [] }],
  ['a summary of its own', { ...master(), summary: { ...master().summary, from: SUMMARY_WRITTEN, text: 'My own words.' } }],
  ['no headline and no summary to pick', { ...master(), headline: '', summary: { ...master().summary, from: SUMMARY_WRITTEN, text: '' } }, bare],
];

/** The three parts of edit mode as the card draws them, every row saying its own key. */
const drawnRows = (cv: CvVersion, held: Bank = bank) => {
  const view = versionView(cv, held, undefined);
  const allowed = offers(cv, held);
  const press = () => undefined;
  const say = (row: string) => createElement('i', { 'data-said': row });
  const html = [
    renderToStaticMarkup(createElement(CvSectionsBlock, { allowed, base: 'b', press, say })),
    renderToStaticMarkup(createElement(CvSections, { cv: view.cv, words: strings.applications.savedCv, edit: cvEditSlots(view, allowed, 'b', press, say) })),
    renderToStaticMarkup(createElement(CvEditLists, { view, allowed, base: 'b', press, say })),
  ].join('');
  return { rows: editRows(view, allowed), html, said: [...html.matchAll(/data-said="([^"]*)"/g)].map(([, key]) => key), ids: [...html.matchAll(/id="b-row-([^"]*)"/g)].map(([, key]) => key) };
};

/** Every press the controls of edit mode can make, by calling them. The parts have no state, so they are called as functions. */
const presses = (cv: CvVersion, held: Bank = bank) => {
  const view = versionView(cv, held, undefined);
  const allowed = offers(cv, held);
  const made: { edit: CvEdit; row: string }[] = [];
  const press = (edit: CvEdit, _focus: unknown, row: string) => void made.push({ edit, row });
  const say = () => null;
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!isValidElement(node)) return;
    const { type, props } = node as ReactElement<{ onClick?: () => void; onChange?: (value: string) => void; options?: { value: string }[]; id?: string; children?: ReactNode }>;
    if (props.onChange) return props.options?.forEach(({ value }) => props.onChange!(value));
    // An arrow is a part of its own, with its handler passed on.
    if (props.onClick) return props.onClick();
    walk(typeof type === 'function' ? (type as (props: unknown) => ReactNode)(props) : props.children);
  };
  const slots = cvEditSlots(view, allowed, 'b', press, say);
  walk(createElement(CvSectionsBlock, { allowed, base: 'b', press, say }));
  walk([slots.headline(), slots.summary(), ...view.cv.skills.map((skill) => slots.skill(skill))]);
  for (const entry of [...view.cv.roles, ...view.cv.projects]) walk([...entry.lines.map((line) => slots.line(line)), slots.entry(entry)]);
  walk(createElement(CvEditLists, { view, allowed, base: 'b', press, say }));
  return made;
};

describe('editRows: the rows edit mode draws', () => {
  it.each(CASES)('are the same, in the same order, each once: %s', (_, cv, held) => {
    const { rows, said } = drawnRows(cv, held);
    expect(said).toEqual(rows.map((row) => row.key));
    expect(new Set(said).size).toBe(said.length);
  });

  it('hold what the cases are meant to give', () => {
    const kinds = new Set(CASES.flatMap(([, cv]) => drawnRows(cv).rows.map((row) => row.key.split('/')[0])));
    expect([...kinds].sort()).toEqual(['entry', 'fact', 'headline', 'line', 'project-off', 'role-off', 'section', 'skill', 'skill-off', 'summary']);
    const holds = drawnRows(odd()).rows.map((row) => row.holds);
    for (const twice of ['facts/f_acme-checkout', 'role/r_acme']) expect(holds.filter((held) => held === twice)).toHaveLength(2);
    for (const gone of ['facts/f_gone', 'role/r_gone', 'project/p_gone']) expect(holds).toContain(gone);
    expect(holds).not.toContain('role/r_typed');
    // A row with no control still says what was pressed in it before the read: another tab took its choices away.
    const [, none, noBank] = CASES.at(-1)!;
    expect(presses(none, noBank).map(({ row }) => row)).not.toContain(rowKey.headline);
    expect(drawnRows(none, noBank).said).toEqual(expect.arrayContaining([rowKey.headline, rowKey.summary]));
  });
});

describe('every control answers in its own row', () => {
  it.each(CASES)('and the row holds what the edit is about: %s', (_, cv, held) => {
    const { rows, ids } = drawnRows(cv, held);
    const made = presses(cv, held);
    for (const { edit, row } of made) {
      expect(rows.find((held) => held.key === row)?.holds, JSON.stringify(edit)).toBe(holdsOf(edit));
      // Its row can be found on the page, so an answer knows where the press was made.
      expect(ids.filter((id) => id === row), row).toHaveLength(1);
    }
  });

  it('covers every kind of edit', () => {
    const kinds = new Set(CASES.flatMap(([, cv]) => presses(cv).map(({ edit }) => edit.edit)));
    expect([...kinds].sort()).toEqual(
      ['hideLine', 'hideSection', 'hideSkill', 'moveLine', 'moveProject', 'moveSection', 'moveSkill', 'oneLineOnly', 'putOn', 'setHeadline', 'setSummary', 'showFact', 'showSection', 'showSkill', 'spellSkill', 'swapLine', 'takeOff'].sort(),
    );
  });
});

describe('rowSaying: where the answer stands after the application was read again', () => {
  const rowsOf = (cv: CvVersion) => drawnRows(cv).rows;
  const pressed = (cv: CvVersion, factId: string): EditRow => ({ key: rowKey.line(lineOf(cv, factId)), holds: `facts/${factId}` });
  const start = master();

  it('in the row it was pressed in, when that is as it was', () => {
    const row = pressed(start, 'f_acme-checkout');
    expect(rowSaying(row, rowsOf(start))).toBe(row.key);
  });

  it('with the line, when that moved in the other tab: never at the place, where another line stands now', () => {
    const row = pressed(start, 'f_acme-checkout');
    const moved = after(start, (cv) => ({ edit: 'moveLine', at: lineOf(cv, 'f_acme-checkout'), way: 'down' }));
    const said = rowSaying(row, rowsOf(moved));
    expect(said).toBe(rowKey.line(lineOf(moved, 'f_acme-checkout')));
    expect(said).not.toBe(row.key);
  });

  it('with the fact, when the line was hidden or shown in the other tab', () => {
    const hidden = after(start, hide('f_acme-checkout'));
    const offRow = rowKey.fact(rowKey.entry(entryOf(hidden, 'r_acme')), 'f_acme-checkout');
    expect(rowSaying(pressed(start, 'f_acme-checkout'), rowsOf(hidden))).toBe(offRow);
    expect(rowSaying({ key: offRow, holds: holdsOf({ edit: 'showFact', factId: 'f_acme-checkout' }) }, rowsOf(start))).toBe(rowKey.line(lineOf(start, 'f_acme-checkout')));
  });

  it('with the role, project, skill or section, on the CV or off it', () => {
    const off = after(start, (cv) => ({ edit: 'takeOff', at: entryOf(cv, 'r_old') }), (cv) => ({ edit: 'takeOff', at: entryOf(cv, 'p_lint') }), (cv) => ({ edit: 'hideSkill', at: { index: 0, name: cv.skills[0]!.name } }), () => ({ edit: 'hideSection', section: 'education' }));
    const skill = start.skills[0]!.name;
    const at = (holds: string, cv: CvVersion) => rowSaying({ key: 'pressed', holds }, rowsOf(cv));
    expect([at('role/r_old', start), at('role/r_old', off)]).toEqual([rowKey.entry(entryOf(start, 'r_old')), rowKey.roleOff('r_old')]);
    expect([at('project/p_lint', start), at('project/p_lint', off)]).toEqual([rowKey.entry(entryOf(start, 'p_lint')), rowKey.projectOff('p_lint')]);
    expect([at(`skill/${skill}`, start), at(`skill/${skill}`, off)]).toEqual([rowKey.skill({ index: 0, name: skill }), rowKey.skillOff(skill)]);
    expect([at('section/education', start), at('section/education', off)]).toEqual([rowKey.section({ index: start.sections.indexOf('education'), section: 'education' }), rowKey.section({ index: null, section: 'education' })]);
  });

  it('under the title, when nothing drawn holds it', () => {
    const off = after(start, () => ({ edit: 'hideSection', section: 'projects' }));
    expect(rowSaying(pressed(start, 'f_tide-docs'), rowsOf(off))).toBeNull();
    expect(rowSaying(pressed(start, 'f_acme-checkout'), [])).toBeNull();
  });

  it('between two that hold the same: the one pressed, else the first', () => {
    const cv = odd();
    const rows = rowsOf(cv);
    const twice = rows.filter((row) => row.holds === 'facts/f_acme-checkout');
    expect(twice.map((row) => rowSaying(row, rows))).toEqual(twice.map((row) => row.key));
    expect(rowSaying({ key: 'line/elsewhere', holds: 'facts/f_acme-checkout' }, rows)).toBe(twice[0]!.key);
  });
});
