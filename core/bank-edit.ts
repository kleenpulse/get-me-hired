// Editing the fact bank by hand (FR-11.8, FR-11.1, FR-11.10), part 1: the
// person, roles and projects, facts, and adding a skill. Every function is pure:
// it returns a new bank, never changes the one passed in, and returns "ok" only
// when the result reads back through readBank, so no edit can leave a bank the
// app can't read.
//
// The rules that keep the bank true (principles 2 and 8):
// - A fact's numbers are worked out from its words (findNumbers, kept only when
//   holdsNumber finds them), never typed.
// - A fact keeps where it came from only while it still says what its source
//   says: an edit that changes which numbers it holds makes it the user's own
//   (from "self"). A reword with the same numbers keeps its source.
// - Skills are only the bank's own: a fact is tagged with a skill the bank
//   holds, and each skill's factIds stay in step with the facts.
// - Ids come from the text and never reuse one the bank holds.
// - Removing a role, a project or a fact leaves no id behind it: skills' and
//   summaries' factIds are cleaned too. A summary left with no facts behind it
//   is never used on a CV (FRD D24, principle 8).

import { holdsNumber, nameKey, oneLine, ownsTag, readBank, retireGone, takenIds, writeBank, ROLE_KINDS, SKILL_GROUPS, type Bank, type Fact, type Person, type PersonLink, type Project, type Role, type RoleKind, type SkillGroup, type Summary } from './bank';
import { freshId, slug } from './bank-import';
import { bareAddress, webAddress } from './web-address';
import { findNumbers } from './write-ups';

export type EditResult = { kind: 'ok'; bank: Bank; id?: string; count?: number } | { kind: 'invalid'; problem: string; code: EditProblem };

export type EditProblem =
  | 'empty'
  | 'too-long'
  | 'not-a-link'
  | 'not-a-month'
  | 'end-before-start'
  | 'years'
  | 'kind'
  | 'group'
  | 'unknown-skill'
  | 'skill-taken'
  | 'link-taken'
  /** A value the screen showed is no longer the bank's, so nothing was changed (setPersonDetails). Said, unlike 'changed'. */
  | 'moved'
  | 'headline-taken'
  | 'fact-twice'
  | 'not-for-cv'
  | 'not-a-year'
  | 'both-flags'
  | 'not-found'
  | 'unreadable'
  | 'avoid-taken'
  | 'sample-taken'
  | 'too-many'
  | 'char-limit'
  /** The screen's confirm sentence no longer holds for the newest bank, so nothing was changed (app/bank-screen.ts, unlessChanged). */
  | 'changed';

/** The longest text a field of the bank may hold when typed here: a fact is a sentence or two. */
export const MAX_FIELD_CHARS = 600;

const fail = (code: EditProblem, problem: string): EditResult => ({ kind: 'invalid', problem, code });

/**
 * The last step of every edit: ids that left the bank are retired (retireGone, FRD D24), and the bank is returned
 * only if it reads back as bank.json; otherwise a refusal.
 */
function done(before: Bank, after: Bank, id?: string, count?: number): EditResult {
  const bank = retireGone(before, after);
  const read = readBank(writeBank(bank));
  if (read.kind !== 'ok') return fail('unreadable', read.kind === 'invalid' ? read.problems.join('; ') : 'The bank would not read back.');
  return { kind: 'ok', bank, ...(id ? { id } : {}), ...(count !== undefined ? { count } : {}) };
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The numbers a fact's words hold, as the bank keeps them. */
export function numbersOf(text: string): string[] {
  return [...new Set(findNumbers(text).map((number) => number.value))].filter((number) => holdsNumber(text, number));
}

// Numbers compared as a set: "2 of 2" edited to "2" holds the same numbers, so it keeps its source.
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value) => b.includes(value));


function checkLink(link: string | undefined): EditResult | null {
  if (link && webAddress(link) === null) return fail('not-a-link', 'Use a full web address that starts with https://.');
  return null;
}

function checkText(value: string, required: boolean): EditResult | null {
  const text = oneLine(value);
  if (required && !text) return fail('empty', 'Fill this in.');
  if (text.length > MAX_FIELD_CHARS) return fail('too-long', `This can be ${MAX_FIELD_CHARS} characters at most.`);
  return null;
}

// ---- The person (FR-11.1) ----

/** The person, as the user gave it. A link's address is what a CV carries; its shown text is theirs. */
export function updatePerson(bank: Bank, person: Person): EditResult {
  for (const field of ['name', 'email', 'phone', 'place', 'timeZone', 'overlap', 'workStatus'] as const) {
    const problem = checkText(person[field], false);
    if (problem) return problem;
  }
  if (!Number.isInteger(person.yearsOfExperience) || person.yearsOfExperience < 0 || person.yearsOfExperience > 60) {
    return fail('years', 'Years of experience is a whole number from 0 to 60. Use 0 to leave it out.');
  }
  const links = [];
  for (const link of person.links) {
    if (!link.url.trim()) return fail('empty', 'Each link needs its web address.');
    const bad = checkLink(link.url.trim());
    if (bad) return bad;
    links.push({ label: oneLine(link.label), url: link.url.trim(), show: oneLine(link.show) });
  }
  const clean: Person = {
    name: oneLine(person.name),
    email: oneLine(person.email),
    phone: oneLine(person.phone),
    place: oneLine(person.place),
    timeZone: oneLine(person.timeZone),
    overlap: oneLine(person.overlap),
    workStatus: oneLine(person.workStatus),
    yearsOfExperience: person.yearsOfExperience,
    links,
  };
  return done(bank, { ...bank, person: clean });
}

/**
 * New links added after the person's own, as an import gives them (FR-11.5). Only the new rows are checked, so a value
 * the bank already holds that a file wrote (FRD D29) never blocks an add. A link whose address the person already
 * has, or that another new row has, by `bareAddress` (http or https, www. and a trailing slash aside), is refused.
 */
