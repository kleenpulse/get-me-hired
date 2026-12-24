// What the Bank screen does with the fact bank (FRD §6.11, FR-11.4, FR-11.6,
// FR-11.7), kept apart from React so it can be tested.
//
// Every change is applied to the bank in the data it is given: the newest data
// at the moment of the change, never a copy the screen kept. A bank another tab
// changed in the meantime is built on, never written over (FRD D24). The screen
// keeps only the suggestions and the user's choices.

import { emptyBank, oneLine, sameBank, type Bank, type Fact, type PersonLink, type RoleKind, type SkillGroup } from '@/core/bank';
import { entryReach, factReach, mergeReach, skillReach, type DetailChange, type EditResult, type SummaryProblem } from '@/core/bank-edit';
import { bankClaims, findConflicts, resolveConflict, valueKey, type Claim, type ClaimValue, type Conflict } from '@/core/bank-conflicts';
import { acceptSuggestion, type Acceptance, type AcceptResult, type FactDecision } from '@/core/bank-import';
import { cvClaims, writeUpClaims } from '@/core/claims';
import { cvEntries, cvLinks, cvSkills, linkHeld, skillHeld, type SuggestedLink, type SuggestedSkill } from '@/core/cv-import';
import type { Profile } from '@/core/profile';
import { profileSuggestions, type ProfileSuggestions } from '@/core/profile-import';
import { docxText } from '@/core/docx';
import { htmlToText } from '@/core/html-text';
import { webAddress } from '@/core/web-address';
import { importWriteUps, type SuggestedEntry, type WriteUpFile } from '@/core/write-ups';
import { askThenAct } from './confirm';
import { MAX_CV_BYTES } from './cv-file';
import type { AppData } from './data';
import { inflateRaw } from './inflate';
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

/** A CV's text, as read in the browser (FR-11.5). `name` is the file's name; `links` a Word file's link targets. */
export interface CvFile {
  name: string;
  text: string;
  /** A Word file's link targets; none for a web page (its anchors give only their words) or a text file. */
  links: string[];
}

/** A web page or a text file is a CV's words alone: this many bytes is far past any CV. */
export const MAX_CV_TEXT_BYTES = 1_000_000;

export type CvSkip = 'pdf' | 'too-big' | 'not-cv' | 'unreadable' | 'nothing';
export type CvImportRead = { kind: 'ok'; file: CvFile } | { kind: 'skipped'; name: string; reason: CvSkip };

/**
 * A CV picked on the Import tab, read in this browser. Nothing is sent and nothing is saved. Checked in this order:
 * the size in bytes before any read (10 MB for any file, 1,000,000 bytes for a web page or a text file), a PDF by
 * name or type (as the profile's reader tells one), then the kind by its extension (.docx with its list items
 * marked, .html or .htm as plain text, .txt as is). A read that fails is unreadable, and a file with no job, no skill
 * and no web address read from it, a Word file with no text included, is `nothing`.
 */
export async function readCvImport(file: File): Promise<CvImportRead> {
  const name = file.name;
  const skip = (reason: CvSkip): CvImportRead => ({ kind: 'skipped', name, reason });
  const textFile = /\.(html?|txt)$/i.test(name);
  if (file.size > MAX_CV_BYTES || (textFile && file.size > MAX_CV_TEXT_BYTES)) return skip('too-big');
  if (file.type === 'application/pdf' || /\.pdf$/i.test(name)) return skip('pdf');
  if (!textFile && !/\.docx$/i.test(name)) return skip('not-cv');
  let text: string;
  let links: string[] = [];
  try {
    if (/\.docx$/i.test(name)) ({ text, links } = await docxText(new Uint8Array(await file.arrayBuffer()), inflateRaw, { lists: true }));
    else if (/\.html?$/i.test(name)) text = htmlToText(await file.text());
    else text = await file.text();
  } catch {
    return skip('unreadable');
  }
  const found = cvEntries(text, name).length > 0 || cvSkills(text).length > 0 || cvLinks(text, links).length > 0;
  return found ? { kind: 'ok', file: { name, text, links } } : skip('nothing');
}

// ---- Skills and links from a CV (FR-11.5, part 2a, FRD D31) ----

export type RowDecision = 'keep' | 'drop' | null;
/** A skill the CV lists. `held`: the bank has it already, so it is shown apart and never added. */
export interface SkillRow {
  name: string;
  /** From the CV's label, or picked by the user; null until one is. */
  group: SkillGroup | null;
  held: boolean;
  decision: RowDecision;
}
/** A web address the CV holds. `held`: the person's links have it already, so it is shown apart and never added. */
export interface LinkRow {
  url: string;
  show: string;
  label: string;
  held: boolean;
  decision: RowDecision;
}
/**
 * A detail the profile gives (part 2b): its value and the bank's as shown when the row was made. `use` sets the
 * profile's over exactly `bank` (setPersonDetails); `keep` leaves the bank as it is. Nothing is preselected.
 */
export interface DetailRow {
  field: 'place' | 'timeZone';
  profile: string;
  bank: string;
  decision: 'use' | 'keep' | null;
}
/** Where a set of skills and links came from: a CV by its file name, or the saved profile. */
export type ImportSource = { kind: 'cv'; file: string } | { kind: 'profile' };
/** One source's skills, links and details, as cards on the Import tab, with the user's choices. A CV has no details. */
export interface ImportExtras {
  id: string;
  source: ImportSource;
  skills: SkillRow[];
  links: LinkRow[];
  details: DetailRow[];
}

