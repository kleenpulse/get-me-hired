// The text of a Word file (DOCX), read in the browser with no library (FR-3.1).
// A DOCX is a ZIP: the body is `word/document.xml`, and the targets of its
// links are in `word/_rels/document.xml.rels`. Both are read with the backup's
// ZIP reader, so the same limits keep a ZIP bomb out (NFR-12: no browser API
// here; the caller passes in `inflate`).

import { readZip, type Inflate } from './zip';

export interface DocumentText {
  /** The text, one paragraph a line. */
  text: string;
  /** The web addresses the document links to, beside its text. */
  links: string[];
}

const BODY = 'word/document.xml';
const BODY_LINKS = 'word/_rels/document.xml.rels';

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

/** The text of `word/document.xml`: each paragraph on its own line, tabs and line breaks kept. */
export function documentXmlText(xml: string): string {
  const lines: string[] = [];
  for (const [paragraph] of xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g)) {
    let line = '';
    // Paragraph properties hold tab stops (`<w:tabs><w:tab …/>`), which aren't text.
    const runs = paragraph.replace(/<w:pPr\b[\s\S]*?<\/w:pPr>/g, '');
    for (const [, tag, body] of runs.matchAll(/<w:(t|tab|br|cr)\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:\1>)/g)) {
      if (tag === 't') line += decodeXml(body ?? '');
      else if (tag === 'tab') line += '\t';
      else line += '\n';
    }
    lines.push(line);
  }
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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
export async function docxText(bytes: Uint8Array, inflate: Inflate): Promise<DocumentText> {
  const files = await readZip(bytes, inflate, (name) => name === BODY || name === BODY_LINKS);
  const decoder = new TextDecoder();
  const body = files.find((file) => file.name === BODY);
  if (!body) throw new Error('This is not a Word file');
  const rels = files.find((file) => file.name === BODY_LINKS);
  return { text: documentXmlText(decoder.decode(body.data)), links: rels ? relsLinks(decoder.decode(rels.data)) : [] };
}
