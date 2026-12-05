// Saving the proposed CV of an application, and what the Saved CV card shows
// and offers (FR-14.1, FR-14.11, FRD D24). Plain code with no React, no storage
// and no clock, so every case can be tested.
//
// The button saves what the app proposes now (core/cv-propose.ts), with every
// pick taken: there is no template, so no page is measured. The version it
// saves says so itself: `template` is NO_TEMPLATE and `pageBudget` 1 was not
// measured (§11.8). Its time is the click's, passed in.
//
// Three buttons save a version, and versionForClick is the one maker of what
// each saves: Save (the proposal, over no version), Start again from the
// proposal (over a version the button could have made), and Back to the master
// CV (the master, over the same). The last two keep the stored revision and come
// with an Undo, so `before` is the version of the same read the save is over.
// What their confirms say will change is cvDifferences, between that read's
// version and what the click would save (differencesFor, its one caller).
//
// Three things are never done here (the owner's choices of 2026-12-04):
// - A stored value the app can't read is never written over: no offer.
// - A stored version that holds anything the button can't make is never
//   replaced: no offer. Such a version comes from a backup or the linked
//   folder, and may hold words the user typed. Nothing typed can be lost
//   before a screen can type it again.
// - No version is cleared. A cleared one would come back from a cv.json in the
//   linked folder (FRD D24).
//
// The record's version is read only through storedCv, and only here.

import type { Bank } from '@/core/bank';
import type { Brief } from '@/core/brief';
import { NO_TEMPLATE, type CvLine, type CvVersion } from '@/core/cv';
import { masterVersion } from '@/core/cv-edit';
import { proposeVersion } from '@/core/cv-propose';
import { storedCv, type CvSaved, type RecordRead } from './cv-store';
import { versionView, type VersionView } from './cv-view';
import type { ApplicationRecord } from './storage';

type BriefPart = Pick<Brief, 'requirements' | 'evidence'>;

export interface ProposalSource {
  bank: Bank | null | undefined;
  brief: BriefPart | undefined;
  /** The post's text. */
  post: string;
  /** The job's title: the application row's role. */
  title: string;
}

/** Whether there is anything to propose: a bank with a fact a CV may use (as the Proposed CV card asks). */
const canPropose = (bank: Bank | null | undefined): bank is Bank => !!bank && bank.facts.some((fact) => !fact.flags.notForCv);

/**
 * The version the button saves: the proposal as it is now, every pick taken, made at `at` (the click's time, as
 * an ISO text). Null when there is nothing to propose.
 *
 * `replacing` is the stored version it is saved over, when there is one. Its revision is kept: FR-18.5 ties a
 * new revision to an export, and nothing is exported yet, so a save never raises it and never lowers it.
 */
export function versionToSave(source: ProposalSource, at: string, replacing?: Pick<CvVersion, 'revision'>): CvVersion | null {
  if (!canPropose(source.bank)) return null;
  const { version } = proposeVersion({ bank: source.bank, brief: source.brief, post: source.post, title: source.title, at, template: NO_TEMPLATE, pageBudget: 1, touch: 'choose-order' });
  return replacing ? { ...version, revision: replacing.revision } : version;
}

/** What a stored version can hold that the button can't make. */
export const BEYOND_KINDS = ['line-text', 'summary', 'waiver', 'touch', 'template', 'page-budget', 'how-i-work', 'unknown'] as const;
export type Beyond = (typeof BEYOND_KINDS)[number];

/**
 * Everything a stored version holds that the button can't make, each kind once, in BEYOND_KINDS' order:
 * - `line-text`: a line with its own wording (a reword, or marked as the user's).
 * - `summary`: a summary with its own text: written, or held beside a bank summary's id (the button's summary
 *   never has text, and the card draws the bank's words for an id, so that text would be lost unseen).
 * - `waiver`: a waiver.
 * - `touch`: rewording switched on.
 * - `template`: a template that is not NO_TEMPLATE.
 * - `page-budget`: two pages.
 * - `how-i-work`: the "How I work" section, which the app never puts in a version.
 * - `unknown`: fields this app doesn't know (kept by readCv, as in a file).
 * Empty: the version differs from a proposal only in what the button chooses, so replacing it loses nothing the
 * user made by hand.
 */
