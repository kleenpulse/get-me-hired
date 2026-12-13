// Import from a CV (FR-11.5). Part 1: each role the CV's text gives, with its
// dates, as a suggested entry, and the list items right under it as its
// suggested facts. Part 2a (below `cvEntries`): the skills it lists and the web
// addresses it holds, as suggested skills and person links. No AI and nothing is sent: the roles are the ones
// `cvRoles` reads for conflicts (core/claims.ts), so a role the conflict check
// can't read is no suggestion either. The user keeps, edits or drops each fact
// (FR-11.6); nothing here reaches the bank.
//
// A role's facts are one unbroken run of list items ("-", "*", "•" or "+", or a
// number of 1 to 3 digits with "." or ")", then white space: `LIST_MARK` in
// core/claims.ts; at any indent; a sub-item is an item of its own) right after
// the role's own lines. Blank lines and lone marks ("-", "3.") are passed over,
// and a line indented by 2 spaces or more goes on with the item above it. The
// first other line closes the role and nothing after it is taken: a plain line,
// a heading, a line another role was read from, or a line that is not a list
// item and holds dates or reads as a title and employer, indented or not. So a
// job the code can't read ("Barista, Cafe Uno · 2018 – 2019") never gives its
// items to the role above it. A numbered item closes the role too, as the same
// line without its number would, when it holds dates or its words read as a
// title and employer; and so does a numbered item after "-", "*", "•" or "+"
// items at their indent or less, since it starts a new list: in "numbered jobs,
// bulleted facts", "2. Barista, Cafe Uno" is the next job. Stated costs: a
// numbered fact with dates in it ("2. Ran the 2020 – 2021 migration.") ends the
// run there, as does a numbered fact that reads as "… engineer at Acme", or a
// numbered list after a bulleted one at the same indent. Stated limits: a role
// with a plain line between its own lines and its list ("Lisbon, Portugal", a
// one-line description) gives no facts; when jobs are themselves list items, a
// job the code can't read is taken as facts of the role above: a bulleted one
// with its items ("- Barista, Cafe Uno · 2018 – 2019"), and a numbered one in a
// numbered run, with its dates on the next line, as one fact ("2. Barista, Cafe
// Uno"; the dates line then closes the role); an indented line that starts
// with a number and "." ("  12. Then led it.") is a sub-item, not a
// continuation; and a numbered job line with its dates on the next line is no
// role (core/claims.ts).
//
// A fact's words are the file's own: the line, trimmed, with only its list mark
// taken off, and a continuation line joined to it with one space.

import { nameKey, ownsTag, type Bank, type SkillGroup } from './bank';
import { addSkill, type EditResult } from './bank-edit';
import { cvRoles, LIST_MARK, NUMBER_MARK, SKILLS_SECTION, titleAndEmployer } from './claims';
import { bareAddress, NAMED_HOST, webAddress } from './web-address';
import { findDateRanges, findNumbers, type SuggestedEntry, type SuggestedFact } from './write-ups';

/** The roles in a CV's text as suggested entries, in the CV's order. `ref` names the file. */
export function cvEntries(text: string, ref: string): SuggestedEntry[] {
  const { lines, roles } = cvRoles(text);
  const taken = new Set(roles.flatMap((role) => role.lines));
  return roles.map((role) => {
    const last = Math.max(...role.lines);
    const section = lines[last]?.section;
    const texts: string[] = [];
    let open: string | null = null;
    // This role's first list item: its indent, and whether its mark is a number.
    let first: { indent: number; numbered: boolean } | null = null;
    for (let at = last + 1; at < lines.length; at++) {
      const line = lines[at];
      if (!line || line.section !== section || line.heading || taken.has(at)) break;
      // A line that is only a mark (an empty list item, as a web page's empty <li> reads) is passed over as blank.
      if (/^(?:[-*•+]|\d{1,3}[.)])?$/.test(line.raw.trim())) {
        if (open !== null) texts.push(open);
        open = null;
        continue;
      }
      // A list item at any indent is its own item, a sub-item included.
      if (line.bullet) {
        const trimmed = line.raw.trim();
        const numbered = NUMBER_MARK.test(trimmed);
        const indent = line.raw.length - line.raw.trimStart().length;
        // A numbered item that could be a job closes the role, as the same line without its number does: one that
        // holds dates, or whose words read as a title and employer. So does a number after "-", "*", "•" or "+" items,
        // at their indent or less: a new list, as a job the code can't read starts in "numbered jobs, bulleted facts".
        if (
          numbered &&
          (findDateRanges(line.raw).length > 0 ||
            titleAndEmployer(trimmed, true) !== null ||
            (first !== null && !first.numbered && indent <= first.indent))
        ) {
          break;
        }
        first ??= { indent, numbered };
        if (open !== null) texts.push(open);
        open = trimmed.replace(LIST_MARK, '');
        continue;
      }
      // A line that could be a job closes the role, indented or not: one that holds dates, or one that reads as a
      // title and employer. So an unread job's line never joins the item above it.
      if (line.named || findDateRanges(line.raw).length > 0) break;
      if (open !== null && /^\s{2,}\S/.test(line.raw)) {
        open += ` ${line.raw.trim()}`;
        continue;
      }
      break;
    }
    if (open !== null) texts.push(open);
    const facts: SuggestedFact[] = texts
      .filter((fact) => fact !== '')
      .map((fact) => ({ text: fact, heading: '', numbers: findNumbers(fact), dates: findDateRanges(fact) }));
    return {
      file: ref,
      title: `${role.title}, ${role.employer}`,
      link: '',
      date: '',
      stack: [],
      facts,
      dates: [role.range],
      from: 'cv',
      role: { employer: role.employer, title: role.title },
    };
  });
}

