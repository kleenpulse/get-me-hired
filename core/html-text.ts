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

/** HTML as plain text: paragraphs and headings on their own lines, list items as "- ", nothing that is markup. */
export function htmlToText(html: string): string {
  let text = html
    .replace(/<!--[\s\S]*?(-->|$)/g, '')
    .replace(/<(script|style|noscript|template|iframe|object|svg)\b[\s\S]*?(<\/\1\s*>|$)/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li\s*>/gi, '')
    // A table cell ends with a space, so two cells don't run into one word.
    .replace(/<\/t[dh]\s*>/gi, ' ')
    .replace(/<\/?([a-z][a-z0-9]*)\b[^>]*>/gi, (_tag, name: string) => (BLOCK.test(name) || name.toLowerCase() === 'li' ? '\n' : ''))
    // A "<" that never closed into a tag, and anything after it on the same run, can't be markup any more.
    .replace(/<[a-z!/?][^>]*$/i, '');
  text = decodeEntities(text);
  return text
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