export function beyondTheButton(stored: { cv: CvVersion; unknown: readonly string[] }): Beyond[] {
  const { cv } = stored;
  const lines = [...cv.roles, ...cv.projects].flatMap((entry) => entry.facts);
  const holds: Record<Beyond, boolean> = {
    'line-text': lines.some((line) => line.text !== undefined || line.writtenByUser === true),
    summary: cv.summary.text !== '',
    waiver: cv.waivers.length > 0,
    touch: cv.touch !== 'choose-order',
    template: cv.template !== NO_TEMPLATE,
    'page-budget': cv.pageBudget !== 1,
    'how-i-work': cv.sections.includes('how-i-work'),
    unknown: stored.unknown.length > 0,
  };
  return BEYOND_KINDS.filter((kind) => holds[kind]);
}

/** The choices of a version that decide what is printed, as one text to compare. */
function choicesOf(cv: CvVersion): string {
  const lines = (facts: CvVersion['roles'][number]['facts']) => facts.map((line) => [line.factIds, line.text ?? null, line.writtenByUser === true]);
  return JSON.stringify([
    cv.headline,
    [cv.summary.from, cv.summary.text],
    cv.sections,
    cv.roles.map((role) => [role.id, role.mode, lines(role.facts)]),
    cv.projects.map((project) => [project.id, lines(project.facts)]),
    cv.skills.map((skill) => [skill.name, skill.shownAs]),
    cv.pageBudget,
    cv.touch,
  ]);
}

/**
 * Whether two versions make the same CV: the same headline, summary, sections, roles, projects, lines and skills,
 * page budget and touch level. The time, the revision, the template, the waivers and each line's `backs` are set
 * aside: they change nothing that is printed. Ask it only of versions beyondTheButton found nothing in, or
 * "the same" hides what the button can't make.
 */
export function sameChoices(a: CvVersion, b: CvVersion): boolean {
  return choicesOf(a) === choicesOf(b);
}

/**
 * What the Saved CV card shows and offers:
 * - `none`: nothing is saved. `offer` is `save` when there is a proposal to save.
 * - `unreadable`: the record holds something the app can't read as a version. It is kept as it is: no offer.
 * - `ok`: a version, drawn against the bank and the evidence in force. `beyond` lists what it holds that the
 *   button can't make. `same` says whether the proposal now makes the same CV, and is null when that can't be
 *   said: `beyond` is not empty, or there is nothing to propose. `offer` is `replace` (Start again from the
 *   proposal) only when `same` is false. `master` (Back to the master CV) is true only when `beyond` is empty, the
 *   bank makes a master CV, and the version is not that CV.
 */
export type SavedCvState =
  | { kind: 'none'; offer: 'save' | null }
  | { kind: 'unreadable' }
  | { kind: 'ok'; view: VersionView; revision: number; beyond: Beyond[]; same: boolean | null; offer: 'replace' | null; master: boolean };

/** The time given to a proposal that is only compared: it is no time, so the format check refuses to save it. */
const ONLY_COMPARED = '';

type RecordPart = Pick<ApplicationRecord, 'cv' | 'brief' | 'posting'>;

/** What the proposal for an application is made from: its record's brief and post, the bank, and the row's role. */
const sourceOf = (record: RecordPart, bank: Bank | null | undefined, title: string): ProposalSource => ({ bank, brief: record.brief, post: record.posting.text, title });

export function savedCvState(record: RecordPart, bank: Bank | null | undefined, title: string): SavedCvState {
  const source = sourceOf(record, bank, title);
  const stored = storedCv(record);
  if (stored.kind === 'none') return { kind: 'none', offer: canPropose(bank) ? 'save' : null };
  if (stored.kind === 'unreadable') return { kind: 'unreadable' };
  const view = versionView(stored.cv, bank, record.brief);
  const beyond = beyondTheButton(stored);
  // The proposal and the master are worked out only to compare, and never leave this function.
  const proposed = beyond.length === 0 ? versionToSave(source, ONLY_COMPARED) : null;
  const same = proposed ? sameChoices(stored.cv, proposed) : null;
  const master = beyond.length === 0 && bank ? masterVersion(bank, ONLY_COMPARED) : null;
  return {
    kind: 'ok',
    view,
    revision: stored.cv.revision,
    beyond,
    same,
    offer: same === false ? 'replace' : null,
    master: master !== null && !sameChoices(stored.cv, master),
  };
}

/**
 * Which sentence a save that wrote nothing gets. A refusal has two causes, kept apart: `refusedBank` is the bank
 * no longer taking the version (it changed between the click and the save), and `refusedFormat` is a version
 * that can't be written as cv.json, which is a fault of the app's and is said with no cause.
 */
