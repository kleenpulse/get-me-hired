// Adjusting a CV version by hand (FR-14.11, FR-16.3, FR-16.5) and how far it is
// from the master CV (FR-14.10). Pure: no React, no storage, no clock.
//
// Every edit takes a version and the bank, and gives a new version or a reason
// it was refused. The rules every edit keeps:
//
// - Nothing passed in is changed. A changed object is built by spreading the
//   old one, so a field this app doesn't know (readCv keeps them on the object
//   itself) stays on every object the edit keeps.
// - No edit adds a problem: cvProblemList's keys after the edit are inside the
//   keys before it, against the same bank (addsNoProblem). A version that a bank
//   change broke can still be edited, and an edit may end a problem.
// - An edit is addressed by place and checked against what was shown: a stale
//   address is refused (`moved`), never applied to whatever sits there now.
// - A line holding its own words (a `text`, or `writtenByUser`) is never removed
//   or replaced (`own-words`): no screen can type the words back yet.
// - An object holding a field this app doesn't know is never removed or
//   replaced (`unknown-fields`, the owner's choice of 2026-12-05): no screen
//   shows such a field, and none can put it back.
// - Roles stay newest first (FR-14.3): a role is put on the CV at its place
//   and never moved by hand. A line never leaves its role or project.
// - Content brings its section: an edit that puts something into a section the
//   version doesn't list puts the section in, at its place in DEFAULT_SECTIONS'
//   order. Hiding a section keeps what it holds.
// - No edit touches `touch`, `template`, `pageBudget`, `waivers`, `revision`,
//   `bankVersionAt`, or any line's `text`. The screen that saves an edit sets
//   `bankVersionAt` (the owner's choice of 2026-12-05).

import type { Bank, Fact } from './bank';
import { usableSummaries } from './bank-edit';
import { resolveEvidence, type Brief } from './brief';
import {
  cvProblemList,
  holdsUnknown,
  NO_TEMPLATE,
  rolesNewestFirst,
  SUMMARY_WRITTEN,
  summaryWords,
  type CvLine,
  type CvProject,
  type CvRole,
  type CvSection,
  type CvSkill,
  type CvVersion,
} from './cv';
import { proposeVersion } from './cv-propose';

type BriefPart = Pick<Brief, 'requirements' | 'evidence'>;

export type CvEditProblem =
  /** The address no longer names what was shown. */
  | 'moved'
  /** The line holds its own words. */
  | 'own-words'
  /** The object holds a field this app doesn't know. */
  | 'unknown-fields'
  /** The edit would make a problem the version didn't have. */
  | 'adds-problem'
  /** The fact, role, project, skill or headline is not the bank's. */
  | 'not-in-bank'
  /** The fact is marked "not for CVs". */
  | 'not-for-cv'
  /** The fact, role or skill is on the CV already. */
  | 'on-cv'
  /** The fact belongs to another role or project. */
  | 'other-entry'
  /** Already first or last. */
  | 'edge'
  /** The summary can't be used on a CV as it stands in the bank. */
  | 'not-usable'
  /** The section has nothing to show. */
  | 'empty'
  /** "How I work": the app never puts it in a version (§11.8). */
  | 'how-i-work'
  /** Not one of the skill's names in the bank. */
  | 'not-a-name';

export type EditCv = { kind: 'ok'; cv: CvVersion } | { kind: 'invalid'; code: CvEditProblem };

/** A role or a project of the version, as shown: its list, its place there and its id. */
export interface EntryAt {
  entry: 'role' | 'project';
  index: number;
  id: string;
}

/** A line of the version, as shown: its role or project, its place there and its facts. */
export interface LineAt extends EntryAt {
  line: number;
  factIds: readonly string[];
}

/** A skill of the version, as shown: its place and its name. */
export interface SkillAt {
  index: number;
  name: string;
}

export type Way = 'up' | 'down';

/** The sections a version may list, in the order a section is put back in (the proposal's, core/cv-propose.ts). */
export const DEFAULT_SECTIONS: readonly CvSection[] = ['summary', 'experience', 'projects', 'skills', 'education', 'awards'];

const refused = (code: CvEditProblem): EditCv => ({ kind: 'invalid', code });

