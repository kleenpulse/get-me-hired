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
    const item = /^\s+-\s+(.*)$/.exec(line);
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

const MONTH_WORD = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const POINT = `(?:${MONTH_WORD}\\s+\\d{4}|\\d{4}-(?:0[1-9]|1[0-2])|\\d{4})`;
const RANGE = new RegExp(`\\b(${POINT})\\s*(?:–|—|-|to|until|through)\\s*(${POINT}|present|now|today)\\b`, 'gi');

function readPoint(text: string): string {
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
 * The counts in a line, each with the word or sign after it. A year (1900 to
 * 2099), a number inside a date range, and a digit inside a word ("D3", "v2")
 * are not counts.
 */
export function findNumbers(text: string): SuggestedNumber[] {
  const plain = text.replace(RANGE, (range) => ' '.repeat(range.length));
  const found: SuggestedNumber[] = [];
  for (const match of plain.matchAll(/(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?![\w.]*\d)(?:\s*(%)|\s+([A-Za-z][A-Za-z-]*)|([A-Za-z]{1,3})\b)?/g)) {
    const value = match[1] ?? '';
    if (/^(19|20)\d{2}$/.test(value)) continue;
    // A number glued to a word ("D3") was skipped by the look-behind; "2s" or "50MB" keep their unit.
    found.push({ value, unit: match[2] ?? match[3] ?? match[4] ?? '' });
  }
  return found;
}

const HEADING = /^#{1,6}\s+(.*?)\s*#*\s*$/;
const LIST_ITEM = /^\s{0,3}(?:[-*+]|\d{1,3}[.)])\s+(.*)$/;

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
  for (const line of body.split(/\r?\n/)) {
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
    dates: findDateRanges(body),
  };
}

/** Every `*.md` file as a suggested entry, in file-name order. Other files are skipped. */
export function importWriteUps(files: readonly WriteUpFile[]): SuggestedEntry[] {
  return files
    .filter((file) => /\.md$/i.test(file.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(readWriteUp);
}