/** Whether a source's rows still give the user something to decide. */
export const extrasOpen = (extras: Pick<ImportExtras, 'skills' | 'links' | 'details'>) =>
  extras.skills.some((row) => !row.held) || extras.links.some((row) => !row.held) || extras.details.length > 0;

const skillRows = (skills: readonly SuggestedSkill[], bank: Bank) =>
  skills.map((skill): SkillRow => ({ name: skill.name, group: skill.group, held: skillHeld(bank, skill.name), decision: null }));
const linkRows = (links: readonly SuggestedLink[], bank: Bank) =>
  links.map((link): LinkRow => ({ url: link.url, show: link.show, label: '', held: linkHeld(bank, link.url), decision: null }));

/**
 * One CV's skills and links as rows, marked held against the bank as it is now, with no decision made. Null when the
 * CV has no skill and no link the bank doesn't hold (`allHeld` says whether it had any at all).
 */
export function cvExtras(id: string, cv: CvFile, bank: Bank | null): { extras: ImportExtras | null; allHeld: boolean } {
  const held = bank ?? emptyBank();
  const skills = skillRows(cvSkills(cv.text), held);
  const links = linkRows(cvLinks(cv.text, cv.links), held);
  const extras: ImportExtras = { id, source: { kind: 'cv', file: cv.name }, skills, links, details: [] };
  const any = skills.length + links.length > 0;
  return { extras: extrasOpen(extras) ? extras : null, allHeld: any && !extrasOpen(extras) };
}

/** A detail row where the profile's value is not empty and is not the bank's (case and spacing aside). */
export function detailRows(suggested: { place: string; timeZone: string }, bank: Bank): DetailRow[] {
  return (['place', 'timeZone'] as const).flatMap((field): DetailRow[] => {
    const profile = suggested[field];
    const held = oneLine(bank.person[field]);
    if (!profile || profile.toLowerCase() === held.toLowerCase()) return [];
    return [{ field, profile, bank: held, decision: null }];
  });
}

/**
 * The saved profile's skills, links and details as rows against the bank as it is now (FR-11.5, part 2b). Null when
 * nothing is left to decide (`allHeld`: the profile gave something, and the bank holds it all). `tooLong` counts what
 * was left out for its length.
 */
export function profileExtras(id: string, profile: Profile, bank: Bank | null): { extras: ImportExtras | null; allHeld: boolean; tooLong: ProfileSuggestions['tooLong'] } {
  const held = bank ?? emptyBank();
  const suggested = profileSuggestions(profile);
  const extras: ImportExtras = {
    id,
    source: { kind: 'profile' },
    skills: skillRows(suggested.skills, held),
    links: linkRows(suggested.links, held),
    details: detailRows(suggested, held),
  };
  const any = suggested.skills.length + suggested.links.length > 0 || suggested.place !== '' || suggested.timeZone !== '';
  return { extras: extrasOpen(extras) ? extras : null, allHeld: any && !extrasOpen(extras), tooLong: suggested.tooLong };
}

/** What the saved profile holds that the bank can take: a skill, a proof link, a place or a time zone. */
export function profileHasAny(profile: Profile | null): boolean {
  if (!profile) return false;
  const suggested = profileSuggestions(profile);
  return suggested.skills.length + suggested.links.length > 0 || suggested.place !== '' || suggested.timeZone !== '';
}

/** Rows marked held again against the newest bank, after an add was refused as taken. Other decisions are kept. */
export function remark<Row extends SkillRow | LinkRow>(rows: readonly Row[], bank: Bank): Row[] {
  return rows.map((row) => {
    const held = 'name' in row ? skillHeld(bank, row.name) : linkHeld(bank, row.url);
    return held && !row.held ? { ...row, held: true, decision: null } : row;
  });
}

/**
 * An add of skills or links on the newest bank, for the Import tab's cards. When it is refused because a row is taken
 * now (`skill-taken`, `link-taken`), the rows are marked held against that bank and the user is told; with none left
 * to decide, the card closes and says so. `run` is useEdit's, which says any other refusal itself.
 *
 * The rows are marked through an update of the rows held when the add ends, never the click's: whatever changed them
 * while the add waited stays (the card's own controls change nothing then, app/form-draft.ts). Whether all are held now is read from the click's rows, since it depends only on each row's
 * name or address and the bank, and nothing changes those while an add waits.
 */
export async function addOrRemark<Row extends SkillRow | LinkRow>({
  run,
  rows,
  change,
  taken,
  onChange,
  onDone,
  refuse,
}: {
  run: (change: (bank: Bank) => EditResult) => Promise<EditResult | null>;
  rows: readonly Row[];
  change: (bank: Bank) => EditResult;
  taken: 'skill-taken' | 'link-taken';
  onChange: (update: (rows: Row[]) => Row[]) => void;
  onDone: (message: string, saved: boolean) => void;
  refuse: (text: string) => void;
}): Promise<EditResult | null> {
  let newest = null as Bank | null;
  const result = await run((current) => {
    const applied = change(current);
    newest = applied.kind === 'invalid' && applied.code === taken ? current : null;
    return applied;
  });
  const bank = newest as Bank | null;
  if (result === null && bank) {
    if (remark(rows, bank).every((row) => row.held)) {
      onDone(strings.bank.import.heldNow, false);
      return null;
    }
    onChange((current) => remark(current, bank));
    refuse(strings.bank.import.remarked);
  }
  return result;
}