export function addPersonLinks(bank: Bank, rows: readonly PersonLink[]): EditResult {
  const seen = new Set(bank.person.links.flatMap((link) => {
    const href = webAddress(link.url);
    return href ? [bareAddress(href)] : [];
  }));
  const links: PersonLink[] = [];
  for (const row of rows) {
    const url = row.url.trim();
    if (!url) return fail('empty', 'Each link needs its web address.');
    const href = webAddress(url);
    if (!href) return fail('not-a-link', 'Use a full web address that starts with https://.');
    for (const text of [row.label, row.show]) {
      const problem = checkText(text, false);
      if (problem) return problem;
    }
    if (url.length > MAX_FIELD_CHARS) return fail('too-long', `This can be ${MAX_FIELD_CHARS} characters at most.`);
    const key = bareAddress(href);
    if (seen.has(key)) return fail('link-taken', `${oneLine(row.show) || url} is already in your details.`);
    seen.add(key);
    links.push({ label: oneLine(row.label), url, show: oneLine(row.show) });
  }
  if (links.length === 0) return fail('empty', 'Keep at least one link to add.');
  return done(bank, { ...bank, person: { ...bank.person, links: [...bank.person.links, ...links] } });
}

/** A detail the person has: its old value as a screen showed it, and the new one. */
export interface DetailChange {
  from: string;
  to: string;
}

/**
 * Sets the place or the time zone, as an import from the profile gives them (FR-11.5, part 2b). Each is set only over
 * the value the screen showed (`from`, exactly, '' for an empty field): when the bank holds another, the whole call is
 * refused as `moved` and nothing changes, so a value the user never saw is never written over. Only the new values
 * are checked, so a value a file wrote elsewhere in the person never blocks this (FRD D29).
 */
export function setPersonDetails(bank: Bank, changes: { place?: DetailChange; timeZone?: DetailChange }): EditResult {
  const names = { place: 'place', timeZone: 'time zone' } as const;
  const person = { ...bank.person };
  let count = 0;
  for (const field of ['place', 'timeZone'] as const) {
    const change = changes[field];
    if (!change) continue;
    if (oneLine(bank.person[field]) !== change.from) return fail('moved', `Your bank’s ${names[field]} changed since this was shown.`);
    const problem = checkText(change.to, true);
    if (problem) return problem;
    person[field] = oneLine(change.to);
    count += 1;
  }
  if (count === 0) return fail('empty', 'Pick a detail to save.');
  return done(bank, { ...bank, person }, undefined, count);
}

// ---- Roles and projects ----

export interface RoleInput {
  employer: string;
  title: string;
  start: string;
  end: string;
  kind: RoleKind;
  stack: string[];
  link?: string;
}

function checkRole(input: RoleInput): EditResult | null {
  for (const value of [input.employer, input.title]) {
    const problem = checkText(value, true);
    if (problem) return problem;
  }
  if (!MONTH.test(input.start)) return fail('not-a-month', 'The start is a month, written like 2024-09.');
  if (input.end !== 'present' && !MONTH.test(input.end)) return fail('not-a-month', 'The end is a month, written like 2025-03, or "present".');
  if (input.end !== 'present' && input.end < input.start) return fail('end-before-start', 'The end is before the start.');
  if (!(ROLE_KINDS as readonly string[]).includes(input.kind)) return fail('kind', 'Pick a kind of work.');
  return checkLink(input.link);
}

const roleFrom = (id: string, input: RoleInput): Role => ({
  id,
  employer: oneLine(input.employer),
  title: oneLine(input.title),
  start: input.start,
  end: input.end,
  kind: input.kind,
  stack: input.stack.map(oneLine).filter(Boolean),
  ...(input.link?.trim() ? { link: input.link.trim() } : {}),
});

/** True when the bank already holds a role at this employer with this title: two stints are real, so it only warns. */
export function roleTwice(bank: Bank, input: Pick<RoleInput, 'employer' | 'title'>, except?: string): boolean {
  const same = (a: string, b: string) => oneLine(a).toLowerCase() === oneLine(b).toLowerCase();
  return bank.roles.some((role) => role.id !== except && same(role.employer, input.employer) && same(role.title, input.title));
}

export function addRole(bank: Bank, input: RoleInput): EditResult {
  const problem = checkRole(input);
  if (problem) return problem;
  const id = freshId(`r_${slug(input.employer)}`, takenIds(bank));
  return done(bank, { ...bank, roles: [...bank.roles, roleFrom(id, input)] }, id);
}

export function editRole(bank: Bank, id: string, input: RoleInput): EditResult {
  if (!bank.roles.some((role) => role.id === id)) return fail('not-found', 'This role is no longer in your bank.');
  const problem = checkRole(input);
  if (problem) return problem;
  return done(bank, { ...bank, roles: bank.roles.map((role) => (role.id === id ? roleFrom(id, input) : role)) }, id);
}

export interface ProjectInput {
  name: string;
  tagline: string;
  link?: string;
  date?: string;
  stack: string[];
}

function checkProject(input: ProjectInput): EditResult | null {
  const name = checkText(input.name, true);
  if (name) return name;
  const tagline = checkText(input.tagline, false);
  if (tagline) return tagline;
  return checkLink(input.link);
}

const projectFrom = (id: string, input: ProjectInput, keep?: Project): Project => ({
  id,
  name: oneLine(input.name),
  tagline: oneLine(input.tagline),
  ...(input.link?.trim() ? { link: input.link.trim() } : {}),
  ...(keep?.source ? { source: keep.source } : {}),
  ...(input.date?.trim() ? { date: oneLine(input.date) } : {}),
  stack: input.stack.map(oneLine).filter(Boolean),
});

export function addProject(bank: Bank, input: ProjectInput): EditResult {
  const problem = checkProject(input);
  if (problem) return problem;
  const id = freshId(`p_${slug(input.name)}`, takenIds(bank));
  return done(bank, { ...bank, projects: [...bank.projects, projectFrom(id, input)] }, id);
}

export function editProject(bank: Bank, id: string, input: ProjectInput): EditResult {
  const known = bank.projects.find((project) => project.id === id);
  if (!known) return fail('not-found', 'This project is no longer in your bank.');
  const problem = checkProject(input);
  if (problem) return problem;
  return done(bank, { ...bank, projects: bank.projects.map((project) => (project.id === id ? projectFrom(id, input, known) : project)) }, id);
}

/** What removing a role or project takes with it, for the screen to say before it asks. */
export function entryReach(bank: Bank, id: string): { facts: number; emptiedSummaries: number } {
  const gone = new Set(bank.facts.filter((fact) => fact.parent === id).map((fact) => fact.id));
  return { facts: gone.size, emptiedSummaries: emptied(bank, gone) };
}

/** How many summaries would be left with no facts behind them, once these facts go. */
function emptied(bank: Bank, gone: ReadonlySet<string>): number {
  return bank.summaries.filter((summary) => summary.factIds.length > 0 && summary.factIds.every((id) => gone.has(id))).length;
}

