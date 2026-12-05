// A CV version, `cv.json` (FRD §6.14, §11.8): a list of choices over the fact
// bank. Which headline, which summary, which roles and projects, which facts
// under each, in what order, with what wording. It stores fact ids, never copies
// of facts (FR-14.1), so a fact's master wording changed in the bank changes
// every version that didn't override it (AC-14.1).
//
// Reading follows §11.4, as bank.json and brief.json do: a newer `version` is
// refused with its number, and a field this app doesn't know is kept as it is
// and listed. readCv checks the file's shape only. cvProblems then says how a
// version fits a bank: it marks and never repairs, and it changes neither.
//
// What cvProblems does NOT check, so an empty list never means "safe to print":
//
// - The words of a reworded line (a `text` with no `writtenByUser`). Nothing
//   here compares them with the line's facts: "over 250 commits" beside a fact
//   that says 212 gives no problem. That is the truth guard's work (FRD §6.15),
//   which is not built. Until it has run on a line, no screen may show a reword
//   as checked. lineWords says which kind of words a line gives for this reason.
// - The words of a line or a summary marked as the user's own (`writtenByUser`,
//   `from: "written"`). The file says the user wrote them; code can't tell the
//   user's typing from a model's draft (FR-14.7, FR-15.8).
// - `backs` (requirement ids from brief.json): what the evidence said when the
//   line was chosen. A screen reads the evidence in force, never this.
// - `waivers`: shape only.

import type { Bank, Role } from './bank';
import { usableSummaries } from './bank-edit';

/** The newest cv.json this app reads, and the one it writes. */
export const CV_VERSION = 1;

/** The sections a page may hold (§11.8). "experience" is the roles. */
export const CV_SECTIONS = ['summary', 'experience', 'projects', 'skills', 'education', 'awards', 'how-i-work'] as const;
export type CvSection = (typeof CV_SECTIONS)[number];

/** How far tailoring may go (FR-14.9): choose and order only, or reword too. */
export const TOUCH_LEVELS = ['choose-order', 'reword'] as const;
export type Touch = (typeof TOUCH_LEVELS)[number];

/** A role in full, or shrunk to one line: employer, title, dates (FR-14.2). */
export const ROLE_MODES = ['full', 'line'] as const;
export type RoleMode = (typeof ROLE_MODES)[number];

/** `summary.from` for the user's own text. Any other value is a summary's id in the bank. */
export const SUMMARY_WRITTEN = 'written';

/**
 * `template` for a version made before any template is built: a reserved word meaning no template was chosen
 * (§11.8, the owner's choice of 2026-12-04). Such a version's `pageBudget` was not measured either.
 */
export const NO_TEMPLATE = 'none';

export interface CvLine {
  /** The facts behind the line. Empty only when `writtenByUser` is true. */
  factIds: string[];
  /** Set only when reworded or written by hand. A line with none prints its one fact's master wording. */
  text?: string;
  writtenByUser?: boolean;
  /** Requirement ids from brief.json, as the evidence stood when the line was chosen. */
  backs: string[];
}

export interface CvRole {
  id: string;
  mode: RoleMode;
  facts: CvLine[];
}

export interface CvProject {
  id: string;
  facts: CvLine[];
}

export interface CvSkill {
  /** The bank's own name for the skill. */
  name: string;
  /** What the page prints: that name, or one of the skill's other names as the bank spells it (FR-14.5). */
  shownAs: string;
}

export interface CvWaiver {
  check: string;
  reason: string;
  at: string;
}

/** A CV version as §11.8 gives it. The file's `version` is not held here: writeCv writes the current one. */
export interface CvVersion {
  /** 1, 2, ... (FR-18.5). */
  revision: number;
  /** The time the bank was read. */
  bankVersionAt: string;
  template: string;
  pageBudget: 1 | 2;
  touch: Touch;
  /** One of the bank's headlines, or empty for none (FR-14.4). */
  headline: string;
  /**
   * `from` is a summary's id in the bank, and then `text` is empty and the page prints the bank's words, or it is
   * "written" and `text` is the user's own (empty: no summary).
   */
  summary: { from: string; text: string };
  sections: CvSection[];
  /** Newest first (FR-14.3). */
  roles: CvRole[];
  projects: CvProject[];
  skills: CvSkill[];
  waivers: CvWaiver[];
}

