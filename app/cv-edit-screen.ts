// Editing a saved CV by hand on the Saved CV card (FR-14.4, FR-14.5, FR-14.11, FR-16.3, FR-16.5, FRD D24): the
// plain parts, with no React and no storage, so every case can be tested.
//
// - readOf is the one maker of a RecordRead: a record's writtenAt and the version it held then.
// - runChange is the one way an edit is run here: the edit, then the no-op test (an edit that makes the same CV
//   is refused as `moved`). editToSave and every dry run in offers go through it, so a control is offered exactly
//   when the save would take it against the same version and bank (FIX 1 on E2b2's plan).
// - editToSave is the one maker of what an edit saves, and undoToSave of what an Undo saves. The card passes
//   'edit' and 'undo' to saveCv only with what these two return: storage checks only the read's writtenAt, so
//   what an edit was made from, and what an Undo puts back, is these functions' word (cv-store.ts, SaveKind).
// - offers says which controls a version allows. Its "before" keys are worked out once per version
//   (core/cv-edit.ts keeps them).
// - editSentence gives every refusal and every save that wrote nothing its sentence; doneSentence says what a
//   saved edit did.

import type { Bank } from '@/core/bank';
import { usableSummaries } from '@/core/bank-edit';
import type { Brief } from '@/core/brief';
import { holdsUnknown, SUMMARY_WRITTEN, summaryWords, type CvLine, type CvSection, type CvVersion } from '@/core/cv';
import {
  DEFAULT_SECTIONS,
  hideLine,
  hideSection,
  hideSkill,
  holdsContent,
  moveLine,
  moveProject,
  moveSection,
  moveSkill,
  oneLineOnly,
  putOn,
  setHeadline,
  setSummary,
  showFact,
  showSection,
  showSkill,
  spellSkill,
  swapLine,
  takeOff,
  type CvEditProblem,
  type EditCv,
  type EntryAt,
  type LineAt,
  type SkillAt,
  type Way,
} from '@/core/cv-edit';
import { skillFacts } from '@/core/skills-gap';
import { sameChoices } from './cv-save';
import { storedCv, type CvSaved, type RecordRead } from './cv-store';
import type { ApplicationRecord } from './storage';
import { strings } from './strings';

type BriefPart = Pick<Brief, 'requirements' | 'evidence'>;

/** One read of a record: its writtenAt and the version it held then (null: none, or one this app can't read). */
export function readOf(record: Pick<ApplicationRecord, 'cv' | 'writtenAt'>): RecordRead {
  const stored = storedCv(record);
  return { writtenAt: record.writtenAt, cv: stored.kind === 'ok' ? stored.cv : null };
}

/** One edit the card offers, with what it is addressed by. */
export type CvEdit =
  | { edit: 'hideLine'; at: LineAt }
  | { edit: 'moveLine'; at: LineAt; way: Way }
  | { edit: 'swapLine'; at: LineAt; factId: string }
  | { edit: 'showFact'; factId: string }
  | { edit: 'oneLineOnly'; at: EntryAt }
  | { edit: 'takeOff'; at: EntryAt }
  | { edit: 'putOn'; roleId: string }
  | { edit: 'moveProject'; at: EntryAt; way: Way }
  | { edit: 'setHeadline'; headline: string }
  | { edit: 'setSummary'; id: string | null }
  | { edit: 'showSection'; section: CvSection }
  | { edit: 'hideSection'; section: CvSection }
  | { edit: 'moveSection'; section: CvSection; way: Way }
  | { edit: 'showSkill'; name: string }
  | { edit: 'hideSkill'; at: SkillAt }
  | { edit: 'moveSkill'; at: SkillAt; way: Way }
  | { edit: 'spellSkill'; at: SkillAt; shownAs: string };