/** The bank without these facts, and without their ids anywhere else. */
function withoutFacts(bank: Bank, gone: ReadonlySet<string>): Bank {
  return {
    ...bank,
    facts: bank.facts.filter((fact) => !gone.has(fact.id)),
    skills: bank.skills.map((skill) => ({ ...skill, factIds: skill.factIds.filter((id) => !gone.has(id)) })),
    summaries: bank.summaries.map((summary) => ({ ...summary, factIds: summary.factIds.filter((id) => !gone.has(id)) })),
  };
}

/** Removes a role or a project and every fact under it. */
export function removeEntry(bank: Bank, id: string): EditResult {
  if (!bank.roles.some((role) => role.id === id) && !bank.projects.some((project) => project.id === id)) {
    return fail('not-found', 'This is no longer in your bank.');
  }
  const gone = new Set(bank.facts.filter((fact) => fact.parent === id).map((fact) => fact.id));
  const next = withoutFacts(bank, gone);
  return done(bank, { ...next, roles: next.roles.filter((role) => role.id !== id), projects: next.projects.filter((project) => project.id !== id) });
}

// ---- Skills ----

/** The smallest skill: a name and a group. A name that is already a skill's name or alias, case and spacing aside, is refused. */
export function addSkill(bank: Bank, input: { name: string; group: SkillGroup }): EditResult {
  const problem = checkText(input.name, true);
  if (problem) return problem;
  if (!(SKILL_GROUPS as readonly string[]).includes(input.group)) return fail('group', 'Pick a group.');
  const name = oneLine(input.name);
  const key = name.toLowerCase();
  if (bank.skills.some((skill) => [skill.name, ...skill.aliases].some((known) => oneLine(known).toLowerCase() === key))) {
    return fail('skill-taken', `"${name}" is already a skill in your bank.`);
  }
  return done(bank, { ...bank, skills: [...bank.skills, { name, aliases: [], group: input.group, factIds: [] }] });
}

// Skills by hand (FR-11.8, FR-11.3). A skill is found by its exact canonical name only, never by an alias, so a
// stale tab is told the skill is gone instead of changing one it wasn't looking at. A name or alias is unique across
// every skill, case and spacing aside, and goes through the same one-line rule and length cap as any field here.

/** Each fact's tags with every tag that names `skill` replaced by `to` (once), or taken off when `to` is null. */
function retag(facts: Bank['facts'], skill: Pick<Bank['skills'][number], 'name' | 'aliases'>, to: string | null): Bank['facts'] {
  return facts.map((fact) => {
    if (!fact.skills.some((tag) => ownsTag(skill, tag))) return fact;
    // A stray tag already spelled like the new name goes too, so one skill is never tagged twice on a fact.
    const others = fact.skills.filter((tag) => !ownsTag(skill, tag) && (to === null || nameKey(tag) !== nameKey(to)));
    const at = fact.skills.findIndex((tag) => ownsTag(skill, tag));
    return { ...fact, skills: to === null ? others : [...others.slice(0, at), to, ...others.slice(at)] };
  });
}
const skillGone = () => fail('not-found', 'This skill is no longer in your bank.');
const findSkill = (bank: Bank, name: string) => bank.skills.find((skill) => skill.name === name);

/** The skill other than `except` that holds this as its name or an alias, or null. */
function heldBy(bank: Bank, text: string, except?: string): string | null {
  const key = nameKey(text);
  return bank.skills.find((skill) => skill.name !== except && [skill.name, ...skill.aliases].some((known) => nameKey(known) === key))?.name ?? null;
}

/**
 * A new canonical name. The old one stays as an alias, so it is never free for another skill while requirements and
 * files may still name it; the user can remove it under the skill's other names. An alias that becomes the name
 * leaves the alias list (bank.ts refuses a name that is also its own alias). A change of case only adds no alias.
 */
export function renameSkill(bank: Bank, name: string, newName: string): EditResult {
  const skill = findSkill(bank, name);
  if (!skill) return skillGone();
  const problem = checkText(newName, true);
  if (problem) return problem;
  const next = oneLine(newName);
  if (next === skill.name) return done(bank, bank);
  const other = heldBy(bank, next, skill.name);
  if (other) return fail('skill-taken', `"${next}" is already a name of ${other}.`);
  const caseOnly = nameKey(next) === nameKey(skill.name);
  const aliases = [...skill.aliases.filter((alias) => nameKey(alias) !== nameKey(next)), ...(caseOnly ? [] : [skill.name])];
  return done(bank, 
    syncSkills({
      ...bank,
      skills: bank.skills.map((known) => (known === skill ? { ...known, name: next, aliases } : known)),
      // Every tag that names the skill, however it is spelled, becomes the new name, once per fact.
      facts: retag(bank.facts, skill, next),
    }),
  );
}

/** One more name the user accepts for a skill ("React.js" for React). One at a time, so two tabs never undo each other. */
export function addAlias(bank: Bank, name: string, alias: string): EditResult {
  const skill = findSkill(bank, name);
  if (!skill) return skillGone();
  const problem = checkText(alias, true);
  if (problem) return problem;
  const next = oneLine(alias);
  const owner = heldBy(bank, next);
  if (owner === skill.name) return fail('skill-taken', `"${next}" is already a name of this skill.`);
  if (owner) return fail('skill-taken', `"${next}" is already a name of ${owner}.`);
  return done(bank, syncSkills({ ...bank, skills: bank.skills.map((known) => (known === skill ? { ...known, aliases: [...known.aliases, next] } : known)) }));
}

/** Takes one other name off a skill, matched exactly as stored. A fact tagged with it keeps the skill, by its name. */
export function removeAlias(bank: Bank, name: string, alias: string): EditResult {
  const skill = findSkill(bank, name);
  if (!skill) return skillGone();
  if (!skill.aliases.includes(alias)) return fail('not-found', `"${alias}" is no longer another name of ${skill.name}.`);
  // A tag spelled as this other name meant the skill: it is spelled as the skill's name first, so it isn't orphaned.
  const facts = retag(bank.facts, { name: skill.name, aliases: [alias] }, skill.name);
  return done(bank, syncSkills({ ...bank, facts, skills: bank.skills.map((known) => (known === skill ? { ...known, aliases: known.aliases.filter((other) => other !== alias) } : known)) }));
}

