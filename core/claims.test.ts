import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyBank, writeBank } from './bank';
import { findConflicts, pickedDates } from './bank-conflicts';
import { acceptSuggestion } from './bank-import';
import { cvClaims, cvRoles, titleAndEmployer, writeUpClaims } from './claims';
import { importWriteUps } from './write-ups';

const folder = new URL('../fixtures/write-ups/', import.meta.url);
const writeUps = readdirSync(folder).map((name) => ({ name: `write-ups/${name}`, text: readFileSync(new URL(name, folder), 'utf8') }));
const cvText = readFileSync(new URL('../fixtures/cv/ada-okoro-cv.txt', import.meta.url), 'utf8');
const sentence = (text: string) => writeUpClaims({ name: 'x.md', text });

describe('claims from write-ups', () => {
  it('reads a role\'s dates from a sentence that names the employer after "at"', () => {
    const claims = writeUps.flatMap(writeUpClaims);
    expect(claims).toEqual([
      {
        subject: { kind: 'role', employer: 'Acme' },
        value: { field: 'dates', start: '2024-09', end: '2025-03' },
        source: { kind: 'portfolio', ref: 'write-ups/acme-checkout.md' },
        quote: 'I was a frontend engineer at Acme from Sep 2024 to Mar 2025.',
      },
    ]);
    // The quote is the sentence exactly as the file has it.
    expect(writeUps.find((file) => file.name.endsWith('acme-checkout.md'))?.text).toContain(claims[0]?.quote);
  });

  it('takes a name ended by "from", a comma, a bracket, the range or the sentence', () => {
    expect(sentence('I worked at Acme Sep 2024 – Mar 2025.').map((claim) => claim.subject)).toEqual([{ kind: 'role', employer: 'Acme' }]);
    expect(sentence('I was an engineer at Acme Ltd, 2023 to 2024.').map((claim) => claim.subject)).toEqual([{ kind: 'role', employer: 'Acme Ltd' }]);
    expect(sentence('From Sep 2024 to Mar 2025 I worked at Acme.').map((claim) => claim.value)).toEqual([{ field: 'dates', start: '2024-09', end: '2025-03' }]);
    expect(sentence('I was a designer at Harbour Maps (Jan 2019 – Jun 2022).')).toHaveLength(1);
  });

  it('makes no claim from words that are not an employer, or that name two', () => {
    expect(sentence('We ran it at scale from 2023 to 2024.')).toEqual([]);
    expect(sentence('I worked at night from 2023 to 2024.')).toEqual([]);
    expect(sentence('I spoke at Google Cloud Next from 2023 to 2024.')).toEqual([]);
    expect(sentence('I worked at Google Cloud Next in Paris from 2023 to 2024.')).toEqual([]);
    expect(sentence('I worked at Acme and at Harbour Maps from 2020 to 2022.')).toEqual([]);
    expect(sentence('I worked at Acme from 2020 to 2021 and 2022 to 2023.')).toEqual([]);
    expect(sentence('I worked at Acme in 2024.')).toEqual([]);
  });

  it('skips fenced code', () => {
    expect(sentence('```\nI worked at Acme from 2020 to 2021.\n```')).toEqual([]);
  });
});