/** Runs one edit on a version, against a bank, with no no-op test: only runChange calls it. */
function runEdit(cv: CvVersion, bank: Bank, brief: BriefPart | undefined, edit: CvEdit): EditCv {
  switch (edit.edit) {
    case 'hideLine':
      return hideLine(cv, bank, edit.at);
    case 'moveLine':
      return moveLine(cv, bank, edit.at, edit.way);
    case 'swapLine':
      return swapLine(cv, bank, edit.at, edit.factId, brief);
    case 'showFact':
      return showFact(cv, bank, edit.factId, brief);
    case 'oneLineOnly':
      return oneLineOnly(cv, bank, edit.at);
    case 'takeOff':
      return takeOff(cv, bank, edit.at);
    case 'putOn':
      return putOn(cv, bank, edit.roleId);
    case 'moveProject':
      return moveProject(cv, bank, edit.at, edit.way);
    case 'setHeadline':
      return setHeadline(cv, bank, edit.headline);
    case 'setSummary':
      return setSummary(cv, bank, edit.id);
    case 'showSection':
      return showSection(cv, bank, edit.section);
    case 'hideSection':
      return hideSection(cv, bank, edit.section);
    case 'moveSection':
      return moveSection(cv, bank, edit.section, edit.way);
    case 'showSkill':
      // Always in the bank's own spelling: Show as changes it afterwards.
      return showSkill(cv, bank, edit.name);
    case 'hideSkill':
      return hideSkill(cv, bank, edit.at);
    case 'moveSkill':
      return moveSkill(cv, bank, edit.at, edit.way);
    case 'spellSkill':
      return spellSkill(cv, bank, edit.at, edit.shownAs);
  }
}

/**
 * Runs one edit, and refuses one that makes the same CV as `moved`: a move between two equal items (a file can
 * hold one fact twice in a role, or a skill twice), Show on a listed section, Hide on one not listed, or a headline,
 * summary or spelling the version already holds. sameChoices is the whole test: no edit changes the time, the
 * revision, the template or the waivers, and an edit that sets a line's `backs` makes a line with new fact ids.
 * Fields this app doesn't know are printed by nothing, so a reorder of two equal items that differ only there is
 * refused too.
 */
export function runChange(cv: CvVersion, bank: Bank, brief: BriefPart | undefined, edit: CvEdit): EditCv {
  const result = runEdit(cv, bank, brief, edit);
  return result.kind === 'ok' && sameChoices(cv, result.cv) ? { kind: 'invalid', code: 'moved' } : result;
}

export type ToSave = { kind: 'ok'; cv: CvVersion; before: CvVersion } | { kind: 'refused'; code: CvEditProblem };

/**
 * What an edit saves: the edit run on the version the read holds, against the bank given, with `bankVersionAt`
 * set to the click's time (`at`, the owner's choice of 2026-12-05). `before` is the read's own version, kept for
 * Undo. A read with no version this app can read gives no edit at all.
 */
export function editToSave(read: RecordRead, bank: Bank | null | undefined, brief: BriefPart | undefined, edit: CvEdit, at: string): ToSave {
  if (!read.cv || !bank) return { kind: 'refused', code: 'moved' };
  const result = runChange(read.cv, bank, brief, edit);
  if (result.kind === 'invalid') return { kind: 'refused', code: result.code };
  return { kind: 'ok', cv: { ...result.cv, bankVersionAt: at }, before: read.cv };
}

/** What a saved edit leaves for Undo: the folder, the version it was made from, and the writtenAt its save returned. */
export interface UndoTicket {
  folder: string;
  before: CvVersion;
  madeAt: number;
}

/**
 * What an Undo saves: `before`, over a read of the record, only while the record is still at the edit's own
 * write. Every record write moves writtenAt, so a record still at `madeAt` holds what the edit saved. Else null:
 * the CV changed since.
 */