export function setSkillGroup(bank: Bank, name: string, group: SkillGroup): EditResult {
  const skill = findSkill(bank, name);
  if (!skill) return skillGone();
  if (!(SKILL_GROUPS as readonly string[]).includes(group)) return fail('group', 'Pick a group.');
  return done(bank, { ...bank, skills: bank.skills.map((known) => (known === skill ? { ...known, group } : known)) });
}

/** How many facts name the skill: they stay, without the tag, when it is deleted. */
export function skillReach(bank: Bank, name: string): { facts: number } {
  const skill = findSkill(bank, name);
  return { facts: skill ? bank.facts.filter((fact) => fact.skills.some((tag) => ownsTag(skill, tag))).length : 0 };
}

/** Deletes a skill and takes its name off every fact. Facts stay, and so does evidence: it links facts, not skills. */
export function removeSkill(bank: Bank, name: string): EditResult {
  const skill = findSkill(bank, name);
  if (!skill) return skillGone();
  // Every tag that names it goes, however it is spelled, so no fact keeps a tag a later skill could take up.
  return done(bank, syncSkills({ ...bank, skills: bank.skills.filter((known) => known !== skill), facts: retag(bank.facts, skill, null) }));
}

// ---- Facts ----

export interface FactInput {
  text: string;
  proof?: string;
  /** Skill names, each one the bank holds (by name or alias). */
  skills: string[];
  notForCv?: boolean;
  alwaysShow?: boolean;
}

/** The bank's canonical skill names for these picks, or the first name the bank doesn't hold. */
function pickSkills(bank: Bank, picks: readonly string[]): { names: string[] } | { unknown: string } {
  const names: string[] = [];
  for (const picked of picks) {
    const key = oneLine(picked).toLowerCase();
    const skill = bank.skills.find((known) => [known.name, ...known.aliases].some((name) => oneLine(name).toLowerCase() === key));
    if (!skill) return { unknown: picked };
    if (!names.includes(skill.name)) names.push(skill.name);
  }
  return { names };
}

function checkFact(bank: Bank, input: FactInput): EditResult | { names: string[]; text: string } {
  const problem = checkText(input.text, true);
  if (problem) return problem;
  if (input.notForCv && input.alwaysShow) return fail('both-flags', 'A fact can\'t be both "not for CVs" and "always shown". Pick one.');
  const link = checkLink(input.proof?.trim());
  if (link) return link;
  const picked = pickSkills(bank, input.skills);
  if ('unknown' in picked) return fail('unknown-skill', `"${picked.unknown}" is not a skill in your bank. Add it first.`);
  return { names: picked.names, text: oneLine(input.text) };
}

/** Each skill's factIds in step with the facts' own skill lists. */
function syncSkills(bank: Bank): Bank {
  return {
    ...bank,
    skills: bank.skills.map((skill) => ({
      ...skill,
      factIds: [
        // Facts that name the skill, in the bank's order, then any the skill held that no fact names (kept as they were).
        // A tag names a skill when it spells its name or another name, case and spacing aside: a file edited
        // outside the app may hold "react" for React.
        ...bank.facts.filter((fact) => fact.skills.some((tag) => ownsTag(skill, tag))).map((fact) => fact.id),
        ...skill.factIds.filter((id) => !bank.facts.some((fact) => fact.id === id)),
      ].filter((id, at, all) => all.indexOf(id) === at && bank.facts.some((fact) => fact.id === id)),
    })),
  };
}

/**
 * `reserved` holds ids the bank no longer has but stored evidence still names
 * (FRD D24): a new fact never takes one, so it can't inherit a strength the
 * user gave another fact.
 */
export function addFact(bank: Bank, parent: string, input: FactInput, reserved: ReadonlySet<string> = new Set()): EditResult {
  if (!bank.roles.some((role) => role.id === parent) && !bank.projects.some((project) => project.id === parent)) {
    return fail('not-found', 'This role or project is no longer in your bank.');
  }
  const checked = checkFact(bank, input);
  if ('kind' in checked) return checked;
  const id = freshId(`f_${slug(checked.text.split(' ').slice(0, 6).join(' '))}`, takenIds(bank, reserved));
  const order = Math.max(-1, ...bank.facts.filter((fact) => fact.parent === parent).map((fact) => fact.order)) + 1;
  const fact: Fact = {
    id,
    parent,
    text: checked.text,
    skills: checked.names,
    numbers: numbersOf(checked.text),
    from: { kind: 'self', ref: 'typed in the app' },
    ...(input.proof?.trim() ? { proof: input.proof.trim() } : {}),
    flags: { ...(input.notForCv ? { notForCv: true } : {}), ...(input.alwaysShow ? { alwaysShow: true } : {}) },
    order,
  };
  return done(bank, syncSkills({ ...bank, facts: [...bank.facts, fact] }), id);
}

/**
 * The fact as the user changed it. Its source stays only while it says what the
 * source says: when the numbers it holds change (removed ones included), it
 * becomes the user's own.
 */
export function editFact(bank: Bank, id: string, input: FactInput): EditResult {
  const known = bank.facts.find((fact) => fact.id === id);
  if (!known) return fail('not-found', 'This fact is no longer in your bank.');
  const checked = checkFact(bank, input);
  if ('kind' in checked) return checked;
  const numbers = numbersOf(checked.text);
  const from = sameSet(numbers, numbersOf(known.text)) ? known.from : { kind: 'self' as const, ref: 'typed in the app' };
  const { proof: _oldProof, ...rest } = known;
  const fact: Fact = {
    ...rest,
    text: checked.text,
    skills: checked.names,
    numbers,
    from,
    ...(input.proof?.trim() ? { proof: input.proof.trim() } : {}),
    flags: { ...(input.notForCv ? { notForCv: true } : {}), ...(input.alwaysShow ? { alwaysShow: true } : {}) },
  };
  return done(bank, syncSkills({ ...bank, facts: bank.facts.map((item) => (item.id === id ? fact : item)) }), id);
}

/** What removing a fact takes with it: summaries left with no facts behind them. */
export function factReach(bank: Bank, id: string): { emptiedSummaries: number } {
  return { emptiedSummaries: emptied(bank, new Set([id])) };
}

export function removeFact(bank: Bank, id: string): EditResult {
  if (!bank.facts.some((fact) => fact.id === id)) return fail('not-found', 'This fact is no longer in your bank.');
  return done(bank, withoutFacts(bank, new Set([id])));
}