/**
 * Counts of each key, kept per version and bank object: a screen asks many dry runs of one version (offers in
 * app/cv-edit-screen.ts), and its keys are worked out once. Versions and banks are never changed in place (every
 * edit builds new objects), so a kept count is never stale; the cache holds nothing alive.
 */
const counted = new WeakMap<CvVersion, WeakMap<Bank, Map<string, number>>>();
function keyCounts(cv: CvVersion, bank: Bank): Map<string, number> {
  const byBank = counted.get(cv) ?? new WeakMap<Bank, Map<string, number>>();
  counted.set(cv, byBank);
  const held = byBank.get(bank);
  if (held) return held;
  const counts = new Map<string, number>();
  for (const { key } of cvProblemList(cv, bank)) counts.set(key, (counts.get(key) ?? 0) + 1);
  byBank.set(bank, counts);
  return counts;
}

/**
 * Whether `after` holds no problem `before` didn't, both against `bank`: every key of `after` is a key of `before`,
 * at most as many times. Paths are set aside, since they shift when a line moves or goes.
 */
export function addsNoProblem(before: CvVersion, after: CvVersion, bank: Bank): boolean {
  const held = keyCounts(before, bank);
  for (const [key, count] of keyCounts(after, bank)) if (count > (held.get(key) ?? 0)) return false;
  return true;
}

const finish = (before: CvVersion, after: CvVersion, bank: Bank): EditCv => (addsNoProblem(before, after, bank) ? { kind: 'ok', cv: after } : refused('adds-problem'));

const ownWords = (line: CvLine) => line.text !== undefined || line.writtenByUser === true;
const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, at) => id === b[at]);
const allLines = (cv: CvVersion) => [...cv.roles, ...cv.projects].flatMap((entry) => entry.facts);
const onCv = (cv: CvVersion, factId: string) => allLines(cv).some((line) => line.factIds.includes(factId));

/**
 * The section put in at its place in DEFAULT_SECTIONS' order: right after the last section listed that comes before
 * it there. The Saved CV card draws an empty summary or skills section at the same place (app/cv-view.ts).
 */
export function withSection(sections: readonly CvSection[], section: CvSection): CvSection[] {
  if (sections.includes(section)) return [...sections];
  const rank = DEFAULT_SECTIONS.indexOf(section);
  let after = -1;
  sections.forEach((held, at) => {
    const heldRank = DEFAULT_SECTIONS.indexOf(held);
    if (heldRank >= 0 && heldRank < rank) after = at;
  });
  return [...sections.slice(0, after + 1), section, ...sections.slice(after + 1)];
}

/** The requirements a fact backs in the evidence in force, in the brief's order: as the proposal fills `backs`. */
function backsOf(brief: BriefPart | undefined, bank: Pick<Bank, 'facts'>, factId: string): string[] {
  if (!brief) return [];
  const entries = new Map(resolveEvidence(brief, bank).evidence.map((entry) => [entry.requirementId, entry]));
  return brief.requirements.flatMap((requirement) => (entries.get(requirement.id)?.factIds.includes(factId) ? [requirement.id] : []));
}

/** The role or project an address names, when it still names it. */
function entryOf(cv: CvVersion, at: EntryAt): CvRole | CvProject | null {
  const list: readonly (CvRole | CvProject)[] = at.entry === 'role' ? cv.roles : cv.projects;
  const entry = list[at.index];
  return entry && entry.id === at.id ? entry : null;
}

/** The line an address names, when it still names it. */
function lineOf(cv: CvVersion, at: LineAt): CvLine | null {
  const line = entryOf(cv, at)?.facts[at.line];
  return line && sameIds(line.factIds, at.factIds) ? line : null;
}

/** The version with one role or project's lines given anew (a role with none left becomes one line). */
function withLines(cv: CvVersion, at: EntryAt, facts: CvLine[]): CvVersion {
  if (at.entry === 'role')
    return { ...cv, roles: cv.roles.map((role, index) => (index === at.index ? { ...role, facts, mode: facts.length === 0 ? 'line' : role.mode } : role)) };
  return { ...cv, projects: cv.projects.map((project, index) => (index === at.index ? { ...project, facts } : project)) };
}

const moved = <T>(list: readonly T[], from: number, way: Way): T[] | null => {
  const to = way === 'up' ? from - 1 : from + 1;
  if (to < 0 || to >= list.length) return null;
  const out = [...list];
  [out[from], out[to]] = [out[to] as T, out[from] as T];
  return out;
};