describe('claims from a CV\'s text', () => {
  it('reads each role line, with its title, employer, dates and the line itself', () => {
    const claims = cvClaims(cvText, 'cv/ada-okoro-cv.txt');
    expect(claims.map((claim) => [claim.subject, claim.value])).toEqual([
      [{ kind: 'role', employer: 'Acme', title: 'Frontend Engineer' }, { field: 'dates', start: '2024-08', end: '2025-03' }],
      [{ kind: 'role', employer: 'Harbour Maps', title: 'Product Designer' }, { field: 'dates', start: '2019-01', end: '2022-06' }],
      [{ kind: 'role', employer: 'Okoro Studio', title: 'Freelance developer' }, { field: 'dates', start: '2022', end: 'present' }],
    ]);
    expect(claims.map((claim) => claim.quote)).toEqual([
      'Frontend Engineer, Acme · Aug 2024 – Mar 2025',
      'Product Designer — Harbour Maps, Porto\nJan 2019 – Jun 2022',
      'Freelance developer at Okoro Studio, 2022 – present',
    ]);
    for (const claim of claims) expect(cvText).toContain(claim.quote);
    expect(claims.every((claim) => claim.source.kind === 'cv' && claim.source.ref === 'cv/ada-okoro-cv.txt')).toBe(true);
  });

  it('reads the order from the side that holds a job title, and gives nothing when it can\'t tell', () => {
    expect(titleAndEmployer('Acme — Frontend Engineer')).toEqual({ title: 'Frontend Engineer', employer: 'Acme' });
    expect(titleAndEmployer('Frontend Engineer — Acme, Lisbon')).toEqual({ title: 'Frontend Engineer', employer: 'Acme' });
    expect(titleAndEmployer('Lead Engineer, Engineering Co')).toEqual({ title: 'Lead Engineer', employer: 'Engineering Co' });
    expect(titleAndEmployer('Acme — Harbour Maps')).toBeNull();
    expect(titleAndEmployer('Engineer — Developer Tools Inc')).toBeNull();
    expect(titleAndEmployer('Senior Frontend Engineer')).toBeNull();
    expect(titleAndEmployer('Freelance developer at Okoro Studio')).toEqual({ title: 'Freelance developer', employer: 'Okoro Studio' });
    expect(cvClaims('Acme — Frontend Engineer · Aug 2024 – Mar 2025', 'cv.txt')[0]?.subject).toEqual({ kind: 'role', employer: 'Acme', title: 'Frontend Engineer' });
  });

  it('makes no claim from a line with no range, no employer, or under Education or Projects', () => {
    expect(cvClaims('Frontend Engineer, Acme · Aug 2024', 'cv.txt')).toEqual([]);
    expect(cvClaims('Worked with a team of 12 from 2020 to 2021 on maps.', 'cv.txt')).toEqual([]);
    expect(cvClaims('Education\nBSc Computer Science, Lakeside University, 2015 – 2019', 'cv.txt')).toEqual([]);
    expect(cvClaims('## Projects\nTide Chart — lead engineer, Nov 2024 – Jun 2025', 'cv.txt')).toEqual([]);
    // A date-only line reads only the line right above it.
    expect(cvClaims('Frontend Engineer — Acme\n\nAug 2024 – Mar 2025', 'cv.txt')).toEqual([]);
  });
});