/** Moves a fact one place up or down among its parent's facts, numbering their order again. */
export function moveFact(bank: Bank, id: string, way: 'up' | 'down'): EditResult {
  const fact = bank.facts.find((item) => item.id === id);
  if (!fact) return fail('not-found', 'This fact is no longer in your bank.');
  const siblings = bank.facts.filter((item) => item.parent === fact.parent).sort((a, b) => a.order - b.order);
  const at = siblings.findIndex((item) => item.id === id);
  const to = way === 'up' ? at - 1 : at + 1;
  if (to < 0 || to >= siblings.length) return done(bank, bank, id);
  const ordered = [...siblings];
  [ordered[at], ordered[to]] = [ordered[to] as Fact, ordered[at] as Fact];
  const order = new Map(ordered.map((item, index) => [item.id, index]));
  return done(bank, { ...bank, facts: bank.facts.map((item) => (order.has(item.id) ? { ...item, order: order.get(item.id) ?? item.order } : item)) }, id);
}

// Merging and splitting entries (FR-11.8, part 2c). Only a fact's parent and order change: ids, words, numbers,
// skills and sources stay, so no stored evidence or requirement changes (bankRepair finds nothing to write).

/**
 * A parent's facts in their order: by `order`, then by place in the bank on a tie. A bank from a file may hold gaps
 * or the same order twice under one parent; this reading is the one the screen shows.
 */
function factsUnder(bank: Bank, parent: string): Fact[] {
  return bank.facts
    .map((fact, at) => ({ fact, at }))
    .filter(({ fact }) => fact.parent === parent)
    .sort((a, b) => a.fact.order - b.fact.order || a.at - b.at)
    .map(({ fact }) => fact);
}

/** The bank with each listed parent holding exactly these facts, in this order, numbered 0..n-1. */
function placeFacts(bank: Bank, lists: ReadonlyMap<string, readonly Fact[]>): Bank {
  const placed = new Map<string, { parent: string; order: number }>();
  for (const [parent, facts] of lists) facts.forEach((fact, order) => placed.set(fact.id, { parent, order }));
  return { ...bank, facts: bank.facts.map((fact) => ({ ...fact, ...(placed.get(fact.id) ?? {}) })) };
}

const entryOf = (bank: Bank, id: string): { kind: 'role'; role: Role } | { kind: 'project'; project: Project } | null => {
  const role = bank.roles.find((known) => known.id === id);
  if (role) return { kind: 'role', role };
  const project = bank.projects.find((known) => known.id === id);
  return project ? { kind: 'project', project } : null;
};
const entryGone = () => fail('not-found', 'This is no longer in your bank.');

/**
 * Moves one fact to the end of another entry; both entries' facts are numbered again. The primitive merge and split
 * are built from. A move between a role and a project is allowed here on purpose (a fact can belong to either);
 * mergeEntries refuses it, because a role's dates and a project's tagline don't map.
 */
export function moveFactTo(bank: Bank, factId: string, parent: string): EditResult {
  const fact = bank.facts.find((known) => known.id === factId);
  if (!fact) return fail('not-found', 'This fact is no longer in your bank.');
  if (!entryOf(bank, parent)) return entryGone();
  if (fact.parent === parent) return done(bank, bank, factId);
  return done(bank, 
    placeFacts(
      bank,
      new Map([
        [fact.parent, factsUnder(bank, fact.parent).filter((known) => known.id !== factId)],
        [parent, [...factsUnder(bank, parent), fact]],
      ]),
    ),
    factId,
  );
}

/** How many facts a merge would move: for the confirm, from the copy the screen shows. */
export function mergeReach(bank: Bank, sourceId: string): { facts: number } {
  return { facts: factsUnder(bank, sourceId).length };
}

/**
 * Merges one entry into another of the same kind: every fact of the source moves under the target, after the
 * target's own, in their order, and the source goes. The target keeps all of its own fields; the source's go (the
 * confirm names them). `count` is how many facts moved in the newest data, which may differ from what a stale screen
 * showed.
 */
export function mergeEntries(bank: Bank, sourceId: string, targetId: string): EditResult {
  const source = entryOf(bank, sourceId);
  const target = entryOf(bank, targetId);
  if (!source || !target) return entryGone();
  if (sourceId === targetId) return fail('not-found', 'Pick another entry to merge into.');
  if (source.kind !== target.kind) return fail('kind', 'A role can only be merged into a role, and a project into a project.');
  const moving = factsUnder(bank, sourceId);
  const placed = placeFacts(bank, new Map([[targetId, [...factsUnder(bank, targetId), ...moving]]]));
  return done(bank, 
    { ...placed, roles: placed.roles.filter((role) => role.id !== sourceId), projects: placed.projects.filter((project) => project.id !== sourceId) },
    targetId,
    moving.length,
  );
}

/**
 * Splits picked facts off an entry into a new one of the same kind, filled in from `input` and checked as an add.
 * Every picked fact must still be under the source, or nothing changes: a stale screen never splits part of a pick.
 */
export function splitEntry(bank: Bank, sourceId: string, factIds: readonly string[], input: RoleInput | ProjectInput): EditResult {
  const source = entryOf(bank, sourceId);
  if (!source) return entryGone();
  if (factIds.length === 0) return fail('empty', 'Pick at least one fact to move.');
  // The new entry is of the source's kind: role fields for a role, project fields for a project.
  if (source.kind === 'role' ? typeof (input as RoleInput).employer !== 'string' : typeof (input as ProjectInput).name !== 'string') {
    return fail('kind', source.kind === 'role' ? 'A role splits into a role.' : 'A project splits into a project.');
  }
  const current = factsUnder(bank, sourceId);
  const picked = new Set(factIds);
  if ([...picked].some((id) => !current.some((fact) => fact.id === id))) return fail('not-found', 'A fact you picked is no longer under this entry. Nothing was moved.');
  let next: Bank;
  let id: string;
  if (source.kind === 'role') {
    const role = input as RoleInput;
    const problem = checkRole(role);
    if (problem) return problem;
    id = freshId(`r_${slug(role.employer)}`, takenIds(bank));
    next = { ...bank, roles: [...bank.roles, roleFrom(id, role)] };
  } else {
    const project = input as ProjectInput;
    const problem = checkProject(project);
    if (problem) return problem;
    id = freshId(`p_${slug(project.name)}`, takenIds(bank));
    next = { ...bank, projects: [...bank.projects, projectFrom(id, project)] };
  }
  const moving = current.filter((fact) => picked.has(fact.id));
  return done(bank, 
    placeFacts(
      next,
      new Map([
        [sourceId, current.filter((fact) => !picked.has(fact.id))],
        [id, moving],
      ]),
    ),
    id,
    moving.length,
  );
}

