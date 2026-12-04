// The skills gap view, with no provider (FR-13.7), built in part.
//
// FR-13.7 splits the skills a post names into: on the CV page already; in the
// bank and not on the page; not in the bank. There is no CV version yet
// (FR-14.1), so nothing can check what is on the page, and those two groups are
// not given at all. What code can check now:
//
// - `marked`: the bank's skills named by a requirement the user marked, read
//   from its quote against the bank as it is now (not the stored
//   `requirement.skills`), so a renamed or deleted skill never shows under an
//   old name.
// - `also`: the bank's skills named anywhere else in the post's text.
// - `unnamed`: the marked requirements whose quote names none of the bank's
//   skills. This is not a list of skills missing from the bank: with no
//   provider, code can't name a skill the bank doesn't hold.
//
// Every name given is the bank's own canonical name, found by skillsIn: nothing
// from the post becomes a skill name. A requirement under review
// (needsReview) gives no skills and is only counted.
//
// Stated limits (FRD D24): skillsIn ignores case, so a short name that is also
// a word ("Go", "Swift", "Make") can match an ordinary word ("go the extra
// mile"), in a quote or in the post. A skill the bank doesn't hold is never
// found.

import { ownsTag, type Bank } from './bank';
import { skillsIn, type Brief, type RequirementKind } from './brief';

/** What the bank holds for a skill. A fact marked "not for CVs" can't be shown on a CV, so it is counted apart. */
export interface SkillFacts {
  name: string;
  /** Facts tagged with the skill (by its name or another name) that a CV may use. */
  facts: number;
  /** Facts tagged with the skill that are marked "not for CVs". */
  notForCv: number;
}

export interface MarkedSkill extends SkillFacts {
  /** How many open requirements of each kind name the skill. */
  kinds: Record<RequirementKind, number>;
}

export interface SkillsGap {
  /** In bank order. */
  marked: MarkedSkill[];
  /** In bank order; never a skill in `marked`. */
  also: SkillFacts[];
  /**
   * Open requirements whose quote names none of the bank's skills, in the brief's order. Empty when the bank has no
   * skills: every requirement would be listed, which says nothing.
   */
  unnamed: { id: string; label: string }[];
  /** Requirements under review: they give no skills. */
  toCheck: number;
}

/** No fact at all: "listed, no proof" (§9.6). A skill whose facts are all "not for CVs" is not this. */
export const listedNoProof = (skill: SkillFacts) => skill.facts === 0 && skill.notForCv === 0;

/** The skills in both groups, `marked` and `also`, that are "listed, no proof": the readout's count. */
export const noProofCount = (gap: Pick<SkillsGap, 'marked' | 'also'>) => [...gap.marked, ...gap.also].filter(listedNoProof).length;

/**
 * What the bank holds for one skill: the facts tagged with it, by its name or another name (ownsTag), counted
 * apart when marked "not for CVs". The fact's own tags decide; the skill's `factIds` list in bank.json is not read
 * here. The one count of "a fact a CV may use" for a skill: the Skills card and the CV proposal
 * (core/cv-propose.ts) both use it, so "Listed, no proof" and a skill left off a proposed CV never disagree.
 */
export function skillFacts(skill: Pick<Bank['skills'][number], 'name' | 'aliases'>, bank: Pick<Bank, 'facts'>): SkillFacts {
  let usable = 0;
  let notForCv = 0;
  for (const fact of bank.facts) {
    if (!fact.skills.some((tag) => ownsTag(skill, tag))) continue;
    if (fact.flags.notForCv) notForCv += 1;
    else usable += 1;
  }
  return { name: skill.name, facts: usable, notForCv };
}

/**
 * The skills a post names, split as far as code can check today (FR-13.7).
 * Reads only: the brief, the post and the bank are never changed.
 */
export function skillsGap(brief: Pick<Brief, 'requirements'> | undefined, post: string, bank: Pick<Bank, 'skills' | 'facts'> | null): SkillsGap {
  const requirements = brief?.requirements ?? [];
  const toCheck = requirements.filter((requirement) => requirement.needsReview).length;
  if (!bank || bank.skills.length === 0) return { marked: [], also: [], unnamed: [], toCheck };
  const kinds = new Map<string, Record<RequirementKind, number>>();
  const unnamed: SkillsGap['unnamed'] = [];
  for (const requirement of requirements) {
    if (requirement.needsReview) continue;
    const names = skillsIn(requirement.quote, bank);
    if (names.length === 0) unnamed.push({ id: requirement.id, label: requirement.label });
    for (const name of names) {
      const counts = kinds.get(name) ?? { must: 0, nice: 0, duty: 0 };
      counts[requirement.kind] += 1;
      kinds.set(name, counts);
    }
  }
  const inPost = new Set(skillsIn(post, bank));
  const facts = (skill: Bank['skills'][number]) => skillFacts(skill, bank);
  const marked: MarkedSkill[] = [];
  const also: SkillFacts[] = [];
  // Bank order for both lists, as skillsIn gives it.
  for (const skill of bank.skills) {
    const counts = kinds.get(skill.name);
    if (counts) marked.push({ ...facts(skill), kinds: counts });
    else if (inPost.has(skill.name)) also.push(facts(skill));
  }
  return { marked, also, unnamed, toCheck };
}