describe('a conflict from the write-ups and the CV (AC-11.3)', () => {
  const claims = [...writeUps.flatMap(writeUpClaims), ...cvClaims(cvText, 'cv/ada-okoro-cv.txt')];

  it('raises a conflict for Acme\'s dates, with both values and both sources, and saves nothing', () => {
    const bank = emptyBank();
    const before = writeBank(bank);
    const { conflicts, untied } = findConflicts(claims);
    expect(untied).toEqual([]);
    expect(conflicts).toHaveLength(1);
    const [conflict] = conflicts;
    expect(conflict?.subject).toEqual({ kind: 'role', employer: 'Acme', title: 'Frontend Engineer' });
    expect(conflict?.options.map((option) => [option.value, option.claims.map((claim) => [claim.source.kind, claim.source.ref, claim.quote])])).toEqual([
      [{ field: 'dates', start: '2024-09', end: '2025-03' }, [['portfolio', 'write-ups/acme-checkout.md', 'I was a frontend engineer at Acme from Sep 2024 to Mar 2025.']]],
      [{ field: 'dates', start: '2024-08', end: '2025-03' }, [['cv', 'cv/ada-okoro-cv.txt', 'Frontend Engineer, Acme · Aug 2024 – Mar 2025']]],
    ]);
    expect(writeBank(bank)).toBe(before);
  });

  it('puts the picked months into the bank only when the role is added', () => {
    const conflict = findConflicts(claims).conflicts[0]!;
    const picked = pickedDates(conflict, 1);
    expect(picked).toEqual({ kind: 'ok', start: '2024-08', end: '2025-03' });
    if (picked.kind !== 'ok') return;
    const acme = importWriteUps(writeUps).find((entry) => entry.file.endsWith('acme-checkout.md'))!;
    const result = acceptSuggestion(emptyBank(), acme, {
      target: { kind: 'role', employer: 'Acme', title: 'Frontend Engineer', start: picked.start, end: picked.end, roleKind: 'employee', stack: ['Next.js'] },
      facts: [{ kind: 'keep' }, { kind: 'drop' }, { kind: 'drop' }],
    });
    expect(result.kind === 'ok' && result.bank.roles).toEqual([
      { id: 'r_acme', employer: 'Acme', title: 'Frontend Engineer', start: '2024-08', end: '2025-03', kind: 'employee', stack: ['Next.js'] },
    ]);
  });

  it('refuses a pick with only years, and a pick that isn\'t shown', () => {
    const years = findConflicts([...claims, ...cvClaims('Frontend Engineer, Acme, 2024 – 2025', 'cv2.txt')]).conflicts[0]!;
    expect(pickedDates(years, 2)).toEqual({ kind: 'invalid', problem: 'This value has no months. Type the months instead.' });
    expect(pickedDates(years, 9)).toEqual({ kind: 'invalid', problem: 'Pick one of the 3 values shown.' });
  });
});

describe('claims the sources never make', () => {
  const pairs = (text: string) => cvClaims(text, 'cv.txt').map((claim) => [claim.subject.kind === 'role' ? claim.subject.employer : '', claim.value]);

  it('pairs dates written above their titles with the title below, never the role above', () => {
    expect(pairs('Experience\nAug 2024 – Mar 2025\nFrontend Engineer, Acme\nJan 2019 – Jun 2022\nProduct Designer, Harbour Maps')).toEqual([
      ['Acme', { field: 'dates', start: '2024-08', end: '2025-03' }],
      ['Harbour Maps', { field: 'dates', start: '2019-01', end: '2022-06' }],
    ]);
  });

  it('still pairs dates written below their titles, with or without blank lines', () => {
    const below = [
      ['Acme', { field: 'dates', start: '2024-08', end: '2025-03' }],
      ['Harbour Maps', { field: 'dates', start: '2019-01', end: '2022-06' }],
    ];
    expect(pairs('Experience\nFrontend Engineer, Acme\nAug 2024 – Mar 2025\nProduct Designer, Harbour Maps\nJan 2019 – Jun 2022')).toEqual(below);
    expect(pairs('Frontend Engineer, Acme\nAug 2024 – Mar 2025\n\nProduct Designer, Harbour Maps\nJan 2019 – Jun 2022')).toEqual(below);
  });

  it('gives no claim when a dates line sits between two titles and nothing shows the layout', () => {
    expect(pairs('Frontend Engineer, Acme\nAug 2024 – Mar 2025\nProduct Designer, Harbour Maps')).toEqual([]);
  });

  it('reads "range, then Title, Employer", and never puts a date in a title or an employer', () => {
    const claims = cvClaims('2022 – present    Senior Engineer, Globex\n2019 – 2022       Engineer, Acme', 'cv.txt');
    expect(claims.map((claim) => [claim.subject, claim.value])).toEqual([
      [{ kind: 'role', employer: 'Globex', title: 'Senior Engineer' }, { field: 'dates', start: '2022', end: 'present' }],
      [{ kind: 'role', employer: 'Acme', title: 'Engineer' }, { field: 'dates', start: '2019', end: '2022' }],
    ]);
    expect(titleAndEmployer('present Senior Engineer, 2022 Globex')).toBeNull();
  });

  it('reads "Title at Employer" even when a dash and a place follow', () => {
    expect(titleAndEmployer('Engineer at Acme - London')).toEqual({ title: 'Engineer', employer: 'Acme' });
    expect(cvClaims('Engineer at Acme - London, 2020 – 2022', 'cv.txt')[0]?.subject).toEqual({ kind: 'role', employer: 'Acme', title: 'Engineer' });
  });

  it('needs a work verb or a role noun right before "at"', () => {
    expect(sentence('The site was hosted at Vercel from Jan 2023 to Mar 2024.')).toEqual([]);
    expect(sentence('The talk was at PyCon from 2023 to 2024.')).toEqual([]);
    expect(sentence('I was a student at Lakeside University from 2015 to 2019.')).toEqual([]);
    expect(sentence('Our lead met clients at Lisbon from Sep 2024 to Mar 2025.')).toEqual([]);
    expect(sentence('I was a frontend engineer at Acme from Sep 2024 to Mar 2025.').map((claim) => claim.subject)).toEqual([{ kind: 'role', employer: 'Acme' }]);
    expect(sentence('From Sep 2024 to Mar 2025 I worked at Acme.').map((claim) => claim.subject)).toEqual([{ kind: 'role', employer: 'Acme' }]);
  });
});