// CV parts by hand (FR-11.1, FR-11.8, part 2b): headlines, summaries, education and awards. No stored application
// record names any of them, so bankRepair has nothing to write. An edit spreads the stored record and changes only
// the fields the form holds, so a field a file added survives (bank.ts keeps unknown fields).

/** A headline, an education row or an award has no id: an edit names its place and the record the screen showed. */
const staleList = (what: string) => fail('not-found', `This ${what} changed in another tab. Nothing was changed.`);

export function addHeadline(bank: Bank, text: string): EditResult {
  const problem = checkText(text, true);
  if (problem) return problem;
  const next = oneLine(text);
  if (bank.headlines.some((known) => nameKey(known) === nameKey(next))) return fail('headline-taken', `"${next}" is already one of your headlines.`);
  return done(bank, { ...bank, headlines: [...bank.headlines, next] });
}

export function editHeadline(bank: Bank, index: number, expected: string, text: string): EditResult {
  if (bank.headlines[index] !== expected) return staleList('headline');
  const problem = checkText(text, true);
  if (problem) return problem;
  const next = oneLine(text);
  // Only new text is checked against the others: a file may already hold a pair, and editing one of it, or keeping
  // its words with a new case or spacing, makes no new pair.
  const taken = nameKey(next) !== nameKey(expected) && bank.headlines.some((known, at) => at !== index && nameKey(known) === nameKey(next));
  if (taken) return fail('headline-taken', `"${next}" is already one of your headlines.`);
  return done(bank, { ...bank, headlines: bank.headlines.map((known, at) => (at === index ? next : known)) });
}

export function removeHeadline(bank: Bank, index: number, expected: string): EditResult {
  if (bank.headlines[index] !== expected) return staleList('headline');
  return done(bank, { ...bank, headlines: bank.headlines.filter((_, at) => at !== index) });
}

export function moveHeadline(bank: Bank, index: number, expected: string, way: 'up' | 'down'): EditResult {
  if (bank.headlines[index] !== expected) return staleList('headline');
  const to = way === 'up' ? index - 1 : index + 1;
  if (to < 0 || to >= bank.headlines.length) return done(bank, bank);
  const headlines = [...bank.headlines];
  [headlines[index], headlines[to]] = [headlines[to] as string, headlines[index] as string];
  return done(bank, { ...bank, headlines });
}

export interface SummaryInput {
  text: string;
  factIds: string[];
}

/** The facts a summary may rest on: ones the bank holds and may show on a CV, each once. */
function checkSummary(bank: Bank, input: SummaryInput): EditResult | null {
  const problem = checkText(input.text, true);
  if (problem) return problem;
  if (new Set(input.factIds).size !== input.factIds.length) return fail('fact-twice', 'A fact is linked twice.');
  for (const id of input.factIds) {
    const fact = bank.facts.find((known) => known.id === id);
    if (!fact) return fail('not-found', 'A fact you linked is no longer in your bank.');
    if (fact.flags.notForCv) return fail('not-for-cv', 'A fact marked "not for CVs" can’t back a summary on a CV.');
  }
  return null;
}

/**
 * A summary, saved as typed even when a number in it has no fact behind it (the owner's choice, 2026-11-30): such
 * a summary is marked by summaryProblems and never used on a CV until it is put right.
 */
export function addSummary(bank: Bank, input: SummaryInput): EditResult {
  const problem = checkSummary(bank, input);
  if (problem) return problem;
  const text = oneLine(input.text);
  const id = freshId(`s_${slug(text.split(' ').slice(0, 6).join(' '))}`, takenIds(bank));
  return done(bank, { ...bank, summaries: [...bank.summaries, { id, text, factIds: [...input.factIds] }] }, id);
}

const summaryFields = (summary: SummaryInput) => `${summary.text}\n${summary.factIds.join('\n')}`;

/** `expected` is the summary as the screen showed it: one another tab changed since is refused, never written over. */
export function editSummary(bank: Bank, id: string, expected: SummaryInput, input: SummaryInput): EditResult {
  const summary = bank.summaries.find((known) => known.id === id);
  if (!summary) return fail('not-found', 'This summary is no longer in your bank.');
  if (summaryFields(summary) !== summaryFields(expected)) return staleList('summary');
  const problem = checkSummary(bank, input);
  if (problem) return problem;
  return done(bank, { ...bank, summaries: bank.summaries.map((known) => (known === summary ? { ...known, text: oneLine(input.text), factIds: [...input.factIds] } : known)) }, id);
}

export function removeSummary(bank: Bank, id: string): EditResult {
  if (!bank.summaries.some((known) => known.id === id)) return fail('not-found', 'This summary is no longer in your bank.');
  return done(bank, { ...bank, summaries: bank.summaries.filter((known) => known.id !== id) });
}

export type SummaryProblem =
  /** No fact behind it: never used on a CV (FRD D24). */
  | { kind: 'no-facts' }
  /** Linked facts marked "not for CVs" since: they can't be shown, so they back nothing. */
  | { kind: 'not-for-cv'; count: number }
  /** Numbers no usable linked fact holds, as the summary writes them. */
  | { kind: 'unbacked'; numbers: string[] };

/** A year standing alone ("since 2019", "2019-2023"): findNumbers leaves years out of a fact's counts, a summary may not. */
const YEAR = /(?<![\w.,])(?:19|20)\d{2}(?![\w]|[.,]\d)/g;

/**
 * The numbers a summary must have a fact behind, as it writes them: a fact's counts (numbersOf, so "24/7" gives 24
 * and 7, "3D" gives 3, "2.5k" gives 2.5) and every year, since a year is a date the CV would claim (FR-15.4).
 * Digits inside a word ("Web3", "ES2022", "a11y", "p95", "B2B") are names, not numbers, and a number written in
 * words ("five") is not caught: stated limits (FRD D24).
 */
export function summaryNumbers(text: string): string[] {
  return [...new Set([...numbersOf(text), ...[...text.matchAll(YEAR)].map((match) => match[0])])];
}

const escapeNumber = (number: string) => number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * True when every place the text writes `number` is a count of years ("8 years", "8+ years") and it equals the
 * years of experience the user gave. Judged at each place: "8 years for 8 shops" still needs a fact holding 8.
 */
