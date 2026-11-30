// Import from write-ups (FR-11.4): a folder of Markdown files the user keeps
// about their work. Each file becomes one suggested entry: the frontmatter's
// title, link, date and stack, and each list item in the body as a suggested
// fact, with the counts and date ranges in it. No AI, and nothing is saved:
// the user keeps, edits or drops each suggestion (FR-11.6), and only then does
// a fact reach the bank. Every value here is copied from the file as written.

export interface WriteUpFile {
  /** The file's path in the linked folder, kept as the fact's source. */
  name: string;
  text: string;
}

/** A count in a fact, with the word after it, such as "42" and "components". */
export interface SuggestedNumber {
  /** As written, such as "1.8" or "1,200". */
  value: string;
  /** The word or sign after it, such as "components", "%" or "MB". Empty when there is none. */
  unit: string;
}

/** A date range as written, read as months or years. */
export interface SuggestedDates {
  /** As written, such as "Sep 2024 to Mar 2025". */
  text: string;
  /** `YYYY-MM` or `YYYY`. */
  start: string;
  /** `YYYY-MM`, `YYYY` or "present". */
  end: string;
}

export interface SuggestedFact {
  /** The list item's text, as written. */
  text: string;
  /** The heading it sits under, or "" before any heading. */
  heading: string;
  numbers: SuggestedNumber[];
  dates: SuggestedDates[];
}

