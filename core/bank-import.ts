// A suggested entry reaches the bank only on the user's word (FR-11.6). The
// user decides each suggested fact (keep it, keep it in their own words, or drop
// it) and where the entry goes (a new project, a new role whose employer,
// title, kind and dates they give, or a role or project already in the bank).
// Nothing here guesses:
//   - A dropped fact leaves no trace in the bank (AC-11.4).
//   - A fact keeps where it came from: `from` names the write-up's file, or the
//     CV's for an entry read from a CV (`entry.from`).
//   - A fact's numbers are the counts in its kept text, and only ones the bank's
//     check finds there as whole numbers, so a true fact is never refused for
//     how code reads its numbers.
//   - A fact is tagged only with skills the user picks from the bank's own.
//     No skill, group or alias is made up here. A new project's or role's stack
//     is the list the user confirms, as written, and may name a tool the bank
//     has no skill for yet: it is a line on the CV, not a claim of proof.
//   - A link must be an http or https address.
//   - A new project or role is made even when every fact is dropped: the user
//     chose to add it.
//   - The new project's or role's fields are the ones the decision carries. A
//     screen may fill them in from the write-up, but only what the user confirms
//     goes in. A role's start and end are months the user gives (YYYY-MM): a
//     year range in a write-up is never turned into months here.
//   - Joining a role or project already in the bank changes none of its fields.
//   - Ids are made from the text, so the same input gives the same ids, with
//     "-2", "-3" added when one is taken. An id the bank holds is never reused.
// The new bank must pass the same checks as a `bank.json` that is read in, or
// nothing changes.

import { holdsNumber, readBank, writeBank, type Bank, type Fact, type Project, type Role, type RoleKind, retireGone, takenIds, type TakenIds } from './bank';
import { webAddress } from './web-address';
import { findNumbers, type SuggestedEntry } from './write-ups';

export type FactDecision =
  | { kind: 'keep'; skills?: string[] }
  /** Kept in the user's own words. */
  | { kind: 'edit'; text: string; skills?: string[] }
  | { kind: 'drop' };

export type EntryTarget =
  /** A new project, with the fields the user confirmed. Its tagline starts empty. */
  | { kind: 'project'; name: string; link?: string; date?: string; stack: string[] }
  /** A new role, with the fields the user gave. `start` and `end` are months (YYYY-MM), `end` may be "present". */
  | { kind: 'role'; employer: string; title: string; start: string; end: string; roleKind: RoleKind; stack: string[] }
  /** A role or project already in the bank. */
  | { kind: 'existing'; id: string };

export interface Acceptance {
  target: EntryTarget;
  /** One decision for each of the entry's suggested facts, in order. */
  facts: FactDecision[];
}

export type AcceptResult =
  | { kind: 'ok'; bank: Bank; parent: string; factIds: string[] }
  | { kind: 'invalid'; problems: string[] };

/** A short id part from a name: "Checkout rebuild at Acme" gives "checkout-rebuild-at-acme". */
export function slug(name: string): string {
  const part = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return part || 'entry';
}

/** An id from `base`, then `base-2`, `base-3`…: the first one `taken` doesn't hold (live, retired or reserved). */
export function freshId(base: string, taken: TakenIds): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/** The numbers a fact's words hold, as the bank keeps them. */
const numbersIn = (text: string) => [...new Set(findNumbers(text).map((number) => number.value))].filter((number) => holdsNumber(text, number));
const sameNumbers = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value) => b.includes(value));

/**
 * The bank with the entry added as the user decided, or the problems that stop it. The bank passed in is not changed.
 * New ids never take one in `reserved`: ids stored evidence still names (FRD D24).
 */