function onlyAsYears(text: string, number: string, years: number): boolean {
  if (years <= 0 || number !== String(years)) return false;
  const all = text.match(new RegExp(`(?<![\\d.,])${escapeNumber(number)}(?!\\d|[.,]\\d)`, 'g'))?.length ?? 0;
  const asYears = text.match(new RegExp(`(?<![\\d.,])${escapeNumber(number)}\\+?\\s*years?\\b`, 'gi'))?.length ?? 0;
  return all > 0 && asYears === all;
}

/** A year as a summary writes it (what YEAR finds). */
const YEAR_ONLY = /^(?:19|20)\d{2}$/;
/** A role's date read by its shape, YYYY-MM or YYYY: "present", or a value a file holds in another shape, gives no year. */
const ROLE_DATE = /^((?:19|20)\d{2})(?:-(?:0[1-9]|1[0-2]))?$/;

/** The start and end years of the roles the facts sit under (a project's date never counts). */
function roleYears(bank: Bank, facts: readonly Fact[]): Set<string> {
  const parents = new Set(facts.map((fact) => fact.parent));
  const years = new Set<string>();
  for (const role of bank.roles) {
    if (!parents.has(role.id)) continue;
    for (const date of [role.start, role.end]) {
      const year = ROLE_DATE.exec(date)?.[1];
      if (year) years.add(year);
    }
  }
  return years;
}

/**
 * What stops a summary being used on a CV (principle 8: a CV line needs a fact behind it), worked out from the bank
 * as it is now, so a fact edited or marked "not for CVs" since shows here. Empty: the summary can be used.
 * Anything that puts a summary on a CV takes it from usableSummaries, never from bank.summaries.
 * A number (summaryNumbers) counts as backed when a linked fact that may be shown holds the same number (FR-15.2).
 * It is matched without its unit or what it counts: "Grew 18 shops" is backed by a fact that says "18%". A stated
 * limit (FRD D24), so "usable" means every number is in a linked fact, not that it means the same there. Two
 * exceptions: a number written only as years ("8 years") equal to the years of experience on the Person tab; and a
 * year equal to the start or end year of a role a usable linked fact sits under (the owner's call, 2026-11-30), the
 * date copied from the bank. Stated limits of the second: any standalone 19xx or 20xx is read as a year, so "served
 * 2019 shops" passes beside a role of 2019; and "since 2019" passes when 2019 is the role's end year.
 */
export function summaryProblems(bank: Bank, summary: Pick<Summary, 'text' | 'factIds'>): SummaryProblem[] {
  const linked = summary.factIds.map((id) => bank.facts.find((fact) => fact.id === id)).filter((fact): fact is Fact => fact !== undefined);
  const usable = linked.filter((fact) => !fact.flags.notForCv);
  const problems: SummaryProblem[] = [];
  if (linked.length === 0) problems.push({ kind: 'no-facts' });
  if (usable.length < linked.length) problems.push({ kind: 'not-for-cv', count: linked.length - usable.length });
  const years = bank.person.yearsOfExperience;
  const dated = roleYears(bank, usable);
  const unbacked = summaryNumbers(summary.text).filter(
    (number) => !onlyAsYears(summary.text, number, years) && !(YEAR_ONLY.test(number) && dated.has(number)) && !usable.some((fact) => holdsNumber(fact.text, number)),
  );
  if (unbacked.length > 0) problems.push({ kind: 'unbacked', numbers: unbacked });
  return problems;
}

/** The summaries a CV may use: those with no problem (summaryProblems). The only way a summary reaches a CV. */
export function usableSummaries(bank: Bank): Summary[] {
  return bank.summaries.filter((summary) => summaryProblems(bank, summary).length === 0);
}

export interface EducationInput {
  school: string;
  field: string;
  degree: string;
  start: string;
  end: string;
}

const YEAR_OR_MONTH = /^\d{4}(-(0[1-9]|1[0-2]))?$/;
const educationFields = (row: Pick<EducationInput, keyof EducationInput>) => [row.school, row.field, row.degree, row.start, row.end].join('\n');

function checkEducation(input: EducationInput): EditResult | null {
  for (const [value, required] of [[input.school, true], [input.field, false], [input.degree, false]] as const) {
    const problem = checkText(value, required);
    if (problem) return problem;
  }
  const start = input.start.trim();
  const end = input.end.trim();
  if (start && !YEAR_OR_MONTH.test(start)) return fail('not-a-month', 'The start is a year or a month, written like 2019 or 2019-09.');
  if (end && end !== 'present' && !YEAR_OR_MONTH.test(end)) return fail('not-a-month', 'The end is a year or a month, written like 2023 or 2023-06, or "present".');
  // Compared at the coarser of the two: 2019 and 2019-09 are the same year.
  if (start && end && end !== 'present') {
    const size = Math.min(start.length, end.length);
    if (end.slice(0, size) < start.slice(0, size)) return fail('end-before-start', 'The end comes before the start.');
  }
  return null;
}

const educationFrom = (input: EducationInput) => ({ school: oneLine(input.school), field: oneLine(input.field), degree: oneLine(input.degree), start: input.start.trim(), end: input.end.trim() });

export function addEducation(bank: Bank, input: EducationInput): EditResult {
  const problem = checkEducation(input);
  if (problem) return problem;
  return done(bank, { ...bank, education: [...bank.education, educationFrom(input)] });
}

/** `expected` is the row as the screen showed it, compared on the fields the screen shows. */
export function editEducation(bank: Bank, index: number, expected: EducationInput, input: EducationInput): EditResult {
  const row = bank.education[index];
  if (!row || educationFields(row) !== educationFields(expected)) return staleList('education entry');
  const problem = checkEducation(input);
  if (problem) return problem;
  return done(bank, { ...bank, education: bank.education.map((known, at) => (at === index ? { ...known, ...educationFrom(input) } : known)) });
}

export function removeEducation(bank: Bank, index: number, expected: EducationInput): EditResult {
  const row = bank.education[index];
  if (!row || educationFields(row) !== educationFields(expected)) return staleList('education entry');
  return done(bank, { ...bank, education: bank.education.filter((_, at) => at !== index) });
}

export interface AwardInput {
  text: string;
  year: string;
}

function checkAward(input: AwardInput): EditResult | null {
  const problem = checkText(input.text, true);
  if (problem) return problem;
  if (input.year.trim() && !/^\d{4}$/.test(input.year.trim())) return fail('not-a-year', 'The year is four digits, like 2024, or empty.');
  return null;
}

const awardFields = (row: AwardInput) => `${row.text}\n${row.year}`;