export interface SuggestedEntry {
  /** The file it came from (the fact's `from.ref`). */
  file: string;
  title: string;
  link: string;
  date: string;
  stack: string[];
  facts: SuggestedFact[];
  /** Date ranges anywhere in the file, list items included. */
  dates: SuggestedDates[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function unquote(value: string): string {
  const text = value.trim();
  const match = /^(["'])(.*)\1$/.exec(text);
  return match ? (match[2] ?? '') : text;
}

/**
 * The small part of YAML frontmatter that write-ups use: `key: value`,
 * a quoted value, an inline list `[a, b]`, and a list of `- item` lines.
 * Anything else is left alone.
 */
export function readFrontmatter(text: string): { fields: Record<string, string | string[]>; body: string } {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return { fields: {}, body: text };
  const fields: Record<string, string | string[]> = {};
  let listKey: string | null = null;
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    // A list item under a key, indented or not.
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && listKey) {
      const list = fields[listKey];
      if (Array.isArray(list)) list.push(unquote(item[1] ?? ''));
      continue;
    }
    const pair = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!pair) {
      listKey = null;
      continue;
    }
    const key = (pair[1] ?? '').toLowerCase();
    const value = (pair[2] ?? '').trim();
    if (value === '') {
      fields[key] = [];
      listKey = key;
    } else if (/^\[.*\]$/.test(value)) {
      fields[key] = value
        .slice(1, -1)
        .split(',')
        .map(unquote)
        .filter((entry) => entry !== '');
      listKey = null;
    } else {
      fields[key] = unquote(value);
      listKey = null;
    }
  }
  return { fields, body: text.slice(match[0].length) };
}

// A month is one of the real names or their short forms, so "marketing" is not March and
// "maybe" is not May. A year is 1900 to 2099, the span findNumbers also takes for a year,
// so two counts joined by "to" ("1200 to 4800") are not a date range.
const MONTH_WORD =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const YEAR = '(?:19|20)\\d{2}';
const POINT = `(?:${MONTH_WORD}\\s+${YEAR}|${YEAR}-(?:0[1-9]|1[0-2])|${YEAR})`;
const RANGE = new RegExp(`\\b(${POINT})\\s*(?:–|—|-|to|until|through)\\s*(${POINT}|present|now|today)\\b`, 'gi');
/** A date written as numbers, such as 2025-03-01 or 2025-03: its parts are not counts. */
const ISO_DATE = new RegExp(`\\b${YEAR}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\\d|3[01]))?\\b`, 'g');
/** Words that join a count to what follows, not name what it counts ("from 90 to 30 seconds"). */
const NOT_A_UNIT = new Set(['to', 'and', 'or', 'of', 'from', 'in', 'on', 'at', 'by', 'for', 'with', 'than', 'a', 'an', 'the', 'per']);

function readPoint(text: string): string {
  // Only a real month name reaches here (MONTH_WORD), and its first three letters name it.
  const word = /^([a-z]+)\.?\s+(\d{4})$/i.exec(text.trim());
  if (word) {
    const month = MONTHS.indexOf((word[1] ?? '').slice(0, 3).toLowerCase()) + 1;
    return `${word[2]}-${String(month).padStart(2, '0')}`;
  }
  const lower = text.trim().toLowerCase();
  return lower === 'now' || lower === 'today' || lower === 'present' ? 'present' : lower;
}

/** The date ranges in a line, such as "Sep 2024 to Mar 2025", "2024-09 – 2025-03" or "2022–present". */
export function findDateRanges(text: string): SuggestedDates[] {
  return [...text.matchAll(RANGE)].map((match) => ({
    text: match[0],
    start: readPoint(match[1] ?? ''),
    end: readPoint(match[2] ?? ''),
  }));
}

/**
 * The counts in a line, each with the word or sign after it. A number inside a
 * date range or a date written as numbers, and a digit inside a word ("D3",
 * "v2", "2.1.0"), are not counts. Nor is any number from 1900 to 2099, which is
 * taken for a year: "Served 2000 customers" gives no count, a trade made so that
 * "in 2024" never becomes one. A joining word after a count ("to", "of") is not
 * its unit. Digits joined by commas or dots are one count, as written: "1,200",
 * "3,5" (a decimal comma), "1,200.50". So each count is a whole number to
 * bank.ts's holdsNumber, which the bank checks a fact's numbers with.
 */
export function findNumbers(text: string): SuggestedNumber[] {
  const blank = (span: string) => ' '.repeat(span.length);
  const plain = text.replace(RANGE, blank).replace(ISO_DATE, blank);
  const found: SuggestedNumber[] = [];
  for (const match of plain.matchAll(/(?<![\w.,])(\d+(?:[.,]\d+)*)(?![\w.,]*\d)(?:\s*(%)|\s+([A-Za-z][A-Za-z-]*)|([A-Za-z]{1,3})\b)?/g)) {
    const value = match[1] ?? '';
    // A year, or a version such as 2.1.0 (two dots or more), is not a count.
    if (/^(19|20)\d{2}$/.test(value) || (value.match(/\./g)?.length ?? 0) > 1) continue;
    // A number glued to a word ("D3") was skipped by the look-behind; "2s" or "50MB" keep their unit.
    const unit = match[2] ?? match[3] ?? match[4] ?? '';
    found.push({ value, unit: NOT_A_UNIT.has(unit.toLowerCase()) ? '' : unit });
  }
  return found;
}

const HEADING = /^#{1,6}\s+(.*?)\s*#*\s*$/;
/** A list item, and the task box it may start with ("[x] "), which is not part of the fact. */
const LIST_ITEM = /^\s{0,3}(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;
const FENCE = /^\s{0,3}(```|~~~)/;

/** One write-up as a suggested entry. Its title falls back to the first heading, then to the file name. */
export function readWriteUp(file: WriteUpFile): SuggestedEntry {
  const { fields, body } = readFrontmatter(file.text);
  const text = (key: string) => {
    const value = fields[key];
    return typeof value === 'string' ? value : '';
  };
  const stackField = fields.stack;
  const stack = Array.isArray(stackField)
    ? stackField
    : typeof stackField === 'string' && stackField
      ? stackField.split(',').map((entry) => entry.trim()).filter(Boolean)
      : [];

  const facts: SuggestedFact[] = [];
  let heading = '';
  let firstHeading = '';
  let open: SuggestedFact | null = null;
  const close = () => {
    if (open) {
      open.numbers = findNumbers(open.text);
      open.dates = findDateRanges(open.text);
      facts.push(open);
    }
    open = null;
  };
  // Lines inside a fenced code block are code, not facts or dates.
  const prose: string[] = [];
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const marker = FENCE.exec(line)?.[1];
    if (marker && (fence === null || fence === marker)) {
      close();
      fence = fence === null ? marker : null;
      continue;
    }
    if (fence !== null) continue;
    prose.push(line);
    const title = HEADING.exec(line);
    if (title) {
      close();
      heading = title[1] ?? '';
      if (!firstHeading) firstHeading = heading;
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      close();
      open = { text: (item[1] ?? '').trim(), heading, numbers: [], dates: [] };
      continue;
    }
    // An indented line goes on with the item above it; anything else ends it.
    if (open && /^\s{2,}\S/.test(line)) (open as SuggestedFact).text += ` ${line.trim()}`;
    else close();
  }
  close();

  const fileName = file.name.split('/').pop() ?? file.name;
  return {
    file: file.name,
    title: text('title') || firstHeading || fileName.replace(/\.md$/i, ''),
    link: text('link'),
    date: text('date'),
    stack,
    facts,
    dates: findDateRanges(prose.join('\n')),
  };
}

/** Every `*.md` file as a suggested entry, in file-name order. Other files are skipped. */
export function importWriteUps(files: readonly WriteUpFile[]): SuggestedEntry[] {
  return files
    .filter((file) => /\.md$/i.test(file.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(readWriteUp);
}
