// What a card draws of a CV version (FR-14.1, FRD D24): the version read
// against the bank and the evidence as they are NOW, as plain values.
//
// A version holds ids and choices, never copies of facts. So what it prints,
// and whether it still fits, depends on the bank in force:
// - A line's words are read from the bank now (lineWords).
// - A line's links are read from the evidence in force (resolveEvidence),
//   never from the version's own `backs`: those record the evidence when the
//   line was chosen (§11.8). A link the user has not judged is "not decided".
// - `problems` is cvProblems against the bank now, asked every time a view is
//   built. Nothing stored says a version is sound, and no count here does
//   either: zero problems is no word at all, never "fits" or "checked".
// - A reword's words are checked by nothing (the truth guard, FRD §6.15, is
//   not built), so a reword is given as a reword for the card to say so.
// - What can't be shown is counted and said, never dropped quietly: a line
//   whose fact the bank no longer holds, a role or project that is gone.
//
// The card draws the sections the version lists, in its order (drawnOrder). A
// section is one of three things:
// - listed: drawn at its place in `sections`;
// - not listed and holding something: not drawn, and named with its count
//   (`offCv`), so nothing a Replace takes is unseen (D24);
// - not listed and holding nothing: an empty summary or skills section keeps
//   its "none" sentence at its default place, as both cards drew it before
//   versions could hide a section; the others draw nothing.

import { emptyBank, type Bank } from '@/core/bank';
import { resolveEvidence, type Brief } from '@/core/brief';
import { cvProblems, lineWords, summaryWords, type CvLine, type CvSection, type CvVersion, type LineWords } from '@/core/cv';
import { changeCount, DEFAULT_SECTIONS, holdsContent, withSection, type EntryAt, type LineAt, type SkillAt } from '@/core/cv-edit';
import type { PickWhy } from '@/core/cv-propose';
import { skillFacts } from '@/core/skills-gap';
import type { LinkView, ProposalView } from './proposal-view';

type BriefPart = Pick<Brief, 'requirements' | 'evidence'>;

/** One line as a card draws it. */
export interface DrawnLine {
  /** Its place, for the list: never shown. */
  key: string;
  text: string;
  /** Whose words: the bank's (`master`), a `reword` (not checked), or marked in the file as the user's (`user`). */
  words: LineWords['kind'];
  /** A proposal only: which step of §9.7 took the fact. */
  why?: PickWhy;
  links: LinkView[];
  /** A saved CV only: where the line stands in the version, for an edit (by its place there, never on screen). */
  at?: LineAt;
}

export interface DrawnRole {
  /** Its place, for the list: never shown. */
  key: string;
  employer: string;
  title: string;
  start: string;
  end: string;
  mode: 'full' | 'line';
  lines: DrawnLine[];
  /** A saved CV only: where the role stands in the version. */
  at?: EntryAt;
  /**
   * A saved CV only: lines a role shown as one line still holds (only a file gives one). None is drawn or counted
   * as drawn: the page prints the one line.
   */
  held?: number;
}

export interface DrawnProject {
  /** Its place, for the list: never shown. */
  key: string;
  name: string;
  lines: DrawnLine[];
  /** A saved CV only: where the project stands in the version. */
  at?: EntryAt;
}

export interface DrawnSkill {
  name: string;
  shownAs: string;
  /**
   * What the bank holds for the skill (skillFacts): the facts a CV may use, and those marked "not for CVs". Given
   * on a saved CV only: a proposal never holds a skill with no fact a CV may use. None when the bank no longer
   * holds the skill (a problem the card counts).
   */
  proof?: { facts: number; notForCv: number };
  /** A saved CV only: where the skill stands in the version, for an edit (by its place there, never on screen). */
  at?: SkillAt;
}

/**
 * One section as a card draws it, in the version's order. A summary or skills section is always drawn, with its
 * "none" sentence when empty. `fixed` is education or awards, or both when the version lists them next to each
 * other: printed as the bank holds them.
 */
export type DrawnSection = { kind: 'summary' | 'experience' | 'projects' | 'skills' } | { kind: 'fixed'; education: number; awards: number };

