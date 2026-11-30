// What the Bank screen does with the fact bank (FRD §6.11, FR-11.4, FR-11.6,
// FR-11.7), kept apart from React so it can be tested.
//
// Every change is applied to the bank in the data it is given: the newest data
// at the moment of the change, never a copy the screen kept. A bank another tab
// changed in the meantime is built on, never written over (FRD D24). The screen
// keeps only the suggestions and the user's choices.

import { emptyBank, type Bank, type RoleKind } from '@/core/bank';
import { bankClaims, findConflicts, resolveConflict, type Claim, type ClaimValue, type Conflict } from '@/core/bank-conflicts';
import { acceptSuggestion, type Acceptance, type AcceptResult } from '@/core/bank-import';
import { writeUpClaims } from '@/core/claims';
import { webAddress } from '@/core/web-address';
import { importWriteUps, type SuggestedEntry, type WriteUpFile } from '@/core/write-ups';
import type { AppData } from './data';
import { strings } from './strings';

/** A write-up is a page or two of Markdown. A file this big is something else. */
export const MAX_WRITE_UP_BYTES = 1_000_000;
/** More write-ups than anyone keeps, short of a whole disk. */
export const MAX_WRITE_UPS = 200;

export type SkippedFile = { name: string; reason: 'not-markdown' | 'too-big' | 'unreadable' };

export interface WriteUpRead {
  files: WriteUpFile[];
  skipped: SkippedFile[];
  /** How many files were left unread past MAX_WRITE_UPS. */
  overLimit: number;
}

/** The text of the Markdown files picked. Nothing is sent anywhere, and nothing is saved. */
export async function readWriteUpFiles(picked: readonly File[]): Promise<WriteUpRead> {
  const files: WriteUpFile[] = [];
  const skipped: SkippedFile[] = [];
  const read = picked.slice(0, MAX_WRITE_UPS);
  for (const file of read) {
    const name = file.webkitRelativePath || file.name;
    if (!/\.(md|markdown)$/i.test(file.name)) skipped.push({ name, reason: 'not-markdown' });
    else if (file.size > MAX_WRITE_UP_BYTES) skipped.push({ name, reason: 'too-big' });
    else {
      try {
        files.push({ name, text: await file.text() });
      } catch {
        skipped.push({ name, reason: 'unreadable' });
      }
    }
  }
  return { files, skipped, overLimit: picked.length - read.length };
}

export interface ImportView {
  entries: SuggestedEntry[];
  conflicts: Conflict[];
  /** Dates that couldn't be tied to one role (see core/bank-conflicts.ts). Shown apart, never settled. */
  untied: Claim[];
}

/** The suggestions from the write-ups, and where they disagree with the bank or with each other. */
export function importView(bank: Bank | null, files: readonly WriteUpFile[]): ImportView {
  const claims = [...bankClaims(bank ?? emptyBank()), ...files.flatMap(writeUpClaims)];
  const { conflicts, untied } = findConflicts(claims);
  return { entries: importWriteUps(files), conflicts, untied };
}

/** A conflict's key, so a screen can remember which ones the user settled. */
export function conflictKey(conflict: Conflict): string {
  const subject =
    conflict.subject.kind === 'role'
      ? `role|${conflict.subject.employer.trim().toLowerCase()}|${(conflict.subject.title ?? '').trim().toLowerCase()}`
      : `project|${conflict.subject.name.trim().toLowerCase()}`;
  return `${subject}|${conflict.field}`;
}

/**
 * What a settled conflict is remembered by for the session: its subject, its
 * field and the values it showed. A new value for the same field, from a file
 * picked later, is a new disagreement, so it shows again.
 */
export function settledKey(conflict: Conflict): string {
  const values = conflict.options.map(({ value }) => (value.field === 'dates' ? `${value.start}..${value.end}` : value.url.trim())).sort();
  return `${conflictKey(conflict)}|${values.join('|')}`;
}

/** True when the bank holds the one role or project a conflict is about, so a pick can be applied to it. */
export function canSettle(bank: Bank | null, conflict: Conflict): boolean {
  if (!bank) return false;
  const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();
  const { subject } = conflict;
  const matches =
    subject.kind === 'role'
      ? bank.roles.filter((role) => same(role.employer, subject.employer) && same(role.title, subject.title ?? ''))
      : bank.projects.filter((project) => same(project.name, subject.name));
  return matches.length === 1;
}

export interface BankCounts {
  roles: number;
  projects: number;
  facts: number;
  skills: number;
  /** Facts with no public proof link. */
  noProof: number;
}

export function bankCounts(bank: Bank | null): BankCounts {
  if (!bank) return { roles: 0, projects: 0, facts: 0, skills: 0, noProof: 0 };
  return {
    roles: bank.roles.length,
    projects: bank.projects.length,
    facts: bank.facts.length,
    skills: bank.skills.length,
    noProof: bank.facts.filter((fact) => !fact.proof).length,
  };
}

export type BankChange<T> = { data: AppData; result: T };