/** Where a role goes in the version's list: before the first role the bank holds that is older. */
function roleIndex(cv: CvVersion, bank: Bank, roleId: string): number {
  const ranks = new Map(rolesNewestFirst(bank).map((role, at) => [role.id, at]));
  const rank = ranks.get(roleId) ?? Number.MAX_SAFE_INTEGER;
  const at = cv.roles.findIndex((role) => (ranks.get(role.id) ?? -1) > rank);
  return at < 0 ? cv.roles.length : at;
}

/** A fact the CV may take: in the bank, not marked "not for CVs", not on the CV. */
function takeable(cv: CvVersion, bank: Bank, factId: string): Fact | CvEditProblem {
  const fact = bank.facts.find((held) => held.id === factId);
  if (!fact) return 'not-in-bank';
  if (fact.flags.notForCv) return 'not-for-cv';
  if (onCv(cv, factId)) return 'on-cv';
  return fact;
}

/** Takes a line off the CV. A role left with no line becomes one line; a project stays, empty, until taken off. */
export function hideLine(cv: CvVersion, bank: Bank, at: LineAt): EditCv {
  const line = lineOf(cv, at);
  if (!line) return refused('moved');
  if (ownWords(line)) return refused('own-words');
  if (holdsUnknown(line, 'line')) return refused('unknown-fields');
  const facts = (entryOf(cv, at) as CvRole | CvProject).facts.filter((_, index) => index !== at.line);
  return finish(cv, withLines(cv, at, facts), bank);
}

/**
 * Puts a fact on the CV, at the end of its own role or project. A role or project the CV doesn't hold is put on
 * (a role at its place, a project at the end), a role shown as one line is shown in full, and the section comes
 * with it. `backs` is read from the evidence in force, as the proposal fills it.
 */
export function showFact(cv: CvVersion, bank: Bank, factId: string, brief: BriefPart | undefined): EditCv {
  const fact = takeable(cv, bank, factId);
  if (typeof fact === 'string') return refused(fact);
  const line: CvLine = { factIds: [fact.id], backs: backsOf(brief, bank, fact.id) };
  if (bank.roles.some((role) => role.id === fact.parent)) {
    const index = cv.roles.findIndex((role) => role.id === fact.parent);
    const roles =
      index >= 0
        ? cv.roles.map((role, at) => (at === index ? { ...role, mode: 'full' as const, facts: [...role.facts, line] } : role))
        : (() => {
            const at = roleIndex(cv, bank, fact.parent);
            return [...cv.roles.slice(0, at), { id: fact.parent, mode: 'full' as const, facts: [line] }, ...cv.roles.slice(at)];
          })();
    return finish(cv, { ...cv, roles, sections: withSection(cv.sections, 'experience') }, bank);
  }
  if (bank.projects.some((project) => project.id === fact.parent)) {
    const index = cv.projects.findIndex((project) => project.id === fact.parent);
    const projects =
      index >= 0 ? cv.projects.map((project, at) => (at === index ? { ...project, facts: [...project.facts, line] } : project)) : [...cv.projects, { id: fact.parent, facts: [line] }];
    return finish(cv, { ...cv, projects, sections: withSection(cv.sections, 'projects') }, bank);
  }
  return refused('not-in-bank');
}

/** Moves a line up or down inside its role or project. */
export function moveLine(cv: CvVersion, bank: Bank, at: LineAt, way: Way): EditCv {
  if (!lineOf(cv, at)) return refused('moved');
  const facts = moved((entryOf(cv, at) as CvRole | CvProject).facts, at.line, way);
  if (!facts) return refused('edge');
  return finish(cv, withLines(cv, at, facts), bank);
}

/** Puts another fact of the same role or project in a line's place (FR-16.5): a new line, never a copy of the old one. */
export function swapLine(cv: CvVersion, bank: Bank, at: LineAt, factId: string, brief: BriefPart | undefined): EditCv {
  const line = lineOf(cv, at);
  if (!line) return refused('moved');
  if (ownWords(line)) return refused('own-words');
  if (holdsUnknown(line, 'line')) return refused('unknown-fields');
  const fact = takeable(cv, bank, factId);
  if (typeof fact === 'string') return refused(fact);
  if (fact.parent !== at.id) return refused('other-entry');
  const facts = (entryOf(cv, at) as CvRole | CvProject).facts.map((held, index) => (index === at.line ? { factIds: [fact.id], backs: backsOf(brief, bank, fact.id) } : held));
  return finish(cv, withLines(cv, at, facts), bank);
}