export function acceptSuggestion(bank: Bank, entry: SuggestedEntry, acceptance: Acceptance, reserved: ReadonlySet<string> = new Set()): AcceptResult {
  const problems: string[] = [];
  if (acceptance.facts.length !== entry.facts.length) {
    return { kind: 'invalid', problems: [`facts: ${acceptance.facts.length} decisions for ${entry.facts.length} suggested facts`] };
  }

  const taken = takenIds(bank, reserved);
  const roles: Role[] = [...bank.roles];
  const projects: Project[] = [...bank.projects];
  let parent: string;
  const target = acceptance.target;
  if (target.kind === 'project') {
    if (!target.name.trim()) problems.push('target.name: is empty');
    if (target.link && webAddress(target.link) === null) problems.push('target.link: must be an http or https address');
    parent = freshId(`p_${slug(target.name)}`, taken);
    projects.push({
      id: parent,
      name: target.name.trim(),
      tagline: '',
      ...(target.link ? { link: target.link } : {}),
      ...(target.date ? { date: target.date } : {}),
      stack: [...target.stack],
    });
  } else if (target.kind === 'role') {
    if (!target.employer.trim()) problems.push('target.employer: is empty');
    if (!target.title.trim()) problems.push('target.title: is empty');
    parent = freshId(`r_${slug(target.employer)}`, taken);
    roles.push({
      id: parent,
      employer: target.employer.trim(),
      title: target.title.trim(),
      start: target.start,
      end: target.end,
      kind: target.roleKind,
      stack: [...target.stack],
    });
  } else {
    parent = target.id;
    if (!bank.roles.some((role) => role.id === parent) && !bank.projects.some((project) => project.id === parent)) {
      problems.push(`target.id: "${parent}" is not a role or a project`);
    }
  }

  // Each skill name the user picks must be one of the bank's, by its name or an alias.
  const skillIndex = new Map<string, number>();
  bank.skills.forEach((skill, index) => {
    for (const name of [skill.name, ...skill.aliases]) skillIndex.set(name.trim().toLowerCase(), index);
  });
  const skills = bank.skills.map((skill) => ({ ...skill, factIds: [...skill.factIds] }));

  const facts: Fact[] = [...bank.facts];
  let order = Math.max(-1, ...bank.facts.filter((fact) => fact.parent === parent).map((fact) => fact.order)) + 1;
  const factIds: string[] = [];
  acceptance.facts.forEach((decision, index) => {
    if (decision.kind === 'drop') return;
    const suggested = entry.facts[index];
    if (!suggested) return;
    const text = (decision.kind === 'edit' ? decision.text : suggested.text).trim().replace(/\s+/g, ' ');
    if (!text) {
      problems.push(`facts[${index}].text: is empty`);
      return;
    }
    const names: string[] = [];
    const picks: number[] = [];
    for (const picked of decision.skills ?? []) {
      const at = skillIndex.get(picked.trim().toLowerCase());
      if (at === undefined) {
        problems.push(`facts[${index}].skills: "${picked}" is not a skill in the bank`);
        continue;
      }
      if (picks.includes(at)) continue;
      picks.push(at);
      names.push(bank.skills[at]?.name ?? picked);
    }
    const id = freshId(`f_${slug(text.split(' ').slice(0, 6).join(' '))}`, taken);
    for (const at of picks) skills[at]?.factIds.push(id);
    // Only counts the bank's own check finds in the text, so the result can't be refused for them.
    const numbers = [...new Set(findNumbers(text).map((number) => number.value))].filter((number) => holdsNumber(text, number));
    facts.push({
      id,
      parent,
      text,
      skills: names,
      numbers,
      // An edit that changes which numbers the fact holds makes it the user's own: it no longer says what the file says.
      from: decision.kind === 'edit' && !sameNumbers(numbers, numbersIn(suggested.text)) ? { kind: 'self', ref: 'typed in the app' } : { kind: entry.from ?? 'portfolio', ref: entry.file },
      flags: {},
      order: order++,
    });
    factIds.push(id);
  });
  if (problems.length > 0) return { kind: 'invalid', problems };

  const next: Bank = retireGone(bank, { ...bank, roles, projects, facts, skills });
  // The same checks as a bank.json that is read in: shapes, dates, ids and links.
  const check = readBank(writeBank(next));
  if (check.kind === 'invalid') return { kind: 'invalid', problems: check.problems };
  return { kind: 'ok', bank: next, parent, factIds };
}