// ---- Skills (FR-11.5, part 2a, FRD D31) ----
//
// A skill is read from two places, and nowhere else:
// - A skills section: the lines under a heading `SKILLS_SECTION` names ("Skills", "Technical Skills", "Key Skills",
//   "Core Skills"), up to the next heading.
// - A stack label, where roles or skills are read: a line that is only "Tech stack", "Stack", "Technologies", "Tools"
//   or "Tools and technologies" (a list mark and a trailing colon allowed) starts a run of the list items right after
//   it, which ends at the first line that is blank, a heading, a line a role was read from, or not a list item; a line
//   "Stack: React, Go" gives its items at once. These names never start a section (core/claims.ts), since they are
//   often a line under one job, and a section would end the jobs after it.
// Each line, list mark off, is "Label: items" when the part before the first colon (with a space or the end after it)
// is 1 to 3 words with no digit; else the whole line is items. Items split on , ; · | •, never on "/", so "CI/CD"
// stays whole, and lose a trailing full stop. An item is a skill only with 1 to 4 words, at most 60 characters, and no
// "://", "www." or "@"; "etc" and "and more" are dropped. Stated limits: "and" never splits ("React and Vue" is one
// skill), and a short phrase is taken as written ("Proficient in Python", "Python (5 years)"): the user keeps or drops
// each, and can rename one on the Skills tab. A spoken-languages line under Skills ("Languages: English, French") reads
// as language skills. The group comes from a label only (by `groupOf`), or is null for the user to pick. In a skills
// section, a label alone with its colon ("Frameworks:") is a sub-label: no skill, and the group of the lines under it
// up to a blank line, where their own label names none. A line with no colon is always items, so "Frameworks" written
// alone is a skill the user drops. Stated: a "Languages" line on its own is a section heading (core/claims.ts), so the
// lines under it are not read as skills; a "Skill: level" line ("Python: Expert", "SQL: 5 years") gives the level as
// the skill, since its label is read as a label.
//
// A run written as list items under a job ("- Technologies:", then "- React, Next.js") is read both ways: the job's
// fact run takes its items as facts too (part 1's rule). Both are suggestions and nothing is preselected.

/** A skill a CV lists, with the group its label says, if any, and the line it was read from. */
export interface SuggestedSkill {
  name: string;
  group: SkillGroup | null;
  quote: string;
}

/** A stack label: never a section heading, since it is often one job's line. */
const STACK_LABEL = /^(tech stack|stack|technologies|tools|tools and technologies)$/i;
const SEPARATOR = /[,;·|•]/;
const DROPPED = /^(etc|and more)$/i;

/** The group a label names, by its words, first match in this order; else null. */
export function groupOf(label: string): SkillGroup | null {
  const text = label.toLowerCase();
  if (/language/.test(text)) return 'language';
  if (/framework|librar/.test(text)) return 'framework';
  if (/tool/.test(text)) return 'tool';
  if (/platform|cloud|infra|devops/.test(text)) return 'platform';
  if (/practice|method/.test(text)) return 'practice';
  return null;
}

/** "Label: items", when the label is 1 to 3 words with no digit. */
function labelled(words: string): { label: string; rest: string } | null {
  const match = /^([^:]+):(?:\s+(.*))?$/.exec(words);
  if (!match) return null;
  const label = (match[1] ?? '').trim();
  const count = label.split(/\s+/).length;
  if (!label || /\d/.test(label) || count > 3) return null;
  return { label, rest: (match[2] ?? '').trim() };
}

function items(text: string): string[] {
  return text
    .split(SEPARATOR)
    .map((item) => item.trim().replace(/\.$/, '').trim())
    .filter((item) => {
      if (!item || DROPPED.test(item) || item.length > 60 || /:\/\/|www\.|@/i.test(item)) return false;
      return item.split(/\s+/).length <= 4;
    });
}

