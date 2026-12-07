import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cvClaims } from './claims';
import { cvEntries } from './cv-import';

// Invented people and companies only.
const cvText = readFileSync(new URL('../fixtures/cv/ada-okoro-cv.txt', import.meta.url), 'utf8');
const facts = (text: string) => cvEntries(text, 'cv.txt').map((entry) => [entry.title, entry.facts.map((fact) => fact.text)]);

describe('a CV as suggested roles (FR-11.5, AC-11.5)', () => {
  it('gives the fixture CV three roles, with the list items under Acme as its facts, and nothing from Education or Projects', () => {
    const entries = cvEntries(cvText, 'cv/ada-okoro-cv.txt');
    expect(entries.map((entry) => entry.title)).toEqual(['Frontend Engineer, Acme', 'Product Designer, Harbour Maps', 'Freelance developer, Okoro Studio']);
    expect(entries.map((entry) => entry.facts.length)).toEqual([2, 0, 0]);
    const acme = entries[0]!;
    expect(acme).toMatchObject({
      file: 'cv/ada-okoro-cv.txt',
      from: 'cv',
      role: { employer: 'Acme', title: 'Frontend Engineer' },
      link: '',
      date: '',
      stack: [],
      dates: [{ text: 'Aug 2024 – Mar 2025', start: '2024-08', end: '2025-03' }],
    });
    expect(acme.facts.map((fact) => fact.text)).toEqual(['Rebuilt the checkout in Next.js.', 'Added 64 Playwright tests.']);
    expect(acme.facts[1]?.numbers.map((number) => number.value)).toEqual(['64']);
    expect(acme.facts[0]?.heading).toBe('');
    // "Worked with a team of 12 from 2020 to 2021 on maps." is a plain line: no fact, no role.
    expect(entries.flatMap((entry) => entry.facts.map((fact) => fact.text)).join('\n')).not.toContain('team of 12');
  });

  it('reads the same roles as the conflict check, in the same order', () => {
    const claims = cvClaims(cvText, 'cv.txt').map((claim) => (claim.subject.kind === 'role' ? `${claim.subject.title}, ${claim.subject.employer}` : ''));
    expect(cvEntries(cvText, 'cv.txt').map((entry) => entry.title)).toEqual(claims);
  });

  it('never gives a job the code cannot read to the role above it', () => {
    const text = 'Experience\nFrontend Engineer, Acme · Aug 2024 – Mar 2025\n- Rebuilt the checkout in Next.js.\n\nBarista, Cafe Uno · 2018 – 2019\n- Made 300 coffees a day.';
    expect(facts(text)).toEqual([['Frontend Engineer, Acme', ['Rebuilt the checkout in Next.js.']]]);
  });

  it('never joins an indented job line to the item above it (review FIX 1)', () => {
    const text = 'Experience\n\nFrontend Engineer, Acme · Aug 2024 – Mar 2025\n- Rebuilt the checkout in Next.js.\n  Barista, Cafe Uno · 2018 – 2019\n- Made 300 coffees a day.';
    expect(facts(text)).toEqual([['Frontend Engineer, Acme', ['Rebuilt the checkout in Next.js.']]]);
    // A title and employer with no dates closes the run too.
    expect(facts('Engineer at Acme, 2020 – 2022\n- One.\n    Product Designer, Harbour Maps\n- Two.')).toEqual([['Engineer, Acme', ['One.']]]);
    // An indented plain sentence still goes on with the item.
    expect(facts('Engineer at Acme, 2020 – 2022\n- Rebuilt the billing\n  pages with the team.')).toEqual([['Engineer, Acme', ['Rebuilt the billing pages with the team.']]]);
  });

  it('stated limit: a wrapped item whose next line holds dates keeps only its first line', () => {
    expect(facts('Engineer at Acme, 2018 – 2022\n- Led the move\n  from 2020 to 2021.\n- Two.')).toEqual([['Engineer, Acme', ['Led the move']]]);
  });

  it('takes a list item at any indent as its own item, a sub-item included', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n    - One.\n    - Two.')).toEqual([['Engineer, Acme', ['One.', 'Two.']]]);
    expect(facts('Engineer at Acme, 2020 – 2022\n- Rebuilt the checkout.\n    - Cut load time by 40%.\n\t• Three.')).toEqual([
      ['Engineer, Acme', ['Rebuilt the checkout.', 'Cut load time by 40%.', 'Three.']],
    ]);
  });

  it('passes over an empty list item as a blank line', () => {
    expect(facts('Frontend Engineer, Acme · Aug 2024 – Mar 2025\n- \n- Added 64 tests.')).toEqual([['Frontend Engineer, Acme', ['Added 64 tests.']]]);
    expect(facts('Frontend Engineer, Acme · Aug 2024 – Mar 2025\n- One.\n•\n- Two.')).toEqual([['Frontend Engineer, Acme', ['One.', 'Two.']]]);
  });

  it('stated limit: numbered items in a text CV are not list items', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n1. One.\n2. Two.')).toEqual([['Engineer, Acme', []]]);
  });

  it('takes only the first unbroken run of list items', () => {
    const text = 'Engineer at Acme, 2020 – 2022\n- One.\n\n- Two.\nA plain sentence about the team.\n- Three.';
    expect(facts(text)).toEqual([['Engineer, Acme', ['One.', 'Two.']]]);
  });

  it('stops at a dates line no role took, and at the next role', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n- One.\n2019 – 2020\n- Two.')).toEqual([['Engineer, Acme', ['One.']]]);
    expect(facts('Engineer at Acme, 2020 – 2022\n- One.\nDesigner at Globex, 2018 – 2020\n- Two.')).toEqual([
      ['Engineer, Acme', ['One.']],
      ['Designer, Globex', ['Two.']],
    ]);
  });

  it('keeps a list item that holds dates as a fact', () => {
    expect(facts('Engineer at Acme, 2018 – 2022\n- Led the move from 2020 to 2021.')).toEqual([['Engineer, Acme', ['Led the move from 2020 to 2021.']]]);
  });

  it('reads the facts after the lines the role was read from, dates above or below the title', () => {
    expect(facts('Experience\nFrontend Engineer — Acme\nAug 2024 – Mar 2025\n- One.')).toEqual([['Frontend Engineer, Acme', ['One.']]]);
    expect(facts('Experience\nAug 2024 – Mar 2025\nFrontend Engineer — Acme\n- One.')).toEqual([['Frontend Engineer, Acme', ['One.']]]);
  });

  it('joins an indented line to the item above it, with one space', () => {
    const text = 'Engineer at Acme, 2020 – 2022\n- Rebuilt the billing\n  pages in 3 weeks.\n- Two.';
    expect(facts(text)).toEqual([['Engineer, Acme', ['Rebuilt the billing pages in 3 weeks.', 'Two.']]]);
  });

  it('stops at a heading, also one written as a list item, as a Word file numbers it', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n- One.\nEducation\n- BSc, Lakeside University')).toEqual([['Engineer, Acme', ['One.']]]);
    expect(facts('Engineer at Acme, 2020 – 2022\n- One.\n- Education\n- BSc, Lakeside University')).toEqual([['Engineer, Acme', ['One.']]]);
  });

  it('stated limit: a list item named like a section, under a job, ends its run', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n- One.\n- Projects\n- Two.')).toEqual([['Engineer, Acme', ['One.']]]);
  });

  it('stated limit: a plain line between a role and its list gives the role no facts', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\nLisbon, Portugal\n- One.')).toEqual([['Engineer, Acme', []]]);
  });

  it('stated limit: a job written as a list item the code cannot read is taken as facts of the role above', () => {
    const text = 'Engineer at Acme, 2020 – 2022\n- One.\n- Barista, Cafe Uno · 2018 – 2019\n- Made 300 coffees a day.';
    expect(facts(text)).toEqual([['Engineer, Acme', ['One.', 'Barista, Cafe Uno · 2018 – 2019', 'Made 300 coffees a day.']]]);
  });

  it('changes cvClaims in one case: a list item named like a section starts that section', () => {
    // Before, "- Education" was a plain bullet, and the degree line under it gave a claim (its "Graduate" title word).
    expect(cvClaims('Engineer at Acme, 2020 – 2022\n- Education\nGraduate Engineer, Lakeside University, 2015 – 2019', 'cv.txt').length).toBe(1);
    expect(cvClaims('Engineer at Acme, 2020 – 2022\nEducation\nGraduate Engineer, Lakeside University, 2015 – 2019', 'cv.txt').length).toBe(1);
  });

  it('gives no role from Education or Projects', () => {
    expect(cvEntries('Education\nBSc Computer Science, Lakeside University, 2015 – 2019\n- First class.', 'cv.txt')).toEqual([]);
    expect(cvEntries('## Projects\nTide Chart — lead engineer, Nov 2024 – Jun 2025\n- One.', 'cv.txt')).toEqual([]);
  });

  it('takes every fact word for word from the CV, line by line', () => {
    const text = `${cvText}\n\nExperience\nEngineer at Globex, 2010 – 2012\n• Wrote the  first   tool.\n+ Ran 4 teams\n  across 2 offices.`;
    const lines = text.split('\n');
    // A fact is one line of the CV with its list mark taken off, or that line and the lines after it, each trimmed and
    // joined with one space. Nothing else may change: spacing inside a line stays as written.
    const asWritten = (fact: string) =>
      lines.some((_, start) => {
        let run = '';
        for (let at = start; at < lines.length && run.length < fact.length; at++) {
          const part = at === start ? (lines[at] ?? '').trim().replace(/^[-*•+]\s+/, '') : (lines[at] ?? '').trim();
          run = run ? `${run} ${part}` : part;
          if (run === fact) return true;
        }
        return false;
      });
    const all = cvEntries(text, 'cv.txt').flatMap((entry) => entry.facts.map((fact) => fact.text));
    expect(all.length).toBe(4);
    for (const fact of all) expect(asWritten(fact), fact).toBe(true);
    expect(facts(text).at(-1)).toEqual(['Engineer, Globex', ['Wrote the  first   tool.', 'Ran 4 teams across 2 offices.']]);
  });
});