export type CvRead =
  /** `unknown`: the paths of fields this app doesn't know. They are kept, and written back. */
  | { kind: 'ok'; cv: CvVersion; unknown: string[] }
  /** Written by a newer app (§11.4): refused, never read in part. */
  | { kind: 'newer'; version: number }
  /** Not a version this app can read: each problem names the path of a field. */
  | { kind: 'invalid'; problems: string[] };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const wholeFromOne = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 1;

/** The fields of each object, in the order they are written (§11.8). Anything else on an object is unknown. */
const FIELDS = {
  cv: ['version', 'revision', 'bankVersionAt', 'template', 'pageBudget', 'touch', 'headline', 'summary', 'sections', 'roles', 'projects', 'skills', 'waivers'],
  summary: ['from', 'text'],
  role: ['id', 'mode', 'facts'],
  project: ['id', 'facts'],
  line: ['factIds', 'text', 'writtenByUser', 'backs'],
  skill: ['name', 'shownAs'],
  waiver: ['check', 'reason', 'at'],
} as const;

/** The most items any list in a cv.json may hold: far past any CV, short of a pasted book. As brief.json. */
export const MAX_CV_ITEMS = 500;
/** The longest text a cv.json field may hold. As brief.json. */
export const MAX_CV_TEXT = 10_000;

/**
 * Reads cv.json (§11.4, §11.8). Shape only: what the ids and names point at is cvProblems' question, since a file
 * can meet a bank other than the one it was made with. It never changes what it reads. A list over MAX_CV_ITEMS
 * is refused before any of its items is looked at.
 */
export function readCv(text: string): CvRead {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: 'invalid', problems: ['cv: is not JSON'] };
  }
  if (!isObject(parsed)) return { kind: 'invalid', problems: ['cv: must be an object'] };
  const value = parsed;
  const version = value.version;
  if (typeof version !== 'number' || !wholeFromOne(version)) return { kind: 'invalid', problems: ['cv.version: must be a whole number from 1'] };
  if (version > CV_VERSION) return { kind: 'newer', version };

  const problems: string[] = [];
  const unknown: string[] = [];
  const problem = (path: string, what: string) => void problems.push(`${path}: ${what}`);
  const string = (item: unknown, path: string): item is string => {
    if (typeof item !== 'string') problem(path, 'must be text');
    else if (item.length > MAX_CV_TEXT) problem(path, `is longer than ${MAX_CV_TEXT} characters`);
    else return true;
    return false;
  };
  const oneOf = (item: unknown, path: string, allowed: readonly string[]) => {
    if (typeof item !== 'string' || !allowed.includes(item)) problem(path, `must be one of ${allowed.join(', ')}`);
  };
  const list = (items: unknown, path: string, each: (item: unknown, path: string) => void) => {
    if (!Array.isArray(items)) return problem(path, 'must be a list');
    // Checked before anything in the list is read.
    if (items.length > MAX_CV_ITEMS) return problem(path, `holds more than ${MAX_CV_ITEMS}`);
    items.forEach((item, index) => each(item, `${path}[${index}]`));
  };
  const object = (item: unknown, path: string, fields: readonly string[], check: (item: Json) => void) => {
    if (!isObject(item)) return problem(path, 'must be an object');
    for (const key of Object.keys(item)) if (!fields.includes(key)) unknown.push(`${path}.${key}`);
    check(item);
  };
  const strings = (items: unknown, path: string) => list(items, path, (item, at) => void string(item, at));
  const lines = (items: unknown, path: string) =>
    list(items, path, (line, at) =>
      object(line, at, FIELDS.line, (item) => {
        strings(item.factIds, `${at}.factIds`);
        if (item.text !== undefined) string(item.text, `${at}.text`);
        if (item.writtenByUser !== undefined && typeof item.writtenByUser !== 'boolean') problem(`${at}.writtenByUser`, 'must be true or false');
        strings(item.backs, `${at}.backs`);
      }),
    );

  for (const key of Object.keys(value)) if (!(FIELDS.cv as readonly string[]).includes(key)) unknown.push(`cv.${key}`);
  if (!wholeFromOne(value.revision)) problem('cv.revision', 'must be a whole number from 1');
  const at = value.bankVersionAt;
  if (string(at, 'cv.bankVersionAt') && Number.isNaN(Date.parse(at))) problem('cv.bankVersionAt', 'must be a time');
  const template = value.template;
  if (string(template, 'cv.template') && (!template.trim() || /[\r\n]/.test(template))) problem('cv.template', 'must be one line, not empty');
  if (value.pageBudget !== 1 && value.pageBudget !== 2) problem('cv.pageBudget', 'must be 1 or 2');
  oneOf(value.touch, 'cv.touch', TOUCH_LEVELS);
  string(value.headline, 'cv.headline');
  object(value.summary, 'cv.summary', FIELDS.summary, (item) => {
    string(item.from, 'cv.summary.from');
    string(item.text, 'cv.summary.text');
  });
  const sections = new Set<unknown>();
  list(value.sections, 'cv.sections', (item, path) => {
    oneOf(item, path, CV_SECTIONS);
    if (sections.has(item)) problem(path, `"${String(item)}" is listed twice`);
    sections.add(item);
  });
  list(value.roles, 'cv.roles', (role, path) =>
    object(role, path, FIELDS.role, (item) => {
      string(item.id, `${path}.id`);
      oneOf(item.mode, `${path}.mode`, ROLE_MODES);
      lines(item.facts, `${path}.facts`);
    }),
  );
  list(value.projects, 'cv.projects', (project, path) =>
    object(project, path, FIELDS.project, (item) => {
      string(item.id, `${path}.id`);
      lines(item.facts, `${path}.facts`);
    }),
  );
  list(value.skills, 'cv.skills', (skill, path) =>
    object(skill, path, FIELDS.skill, (item) => {
      string(item.name, `${path}.name`);
      string(item.shownAs, `${path}.shownAs`);
    }),
  );
  list(value.waivers, 'cv.waivers', (waiver, path) =>
    object(waiver, path, FIELDS.waiver, (item) => {
      for (const key of FIELDS.waiver) string(item[key], `${path}.${key}`);
    }),
  );

  if (problems.length > 0) return { kind: 'invalid', problems };
  const { version: _version, ...cv } = value;
  return { kind: 'ok', cv: cv as unknown as CvVersion, unknown };
}

