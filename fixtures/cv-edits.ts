// Walking every control the Saved CV card offers, for tests (E2b2 and E2b3). Nobody here is real.

import type { Bank } from '@/core/bank';
import type { CvVersion } from '@/core/cv';
import type { EntryAt, LineAt } from '@/core/cv-edit';
import { offers, type CvEdit } from '@/app/cv-edit-screen';

/** Every control offers gives for a version, as the edit its press names. */
export function everyOffered(cv: CvVersion, bank: Bank): CvEdit[] {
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

/** A small seeded random number source, so a failing run can be repeated. */
export function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}
