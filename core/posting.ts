// posting.md (FRD §11.1, FR-12.3): a job post kept exactly as received, so
// later steps read this copy even when the post is taken down. A short header
// holds the link, where it came from (an ATS's API or a paste) and when, and
// the text follows as it came, byte for byte.
//
// "As received" means the text the app received as text: a paste exactly as
// pasted, or for a post read from an ATS, the text code made from its fields
// (html-text.ts, for HTML). The HTML itself is not kept: no screen ever needs
// it, and a post is data, never instructions (NFR-4). Nothing is summarised.
// The link is kept in its checked form (https:// added when none was written,
// characters a link can't hold encoded): the address the user gave, made safe
// to show as a link. Reading a file checks its link by the same rule.

import { webAddress } from './web-address';
import { readFrontmatter } from './write-ups';

export const POSTING_SOURCES = ['greenhouse', 'ashby', 'lever', 'paste'] as const;
export type PostingSource = (typeof POSTING_SOURCES)[number];

export interface Posting {
  /** The link the user gave, or "" for a paste with none. */
  link: string;
  source: PostingSource;
  /** When it was received, as an ISO date-time. */
  receivedAt: string;
  /** The job's text, exactly as received. */
  text: string;
  /**
   * Set when the app changed the text or the link to delete a person (FR-9.5):
   * how many times, and the last date (YYYY-MM-DD). A posting with it is no
   * longer "as received", and a screen says so.
   */
  changed?: { count: number; on: string };
}

export type PostingRead = { kind: 'ok'; posting: Posting } | { kind: 'invalid'; problem: string };

/** One line, with nothing that would end or change the header. */
const oneLine = (value: string) => !/[\r\n]/.test(value);

/** Writes posting.md. Refuses a header value that would break the header, rather than change it. */
export function writePostingMd(posting: Posting): string {
  if (!oneLine(posting.link) || !oneLine(posting.receivedAt)) throw new Error('A posting link or time must be one line.');
  // The link is quoted, so a ":" or a "#" in it can't be read as part of the header.
  // Written only when set, so a posting the app never changed is byte for byte what it was.
  const changed = posting.changed ? `changed_count: ${posting.changed.count}\nchanged_on: ${posting.changed.on}\n` : '';
  return `---\nlink: "${posting.link.replace(/"/g, '%22')}"\nsource: ${posting.source}\nreceived_at: ${posting.receivedAt}\n${changed}---\n\n${posting.text}`;
}

/** Reads posting.md. The text is everything after the header and its one blank line, as written. */
export function readPostingMd(file: string): PostingRead {
  const { fields, body } = readFrontmatter(file);
  if (body === file) return { kind: 'invalid', problem: 'posting.md has no header.' };
  const value = (key: string) => (typeof fields[key] === 'string' ? (fields[key] as string) : '');
  const source = value('source');
  if (!(POSTING_SOURCES as readonly string[]).includes(source)) return { kind: 'invalid', problem: `"${source}" is not a source this app knows.` };
  const receivedAt = value('received_at');
  if (Number.isNaN(Date.parse(receivedAt))) return { kind: 'invalid', problem: `"${receivedAt}" is not a time.` };
  // A file may come from a folder or a backup that isn't the app's own: its link is checked by newPosting's rule.
  const link = value('link');
  if (link ? webAddress(link) === null : source !== 'paste') {
    return { kind: 'invalid', problem: link ? `"${link}" is not an http or https address.` : 'A post read from an ATS needs its link.' };
  }
  const text = body.startsWith('\r\n') ? body.slice(2) : body.startsWith('\n') ? body.slice(1) : body;
  const count = value('changed_count');
  const on = value('changed_on');
  if (!count && !on) return { kind: 'ok', posting: { link, source: source as PostingSource, receivedAt, text } };
  if (!/^[1-9]\d{0,5}$/.test(count) || !/^\d{4}-\d{2}-\d{2}$/.test(on)) {
    return { kind: 'invalid', problem: 'posting.md says it was changed, but not how many times or when.' };
  }
  return { kind: 'ok', posting: { link, source: source as PostingSource, receivedAt, text, changed: { count: Number(count), on } } };
}

/** The longest post kept: far past any real job post, short of a pasted book. */
export const MAX_POSTING_CHARS = 100_000;
/** A post with fewer letters than this has no job in it to read. */
export const MIN_POSTING_LETTERS = 50;

/**
 * A new posting from what the user gave, or why it can't be kept. The time
 * comes from the caller (core reads no clock). A link must be an http or https
 * address, and is kept in its plain form; an empty one is allowed for a paste.
 * The text is kept exactly as given: nothing is cleaned, trimmed or rewritten.
 */
export function newPosting(input: { text: string; link: string; source: PostingSource; receivedAt: string }): PostingRead {
  if (input.text.length > MAX_POSTING_CHARS) return { kind: 'invalid', problem: `This post is longer than ${MAX_POSTING_CHARS.toLocaleString('en')} characters.` };
  if ((input.text.match(/\p{L}/gu)?.length ?? 0) < MIN_POSTING_LETTERS) return { kind: 'invalid', problem: 'There is too little text here to be a job post.' };
  if (Number.isNaN(Date.parse(input.receivedAt)) || !oneLine(input.receivedAt)) return { kind: 'invalid', problem: `"${input.receivedAt}" is not a time.` };
  let link = '';
  if (input.link.trim()) {
    const href = webAddress(input.link);
    if (!href) return { kind: 'invalid', problem: 'This link is not an http or https address.' };
    link = href;
  } else if (input.source !== 'paste') {
    return { kind: 'invalid', problem: 'A post read from an ATS needs its link.' };
  }
  return { kind: 'ok', posting: { link, source: input.source, receivedAt: input.receivedAt, text: input.text } };
}