/** Shows a role as one line: employer, title and dates, with no lines. */
export function oneLineOnly(cv: CvVersion, bank: Bank, at: EntryAt): EditCv {
  if (at.entry !== 'role') return refused('moved');
  const role = entryOf(cv, at);
  if (!role) return refused('moved');
  if (role.facts.some(ownWords)) return refused('own-words');
  if (role.facts.some((line) => holdsUnknown(line, 'line'))) return refused('unknown-fields');
  return finish(cv, { ...cv, roles: cv.roles.map((held, index) => (index === at.index ? { ...held, mode: 'line' as const, facts: [] } : held)) }, bank);
}

/** Takes a role or project off the CV with its lines, also one the bank no longer holds. */
export function takeOff(cv: CvVersion, bank: Bank, at: EntryAt): EditCv {
  const entry = entryOf(cv, at);
  if (!entry) return refused('moved');
  if (entry.facts.some(ownWords)) return refused('own-words');
  if (holdsUnknown(entry, at.entry)) return refused('unknown-fields');
  const after = at.entry === 'role' ? { ...cv, roles: cv.roles.filter((_, index) => index !== at.index) } : { ...cv, projects: cv.projects.filter((_, index) => index !== at.index) };
  return finish(cv, after, bank);
}

/** Puts a role the CV doesn't hold on it as one line, at its place. */
export function putOn(cv: CvVersion, bank: Bank, roleId: string): EditCv {
  if (!bank.roles.some((role) => role.id === roleId)) return refused('not-in-bank');
  if (cv.roles.some((role) => role.id === roleId)) return refused('on-cv');
  const at = roleIndex(cv, bank, roleId);
  const roles = [...cv.roles.slice(0, at), { id: roleId, mode: 'line' as const, facts: [] }, ...cv.roles.slice(at)];
  return finish(cv, { ...cv, roles, sections: withSection(cv.sections, 'experience') }, bank);
}

/** Moves a project up or down. Roles never move (FR-14.3). */
export function moveProject(cv: CvVersion, bank: Bank, at: EntryAt, way: Way): EditCv {
  if (at.entry !== 'project' || !entryOf(cv, at)) return refused('moved');
  const projects = moved(cv.projects, at.index, way);
  if (!projects) return refused('edge');
  return finish(cv, { ...cv, projects }, bank);
}

/** One of the bank's headlines, or none (''). It may replace a headline the bank doesn't hold. */
export function setHeadline(cv: CvVersion, bank: Bank, headline: string): EditCv {
  if (headline !== '' && !bank.headlines.includes(headline)) return refused('not-in-bank');
  return finish(cv, { ...cv, headline }, bank);
}

/**
 * A summary the bank may put on a CV (by id), or none (null). Never over a summary holding its own text, or one
 * holding a field this app doesn't know. The summary is always a new object.
 */
export function setSummary(cv: CvVersion, bank: Bank, id: string | null): EditCv {
  if (cv.summary.text !== '') return refused('own-words');
  if (holdsUnknown(cv.summary, 'summary')) return refused('unknown-fields');
  if (id === null) return finish(cv, { ...cv, summary: { from: SUMMARY_WRITTEN, text: '' } }, bank);
  if (id === SUMMARY_WRITTEN || !usableSummaries(bank).some((summary) => summary.id === id)) return refused('not-usable');
  return finish(cv, { ...cv, summary: { from: id, text: '' }, sections: withSection(cv.sections, 'summary') }, bank);
}

/**
 * Whether a section has anything to show. A summary has when it gives words: one the bank lost, or can't use on a
 * CV, prints nothing (summaryWords).
 */
export function holdsContent(cv: CvVersion, bank: Bank, section: CvSection): boolean {
  switch (section) {
    case 'summary':
      return (summaryWords(cv, bank)?.text.trim() ?? '') !== '';
    case 'experience':
      return cv.roles.length > 0;
    case 'projects':
      return cv.projects.length > 0;
    case 'skills':
      return cv.skills.length > 0;
    case 'education':
      return bank.education.length > 0;
    case 'awards':
      return bank.awards.length > 0;
    default:
      return false;
  }
}

