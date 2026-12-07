// Import from a CV (FR-11.5, part 1): each role the CV's text gives, with its
// dates, as a suggested entry, and the list items right under it as its
// suggested facts. No AI and nothing is sent: the roles are the ones
// `cvRoles` reads for conflicts (core/claims.ts), so a role the conflict check
// can't read is no suggestion either. The user keeps, edits or drops each fact
// (FR-11.6); nothing here reaches the bank.
//
// A role's facts are one unbroken run of list items ("-", "*", "•" or "+" and a
// space, at any indent; a sub-item is an item of its own) right after the
// role's own lines. Blank lines are passed over, and a line indented by 2
// spaces or more goes on with the item above it. The first other line closes
// the role and nothing after it is taken: a plain line, a heading, a line
// another role was read from, or a line that is not a list item and holds dates
// or reads as a title and employer, indented or not. So a job the code can't
// read ("Barista, Cafe Uno · 2018 – 2019") never gives its items to the role
// above it. Stated limits: a role with a plain line between its own lines and
// its list ("Lisbon, Portugal", a one-line description) gives no facts; when
// jobs are themselves list items, a job the code can't read is taken, with its
// items, as facts of the role above; and numbered items in a text or web-page
// CV ("1. Rebuilt…") are not list items, so such a role gives no facts (a Word
// file's numbered list is marked as a list).
//
// A fact's words are the file's own: the line, trimmed, with only its list mark
// taken off, and a continuation line joined to it with one space.

import { cvRoles } from './claims';
import { findDateRanges, findNumbers, type SuggestedEntry, type SuggestedFact } from './write-ups';

/** A list item's mark, on the trimmed line: the same test `cvRoles` makes. */
const MARK = /^[-*•+]\s+/;

/** The roles in a CV's text as suggested entries, in the CV's order. `ref` names the file. */
export function cvEntries(text: string, ref: string): SuggestedEntry[] {
  const { lines, roles } = cvRoles(text);
  const taken = new Set(roles.flatMap((role) => role.lines));
  return roles.map((role) => {
    const last = Math.max(...role.lines);
    const section = lines[last]?.section;
    const texts: string[] = [];
    let open: string | null = null;
    for (let at = last + 1; at < lines.length; at++) {
      const line = lines[at];
      if (!line || line.section !== section || line.heading || taken.has(at)) break;
      // A line that is only a mark (an empty list item, as a web page's empty <li> reads) is passed over as blank.
      if (/^[-*•+]?$/.test(line.raw.trim())) {
        if (open !== null) texts.push(open);
        open = null;
        continue;
      }
      // A list item at any indent is its own item, a sub-item included.
      if (line.bullet) {
        if (open !== null) texts.push(open);
        open = line.raw.trim().replace(MARK, '');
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