export function refusalOf(result: Exclude<CvSaved, { outcome: 'saved' }>): 'stale' | 'newer' | 'failed' | 'refusedBank' | 'refusedFormat' {
  if (result.outcome === 'refused') return result.why === 'bank' ? 'refusedBank' : 'refusedFormat';
  return result.outcome;
}

/** One read of a record: its writtenAt and the version it held then (null: none, or one this app can't read). */
export function readOf(record: Pick<ApplicationRecord, 'cv' | 'writtenAt'>): RecordRead {
  const stored = storedCv(record);
  return { writtenAt: record.writtenAt, cv: stored.kind === 'ok' ? stored.cv : null };
}

/** The three buttons that save a version: Save, Start again from the proposal, Back to the master CV. */
export type ButtonOffer = 'save' | 'replace' | 'master';

/**
 * What a click saves: `cv`, over `read`, one read of the record. For `replace` and `master`, `read.cv` is the
 * version it is saved over, which is what an Undo puts back.
 */
export interface ClickSave {
  read: RecordRead;
  cv: CvVersion;
}

/**
 * What a click saves, worked out from the record and the bank as they are in that step, or null when the card
 * no longer offers it: `save` only over no version; `replace` only over a version the button could have made
 * that differs from the proposal; `master` only over one that differs from the master CV. The last two keep the
 * stored revision (FR-18.5 ties a new one to an export). So a record that changed while a confirm was open is
 * never written over by an answer given for the old one.
 */
export function versionForClick(offer: ButtonOffer, record: RecordPart & Pick<ApplicationRecord, 'writtenAt'>, bank: Bank | null | undefined, title: string, at: string): ClickSave | null {
  const state = savedCvState(record, bank, title);
  const read = readOf(record);
  const made = (): CvVersion | null => {
    if (offer === 'save') return state.kind === 'none' && state.offer === 'save' ? versionToSave(sourceOf(record, bank, title), at) : null;
    if (state.kind !== 'ok') return null;
    if (offer === 'replace') return state.offer === 'replace' ? versionToSave(sourceOf(record, bank, title), at, { revision: state.revision }) : null;
    const master = state.master && bank ? masterVersion(bank, at) : null;
    return master ? { ...master, revision: state.revision } : null;
  };
  const cv = made();
  return cv ? { read, cv } : null;
}

/**
 * How a version differs from what a click would save over it, by part. Asked only of a `from` that
 * beyondTheButton finds nothing in and a `to` that holds each role, project and fact once: a proposal or a master
 * (differencesFor is the one caller). Then `sameChoices(from, to)` is false exactly when some part is set, so a
 * confirm built from it always names something.
 * - `headline`, `summary` (the bank summary picked), `sections` and `skills` (names and spellings, in order): differ.
 * - `entries`: how many roles and projects are on one and not the other, or shown another way (in full or as one
 *   line).
 * - `linesOff` and `linesOn`: lines of `from` that `to` doesn't hold, and of `to` that `from` doesn't, each line
 *   read as its role or project and its facts. `offCvLines`: those of `linesOff` in sections `from` doesn't list.
 * - `order`: the roles and projects both hold, or the lines both hold under one role or project, stand in another
 *   order. A role or project `from` holds twice is read as one, its lines in `from`'s order.
 */
export interface CvDifferences {
  headline: boolean;
  summary: boolean;
  sections: boolean;
  skills: boolean;
  order: boolean;
  entries: number;
  linesOff: number;
  linesOn: number;
  offCvLines: number;
}

type Placed = { kind: 'role' | 'project'; id: string; mode: string; facts: readonly CvLine[] };

const placedOf = (cv: CvVersion): Placed[] => [
  ...cv.roles.map((role) => ({ kind: 'role' as const, id: role.id, mode: role.mode, facts: role.facts })),
  ...cv.projects.map((project) => ({ kind: 'project' as const, id: project.id, mode: '', facts: project.facts })),
];
const entryKeyOf = (entry: Placed) => JSON.stringify([entry.kind, entry.id]);
const lineKeyOf = (entry: Placed, line: CvLine) => JSON.stringify([entry.kind, entry.id, line.factIds]);