/** A CV as the Proposed CV card and the Saved CV card both draw it. */
export interface DrawnCv {
  headline: string;
  summary: string | null;
  /** The summary is the file's own text, marked there as the user's. */
  summaryOwn: boolean;
  roles: DrawnRole[];
  projects: DrawnProject[];
  /** Projects are drawn above experience: the card says so, with its own reason. */
  projectsFirst: boolean;
  skills: DrawnSkill[];
  order: DrawnSection[];
  /** No line has a link: lines then carry no "linked to no requirement" note. */
  noLinks: boolean;
}

/** What each section holds, as a card can draw it. */
export interface Holds {
  summary: boolean;
  experience: boolean;
  projects: boolean;
  skills: boolean;
  education: number;
  awards: number;
}

/**
 * The sections a card draws, in the version's order. "How I work" is never drawn: the bank has no words for it
 * (§11.8). An experience or projects section with nothing in it draws nothing, and education or awards only when
 * the bank holds an entry. When the version lists education and awards next to each other they are one sentence,
 * as the Proposed CV card always drew them.
 */
export function drawnOrder(sections: readonly CvSection[], holds: Holds): DrawnSection[] {
  let listed: CvSection[] = sections.filter((section) => section !== 'how-i-work');
  for (const section of ['summary', 'skills'] as const) if (!listed.includes(section) && !holds[section]) listed = withSection(listed, section);
  const out: DrawnSection[] = [];
  listed.forEach((section, at) => {
    if (section === 'education' || section === 'awards') {
      const count = holds[section];
      if (count === 0) return;
      const last = out.at(-1);
      const other = section === 'education' ? 'awards' : 'education';
      if (last?.kind === 'fixed' && listed[at - 1] === other) last[section] = count;
      else out.push({ kind: 'fixed', education: section === 'education' ? count : 0, awards: section === 'awards' ? count : 0 });
      return;
    }
    if (section === 'how-i-work' || ((section === 'experience' || section === 'projects') && !holds[section])) return;
    out.push({ kind: section });
  });
  return out;
}

const projectsAbove = (order: readonly DrawnSection[]) => {
  const at = (kind: 'experience' | 'projects') => order.findIndex((section) => section.kind === kind);
  return at('projects') !== -1 && at('experience') !== -1 && at('projects') < at('experience');
};

/** A proposal, as the shared drawing takes it. Every line of a proposal is the bank's own wording. */
export function drawnProposal(view: ProposalView): DrawnCv {
  const lines = (held: ProposalView['roles'][number]['lines']): DrawnLine[] =>
    held.map((line) => ({ key: line.factId, text: line.text, words: 'master', why: line.why, links: line.links }));
  const order = drawnOrder(view.sections, {
    summary: view.summary !== null,
    experience: view.roles.length > 0,
    projects: view.projects.length > 0,
    skills: view.skills.length > 0,
    education: view.education,
    awards: view.awards,
  });
  return {
    headline: view.headline,
    summary: view.summary,
    summaryOwn: false,
    roles: view.roles.map(({ id, ...role }) => ({ ...role, key: id, lines: lines(role.lines) })),
    projects: view.projects.map(({ id, ...project }) => ({ ...project, key: id, lines: lines(project.lines) })),
    projectsFirst: view.projectsFirst,
    skills: view.skills,
    order,
    noLinks: view.master,
  };
}

/**
 * The links of a line's facts in the evidence in force: one per open requirement that one of the facts is linked
 * to, in the brief's order, each with the user's mark on that requirement (a mark is on a requirement with all
 * its facts, never on the fact). resolveEvidence has already left out a requirement under review and every link
 * the bank doesn't back.
 */
export function linksInForce(brief: BriefPart | undefined, bank: Pick<Bank, 'facts'>): (factIds: readonly string[]) => LinkView[] {
  if (!brief) return () => [];
  const entries = new Map(resolveEvidence(brief, bank).evidence.map((entry) => [entry.requirementId, entry]));
  const held = brief.requirements.flatMap((requirement) => {
    const entry = entries.get(requirement.id);
    return entry ? [{ requirement, entry }] : [];
  });
  return (factIds) =>
    held.flatMap(({ requirement, entry }): LinkView[] =>
      entry.factIds.some((id) => factIds.includes(id))
        ? [{ requirementId: requirement.id, kind: requirement.kind, label: requirement.label, mark: entry.strength === 'backed' || entry.strength === 'partly' ? entry.strength : null }]
        : [],
    );
}

