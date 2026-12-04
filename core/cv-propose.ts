// The CV version the app proposes for a job, with no provider (FRD §6.14:
// FR-14.2 to FR-14.5 and FR-14.11; §9.7). The app proposes from the evidence
// map and the user adjusts by hand. Nothing here writes a word: every line is
// one fact, printed in its master wording (AC-14.6), and the headline, the
// summary and the skills are the bank's own.
//
// The evidence is the map as the Evidence card shows it (resolveEvidence): the
// links the user made or accepted, read against the bank now. No link is added
// here by a skill match. A requirement under review, and a gap, give nothing.
//
// rankFacts gives every fact the proposal would take as ONE list, in the order
// §9.7 takes them. The page budget is not measured here: the template and the
// PDF engine are not built, so no code can say what fits. proposeVersion
// builds a version from the first `take` picks of the list. The template step,
// later, finds the largest `take` that fits the budget, and the cut list of
// FR-14.8 ("weakest evidence first") is the rest of the list read from its
// end. Until then a caller can only take all of it.
//
// Stated limits (FRD D24):
// - A strength is the user's mark on a requirement, not on a fact, so it can't
//   tell one requirement's facts apart. It orders the requirements.
// - A link the user has not judged (strength not decided) is taken too. A pick
//   carries the mark of the requirement it was taken for, so a screen can show
//   an undecided one as undecided, never as backed. `backs` in cv.json holds
//   no marks: a screen reads the evidence in force.
// - "Projects above experience" counts the musts a section's shown lines are
//   linked to, so a must the user has not judged counts like a backed one.
// - For how many musts no fact stands, a screen uses `coverage` (brief.ts): a
//   must with a linked fact always has a fact in the list.
// - skillsIn ignores case, so a short skill name that is also a word ("Go")
//   can match an ordinary word in a quote or the post.
// - The headline is picked by shared whole words, and small words ("and",
//   "of") count like any other.

import type { Bank, Fact } from './bank';
import { usableSummaries } from './bank-edit';
import { resolveEvidence, skillsIn, type Brief, type Requirement, type RequirementKind } from './brief';
import { endKey, rolesNewestFirst, SUMMARY_WRITTEN, type CvLine, type CvSection, type CvVersion, type Touch } from './cv';
import { holdsPhrase, plainText } from './profile-draft';
import { skillFacts } from './skills-gap';

/** Which step of §9.7 took a fact. */
export type PickWhy = 'always' | 'must' | 'nice' | 'linked' | 'fill';

/** The user's mark on a requirement that has a fact linked: "backed", "partly", or null while not decided. */
export type Mark = 'backed' | 'partly' | null;

export interface FactPick {
  factId: string;
  why: PickWhy;
  /** On `linked` only: the kind of the fact's best requirement. */
  kind?: RequirementKind;
  /**
   * On `must`, `nice` and `linked`: the user's mark on the requirement the fact was taken for. null: the user
   * linked the fact and has not judged it, so no screen may show the line as backing anything yet.
   */
  strength?: Mark;
  /** The ids of every open requirement the fact is linked to, in the brief's order. */
  backs: string[];
}

type BriefPart = Pick<Brief, 'requirements' | 'evidence'>;

