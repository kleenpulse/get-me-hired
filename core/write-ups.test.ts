import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findDateRanges, findNumbers, importWriteUps, readFrontmatter, readWriteUp } from './write-ups';

const folder = new URL('../fixtures/write-ups/', import.meta.url);
const files = readdirSync(folder).map((name) => ({ name: `write-ups/${name}`, text: readFileSync(new URL(name, folder), 'utf8') }));

describe('import from write-ups, with no AI (FR-11.4)', () => {
  it('gives one suggested entry per write-up, with its title, link, date and stack (AC-11.1)', () => {
    const entries = importWriteUps([...files, { name: 'write-ups/notes.txt', text: 'not a write-up' }]);
    expect(entries.map(({ file, title, link, date, stack }) => ({ file, title, link, date, stack }))).toEqual([
      {
        file: 'write-ups/acme-checkout.md',
        title: 'Checkout rebuild at Acme',
        link: 'https://ada-okoro.example/acme-checkout',
        date: '2025-03',
        stack: ['TypeScript', 'Next.js', 'Playwright'],
      },
      {
        file: 'write-ups/map-lint.md',
        title: 'Map Lint: a linter for GeoJSON',
        link: 'https://github.com/ada-okoro-example/map-lint',
        date: '2024-02',
        stack: ['Go', 'GeoJSON'],
      },
      {
        file: 'write-ups/tide-chart.md',
        title: 'Tide Chart',
        link: 'https://tide-chart.example',
        date: '2025-06',
        stack: ['TypeScript', 'React', 'D3', 'Vite'],
      },
    ]);
  });

  it('suggests "42" tied to components and "310" tied to commits (AC-11.2)', () => {
    const tide = importWriteUps(files).find((entry) => entry.file.endsWith('tide-chart.md'))!;
    const numbers = tide.facts.flatMap((fact) => fact.numbers);
    expect(numbers).toContainEqual({ value: '42', unit: 'components' });
    expect(numbers).toContainEqual({ value: '310', unit: 'commits' });
  });

  it('makes each list item a suggested fact, under its heading, copied as written', () => {
    const tide = importWriteUps(files).find((entry) => entry.file.endsWith('tide-chart.md'))!;
    expect(tide.facts.map(({ heading, text }) => ({ heading, text }))).toEqual([
      { heading: 'What I built', text: 'Built a chart library of 42 components for tide curves, moon phases and wind arrows.' },
      { heading: 'What I built', text: 'Cut the first load from 1.8 MB to 240 KB by drawing the curves in SVG.' },
      { heading: 'What I built', text: 'Wrote 310 commits over 8 months, from November 2024 to June 2025.' },
      { heading: 'What I learned', text: 'Plain SVG beats a canvas library when the chart has fewer than 500 points.' },
    ]);
    expect(tide.facts[2]?.dates).toEqual([{ text: 'November 2024 to June 2025', start: '2024-11', end: '2025-06' }]);
    // The years in the range are dates, not counts.
    expect(tide.facts[2]?.numbers).toEqual([
      { value: '310', unit: 'commits' },
      { value: '8', unit: 'months' },
    ]);
  });

  it('finds date ranges outside lists too, such as a role\'s dates', () => {
    const acme = readWriteUp(files.find((file) => file.name.endsWith('acme-checkout.md'))!);
    expect(acme.dates).toEqual([{ text: 'Sep 2024 to Mar 2025', start: '2024-09', end: '2025-03' }]);
    expect(acme.facts).toHaveLength(3);
  });

  it('reads -, * and numbered list items', () => {
    const lint = readWriteUp(files.find((file) => file.name.endsWith('map-lint.md'))!);
    expect(lint.facts.map((fact) => fact.text)).toEqual([
      'Checks 12 rules, such as rings that cross and coordinates out of range.',
      'Reads a 50 MB file in under 2 seconds.',
      'Published 2024–2025 as an open source tool.',
    ]);
    expect(lint.facts[2]?.dates).toEqual([{ text: '2024–2025', start: '2024', end: '2025' }]);
    expect(lint.facts[2]?.numbers).toEqual([]);
  });

  it('falls back to the first heading, then the file name, for a title', () => {
    expect(readWriteUp({ name: 'a/b/notes.md', text: '# Port Map\n\n- Drew 3 maps.' }).title).toBe('Port Map');
    expect(readWriteUp({ name: 'a/b/notes.md', text: '- Drew 3 maps.' }).title).toBe('notes');
  });

  it('joins an indented line to the item above, and ends an item at a blank line', () => {
    const entry = readWriteUp({ name: 'x.md', text: '- Moved 3 apps\n  onto one login.\n\nNot a fact.\n- Second' });
    expect(entry.facts.map((fact) => fact.text)).toEqual(['Moved 3 apps onto one login.', 'Second']);
  });
});

describe('the pieces', () => {
  it('reads the frontmatter forms write-ups use', () => {
    const { fields, body } = readFrontmatter('---\ntitle: "A: B"\nstack: [Go, \'Rust\']\ntags:\n  - one\n  - two\ndate: 2025-06\n---\nBody');
    expect(fields).toEqual({ title: 'A: B', stack: ['Go', 'Rust'], tags: ['one', 'two'], date: '2025-06' });
    expect(body).toBe('Body');
    expect(readFrontmatter('No frontmatter').fields).toEqual({});
  });

  it('finds counts, and skips years, version numbers and digits inside words', () => {
    expect(findNumbers('Cut load from 1.8 MB to 240 KB, failures fell by 18%, 1,200 users')).toEqual([
      { value: '1.8', unit: 'MB' },
      { value: '240', unit: 'KB' },
      { value: '18', unit: '%' },
      { value: '1,200', unit: 'users' },
    ]);
    expect(findNumbers('Shipped in 2024 with D3 and v2 of the API, release 2.1.0')).toEqual([]);
    expect(findNumbers('Reads 50MB in 2s')).toEqual([
      { value: '50', unit: 'MB' },
      { value: '2', unit: 's' },
    ]);
  });

  it('reads date ranges in the forms people write them', () => {
    expect(findDateRanges('2024-09 – 2025-03; Jan. 2022 until now; 2019-2021')).toEqual([
      { text: '2024-09 – 2025-03', start: '2024-09', end: '2025-03' },
      { text: 'Jan. 2022 until now', start: '2022-01', end: 'present' },
      { text: '2019-2021', start: '2019', end: '2021' },
    ]);
    expect(findDateRanges('Released 2024-02, version 3')).toEqual([]);
  });
});
