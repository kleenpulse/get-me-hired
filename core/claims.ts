// Claims read from sources, for conflicts (FR-11.7, AC-11.3). A claim is made
// only where the words tie a value to a role without guessing. Anything less
// gives no claim at all: a missed claim shows nothing, a guessed one would show
// a conflict nobody's sources hold.
//
// From a write-up, a sentence gives a claim when it holds exactly one date
// range and exactly one employer. An employer is a name of up to four words,
// each starting with a capital or a digit, right after "at", and it must end at
// "from", "since", "between", a comma, a bracket, the range itself or the
// sentence's end. A word about work ("worked", "joined", "engineer", …) must
// come before that "at". So "I was a frontend engineer at Acme from Sep 2024 to
// Mar 2025." gives Acme, while "at scale", "at night" and "spoke at Google Cloud
// Next from 2023 to 2024" give nothing. The claim names no title:
// bank-conflicts.ts ties it to a role only when one role at that employer is in
// play. Fenced code is skipped.
//
// From a CV's text, a line gives a claim when it holds exactly one date range
// and its words before the range read "Title at Employer", or two parts joined
// by a comma or a spaced dash (—, –, -). For the two-part forms, the part that
// holds a job-title word ("engineer", "designer", "developer", …) is the title,
// so "Acme — Frontend Engineer" reads as well as "Frontend Engineer — Acme".
// When both parts hold one, or neither does, the order can't be known and the
// line gives no claim: a stated limit, as is a title with none of those words.
// A line that is only a date range takes its words from the line right above
// it. The employer ends at the next comma, "·", "|" or "(", so a place after it
// ("Acme, Lisbon") is left out. Lines under a heading such as Education,
// Projects or Awards give no claim, since a degree or a project written the
// same way is not a role. Before any heading, lines are read.
//
// A claim's quote is the sentence or line(s) exactly as the source has them.
// Months are months only when written as months ("Aug 2024" is 2024-08); a year
// stays a year, and "now" or "present" is present. A single date with no range
// gives no claim.

import type { Claim } from './bank-conflicts';
import { findDateRanges, readFrontmatter, type SuggestedDates, type WriteUpFile } from './write-ups';