/** A section the version doesn't list that holds something: not drawn, and named with its count. */
export interface OffCv {
  section: Exclude<CvSection, 'how-i-work'>;
  /**
   * Experience and projects: the lines that would print (a role in one line, or a role or project with no line
   * that can be shown, is its own one line). Skills: the skills. Education and awards: the bank's entries. Summary: 1.
   */
  count: number;
}

/**
 * How far the version is from the master CV (FR-14.10), as the card says it. E1's changeCount, with its `shown`
 * split by the sections the version lists. `onPage + inOffSections + inText + leftOut = masterLines`.
 */
export interface DrawnChanges {
  masterLines: number;
  /** Master lines shown in a section the version lists. */
  onPage: number;
  /** Master lines shown in a section the version doesn't list: no page prints them. */
  inOffSections: number;
  /** Master facts held only by a reworded or typed line. */
  inText: number;
  /** Master facts on no line. */
  leftOut: number;
  /** Lines moved inside their own role or project. */
  moved: number;
}

export interface VersionView {
  cv: DrawnCv;
  /** The version's own time: when the bank was read to make it (`bankVersionAt`). Not when it was saved here. */
  madeAt: string;
  /**
   * How many things cvProblems finds against the bank as it is now. Above zero: check first. Zero says nothing
   * about the version: a reword's words are checked by nothing here.
   */
  problems: number;
  /** Counts of what is drawn, and of what can't be shown wherever it is. */
  counts: {
    lines: number;
    rolesFull: number;
    roles: number;
    projects: number;
    skills: number;
    /** Lines with at least one link the user has not judged. */
    undecided: number;
    /** Lines that can't be shown, in any section: no words to print, or a fact the bank no longer holds or keeps off CVs. */
    cantShow: number;
    /** Roles and projects the version names that the bank no longer holds, with every line under them, in any section. */
    gone: number;
    /** Lines shown whose words are a reword: not checked. */
    rewords: number;
  };
  /** The sections not listed that hold something, in DEFAULT_SECTIONS' order. */
  offCv: OffCv[];
  changes: DrawnChanges;
  /**
   * Every line that can't be shown, where it stands, and why (counted in `counts.cantShow`): its fact is `gone`
   * from the bank or kept off CVs (`not-for-cv`), it holds its own words (`own-words`: typed with no text, or a
   * reword over a fact that can't be shown), or it holds no fact or several with no text (`shape`).
   */
  heldBack: { at: LineAt; why: 'gone' | 'not-for-cv' | 'own-words' | 'shape' }[];
  /** The roles and projects the version names that the bank no longer holds (counted in `counts.gone`). */
  goneEntries: { at: EntryAt }[];
}

/**
 * A version as a card draws it, against the bank and the evidence in force. With no bank, it is read against an
 * empty one: nothing can be shown, and nothing throws. Neither the version, the bank nor the brief is changed.
 */