function tally(keys: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

/** The keys of `list` that `other` holds too, in `list`'s order, each as many times as both hold it. */
function common(list: readonly string[], other: readonly string[]): string[] {
  const left = tally(other);
  return list.filter((key) => {
    const held = left.get(key) ?? 0;
    if (held === 0) return false;
    left.set(key, held - 1);
    return true;
  });
}

/** The keys of `list` that `other` doesn't hold, each as many times as `list` holds it more. */
function notIn<T>(list: readonly T[], keyOf: (item: T) => string, other: readonly string[]): T[] {
  const left = tally(other);
  return list.filter((item) => {
    const key = keyOf(item);
    const held = left.get(key) ?? 0;
    if (held === 0) return true;
    left.set(key, held - 1);
    return false;
  });
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((key, at) => key === b[at]);

export function cvDifferences(from: CvVersion, to: CvVersion): CvDifferences {
  const fromEntries = placedOf(from);
  const toEntries = placedOf(to);

  // Roles and projects: each one's modes as a sorted list, compared one by one.
  const modes = (entries: readonly Placed[]) => {
    const byKey = new Map<string, string[]>();
    for (const entry of entries) byKey.set(entryKeyOf(entry), [...(byKey.get(entryKeyOf(entry)) ?? []), entry.mode]);
    return new Map([...byKey].map(([key, list]) => [key, JSON.stringify(list.sort())]));
  };
  const fromModes = modes(fromEntries);
  const toModes = modes(toEntries);
  const entries = new Set([...fromModes.keys(), ...toModes.keys()]);
  const entriesChanged = [...entries].filter((key) => fromModes.get(key) !== toModes.get(key)).length;

  // Lines, each as its role or project and its facts.
  const linesIn = (list: readonly Placed[]) => list.flatMap((entry) => entry.facts.map((line) => ({ entry, key: lineKeyOf(entry, line) })));
  const fromLines = linesIn(fromEntries);
  const toLines = linesIn(toEntries);
  const off = notIn(fromLines, (line) => line.key, toLines.map((line) => line.key));
  const on = notIn(toLines, (line) => line.key, fromLines.map((line) => line.key));
  const unlisted = (entry: Placed) => !from.sections.includes(entry.kind === 'role' ? 'experience' : 'projects');

  // Order: the entries both hold, and under each entry the lines both hold, read in each version's order.
  const withMode = (entry: Placed) => JSON.stringify([entry.kind, entry.id, entry.mode]);
  const fromOrder = fromEntries.map(withMode);
  const toOrder = toEntries.map(withMode);
  const linesUnder = (list: readonly Placed[]) => {
    const byKey = new Map<string, string[]>();
    for (const entry of list) byKey.set(entryKeyOf(entry), [...(byKey.get(entryKeyOf(entry)) ?? []), ...entry.facts.map((line) => JSON.stringify(line.factIds))]);
    return byKey;
  };
  const fromUnder = linesUnder(fromEntries);
  const toUnder = linesUnder(toEntries);
  const linesMoved = [...entries].some((key) => {
    const a = fromUnder.get(key) ?? [];
    const b = toUnder.get(key) ?? [];
    return !sameList(common(a, b), common(b, a));
  });

  const skillsOf = (cv: CvVersion) => cv.skills.map((skill) => JSON.stringify([skill.name, skill.shownAs]));
  return {
    headline: from.headline !== to.headline,
    summary: from.summary.from !== to.summary.from,
    sections: !sameList(from.sections, to.sections),
    skills: !sameList(skillsOf(from), skillsOf(to)),
    order: !sameList(common(fromOrder, toOrder), common(toOrder, fromOrder)) || linesMoved,
    entries: entriesChanged,
    linesOff: off.length,
    linesOn: on.length,
    offCvLines: off.filter((line) => unlisted(line.entry)).length,
  };
}

/** Whether any part of a difference is set. */
export const anyDifference = (d: CvDifferences): boolean =>
  d.headline || d.summary || d.sections || d.skills || d.order || d.entries > 0 || d.linesOff > 0 || d.linesOn > 0;

/**
 * What a confirm says will change: from the stored version to what a click on `offer` would save over it, both
 * from one call of versionForClick. Null when the card no longer offers it.
 */
export function differencesFor(offer: 'replace' | 'master', record: RecordPart & Pick<ApplicationRecord, 'writtenAt'>, bank: Bank | null | undefined, title: string): CvDifferences | null {
  const made = versionForClick(offer, record, bank, title, ONLY_COMPARED);
  return made && made.read.cv ? cvDifferences(made.read.cv, made.cv) : null;
}
