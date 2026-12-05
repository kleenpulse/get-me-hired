// What the "Proposed CV" card draws (FR-14.2 to FR-14.5, FR-14.11): the version
// the app would propose for a job (core/cv-propose.ts), read against the bank
// and the evidence as they are now, as plain values for the screen.
//
// Read only. Nothing here is stored or sent, and the version object itself
// never leaves this module: it is built with a stand-in time and template that
// mean nothing, so no caller may keep it or write it.
//
// The page budget is not measured (there is no template), so every pick is
// taken: the card shows all the app would take, not what fits a page.
//
// A mark is the user's mark on a REQUIREMENT, with all its facts. It is not a
// mark on the fact a line shows. A line carries one link per requirement it is
// linked to, each with that requirement's own mark as the Evidence card shows
// it (resolveEvidence), so a link the user has not judged is never given as
// backed or partly, whatever the line's other links say.

import type { Bank } from '@/core/bank';
import { resolveEvidence, type Brief, type RequirementKind } from '@/core/brief';
import { lineWords, summaryWords, type CvLine, type CvSection } from '@/core/cv';
import { proposeVersion, type Mark, type PickWhy } from '@/core/cv-propose';

export interface LinkView {
  requirementId: string;
  kind: RequirementKind;
  label: string;
  /** The user's mark on the requirement: "backed", "partly", or null while not decided. */
  mark: Mark;
}

export interface LineView {
  factId: string;
  /** The fact's master wording, as the bank holds it. */
  text: string;
  /** Which step of §9.7 took the fact. */
  why: PickWhy;
  /** One per open requirement the fact is linked to, in the brief's order. */
  links: LinkView[];
}

export interface RoleView {
  id: string;
  employer: string;
  title: string;
  start: string;
  end: string;
  /** `line`: no fact was picked, so the role is employer, title and dates only. */
  mode: 'full' | 'line';
  lines: LineView[];
}

export interface ProjectView {
  id: string;
  name: string;
  lines: LineView[];
}

export interface ProposalView {
  /** One of the bank's headlines, or '' when it has none. */
  headline: string;
  /** The bank's words for the first summary it may put on a CV, or null. */
  summary: string | null;
  /** Roles newest first, every role of the bank. */
  roles: RoleView[];
  /** Only projects with a line. */
  projects: ProjectView[];
  /** Projects stand above experience: their lines are linked to more musts. */
  projectsFirst: boolean;
  /** The sections the proposal lists, in its order: only those with something in them. */
  sections: CvSection[];
  /** `shownAs` is the job's spelling where the post uses another name of the skill. */
  skills: { name: string; shownAs: string }[];
  /** The bank's skills with no fact a CV may use: never proposed. */
  skillsLeftOut: string[];
  education: number;
  awards: number;
  /** No fact is linked to any requirement: the whole bank is shown. */
  master: boolean;
  /** Requirements under review: they pick nothing. */
  toCheck: number;
  counts: {
    lines: number;
    rolesFull: number;
    roles: number;
    projects: number;
    skills: number;
    /** Lines with at least one link the user has not judged. */
    undecided: number;
    /** Lines that can't be shown (no words to print). Said on the card, never dropped quietly. */
    cantShow: number;
  };
}

export interface ProposalViewInput {
  bank: Bank | null | undefined;
  brief: Pick<Brief, 'requirements' | 'evidence'> | undefined;
  /** The post's text. */
  post: string;
  /** The job's title: the application row's role. */
  title: string;
}

/** The stand-in for the version's time and template: the version is never kept, so they mean nothing. */
const NOT_KEPT = 'not kept';

/** Null when there is no bank, or it has no fact a CV may use: there is nothing to propose. */
export function proposalView({ bank, brief, post, title }: ProposalViewInput): ProposalView | null {
  if (!bank || !bank.facts.some((fact) => !fact.flags.notForCv)) return null;
  const { version, picks, skillsLeftOut } = proposeVersion({ bank, brief, post, title, at: NOT_KEPT, template: NOT_KEPT, pageBudget: 1, touch: 'choose-order' });

  const requirements = new Map((brief?.requirements ?? []).map((requirement) => [requirement.id, requirement]));
  const marks = new Map<string, Mark>(
    (brief ? resolveEvidence(brief, bank).evidence : []).map((entry) => [entry.requirementId, entry.strength === 'backed' || entry.strength === 'partly' ? entry.strength : null]),
  );
  const whys = new Map(picks.map((pick) => [pick.factId, pick.why]));

  let cantShow = 0;
  const lineView = (line: CvLine): LineView[] => {
    const words = lineWords(line, bank);
    const factId = line.factIds[0];
    const why = factId === undefined ? undefined : whys.get(factId);
    if (!words || factId === undefined || why === undefined) {
      cantShow += 1;
      return [];
    }
    const links = line.backs.flatMap((requirementId): LinkView[] => {
      const requirement = requirements.get(requirementId);
      // A link with no mark in the evidence in force is not decided: never backed by default.
      return requirement ? [{ requirementId, kind: requirement.kind, label: requirement.label, mark: marks.get(requirementId) ?? null }] : [];
    });
    return [{ factId, text: words.text, why, links }];
  };

  const bankRoles = new Map(bank.roles.map((role) => [role.id, role]));
  const roles = version.roles.flatMap((held): RoleView[] => {
    const role = bankRoles.get(held.id);
    if (!role) return [];
    return [{ id: role.id, employer: role.employer, title: role.title, start: role.start, end: role.end, mode: held.mode, lines: held.facts.flatMap(lineView) }];
  });
  const bankProjects = new Map(bank.projects.map((project) => [project.id, project]));
  const projects = version.projects.flatMap((held): ProjectView[] => {
    const project = bankProjects.get(held.id);
    return project ? [{ id: project.id, name: project.name, lines: held.facts.flatMap(lineView) }] : [];
  });

  const lines = [...roles, ...projects].flatMap((entry) => entry.lines);
  const summary = summaryWords(version, bank);
  const at = (section: 'experience' | 'projects') => version.sections.indexOf(section);
  return {
    headline: version.headline,
    summary: summary && summary.text.trim() ? summary.text : null,
    roles,
    projects,
    projectsFirst: at('projects') !== -1 && at('experience') !== -1 && at('projects') < at('experience'),
    sections: [...version.sections],
    skills: version.skills.map((skill) => ({ name: skill.name, shownAs: skill.shownAs })),
    skillsLeftOut: [...skillsLeftOut],
    education: bank.education.length,
    awards: bank.awards.length,
    master: picks.every((pick) => pick.backs.length === 0),
    toCheck: (brief?.requirements ?? []).filter((requirement) => requirement.needsReview).length,
    counts: {
      lines: lines.length,
      rolesFull: roles.filter((role) => role.mode === 'full').length,
      roles: roles.length,
      projects: projects.length,
      skills: version.skills.length,
      undecided: lines.filter((line) => line.links.some((link) => link.mark === null)).length,
      cantShow,
    },
  };
}
