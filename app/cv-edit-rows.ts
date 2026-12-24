// Where the answer to one press in edit mode is said on the Saved CV card (DESIGN.md, Focus): in the row of the control
// that was pressed. The plain part, with no React, so every case can be tested.
//
// An edit is refused most often because the application changed in another tab, and then it is read again: by the time
// the sentence is read, the row can stand elsewhere, stand for something else, or be gone. So a row is known by what it
// holds (a fact, a role, a project, a skill, a section), and the sentence goes where that stands now. Its place counts
// only between two rows that hold the same. With no such row left it is said under the card's title: always in exactly
// one place.

import { entryKey, lineKey, skillKey, type CvEdit, type Offers, type SectionRow } from './cv-edit-screen';
import type { DrawnProject, DrawnRole, VersionView } from './cv-view';

type LineAt = Extract<CvEdit, { edit: 'hideLine' }>['at'];
type EntryAt = Extract<CvEdit, { edit: 'takeOff' }>['at'];
type SkillAt = Extract<CvEdit, { edit: 'hideSkill' }>['at'];

/** A row of edit mode: its own key, by its place, and what it holds, wherever that stands. */
export interface EditRow {
  key: string;
  holds: string;
}

/** The key of each kind of row, as components/CvEditor.tsx draws them. */
export const rowKey = {
  headline: 'headline',
  summary: 'summary',
  section: (row: Pick<SectionRow, 'index' | 'section'>) => `section/${row.index ?? 'off'}/${row.section}`,
  line: (at: LineAt) => `line/${lineKey(at)}`,
  entry: (at: EntryAt) => `entry/${entryKey(at)}`,
  /** A fact the CV doesn't hold, in the list of the row or project given by `owner`. */
  fact: (owner: string, factId: string) => `fact/${owner}/${factId}`,
  roleOff: (id: string) => `role-off/${id}`,
  projectOff: (id: string) => `project-off/${id}`,
  skill: (at: SkillAt) => `skill/${skillKey(at)}`,
  skillOff: (name: string) => `skill-off/${name}`,
};

const factsOf = (ids: readonly string[]) => `facts/${ids.join('+')}`;

/** What an edit is about. A fact, a role or a skill is the same one on the CV and off it. */
export function holdsOf(edit: CvEdit): string {
  switch (edit.edit) {
    case 'hideLine':
    case 'moveLine':
    case 'swapLine':
      return factsOf(edit.at.factIds);
    case 'showFact':
      return factsOf([edit.factId]);
    case 'oneLineOnly':
    case 'takeOff':
    case 'moveProject':
      return `${edit.at.entry}/${edit.at.id}`;
    case 'putOn':
      return `role/${edit.roleId}`;
    case 'setHeadline':
      return 'headline';
    case 'setSummary':
      return 'summary';
    case 'showSection':
    case 'hideSection':
    case 'moveSection':
      return `section/${edit.section}`;
    case 'showSkill':
      return `skill/${edit.name}`;
    case 'hideSkill':
    case 'moveSkill':
    case 'spellSkill':
      return `skill/${edit.at.name}`;
  }
}

/** The roles and projects the bank no longer holds that can be taken off, as the list under the CV shows them. */
export const goneShown = (view: VersionView, allowed: Offers) => view.goneEntries.filter((held) => allowed.entries.get(entryKey(held.at))?.takeOff === true);

/** Every row edit mode draws, from the values it draws them from, top to bottom. */
export function editRows(view: VersionView, allowed: Offers): EditRow[] {
  const rows: EditRow[] = [];
  const add = (key: string, holds: string) => void rows.push({ key, holds });
  const facts = (owner: string, list: readonly { factId: string }[]) => list.forEach((fact) => add(rowKey.fact(owner, fact.factId), factsOf([fact.factId])));

  for (const row of allowed.sections) add(rowKey.section(row), `section/${row.section}`);
  add(rowKey.headline, 'headline');
  const entry = (drawn: DrawnRole | DrawnProject) => {
    for (const { at } of drawn.lines) if (at) add(rowKey.line(at), factsOf(at.factIds));
    const can = drawn.at && allowed.entries.get(entryKey(drawn.at));
    if (!drawn.at || !can) return;
    const own = entryKey(drawn.at);
    for (const { at } of view.heldBack) if (entryKey(at) === own) add(rowKey.line(at), factsOf(at.factIds));
    add(rowKey.entry(drawn.at), `${drawn.at.entry}/${drawn.at.id}`);
    facts(rowKey.entry(drawn.at), can.show);
  };
  for (const { kind } of view.cv.order) {
    if (kind === 'summary') add(rowKey.summary, 'summary');
    if (kind === 'experience') view.cv.roles.forEach(entry);
    if (kind === 'projects') view.cv.projects.forEach(entry);
    if (kind === 'skills') for (const { at } of view.cv.skills) if (at) add(rowKey.skill(at), `skill/${at.name}`);
  }
  for (const { at } of goneShown(view, allowed)) add(rowKey.entry(at), `${at.entry}/${at.id}`);
  for (const role of allowed.rolesOff) add(rowKey.roleOff(role.roleId), `role/${role.roleId}`);
  for (const project of allowed.projectsOff) {
    add(rowKey.projectOff(project.projectId), `project/${project.projectId}`);
    facts(rowKey.projectOff(project.projectId), project.show);
  }
  for (const skill of allowed.skillsOff) add(rowKey.skillOff(skill.name), `skill/${skill.name}`);
  return rows;
}

/** The key of the one row that says the answer to a press made in `pressed`, or null: the card's title does. */
export function rowSaying(pressed: EditRow, rows: readonly EditRow[]): string | null {
  const same = rows.filter((row) => row.holds === pressed.holds);
  return (same.find((row) => row.key === pressed.key) ?? same[0])?.key ?? null;
}
