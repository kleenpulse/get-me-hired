import { describe, expect, it } from 'vitest';
import { docxText, documentXmlText, isListParagraph, relsLinks } from './docx';
import { cvEntries } from './cv-import';
import { writeZip } from './zip';

const encode = (text: string) => new TextEncoder().encode(text);
const noInflate = () => Promise.reject(new Error('stored files only'));

// An invented person. The XML is cut down from what Word writes.
const BODY = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t>Ada Quill</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">Frontend engineer </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>&amp; designer</w:t></w:r></w:p>
<w:p/>
<w:p><w:r><w:t>Skills</w:t></w:r><w:r><w:tab/><w:t>TypeScript, React</w:t></w:r></w:p>
<w:p><w:hyperlink r:id="rId5"><w:r><w:t>tilework.example</w:t></w:r></w:hyperlink><w:r><w:br/><w:t>Caf&#233; &#x2014; 2024</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Lumen Tiles Ltd</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
</w:body></w:document>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://tilework.example/?a=1&amp;b=2" TargetMode="External"/>
</Relationships>`;

describe('reading a Word file (FR-3.1)', () => {
  it('reads each paragraph as a line, with tabs, line breaks and entities', () => {
    expect(documentXmlText(BODY)).toBe(
      'Ada Quill\nFrontend engineer & designer\n\nSkills\tTypeScript, React\ntilework.example\nCafé — 2024\nLumen Tiles Ltd',
    );
  });

  it('reads only hyperlink targets from the relationships', () => {
    expect(relsLinks(RELS)).toEqual(['https://tilework.example/?a=1&b=2']);
  });

  it('reads the text and links from the ZIP', async () => {
    const bytes = writeZip([
      { name: '[Content_Types].xml', data: encode('<Types/>') },
      { name: 'word/document.xml', data: encode(BODY) },
      { name: 'word/_rels/document.xml.rels', data: encode(RELS) },
    ]);
    const read = await docxText(bytes, noInflate);
    expect(read.text.startsWith('Ada Quill\n')).toBe(true);
    expect(read.links).toEqual(['https://tilework.example/?a=1&b=2']);
  });

  it('keeps every paragraph when some have empty properties', () => {
    const xml =
      '<w:p><w:pPr/><w:r><w:t>One</w:t></w:r></w:p><w:p><w:pPr /><w:r><w:t>Two</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:t>Three</w:t></w:r></w:p><w:p><w:r><w:t>Four</w:t></w:r></w:p>';
    expect(documentXmlText(xml)).toBe('One\nTwo\nThree\nFour');
  });

  it('keeps text around a text box, and reads the box as its own line', () => {
    const xml =
      '<w:p w:rsidR="1"><w:r><w:t>Out1</w:t></w:r><w:r><w:pict><w:txbxContent><w:p><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent></w:pict></w:r>' +
      '<w:r><w:t>Out2</w:t></w:r></w:p><w:p w:rsidR="2"/><w:p><w:r><w:t>Last</w:t></w:r></w:p>';
    expect(documentXmlText(xml)).toBe('Box\nOut1Out2\n\nLast');
  });

  it('reads page headers first and footers last, each once, with their links', async () => {
    const header = '<w:hdr><w:p><w:r><w:t>Ada Quill · Lisbon</w:t></w:r></w:p></w:hdr>';
    const footer = '<w:ftr><w:p><w:r><w:t>Page 1</w:t></w:r></w:p></w:ftr>';
    const headerRels = RELS.replace('https://tilework.example/?a=1&amp;b=2', 'https://quill.example');
    const bytes = writeZip([
      { name: 'word/document.xml', data: encode('<w:p><w:r><w:t>Body</w:t></w:r></w:p>') },
      { name: 'word/footer1.xml', data: encode(footer) },
      { name: 'word/header2.xml', data: encode(header) },
      { name: 'word/header1.xml', data: encode(header) },
      { name: 'word/_rels/header1.xml.rels', data: encode(headerRels) },
      { name: 'word/_rels/document.xml.rels', data: encode(RELS) },
      { name: 'word/styles.xml', data: encode('<w:p><w:r><w:t>Not text</w:t></w:r></w:p>') },
    ]);
    const read = await docxText(bytes, noInflate);
    expect(read.text).toBe('Ada Quill · Lisbon\n\nBody\n\nPage 1');
    expect(read.links.sort()).toEqual(['https://quill.example', 'https://tilework.example/?a=1&b=2']);
  });

  it('reads a Word file with no links', async () => {
    const read = await docxText(writeZip([{ name: 'word/document.xml', data: encode(BODY) }]), noInflate);
    expect(read.links).toEqual([]);
  });

  it('refuses a ZIP that is not a Word file, and bytes that are not a ZIP', async () => {
    await expect(docxText(writeZip([{ name: 'notes.txt', data: encode('hi') }]), noInflate)).rejects.toThrow('not a Word file');
    await expect(docxText(encode('%PDF-1.7'), noInflate)).rejects.toThrow();
  });
});

describe('list paragraphs in a Word file (FR-11.5)', () => {
  const p = (properties: string, text: string) => `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
  const numbered = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr>';
  const LIST_ONLY = `<w:pStyle w:val="ListParagraph"/>${numbered}`;
  // An invented CV, cut down from what Word writes.
  const CV =
    p('<w:pStyle w:val="Heading1"/>', 'Experience') +
    p('', 'Frontend Engineer, Acme · Aug 2024 – Mar 2025') +
    p(`<w:pStyle w:val="ListParagraph"/>${numbered}`, 'Rebuilt the checkout.') +
    p('<w:pStyle w:val="ListBullet"/>', 'Added 64 tests.') +
    p('<w:pStyle w:val="ListBullet2"/><w:numPr><w:numId w:val="0"/></w:numPr>', 'Not a list item: numbering off.') +
    p(`<w:pStyle w:val="Heading2"/>${numbered}`, 'Education') +
    p(`<w:outlineLvl w:val="1"/>${numbered}`, 'Awards') +
    p('<w:pStyle w:val="Title"/>', 'Ada Quill');

  it('marks numbered and list-style paragraphs with "- ", and never a heading', () => {
    expect(documentXmlText(CV, { lists: true }).split('\n')).toEqual([
      'Experience',
      'Frontend Engineer, Acme · Aug 2024 – Mar 2025',
      '- Rebuilt the checkout.',
      '- Added 64 tests.',
      'Not a list item: numbering off.',
      'Education',
      'Awards',
      'Ada Quill',
    ]);
  });

  it('reads list paragraphs as any other without the option, as the profile draft always has', () => {
    expect(documentXmlText(CV)).toBe(documentXmlText(CV.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, '')));
    expect(documentXmlText(CV)).not.toContain('- ');
  });

  it('tells a list paragraph by its properties', () => {
    expect(isListParagraph(numbered)).toBe(true);
    expect(isListParagraph('<w:numPr><w:ilvl w:val="1"/></w:numPr>')).toBe(true);
    expect(isListParagraph('<w:numPr><w:numId w:val="0"/></w:numPr>')).toBe(false);
    expect(isListParagraph('<w:pStyle w:val="ListNumber3"/>')).toBe(true);
    expect(isListParagraph('<w:pStyle w:val="ListParagraph"/>')).toBe(false);
    expect(isListParagraph(`<w:pStyle w:val="heading3"/>${numbered}`)).toBe(false);
    expect(isListParagraph(`<w:pStyle w:val="Title"/>${numbered}`)).toBe(false);
    expect(isListParagraph(`<w:pStyle w:val="TitleList"/>${numbered}`)).toBe(true);
    expect(isListParagraph(`<w:outlineLvl w:val="0"/>${numbered}`)).toBe(false);
  });

  it('leaves out an empty list paragraph, so it never parts a title from its dates', () => {
    const xml = p('', 'Frontend Engineer — Acme') + p(LIST_ONLY, '') + p('', 'Aug 2024 – Mar 2025') + p(LIST_ONLY, ' ') + p(LIST_ONLY, 'One.');
    const text = documentXmlText(xml, { lists: true });
    expect(text.split('\n')).toEqual(['Frontend Engineer — Acme', 'Aug 2024 – Mar 2025', '- One.']);
    expect(cvEntries(text, 'cv.docx').map((entry) => [entry.title, entry.facts.map((fact) => fact.text)])).toEqual([['Frontend Engineer, Acme', ['One.']]]);
    // Without the option, nothing changes: the empty paragraphs stay empty lines, as the profile draft reads them.
    expect(documentXmlText(xml).split('\n')).toEqual(['Frontend Engineer — Acme', '', 'Aug 2024 – Mar 2025', ' ', 'One.']);
  });

  it('passes the option through the ZIP', async () => {
    const bytes = writeZip([
      { name: '[Content_Types].xml', data: encode('<Types/>') },
      { name: 'word/document.xml', data: encode(`<w:document><w:body>${CV}</w:body></w:document>`) },
    ]);
    expect((await docxText(bytes, noInflate, { lists: true })).text).toContain('\n- Rebuilt the checkout.\n');
    expect((await docxText(bytes, noInflate)).text).toContain('\nRebuilt the checkout.\n');
  });
});
