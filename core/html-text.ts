// HTML from a job board as plain text (AC-12.2), with no DOM, so it runs in
// core/ (NFR-12). The result is text only: every tag is gone, and script and
// style elements are dropped with their contents. A screen shows it as text, so
// nothing in it can run, whatever the page held. Fetched pages are data, never
// instructions (NFR-4): this only changes their form.
//
// Greenhouse sends `content` with its HTML entity-encoded ("&lt;p&gt;"). Decoding
// once gives the HTML; the tags are then read; the text is decoded once more.
//
// What is kept: the words, with headings, paragraphs and table rows on their own
// lines, and list items as "- ". A link keeps its words and loses its address,
// so a javascript: link or an event attribute (onclick) can't survive: every
// attribute goes with its tag.

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  pound: '£',
};

/** Decodes HTML entities once. An unknown name is left as written. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      // Control characters, other than tab and line breaks, and anything past Unicode, are dropped.
      if (!Number.isInteger(code) || code > 0x10ffff || (code < 32 && code !== 9 && code !== 10 && code !== 13)) return '';
      return String.fromCodePoint(code);
    }
    return NAMED[name.toLowerCase()] ?? whole;
  });
}

const BLOCK = /^(p|div|section|article|header|footer|h[1-6]|ul|ol|table|tr|blockquote|pre|hr)$/i;

// The inside of a tag: no "<" anywhere, and ">" only within a quoted value ('<a title="a > b">'). Since no part
// may cross a "<", each try ends by the next "<", and reading stays linear in the text's length however the
// page is shaped: a run of unclosed "<a " can't make it slow (a page from another site is never trusted, NFR-4).
const INSIDE = `(?:[^<>"']|"[^"<]*"|'[^'<]*')*`;
const LIST_ITEM = new RegExp(`<li\\b${INSIDE}>`, 'gi');
const ANY_TAG = new RegExp(`<\\/?([a-z][a-z0-9]*)\\b${INSIDE}>`, 'gi');
// A second pass for tags the first refused because their quotes don't pair up ("<a title=don't>"): read to
// the first ">", which can't cross a "<" either, so no tag is left standing in the text.
const LIST_ITEM_PLAIN = /<li\b[^<>]*>/gi;
const ANY_TAG_PLAIN = /<\/?([a-z][a-z0-9]*)\b[^<>]*>/gi;
const tagBreak = (_tag: string, name: string) => (BLOCK.test(name) || name.toLowerCase() === 'li' ? '\n' : '');

/** A "<" that could start a tag: before a letter, "/", "!" or "?". */
export const TAG_START = /<[a-z/!?]/i;

/**
 * The last step before entities are decoded, which makes the rule hold whatever
 * shape a page takes: no "<" that could start a tag is left. At each one, the
 * text through the next ">" goes; with no ">" after it, only the "<" goes. One
 * walk over the text, so it stays linear.
 */
function dropTagStarts(text: string): string {
  // Searched in place from `at` (never by copying the rest), so the walk stays linear.
  const next = new RegExp(TAG_START.source, 'gi');
  let out = '';
  let at = 0;
  // Once no ">" is left, none is left for any later "<" either: never search for one again.
  let closesLeft = true;
  for (;;) {
    next.lastIndex = at;
    const found = next.exec(text);
    if (!found) return out + text.slice(at);
    // A space stands where the removed text was. Deleting to nothing would join a "<" before it to the text after
    // it ("<" + "img …") and make a new tag; a kept "<" is now followed by the same character as before or a space,
    // neither of which can start a tag.
    out += `${text.slice(at, found.index)} `;
    const end = closesLeft ? text.indexOf('>', found.index + 1) : -1;
    if (end < 0) closesLeft = false;
    at = end < 0 ? found.index + 1 : end + 1;
  }
}

/**
 * HTML with its markup removed and its entities not yet decoded: the step that
 * holds AC-12.2's rule. The result has no match for TAG_START, whatever the
 * input; decoding afterwards may only bring back characters the page showed as
 * text ("&lt;b&gt;" is the words "<b>").
 */
export function stripMarkup(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?(-->|$)/g, '')
    // A closing tag may carry stray words, as browsers allow ("</script foo>").
    .replace(/<(script|style|noscript|template|iframe|object|svg)\b[\s\S]*?(<\/\1\b[^<>]*>|$)/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(LIST_ITEM, '\n- ')
    .replace(/<\/li\s*>/gi, '')
    // A table cell ends with a space, so two cells don't run into one word.
    .replace(/<\/t[dh]\s*>/gi, ' ')
    .replace(ANY_TAG, tagBreak)
    .replace(LIST_ITEM_PLAIN, '\n- ')
    .replace(ANY_TAG_PLAIN, tagBreak)
    // A "<" that never closed into a tag, up to the end, can't be markup any more.
    .replace(/<[a-z!/?][^<>]*$/i, '');
  // Whatever the passes above missed (a "<" inside a quoted value, say), this removes.
  return dropTagStarts(text);
}

/** HTML as plain text: paragraphs and headings on their own lines, list items as "- ", nothing that is markup. */
export function htmlToText(html: string): string {
  return decodeEntities(stripMarkup(html))
    .split('\n')
    .map((line) => line.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Greenhouse's `content`: entity-encoded HTML, decoded once, then read as HTML. */
export function greenhouseContentToText(content: string): string {
  return htmlToText(decodeEntities(content));
}

/** The most HTML read for one job: far past any real job's text, short of a whole board. */
export const MAX_JOB_HTML_CHARS = 1_000_000;

export type JobHtmlText = { kind: 'ok'; text: string } | { kind: 'too-big'; problem: string };

/**
 * One job's HTML as text, with its own size limit, since it is read before
 * newPosting's check can run. `encoded` is for Greenhouse's entity-encoded
 * `content`.
 */
export function jobHtmlToText(html: string, encoded = false): JobHtmlText {
  if (html.length > MAX_JOB_HTML_CHARS) {
    return { kind: 'too-big', problem: `This job's page is longer than ${MAX_JOB_HTML_CHARS.toLocaleString('en')} characters. Paste its text instead.` };
  }
  return { kind: 'ok', text: encoded ? greenhouseContentToText(html) : htmlToText(html) };
}