export function versionView(cv: CvVersion, bank: Bank | null | undefined, brief: BriefPart | undefined): VersionView {
  const held = bank ?? emptyBank();
  const linksOf = linksInForce(brief, held);
  let cantShow = 0;
  let gone = 0;
  const heldBack: VersionView['heldBack'] = [];
  const goneEntries: VersionView['goneEntries'] = [];
  const facts = new Map(held.facts.map((fact) => [fact.id, fact]));
  /** Why a line lineWords can't draw is held back. */
  const whyHeld = (line: CvLine): VersionView['heldBack'][number]['why'] => {
    if (line.writtenByUser === true || line.text !== undefined) return 'own-words';
    if (line.factIds.length !== 1) return 'shape';
    return facts.get(line.factIds[0] ?? '') ? 'not-for-cv' : 'gone';
  };
  const drawn = (parent: string, entry: EntryAt, lines: readonly CvLine[]): DrawnLine[] =>
    lines.flatMap((line, at): DrawnLine[] => {
      const where: LineAt = { ...entry, line: at, factIds: [...line.factIds] };
      const words = lineWords(line, held);
      if (!words) {
        cantShow += 1;
        heldBack.push({ at: where, why: whyHeld(line) });
        return [];
      }
      return [{ key: `${parent}/${at}`, text: words.text, words: words.kind, links: linksOf(line.factIds), at: where }];
    });

  const bankRoles = new Map(held.roles.map((role) => [role.id, role]));
  const roles = cv.roles.flatMap((entry, at): DrawnRole[] => {
    const role = bankRoles.get(entry.id);
    const where: EntryAt = { entry: 'role', index: at, id: entry.id };
    if (!role) {
      gone += 1;
      goneEntries.push({ at: where });
      return [];
    }
    // A role shown as one line prints none of the lines it holds: they are neither drawn nor held back.
    const oneLine = entry.mode === 'line';
    const lines = oneLine ? [] : drawn(`r${at}`, where, entry.facts);
    return [
      { key: `${at}/${role.id}`, employer: role.employer, title: role.title, start: role.start, end: role.end, mode: entry.mode, lines, at: where, ...(oneLine ? { held: entry.facts.length } : {}) },
    ];
  });
  const bankProjects = new Map(held.projects.map((project) => [project.id, project]));
  const projects = cv.projects.flatMap((entry, at): DrawnProject[] => {
    const project = bankProjects.get(entry.id);
    const where: EntryAt = { entry: 'project', index: at, id: entry.id };
    if (!project) {
      gone += 1;
      goneEntries.push({ at: where });
      return [];
    }
    return [{ key: `${at}/${project.id}`, name: project.name, lines: drawn(`p${at}`, where, entry.facts), at: where }];
  });

  const bankSkills = new Map(held.skills.map((skill) => [skill.name, skill]));
  const skills = cv.skills.map((skill, index): DrawnSkill => {
    const at: SkillAt = { index, name: skill.name };
    const inBank = bankSkills.get(skill.name);
    if (!inBank) return { name: skill.name, shownAs: skill.shownAs, at };
    const { facts, notForCv } = skillFacts(inBank, held);
    return { name: skill.name, shownAs: skill.shownAs, proof: { facts, notForCv }, at };
  });

  const summary = summaryWords(cv, held);
  const holds: Holds = {
    summary: holdsContent(cv, held, 'summary'),
    experience: roles.length > 0,
    projects: projects.length > 0,
    skills: skills.length > 0,
    education: held.education.length,
    awards: held.awards.length,
  };
  const listed = (section: CvSection) => cv.sections.includes(section);
  const order = drawnOrder(cv.sections, holds);
  const drawnRoles = listed('experience') ? roles : [];
  const drawnProjects = listed('projects') ? projects : [];
  const drawnSkills = listed('skills') ? skills : [];
  const drawnSummary = listed('summary') && summary && summary.text.trim() ? summary : null;

  const printed = (entry: DrawnRole | DrawnProject) => ('mode' in entry && entry.mode === 'line' ? 1 : Math.max(1, entry.lines.length));
  const offCount: Record<OffCv['section'], number> = {
    summary: holds.summary ? 1 : 0,
    experience: roles.reduce((sum, role) => sum + printed(role), 0),
    projects: projects.reduce((sum, project) => sum + printed(project), 0),
    skills: skills.length,
    education: holds.education,
    awards: holds.awards,
  };
  const offCv = (DEFAULT_SECTIONS as readonly CvSection[]).flatMap((section): OffCv[] => {
    if (section === 'how-i-work' || listed(section)) return [];
    const count = offCount[section];
    return count > 0 ? [{ section, count }] : [];
  });

  const count = changeCount(cv, held);
  const onPage = (listed('experience') ? count.shownIn.experience : 0) + (listed('projects') ? count.shownIn.projects : 0);

  const lines = [...drawnRoles, ...drawnProjects].flatMap((entry) => entry.lines);
  return {
    cv: {
      headline: cv.headline,
      summary: drawnSummary ? drawnSummary.text : null,
      summaryOwn: drawnSummary?.kind === 'written',
      roles: drawnRoles,
      projects: drawnProjects,
      projectsFirst: projectsAbove(order),
      skills: drawnSkills,
      order,
      noLinks: lines.every((line) => line.links.length === 0),
    },
    madeAt: cv.bankVersionAt,
    problems: cvProblems(cv, held).length,
    counts: {
      lines: lines.length,
      rolesFull: drawnRoles.filter((role) => role.mode === 'full').length,
      roles: drawnRoles.length,
      projects: drawnProjects.length,
      skills: drawnSkills.length,
      undecided: lines.filter((line) => line.links.some((link) => link.mark === null)).length,
      cantShow,
      gone,
      rewords: lines.filter((line) => line.words === 'reword').length,
    },
    offCv,
    heldBack,
    goneEntries,
    changes: { masterLines: count.masterLines, onPage, inOffSections: count.shown - onPage, inText: count.inText, leftOut: count.hidden, moved: count.moved },
  };
}