/** Detail rows made again from the newest bank after a save was refused as `moved`: decisions cleared. */
export function remadeDetails(rows: readonly DetailRow[], bank: Bank): DetailRow[] {
  const suggested = { place: '', timeZone: '' };
  for (const row of rows) suggested[row.field] = row.profile;
  return detailRows(suggested, bank);
}

/** The details to set, each over the value its row showed, or why not yet. */
export function detailsToSet(rows: readonly DetailRow[]): { kind: 'ok'; changes: { place?: DetailChange; timeZone?: DetailChange } } | { kind: 'undecided'; count: number } | { kind: 'none-kept' } {
  const undecided = rows.filter((row) => row.decision === null).length;
  if (undecided > 0) return { kind: 'undecided', count: undecided };
  const changes: { place?: DetailChange; timeZone?: DetailChange } = {};
  for (const row of rows) if (row.decision === 'use') changes[row.field] = { from: row.bank, to: row.profile };
  return Object.keys(changes).length > 0 ? { kind: 'ok', changes } : { kind: 'none-kept' };
}

export type RowsProblem = { kind: 'undecided'; count: number } | { kind: 'no-group'; count: number } | { kind: 'none-kept' };

/** The kept skills to add, or why not yet: rows still undecided, or kept ones with no group. Held rows never count. */
export function skillsToAdd(rows: readonly SkillRow[]): { kind: 'ok'; rows: { name: string; group: SkillGroup }[] } | RowsProblem {
  const open = rows.filter((row) => !row.held);
  const undecided = open.filter((row) => row.decision === null).length;
  if (undecided > 0) return { kind: 'undecided', count: undecided };
  const kept = open.filter((row) => row.decision === 'keep');
  const noGroup = kept.filter((row) => row.group === null).length;
  if (noGroup > 0) return { kind: 'no-group', count: noGroup };
  if (kept.length === 0) return { kind: 'none-kept' };
  return { kind: 'ok', rows: kept.map((row) => ({ name: row.name, group: row.group as SkillGroup })) };
}

/** The kept links to add, or why not yet. Held rows never count. */
export function linksToAdd(rows: readonly LinkRow[]): { kind: 'ok'; rows: PersonLink[] } | RowsProblem {
  const open = rows.filter((row) => !row.held);
  const undecided = open.filter((row) => row.decision === null).length;
  if (undecided > 0) return { kind: 'undecided', count: undecided };
  const kept = open.filter((row) => row.decision === 'keep');
  if (kept.length === 0) return { kind: 'none-kept' };
  return { kind: 'ok', rows: kept.map((row) => ({ label: row.label, url: row.url, show: row.show })) };
}

export interface ImportView {
  entries: SuggestedEntry[];
  conflicts: Conflict[];
  /** Dates that couldn't be tied to one role (see core/bank-conflicts.ts). Shown apart, never settled. */
  untied: Claim[];
}

/** The suggestions from the write-ups and CVs, and where they disagree with the bank or with each other. */
export function importView(bank: Bank | null, files: readonly WriteUpFile[], cvs: readonly CvFile[] = []): ImportView {
  const claims = [...bankClaims(bank ?? emptyBank()), ...files.flatMap(writeUpClaims), ...cvs.flatMap((cv) => cvClaims(cv.text, cv.name))];
  const { conflicts, untied } = findConflicts(claims);
  return { entries: [...importWriteUps(files), ...cvs.flatMap((cv) => cvEntries(cv.text, cv.name))], conflicts, untied };
}

/** A name with case and spacing set aside, as findConflicts compares names. */
const plain = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** Two names are the same with case and spacing aside. */
const same = (a: string, b: string) => plain(a) === plain(b);

/**
 * A conflict's key, so a screen can remember which ones the user settled. The names as findConflicts compares them:
 * a conflict takes its subject from its first claim, a source's before a pick and the bank's after it, and the two
 * may space a name differently.
 */
export function conflictKey(conflict: Conflict): string {
  const subject =
    conflict.subject.kind === 'role' ? `role|${plain(conflict.subject.employer)}|${plain(conflict.subject.title ?? '')}` : `project|${plain(conflict.subject.name)}`;
  return `${subject}|${conflict.field}`;
}

/**
 * One value of a conflict as a pick knows it: the value as its tile spells it. Two options of one conflict never
 * share it: findConflicts merges equal values, and two links that differ there differ here too.
 */
export function optionKey(value: ClaimValue): string {
  return value.field === 'dates' ? `${value.start}..${value.end}` : value.url.trim();
}

/**
 * A conflict as it stands, as a key: its subject, its field and the values it holds, each as findConflicts compares
 * values (valueKey), so one address spelled two ways is one value whichever file came first. A card and its draft
 * are kept under it. A settled conflict is remembered for the session by settledAfter, which is this key once the
 * pick is in the bank.
 */
export function settledKey(conflict: Conflict): string {
  const values = conflict.options.map(({ value }) => valueKey(value)).sort();
  return `${conflictKey(conflict)}|${values.join('|')}`;
}