export function addAward(bank: Bank, input: AwardInput): EditResult {
  const problem = checkAward(input);
  if (problem) return problem;
  return done(bank, { ...bank, awards: [...bank.awards, { text: oneLine(input.text), year: input.year.trim() }] });
}

export function editAward(bank: Bank, index: number, expected: AwardInput, input: AwardInput): EditResult {
  const row = bank.awards[index];
  if (!row || awardFields(row) !== awardFields(expected)) return staleList('award');
  const problem = checkAward(input);
  if (problem) return problem;
  return done(bank, { ...bank, awards: bank.awards.map((known, at) => (at === index ? { ...known, text: oneLine(input.text), year: input.year.trim() } : known)) });
}

export function removeAward(bank: Bank, index: number, expected: AwardInput): EditResult {
  const row = bank.awards[index];
  if (!row || awardFields(row) !== awardFields(expected)) return staleList('award');
  return done(bank, { ...bank, awards: bank.awards.filter((_, at) => at !== index) });
}

// ---- The voice by hand (FR-10.7, FR-11.8, FRD D29) ----
//
// The words to avoid, the character limit and up to 3 sample lines. Nothing uses them until the voice check
// (FR-17.6) is built. Only new values are checked: a file may hold more samples, a longer word, a pair or a limit
// out of range, and each is shown as held and can still be edited or removed, never repaired. Every edit spreads
// the stored voice, so a field a file added inside it survives.

/** The most words to avoid the app keeps a user adding. */
export const MAX_AVOID = 100;
/** One word or a short phrase. */
export const MAX_AVOID_CHARS = 60;
/** FR-10.7: three sample lines. */
export const MAX_SAMPLES = 3;
/** The character limit a user may set; 0 means not set. */
export const CHAR_LIMIT = { min: 40, max: 600 } as const;
/** FR-17.6's number: the limit when none is set. */
export const DEFAULT_CHAR_LIMIT = 200;

type Voice = Bank['voice'];

const isSetLimit = (value: number) => Number.isInteger(value) && value >= CHAR_LIMIT.min && value <= CHAR_LIMIT.max;

/**
 * The one number a line is held to: the stored limit when it is one the app would save, else 200. `kind` says
 * which: `set`, `default` (0, not set), or `unusable` (a file's value the app would never save, such as -5, 9.5 or
 * 5000; the screen says what the file holds).
 */
export function charLimit(voice: Pick<Voice, 'maxChars'>): { chars: number; kind: 'set' | 'default' | 'unusable' } {
  if (isSetLimit(voice.maxChars)) return { chars: voice.maxChars, kind: 'set' };
  return { chars: DEFAULT_CHAR_LIMIT, kind: voice.maxChars === 0 ? 'default' : 'unusable' };
}

/**
 * The words to avoid the voice check may use: each with text after oneLine, once by nameKey, in the first spelling.
 * A file's empty entry would be found in every line, so it is shown as held and never used.
 */
export function usableAvoid(voice: Pick<Voice, 'avoid'>): string[] {
  const seen = new Set<string>();
  const words: string[] = [];
  for (const held of voice.avoid) {
    const word = oneLine(held);
    if (!word || seen.has(nameKey(word))) continue;
    seen.add(nameKey(word));
    words.push(word);
  }
  return words;
}

const withVoice = (bank: Bank, change: Partial<Voice>): Bank => ({ ...bank, voice: { ...bank.voice, ...change } });

export function addAvoid(bank: Bank, word: string): EditResult {
  const next = oneLine(word);
  if (!next) return fail('empty', 'Fill this in.');
  if (next.length > MAX_AVOID_CHARS) return fail('too-long', `A word or phrase can be ${MAX_AVOID_CHARS} characters at most.`);
  if (bank.voice.avoid.some((held) => nameKey(held) === nameKey(next))) return fail('avoid-taken', `"${next}" is already on your list.`);
  if (bank.voice.avoid.length >= MAX_AVOID) return fail('too-many', `You can keep ${MAX_AVOID} words at most.`);
  return done(bank, withVoice(bank, { avoid: [...bank.voice.avoid, next] }));
}

export function removeAvoid(bank: Bank, index: number, expected: string): EditResult {
  if (bank.voice.avoid[index] !== expected) return staleList('word');
  return done(bank, withVoice(bank, { avoid: bank.voice.avoid.filter((_, at) => at !== index) }));
}

/** `expected` is the limit as the screen showed it; `value` is 0 (not set) or a whole number from 40 to 600. */
export function setCharLimit(bank: Bank, expected: number, value: number): EditResult {
  if (!Object.is(bank.voice.maxChars, expected)) return staleList('character limit');
  if (value !== 0 && !isSetLimit(value)) return fail('char-limit', `Use a whole number from ${CHAR_LIMIT.min} to ${CHAR_LIMIT.max}, or leave it empty.`);
  return done(bank, withVoice(bank, { maxChars: value }));
}

function checkSample(bank: Bank, text: string, except?: { index: number; expected: string }): EditResult | null {
  const problem = checkText(text, true);
  if (problem) return problem;
  const next = oneLine(text);
  // As for headlines, only new text is checked against the others: keeping a file's pair makes no new one.
  if (except && nameKey(next) === nameKey(except.expected)) return null;
  if (bank.voice.samples.some((held, at) => at !== except?.index && nameKey(held) === nameKey(next))) return fail('sample-taken', 'That line is already one of your samples.');
  return null;
}

export function addSample(bank: Bank, text: string): EditResult {
  const problem = checkSample(bank, text);
  if (problem) return problem;
  if (bank.voice.samples.length >= MAX_SAMPLES) return fail('too-many', `You can keep ${MAX_SAMPLES} sample lines at most.`);
  return done(bank, withVoice(bank, { samples: [...bank.voice.samples, oneLine(text)] }));
}

export function editSample(bank: Bank, index: number, expected: string, text: string): EditResult {
  if (bank.voice.samples[index] !== expected) return staleList('sample line');
  const problem = checkSample(bank, text, { index, expected });
  if (problem) return problem;
  return done(bank, withVoice(bank, { samples: bank.voice.samples.map((held, at) => (at === index ? oneLine(text) : held)) }));
}

export function removeSample(bank: Bank, index: number, expected: string): EditResult {
  if (bank.voice.samples[index] !== expected) return staleList('sample line');
  return done(bank, withVoice(bank, { samples: bank.voice.samples.filter((_, at) => at !== index) }));
}
