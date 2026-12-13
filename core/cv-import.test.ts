import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyBank } from './bank';
import { cvClaims } from './claims';
import { addSkills, cvEntries, cvLinks, cvSkills, groupOf, linkHeld, skillHeld } from './cv-import';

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

  it('takes numbered items as list items: "1." or "1)", mixed with bullets, the number never in the fact', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n1. One.\n2) Two.')).toEqual([['Engineer, Acme', ['One.', 'Two.']]]);
    expect(facts('Engineer at Acme, 2020 – 2022\n1. One.\n- Two.\n10. Three.')).toEqual([['Engineer, Acme', ['One.', 'Two.', 'Three.']]]);
    const [entry] = cvEntries('Engineer at Acme, 2020 – 2022\n1. Cut load time by 40%.', 'cv.txt');
    expect(entry?.facts.map((fact) => fact.text)).toEqual(['Cut load time by 40%.']);
    expect(entry?.facts[0]?.numbers.map((number) => number.value)).toEqual(['40']);
  });

  it('passes over a lone "3." as it does a lone "-"', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n1. One.\n3.\n2. Two.')).toEqual([['Engineer, Acme', ['One.', 'Two.']]]);
    expect(facts('Engineer at Acme, 2020 – 2022\n- One.\n-\n- Two.')).toEqual([['Engineer, Acme', ['One.', 'Two.']]]);
  });

  it('never gives a numbered job to the role above it: a number line with dates closes the role', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n- Built X.\n2. Barista, Cafe Uno · 2018 – 2019\n- Pulled shots.')).toEqual([
      ['Engineer, Acme', ['Built X.']],
    ]);
  });

  it('never gives a numbered job to the role above it: a number after bullets, at their indent, starts a new list', () => {
    // A job the code can't read, with no dates on its line.
    expect(facts('Engineer at Acme, 2020 – 2022\n- Built X.\n2. Barista, Cafe Uno\n2018 – 2019\n- Pulled shots.')).toEqual([
      ['Engineer, Acme', ['Built X.']],
    ]);
  });

  it('never gives a numbered job to the role above it: a number line that reads as a title and employer closes the role', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n- Built X.\n1. Senior Engineer at Globex\n2018 – 2019\n- Two.')).toEqual([
      ['Engineer, Acme', ['Built X.']],
    ]);
    expect(facts('Engineer at Acme, 2020 – 2022\n1. One.\n2. Senior Engineer at Globex\n3. Three.')).toEqual([['Engineer, Acme', ['One.']]]);
  });

  it('stated cost: a numbered fact with dates in it ends the run there', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n1. One.\n2. Ran the 2020 – 2021 migration.\n3. Three.')).toEqual([['Engineer, Acme', ['One.']]]);
    // A bullet with dates stays a fact, as before.
    expect(facts('Engineer at Acme, 2020 – 2022\n- One.\n- Ran the 2020 – 2021 migration.\n- Three.')).toEqual([
      ['Engineer, Acme', ['One.', 'Ran the 2020 – 2021 migration.', 'Three.']],
    ]);
  });

  it('stated limit: in a numbered run, a job the code cannot read and with no dates on its line is taken as a fact', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n1. One.\n2. Barista, Cafe Uno\n2018 – 2019')).toEqual([['Engineer, Acme', ['One.', 'Barista, Cafe Uno']]]);
  });

  it('joins bullets under numbers, and numbers indented under bullets, to the run', () => {
    expect(facts('Engineer at Acme, 2020 – 2022\n1. One.\n   - Sub.\n2. Two.')).toEqual([['Engineer, Acme', ['One.', 'Sub.', 'Two.']]]);
    expect(facts('Engineer at Acme, 2020 – 2022\n- One.\n   1. Sub.\n- Two.')).toEqual([['Engineer, Acme', ['One.', 'Sub.', 'Two.']]]);
  });

  it('stated limit: an indented line that starts with a number and a full stop is a sub-item, not a continuation', () => {
    const [entry] = cvEntries('Engineer at Acme, 2020 – 2022\n- Grew the team from 3 to\n  12. Then led it.', 'cv.txt');
    expect(entry?.facts.map((fact) => fact.text)).toEqual(['Grew the team from 3 to', 'Then led it.']);
    expect(entry?.facts.map((fact) => fact.numbers.map((number) => number.value))).toEqual([['3'], []]);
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

// ---- Part 2a: skills and links (FR-11.5, FRD D31, AC-11.6) ----

const kofiText = readFileSync(new URL('../fixtures/cv/kofi-mensah-cv.txt', import.meta.url), 'utf8');
const names = (text: string) => cvSkills(text).map((skill) => skill.name);

describe('a CV’s skills (FR-11.5, part 2a)', () => {
  it('reads the fixture’s skills section, its per-job runs and labels, with groups only from labels (AC-11.6)', () => {
    expect(cvSkills(kofiText).map((skill) => [skill.name, skill.group])).toEqual([
      ['Go', 'language'],
      ['PostgreSQL', null],
      ['Node.js/Express', null],
      ['Redis', null],
      ['TypeScript', 'language'],
      ['SQL', 'language'],
      ['Docker', 'tool'],
      ['CI/CD', 'tool'],
      ['AWS', 'tool'],
      ['Proficient in Python', null],
    ]);
    expect(cvSkills(kofiText)[0]?.quote).toBe('- Go, PostgreSQL');
  });

  it('leaves the fixture’s jobs and their facts as part 1 reads them', () => {
    expect(facts(kofiText)).toEqual([
      ['Backend Developer, Tidewater Labs', ['Moved the billing jobs from Node.js to Go.', 'Cut the nightly run from 40 to 9 minutes.']],
      ['Support Engineer, Lantern Freight', ['Answered 30 tickets a day.']],
    ]);
  });

  it('reads a per-job "Technologies:" run without ending the jobs after it (-d0’s FIX 1)', () => {
    const text = 'Experience\n\nFrontend Engineer, Acme · Aug 2024 – Mar 2025\n- Rebuilt the checkout.\nTechnologies:\n- React, Next.js\n\nProduct Designer at Harbour Maps, 2019 – 2022\n- Drew the tide map.';
    expect(facts(text)).toEqual([
      ['Frontend Engineer, Acme', ['Rebuilt the checkout.']],
      ['Product Designer, Harbour Maps', ['Drew the tide map.']],
    ]);
    expect(cvClaims(text, 'cv.txt')).toHaveLength(2);
    expect(names(text)).toEqual(['React', 'Next.js']);
  });

  it('ends a run at a blank line, a heading, a role’s line or a line that is not a list item', () => {
    expect(names('Tools\n- Git\n\n- Vim')).toEqual(['Git']);
    expect(names('Tools\n- Git\nEducation\n- Vim')).toEqual(['Git']);
    expect(names('Tools\n- Git\nThen more words\n- Vim')).toEqual(['Git']);
    // A dates-only line paired with the title below it is a role's line: the run ends there (-d0's nit 2).
    expect(names('Experience\nTools\n- Git\nAug 2024 – Mar 2025\nFrontend Engineer, Acme\n- Vim')).toEqual(['Git']);
  });

  it('reads "Stack: …" at once, and never reads a stack label as a section', () => {
    expect(cvSkills('Stack: Go, Postgres')).toEqual([
      { name: 'Go', group: null, quote: 'Stack: Go, Postgres' },
      { name: 'Postgres', group: null, quote: 'Stack: Go, Postgres' },
    ]);
    expect(cvSkills('Tools: Git').map((skill) => skill.group)).toEqual(['tool']);
    // "- Tools" under a job is a fact there, as on main: it never closes the job.
    const text = 'Experience\nFrontend Engineer, Acme · Aug 2024 – Mar 2025\n- Tools\n- Rebuilt the checkout.';
    expect(facts(text)).toEqual([['Frontend Engineer, Acme', ['Tools', 'Rebuilt the checkout.']]]);
  });

  it('reads a run written as list items under a job both ways: facts of the job and skills (-d0’s nit 1, stated)', () => {
    const text = 'Experience\nFrontend Engineer, Acme · Aug 2024 – Mar 2025\n- Technologies:\n- React, Next.js';
    expect(facts(text)).toEqual([['Frontend Engineer, Acme', ['Technologies:', 'React, Next.js']]]);
    expect(names(text)).toEqual(['React', 'Next.js']);
  });

  it('splits on commas, semicolons and dots, never on a slash, and drops a trailing full stop', () => {
    expect(names('Skills\nGo; Rust · Zig | C • CI/CD.')).toEqual(['Go', 'Rust', 'Zig', 'C', 'CI/CD']);
  });

  it('takes a short phrase as written, drops a sentence, "etc" and "and more" (-d0’s nit 4)', () => {
    expect(names('Skills\nPython (5 years)')).toEqual(['Python (5 years)']);
    expect(names('Skills\nReact and Vue')).toEqual(['React and Vue']);
    expect(names('Skills\nProficient in Python')).toEqual(['Proficient in Python']);
    expect(names('Skills\nGo, etc.\nRust, and more')).toEqual(['Go', 'Rust']);
    expect(names('Skills\nBuilt data pipelines in Python')).toEqual([]);
    expect(names('Skills\nhttps://kofi.example, kofi@mensah.example, www.kofi.example')).toEqual([]);
  });

  it('reads groups from a label’s words, and a label alone with its colon gives the group of the lines under it', () => {
    expect(groupOf('Languages')).toBe('language');
    expect(groupOf('Frameworks & libraries')).toBe('framework');
    expect(groupOf('Cloud')).toBe('platform');
    expect(groupOf('Ways of working')).toBeNull();
    expect(cvSkills('Skills\nFrameworks:\nReact, Vue\n\nRust')).toEqual([
      { name: 'React', group: 'framework', quote: 'React, Vue' },
      { name: 'Vue', group: 'framework', quote: 'React, Vue' },
      { name: 'Rust', group: null, quote: 'Rust' },
    ]);
    expect(cvSkills('Skills\n- Cloud platforms:\n- AWS').map((skill) => [skill.name, skill.group])).toEqual([['AWS', 'platform']]);
    // Stated: a "Languages" line on its own is a section heading, so the lines under it are not read.
    expect(names('Skills\nLanguages\nGo, Rust')).toEqual([]);
  });

  it('reads a line with no colon as a skill, one per line, never as a group for the lines after it (-d0’s FIX 1)', () => {
    expect(cvSkills('Skills\n\n- DevOps\n- Python\n- React\n- Cloud infrastructure\n- Agile methods\n').map((skill) => [skill.name, skill.group])).toEqual([
      ['DevOps', null],
      ['Python', null],
      ['React', null],
      ['Cloud infrastructure', null],
      ['Agile methods', null],
    ]);
    expect(cvSkills('Skills\nPython\nTooling\nReact\n').map((skill) => [skill.name, skill.group])).toEqual([
      ['Python', null],
      ['Tooling', null],
      ['React', null],
    ]);
  });

  it('reads a "Skill: level" line’s level as the skill (stated, -d0’s nit 1): the user drops it', () => {
    expect(names('Skills\nPython: Expert\nSQL: 5 years')).toEqual(['Expert', '5 years']);
  });

  it('keeps the first of a repeat, case aside, and lets a later label fill a group it had none of', () => {
    expect(cvSkills('Stack: go\n\nSkills\nLanguages: Go, Rust').map((skill) => [skill.name, skill.group])).toEqual([
      ['go', 'language'],
      ['Rust', 'language'],
    ]);
  });

  it('reads numbered lines in a skills section, under a numbered heading and in a stack run, with the number off', () => {
    expect(cvSkills('Skills\n1. React, Go\n2) TypeScript').map((skill) => skill.name)).toEqual(['React', 'Go', 'TypeScript']);
    expect(cvSkills('Experience\nEngineer at Acme, 2020 – 2022\n3. Skills\n- React').map((skill) => skill.name)).toEqual(['React']);
    expect(cvSkills('Engineer at Acme, 2020 – 2022\nTechnologies:\n1. React\n2. Go').map((skill) => skill.name)).toEqual(['React', 'Go']);
  });

  it('reads nothing before a heading or under another heading', () => {
    expect(names('Go, Rust\n\nEducation\nGo, Rust\n\nProjects\nGo, Rust')).toEqual([]);
  });
});

describe('a CV’s web addresses (FR-11.5, part 2a)', () => {
  it('reads the fixture’s two addresses, and not its email, bare domains or host paths (AC-11.6)', () => {
    expect(cvLinks(kofiText)).toEqual([
      { url: 'https://kofi.example/work', show: 'https://kofi.example/work' },
      { url: 'https://www.github.example/kofi-m', show: 'www.github.example/kofi-m' },
    ]);
  });

  it('never reads a tech name or a bare address as a link (-d0’s nit 1)', () => {
    for (const word of ['Node.js/Express', 'React.js/Next.js', 'ASP.NET/MVC', 'Node.js', 'ada.dev', 'code.example/ada-okoro', 'kofi@mensah.example']) {
      expect(cvLinks(`Kofi · ${word}`)).toEqual([]);
    }
  });

  it('takes punctuation off, refuses a user name or a numbered host, and keeps one per address', () => {
    expect(cvLinks('(https://kofi.example/a). "www.kofi.example/a" https://kofi.example/a/').map((link) => link.show)).toEqual(['https://kofi.example/a']);
    expect(cvLinks('https://kofi:secret@kofi.example https://1.5 www.2.2')).toEqual([]);
  });

  it('adds a Word file’s web link targets the text doesn’t print, with nothing shown, and never another scheme', () => {
    expect(cvLinks('www.kofi.example', ['https://kofi.example/', 'https://github.example/kofi-m', 'mailto:kofi@mensah.example', 'file:///C:/cv.docx', 'github.example/x'])).toEqual([
      { url: 'https://www.kofi.example/', show: 'www.kofi.example' },
      { url: 'https://github.example/kofi-m', show: '' },
    ]);
  });
});

describe('adding a CV’s skills (FR-11.5, FR-11.6)', () => {
  it('adds every kept skill with its group and no facts, all or nothing', () => {
    const result = addSkills(emptyBank(), [
      { name: 'Go', group: 'language' },
      { name: 'Docker', group: 'tool' },
    ]);
    expect(result.kind === 'ok' && result.bank.skills).toEqual([
      { name: 'Go', aliases: [], group: 'language', factIds: [] },
      { name: 'Docker', aliases: [], group: 'tool', factIds: [] },
    ]);
    const bank = emptyBank();
    const refused = addSkills(bank, [
      { name: 'Go', group: 'language' },
      { name: 'go', group: 'language' },
    ]);
    expect(refused).toMatchObject({ kind: 'invalid', code: 'skill-taken' });
    expect(bank.skills).toEqual([]);
    expect(addSkills(bank, [])).toMatchObject({ kind: 'invalid', code: 'empty' });
  });

  it('marks a skill the bank holds by its name or another name, and a link by its address however it is written', () => {
    const bank = { ...emptyBank(), skills: [{ name: 'React', aliases: ['React.js'], group: 'framework' as const, factIds: [] }] };
    expect(skillHeld(bank, ' react.JS ')).toBe(true);
    expect(skillHeld(bank, 'Vue')).toBe(false);
    const withLink = { ...bank, person: { ...bank.person, links: [{ label: '', url: 'http://www.kofi.example/a/', show: '' }] } };
    expect(linkHeld(withLink, 'https://kofi.example/a')).toBe(true);
    expect(linkHeld(withLink, 'https://kofi.example/b')).toBe(false);
  });
});