/** Known fields first, in a fixed order, then any unknown ones as they came. No prototype, so any field name is kept. */
function ordered(value: object, fields: readonly string[]): Json {
  const from = value as Json;
  const out = Object.create(null) as Json;
  for (const key of fields) if (Object.hasOwn(from, key)) out[key] = from[key];
  for (const key of Object.keys(from)) if (!Object.hasOwn(out, key)) out[key] = from[key];
  return out;
}

/**
 * Writes cv.json: the current version, fields in §11.8's order, unknown ones kept after them, two-space indent, one
 * newline at the end. The same version gives the same bytes.
 */
export function writeCv(cv: CvVersion): string {
  const line = (item: CvLine) => ordered(item, FIELDS.line);
  const withLines = (item: CvRole | CvProject, fields: readonly string[]) => {
    const out = ordered(item, fields);
    out.facts = item.facts.map(line);
    return out;
  };
  const out = ordered({ ...cv, version: CV_VERSION }, FIELDS.cv);
  out.summary = ordered(cv.summary, FIELDS.summary);
  out.roles = cv.roles.map((role) => withLines(role, FIELDS.role));
  out.projects = cv.projects.map((project) => withLines(project, FIELDS.project));
  out.skills = cv.skills.map((skill) => ordered(skill, FIELDS.skill));
  out.waivers = cv.waivers.map((waiver) => ordered(waiver, FIELDS.waiver));
  return `${JSON.stringify(out, null, 2)}\n`;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** A role's end as it sorts: one still held ("present") is newer than any month. */
export const endKey = (role: Pick<Role, 'end'>) => (role.end === 'present' ? '9999-99' : role.end);

/**
 * The bank's roles as the experience section stands them (FR-14.3): newest first, by end month with "present"
 * first, then by start month, and two roles with the same months in the bank's own order. One order for any bank,
 * so the same choices always print the same page.
 */
export function rolesNewestFirst(bank: Pick<Bank, 'roles'>): Role[] {
  return bank.roles
    .map((role, at) => ({ role, at }))
    .sort((a, b) => compare(endKey(b.role), endKey(a.role)) || compare(b.role.start, a.role.start) || a.at - b.at)
    .map((entry) => entry.role);
}

/**
 * How a version fits a bank: every way it doesn't, each naming the path of a field. Empty: every id and name is
 * the bank's, and the version keeps the rules below. It does not mean the version is safe to print: see the top of
 * this file for what is not checked (a reword's words above all). Neither the version nor the bank is changed.
 *
 * - A line with no `text` holds exactly one fact: it prints that fact's master wording.
 * - A line with a `text` and no `writtenByUser` is a reword: at least one fact, and only at touch "reword", so at
 *   "choose-order" every line that isn't the user's own is a fact's master wording (AC-14.6).
 * - A line with `writtenByUser` needs its `text`; it may hold no fact (FR-15.8).
 * - Every fact is in the bank, not marked "not for CVs", and under the role or project the line sits under. The
 *   page prints employer, title and dates from that role by code (FR-15.4), so a fact under another role would
 *   claim the work for the wrong employer.
 * - No fact is in two lines. No role or project is listed twice, and each is in the bank.
 * - A role in "line" mode holds no lines. Roles stand as rolesNewestFirst gives them (FR-14.3).
 * - The headline is empty or one of the bank's (FR-14.4).
 * - The summary is the user's own ("written"), or names a summary the bank may put on a CV (usableSummaries) and
 *   holds no copy of its words. "written" always reads as the user's own, also when a bank from a file holds a
 *   summary with that id: such a summary can't be named by a version.
 * - Each skill's `name` is a bank skill's own name, its `shownAs` that name or one of its other names as the bank
 *   spells it, and no skill is listed twice (FR-15.5, AC-14.5).
 */
export function cvProblems(cv: CvVersion, bank: Bank): string[] {
  return cvProblemList(cv, bank).map((item) => `${item.path}: ${item.what}`);
}

/**
 * One way a version doesn't fit a bank (cvProblems gives each as `${path}: ${what}`).
 *
 * `key` names the problem with no place in it: a code and the ids or names it is about, as
 * JSON.stringify([code, ...ids]), so no id holding ":" or "@" can stand for another key. A path moves when a line
 * above it goes or moves, and one `what` names a path too ("is already in cv.roles[0].facts[1]"), so only the keys
 * can tell whether a change made a new problem (addsNoProblem in core/cv-edit.ts).
 *
 * Two kinds of key name no fact: "summary-text" (a version has one summary), and the line-level ones
 * ("text-empty", "user-no-text", "reword-no-fact", "reword-touch", "line-facts"), which name the line's role or
 * project but not the line. Two such lines in one entry stand in for each other by count.
 */
export interface CvProblem {
  path: string;
  what: string;
  key: string;
}

/** The same problems as cvProblems, in the same order, each with its place-free key. */
export function cvProblemList(cv: CvVersion, bank: Bank): CvProblem[] {
  const problems: CvProblem[] = [];
  const problem = (path: string, what: string, code: string, ...ids: string[]) => void problems.push({ path, what, key: JSON.stringify([code, ...ids]) });

  if (cv.headline !== '' && !bank.headlines.includes(cv.headline)) problem('cv.headline', `"${cv.headline}" is not one of the bank's headlines`, 'headline', cv.headline);

  if (cv.summary.from !== SUMMARY_WRITTEN) {
    const id = cv.summary.from;
    if (!bank.summaries.some((summary) => summary.id === id)) problem('cv.summary.from', `"${id}" is not a summary in the bank`, 'summary-missing', id);
    else if (!usableSummaries(bank).some((summary) => summary.id === id)) problem('cv.summary.from', `"${id}" can't be used on a CV as it stands in the bank`, 'summary-unusable', id);
    if (cv.summary.text !== '') problem('cv.summary.text', 'must be empty when "from" names a summary: the page prints the bank\'s words', 'summary-text');
  }

  const facts = new Map(bank.facts.map((fact) => [fact.id, fact]));
  /** Each fact's first line, by path. */
  const placed = new Map<string, string>();
  const lines = (list: CvLine[], parent: string, path: string) =>
    list.forEach((line, index) => {
      const here = `${path}[${index}]`;
      const text = line.text;
      if (text !== undefined && !text.trim()) problem(`${here}.text`, 'must not be empty', 'text-empty', parent);
      if (line.writtenByUser) {
        if (text === undefined) problem(`${here}.text`, 'is missing: a line written by the user needs its words', 'user-no-text', parent);
      } else if (text !== undefined) {
        if (line.factIds.length === 0) problem(`${here}.factIds`, 'a reworded line needs at least one fact', 'reword-no-fact', parent);
        if (cv.touch !== 'reword') problem(`${here}.text`, 'a reworded line is only allowed when touch is "reword"', 'reword-touch', parent);
      } else if (line.factIds.length !== 1) {
        problem(`${here}.factIds`, 'a line with no text holds exactly one fact', 'line-facts', parent);
      }
      line.factIds.forEach((id, at) => {
        const where = `${here}.factIds[${at}]`;
        const fact = facts.get(id);
        if (!fact) problem(where, `"${id}" is not a fact in the bank`, 'fact-missing', id);
        else if (fact.flags.notForCv) problem(where, `"${id}" is marked "not for CVs"`, 'fact-not-for-cv', id);
        else if (fact.parent !== parent) problem(where, `"${id}" belongs to "${fact.parent}", not to "${parent}"`, 'fact-parent', id, parent);
        const first = placed.get(id);
        if (first !== undefined) problem(where, `"${id}" is already in ${first}`, 'twice', id);
        else placed.set(id, here);
      });
    });

  const newestFirst = rolesNewestFirst(bank).map((role) => role.id);
  const roles = new Set<string>();
  /** The last role the bank holds, as walked so far: its place in newestFirst and its id. */
  let before: { rank: number; id: string } | null = null;
  cv.roles.forEach((role, index) => {
    const path = `cv.roles[${index}]`;
    const rank = newestFirst.indexOf(role.id);
    if (rank < 0) problem(`${path}.id`, `"${role.id}" is not a role in the bank`, 'role-missing', role.id);
    if (roles.has(role.id)) problem(`${path}.id`, `"${role.id}" is listed twice`, 'role-twice', role.id);
    else if (rank >= 0) {
      if (before && rank < before.rank) problem(`${path}.id`, `"${role.id}" must stand before "${before.id}": roles are newest first`, 'order', role.id, before.id);
      before = { rank, id: role.id };
    }
    roles.add(role.id);
    if (role.mode === 'line' && role.facts.length > 0) problem(`${path}.facts`, 'a role shown as one line holds no lines', 'line-holds-lines', role.id);
    lines(role.facts, role.id, `${path}.facts`);
  });

  const projects = new Set<string>();
  cv.projects.forEach((project, index) => {
    const path = `cv.projects[${index}]`;
    if (!bank.projects.some((held) => held.id === project.id)) problem(`${path}.id`, `"${project.id}" is not a project in the bank`, 'project-missing', project.id);
    if (projects.has(project.id)) problem(`${path}.id`, `"${project.id}" is listed twice`, 'project-twice', project.id);
    projects.add(project.id);
    lines(project.facts, project.id, `${path}.facts`);
  });

  const skills = new Set<string>();
  cv.skills.forEach((skill, index) => {
    const path = `cv.skills[${index}]`;
    const held = bank.skills.find((item) => item.name === skill.name);
    if (!held) problem(`${path}.name`, `"${skill.name}" is not a skill's own name in the bank`, 'skill-missing', skill.name);
    else if (skill.shownAs !== held.name && !held.aliases.includes(skill.shownAs)) problem(`${path}.shownAs`, `"${skill.shownAs}" is not a name of "${held.name}" in the bank`, 'skill-spelling', skill.name, skill.shownAs);
    if (skills.has(skill.name)) problem(`${path}.name`, `"${skill.name}" is listed twice`, 'skill-twice', skill.name);
    skills.add(skill.name);
  });

  return problems;
}

/** The kinds of object in a cv.json that can hold fields this app doesn't know. */
export type CvPart = 'summary' | 'role' | 'project' | 'line' | 'skill';

/**
 * Whether an object of a version holds a field this app doesn't know (readCv keeps such fields on the object
 * itself). For a role or a project, its lines are asked too: removing it removes them.
 */
export function holdsUnknown(item: object, part: CvPart): boolean {
  const fields: readonly string[] = FIELDS[part];
  if (Object.keys(item).some((key) => !fields.includes(key))) return true;
  if (part === 'role' || part === 'project') return (item as CvRole | CvProject).facts.some((line) => holdsUnknown(line, 'line'));
  return false;
}

/**
 * The words a line gives, and whose they are:
 * - `master`: the fact's own wording, read from the bank now (AC-14.1).
 * - `reword`: the line's `text` in place of its facts' wording. NOT checked against those facts by anything here:
 *   the truth guard (FRD §6.15) must pass it before a screen shows it as checked.
 * - `user`: the line's `text`, marked in the file as written by the user (FR-15.8).
 */
export type LineWords = { kind: 'master' | 'reword' | 'user'; text: string };

/**
 * What a line prints, or null when it can't print as it stands: an empty `text`; a line of the user's with no
 * words; a line that is not the user's with no fact, or with one the bank doesn't hold or holds as "not for CVs"; a line with no
 * `text` and not exactly one fact (never the first of several). A line of the user's gives its words whatever its
 * facts are. It looks at neither where the line sits nor the version's touch level, so a reword in a version at
 * "choose-order" still comes back as `reword`: those are cvProblems' questions, and a caller prints only lines
 * of a version cvProblems passed.
 */
export function lineWords(line: CvLine, bank: Pick<Bank, 'facts'>): LineWords | null {
  const text = line.text;
  if (text !== undefined && !text.trim()) return null;
  if (line.writtenByUser) return text === undefined ? null : { kind: 'user', text };
  const facts = line.factIds.map((id) => bank.facts.find((fact) => fact.id === id));
  if (facts.length === 0 || facts.some((fact) => !fact || fact.flags.notForCv)) return null;
  if (text !== undefined) return { kind: 'reword', text };
  const [only] = facts;
  return only && facts.length === 1 ? { kind: 'master', text: only.text } : null;
}

/**
 * The summary a version gives: the bank's words for a summary it may put on a CV (`bank`, read now, never a copy in
 * the file), or the file's own text (`written`: the user's by the file's word, which code can't check; empty means
 * no summary). Null when the summary named is not in the bank or can't be used on a CV as it stands.
 */
export function summaryWords(cv: Pick<CvVersion, 'summary'>, bank: Bank): { kind: 'bank' | 'written'; text: string } | null {
  if (cv.summary.from === SUMMARY_WRITTEN) return { kind: 'written', text: cv.summary.text };
  const held = usableSummaries(bank).find((summary) => summary.id === cv.summary.from);
  return held ? { kind: 'bank', text: held.text } : null;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index]);

