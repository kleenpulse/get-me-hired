// The text of a Word file (DOCX), read in the browser with no library (FR-3.1).
// A DOCX is a ZIP: the body is `word/document.xml`, and many CVs keep the name,
// place and links in a page header or footer (`word/header1.xml`,
// `word/footer1.xml`). The targets of each part's links are in its
// relationships file (`word/_rels/document.xml.rels`). All are read with the
// backup's ZIP reader, so the same limits keep a ZIP bomb out (NFR-12: no
// browser API here; the caller passes in `inflate`).

import { readZip, type Inflate } from './zip';

export interface DocumentText {
  /** The text, one paragraph a line. */
  text: string;
  /** The web addresses the document links to, beside its text. */
  links: string[];
}

const BODY = 'word/document.xml';
/** The body, a header or a footer, and the relationships file of each. */
const PART = /^word\/(?:_rels\/)?(document|header\d*|footer\d*)\.xml(\.rels)?$/;

export interface DocumentOptions {
  /** Start each list paragraph with "- ", so a reader can tell list items apart. Off by default. */
  lists?: boolean;
}

/**
 * True when a paragraph's properties (`<w:pPr>…</w:pPr>`) make it a list item:
 * numbering on the paragraph (`w:numPr`, unless its `w:numId` is 0, which turns
 * numbering off), or a list style (`ListBullet`, `ListNumber`, with or without a
 * digit). A heading is never one, numbered or not: a style starting with
 * "Heading", the `Title` style, or an outline level. A stated limit: a custom
 * style that keeps the numbering in styles.xml is not seen.
 */
export function isListParagraph(properties: string): boolean {
  const style = /<w:pStyle\b[^>]*\bw:val="([^"]*)"/.exec(properties)?.[1] ?? '';
  if (/^(?:heading|title$)/i.test(style) || /<w:outlineLvl\b/.test(properties)) return false;
  if (/<w:numPr\b/.test(properties)) return /<w:numId\b[^>]*\bw:val="([^"]*)"/.exec(properties)?.[1] !== '0';
  return /^List(?:Bullet|Number)\d*$/i.test(style);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[name] ?? whole;
  });
}

/**
 * The text of a part such as `word/document.xml`: each paragraph on its own
 * line, tabs and line breaks kept. A paragraph inside a text box is a line of
 * its own, given before the paragraph that holds the box. With `lists`, a list
 * paragraph starts with "- " (see `isListParagraph`); without it, list
 * paragraphs read as any other, as the profile draft has always read them.
 */
export function documentXmlText(xml: string, options: DocumentOptions = {}): string {
  const lines: string[] = [];
  const open: string[] = [];
  // Paragraph properties hold tab stops (`<w:tabs><w:tab …/>`), which aren't text.
  // Empty ones (`<w:pPr/>`) go first: `[^>]` can't cross a ">", while the second pattern, from one, would run on to a later paragraph's close.
  // A list paragraph's properties become a "- " run, read as the paragraph's first text.
  const body = xml
    .replace(/<w:pPr\b[^>]*\/>/g, '')
    .replace(/<w:pPr\b[\s\S]*?<\/w:pPr>/g, (properties) => (options.lists && isListParagraph(properties) ? '<w:t>- </w:t>' : ''));
  const pattern = /<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>|<\/w:p>|<w:(t|tab|br|cr)\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:\1>)/g;
  for (const [tag, run, text] of body.matchAll(pattern)) {
    if (!run && tag.endsWith('/>')) lines.push('');
    else if (tag === '</w:p>') lines.push(open.pop() ?? '');
    else if (!run) open.push('');
    else if (open.length > 0) {
      const add = run === 't' ? decodeXml(text ?? '') : run === 'tab' ? '\t' : '\n';
      open[open.length - 1] += add;
    }
  }
  return (
    lines
      // A list paragraph with no text is left out: not a lone "-" a reader would take for words, and not a blank
      // line that would part a job's title from its dates.
      .filter((line) => !(options.lists && /^- \s*$/.test(line)))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/** The web addresses in `document.xml.rels`: hyperlink targets that leave the file. */
export function relsLinks(xml: string): string[] {
  const links = new Set<string>();
  for (const [relationship] of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    if (!/Type="[^"]*\/hyperlink"/.test(relationship)) continue;
    const target = /Target="([^"]*)"/.exec(relationship)?.[1];
    if (target) links.add(decodeXml(target));
  }
  return [...links];
}

/** Throws when the bytes aren't a Word file this can read (a ZIP with `word/document.xml`). */
export async function docxText(bytes: Uint8Array, inflate: Inflate, options: DocumentOptions = {}): Promise<DocumentText> {
  const files = await readZip(bytes, inflate, (name) => PART.test(name) && name.includes('_rels/') === name.endsWith('.rels'));
  if (!files.some((file) => file.name === BODY)) throw new Error('This is not a Word file');
  const decoder = new TextDecoder();
  const kind = (name: string) => (name.includes('header') ? 0 : name.includes('footer') ? 2 : 1);
  // Headers first, then the body, then footers. A header Word keeps for the first page and for the rest is often the same twice.
  const parts = files.filter((file) => !file.name.endsWith('.rels')).sort((a, b) => kind(a.name) - kind(b.name) || a.name.localeCompare(b.name));
  const texts = [...new Set(parts.map((file) => documentXmlText(decoder.decode(file.data), options)).filter((text) => text !== ''))];
  const links = new Set(files.filter((file) => file.name.endsWith('.rels')).flatMap((file) => relsLinks(decoder.decode(file.data))));
  return { text: texts.join('\n\n'), links: [...links] };
}