/**
 * The settledKey a conflict has once `picked` is the bank's value: the pick, and every value a source other than
 * the bank gave. The bank's old value is in it only when a source gives it too. This is what a settled conflict is
 * remembered by, so its card doesn't come back because the pick changed the bank's value. A value the conflict
 * didn't hold then, from a file picked later or from the bank changed another way, makes another key: a new
 * disagreement, shown again.
 */
export function settledAfter(conflict: Conflict, picked: ClaimValue): string {
  const sources = conflict.options.flatMap((option) => option.claims.filter((claim) => claim.source.kind !== 'bank').map((claim) => valueKey(claim.value)));
  const values = [...new Set([valueKey(picked), ...sources])].sort();
  return `${conflictKey(conflict)}|${values.join('|')}`;
}

/** What the user picked on a conflict card: one of its values, by the value and never by its place, or "Neither, I'll type it". */
export type ConflictPick = { kind: 'value'; key: string } | { kind: 'typed' } | null;

/**
 * What a conflict card holds before it is settled: the pick, the words typed under "Neither, I'll type it", and the
 * refusal it said. Kept above the card, under its settledKey, since the card itself goes when its pick is drawn (the
 * conflict leaves the list, or shows other values) and a new one is drawn when that pick is taken back.
 */
export interface ConflictDraft {
  picked: ConflictPick;
  typed: { start: string; end: string; present: boolean; link: string };
  problem: HeldProblem | null;
}

/** A card nobody has touched: nothing is preselected (FR-11.7). */
export const NO_DRAFT: ConflictDraft = { picked: null, typed: { start: '', end: '', present: false, link: '' }, problem: null };

const samePick = (a: ConflictPick, b: ConflictPick) => a?.kind === b?.kind && (a?.kind !== 'value' || b?.kind !== 'value' || a.key === b.key);
const sameDraft = (a: ConflictDraft, b: ConflictDraft) =>
  samePick(a.picked, b.picked) &&
  a.typed.start === b.typed.start &&
  a.typed.end === b.typed.end &&
  a.typed.present === b.typed.present &&
  a.typed.link === b.typed.link &&
  a.problem?.text === b.problem?.text &&
  a.problem?.attempt === b.problem?.attempt;

/**
 * The place, among the conflict's options as they stand now, of the value the user picked. The options change places
 * when a file is picked again, and the pick stays with its value. None for nothing picked, for typed words, and for a
 * value the card doesn't hold.
 */
export function pickedOption(conflict: Conflict, picked: ConflictPick): number | null {
  if (picked?.kind !== 'value') return null;
  const at = conflict.options.findIndex(({ value }) => optionKey(value) === picked.key);
  return at < 0 ? null : at;
}

/**
 * The drafts with one card's draft set. A draft back at NO_DRAFT is removed. The map passed in is never changed, and
 * is given back when nothing changes. A Map, since a key holds the user's text.
 */
export function draftFor(map: ReadonlyMap<string, ConflictDraft>, key: string, draft: ConflictDraft): ReadonlyMap<string, ConflictDraft> {
  const was = map.get(key);
  if (sameDraft(draft, was ?? NO_DRAFT)) return map;
  const next = new Map(map);
  if (sameDraft(draft, NO_DRAFT)) next.delete(key);
  else next.set(key, draft);
  return next;
}