interface Link {
  requirement: Requirement;
  /** The requirement's place in the brief. */
  at: number;
  mark: Mark;
  factIds: string[];
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const KIND_RANK: Record<RequirementKind, number> = { must: 0, nice: 1, duty: 2 };
const MARKS: readonly Mark[] = ['backed', 'partly', null];
const markRank = (mark: Mark) => MARKS.indexOf(mark);
/** A project's date read by its shape: a year, a month or a day. Any other value gives no date. */
const PROJECT_DATE = /^(\d{4})(?:-(0[1-9]|1[0-2])(?:-\d{2})?)?$/;

/** The open requirements the evidence map holds, in the brief's order, each with its usable facts and the user's mark. */
function linksOf(brief: BriefPart | undefined, bank: Pick<Bank, 'facts'>): Link[] {
  if (!brief) return [];
  const entries = new Map(resolveEvidence(brief, bank).evidence.map((entry) => [entry.requirementId, entry]));
  const links: Link[] = [];
  brief.requirements.forEach((requirement, at) => {
    // resolveEvidence has already left out a requirement under review and every link the bank doesn't back.
    const entry = entries.get(requirement.id);
    if (!entry) return;
    links.push({ requirement, at, mark: entry.strength === 'backed' || entry.strength === 'partly' ? entry.strength : null, factIds: entry.factIds });
  });
  return links;
}

/**
 * Every fact the proposal would take, in the order §9.7 takes them. No fact is in it twice, and none marked "not
 * for CVs" is in it at all.
 *
 * 1. `always`: facts marked "always show", in the bank's order.
 * 2. `must`: for each must, its strongest linked fact. Musts the user marked backed come first, then partly, then
 *    not decided, and inside each group the brief's order. One fact can back several: a must whose strongest fact
 *    is already taken adds none here.
 * 3. `nice`: the same for each nice-to-have.
 * 4. `linked`: every other linked fact, a role's or a project's, by its best requirement: a must before a
 *    nice-to-have before a duty, then by mark, then the brief's order.
 * 5. `fill`: facts linked to nothing, round by round, the next one (by `order`) of each role that has a fact from
 *    steps 1 to 4, newest role first. A role nothing links to gets no fill, and stays one line (FR-14.2).
 *
 * The strongest fact for a requirement is the one linked to the most musts, then to the most requirements
 * (FR-14.2). Ties, here and in step 4: the newer role (a project is dated by its `date` when that reads as a date,
 * else it is the oldest), then a fact with a number, then the bank's order.
 *
 * With no fact linked to any requirement there is nothing to choose by, and step 5 fills every role and then
 * every project: the master CV.
 */
export function rankFacts(bank: Pick<Bank, 'facts' | 'roles' | 'projects'>, brief: BriefPart | undefined): FactPick[] {
  const usable = bank.facts.filter((fact) => !fact.flags.notForCv);
  const facts = new Map(usable.map((fact) => [fact.id, fact]));
  const place = new Map(usable.map((fact, at) => [fact.id, at]));
  const links = linksOf(brief, bank);
  const linksOfFact = new Map<string, Link[]>();
  for (const link of links)
    for (const id of link.factIds) {
      const held = linksOfFact.get(id);
      if (held) held.push(link);
      else linksOfFact.set(id, [link]);
    }
  const musts = (fact: Fact) => (linksOfFact.get(fact.id) ?? []).filter((link) => link.requirement.kind === 'must').length;
  const all = (fact: Fact) => (linksOfFact.get(fact.id) ?? []).length;

  const ages = new Map<string, { end: string; start: string }>();
  for (const role of bank.roles) ages.set(role.id, { end: endKey(role), start: role.start });
  for (const project of bank.projects) {
    const date = PROJECT_DATE.exec(project.date ?? '');
    const month = date ? `${date[1]}-${date[2] ?? '00'}` : '0000-00';
    ages.set(project.id, { end: month, start: month });
  }
  const age = (fact: Fact) => ages.get(fact.parent) ?? { end: '0000-00', start: '0000-00' };
  /** §9.7's ties: the newer role, then a fact with a number, then the bank's order. */
  const ties = (a: Fact, b: Fact) =>
    compare(age(b).end, age(a).end) ||
    compare(age(b).start, age(a).start) ||
    Number(b.numbers.length > 0) - Number(a.numbers.length > 0) ||
    (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0);
  const strongestFirst = (a: Fact, b: Fact) => musts(b) - musts(a) || all(b) - all(a) || ties(a, b);

  const picks: FactPick[] = [];
  const taken = new Set<string>();
  const take = (fact: Fact, pick: Omit<FactPick, 'factId' | 'backs'>) => {
    taken.add(fact.id);
    picks.push({ factId: fact.id, ...pick, backs: (linksOfFact.get(fact.id) ?? []).map((link) => link.requirement.id) });
  };

  for (const fact of usable) if (fact.flags.alwaysShow) take(fact, { why: 'always' });

  for (const kind of ['must', 'nice'] as const)
    for (const mark of MARKS)
      for (const link of links) {
        if (link.requirement.kind !== kind || link.mark !== mark) continue;
        const [strongest] = link.factIds.flatMap((id) => facts.get(id) ?? []).sort(strongestFirst);
        if (strongest && !taken.has(strongest.id)) take(strongest, { why: kind, strength: mark });
      }

  const linkOrder = (a: Link, b: Link) => KIND_RANK[a.requirement.kind] - KIND_RANK[b.requirement.kind] || markRank(a.mark) - markRank(b.mark) || a.at - b.at;
  const others = usable.flatMap((fact) => {
    const [best] = [...(linksOfFact.get(fact.id) ?? [])].sort(linkOrder);
    return best && !taken.has(fact.id) ? [{ fact, best }] : [];
  });
  others.sort((a, b) => linkOrder(a.best, b.best) || strongestFirst(a.fact, b.fact));
  for (const { fact, best } of others) take(fact, { why: 'linked', kind: best.requirement.kind, strength: best.mark });

  const master = linksOfFact.size === 0;
  const withPick = new Set(picks.map((pick) => facts.get(pick.factId)?.parent));
  const parents = master ? [...rolesNewestFirst(bank), ...bank.projects] : rolesNewestFirst(bank).filter((role) => withPick.has(role.id));
  const queues = parents.map((parent) => usable.filter((fact) => fact.parent === parent.id && !taken.has(fact.id)).sort((a, b) => a.order - b.order || (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0)));
  for (let round = 0; queues.some((queue) => queue.length > round); round += 1)
    for (const queue of queues) {
      const fact = queue[round];
      if (fact) take(fact, { why: 'fill' });
    }

  return picks;
}

export interface ProposalInput {
  bank: Bank;
  /** The application's brief, with its evidence map. None: the master CV. */
  brief: BriefPart | undefined;
  /** The post's text, for the job's spelling of a skill. */
  post: string;
  /** The job's title: the application row's role. */
  title: string;
  /** The time the bank was read. Core reads no clock. */
  at: string;
  template: string;
  pageBudget: 1 | 2;
  touch: Touch;
}

export interface Proposal {
  version: CvVersion;
  /** The whole ranked list (rankFacts). The version holds its first `take`. */
  picks: FactPick[];
  take: number;
  /**
   * The bank's skills not put in the version because no fact a CV may use is tagged with them ("listed, no
   * proof", or only facts marked "not for CVs"), also when the job names them: the app never puts an unproven
   * skill on a CV by itself (the owner's choice, 2026-12-04). The user adds one by hand.
   */
  skillsLeftOut: string[];
}

/** The words of a title or a headline, case aside: runs of letters and digits, with "+", "#" and "." kept inside a name. */
const wordsOf = (text: string) => new Set((plainText(text).match(/[\p{L}\p{N}][\p{L}\p{N}+#.]*/gu) ?? []).map((word) => word.replace(/\.+$/, '')));

/**
 * The bank's headline closest to the job's title (FR-14.4): the one sharing the most whole words with it, case
 * aside. A tie, or no shared word: the first in the bank's order. No headline in the bank: none. Never a new one.
 */
export function closestHeadline(headlines: readonly string[], title: string): string {
  const wanted = wordsOf(title);
  let best = '';
  let most = -1;
  for (const headline of headlines) {
    const shared = [...wordsOf(headline)].filter((word) => wanted.has(word)).length;
    if (shared > most) {
      best = headline;
      most = shared;
    }
  }
  return best;
}

/**
 * The skills section (FR-14.5, AC-14.5): every bank skill with at least one fact a CV may use (skillFacts), once.
 * Order, by the job: named by a must's quote, by a nice-to-have's, by a duty's, elsewhere in the post, then the
 * rest, each group in the bank's order. cv.json holds no skill group: the page groups by the bank's `group` when
 * the template is built, keeping this order inside a group. `shownAs` is the bank's own name when the post holds
 * it as a whole phrase or holds no name of the skill; else the first of the skill's other names, in the bank's
 * order, that the post holds, spelled as the bank spells it.
 */
function proposedSkills(bank: Pick<Bank, 'skills' | 'facts'>, brief: BriefPart | undefined, post: string): { skills: CvVersion['skills']; leftOut: string[] } {
  const rank = new Map<string, number>();
  const lower = (name: string, to: number) => rank.set(name, Math.min(rank.get(name) ?? to, to));
  for (const requirement of brief?.requirements ?? []) {
    if (requirement.needsReview) continue;
    for (const name of skillsIn(requirement.quote, bank)) lower(name, KIND_RANK[requirement.kind]);
  }
  for (const name of skillsIn(post, bank)) lower(name, 3);
  const plain = plainText(post);
  const shown: Bank['skills'] = [];
  const leftOut: string[] = [];
  for (const skill of bank.skills) {
    if (skillFacts(skill, bank).facts > 0) shown.push(skill);
    else leftOut.push(skill.name);
  }
  // A stable sort: skills of one rank keep the bank's order.
  shown.sort((a, b) => (rank.get(a.name) ?? 4) - (rank.get(b.name) ?? 4));
  const skills = shown.map((skill) => {
    const jobs = holdsPhrase(plain, skill.name) ? undefined : skill.aliases.find((alias) => holdsPhrase(plain, alias));
    return { name: skill.name, shownAs: jobs ?? skill.name };
  });
  return { skills, leftOut };
}

/**
 * The version the app proposes: the first `take` picks of rankFacts (all of them when `take` is not given), laid
 * out as a CvVersion. It reads only: the bank and the brief are never changed. Whatever the inputs,
 * cvProblems(version, bank) is empty.
 *
 * - A role is `full` when one of the picks taken is its fact, else one line, so no full role stands empty. Every
 *   bank role is there, newest first (FR-14.2, FR-14.3). So "every role in full" in the master case holds only
 *   when every pick is taken.
 * - A project is there only when one of the picks taken is its fact, in the bank's order.
 * - Lines stand in the list's order inside their role or project, each one fact with no `text` (AC-14.6).
 * - Sections: DESIGN.md's default order, without a section that would be empty. Projects stand above experience
 *   only when the shown projects' lines back more musts than the roles' lines do (FR-14.3). "how-i-work" is never
 *   proposed: the bank has no field for its words (FRD §19, question 10).
 * - Headline: closestHeadline. Summary: the first one the bank may put on a CV (usableSummaries), else none. The
 *   user picks another by hand (FR-14.7's "offer" is the screen's).
 * - Skills: proposedSkills.
 */
export function proposeVersion(input: ProposalInput, take?: number): Proposal {
  const { bank, brief } = input;
  const picks = rankFacts(bank, brief);
  const count = take === undefined || !Number.isFinite(take) ? picks.length : Math.max(0, Math.min(picks.length, Math.floor(take)));
  const facts = new Map(bank.facts.map((fact) => [fact.id, fact]));

  const lines = new Map<string, CvLine[]>();
  for (const pick of picks.slice(0, count)) {
    const parent = facts.get(pick.factId)?.parent;
    if (parent === undefined) continue;
    const line: CvLine = { factIds: [pick.factId], backs: pick.backs };
    const held = lines.get(parent);
    if (held) held.push(line);
    else lines.set(parent, [line]);
  }
  const roles: CvVersion['roles'] = rolesNewestFirst(bank).map((role) => {
    const held = lines.get(role.id);
    return held ? { id: role.id, mode: 'full', facts: held } : { id: role.id, mode: 'line', facts: [] };
  });
  const projects: CvVersion['projects'] = bank.projects.flatMap((project) => {
    const held = lines.get(project.id);
    return held ? [{ id: project.id, facts: held }] : [];
  });

  const kinds = new Map((brief?.requirements ?? []).map((requirement) => [requirement.id, requirement.kind]));
  const mustsBacked = (parents: readonly { facts: CvLine[] }[]) => new Set(parents.flatMap((parent) => parent.facts.flatMap((line) => line.backs)).filter((id) => kinds.get(id) === 'must')).size;
  const projectsFirst = mustsBacked(projects) > mustsBacked(roles);

  // A summary a file gave the id "written" can't be named by a version: cv.json reads that word as the user's own text.
  const summary = usableSummaries(bank).find((held) => held.id !== SUMMARY_WRITTEN);
  const { skills, leftOut } = proposedSkills(bank, brief, input.post);
  const body: CvSection[] = projectsFirst ? ['projects', 'experience'] : ['experience', 'projects'];
  const holds: Record<CvSection, boolean> = {
    summary: summary !== undefined,
    experience: roles.length > 0,
    projects: projects.length > 0,
    skills: skills.length > 0,
    education: bank.education.length > 0,
    awards: bank.awards.length > 0,
    'how-i-work': false,
  };
  const sections = (['summary', ...body, 'skills', 'education', 'awards'] as CvSection[]).filter((section) => holds[section]);

  const version: CvVersion = {
    revision: 1,
    bankVersionAt: input.at,
    template: input.template,
    pageBudget: input.pageBudget,
    touch: input.touch,
    headline: closestHeadline(bank.headlines, input.title),
    summary: summary ? { from: summary.id, text: '' } : { from: SUMMARY_WRITTEN, text: '' },
    sections,
    roles,
    projects,
    skills,
    waivers: [],
  };
  return { version, picks, take: count, skillsLeftOut: leftOut };
}
