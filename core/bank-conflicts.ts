// Conflicts (FR-11.7): when two sources give different values for the same
// thing, the user sees every value with where it came from, and picks. The app
// never picks. A claim is one source's value for one thing, with the words it
// was read from. This file holds no reading of sources (that comes with the CV
// and write-up claims): it groups claims, finds where they differ, and applies
// the value the user picked, and only that.
//
// Settled here: a role's dates, and a role's or project's link. A count that
// differs ("310 commits" in one file, "300" in another) is settled by editing
// the fact's own words, and can't be tied to one fact without guessing, so it
// is not here.
//
// What counts as the same value, and what doesn't:
//   - Dates are compared as the claim gives them, months as YYYY-MM. A claim
//     maker reads "Sep 2024" as 2024-09, so the two agree. A coarser value is a
//     different value: "2024" and "2024-09" are a conflict the user sees, never
//     merged and never settled by keeping the finer one.
//   - Links are compared as web addresses: the host's case and a bare root's
//     slash don't count, and a link written with no scheme is read as https, so
//     "tide.example" agrees with "https://tide.example". Anything else counts:
//     http and https, with and without www, and the path's case are differences
//     the user sees.
//   - A role is its employer and its title, so two roles at one company (a
//     promotion, say) are two things, never a conflict. A project is its name.
//     Names are the same once case and spacing are set aside. "Acme" and "Acme
//     Ltd" are two employers, so no conflict is raised between them: a limit,
//     stated here rather than guessed past.
//   - A claim that names an employer but no title (a write-up's sentence may
//     not) is tied to a role only when exactly one role at that employer is in
//     play, from the bank or from titled claims. Otherwise it is untied: no
//     conflict is raised from it, and it is returned apart, for a screen to show.
//   - Two roles the bank already holds are never in conflict with each other.
//     When the bank holds two with the same employer and title, a new claim
//     about them can't be tied to one, so it is untied too.
//   - Options keep the order their values first appear in the claims given, and
//     conflicts the order their subjects first appear.

import { readBank, writeBank, type Bank, type FactSource } from './bank';
import { webAddress } from './profile-draft';

/** A role by employer and title. A claim may leave the title out: see the top of this file. */
export type ClaimSubject = { kind: 'role'; employer: string; title?: string } | { kind: 'project'; name: string };

export type ClaimValue =
  /** `YYYY-MM` or `YYYY` for each end, and "present" for one still going. */
  | { field: 'dates'; start: string; end: string }
  | { field: 'link'; url: string };

export interface Claim {
  subject: ClaimSubject;
  value: ClaimValue;
  /** Where it came from: a file, the CV, the profile, or the bank itself. */
  source: { kind: FactSource | 'bank'; ref: string };
  /** The words the value was read from, shown beside it. */
  quote: string;
}

export interface ConflictOption {
  value: ClaimValue;
  /** Every claim that gave this value, so each source is shown. */
  claims: Claim[];
}

export interface Conflict {
  subject: ClaimSubject;
  field: ClaimValue['field'];
  /** Two or more different values, in the order they first appeared. */
  options: ConflictOption[];
}

/** A name with case and spacing set aside. */
const sameName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

const titleOf = (subject: ClaimSubject) => (subject.kind === 'role' ? (subject.title ?? '').trim() : '');

const subjectKey = (subject: ClaimSubject) =>
  subject.kind === 'role' ? `role:${sameName(subject.employer)}|${sameName(subject.title ?? '')}` : `project:${sameName(subject.name)}`;

/** What two values must share to agree (see the top of this file). */
function valueKey(value: ClaimValue): string {
  return value.field === 'dates' ? `${value.start}..${value.end}` : (webAddress(value.url) ?? value.url.trim());
}

export interface ConflictReport {
  conflicts: Conflict[];
  /** Role claims that name no title and can't be tied to one role: never a conflict, shown apart. */
  untied: Claim[];
}