/** Shows a section again, at its place in DEFAULT_SECTIONS' order, with what it holds. */
export function showSection(cv: CvVersion, bank: Bank, section: CvSection): EditCv {
  if (section === 'how-i-work') return refused('how-i-work');
  if (cv.sections.includes(section)) return { kind: 'ok', cv };
  if (!holdsContent(cv, bank, section)) return refused('empty');
  return finish(cv, { ...cv, sections: withSection(cv.sections, section) }, bank);
}

/** Hides a section. What it holds is kept, and comes back with it. */
export function hideSection(cv: CvVersion, bank: Bank, section: CvSection): EditCv {
  if (section === 'how-i-work') return refused('how-i-work');
  if (!cv.sections.includes(section)) return { kind: 'ok', cv };
  return finish(cv, { ...cv, sections: cv.sections.filter((held) => held !== section) }, bank);
}

/** Moves a section up or down the page. */
export function moveSection(cv: CvVersion, bank: Bank, section: CvSection, way: Way): EditCv {
  if (section === 'how-i-work') return refused('how-i-work');
  const at = cv.sections.indexOf(section);
  if (at < 0) return refused('moved');
  const sections = moved(cv.sections, at, way);
  if (!sections) return refused('edge');
  return finish(cv, { ...cv, sections }, bank);
}

/** The bank's skill by its own name, and whether `shownAs` is one of its names. */
const bankSkill = (bank: Bank, name: string) => bank.skills.find((skill) => skill.name === name);
const isName = (skill: Bank['skills'][number], shownAs: string) => shownAs === skill.name || skill.aliases.includes(shownAs);

/**
 * Puts one of the bank's skills on the CV, at the end, shown as its name or one of its other names. Any skill the
 * bank holds, one with no proof too: FR-14.5 lets the user add it by hand.
 */
export function showSkill(cv: CvVersion, bank: Bank, name: string, shownAs: string = name): EditCv {
  const skill = bankSkill(bank, name);
  if (!skill) return refused('not-in-bank');
  if (cv.skills.some((held) => held.name === name)) return refused('on-cv');
  if (!isName(skill, shownAs)) return refused('not-a-name');
  return finish(cv, { ...cv, skills: [...cv.skills, { name, shownAs }], sections: withSection(cv.sections, 'skills') }, bank);
}

const skillOf = (cv: CvVersion, at: SkillAt): CvSkill | null => {
  const skill = cv.skills[at.index];
  return skill && skill.name === at.name ? skill : null;
};

/** Takes a skill off the CV, also one the bank no longer holds. */
export function hideSkill(cv: CvVersion, bank: Bank, at: SkillAt): EditCv {
  const skill = skillOf(cv, at);
  if (!skill) return refused('moved');
  if (holdsUnknown(skill, 'skill')) return refused('unknown-fields');
  return finish(cv, { ...cv, skills: cv.skills.filter((_, index) => index !== at.index) }, bank);
}

/** Moves a skill up or down. */
export function moveSkill(cv: CvVersion, bank: Bank, at: SkillAt, way: Way): EditCv {
  if (!skillOf(cv, at)) return refused('moved');
  const skills = moved(cv.skills, at.index, way);
  if (!skills) return refused('edge');
  return finish(cv, { ...cv, skills }, bank);
}

/** Shows a skill as another of its names in the bank (FR-14.5). */
export function spellSkill(cv: CvVersion, bank: Bank, at: SkillAt, shownAs: string): EditCv {
  const skill = skillOf(cv, at);
  if (!skill) return refused('moved');
  const held = bankSkill(bank, skill.name);
  if (!held) return refused('not-in-bank');
  if (!isName(held, shownAs)) return refused('not-a-name');
  return finish(cv, { ...cv, skills: cv.skills.map((item, index) => (index === at.index ? { ...item, shownAs } : item)) }, bank);
}

/**
 * The master CV (FRD §9.7): nothing linked, so every role newest first and then every project, each with every
 * fact a CV may use: facts marked "always show" first, then the rest in the bank's order. No title and no post,
 * so the headline is the bank's first and every skill is in the bank's own spelling. Null when the bank holds no
 * fact a CV may use.
 */
