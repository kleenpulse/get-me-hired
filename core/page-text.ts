// A web page read by Firecrawl, as the profile draft reads a document (FR-3.1,
// FRD D28): the page's words for the checks, and its labelled links for the
// model, which never sees a link's address otherwise.
//
// This only takes Markdown's marks away: link and image syntax, bold, strike,
// code marks, heading, quote and list marks, and the backslash before an escaped
// character. It never adds a word or joins two words the page prints apart:
// where a mark stood between two letters or digits ("[Senior](a)[Engineer](b)",
// "foo**bar**"), it becomes JOIN_MARK with a space on each side, so neither
// "SeniorEngineer" nor "Senior Engineer" can be found, and each word still can.
// A value the model copies with JOIN_MARK in it is left out (`checkDraft`).
// Tables and single `*` or `_` marks are left as they are.

import type { DocumentText } from './docx';
import type { ReadPage } from './firecrawl';
import { bareAddress } from './web-address';

/** Stands where a mark between two words was taken out. The page doesn't print it there. */
export const JOIN_MARK = '|';
/** The most links listed for the model. */
export const MAX_LINKED = 80;
/** A link's words are cut to this many characters. */
export const MAX_LINK_WORDS = 200;
/** A longer address is never listed: no proof link may be longer (MAX_VALUE in profile-draft.ts). */
export const MAX_LINK_URL = 300;

export interface LinkedWords {
  /** The link's words as the page prints them, or '' for a link with none (an image, say). */
  words: string;
  /** The address, as `page.links` spells it. */
  url: string;
}

export interface PageDocument extends DocumentText {
  /** The page's links with their words, in page order: only addresses `links` holds, each once. */
  linked: LinkedWords[];
  /** True when Firecrawl gave only the first part of the page. */
  cut: boolean;
  /** A value holding this was joined across a mark the code took out, so it is left out. */
  mark: string;
}

/**
 * A real address carries these percent-encoded. One that holds them as written
 * could close the prompt's blocks, so it is never listed (it can still be a proof
 * link, through `links`, but the model never sees it in the block).
 */
const UNSAFE_IN_ADDRESS = /[<>"'`\s]/;

/** A placeholder for a mark taken out, decided at the end by what stands on each side of it. */
const GONE = '\u0000';
const WORD_CHAR = /[\p{L}\p{N}]/u;

// An address with at most one level of parentheses in it, then an optional title.
const TARGET = String.raw`((?:[^()\s]|\([^()\s]*\))+)(?:\s+(?:"[^"]*"|'[^']*'))?`;
const IMAGE = new RegExp(String.raw`(?<!\\)!\[[^\]]*\]\(` + TARGET + String.raw`\)`, 'g');
const LINK = new RegExp(String.raw`(?<!\\)\[([^\]]*)\]\(` + TARGET + String.raw`\)`, 'g');

/** Words with the marks inside them taken out, for the link list. */
function plainWords(words: string): string {
  return words
    .replace(/\*\*|__|~~|`|\u0000/g, '')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The page's words and labelled links. Pure: the caller reads the page. */
export function pageDocument(page: ReadPage): PageDocument {
  const held = new Map<string, string>();
  for (const link of page.links) if (!held.has(bareAddress(link))) held.set(bareAddress(link), link);

  const linked: LinkedWords[] = [];
  const listed = new Set<string>();
  const list = (words: string, address: string) => {
    if (linked.length >= MAX_LINKED || !/^https?:\/\//i.test(address)) return;
    const url = held.get(bareAddress(address));
    if (!url || url.length > MAX_LINK_URL || UNSAFE_IN_ADDRESS.test(url) || listed.has(bareAddress(url))) return;
    listed.add(bareAddress(url));
    linked.push({ words: plainWords(words).slice(0, MAX_LINK_WORDS), url });
  };

  const text = page.markdown
    // A page's own NUL characters go first, so none is read as a mark taken out.
    .replaceAll(GONE, '')
    // Fenced code: the fence lines go, the code stays.
    .replace(/^[ \t]*(?:```|~~~).*$/gm, '')
    // An image's words are not printed on the page, so it goes whole. A linked image then reads as a link with none.
    .replace(IMAGE, GONE)
    .replace(LINK, (_whole, words: string, address: string) => {
      list(words, address);
      return `${GONE}${words}${GONE}`;
    })
    .replace(/\*\*|__|~~|`/g, GONE)
    .replace(/^[ \t]*(?:>[ \t]?)+/gm, '')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^([ \t]*)[-*+][ \t]+/gm, '$1')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    // Each run of marks taken out: a separator between two word characters, else nothing.
    .replace(/\u0000+/g, (run: string, at: number, all: string) =>
      WORD_CHAR.test(all[at - 1] ?? '') && WORD_CHAR.test(all[at + run.length] ?? '') ? ` ${JOIN_MARK} ` : '',
    )
    .replace(/[ \t]+$/gm, '')
    .trim();

  return { text, links: page.links, linked, cut: page.cut === true, mark: JOIN_MARK };
}