describe('a role line code can\'t read still owns its dates', () => {
  const pairs = (text: string) => cvClaims(text, 'cv.txt').map((claim) => [claim.subject.kind === 'role' ? claim.subject.employer : '', claim.value]);

  it('never moves a barista\'s dates onto the next role', () => {
    expect(pairs('Experience\nBarista, Cafe Uno\n2015 – 2017\nFrontend Engineer, Acme\n2019 – 2022')).toEqual([
      ['Acme', { field: 'dates', start: '2019', end: '2022' }],
    ]);
  });

  it('never moves a nurse\'s dates onto the next role, and still reads the roles around it', () => {
    expect(
      pairs('Experience\nFrontend Engineer, Acme\n2022 – present\nNurse, City Hospital\n2015 – 2017\nProduct Designer, Harbour Maps\n2019 – 2022'),
    ).toEqual([
      ['Acme', { field: 'dates', start: '2022', end: 'present' }],
      ['Harbour Maps', { field: 'dates', start: '2019', end: '2022' }],
    ]);
  });

  it('lets a bullet or a blank line through, since neither can be a role', () => {
    expect(pairs('Frontend Engineer, Acme\n2019 – 2022\n- Built the checkout.')).toEqual([['Acme', { field: 'dates', start: '2019', end: '2022' }]]);
    expect(pairs('Frontend Engineer, Acme\n2019 – 2022\n\nNurse, City Hospital')).toEqual([['Acme', { field: 'dates', start: '2019', end: '2022' }]]);
  });
});

describe('lines that are never a role', () => {
  const pairs = (text: string) => cvClaims(text, 'cv.txt').map((claim) => [claim.subject, claim.value]);

  it('never reads a bullet as a role', () => {
    expect(pairs('Nurse, City Hospital\n- Worked with the head doctor, Ward 5\n2015 – 2017')).toEqual([]);
  });

  it('never reads a description with "at" in a neighbour line as a role', () => {
    expect(pairs('Frontend Engineer, Acme · 2019 – 2022\nWorked closely with the team at Stripe\n2015 – 2017')).toEqual([
      [{ kind: 'role', employer: 'Acme', title: 'Frontend Engineer' }, { field: 'dates', start: '2019', end: '2022' }],
    ]);
    // A neighbour "Title at Employer" with a job-title word is still read.
    expect(pairs('Freelance developer at Okoro Studio\n2022 – present')).toEqual([
      [{ kind: 'role', employer: 'Okoro Studio', title: 'Freelance developer' }, { field: 'dates', start: '2022', end: 'present' }],
    ]);
  });
});