export function masterVersion(bank: Bank, at: string): CvVersion | null {
  if (!bank.facts.some((fact) => !fact.flags.notForCv)) return null;
  return proposeVersion({ bank, brief: undefined, post: '', title: '', at, template: NO_TEMPLATE, pageBudget: 1, touch: 'choose-order' }).version;
}

/**
 * How far a version is from the master CV (FR-14.10).
 *
 * Each master fact (one line each in the master) is counted once:
 * - `shown`: on the CV in a plain line (no `text`) holding only that fact, under its own role or project (its
 *   first such line there);
 * - `inText`: not shown, but held by a line with a `text` (a reword, or a line marked as the user's);
 * - `hidden`: neither.
 * So `masterLines = shown + inText + hidden`.
 *
 * Each line on the CV is counted once: a line giving a master fact its `shown`, `reworded` (a `text` and no
 * `writtenByUser`), `ownWords` (`writtenByUser`), or `other` (a plain line that gives no master fact: its fact is
 * gone, not for CVs, under another entry, on the CV already, or it holds no fact or several). Every line under a
 * role shown as one line is `other`, reworded and typed ones too: the page prints none of them.
 * So `cvLines = shown + reworded + ownWords + other`.
 *
 * `moved`: inside each role and project, the shown lines in their order, each read as its place in the master's
 * same entry; how many are not in the longest increasing run of those places, summed over entries. A project or
 * section moved is no line moved (the owner's choice of 2026-12-05).
 */
export interface ChangeCount {
  masterLines: number;
  shown: number;
  /** `shown`, split by where the lines stand: under roles (Experience) and under projects (Projects). */
  shownIn: { experience: number; projects: number };
  inText: number;
  hidden: number;
  moved: number;
  cvLines: number;
  reworded: number;
  ownWords: number;
  other: number;
}

/** The length of the longest strictly increasing run in a list. */
function longestRun(values: readonly number[]): number {
  const tails: number[] = [];
  for (const value of values) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((tails[mid] as number) < value) low = mid + 1;
      else high = mid;
    }
    tails[low] = value;
  }
  return tails.length;
}

export function changeCount(cv: CvVersion, bank: Bank): ChangeCount {
  const master = masterVersion(bank, '');
  /** Each master fact: its entry and its place among that entry's lines. */
  const places = new Map<string, { entry: string; at: number }>();
  for (const entry of master ? [...master.roles, ...master.projects] : [])
    entry.facts.forEach((line, at) => {
      const id = line.factIds[0];
      if (id !== undefined) places.set(id, { entry: entry.id, at });
    });

  // A master fact is shown only under its own entry, so the order of the entries changes no count.
  const entries = [...cv.roles.map((entry) => ({ entry, section: 'experience' as const })), ...cv.projects.map((entry) => ({ entry, section: 'projects' as const }))];
  const shownIn = { experience: 0, projects: 0 };

  const shown = new Set<string>();
  const inTextFacts = new Set<string>();
  let reworded = 0;
  let ownWords = 0;
  let other = 0;
  let moved = 0;
  let cvLines = 0;
  for (const { entry, section } of entries) {
    const runs: number[] = [];
    // A role shown as one line prints none of the lines it holds (only a file gives such a role, and cvProblems
    // counts it): each is `other`, so its facts are left out.
    const printsLines = !('mode' in entry) || entry.mode !== 'line';
    for (const line of entry.facts) {
      cvLines += 1;
      if (!printsLines) {
        other += 1;
        continue;
      }
      if (line.writtenByUser === true) {
        ownWords += 1;
        for (const id of line.factIds) inTextFacts.add(id);
        continue;
      }
      if (line.text !== undefined) {
        reworded += 1;
        for (const id of line.factIds) inTextFacts.add(id);
        continue;
      }
      const id = line.factIds.length === 1 ? line.factIds[0] : undefined;
      const place = id === undefined ? undefined : places.get(id);
      if (id === undefined || !place || place.entry !== entry.id || shown.has(id)) {
        other += 1;
        continue;
      }
      shown.add(id);
      shownIn[section] += 1;
      runs.push(place.at);
    }
    moved += runs.length - longestRun(runs);
  }
  const masterLines = places.size;
  const inText = [...inTextFacts].filter((id) => places.has(id) && !shown.has(id)).length;
  return { masterLines, shown: shown.size, shownIn, inText, hidden: masterLines - shown.size - inText, moved, cvLines, reworded, ownWords, other };
}