/** Where claims about the same thing differ (see the top of this file). Claims that agree make no conflict. Nothing is chosen. */
export function findConflicts(claims: readonly Claim[]): ConflictReport {
  // The roles in play at each employer, by title, and how many bank roles hold each.
  const titles = new Map<string, Map<string, string>>();
  const bankRoles = new Map<string, Set<string>>();
  for (const claim of claims) {
    if (claim.subject.kind !== 'role' || !titleOf(claim.subject)) continue;
    const employer = sameName(claim.subject.employer);
    const byTitle = titles.get(employer) ?? new Map<string, string>();
    byTitle.set(sameName(titleOf(claim.subject)), titleOf(claim.subject));
    titles.set(employer, byTitle);
    if (claim.source.kind === 'bank') {
      const key = subjectKey(claim.subject);
      bankRoles.set(key, (bankRoles.get(key) ?? new Set()).add(claim.source.ref));
    }
  }
  const ambiguous = (key: string) => (bankRoles.get(key)?.size ?? 0) > 1;

  const untied: Claim[] = [];
  const groups = new Map<string, Conflict>();
  for (const original of claims) {
    let claim = original;
    if (claim.subject.kind === 'role' && !titleOf(claim.subject)) {
      const byTitle = titles.get(sameName(claim.subject.employer));
      const only = byTitle && byTitle.size === 1 ? [...byTitle.values()][0] : undefined;
      if (only === undefined) {
        untied.push(original);
        continue;
      }
      claim = { ...claim, subject: { ...claim.subject, title: only } };
    }
    const subject = subjectKey(claim.subject);
    if (ambiguous(subject)) {
      // Two bank roles share this employer and title: a new claim can't be tied to one, and the bank's own never conflict.
      if (claim.source.kind !== 'bank') untied.push(original);
      continue;
    }
    const key = `${subject}|${claim.value.field}`;
    let group = groups.get(key);
    if (!group) {
      group = { subject: claim.subject, field: claim.value.field, options: [] };
      groups.set(key, group);
    }
    const option = group.options.find((known) => valueKey(known.value) === valueKey(claim.value));
    if (option) option.claims.push(claim);
    else group.options.push({ value: claim.value, claims: [claim] });
  }
  return { conflicts: [...groups.values()].filter((group) => group.options.length > 1), untied };
}

/** The bank's own values as claims, so a new source is checked against what the user already confirmed. */
export function bankClaims(bank: Bank): Claim[] {
  const claims: Claim[] = [];
  for (const role of bank.roles) {
    const source = { kind: 'bank' as const, ref: role.id };
    const subject = { kind: 'role' as const, employer: role.employer, title: role.title };
    claims.push({ subject, value: { field: 'dates', start: role.start, end: role.end }, source, quote: `${role.title}, ${role.employer}: ${role.start} to ${role.end}` });
    if (role.link) claims.push({ subject, value: { field: 'link', url: role.link }, source, quote: role.link });
  }
  for (const project of bank.projects) {
    if (project.link) {
      claims.push({ subject: { kind: 'project', name: project.name }, value: { field: 'link', url: project.link }, source: { kind: 'bank', ref: project.id }, quote: project.link });
    }
  }
  return claims;
}

export type ResolveResult = { kind: 'ok'; bank: Bank; id: string } | { kind: 'invalid'; problem: string };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * The bank with the value the user picked for a conflict, and nothing else
 * changed. `id` names the role or project when the bank holds more than one for
 * the subject. The bank passed in is not changed.
 */
export function resolveConflict(bank: Bank, conflict: Conflict, picked: number, id?: string): ResolveResult {
  const option = conflict.options[picked];
  if (!option) return { kind: 'invalid', problem: `Pick one of the ${conflict.options.length} values shown.` };
  const { subject } = conflict;
  const matches =
    subject.kind === 'role'
      ? bank.roles.filter((role) => sameName(role.employer) === sameName(subject.employer) && sameName(role.title) === sameName(subject.title ?? ''))
      : bank.projects.filter((project) => sameName(project.name) === sameName(subject.name));
  const target = id ? matches.find((item) => item.id === id) : matches.length === 1 ? matches[0] : undefined;
  if (!target) {
    const what = subject.kind === 'role' ? `role as ${subject.title ?? '(no title)'} at ${subject.employer}` : `project called ${subject.name}`;
    const problem = id
      ? `The bank has no ${what} with the id ${id}.`
      : matches.length > 1
        ? `The bank has ${matches.length} of a ${what}: say which.`
        : `The bank has no ${what}.`;
    return { kind: 'invalid', problem };
  }

  const value = option.value;
  let next: Bank;
  if (value.field === 'dates') {
    if (subject.kind !== 'role') return { kind: 'invalid', problem: 'Only a role has dates to settle.' };
    // The bank keeps a role's dates as months: a year alone can't be picked as it is.
    if (!MONTH.test(value.start) || !(MONTH.test(value.end) || value.end === 'present')) {
      return { kind: 'invalid', problem: 'This value has no months. Type the months instead.' };
    }
    next = { ...bank, roles: bank.roles.map((role) => (role.id === target.id ? { ...role, start: value.start, end: value.end } : role)) };
  } else {
    const url = webAddress(value.url);
    if (!url) return { kind: 'invalid', problem: 'This link is not an http or https address.' };
    // The link as its source wrote it, once it is known to be a web address.
    const link = value.url.trim();
    next =
      subject.kind === 'role'
        ? { ...bank, roles: bank.roles.map((role) => (role.id === target.id ? { ...role, link } : role)) }
        : { ...bank, projects: bank.projects.map((project) => (project.id === target.id ? { ...project, link } : project)) };
  }
  const check = readBank(writeBank(next));
  if (check.kind !== 'ok') return { kind: 'invalid', problem: check.kind === 'invalid' ? check.problems.join('; ') : 'The bank could not be read back.' };
  return { kind: 'ok', bank: next, id: target.id };
}
