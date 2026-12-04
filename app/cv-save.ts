// Saving the proposed CV of an application, and what the Saved CV card shows
// and offers (FR-14.1, FR-14.11, FRD D24). Plain code with no React, no storage
// and no clock, so every case can be tested.
//
// The button saves what the app proposes now (core/cv-propose.ts), with every
// pick taken: there is no template, so no page is measured. The version it
// saves says so itself: `template` is NO_TEMPLATE and `pageBudget` 1 was not
// measured (§11.8). Its time is the click's, passed in.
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
import { NO_TEMPLATE, type CvVersion } from '@/core/cv';
import { proposeVersion } from '@/core/cv-propose';
import { storedCv, type CvSaved } from './cv-store';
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
 *   said: `beyond` is not empty, or there is nothing to propose. `offer` is `replace` only when `same` is false.
 */
export type SavedCvState =
  | { kind: 'none'; offer: 'save' | null }
  | { kind: 'unreadable' }
  | { kind: 'ok'; view: VersionView; revision: number; beyond: Beyond[]; same: boolean | null; offer: 'replace' | null };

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
  // The proposal is worked out only to compare, and never leaves this function.
  const proposed = beyond.length === 0 ? versionToSave(source, ONLY_COMPARED) : null;
  const same = proposed ? sameChoices(stored.cv, proposed) : null;
  return { kind: 'ok', view, revision: stored.cv.revision, beyond, same, offer: same === false ? 'replace' : null };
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

/**
 * The version a click saves, worked out from the record and the bank as they are in that step, or null when the
 * card no longer offers it: `save` only over no version, `replace` only over a version the button made that
 * differs from the proposal. So a record that changed while a confirm was open is never written over by an
 * answer given for the old one.
 */
export function versionForClick(offer: 'save' | 'replace', record: RecordPart, bank: Bank | null | undefined, title: string, at: string): CvVersion | null {
  const state = savedCvState(record, bank, title);
  const source = sourceOf(record, bank, title);
  if (offer === 'save') return state.kind === 'none' && state.offer === 'save' ? versionToSave(source, at) : null;
  return state.kind === 'ok' && state.offer === 'replace' ? versionToSave(source, at, { revision: state.revision }) : null;
}