export function undoToSave(ticket: UndoTicket, record: Pick<ApplicationRecord, 'cv' | 'writtenAt' | 'folder'>): { read: RecordRead; cv: CvVersion } | null {
  if (record.folder !== ticket.folder || record.writtenAt !== ticket.madeAt) return null;
  return { read: readOf(record), cv: ticket.before };
}

/**
 * Why a part can't be taken off or changed here: its own words, by their kind, or fields this app doesn't know.
 * `text` is a summary with text beside a bank id: never said to be the user's.
 */
export type Kept = 'typed' | 'reworded' | 'unknown' | 'text';

const keptLine = (line: CvLine): Kept | null => (line.writtenByUser === true ? 'typed' : line.text !== undefined ? 'reworded' : holdsUnknown(line, 'line') ? 'unknown' : null);

/** A fact the bank holds for one role or project, by its words. */
export interface FactChoice {
  factId: string;
  text: string;
}

/** What a line allows. */
export interface LineOffers {
  up: boolean;
  down: boolean;
  /** True, or why it can't be hidden. */
  hide: true | Kept | false;
  /** The facts it can be swapped for. */
  swap: FactChoice[];
  /** Set when the line can't be hidden or swapped: why. */
  kept: Kept | null;
}

/** What a role or project allows. */
export interface EntryOffers {
  up: boolean;
  down: boolean;
  oneLine: true | Kept | false;
  takeOff: true | Kept | false;
  /** The entry's facts the CV doesn't hold that can be shown (none while its section is not on the CV). */
  show: FactChoice[];
}

/** The headline the CV holds, and those it can be changed to ('' is none). */
export interface HeadlineOffers {
  current: string;
  /** The current one is empty or one of the bank's. */
  inBank: boolean;
  choices: string[];
}

/**
 * The summary: a pick, a reason it is kept as it is, or `off` (its section isn't on the CV and prints something:
 * it comes back only by its own Show, and isn't drawn till then).
 */
export type SummaryOffers =
  | {
      kind: 'pick';
      /** The summary's words when the bank can put it on a CV; null for none. */
      current: { id: string; text: string | null; usable: boolean } | null;
      /** Summaries it can be changed to; `id` null is none. */
      choices: { id: string | null; text: string }[];
    }
  | { kind: 'kept'; why: Kept }
  | { kind: 'off' };

/** One row of the Sections block: a listed section by its place, or one not listed that can be shown. */
export interface SectionRow {
  section: CvSection;
  /** Its place in the version's list; null for a section not listed. */
  index: number | null;
  up: boolean;
  down: boolean;
  hide: boolean;
  show: boolean;
  /** A listed section that the card draws something for. */
  prints: boolean;
}

/** What a skill on the CV allows. */
export interface SkillOffers {
  up: boolean;
  down: boolean;
  hide: true | 'unknown' | false;
  /** Its other names in the bank it can be shown as. */
  names: string[];
}

export interface Offers {
  /** By lineKey. */
  lines: Map<string, LineOffers>;
  /** By entryKey. */
  entries: Map<string, EntryOffers>;
  /** The bank's roles the CV doesn't hold that can be put on, with their words. */
  rolesOff: { roleId: string; employer: string; title: string }[];
  /** The bank's projects the CV doesn't hold, with the facts of each that can be shown. */
  projectsOff: { projectId: string; name: string; show: FactChoice[] }[];
  headline: HeadlineOffers;
  summary: SummaryOffers;
  sections: SectionRow[];
  /** By skillKey. */
  skills: Map<string, SkillOffers>;
  /** The bank's skills the CV doesn't hold that can be added, with the Skills card's counts. */
  skillsOff: { name: string; proof: { facts: number; notForCv: number } }[];
  /**
   * Sections not on the CV that hold something: their lists above are empty, and the card says to show the
   * section first (n9).
   */
  showFirst: ('experience' | 'projects' | 'skills')[];
}

