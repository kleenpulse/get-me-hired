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
// aliases against its quote, as whole phrases (FR-12.5).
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

import { holdsNumber, type Bank } from './bank';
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

export interface Knockout {
  kind: KnockoutKind;
  quote: string;
  /** As on a requirement. */
  needsReview?: boolean;
}

export interface Brief {
  requirements: Requirement[];
  knockouts: Knockout[];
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
  const taken = new Set(brief.requirements.map((requirement) => requirement.id));
  let n = brief.requirements.length + 1;
  while (taken.has(`q${n}`)) n++;
  const label = (input.label ?? '').trim() || quote.replace(/\s+/g, ' ');
  return { kind: 'ok', brief: { ...brief, requirements: [...brief.requirements, { id: `q${n}`, kind: input.kind, label, quote, skills: skillsIn(quote, bank) }] } };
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
 * The evidence map from skill matches (FR-13.3, AC-13.1): each requirement
 * linked to every fact tagged with a skill it names. Linked: strength not yet
 * decided. Not linked: a gap.
 */
export function evidenceFromSkills(brief: Brief, bank: Pick<Bank, 'facts' | 'skills'>): Evidence[] {
  return brief.requirements.map((requirement) => {
    const names = new Set(requirement.skills.map((name) => name.trim().toLowerCase()));
    // A fact marked "not for CVs" (FR-11.10) can't be shown on the CV, so it backs nothing there.
    const factIds = bank.facts
      .filter((fact) => !fact.flags.notForCv && fact.skills.some((skill) => names.has(skill.trim().toLowerCase())))
      .map((fact) => fact.id);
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
}

/** Coverage of the musts, as counts only (FR-13.5). */
export function coverage(brief: Brief, evidence: Evidence[]): Coverage {
  const counts: Coverage = { musts: 0, backed: 0, partly: 0, gap: 0, undecided: 0 };
  for (const requirement of brief.requirements) {
    if (requirement.kind !== 'must') continue;
    counts.musts += 1;
    // No entry at all means nothing is linked: a gap. An entry whose strength is null is undecided, never a gap.
    const entry = evidence.find((item) => item.requirementId === requirement.id);
    const strength = entry ? entry.strength : 'gap';
    if (strength === null) counts.undecided += 1;
    else counts[strength] += 1;
  }
  return counts;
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
const KNOCKOUT_FIELDS = ['kind', 'quote', 'needsReview'] as const;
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
  for (const key of Object.keys(value)) if (!['version', 'requirements', 'knockouts'].includes(key)) unknown.push(`brief.${key}`);
  const list = (name: 'requirements' | 'knockouts', fields: readonly string[], check: (item: Json, path: string) => void) => {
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
  });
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
  const out = ordered({ ...value, version: BRIEF_VERSION }, ['version', 'requirements', 'knockouts']);
  out.requirements = brief.requirements.map((item) => ordered(item as unknown as Json, REQUIREMENT_FIELDS));
  out.knockouts = brief.knockouts.map((item) => ordered(item as unknown as Json, KNOCKOUT_FIELDS));
  return `${JSON.stringify(out, null, 2)}\n`;
}
