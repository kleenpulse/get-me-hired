// The job brief and its evidence, with no provider (FRD §6.12, §6.13).
//
// A brief lists what a post asks for: requirements (must, nice to have, duty)
// and knockouts (what can rule the user out before the CV is read), each with
// the exact quote from the post (FR-12.4, FR-12.7). With no provider the user
// marks quotes by hand (FR-12.5); with one, a model drafts them. Either way a
// quote counts only when the post holds it as a whole phrase: "5+ years of
// React" is not found in a post that says "3+ years of React", nor in "15+
// years of React" (AC-12.4). A quote that isn't found is dropped and counted
// under "could not confirm", never shown as the post's words.
//
// Skills a requirement names are found by matching the bank's skill names and
// aliases against its quote, as whole phrases (FR-12.5). A fact's tag counts
// for such a skill when it spells the skill's name or another name, case and
// spacing aside (ownsTag), as in the Skills tab.
//
// The evidence map links each requirement to facts (FR-13.2). With no provider
// it is built from skill matches (FR-13.3, AC-13.1): every fact tagged with a
// skill the requirement names. Code can't tell whether such a fact shows the
// requirement directly ("backed") or is related work ("partly"), so a linked
// requirement's strength stays undecided until the user picks it. A
// requirement with no fact linked is a "gap", which is a plain fact. A link to
// a fact the bank doesn't hold, or one marked "not for CVs", is never made
// (AC-13.2). Coverage is counts only, never a percent (FR-13.5, AC-13.3).
//
// A stated limit: a quote can be a true part of a sentence that turns its
// meaning. "be based outside the EU" is found in "must not be based outside the
// EU", and "degree required" in "No degree required". Code can't judge that, so
// a screen that shows a quote should show the sentence around it.

import { holdsNumber, nameKey, ownsTag, type Bank } from './bank';
import { holdsPhrase, plainText } from './profile-draft';
import { findNumbers } from './write-ups';

export const REQUIREMENT_KINDS = ['must', 'nice', 'duty'] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];
export const KNOCKOUT_KINDS = ['place', 'time-zone', 'hours', 'work-permit', 'years', 'language', 'on-site'] as const;
export type KnockoutKind = (typeof KNOCKOUT_KINDS)[number];

export interface Requirement {
  id: string;
  kind: RequirementKind;
  /** A short label, the user's or the quote's own words. */
  label: string;
  /** The words from the post, as the post has them. */
  quote: string;
  /** Skill names from the bank that the quote names. */
  skills: string[];
  /**
   * Set when the post no longer holds the quote (after a person was deleted from
   * it, or in a brief read from a file): the quote is not shown as checked, and
   * such a requirement never counts as covered (FR-13). The user clears it by
   * removing it and marking the words again.
   */
  needsReview?: boolean;
}

/** A reading of a knockout (FR-13.1, §9.5): "fine", "check this", or "likely blocked". */
export const READINGS = ['fine', 'check', 'blocked'] as const;
export type Reading = (typeof READINGS)[number];

export interface Knockout {
  kind: KnockoutKind;
  quote: string;
  /** As on a requirement. */
  needsReview?: boolean;
  /** The user's own reading, shown as theirs and never as the app's. Only the user sets it. */
  reading?: Reading;
}

export interface Brief {
  requirements: Requirement[];
  knockouts: Knockout[];
  /**
   * The evidence map (FR-13.2), one entry per requirement the user worked on. A
   * strength is only ever written by the user's own action; links are read
   * against the bank as it is now (resolveEvidence) before anything shows or
   * counts them.
   */
  evidence?: Evidence[];
}

export const STRENGTHS = ['backed', 'partly', 'gap'] as const;
export type Strength = (typeof STRENGTHS)[number];