export const entryKey = (at: Pick<EntryAt, 'entry' | 'index' | 'id'>) => `${at.entry}/${at.index}/${at.id}`;
export const lineKey = (at: LineAt) => `${entryKey(at)}/${at.line}`;
export const skillKey = (at: SkillAt) => `${at.index}/${at.name}`;

/** Whether an edit is allowed, or which kept reason stops it. Other refusals: not offered. */
const tri = (result: EditCv, kept: Kept | null): true | Kept | false => (result.kind === 'ok' ? true : kept && (result.code === 'own-words' || result.code === 'unknown-fields') ? kept : false);

/**
 * The controls a version allows against a bank, each found by runChange (no brief: `backs` is in no problem and
 * in no choice, so the refusals are the save's). Lines a role shown as one line holds, and lines that can't be
 * shown, are offered only what their own edits allow.
 *
 * A section not on the CV that holds something comes back only by its own Show (A4): while it is off, nothing
 * else here would list it.
 */
export function offers(cv: CvVersion, bank: Bank): Offers {
  const run = (edit: CvEdit) => runChange(cv, bank, undefined, edit);
  const ok = (edit: CvEdit) => run(edit).kind === 'ok';
  const off = (section: CvSection) => !cv.sections.includes(section) && holdsContent(cv, bank, section);
  const facts = bank.facts.filter((fact) => !fact.flags.notForCv);
  const onCv = new Set([...cv.roles, ...cv.projects].flatMap((entry) => entry.facts.flatMap((line) => line.factIds)));
  const choicesFor = (id: string): FactChoice[] => facts.filter((fact) => fact.parent === id && !onCv.has(fact.id)).map((fact) => ({ factId: fact.id, text: fact.text }));
  const showable = (id: string) => choicesFor(id).filter((choice) => ok({ edit: 'showFact', factId: choice.factId }));

  const lines = new Map<string, LineOffers>();
  const entries = new Map<string, EntryOffers>();
  const walk = (entry: 'role' | 'project', list: readonly { id: string; facts: CvLine[] }[]) =>
    list.forEach((held, index) => {
      const where: EntryAt = { entry, index, id: held.id };
      // An entry's kept reason follows the refusal's own code: its own wording (by the first such line's kind) is
      // asked before unknown data, as the edits ask it.
      const wording = held.facts.map(keptLine).find((kept) => kept === 'typed' || kept === 'reworded') ?? null;
      const keptBy = (result: EditCv) => tri(result, result.kind === 'invalid' && result.code === 'own-words' ? wording : 'unknown');
      const candidates = choicesFor(held.id);
      held.facts.forEach((line, at) => {
        const address: LineAt = { ...where, line: at, factIds: [...line.factIds] };
        const kept = keptLine(line);
        lines.set(lineKey(address), {
          up: ok({ edit: 'moveLine', at: address, way: 'up' }),
          down: ok({ edit: 'moveLine', at: address, way: 'down' }),
          hide: tri(run({ edit: 'hideLine', at: address }), kept),
          swap: kept ? [] : candidates.filter((choice) => ok({ edit: 'swapLine', at: address, factId: choice.factId })),
          // A line holding its own wording or unknown data is never hidden, so `kept` is set only when Hide isn't offered.
          kept,
        });
      });
      entries.set(entryKey(where), {
        // moveProject refuses a role (roles never move by hand).
        up: ok({ edit: 'moveProject', at: where, way: 'up' }),
        down: ok({ edit: 'moveProject', at: where, way: 'down' }),
        oneLine: entry === 'role' ? keptBy(run({ edit: 'oneLineOnly', at: where })) : false,
        takeOff: keptBy(run({ edit: 'takeOff', at: where })),
        show: off(entry === 'role' ? 'experience' : 'projects') ? [] : showable(held.id),
      });
    });
  walk('role', cv.roles);
  walk('project', cv.projects);

  const projectIds = new Set(cv.projects.map((project) => project.id));

  // The headline: none, or one of the bank's, each only where it changes the CV.
  const headline: HeadlineOffers = {
    current: cv.headline,
    inBank: cv.headline === '' || bank.headlines.includes(cv.headline),
    choices: [...new Set(['', ...bank.headlines])].filter((choice) => ok({ edit: 'setHeadline', headline: choice })),
  };

  const summary = ((): SummaryOffers => {
    if (off('summary')) return { kind: 'off' };
    // As setSummary asks: its own text first, then unknown data.
    if (cv.summary.text !== '') return { kind: 'kept', why: cv.summary.from === SUMMARY_WRITTEN ? 'typed' : 'text' };
    if (holdsUnknown(cv.summary, 'summary')) return { kind: 'kept', why: 'unknown' };
    const usable = usableSummaries(bank);
    const words = summaryWords(cv, bank);
    const current =
      cv.summary.from === SUMMARY_WRITTEN
        ? null
        : { id: cv.summary.from, text: words?.text ?? bank.summaries.find((held) => held.id === cv.summary.from)?.text ?? null, usable: words !== null };
    const choices = [{ id: null, text: '' }, ...usable.map((held) => ({ id: held.id as string | null, text: held.text }))].filter((choice) => ok({ edit: 'setSummary', id: choice.id }));
    return { kind: 'pick', current, choices };
  })();

  const prints = (section: CvSection): boolean => {
    switch (section) {
      // Always drawn: when empty they print their "none" sentence (drawnOrder in cv-view.ts), so never "prints nothing".
      case 'summary':
      case 'skills':
        return true;
      case 'experience':
        return cv.roles.some((role) => bank.roles.some((held) => held.id === role.id));
      case 'projects':
        return cv.projects.some((project) => bank.projects.some((held) => held.id === project.id));
      case 'education':
        return bank.education.length > 0;
      case 'awards':
        return bank.awards.length > 0;
      default:
        return false;
    }
  };
  const sections: SectionRow[] = [
    ...cv.sections.map((section, index): SectionRow => ({
      section,
      index,
      up: ok({ edit: 'moveSection', section, way: 'up' }),
      down: ok({ edit: 'moveSection', section, way: 'down' }),
      hide: ok({ edit: 'hideSection', section }),
      show: false,
      prints: prints(section),
    })),
    ...DEFAULT_SECTIONS.filter((section) => !cv.sections.includes(section) && ok({ edit: 'showSection', section })).map(
      (section): SectionRow => ({ section, index: null, up: false, down: false, hide: false, show: true, prints: false }),
    ),
  ];

  const skills = new Map<string, SkillOffers>();
  cv.skills.forEach((skill, index) => {
    const at: SkillAt = { index, name: skill.name };
    const hide = run({ edit: 'hideSkill', at });
    const held = bank.skills.find((item) => item.name === skill.name);
    skills.set(skillKey(at), {
      up: ok({ edit: 'moveSkill', at, way: 'up' }),
      down: ok({ edit: 'moveSkill', at, way: 'down' }),
      hide: hide.kind === 'ok' ? true : hide.code === 'unknown-fields' ? 'unknown' : false,
      names: held ? [held.name, ...held.aliases].filter((name) => ok({ edit: 'spellSkill', at, shownAs: name })) : [],
    });
  });

  const showFirst = (['experience', 'projects', 'skills'] as const).filter(off);
  return {
    lines,
    entries,
    // putOn refuses a role on the CV already, so it alone decides the list.
    rolesOff: off('experience') ? [] : bank.roles.filter((role) => ok({ edit: 'putOn', roleId: role.id })).map((role) => ({ roleId: role.id, employer: role.employer, title: role.title })),
    projectsOff: off('projects')
      ? []
      : bank.projects
          .filter((project) => !projectIds.has(project.id))
          .map((project) => ({ projectId: project.id, name: project.name, show: showable(project.id) }))
          .filter((project) => project.show.length > 0),
    headline,
    summary,
    sections,
    skills,
    skillsOff: off('skills')
      ? []
      : bank.skills.filter((skill) => ok({ edit: 'showSkill', name: skill.name })).map((skill) => {
          const { facts: usable, notForCv } = skillFacts(skill, bank);
          return { name: skill.name, proof: { facts: usable, notForCv } };
        }),
    showFirst,
  };
}

