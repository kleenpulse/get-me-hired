import { describe, expect, it } from 'vitest';
import { docxText, documentXmlText, relsLinks } from './docx';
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

  it('reads a Word file with no links', async () => {
    const read = await docxText(writeZip([{ name: 'word/document.xml', data: encode(BODY) }]), noInflate);
    expect(read.links).toEqual([]);
  });

  it('refuses a ZIP that is not a Word file, and bytes that are not a ZIP', async () => {
    await expect(docxText(writeZip([{ name: 'notes.txt', data: encode('hi') }]), noInflate)).rejects.toThrow('not a Word file');
    await expect(docxText(encode('%PDF-1.7'), noInflate)).rejects.toThrow();
  });
});
