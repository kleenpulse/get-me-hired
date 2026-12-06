import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { writeUpClaims } from './claims';
import { readPostingMd } from './posting';
import { readFrontmatter, readWriteUp, writeUpText } from './write-ups';

// A write-up kept whole in its frontmatter `description` block, with an empty body, as some portfolio sites keep
// them. The fixture is invented: its person, company and numbers are made up.
const name = 'write-ups-block/harbor-ledger.md';
const harbor = { name, text: readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8') };

describe('a write-up kept in its frontmatter description (FR-11.4)', () => {
  it('gives its entry from the frontmatter: title, link, date and stack (AC-11.1)', () => {
    const { file, title, link, date, stack } = readWriteUp(harbor);
    expect({ file, title, link, date, stack }).toEqual({
      file: name,
      title: 'Harbor Ledger',
      link: 'https://harbor-ledger.example.com/',
      date: '2026-02-14T09:30:00.000Z',
      stack: ['TypeScript', 'React', 'Postgres'],
    });
  });

  it('turns each list item in the description into a suggested fact under its heading, with its counts and dates (AC-11.2)', () => {
    expect(readWriteUp(harbor).facts).toEqual([
      {
        text: 'Rate tables: imported 1,200 carrier rates from spreadsheets, with a preview before each import.',
        heading: 'What I built',
        numbers: [{ value: '1,200', unit: 'carrier' }],
        dates: [],
      },
      {
        text: 'Cut the monthly close from 9 days to 3 days with one reconciliation screen.',
        heading: 'What I built',
        numbers: [
          { value: '9', unit: 'days' },
          { value: '3', unit: 'days' },
        ],
        dates: [],
      },
      {
        text: 'Ran the pilot from Mar 2024 to Aug 2024 with 14 dispatchers.',
        heading: 'What I built',
        numbers: [{ value: '14', unit: 'dispatchers' }],
        dates: [{ text: 'Mar 2024 to Aug 2024', start: '2024-03', end: '2024-08' }],
      },
      {
        text: 'The first sync sent 300 duplicate invoices. A unique key on the carrier reference fixed it.',
        heading: 'What broke',
        numbers: [{ value: '300', unit: 'duplicate' }],
        dates: [],
      },
      {
        text: 'Time zones: two warehouses read the same cut-off as different days.',
        heading: 'What broke',
        numbers: [],
        dates: [],
      },
    ]);
  });

  it('reads date ranges from the whole description, paragraphs included, and none from "between 2023 and 2024"', () => {
    expect(readWriteUp(harbor).dates).toEqual([
      { text: 'Jan 2024 to Sep 2024', start: '2024-01', end: '2024-09' },
      { text: 'Mar 2024 to Aug 2024', start: '2024-03', end: '2024-08' },
    ]);
  });

  it('gives the role-date claim its sentence makes (AC-11.3)', () => {
    expect(writeUpClaims(harbor)).toEqual([
      {
        subject: { kind: 'role', employer: 'Kestrel Freight' },
        value: { field: 'dates', start: '2024-01', end: '2024-09' },
        source: { kind: 'portfolio', ref: name },
        quote: 'I worked at Kestrel Freight from Jan 2024 to Sep 2024 and built Harbor Ledger, a shipping-cost tracker: rates, invoices and routes in one place.',
      },
    ]);
  });

  it('keeps an indented "---" in the block as text, and reads the keys after the block', () => {
    const { fields, body } = readFrontmatter(harbor.text);
    expect(fields.description).toContain('\n---\n');
    expect(fields.role).toBe('Design & Build');
    expect(fields.is_work).toBe('true');
    expect(body).toBe('');
  });
});

describe('which text a write-up is read from', () => {
  const block = (description: string, body = '') => ({ name: 'w.md', text: `---\ntitle: W\ndescription: ${description}\n---\n${body}` });

  it('reads the body when it holds text, and never the description then', () => {
    const file = block('|-\n  - Drew 9 maps.', '\n- Drew 3 maps.\n');
    expect(writeUpText(file)).toMatchObject({ text: '\n- Drew 3 maps.\n', from: 'body' });
    expect(readWriteUp(file).facts.map((fact) => fact.text)).toEqual(['Drew 3 maps.']);
  });

  it('reads the description when the body is blank: a block or a plain value', () => {
    expect(writeUpText(block('|-\n  - Drew 9 maps.', '\n  \n'))).toMatchObject({ text: '- Drew 9 maps.', from: 'description' });
    expect(writeUpText(block('Worked at Lumen Maps from 2021 to 2023.'))).toMatchObject({ text: 'Worked at Lumen Maps from 2021 to 2023.', from: 'description' });
  });

  it('gives the empty body when the description is blank, missing or a list', () => {
    expect(writeUpText(block('|-\n'))).toEqual({ fields: { title: 'W', description: '' }, text: '', from: 'body' });
    expect(writeUpText({ name: 'w.md', text: '---\ntitle: W\n---\n' })).toMatchObject({ text: '', from: 'body' });
    expect(writeUpText({ name: 'w.md', text: '---\ndescription:\n  - a\n---\n' })).toMatchObject({ text: '', from: 'body' });
  });

  it('takes a missing title from the body\'s first heading, but from the file name for a description', () => {
    expect(readWriteUp({ name: 'a/port-map.md', text: '# Port Map\n\n- Drew 3 maps.' }).title).toBe('Port Map');
    expect(readWriteUp({ name: 'a/port-map.md', text: '---\ndescription: |\n  ### What I built\n\n  - Drew 3 maps.\n---\n' }).title).toBe('port-map');
  });

  it('raises a date claim from a plain one-line description when the body is empty (new: it was never read before)', () => {
    expect(writeUpClaims(block('Worked at Lumen Maps from 2021 to 2023.')).map((claim) => claim.value)).toEqual([
      { field: 'dates', start: '2021', end: '2023' },
    ]);
  });
});

describe('literal blocks in frontmatter', () => {
  const fields = (frontmatter: string) => readFrontmatter(`---\n${frontmatter}\n---\nBody`).fields;

  it('reads |, |- and |+ with YAML chomping, and keeps blank lines inside', () => {
    expect(fields('a: |\n  one\n\n  two\n\nb: x')).toEqual({ a: 'one\n\ntwo\n', b: 'x' });
    expect(fields('a: |-\n  one\n\n  two\n\nb: x')).toEqual({ a: 'one\n\ntwo', b: 'x' });
    expect(fields('a: |+\n  one\n\n  two\n\nb: x')).toEqual({ a: 'one\n\ntwo\n\n', b: 'x' });
  });

  it('ends the block at the next line that starts at column 0', () => {
    expect(fields('a: |-\n  one\nb: two\nc: three')).toEqual({ a: 'one', b: 'two', c: 'three' });
  });

  it('keeps a line that looks like a key or a list item as the block\'s text', () => {
    expect(fields('a: |-\n  stack: fake\n  - item\nstack: [Go]')).toEqual({ a: 'stack: fake\n- item', stack: ['Go'] });
    expect(fields('tags:\n  - one\na: |-\n  - two')).toEqual({ tags: ['one'], a: '- two' });
  });

  it('takes off the block\'s indentation, and from a less indented line only its own spaces', () => {
    expect(fields('a: |-\n    deep\n      deeper\n  less')).toEqual({ a: 'deep\n  deeper\nless' });
  });

  it('takes the indentation from a digit in the header', () => {
    expect(fields('a: |2-\n    kept two\n  b')).toEqual({ a: '  kept two\nb' });
    expect(fields('a: |-2\n    kept two')).toEqual({ a: '  kept two' });
  });

  it('reads a header with nothing below it as an empty value', () => {
    expect(fields('a: |\nb: x')).toEqual({ a: '', b: 'x' });
    expect(fields('a: |-')).toEqual({ a: '' });
  });

  it('drops \\r from a file saved with Windows line endings', () => {
    expect(readFrontmatter('---\r\na: |-\r\n  one\r\n  two\r\nb: x\r\n---\r\nBody').fields).toEqual({ a: 'one\ntwo', b: 'x' });
  });

  it('leaves the folded form, a tab-indented block and other headers as plain values, as before', () => {
    expect(fields('a: >\n  one\n  two\nb: x')).toEqual({ a: '>', b: 'x' });
    expect(fields('a: |-\n\tone\nb: x')).toEqual({ a: '|-', b: 'x' });
    expect(fields('a: |-\n\n \tone\nb: x')).toEqual({ a: '|-', b: 'x' });
    expect(fields('a: |# note\nb: x')).toEqual({ a: '|# note', b: 'x' });
    expect(fields('a: |x\n  one\nb: x')).toEqual({ a: '|x', b: 'x' });
    expect(fields('list:\n  - |\n    one')).toEqual({ list: ['|'] });
  });

  it('ends the frontmatter at a "---" at column 0, inside a block too, as before', () => {
    const { fields: read, body } = readFrontmatter('---\na: |-\n  one\n---\n  two\n---\nrest');
    expect(read).toEqual({ a: 'one' });
    expect(body).toBe('  two\n---\nrest');
  });
});

describe('posting.md, which shares the frontmatter reader', () => {
  it('reads a hand-added block field without changing the post\'s text or link', () => {
    const file = '---\nlink: "https://jobs.example.com/1"\nsource: paste\nreceived_at: 2026-12-01T10:00:00.000Z\nnote: |\n  link: https://evil.example.com\n---\n\nThe post.';
    expect(readPostingMd(file)).toEqual({
      kind: 'ok',
      posting: { link: 'https://jobs.example.com/1', source: 'paste', receivedAt: '2026-12-01T10:00:00.000Z', text: 'The post.' },
    });
  });
});
