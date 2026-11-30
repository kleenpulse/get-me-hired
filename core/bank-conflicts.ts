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
//     slash don't count. Anything else does: http and https, with and without
//     www, and the path's case are differences the user sees.
//   - Two claims are about the same role or project only when the employer or
//     project name is the same once case and spacing are set aside. "Acme" and
//     "Acme Ltd" are two subjects, so no conflict is raised between them: a
//     limit, stated here rather than guessed past.
//   - Options keep the order their values first appear in the claims given, and
//     conflicts the order their subjects first appear.

import { readBank, writeBank, type Bank, type FactSource } from './bank';
import { webAddress } from './profile-draft';

export type ClaimSubject = { kind: 'role'; employer: string } | { kind: 'project'; name: string };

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

const subjectKey = (subject: ClaimSubject) => (subject.kind === 'role' ? `role:${sameName(subject.employer)}` : `project:${sameName(subject.name)}`);

/** What two values must share to agree (see the top of this file). */
function valueKey(value: ClaimValue): string {
  return value.field === 'dates' ? `${value.start}..${value.end}` : (webAddress(value.url) ?? value.url.trim());
}

/** Where claims about the same thing differ. Claims that agree make no conflict. Nothing is chosen. */
export function findConflicts(claims: readonly Claim[]): Conflict[] {
  const groups = new Map<string, Conflict>();
  for (const claim of claims) {
    const key = `${subjectKey(claim.subject)}|${claim.value.field}`;
    let group = groups.get(key);
    if (!group) {
      group = { subject: claim.subject, field: claim.value.field, options: [] };
      groups.set(key, group);
    }
    const option = group.options.find((known) => valueKey(known.value) === valueKey(claim.value));
    if (option) option.claims.push(claim);
    else group.options.push({ value: claim.value, claims: [claim] });
  }
  return [...groups.values()].filter((group) => group.options.length > 1);
}

/** The bank's own values as claims, so a new source is checked against what the user already confirmed. */
export function bankClaims(bank: Bank): Claim[] {
  const claims: Claim[] = [];
  for (const role of bank.roles) {
    const source = { kind: 'bank' as const, ref: role.id };
    claims.push({ subject: { kind: 'role', employer: role.employer }, value: { field: 'dates', start: role.start, end: role.end }, source, quote: `${role.title}, ${role.employer}: ${role.start} to ${role.end}` });
    if (role.link) claims.push({ subject: { kind: 'role', employer: role.employer }, value: { field: 'link', url: role.link }, source, quote: role.link });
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
      ? bank.roles.filter((role) => sameName(role.employer) === sameName(subject.employer))
      : bank.projects.filter((project) => sameName(project.name) === sameName(subject.name));
  const target = id ? matches.find((item) => item.id === id) : matches.length === 1 ? matches[0] : undefined;
  if (!target) {
    const what = subject.kind === 'role' ? `role at ${subject.employer}` : `project called ${subject.name}`;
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