/** Every way an edit can end without a save. */
export type EditOutcome = CvEditProblem | Exclude<CvSaved['outcome'], 'saved' | 'refused'> | 'refusedBank' | 'refusedFormat';

/** What a saved CV's save that wrote nothing came to, as an EditOutcome. */
export const outcomeOfSave = (result: Exclude<CvSaved, { outcome: 'saved' }>): EditOutcome =>
  result.outcome === 'refused' ? (result.why === 'bank' ? 'refusedBank' : 'refusedFormat') : result.outcome;

const e = strings.applications.savedCv.edit;
const s = strings.applications.savedCv;
const p = strings.applications.proposal;

/**
 * The sentence for every way an edit ends without a save: a total table, tested. `edit` picks the summary's own
 * sentence for `own-words` (a summary is no line).
 */
export function editSentence(outcome: EditOutcome, edit?: CvEdit['edit']): string {
  switch (outcome) {
    case 'moved':
    case 'edge':
    case 'how-i-work':
      return s.changed;
    case 'own-words':
      return edit === 'setSummary' ? e.refused.ownWordsSummary : e.refused.ownWords;
    case 'unknown-fields':
      return e.refused.unknownFields;
    case 'adds-problem':
    case 'refusedBank':
      return e.refused.addsProblem;
    case 'not-in-bank':
      return e.refused.notInBank;
    case 'not-for-cv':
      return e.refused.notForCv;
    case 'on-cv':
      return e.refused.onCv;
    case 'other-entry':
      return e.refused.otherEntry;
    case 'not-usable':
      return e.refused.notUsable;
    case 'empty':
      return e.refused.empty;
    case 'not-a-name':
      return e.refused.notAName;
    case 'stale':
      return s.stale;
    case 'newer':
      return s.newer;
    case 'failed':
      return s.failed;
    case 'refusedFormat':
      return e.refused.format;
  }
}