export interface Evidence {
  requirementId: string;
  factIds: string[];
  /** `null` while the user hasn't decided: a link from a skill match says the fact is related, not how strongly. */
  strength: Strength | null;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DASHES = '[-\\u2010-\\u2015\\u2212]';
const SINGLE = "['\\u2018\\u2019]";
const DOUBLE = '["\\u201c\\u201d]';
/** One word of a quote as a pattern: its dashes and quote marks may be any style. */
const wordPattern = (word: string) =>
  [...word]
    .map((char) => (/[-‐-―−]/.test(char) ? DASHES : /['‘’]/.test(char) ? SINGLE : /["“”]/.test(char) ? DOUBLE : escape(char)))
    .join('');
const WORD = /[\p{L}\p{N}]/u;

/** The longest quote searched: a requirement is a sentence or two. Longer ones are refused, never searched. */
export const MAX_QUOTE_CHARS = 1000;

/**
 * The post's own words for a quote, as they stand in the post after NFKC (a
 * ligature or full-width letter comes back in its plain form), or null when
 * the post doesn't hold it, or the quote is longer than MAX_QUOTE_CHARS. The
 * quote's words are matched with any spacing between them (so a quote may run
 * across a line break or two paragraphs), case, dash and quote styles aside,
 * and only as a whole phrase. What is kept is that span of the post, never the
 * quote as it was typed.
 */
export function quoteInPost(post: string, quote: string): string | null {
  if (quote.length > MAX_QUOTE_CHARS) return null;
  const words = quote.normalize('NFKC').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const text = post.normalize('NFKC');
  const pattern = new RegExp(words.map(wordPattern).join('\\s+'), 'giu');
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const before = text[start - 1];
    const after = text[end];
    const first = match[0][0];
    const last = match[0][match[0].length - 1];
    // The same edges as holdsPhrase: "5+ years" is not inside "15+ years", nor "Go" inside "Google".
    const joinedBefore = before !== undefined && (WORD.test(before) || (before === '.' && WORD.test(text[start - 2] ?? '')));
    const joinedAfter = after !== undefined && (WORD.test(after) || after === '+' || after === '#' || (after === '.' && WORD.test(text[end + 1] ?? '')));
    // A quote ending in "+" or "#" is part of a longer name when another follows: "C+" is not in "C++".
    const nameGoesOn = (last === '+' || last === '#') && (after === '+' || after === '#');
    if ((!first || !WORD.test(first) || !joinedBefore) && (!last || !WORD.test(last) || !joinedAfter) && !nameGoesOn) return match[0];
  }
  return null;
}

/** The bank's skills (canonical names) that a text names as whole phrases, by name or alias, in bank order. */
export function skillsIn(text: string, bank: Pick<Bank, 'skills'>): string[] {
  const plain = plainText(text);
  return bank.skills.filter((skill) => [skill.name, ...skill.aliases].some((name) => name.trim() && holdsPhrase(plain, name))).map((skill) => skill.name);
}

/** `code` names the reason, so a screen can word it without comparing sentences. */
export type BriefChange = { kind: 'ok'; brief: Brief } | { kind: 'invalid'; problem: string; code?: 'not-in-post' | 'too-long' | 'kind' };

const TOO_LONG = `A quote can be ${MAX_QUOTE_CHARS.toLocaleString('en')} characters at most. Mark a shorter part of the post.`;

/** The brief with one more requirement, marked by the user from the post (FR-12.5). Its quote must be in the post. */
export function addRequirement(brief: Brief, post: string, bank: Pick<Bank, 'skills'>, input: { kind: RequirementKind; quote: string; label?: string }): BriefChange {
  if (!(REQUIREMENT_KINDS as readonly string[]).includes(input.kind)) return { kind: 'invalid', problem: `"${input.kind}" is not a kind of requirement.`, code: 'kind' };
  if (input.quote.length > MAX_QUOTE_CHARS) return { kind: 'invalid', problem: TOO_LONG, code: 'too-long' };
  const quote = quoteInPost(post, input.quote);
  if (!quote) return { kind: 'invalid', problem: 'These words are not in the post.', code: 'not-in-post' };
  // Never an id the evidence still names (an entry left by an older copy, or read from a file): a new requirement
  // must not inherit links and a strength the user set for another one.
  const taken = new Set([...brief.requirements.map((requirement) => requirement.id), ...(brief.evidence ?? []).map((entry) => entry.requirementId)]);
  let n = brief.requirements.length + 1;
  while (taken.has(`q${n}`)) n++;
  const label = (input.label ?? '').trim() || quote.replace(/\s+/g, ' ');
  return { kind: 'ok', brief: { ...brief, requirements: [...brief.requirements, { id: `q${n}`, kind: input.kind, label, quote, skills: skillsIn(quote, bank) }] } };
}

/** The brief without one requirement, and without its evidence, in one change: its links and strength go with it. */
export function removeRequirement(brief: Brief, id: string): Brief {
  const requirements = brief.requirements.filter((requirement) => requirement.id !== id);
  if (!brief.evidence) return { ...brief, requirements };
  return { ...brief, requirements, evidence: brief.evidence.filter((entry) => entry.requirementId !== id) };
}

/** The brief with one more knockout, marked from the post (FR-12.7). Its quote must be in the post. */
export function addKnockout(brief: Brief, post: string, input: { kind: KnockoutKind; quote: string }): BriefChange {
  if (!(KNOCKOUT_KINDS as readonly string[]).includes(input.kind)) return { kind: 'invalid', problem: `"${input.kind}" is not a kind of knockout.`, code: 'kind' };
  if (input.quote.length > MAX_QUOTE_CHARS) return { kind: 'invalid', problem: TOO_LONG, code: 'too-long' };
  const quote = quoteInPost(post, input.quote);
  if (!quote) return { kind: 'invalid', problem: 'These words are not in the post.', code: 'not-in-post' };
  return { kind: 'ok', brief: { ...brief, knockouts: [...brief.knockouts, { kind: input.kind, quote }] } };
}

/**
 * A brief with only the requirements and knockouts whose quotes the post
 * holds; the rest are counted, never shown as the post's words (AC-12.4). For
 * a drafted brief, or one read from a file. A kept item takes the post's own
 * words for its quote, and a requirement's skills are found again from that
 * quote and the bank (FR-12.5), whatever it was drafted with. A drafted label
 * holding a number the quote doesn't is replaced by the quote, so no screen
 * shows a number the post never said.
 */
export function confirmBrief(
  brief: Brief,
  post: string,
  bank: Pick<Bank, 'skills'>,
): { brief: Brief; couldNotConfirm: { requirements: Requirement[]; knockouts: Knockout[] } } {
  const requirements: Requirement[] = [];
  const knockouts: Knockout[] = [];
  const couldNotConfirm = { requirements: [] as Requirement[], knockouts: [] as Knockout[] };
  // Each item is searched once.
  for (const requirement of brief.requirements) {
    const quote = quoteInPost(post, requirement.quote);
    if (!quote) {
      couldNotConfirm.requirements.push(requirement);
      continue;
    }
    const plain = quote.replace(/\s+/g, ' ');
    const labelTrue = findNumbers(requirement.label).every((number) => holdsNumber(quote, number.value));
    requirements.push({ ...requirement, quote, label: requirement.label.trim() && labelTrue ? requirement.label : plain, skills: skillsIn(quote, bank) });
  }
  for (const knockout of brief.knockouts) {
    const quote = quoteInPost(post, knockout.quote);
    if (quote) knockouts.push({ ...knockout, quote });
    else couldNotConfirm.knockouts.push(knockout);
  }
  return { brief: { requirements, knockouts }, couldNotConfirm };
}

/**
 * A brief checked against its post, marking rather than dropping (a brief read
 * from a file, or one whose post changed to delete a person): an item whose
 * quote the post doesn't hold is kept, marked needsReview, with no skills, so
 * the user sees it and decides; one the post holds takes the post's own words,
 * its skills found again from the bank, a label holding a number the quote
 * doesn't replaced, and any old mark cleared, since it is checked now. A brief
 * that already agrees with its post comes back unchanged.
 */
export function checkBrief(brief: Brief, post: string, bank: Pick<Bank, 'skills'>): { brief: Brief; marked: number } {
  let marked = 0;
  const requirements = brief.requirements.map((requirement): Requirement => {
    const { needsReview: _was, ...rest } = requirement;
    const quote = quoteInPost(post, requirement.quote);
    if (!quote) {
      marked += 1;
      return { ...rest, skills: [], needsReview: true };
    }
    const labelTrue = findNumbers(requirement.label).every((number) => holdsNumber(quote, number.value));
    return { ...rest, quote, label: requirement.label.trim() && labelTrue ? requirement.label : quote.replace(/\s+/g, ' '), skills: skillsIn(quote, bank) };
  });
  const knockouts = brief.knockouts.map((knockout): Knockout => {
    const { needsReview: _was, ...rest } = knockout;
    const quote = quoteInPost(post, knockout.quote);
    if (!quote) {
      marked += 1;
      return { ...rest, needsReview: true };
    }
    return { ...rest, quote };
  });
  return { brief: { ...brief, requirements, knockouts }, marked };
}

/**
 * checkBrief, then the evidence map read against the bank (resolveEvidence),
 * so a brief and its evidence are repaired together wherever a brief is
 * checked: on import, under a new post, after an erasure.
 */
export function checkBriefWithEvidence(brief: Brief, post: string, bank: Pick<Bank, 'skills' | 'facts'>): { brief: Brief; marked: number; reset: number } {
  const checked = checkBrief(brief, post, bank);
  if (!checked.brief.evidence) return { ...checked, reset: 0 };
  const { evidence, reset } = resolveEvidence(checked.brief, bank);
  return { brief: { ...checked.brief, evidence }, marked: checked.marked, reset };
}

/**
 * The evidence after the bank changed under it (FR-11.8, FRD D24), for the
 * records a bank change rewrites in its own transaction. A link stays only to a
 * fact the bank held before the change and still holds, for CVs, under the same
 * id: so a fact made by this change never inherits a link, even one to an id
 * that was free. A "backed" or "partly" that lost a link, or that rests on a
 * fact whose numbers changed, is undecided again: the user judged other words.
 *
 * `across: 'replace'` is for a bank that came whole from somewhere else (a
 * backup or the folder), where one id may name another fact: a link stays only
 * when the fact under that id has the same text, compared exactly as stored, so
 * a fact reworded since counts as another fact. With `before` empty (a brief
 * with no bank to vouch for its ids), every link goes.
 *
 * An entry with no judged strength that lost no link is left as it is; a gap
 * entry that somehow holds links is put right where it is read (resolveEvidence).
 * Null when nothing changes, so an untouched record isn't written.
 */
export function evidenceAfterBankChange(
  evidence: readonly Evidence[],
  before: Pick<Bank, 'facts'>,
  after: Pick<Bank, 'facts'>,
  across: 'edit' | 'replace' = 'edit',
): { evidence: Evidence[]; reset: number } | null {
  const was = new Map(before.facts.map((fact) => [fact.id, fact]));
  const now = new Map(after.facts.filter((fact) => !fact.flags.notForCv).map((fact) => [fact.id, fact]));
  const sameNumbers = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value) => b.includes(value));
  let changed = false;
  let reset = 0;
  const next = evidence.map((entry): Evidence => {
    const factIds = entry.factIds.filter((id) => was.has(id) && now.has(id) && (across === 'edit' || was.get(id)!.text === now.get(id)!.text));
    const lost = factIds.length !== entry.factIds.length;
    const renumbered = factIds.some((id) => !sameNumbers(was.get(id)!.numbers, now.get(id)!.numbers));
    const judged = entry.strength === 'backed' || entry.strength === 'partly';
    const strength = judged && (lost || renumbered) ? null : entry.strength;
    if (!lost && strength === entry.strength) return entry;
    changed = true;
    if (strength !== entry.strength) reset += 1;
    return { ...entry, factIds, strength };
  });
  return changed ? { evidence: next, reset } : null;
}

/**
 * Whether a fact's tag names one of these skill names. A name a bank skill owns
 * (its name or another name) matches every tag that skill owns, so a fact tagged
 * "ReactJS" counts for React; when a hand-edited file has two skills owning one
 * name, a tag of either counts. A name no bank skill owns (gone from the bank)
 * matches only a tag that spells it. This only adds to the old rule, a tag
 * spelling the name: it never drops a match.
 */
function tagMatcher(names: readonly string[], skills: Bank['skills']): (tag: string) => boolean {
  const owners = skills.filter((skill) => names.some((name) => ownsTag(skill, name)));
  const spelled = new Set(names.map(nameKey));
  return (tag) => spelled.has(nameKey(tag)) || owners.some((skill) => ownsTag(skill, tag));
}

/**
 * The evidence map from skill matches (FR-13.3, AC-13.1): each requirement
 * linked to every fact tagged with a skill it names, by the skill's name or
 * another name. Linked: strength not yet decided. Not linked: a gap.
 */
export function evidenceFromSkills(brief: Brief, bank: Pick<Bank, 'facts' | 'skills'>): Evidence[] {
  return brief.requirements.map((requirement) => {
    const names = tagMatcher(requirement.skills, bank.skills);
    // A fact marked "not for CVs" (FR-11.10) can't be shown on the CV, so it backs nothing there.
    const factIds = bank.facts.filter((fact) => !fact.flags.notForCv && fact.skills.some(names)).map((fact) => fact.id);
    return { requirementId: requirement.id, factIds, strength: factIds.length > 0 ? null : 'gap' };
  });
}

export type EvidenceChange = { kind: 'ok'; evidence: Evidence[] } | { kind: 'invalid'; problem: string };

/** Links a fact to a requirement. A fact the bank doesn't hold is never linked (AC-13.2). */
export function linkFact(evidence: Evidence[], bank: Pick<Bank, 'facts'>, requirementId: string, factId: string): EvidenceChange {
  const fact = bank.facts.find((item) => item.id === factId);
  if (!fact) return { kind: 'invalid', problem: `"${factId}" is not a fact in the bank.` };
  if (fact.flags.notForCv) return { kind: 'invalid', problem: 'This fact is marked "not for CVs", so it can\'t back a requirement.' };
  const entry = evidence.find((item) => item.requirementId === requirementId);
  if (!entry) return { kind: 'invalid', problem: `"${requirementId}" is not a requirement in the brief.` };
  if (entry.factIds.includes(factId)) return { kind: 'ok', evidence };
  // A gap that gains a fact is no longer a gap: how strong the link is, the user decides.
  return {
    kind: 'ok',
    evidence: evidence.map((item) => (item === entry ? { ...item, factIds: [...item.factIds, factId], strength: item.strength === 'gap' ? null : item.strength } : item)),
  };
}

/** Removes a link. A requirement left with no fact becomes a gap. */
export function unlinkFact(evidence: Evidence[], requirementId: string, factId: string): Evidence[] {
  return evidence.map((item) => {
    if (item.requirementId !== requirementId) return item;
    const factIds = item.factIds.filter((id) => id !== factId);
    return { ...item, factIds, strength: factIds.length === 0 ? 'gap' : item.strength };
  });
}

/** The user's strength for a requirement. "backed" or "partly" needs a linked fact; "gap" needs none. */
export function setStrength(evidence: Evidence[], requirementId: string, strength: Strength): EvidenceChange {
  const entry = evidence.find((item) => item.requirementId === requirementId);
  if (!entry) return { kind: 'invalid', problem: `"${requirementId}" is not a requirement in the brief.` };
  if (strength !== 'gap' && entry.factIds.length === 0) return { kind: 'invalid', problem: 'Link a fact first: nothing in the bank backs this yet.' };
  if (strength === 'gap' && entry.factIds.length > 0) return { kind: 'invalid', problem: 'Remove the linked facts first: a gap has none.' };
  return { kind: 'ok', evidence: evidence.map((item) => (item === entry ? { ...item, strength } : item)) };
}

export interface Coverage {
  musts: number;
  backed: number;
  partly: number;
  gap: number;
  /** Musts with facts linked whose strength the user hasn't picked yet. */
  undecided: number;
  /** Musts whose quote the post no longer holds (needsReview): they can't be covered, and are not among `musts`. */
  toCheck: number;
}

/**
 * Coverage of the musts, as counts only (FR-13.5). Give it evidence that
 * resolveEvidence has read against the current bank. A must marked needsReview
 * is counted apart: it can't be covered.
 */
export function coverage(brief: Brief, evidence: Evidence[]): Coverage {
  const counts: Coverage = { musts: 0, backed: 0, partly: 0, gap: 0, undecided: 0, toCheck: 0 };
  for (const requirement of brief.requirements) {
    if (requirement.kind !== 'must') continue;
    if (requirement.needsReview) {
      counts.toCheck += 1;
      continue;
    }
    counts.musts += 1;
    // No entry at all means nothing is linked: a gap. An entry whose strength is null is undecided, never a gap.
    const entry = evidence.find((item) => item.requirementId === requirement.id);
    const strength = entry ? entry.strength : 'gap';
    if (strength === null) counts.undecided += 1;
    else counts[strength] += 1;
  }
  return counts;
}

/**
 * The evidence map read against the bank as it is now (FRD D24): a link to a
 * fact the bank doesn't hold, or holds as "not for CVs", is left out; an entry
 * for a requirement the brief doesn't hold, or holds marked needsReview, is left
 * out; and a "backed" or "partly" whose links were not all kept becomes
 * undecided (null), since the user judged it on facts that are gone. Nothing
 * here ever sets a strength the user didn't. `reset` counts those changed.
 */
export function resolveEvidence(brief: Pick<Brief, 'requirements' | 'evidence'>, bank: Pick<Bank, 'facts'>): { evidence: Evidence[]; reset: number } {
  const usable = new Set(bank.facts.filter((fact) => !fact.flags.notForCv).map((fact) => fact.id));
  const open = new Set(brief.requirements.filter((requirement) => !requirement.needsReview).map((requirement) => requirement.id));
  let reset = 0;
  const evidence: Evidence[] = [];
  for (const entry of brief.evidence ?? []) {
    if (!open.has(entry.requirementId)) {
      if (entry.strength === 'backed' || entry.strength === 'partly') reset += 1;
      continue;
    }
    const factIds = [...new Set(entry.factIds)].filter((id) => usable.has(id));
    const lost = factIds.length !== new Set(entry.factIds).size;
    let strength = entry.strength;
    if ((strength === 'backed' || strength === 'partly') && (lost || factIds.length === 0)) {
      strength = null;
      reset += 1;
    }
    // A gap can't hold links: links read in make it undecided, for the user to judge.
    if (strength === 'gap' && factIds.length > 0) strength = null;
    evidence.push({ requirementId: entry.requirementId, factIds, strength });
  }
  return { evidence, reset };
}

/**
 * What a skill match suggests for a requirement (FRD §9.6), shown as a
 * suggestion beside an undecided strength and never stored as a strength:
 * "backed" when a linked fact is tagged with a skill the requirement names
 * (by the skill's name or another name), "partly" when a bank skill that owns
 * one of the requirement's names, as its name or another name, has no fact.
 * The user accepts it with their own click (setStrength).
 */
export function suggestedStrength(requirement: Requirement, entry: Evidence | undefined, bank: Pick<Bank, 'facts' | 'skills'>): 'backed' | 'partly' | null {
  if (requirement.skills.length === 0) return null;
  const names = tagMatcher(requirement.skills, bank.skills);
  const linked = new Set(entry?.factIds ?? []);
  if (bank.facts.some((fact) => linked.has(fact.id) && !fact.flags.notForCv && fact.skills.some(names))) return 'backed';
  if (bank.skills.some((skill) => requirement.skills.some((name) => ownsTag(skill, name)) && skill.factIds.length === 0)) return 'partly';
  return null;
}

/**
 * The years a knockout asks for: the one number right before "year(s)" or
 * "yrs", as in "7+ years". A range ("3-5 years"), two such numbers, or none
 * gives null: unclear.
 */
export function yearsAsked(quote: string): number | null {
  // The whole number before "years" is taken, so one inside a longer number ("100 years", "7.5 years") is never
  // read as part of it: anything but one or two plain digits is unclear.
  const found = [...quote.matchAll(/(\d[\d.,]*)(\s*(?:[-–]|to)\s*\d[\d.,]*)?\s*\+?\s*(?:years?|yrs?)\b/gi)];
  if (found.length !== 1) return null;
  const [match] = found;
  if (!match || match[2] || !/^\d{1,2}$/.test(match[1] ?? '')) return null;
  return Number(match[1]);
}

/**
 * The app's own reading of a knockout (FR-13.1, §9.5), by code only. Total
 * years of experience is an upper bound on years of anything, so a years
 * knockout asking for more than that is "likely blocked"; everything else, a
 * years one asking for no more included, is "check this", never "fine": only the
 * user reads a knockout as fine. A knockout marked needsReview has no reading,
 * and a bank with no years (0) has not said.
 */
export function appReading(knockout: Knockout, held: { yearsOfExperience: number } | null): 'blocked' | 'check' | null {
  if (knockout.needsReview) return null;
  if (knockout.kind !== 'years') return 'check';
  const asked = yearsAsked(knockout.quote);
  const years = held && held.yearsOfExperience > 0 ? held.yearsOfExperience : null;
  return asked !== null && years !== null && asked > years ? 'blocked' : 'check';
}

export const BRIEF_VERSION = 1;

export type BriefRead =
  /** `unknown`: paths of fields this app doesn't know. They are kept, and written back. */
  | { kind: 'ok'; brief: Brief; unknown: string[] }
  | { kind: 'newer'; version: number }
  | { kind: 'invalid'; problems: string[] };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const REQUIREMENT_FIELDS = ['id', 'kind', 'label', 'quote', 'skills', 'needsReview'] as const;
const KNOCKOUT_FIELDS = ['kind', 'quote', 'needsReview', 'reading'] as const;
const EVIDENCE_FIELDS = ['requirementId', 'factIds', 'strength'] as const;
/** The most facts one requirement may be linked to in a brief.json. */
export const MAX_EVIDENCE_FACTS = 200;
/** The most requirements, and the most knockouts, a brief.json may hold: far past any post, short of a pasted book. */
export const MAX_BRIEF_ITEMS = 500;
/** The longest text a brief.json field may hold: well past any label or quote (MAX_QUOTE_CHARS), short of a page. */
export const MAX_BRIEF_TEXT = 10_000;

/** Reads brief.json (§11.1), by the rules bank.json follows (§11.4): a newer version is refused, an unknown field kept and listed. */
export function readBrief(text: string): BriefRead {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: 'invalid', problems: ['brief: is not JSON'] };
  }
  if (!isObject(value)) return { kind: 'invalid', problems: ['brief: must be an object'] };
  const version = value.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { kind: 'invalid', problems: ['brief.version: must be a whole number from 1'] };
  if (version > BRIEF_VERSION) return { kind: 'newer', version };
  const problems: string[] = [];
  const unknown: string[] = [];
  for (const key of Object.keys(value)) if (!['version', 'requirements', 'knockouts', 'evidence'].includes(key)) unknown.push(`brief.${key}`);
  const list = (name: 'requirements' | 'knockouts' | 'evidence', fields: readonly string[], check: (item: Json, path: string) => void) => {
    const items = value[name];
    if (!Array.isArray(items)) return problems.push(`brief.${name}: must be a list`);
    // Checked before anything in them is read or searched.
    if (items.length > MAX_BRIEF_ITEMS) return problems.push(`brief.${name}: holds more than ${MAX_BRIEF_ITEMS}`);
    items.forEach((item, index) => {
      const path = `brief.${name}[${index}]`;
      if (!isObject(item)) return problems.push(`${path}: must be an object`);
      for (const key of Object.keys(item)) if (!fields.includes(key)) unknown.push(`${path}.${key}`);
      check(item, path);
    });
  };
  const text_ = (item: Json, key: string, path: string) => {
    if (typeof item[key] !== 'string') problems.push(`${path}.${key}: must be text`);
    else if ((item[key] as string).length > MAX_BRIEF_TEXT) problems.push(`${path}.${key}: is longer than ${MAX_BRIEF_TEXT} characters`);
  };
  const ids = new Set<string>();
  list('requirements', REQUIREMENT_FIELDS, (item, path) => {
    for (const key of ['id', 'label', 'quote']) text_(item, key, path);
    // Each requirement is found by its id, so two with one id would be one on screen.
    if (typeof item.id === 'string') {
      if (ids.has(item.id)) problems.push(`${path}.id: "${item.id}" is used twice`);
      ids.add(item.id);
    }
    if (!(REQUIREMENT_KINDS as readonly unknown[]).includes(item.kind)) problems.push(`${path}.kind: must be one of ${REQUIREMENT_KINDS.join(', ')}`);
    if (!Array.isArray(item.skills) || item.skills.some((skill) => typeof skill !== 'string')) problems.push(`${path}.skills: must be a list of text`);
    if (item.needsReview !== undefined && typeof item.needsReview !== 'boolean') problems.push(`${path}.needsReview: must be true or false`);
  });
  list('knockouts', KNOCKOUT_FIELDS, (item, path) => {
    text_(item, 'quote', path);
    if (!(KNOCKOUT_KINDS as readonly unknown[]).includes(item.kind)) problems.push(`${path}.kind: must be one of ${KNOCKOUT_KINDS.join(', ')}`);
    if (item.needsReview !== undefined && typeof item.needsReview !== 'boolean') problems.push(`${path}.needsReview: must be true or false`);
    if (item.reading !== undefined && !(READINGS as readonly unknown[]).includes(item.reading)) problems.push(`${path}.reading: must be one of ${READINGS.join(', ')}`);
  });
  const linked = new Set<string>();
  if (value.evidence !== undefined) {
    list('evidence', EVIDENCE_FIELDS, (item, path) => {
      text_(item, 'requirementId', path);
      if (typeof item.requirementId === 'string') {
        if (linked.has(item.requirementId)) problems.push(`${path}.requirementId: "${item.requirementId}" is used twice`);
        linked.add(item.requirementId);
      }
      if (!Array.isArray(item.factIds) || item.factIds.some((id) => typeof id !== 'string' || id.length > MAX_BRIEF_TEXT)) problems.push(`${path}.factIds: must be a list of text`);
      else if (item.factIds.length > MAX_EVIDENCE_FACTS) problems.push(`${path}.factIds: holds more than ${MAX_EVIDENCE_FACTS}`);
      else item.factIds = [...new Set(item.factIds as string[])];
      if (item.strength !== null && !(STRENGTHS as readonly unknown[]).includes(item.strength)) problems.push(`${path}.strength: must be one of ${STRENGTHS.join(', ')}, or null`);
    });
  }
  if (problems.length > 0) return { kind: 'invalid', problems };
  const { version: _version, ...brief } = value;
  return { kind: 'ok', brief: brief as unknown as Brief, unknown };
}

/** Known fields first, in a fixed order, then any unknown ones as they came. No prototype, so any field name is kept. */
function ordered(value: Json, fields: readonly string[]): Json {
  const out = Object.create(null) as Json;
  for (const key of fields) if (Object.hasOwn(value, key)) out[key] = value[key];
  for (const key of Object.keys(value)) if (!Object.hasOwn(out, key)) out[key] = value[key];
  return out;
}

/** Writes brief.json: the current version, fields in a fixed order, unknown ones kept, two-space indent, one newline at the end. */
export function writeBrief(brief: Brief): string {
  const value = brief as unknown as Json;
  const out = ordered({ ...value, version: BRIEF_VERSION }, ['version', 'requirements', 'knockouts', 'evidence']);
  out.requirements = brief.requirements.map((item) => ordered(item as unknown as Json, REQUIREMENT_FIELDS));
  out.knockouts = brief.knockouts.map((item) => ordered(item as unknown as Json, KNOCKOUT_FIELDS));
  if (brief.evidence) out.evidence = brief.evidence.map((item) => ordered(item as unknown as Json, EVIDENCE_FIELDS));
  return `${JSON.stringify(out, null, 2)}\n`;
}