/** Adds a suggested entry to the bank in `data`, as the user decided. On a problem, `data` comes back as it was. */
export function acceptInto(data: AppData, entry: SuggestedEntry, acceptance: Acceptance, reserved: ReadonlySet<string> = new Set()): BankChange<AcceptResult> {
  const result = acceptSuggestion(data.bank ?? emptyBank(), entry, acceptance, reserved);
  return { data: result.kind === 'ok' ? { ...data, bank: result.bank } : data, result };
}

export type SettleResult = { kind: 'ok' } | { kind: 'invalid'; problem: string };

/**
 * Applies the user's pick to the bank in `data`: one of the conflict's values,
 * or one the user typed ("Neither, I'll type it"). A typed value goes through
 * the same checks as a picked one. On a problem, `data` comes back as it was.
 */
export function settleInto(data: AppData, conflict: Conflict, pick: { option: number } | { typed: ClaimValue }): BankChange<SettleResult> {
  if (!data.bank) return { data, result: { kind: 'invalid', problem: strings.bank.import.noBank } };
  const withTyped: Conflict = 'typed' in pick ? { ...conflict, options: [...conflict.options, { value: pick.typed, claims: [] }] } : conflict;
  const index = 'typed' in pick ? conflict.options.length : pick.option;
  const result = resolveConflict(data.bank, withTyped, index);
  if (result.kind !== 'ok') return { data, result: { kind: 'invalid', problem: result.problem } };
  return { data: { ...data, bank: result.bank }, result: { kind: 'ok' } };
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A month as the bank keeps it (YYYY-MM), from what the user typed, or null. */
export function readMonth(text: string): string | null {
  const value = text.trim();
  return MONTH.test(value) ? value : null;
}

export type TargetField = 'name' | 'link' | 'employer' | 'title' | 'start' | 'end' | 'existing';
export type TargetProblem = 'empty' | 'not-a-link' | 'not-a-month' | 'end-before-start' | 'gone';

export interface TargetForm {
  kind: 'project' | 'role' | 'existing';
  project: { name: string; link: string; date: string; stack: string[] };
  role: { employer: string; title: string; start: string; end: string; present: boolean; roleKind: RoleKind; stack: string[] };
  existing: string;
}

/** What is wrong with the target the user filled in, by field, before anything is tried. */
export function targetProblems(form: TargetForm, bank: Bank | null): Partial<Record<TargetField, TargetProblem>> {
  const problems: Partial<Record<TargetField, TargetProblem>> = {};
  if (form.kind === 'project') {
    if (!form.project.name.trim()) problems.name = 'empty';
    if (form.project.link.trim() && webAddress(form.project.link.trim()) === null) problems.link = 'not-a-link';
  } else if (form.kind === 'role') {
    if (!form.role.employer.trim()) problems.employer = 'empty';
    if (!form.role.title.trim()) problems.title = 'empty';
    const start = readMonth(form.role.start);
    const end = form.role.present ? 'present' : readMonth(form.role.end);
    if (!start) problems.start = form.role.start.trim() ? 'not-a-month' : 'empty';
    if (!end) problems.end = form.role.end.trim() ? 'not-a-month' : 'empty';
    if (start && end && end !== 'present' && end < start) problems.end = 'end-before-start';
  } else if (!bank || ![...bank.roles, ...bank.projects].some((item) => item.id === form.existing)) {
    problems.existing = form.existing ? 'gone' : 'empty';
  }
  return problems;
}

/** The core's target from the form, once `targetProblems` finds nothing. */
export function targetOf(form: TargetForm): Acceptance['target'] {
  if (form.kind === 'project') {
    const link = form.project.link.trim();
    const date = form.project.date.trim();
    return { kind: 'project', name: form.project.name.trim(), ...(link ? { link } : {}), ...(date ? { date } : {}), stack: form.project.stack };
  }
  if (form.kind === 'role') {
    const { employer, title, start, end, present, roleKind, stack } = form.role;
    return { kind: 'role', employer: employer.trim(), title: title.trim(), start: start.trim(), end: present ? 'present' : end.trim(), roleKind, stack };
  }
  return { kind: 'existing', id: form.existing };
}

/** The target form a suggestion starts with: filled in from the write-up, for the user to check. */
export function startingTarget(entry: SuggestedEntry): TargetForm {
  // Only one range in the file, with months at both ends, is offered as a role's dates. A year is never made a month.
  const ranges = entry.dates.filter((range) => MONTH.test(range.start) && (MONTH.test(range.end) || range.end === 'present'));
  const only = entry.dates.length === 1 ? ranges[0] : undefined;
  return {
    kind: 'project',
    project: { name: entry.title, link: entry.link, date: entry.date, stack: [...entry.stack] },
    role: {
      employer: '',
      title: '',
      start: only?.start ?? '',
      end: only && only.end !== 'present' ? only.end : '',
      present: only?.end === 'present',
      roleKind: 'employee',
      stack: [...entry.stack],
    },
    existing: '',
  };
}
