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

import { emptyBank, type Bank } from '@/core/bank';
import { resolveEvidence, type Brief } from '@/core/brief';
import { cvProblems, lineWords, summaryWords, type CvLine, type CvVersion, type LineWords } from '@/core/cv';
import type { PickWhy } from '@/core/cv-propose';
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
}

export interface DrawnProject {
  /** Its place, for the list: never shown. */
  key: string;
  name: string;
  lines: DrawnLine[];
}

/** A CV as the Proposed CV card and the Saved CV card both draw it. */
export interface DrawnCv {
  headline: string;
  summary: string | null;
  /** The summary is the file's own text, marked there as the user's. */
  summaryOwn: boolean;
  roles: DrawnRole[];
  projects: DrawnProject[];
  projectsFirst: boolean;
  skills: { name: string; shownAs: string }[];
  education: number;
  awards: number;
  /** No line has a link: lines then carry no "linked to no requirement" note. */
  noLinks: boolean;
}

/** A proposal, as the shared drawing takes it. Every line of a proposal is the bank's own wording. */
export function drawnProposal(view: ProposalView): DrawnCv {
  const lines = (held: ProposalView['roles'][number]['lines']): DrawnLine[] =>
    held.map((line) => ({ key: line.factId, text: line.text, words: 'master', why: line.why, links: line.links }));
  return {
    headline: view.headline,
    summary: view.summary,
    summaryOwn: false,
    roles: view.roles.map(({ id, ...role }) => ({ ...role, key: id, lines: lines(role.lines) })),
    projects: view.projects.map(({ id, ...project }) => ({ ...project, key: id, lines: lines(project.lines) })),
    projectsFirst: view.projectsFirst,
    skills: view.skills,
    education: view.education,
    awards: view.awards,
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

export interface VersionView {
  cv: DrawnCv;
  /** The version's own time: when the bank was read to make it (`bankVersionAt`). Not when it was saved here. */
  madeAt: string;
  /**
   * How many things cvProblems finds against the bank as it is now. Above zero: check first. Zero says nothing
   * about the version: a reword's words are checked by nothing here.
   */
  problems: number;
  counts: {
    lines: number;
    rolesFull: number;
    roles: number;
    projects: number;
    skills: number;
    /** Lines with at least one link the user has not judged. */
    undecided: number;
    /** Lines that can't be shown: no words to print, or a fact the bank no longer holds or keeps off CVs. */
    cantShow: number;
    /** Roles and projects the version names that the bank no longer holds, with every line under them. */
    gone: number;
    /** Lines shown whose words are a reword: not checked. */
    rewords: number;
  };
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
  const drawn = (parent: string, lines: readonly CvLine[]): DrawnLine[] =>
    lines.flatMap((line, at): DrawnLine[] => {
      const words = lineWords(line, held);
      if (!words) {
        cantShow += 1;
        return [];
      }
      return [{ key: `${parent}/${at}`, text: words.text, words: words.kind, links: linksOf(line.factIds) }];
    });

  const bankRoles = new Map(held.roles.map((role) => [role.id, role]));
  const roles = cv.roles.flatMap((entry, at): DrawnRole[] => {
    const role = bankRoles.get(entry.id);
    if (!role) {
      gone += 1;
      return [];
    }
    return [{ key: `${at}/${role.id}`, employer: role.employer, title: role.title, start: role.start, end: role.end, mode: entry.mode, lines: drawn(`r${at}`, entry.facts) }];
  });
  const bankProjects = new Map(held.projects.map((project) => [project.id, project]));
  const projects = cv.projects.flatMap((entry, at): DrawnProject[] => {
    const project = bankProjects.get(entry.id);
    if (!project) {
      gone += 1;
      return [];
    }
    return [{ key: `${at}/${project.id}`, name: project.name, lines: drawn(`p${at}`, entry.facts) }];
  });

  const lines = [...roles, ...projects].flatMap((entry) => entry.lines);
  const summary = summaryWords(cv, held);
  const at = (section: 'experience' | 'projects') => cv.sections.indexOf(section);
  return {
    cv: {
      headline: cv.headline,
      summary: summary && summary.text.trim() ? summary.text : null,
      summaryOwn: summary?.kind === 'written' && summary.text.trim() !== '',
      roles,
      projects,
      projectsFirst: at('projects') !== -1 && at('experience') !== -1 && at('projects') < at('experience'),
      skills: cv.skills.map((skill) => ({ name: skill.name, shownAs: skill.shownAs })),
      // Education and awards print as the bank holds them, when the version has the section.
      education: cv.sections.includes('education') ? held.education.length : 0,
      awards: cv.sections.includes('awards') ? held.awards.length : 0,
      noLinks: lines.every((line) => line.links.length === 0),
    },
    madeAt: cv.bankVersionAt,
    problems: cvProblems(cv, held).length,
    counts: {
      lines: lines.length,
      rolesFull: roles.filter((role) => role.mode === 'full').length,
      roles: roles.length,
      projects: projects.length,
      skills: cv.skills.length,
      undecided: lines.filter((line) => line.links.some((link) => link.mark === null)).length,
      cantShow,
      gone,
      rewords: lines.filter((line) => line.words === 'reword').length,
    },
  };
}