/**
 * What a Sections row says beside its name, if anything. A listed section that prints nothing says why, by its
 * cause: education and awards print as the bank holds them, so the bank holds none; experience and projects print
 * what this CV holds, so this CV holds nothing the bank can show there (FIX 1 on E2b2's diff).
 */
export function sectionNote(row: Pick<SectionRow, 'section' | 'index' | 'prints'>): string | null {
  if (row.section === 'how-i-work') return e.howIWorkKept;
  if (row.index === null) return e.notOnCv;
  if (row.prints) return null;
  return row.section === 'education' || row.section === 'awards' ? e.printsNothingBank : e.printsNothingCv;
}

/** A section's name as the card shows it. */
export function sectionName(section: CvSection): string {
  if (section === 'summary') return p.summary;
  if (section === 'how-i-work') return e.howIWork;
  return p.sections[section];
}

/**
 * What the card says after a saved edit. When the edit put a section on the CV that wasn't there (only its own
 * Show, or a first item into a section that held nothing), it says so.
 */
export function doneSentence(edit: CvEdit, before: Pick<CvVersion, 'sections'>, after: Pick<CvVersion, 'sections'>): string {
  const back = after.sections.filter((section) => !before.sections.includes(section)).map((section) => e.sectionBack(sectionName(section)));
  switch (edit.edit) {
    case 'showSection':
      return e.sectionBack(sectionName(edit.section));
    case 'hideSection':
      return e.sectionHidden(sectionName(edit.section));
    case 'spellSkill':
      return e.skillSpelled(edit.shownAs);
    default:
      return [e.done[edit.edit], ...back].join(' ');
  }
}
