// Claims read from sources, for conflicts (FR-11.7, AC-11.3). A claim is made
// only where the words tie a value to a role without guessing. Anything less
// gives no claim at all: a missed claim shows nothing, a guessed one would show
// a conflict nobody's sources hold.
//
// From a write-up, a sentence gives a claim when it holds exactly one date
// range and exactly one employer. An employer is a name of up to four words,
// each starting with a capital or a digit, right after "at", and it must end at
// "from", "since", "between", a comma, a bracket, the range itself or the
// sentence's end. The word right before that "at" must be a work verb
// (worked, joined, hired, …) or a role noun (engineer, designer, founder, …). So
// "I was a frontend engineer at Acme from Sep 2024 to Mar 2025." and "I worked
// at Acme" give Acme, while "at scale", "at night", "spoke at Google Cloud Next",
// "was hosted at Vercel" and "a student at Lakeside University" give nothing.
// "I was at Acme from …" gives nothing too: a missed claim is the cheaper error.
// A stated limit: the role noun may be someone else's ("I met the lead designer
// at Figma Config from 2023 to 2024" gives a claim), since code can't tell whose
// role it is. The claim names no title: bank-conflicts.ts ties it to a role only
// when one role at that employer is in play. Fenced code is skipped.
//
// From a CV's text, a line gives a claim when it holds exactly one date range
// and its words before the range read "Title at Employer", or two parts joined
// by a comma or a spaced dash (—, –, -). For the two-part forms, the part that
// holds a job-title word ("engineer", "designer", "developer", …) is the title,
// so "Acme — Frontend Engineer" reads as well as "Frontend Engineer — Acme".
// When both parts hold one, or neither does, the order can't be known and the
// line gives no claim: a stated limit, as is a title with none of those words.
// A line may also read "range, then Title, Employer". A line that holds only a
// range and punctuation reads the line right above or right below it, in the
// same section: the one that reads as a title and employer, when the other side
// holds nothing that could be a role and no other dates line took it. A plain
// line that doesn't read as a role ("Barista, Cafe Uno", whose title has none of
// the job-title words) could still be the one the dates belong to, so it blocks
// the pairing. Then the section's layout (dates above their titles, or below)
// decides, learned from its other dates lines, and when that is unknown or mixed,
// or its side doesn't read as a role, the line gives no claim. No title or employer
// may hold a date or "present". A line with three parts ("Senior Engineer,
// Platform, Acme") is read as its first two, a stated limit: code can't tell a
// team from an employer. The employer ends at the next comma, "·", "|" or "(", so a place after it
// ("Acme, Lisbon") is left out. Lines under a heading such as Education,
// Projects or Awards give no claim, since a degree or a project written the
// same way is not a role. Before any heading, lines are read. A list item whose
// words are such a section name ("- Education", "2. Education", as a Word file's
// numbered or bulleted heading reads) counts as that heading, so "- Projects"
// written as an item under a job also starts a section: a stated limit, on the
// safe side.
//
// A list item is a line that starts with "-", "*", "•" or "+", or with a number
// of 1 to 3 digits and "." or ")", then white space (`LIST_MARK`); so "2024.
// Moved", "1.5 years" and "10.000 users" are not. A list item with no range is
// never read as the role a dates line belongs to, and never blocks a pairing.
// One with its range on its line is read like any line, its mark taken off
// ("1. Engineer at Acme, 2020 – 2022" gives the title Engineer). So a job line
// written as a list item with its dates on the next line ("1. Engineer at Acme"
// over "2020 – 2022") gives no claim: a stated limit, since a numbered fact
// ("1. Worked with the head doctor, Ward 5") can read as a title and employer.
//
// A claim's quote is the sentence or line(s) exactly as the source has them.
// Months are months only when written as months ("Aug 2024" is 2024-08); a year
// stays a year, and "now" or "present" is present. A single date with no range
// gives no claim.

import type { Claim } from './bank-conflicts';
import { findDateRanges, writeUpText, type SuggestedDates, type WriteUpFile } from './write-ups';