/** True when the bank holds the one role or project a conflict is about, so a pick can be applied to it. */
export function canSettle(bank: Bank | null, conflict: Conflict): boolean {
  if (!bank) return false;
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

/**
 * Adds a suggested entry to the bank in `data`, as the user decided. `data` comes back as it was on a problem, and for
 * an add that gives the same bank (every fact dropped for an entry the bank already holds): that changes nothing, so
 * nothing is written for it.
 */
export function acceptInto(data: AppData, entry: SuggestedEntry, acceptance: Acceptance, reserved: ReadonlySet<string> = new Set()): BankChange<AcceptResult> {
  const result = acceptSuggestion(data.bank ?? emptyBank(), entry, acceptance, reserved);
  if (result.kind !== 'ok' || (data.bank && sameBank(data.bank, result.bank))) return { data, result };
  return { data: { ...data, bank: result.bank }, result };
}

/**
 * What an add did, in words, and whether it earns the lime line. A new project or role is itself what was added,
 * even with no facts. For an entry the bank already held only its facts are, so with none kept nothing was. It goes
 * by the facts, never by whether the bank changed: any change to a bank may also put its retired list right.
 */
export function addedLine(kind: TargetForm['kind'], facts: number, name: string): { text: string; saved: boolean } {
  const im = strings.bank.import;
  if (kind !== 'existing') return { text: im.added(facts, name), saved: true };
  return facts > 0 ? { text: im.addedFacts(facts, name), saved: true } : { text: im.nothingAdded(name), saved: false };
}

export type SettleResult = { kind: 'ok' } | { kind: 'invalid'; problem: string };

/**
 * Applies the user's pick to the bank in `data`: one of the conflict's values,
 * or one the user typed ("Neither, I'll type it"). A typed value goes through
 * the same checks as a picked one. `data` comes back as it was on a problem, and
 * for a pick that gives the same bank (the value the bank already holds, picked
 * or typed): that pick is fine and changes nothing, so nothing is written for it.
 */
export function settleInto(data: AppData, conflict: Conflict, pick: { option: number } | { typed: ClaimValue }): BankChange<SettleResult> {
  if (!data.bank) return { data, result: { kind: 'invalid', problem: strings.bank.import.noBank } };
  const withTyped: Conflict = 'typed' in pick ? { ...conflict, options: [...conflict.options, { value: pick.typed, claims: [] }] } : conflict;
  const index = 'typed' in pick ? conflict.options.length : pick.option;
  const result = resolveConflict(data.bank, withTyped, index);
  if (result.kind !== 'ok') return { data, result: { kind: 'invalid', problem: result.problem } };
  return { data: sameBank(data.bank, result.bank) ? data : { ...data, bank: result.bank }, result: { kind: 'ok' } };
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

/**
 * The target form a suggestion starts with: filled in from the write-up or the CV, for the user to check. A write-up
 * starts as a new project. A CV's role starts as a new role with its employer and title, or, when the bank holds
 * exactly one role with the same employer and title (case and spacing aside), on that role, so its facts don't make
 * a twin; its fields never change, and a date that differs shows as a conflict. Worked out once, when the suggestion
 * is made: a bank that changes later never moves a form the user is filling in.
 */
export function startingTarget(entry: SuggestedEntry, bank: Bank | null = null): TargetForm {
  // Only one range in the file, with months at both ends, is offered as a role's dates. A year is never made a month.
  const ranges = entry.dates.filter((range) => MONTH.test(range.start) && (MONTH.test(range.end) || range.end === 'present'));
  const only = entry.dates.length === 1 ? ranges[0] : undefined;
  const role = entry.role;
  const twins = role ? (bank?.roles ?? []).filter((known) => same(known.employer, role.employer) && same(known.title, role.title)) : [];
  const twin = twins.length === 1 ? twins[0] : undefined;
  return {
    kind: role ? (twin ? 'existing' : 'role') : 'project',
    project: { name: entry.title, link: entry.link, date: entry.date, stack: [...entry.stack] },
    role: {
      employer: role?.employer ?? '',
      title: role?.title ?? '',
      start: only?.start ?? '',
      end: only && only.end !== 'present' ? only.end : '',
      present: only?.end === 'present',
      roleKind: 'employee',
      stack: [...entry.stack],
    },
    existing: twin?.id ?? '',
  };
}

/** A suggestion card's state: the entry, the target form and the user's choice on each fact. */
export interface Suggestion {
  id: string;
  entry: SuggestedEntry;
  form: TargetForm;
  decisions: (FactDecision['kind'] | null)[];
  edits: string[];
  showErrors: boolean;
  problem: string | null;
  /** Counts tries that were refused, so each refusal is announced again, even with the same words. */
  attempt: number;
}

/**
 * A new card's state, made once when the suggestion first shows. The screen keeps it, so its starting target is
 * never worked out again: a bank that changes while the user fills in the form doesn't move it.
 */
export function newSuggestion(id: string, entry: SuggestedEntry, bank: Bank | null): Suggestion {
  return {
    id,
    entry,
    form: startingTarget(entry, bank),
    decisions: entry.facts.map(() => null),
    edits: entry.facts.map((fact) => fact.text),
    showErrors: false,
    problem: null,
    attempt: 0,
  };
}

/**
 * A suggestion card after its add was refused: the card as it is held when the refusal lands, never as it was at the
 * click, so a choice made or a word typed while the add ran stays. Only the refusal itself is new.
 */
export function refusedSuggestion(held: Suggestion, problem: string): Suggestion {
  return { ...held, showErrors: true, problem, attempt: held.attempt + 1 };
}

/** One card's adds, as Bank holds them: whether one runs now, and the way to run one. */
export interface CardAdd {
  busy: boolean;
  /** Runs the add, or gives null at once while this card's add already runs. */
  run: <T>(work: () => Promise<T>) => Promise<T | null>;
}

/**
 * One add at a time for each card of the Import tab, by the card's key. Bank holds it, not the card: the card goes
 * when the tab is left, and one drawn again on the way back must still know that its add runs, or a second press would
 * put the same facts in twice. `running` is changed at once, so two presses before the next render are caught;
 * `show` is given a copy to draw.
 */
export function addGate(running: Set<string>, show: (running: ReadonlySet<string>) => void) {
  return async <T>(key: string, work: () => Promise<T>): Promise<T | null> => {
    if (running.has(key)) return null;
    running.add(key);
    show(new Set(running));
    try {
      return await work();
    } finally {
      running.delete(key);
      show(new Set(running));
    }
  };
}

/** Every role, then every project, as the card's "Add to" list offers them: by `entryLabels`, which tells twins apart. */
export function existingChoices(bank: Bank | null): { value: string; label: string }[] {
  if (!bank) return [];
  const labels = entryLabels(bank);
  return [...bank.roles, ...bank.projects].map((item) => ({ value: item.id, label: labels.get(item.id) ?? item.id }));
}

/**
 * True when the role or project the form adds to now already holds a fact with these words (one line, case aside):
 * a hint that keeping it would add it twice. It follows the form's current target, and a new role or project holds
 * nothing yet. It never decides or blocks anything.
 */
export function heldHere(bank: Bank | null, form: TargetForm, text: string): boolean {
  if (!bank || form.kind !== 'existing') return false;
  const words = oneLine(text).toLowerCase();
  return bank.facts.some((fact) => fact.parent === form.existing && oneLine(fact.text).toLowerCase() === words);
}

// Merging entries (FR-11.8, part 2c): what the screen names, worked out here so it can be tested.

const entryWords = strings.bank.entries;

/**
 * A label for every role and project that tells twins apart: "title, employer" for a role and the name for a
 * project, and when two of one kind would read the same, the role's dates or the project's date or link, then a
 * number if they still match. A merge can't be undone, so its list must never offer two entries under one label.
 */
export function entryLabels(bank: Pick<Bank, 'roles' | 'projects'>): Map<string, string> {
  const labels = new Map<string, string>();
  const settle = <T extends { id: string }>(items: readonly T[], base: (item: T) => string, more: (item: T) => string) => {
    const first = items.map((item) => ({ id: item.id, label: base(item) }));
    const count = (list: { label: string }[], label: string) => list.filter((entry) => entry.label === label).length;
    const second = first.map((entry, at) => (count(first, entry.label) > 1 && more(items[at]!) ? { ...entry, label: `${entry.label} (${more(items[at]!)})` } : entry));
    const seen = new Map<string, number>();
    for (const entry of second) {
      if (count(second, entry.label) === 1) {
        labels.set(entry.id, entry.label);
        continue;
      }
      const n = (seen.get(entry.label) ?? 0) + 1;
      seen.set(entry.label, n);
      labels.set(entry.id, `${entry.label} #${n}`);
    }
  };
  settle(bank.roles, (role) => `${role.title}, ${role.employer}`, (role) => entryWords.dates(role.start, role.end));
  settle(bank.projects, (project) => project.name, (project) => project.date ?? project.link ?? '');
  return labels;
}

/** The values a merge drops with the source entry, in the order the entry shows them; fields it doesn't hold are left out. */
export function lostOnMerge(bank: Pick<Bank, 'roles' | 'projects'>, sourceId: string): string[] {
  const role = bank.roles.find((known) => known.id === sourceId);
  if (role) {
    return [entryWords.dates(role.start, role.end), entryWords.kinds[role.kind], ...(role.link ? [role.link] : []), ...(role.stack.length > 0 ? [role.stack.join(', ')] : [])];
  }
  const project = bank.projects.find((known) => known.id === sourceId);
  if (!project) return [];
  return [
    ...(project.tagline ? [project.tagline] : []),
    ...(project.date ? [project.date] : []),
    ...(project.link ? [project.link] : []),
    ...(project.source ? [project.source] : []),
    ...(project.stack.length > 0 ? [project.stack.join(', ')] : []),
  ];
}

/** Where moved facts will show: the target's own name, with a role's dates. */
export function shownUnder(bank: Pick<Bank, 'roles' | 'projects'>, targetId: string): string {
  const role = bank.roles.find((known) => known.id === targetId);
  if (role) return `${role.title}, ${role.employer}, ${entryWords.dates(role.start, role.end)}`;
  return bank.projects.find((known) => known.id === targetId)?.name ?? '';
}

/**
 * The entry a merge goes into, from what is offered now: the one picked while it is still offered, else the first,
 * else none. The list is worked out again from the newest bank on every render, so a target another tab deleted
 * or merged away is never kept, and the panel never sends a merge to something it doesn't show.
 */
export function mergeChoice<T extends { id: string }>(offered: readonly T[], picked: string): T | null {
  return offered.find((item) => item.id === picked) ?? offered[0] ?? null;
}

// The confirm sentences (app/confirm.ts), worked out from a bank: the screen shows the one from the bank it holds,
// and the change compares the one from the newest bank in the same step (unlessChanged). Null when the bank no
// longer holds what the sentence is about: then the change itself refuses, with its own words.

/** The label the entry list shows: a role's "title, employer", a project's name, told apart from twins. */
export function entryName(bank: Pick<Bank, 'roles' | 'projects'>, id: string): string | null {
  const role = bank.roles.find((known) => known.id === id);
  const project = role ? undefined : bank.projects.find((known) => known.id === id);
  if (!role && !project) return null;
  return entryLabels(bank).get(id) ?? (role ? `${role.title}, ${role.employer}` : project!.name);
}

/** The facts under an entry, as the screen lists them. */
export function entryFactIds(bank: Pick<Bank, 'facts'>, id: string): string[] {
  return bank.facts.filter((fact) => fact.parent === id).map((fact) => fact.id);
}

export function removeEntrySentence(bank: Bank, id: string, apps: number): string | null {
  const name = entryName(bank, id);
  if (name === null) return null;
  const reach = entryReach(bank, id);
  return strings.bank.edit.removeEntry(name, reach.facts, reach.emptiedSummaries, apps);
}

export function removeFactSentence(bank: Bank, id: string, apps: number): string | null {
  if (!bank.facts.some((fact) => fact.id === id)) return null;
  return strings.bank.edit.removeFact(factReach(bank, id).emptiedSummaries, apps);
}

export function mergeSentence(bank: Bank, sourceId: string, targetId: string, apps: number): string | null {
  const source = entryName(bank, sourceId);
  const target = entryName(bank, targetId);
  if (source === null || target === null) return null;
  return strings.bank.merge.confirm(source, target, shownUnder(bank, targetId), mergeReach(bank, sourceId).facts, lostOnMerge(bank, sourceId), apps);
}

export function removeSkillSentence(bank: Bank, name: string, apps: number): string | null {
  if (!bank.skills.some((skill) => skill.name === name)) return null;
  return strings.bank.skills.removeConfirm(name, skillReach(bank, name).facts, apps);
}

/**
 * A change that runs only while its confirm sentence still holds (FRD principle: the app never does more than
 * the user said yes to). Worked out from the bank the change is given, the newest, in the same step as the
 * change: a different sentence refuses with code "changed" (the screen asks again with `changedTo()`); a gone
 * subject (null) lets the change refuse with its own words.
 */
export function unlessChanged(
  shown: string,
  sentence: (bank: Bank) => string | null,
  change: (bank: Bank, reserved: ReadonlySet<string>) => EditResult,
): { change: (bank: Bank, reserved: ReadonlySet<string>) => EditResult; changedTo: () => string | null } {
  let changedTo: string | null = null;
  return {
    change: (bank, reserved) => {
      const now = sentence(bank);
      if (now !== null && now !== shown) {
        changedTo = now;
        return { kind: 'invalid', problem: strings.confirm.tooOften, code: 'changed' };
      }
      return change(bank, reserved);
    },
    changedTo: () => changedTo,
  };
}

type GuardedChange = (bank: Bank, reserved: ReadonlySet<string>) => EditResult;

/**
 * Asks, then runs the change only while its sentence still holds for the newest bank, checked in the same step as
 * the change (unlessChanged). A sentence that changed in the meantime is asked again; one that kept changing stops
 * with `refuse`. `run` is the screen's (useEdit), `ask` shows the dialog. Plain code, so a test runs this one.
 */
export async function confirmedBankChange(
  run: (change: GuardedChange) => Promise<EditResult | null>,
  refuse: (text: string) => void,
  ask: (body: string) => Promise<boolean>,
  options: {
    /** The bank the screen shows now, read when asked. */
    bank: () => Bank;
    /** How many applications the sentence names, counted again before each try. */
    apps: () => Promise<number>;
    sentence: (bank: Bank, apps: number) => string | null;
    change: GuardedChange;
  },
): Promise<EditResult | null> {
  // The count is read from storage. With no count there is no true sentence to ask, so the change is not made.
  const count = () => options.apps().catch(() => null);
  const unread = () => {
    refuse(strings.bank.import.notApplied);
    return null;
  };
  const counted = await count();
  if (counted === null) return unread();
  let first = options.sentence(options.bank(), counted);
  if (first === null) {
    // Not in the bank this screen shows. The newest bank may hold it again (a skill is found by name, and one can
    // come back), so the change runs guarded by a sentence nothing matches: gone, the change refuses in its own
    // words; back, nothing is changed and the question is asked about what is there now.
    const apps = await count();
    if (apps === null) return unread();
    const guarded = unlessChanged('', (bank) => options.sentence(bank, apps), options.change);
    const result = await run(guarded.change);
    first = guarded.changedTo();
    if (first === null) return result;
  }
  const done: { result: EditResult | null } = { result: null };
  const outcome = await askThenAct(ask, first, async (shown) => {
    const apps = await count();
    if (apps === null) {
      unread();
      return { kind: 'refused' };
    }
    const guarded = unlessChanged(shown, (bank) => options.sentence(bank, apps), options.change);
    done.result = await run(guarded.change);
    const changedTo = guarded.changedTo();
    if (changedTo !== null) return { kind: 'changed', body: changedTo };
    return done.result ? { kind: 'done' } : { kind: 'refused' };
  });
  if (outcome === 'too-often') refuse(strings.confirm.tooOften);
  return outcome === 'done' ? done.result : null;
}

/** The lines of a summary's check-first mark (part 2b): one per problem, and one per number no fact holds. */
export function summaryMarks(problems: readonly SummaryProblem[]): string[] {
  const words = strings.bank.parts;
  return problems.flatMap((problem) =>
    problem.kind === 'no-facts' ? [words.noFacts] : problem.kind === 'not-for-cv' ? [words.notForCv(problem.count)] : problem.numbers.map((number) => words.unbacked(number)),
  );
}

/** The facts a summary may link, under their entries in the list's order, each entry's in print order. Not-for-CV facts are left out. */
export function linkableFacts(bank: Bank): { id: string; label: string; facts: Fact[] }[] {
  const labels = entryLabels(bank);
  return [...bank.roles, ...bank.projects]
    .map((entry) => ({
      id: entry.id,
      label: labels.get(entry.id) ?? entry.id,
      facts: bank.facts.filter((fact) => fact.parent === entry.id && !fact.flags.notForCv).sort((a, b) => a.order - b.order),
    }))
    .filter((group) => group.facts.length > 0);
}

/** A summary's links as its form starts them: the facts a CV may show, and how many others saving will unlink. */
export function startingLinks(bank: Bank, factIds: readonly string[]): { kept: string[]; unlinked: number } {
  const usable = new Set(bank.facts.filter((fact) => !fact.flags.notForCv).map((fact) => fact.id));
  const kept = factIds.filter((id) => usable.has(id));
  return { kept, unlinked: factIds.length - kept.length };
}

/**
 * The Bank screen's forms that hold typed words right now, one token each. Plain code with no React, so a test can
 * reach it. Each form adds its own token and removes only its own, so one form saved never hides another still typed
 * in (unlike a single slot, where the last one in wins and the first one out clears all).
 */
const typing = new Set<symbol>();

/** A form starts holding typed words. The returned function ends it, once; calling it again does nothing. */
export function startTyping(): () => void {
  const token = Symbol('typing');
  typing.add(token);
  return () => {
    typing.delete(token);
  };
}

/** True while any form on the Bank screen holds typed words. */
export function holdsTyping(): boolean {
  return typing.size > 0;
}

/**
 * Switching Bank tabs: a tab's forms are gone once another tab shows, so with typed words in them the user is asked
 * first (`ask`, once, in the app's dialog). `stay`: nothing moves, not the selected tab and not focus.
 */
export async function tabSwitch<T>(current: T, next: T, typingNow: boolean, ask: () => Promise<boolean>): Promise<'go' | 'stay'> {
  if (next === current) return 'stay';
  if (typingNow && !(await ask())) return 'stay';
  return 'go';
}

/**
 * Before a delete or a move changes the places in one of the CV parts lists: an edit form open on that list names a
 * place, so it is closed first, after asking when it holds typed words. `stay`: the user kept their words, so the
 * change doesn't run. A form on another list, a summary's (named by id) or a new row's is left open.
 */
export async function beforeRowChange(
  open: { section: string; kind: string; index?: number } | null,
  section: string,
  dirty: boolean,
  ask: () => Promise<boolean>,
): Promise<'go' | 'close-and-go' | 'stay'> {
  if (!open || open.section !== section || open.kind !== 'edit' || open.index === undefined) return 'go';
  if (dirty && !(await ask())) return 'stay';
  return 'close-and-go';
}

/**
 * What the character limit field holds (FR-10.7, FRD D29): empty is 0, the default; otherwise ASCII digits only after
 * a trim, so "1e2", "0x40", "150.0", "-150" and full-width digits are refused, never read as a number. A typed 0 is
 * refused too: the field's help says to leave it empty for the default. The range is setCharLimit's to check.
 */
export function readLimitField(text: string): { kind: 'ok'; value: number } | { kind: 'zero' } | { kind: 'not-digits' } {
  const typed = text.trim();
  if (!typed) return { kind: 'ok', value: 0 };
  if (!/^[0-9]+$/.test(typed)) return { kind: 'not-digits' };
  const value = Number(typed);
  return value === 0 ? { kind: 'zero' } : { kind: 'ok', value };
}

/** A refusal's sentence as `useEdit` holds it: `attempt` is new for each refusal, so the same words are said again. */
export interface HeldProblem {
  text: string;
  attempt: number;
}

/**
 * What the Skills panel keeps for one skill card, by the skill's name, since the card itself goes when a change moves
 * it (a rename, a group, a delete) and again when that change is taken back: the refusal it said, and the name typed
 * in a rename that was not saved, for the card the take-back draws.
 */
export interface CardMemory {
  problem: HeldProblem | null;
  rename: string | null;
}

export type HeldAction = { kind: 'start' | 'clear' } | { kind: 'refuse'; text: string; attempt: number } | { kind: 'draft'; text: string | null };

/**
 * One card's memory after an action. `start` (a change begins) and `clear` (it saved) take away only the refusal,
 * never the draft; `draft` sets or drops only the draft. An entry left holding nothing is removed. The map passed in
 * is never changed, and is given back when nothing changes. A Map, since a name is the user's text.
 */
export function heldProblems(map: ReadonlyMap<string, CardMemory>, name: string, action: HeldAction): ReadonlyMap<string, CardMemory> {
  const was = map.get(name) ?? { problem: null, rename: null };
  const now: CardMemory =
    action.kind === 'refuse'
      ? { ...was, problem: { text: action.text, attempt: action.attempt } }
      : action.kind === 'draft'
        ? { ...was, rename: action.text }
        : { ...was, problem: null };
  if (now.problem === was.problem && now.rename === was.rename) return map;
  const next = new Map(map);
  if (now.problem === null && now.rename === null) next.delete(name);
  else next.set(name, now);
  return next;
}

/**
 * The memory kept only for skills the bank shown holds, or whose change is still running: its own name may be gone
 * from the bank while the change is drawn, and the card the take-back draws reads the entry. Given back unchanged
 * when nothing is dropped. The conflict cards' drafts are kept the same way, by settledKey.
 */
export function pruneHeld<T>(map: ReadonlyMap<string, T>, names: Iterable<string>, inFlight: ReadonlySet<string>): ReadonlyMap<string, T> {
  const held = new Set(names);
  const gone = [...map.keys()].filter((name) => !held.has(name) && !inFlight.has(name));
  if (gone.length === 0) return map;
  const next = new Map(map);
  for (const name of gone) next.delete(name);
  return next;
}

/**
 * The arrow a fact or a headline keeps the focus on after a move, for the row it now stands on: the one that was pressed while
 * it can be pressed again, else the other one (at an edge the pressed arrow is disabled). None with one row, or a
 * place outside the list.
 */
export function arrowAfterMove(index: number, count: number, way: 'up' | 'down'): 'up' | 'down' | null {
  if (index < 0 || index >= count) return null;
  const can = { up: index > 0, down: index < count - 1 };
  if (can[way]) return way;
  const other = way === 'up' ? 'down' : 'up';
  return can[other] ? other : null;
}