describe('skills headings (FR-11.5, part 2a, FRD D31)', () => {
  const pairs = (text: string) => cvClaims(text, 'cv.txt').map((claim) => claim.subject);

  it('reads no role under Technical Skills, Key Skills or Core Skills, written as a heading or a list item', () => {
    for (const heading of ['Technical Skills', 'Key skills:', '## Core Skills', '- Technical Skills']) {
      expect(pairs(`Experience\n${heading}\nFrontend Engineer, Acme · 2019 – 2022`)).toEqual([]);
    }
  });

  it('never makes a section of a per-job label, so the jobs after it are still read', () => {
    for (const label of ['Tech stack', 'Stack:', 'Technologies:', 'Tools', 'Tools and technologies', '- Tools']) {
      expect(pairs(`Experience\nFrontend Engineer, Acme · 2019 – 2022\n${label}\nProduct Designer at Harbour Maps, 2022 – 2024`)).toHaveLength(2);
    }
  });
});

describe('numbered lines in a CV (FRD D30)', () => {
  const claims = (text: string) => cvClaims(text, 'cv.txt').map((claim) => [claim.subject, claim.value]);
  const line = (text: string) => cvRoles(text).lines[0];

  it('reads a numbered section name as that heading', () => {
    for (const heading of ['1. Experience', '2) Education', '3. Skills', '10. Projects']) expect(line(heading)?.heading).toBe(true);
    // Under a numbered Education heading, a line written like a job is no role.
    expect(claims('Engineer at Acme, 2020 – 2022\n2. Education\nResearch Assistant at Lakeside University, 2016 – 2018')).toEqual([
      [{ kind: 'role', employer: 'Acme', title: 'Engineer' }, { field: 'dates', start: '2020', end: '2022' }],
    ]);
  });

  it('lets a numbered item through a pairing, as a bullet, since neither can be a role', () => {
    expect(claims('Engineer at Acme\n2020 – 2022\n1. Built X.')).toEqual([
      [{ kind: 'role', employer: 'Acme', title: 'Engineer' }, { field: 'dates', start: '2020', end: '2022' }],
    ]);
  });

  it('stated limit: a numbered job line with no dates on it is never a role neighbour, so its role is lost', () => {
    expect(claims('1. Engineer at Acme\n2020 – 2022\n2. Designer at Globex\n2019 – 2020')).toEqual([]);
    expect(claims('- Engineer at Acme\n2020 – 2022\n- Designer at Globex\n2019 – 2020')).toEqual([]);
  });

  it('takes the list mark off a job line with its dates: a number, or "+"', () => {
    for (const text of ['1. Engineer at Acme, 2020 – 2022', '2) Engineer at Acme, 2020 – 2022', '+ Engineer at Acme, 2020 – 2022', '- Engineer at Acme, 2020 – 2022']) {
      expect(claims(text)).toEqual([[{ kind: 'role', employer: 'Acme', title: 'Engineer' }, { field: 'dates', start: '2020', end: '2022' }]]);
    }
    expect(titleAndEmployer('+ Engineer at Acme')).toEqual({ title: 'Engineer', employer: 'Acme' });
  });

  it('never reads a year, a decimal or a thousands dot as a list mark', () => {
    for (const text of ['2024. Moved to Lisbon.', '1.5 years in Go', '10.000 users served']) {
      expect(line(text)).toMatchObject({ bullet: false, plain: true });
    }
    // Being plain, such a line still blocks a pairing.
    expect(claims('Engineer at Acme\n2020 – 2022\n1.5 years in Go')).toEqual([]);
  });

  it('reads a lone "3." as plain, as a lone "-" (cvEntries passes over both)', () => {
    for (const text of ['3.', '-']) expect(line(text)).toMatchObject({ bullet: false, plain: true });
  });
});