const FENCE = /^\s{0,3}(```|~~~)/;
/** The word right before "at" must be one of these: a work verb or a role noun. */
const WORK_WORD =
  /^(work|worked|working|joined|employed|hired|interned|contracted|consulted|engineer|developer|designer|programmer|manager|intern|consultant|contractor|analyst|architect|scientist|researcher|founder|co-founder|director|cto|ceo)$/i;
/** Up to four words, each starting with a capital or a digit. */
const NAME = /^([A-Z0-9][\w&'-]*(?:[ \t]+[A-Z0-9][\w&'-]*){0,3})/;
const NAME_END = /^(?:from\b|since\b|between\b|[,;.()]|$)/i;

/** The employers named after "at" in a sentence, by the rule at the top of this file. */
export function employersAfterAt(sentence: string, range: SuggestedDates): string[] {
  const found: string[] = [];
  const names = new Set<string>();
  for (const match of sentence.matchAll(/\bat\s+/g)) {
    const at = match.index ?? 0;
    const before = /([\w-]+)\W*$/.exec(sentence.slice(0, at))?.[1] ?? '';
    if (!WORK_WORD.test(before)) continue;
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
  const { text: body } = writeUpText(file);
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

const SKIP_SECTION =
  /^(education|schools?|degrees?|qualifications|certifications?|courses|awards?|honou?rs|projects?|publications|skills|technical skills|key skills|core skills|languages|interests|volunteering|references)$/i;
/**
 * The headings of a skills section, which `cvSkills` (core/cv-import.ts) reads. Only names that are never a line under
 * one job: "Tools" or "Technologies" under a job would end the experience section for every job after it, so those are
 * read by cvSkills alone and never start a section here.
 */
export const SKILLS_SECTION = /^(skills|technical skills|key skills|core skills)$/i;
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
/** A date or "present" in a title or an employer means the words were read from the wrong place. */
const HOLDS_DATE = /\b(?:19|20)\d{2}\b|\bpresent\b|\bnow\b/i;

/** The title and employer in a CV line's words, by the rule at the top of this file, or null. */
export function titleAndEmployer(words: string, needsTitleWord = false): { title: string; employer: string } | null {
  const head = words.replace(LIST_MARK, '').replace(/[\s,·|(–—-]+$/, '').replace(/^[\s,·|)–—-]+/, '').trim();
  if (findDateRanges(head).length > 0) return null;
  let title = '';
  let employer = '';
  const dash = /\s+[—–-]\s+/.exec(head);
  const at = head.lastIndexOf(' at ', dash ? dash.index : head.length);
  const comma = head.indexOf(',');
  if (at > 0) {
    // "Title at Employer", read in that order, even when a dash or a place follows ("Engineer at Acme - London").
    title = head.slice(0, at).trim();
    employer = firstPart(head.slice(at + 4).split(/\s+[—–-]\s+/)[0] ?? '');
  } else {
    let left = '';
    let right = '';
    if (dash) {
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
    const leftTitle = TITLE_WORD.test(left);
    const rightTitle = TITLE_WORD.test(right);
    if (leftTitle === rightTitle) return null;
    title = leftTitle ? left : right;
    employer = leftTitle ? right : firstPart(left);
  }
  if (!title || !employer || title.length > 80 || employer.length > 80 || !/^[A-Z0-9]/.test(employer)) return null;
  if (HOLDS_DATE.test(title) || HOLDS_DATE.test(employer)) return null;
  // A neighbour line is read as a role only when its title holds a job-title word: "Worked closely with the team at
  // Stripe" is a description, not a role, whatever the at-rule makes of it.
  if (needsTitleWord && !TITLE_WORD.test(title)) return null;
  return { title, employer };
}

/** One line of a CV's text, as `cvRoles` reads it. */
export interface CvLine {
  /** The line as the file has it, with no line ending. */
  raw: string;
  reading: boolean;
  /** Which section the line is in, so a neighbour in another section is never read. */
  section: number;
  /** A section name: a heading line, or a list item whose words are one ("- Education"). */
  heading: boolean;
  /** A list item: a line `LIST_MARK` matches ("-", "*", "•", "+", "1." or "1)", then white space). */
  bullet: boolean;
  range: SuggestedDates | null;
  /** The words on a line with a range, besides the range: before it, or after it when nothing comes before. */
  words: string;
  /** Title and employer read from a line with no range. */
  named: { title: string; employer: string } | null;
  /**
   * A line with no range that isn't blank, a heading or a bullet, and doesn't
   * read as a title and employer: it may still be the role a dates line belongs
   * to ("Barista, Cafe Uno"), so it blocks a pairing rather than being skipped.
   */
  plain: boolean;
}

type Named = { title: string; employer: string };

/** A role read from a CV's text: its title, employer and dates, and the lines it was read from. */
export interface CvRole {
  /** The line that holds the range. */
  at: number;
  /** Every line the role was read from, in order: the dates line, and the neighbour that names the role when there is one. */
  lines: number[];
  title: string;
  employer: string;
  range: SuggestedDates;
  /** The line or lines, exactly as the source has them. */
  quote: string;
}

/**
 * A list item's mark, on the trimmed line: "-", "*", "•" or "+", or a number of 1 to 3 digits with "." or ")", then
 * white space. So "2024. Moved", "1.5 years" and "10.000 users" are not list items.
 */
export const LIST_MARK = /^(?:[-*•+]|\d{1,3}[.)])\s+/;
/** A numbered list item's mark: "1." or "1)". */
export const NUMBER_MARK = /^\d{1,3}[.)]\s+/;

/** A CV's lines, and the roles read from them by the rule at the top of this file, in the order of their dates lines. */
export function cvRoles(text: string): { lines: CvLine[]; roles: CvRole[] } {
  const lines: CvLine[] = [];
  let reading = true;
  let section = 0;
  for (const raw of text.split(/\n/)) {
    const line = raw.replace(/\r$/, '');
    const trimmed = line.trim();
    const bullet = LIST_MARK.test(trimmed);
    // A list item whose words are a section name is that heading: a Word file may number or bullet its headings.
    const name = trimmed ? (heading(trimmed) ?? (bullet ? heading(trimmed.replace(LIST_MARK, '').trim()) : null)) : null;
    if (name) {
      reading = !SKIP_SECTION.test(name);
      section += 1;
      lines.push({ raw: line, reading, section, heading: true, bullet, range: null, words: '', named: null, plain: false });
      continue;
    }
    const ranges = trimmed ? findDateRanges(trimmed) : [];
    // A line with two ranges or more is neither a role's dates nor a neighbour's title.
    const range = ranges.length === 1 ? (ranges[0] as SuggestedDates) : null;
    let words = '';
    if (range) {
      const at = trimmed.indexOf(range.text);
      const before = trimmed.slice(0, at).replace(/[\s,·|(–—-]+$/, '').trim();
      const after = trimmed.slice(at + range.text.length).replace(/^[\s,·|)–—-]+/, '').trim();
      words = before || after;
    }
    // A list item with no range is never a role's neighbour: it is neither read as one nor blocks a pairing.
    const named = ranges.length === 0 && trimmed && !bullet ? titleAndEmployer(trimmed, true) : null;
    const plain = ranges.length === 0 && trimmed !== '' && !bullet && !named;
    lines.push({ raw: line, reading, section, heading: false, bullet, range, words, named, plain });
  }

  const roles: CvRole[] = [];
  const used = new Set<number>();
  const layout = new Map<number, Set<'above' | 'below'>>();
  const add = (at: number, named: Named, quote: string, read: number[]) => {
    const range = (lines[at] as CvLine).range as SuggestedDates;
    roles.push({ at, lines: read, title: named.title, employer: named.employer, range, quote });
  };

  // Lines that carry their own title and employer beside their range.
  const datesOnly: number[] = [];
  lines.forEach((line, at) => {
    if (!line.reading || !line.range) return;
    if (!line.words) {
      datesOnly.push(at);
      return;
    }
    const named = titleAndEmployer(line.words);
    if (named) add(at, named, line.raw, [at]);
  });

  // A line that is only dates reads the line right above or right below it, in the same section. Each side is
  // "parsed" (it reads as a title and employer, and no other dates line took it), "plain" (it could be the role
  // but doesn't read as one) or "none". A parsed side is taken at once only when the other side is none, and the
  // section's layout is noted. Otherwise the line waits, and the section's layout picks the side, if the layout is
  // one way only. A side that isn't parsed then gives no claim, so dates are never moved past a role code can't read.
  const side = (at: number, step: -1 | 1): 'parsed' | 'plain' | 'none' => {
    const near = at + step;
    const line = lines[near];
    if (!line || line.section !== (lines[at] as CvLine).section || used.has(near)) return 'none';
    return line.named ? 'parsed' : line.plain ? 'plain' : 'none';
  };
  const neighbour = (at: number, step: -1 | 1) => (side(at, step) === 'parsed' ? at + step : -1);
  const take = (at: number, near: number, side: 'above' | 'below') => {
    used.add(near);
    const self = lines[at] as CvLine;
    const other = lines[near] as CvLine;
    if (side === 'above') add(at, other.named as Named, `${other.raw}\n${self.raw}`, [near, at]);
    else add(at, other.named as Named, `${self.raw}\n${other.raw}`, [at, near]);
    layout.set(self.section, (layout.get(self.section) ?? new Set<'above' | 'below'>()).add(side));
  };
  const waiting: number[] = [];
  for (const at of datesOnly) {
    const above = side(at, -1);
    const below = side(at, 1);
    if (above === 'parsed' && below === 'none') take(at, at - 1, 'above');
    else if (below === 'parsed' && above === 'none') take(at, at + 1, 'below');
    else if (above !== 'none' || below !== 'none') waiting.push(at);
  }
  for (const at of waiting) {
    const sides = layout.get((lines[at] as CvLine).section);
    if (!sides || sides.size !== 1) continue;
    const side = [...sides][0] as 'above' | 'below';
    const near = neighbour(at, side === 'above' ? -1 : 1);
    if (near >= 0) take(at, near, side);
  }
  return { lines, roles: roles.sort((a, b) => a.at - b.at) };
}

/** Role-date claims from a CV's text (see the top of this file). `ref` names the file. */
export function cvClaims(text: string, ref: string): Claim[] {
  return cvRoles(text).roles.map((role) => ({
    subject: { kind: 'role', employer: role.employer, title: role.title },
    value: { field: 'dates', start: role.range.start, end: role.range.end },
    source: { kind: 'cv', ref },
    quote: role.quote,
  }));
}