/** A heading line's words, as `heading()` in core/claims.ts reads them, with a list mark off too. */
const sectionName = (trimmed: string) => trimmed.replace(LIST_MARK, '').replace(/^#{1,6}\s+/, '').replace(/:$/, '').trim();

/** The skills a CV's text lists, by the rules above, in the CV's order, each name once (case and spacing aside). */
export function cvSkills(text: string): SuggestedSkill[] {
  const { lines, roles } = cvRoles(text);
  const roleLines = new Set(roles.flatMap((role) => role.lines));
  const found: SuggestedSkill[] = [];
  const take = (names: string[], group: SkillGroup | null, quote: string) => {
    for (const name of names) {
      const key = nameKey(name);
      const known = found.find((skill) => nameKey(skill.name) === key);
      // A repeat keeps the first; a group a later label names fills one the first had none of.
      if (known) {
        if (known.group === null && group !== null) known.group = group;
        continue;
      }
      found.push({ name, group, quote });
    }
  };
  let inSkills = false;
  let run: { group: SkillGroup | null } | null = null;
  // A sub-label in a skills section ("Frameworks", "Cloud:"): the group for the lines under it, up to a blank line.
  let sub: SkillGroup | null = null;
  lines.forEach((line, at) => {
    const trimmed = line.raw.trim();
    if (line.heading) {
      inSkills = SKILLS_SECTION.test(sectionName(trimmed));
      run = null;
      sub = null;
      return;
    }
    if (!trimmed || roleLines.has(at)) {
      run = null;
      sub = null;
      return;
    }
    if (!line.reading && !inSkills) return;
    const words = trimmed.replace(LIST_MARK, '').trim();
    const name = words.replace(/:$/, '').trim();
    if (STACK_LABEL.test(name)) {
      run = { group: groupOf(name) };
      return;
    }
    const label = labelled(words);
    if (label && STACK_LABEL.test(label.label)) {
      run = null;
      take(items(label.rest), groupOf(label.label), line.raw);
      return;
    }
    if (run) {
      if (line.bullet) {
        take(items(words), run.group, line.raw);
        return;
      }
      run = null;
    }
    if (!inSkills) return;
    // A label alone, with its colon ("Frameworks:"), is a sub-label, never a skill. A line with no colon is always
    // items: "DevOps" or "Cloud platforms" one per line are skills, and give no group to the lines after them.
    if (label && label.rest === '') {
      sub = groupOf(label.label);
      return;
    }
    if (label) take(items(label.rest), groupOf(label.label) ?? sub, line.raw);
    else take(items(words), sub, line.raw);
  });
  return found;
}

/** Whether the bank already has this skill, by its name or another name (case and spacing aside). */
export function skillHeld(bank: Bank, name: string): boolean {
  return bank.skills.some((skill) => ownsTag(skill, name));
}

/** Adds each skill with its group, all or nothing: the first refusal comes back and the bank passed in is unchanged. */
export function addSkills(bank: Bank, rows: readonly { name: string; group: SkillGroup }[]): EditResult {
  if (rows.length === 0) return { kind: 'invalid', code: 'empty', problem: 'Keep at least one skill to add.' };
  let result: EditResult = { kind: 'ok', bank };
  for (const row of rows) {
    if (result.kind !== 'ok') break;
    result = addSkill(result.bank, row);
  }
  return result.kind === 'ok' ? { kind: 'ok', bank: result.bank, count: rows.length } : result;
}

// ---- Links (FR-11.5, part 2a, FRD D31) ----
//
// A word of the text (split on space, "|", "·" and "•", with brackets, quotes and end punctuation taken off) is an
// address only when it starts with http://, https:// or www., passes `webAddress` and has a named host. So "Node.js",
// "Node.js/Express", "ASP.NET/MVC", a bare "ada.dev" or "code.example/ada" and an email are never links (stated: a bare
// address printed with neither in a text or web-page CV is missed). A Word file's link targets are read too, when they
// start with http:// or https://; a web page's anchors give only their printed words (stated). One link per
// `bareAddress`: the text's first, in its order, then the targets the text doesn't print. Every address is suggested,
// a company's too: the user keeps only their own.

/** A web address a CV holds: `url` as `webAddress` gives it, `show` the word as printed, or '' for a link target only. */
export interface SuggestedLink {
  url: string;
  show: string;
}

const ADDRESS_START = /^(?:https?:\/\/|www\.)/i;

/** The web addresses in a CV's text and its link targets, by the rules above. */
export function cvLinks(text: string, targets: readonly string[] = []): SuggestedLink[] {
  const found: SuggestedLink[] = [];
  const seen = new Set<string>();
  const add = (word: string, show: string) => {
    const href = webAddress(word);
    if (!href || !NAMED_HOST.test(new URL(href).hostname)) return;
    const key = bareAddress(href);
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ url: href, show });
  };
  for (const word of text.split(/[\s|·•]+/)) {
    const token = word.replace(/^[([<"'“‘]+/, '').replace(/[)\]>"'”’.,;:!?]+$/, '');
    if (ADDRESS_START.test(token)) add(token, token);
  }
  for (const target of targets) {
    if (/^https?:\/\//i.test(target.trim())) add(target.trim(), '');
  }
  return found;
}

/** Whether the person already has this address among their links, by `bareAddress`. */
export function linkHeld(bank: Bank, url: string): boolean {
  const href = webAddress(url);
  if (!href) return false;
  return bank.person.links.some((link) => {
    const held = webAddress(link.url);
    return held !== null && bareAddress(held) === bareAddress(href);
  });
}