/**
 * Whether everything a version names by id reads the same in two banks: each fact (its words, its numbers, the
 * role or project it stands under), each role and project (what a page prints of it), and a summary named by
 * id. False when either bank lacks one of them. A version holds ids, never copies, so one made against `from`
 * and read against `to` prints `to`'s words: this says whether they are the words it was made with.
 *
 * It asks nothing cvProblems asks (the headline and the skills are held as text, and cvProblems reads them
 * against the bank in force), and it reads no line's `text`: a reword that came across a bank was worded
 * against the other bank's fact, and only the truth guard (FRD §6.15) can say whether it still holds.
 */
export function namesTheSame(cv: CvVersion, from: Bank, to: Bank): boolean {
  const both = <T extends { id: string }>(a: readonly T[], b: readonly T[], id: string, same: (x: T, y: T) => boolean): boolean => {
    const x = a.find((item) => item.id === id);
    const y = b.find((item) => item.id === id);
    return x !== undefined && y !== undefined && same(x, y);
  };
  const factIds = new Set([...cv.roles, ...cv.projects].flatMap((entry) => entry.facts.flatMap((line) => line.factIds)));
  for (const id of factIds) {
    if (!both(from.facts, to.facts, id, (x, y) => x.text === y.text && x.parent === y.parent && sameList(x.numbers, y.numbers))) return false;
  }
  for (const { id } of cv.roles) {
    const same = both(
      from.roles,
      to.roles,
      id,
      (x, y) => x.employer === y.employer && x.title === y.title && x.start === y.start && x.end === y.end && x.link === y.link && sameList(x.stack, y.stack),
    );
    if (!same) return false;
  }
  for (const { id } of cv.projects) {
    const same = both(
      from.projects,
      to.projects,
      id,
      (x, y) => x.name === y.name && x.tagline === y.tagline && x.link === y.link && x.source === y.source && x.date === y.date && sameList(x.stack, y.stack),
    );
    if (!same) return false;
  }
  if (cv.summary.from !== SUMMARY_WRITTEN && !both(from.summaries, to.summaries, cv.summary.from, (x, y) => x.text === y.text)) return false;
  return true;
}

/** Every requirement id a version's lines say they back, each once. */
export function backedIds(cv: Pick<CvVersion, 'roles' | 'projects'>): string[] {
  return [...new Set([...cv.roles, ...cv.projects].flatMap((entry) => entry.facts.flatMap((line) => line.backs)))];
}