const FENCE = /^\s{0,3}(```|~~~)/;
const WORK_WORD =
  /\b(work(ed|ing)?|was|were|am|joined|employed|hired|engineer|developer|designer|manager|lead|intern|consultant|contractor|analyst|architect|founder|director|role|job|position)\b/i;
/** Up to four words, each starting with a capital or a digit. */
const NAME = /^([A-Z0-9][\w&'-]*(?:[ \t]+[A-Z0-9][\w&'-]*){0,3})/;
const NAME_END = /^(?:from\b|since\b|between\b|[,;.()]|$)/i;

/** The employers named after "at" in a sentence, by the rule at the top of this file. */
export function employersAfterAt(sentence: string, range: SuggestedDates): string[] {
  const found: string[] = [];
  const names = new Set<string>();
  for (const match of sentence.matchAll(/\bat\s+/g)) {
    const at = match.index ?? 0;
    if (!WORK_WORD.test(sentence.slice(0, at))) continue;
    const rest = sentence.slice(at + match[0].length);
    // The name can't run into the range: "at Acme Sep 2024 – Mar 2025" is Acme.
    const cut = rest.indexOf(range.text);
    const head = cut >= 0 ? rest.slice(0, cut) : rest;
    const name = NAME.exec(head)?.[1];
    if (!name) continue;
    names.add(name);
    const after = head.slice(name.length).trim();
    // Ended by "from", "since", a comma, a bracket or the sentence's end, or by the range itself.
    if (NAME_END.test(after) || (cut >= 0 && after === '')) found.push(name);
  }
  // A sentence that names two places after "at" ("at Acme and at Harbour Maps") can't say whose dates these are.
  return names.size > 1 ? [] : [...new Set(found)];
}

/** Role-date claims from one write-up (see the top of this file). */
export function writeUpClaims(file: WriteUpFile): Claim[] {
  const { body } = readFrontmatter(file.text);
  const prose: string[] = [];
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const marker = FENCE.exec(line)?.[1];
    if (marker && (fence === null || fence === marker)) {
      fence = fence === null ? marker : null;
      prose.push('');
      continue;
    }
    prose.push(fence === null ? line : '');
  }
  const claims: Claim[] = [];
  const sentences = prose
    .join('\n')
    .split(/(?<=[.!?])[ \t]+|\n\s*\n|\n(?=\s*(?:[-*+]|\d{1,3}[.)])\s)/)
    .map((sentence) => sentence.trim().replace(/^(?:[-*+]|\d{1,3}[.)])\s+/, ''))
    .filter(Boolean);
  for (const sentence of sentences) {
    const ranges = findDateRanges(sentence);
    if (ranges.length !== 1) continue;
    const range = ranges[0] as SuggestedDates;
    const employers = employersAfterAt(sentence, range);
    if (employers.length !== 1) continue;
    claims.push({
      subject: { kind: 'role', employer: employers[0] ?? '' },
      value: { field: 'dates', start: range.start, end: range.end },
      source: { kind: 'portfolio', ref: file.name },
      quote: sentence,
    });
  }
  return claims;
}

const SKIP_SECTION = /^(education|schools?|degrees?|qualifications|certifications?|courses|awards?|honou?rs|projects?|publications|skills|languages|interests|volunteering|references)$/i;
const ROLE_SECTION = /^(experience|work( experience| history)?|employment( history)?|career|jobs|professional experience)$/i;
const TITLE_WORD =
  /\b(engineer|developer|designer|programmer|manager|lead|intern|consultant|contractor|analyst|architect|scientist|researcher|founder|co-founder|director|head|officer|specialist|writer|editor|administrator|technician|cto|ceo|cfo|coo|vp)\b/i;

/** A short line with no digits that names a section, such as "Experience" or "## Education". */
function heading(line: string): string | null {
  const text = line.replace(/^#{1,6}\s+/, '').replace(/:$/, '').trim();
  if (!text || /\d/.test(text) || text.split(/\s+/).length > 3) return null;
  return SKIP_SECTION.test(text) || ROLE_SECTION.test(text) ? text : null;
}

const firstPart = (text: string) => (text.split(/,|·|\||\(/)[0] ?? '').trim();

/** The title and employer in a CV line's words, by the rule at the top of this file, or null. */
export function titleAndEmployer(words: string): { title: string; employer: string } | null {
  const head = words.replace(/^[-*•]\s+/, '').replace(/[\s,·|(–—-]+$/, '').trim();
  let left = '';
  let right = '';
  let ordered = false;
  const dash = /\s+[—–-]\s+/.exec(head);
  const at = head.lastIndexOf(' at ');
  const comma = head.indexOf(',');
  if (at > 0 && !dash) {
    left = head.slice(0, at);
    right = head.slice(at + 4);
    ordered = true;
  } else if (dash) {
    left = head.slice(0, dash.index);
    right = head.slice(dash.index + dash[0].length);
  } else if (comma > 0) {
    left = head.slice(0, comma);
    right = head.slice(comma + 1);
  } else {
    return null;
  }
  left = left.trim();
  right = firstPart(right);
  let title = left;
  let employer = right;
  if (!ordered) {
    const leftTitle = TITLE_WORD.test(left);
    const rightTitle = TITLE_WORD.test(right);
    if (leftTitle === rightTitle) return null;
    if (rightTitle) {
      title = right;
      employer = firstPart(left);
    }
  }
  if (!title || !employer || title.length > 80 || employer.length > 80 || !/^[A-Z0-9]/.test(employer)) return null;
  return { title, employer };
}

/** Role-date claims from a CV's text (see the top of this file). `ref` names the file. */
export function cvClaims(text: string, ref: string): Claim[] {
  const claims: Claim[] = [];
  let reading = true;
  let above = '';
  for (const raw of text.split(/\n/)) {
    const line = raw.replace(/\r$/, '');
    const trimmed = line.trim();
    const section = trimmed ? heading(trimmed) : null;
    if (section) {
      reading = !SKIP_SECTION.test(section);
      above = '';
      continue;
    }
    const ranges = trimmed ? findDateRanges(trimmed) : [];
    if (reading && ranges.length === 1) {
      const range = ranges[0] as SuggestedDates;
      const own = trimmed.slice(0, trimmed.indexOf(range.text)).replace(/[\s,·|(–—-]+$/, '').trim();
      // A line that is only a date range reads the line right above it, never one further up.
      const words = own || above.trim();
      const named = words ? titleAndEmployer(words) : null;
      if (named) {
        claims.push({
          subject: { kind: 'role', employer: named.employer, title: named.title },
          value: { field: 'dates', start: range.start, end: range.end },
          source: { kind: 'cv', ref },
          quote: own ? line : `${above}\n${line}`,
        });
      }
    }
    above = line;
  }
  return claims;
}
