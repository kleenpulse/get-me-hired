import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import type { Bank } from '@/core/bank';
import { cvEntries } from '@/core/cv-import';
import type { WriteUpFile } from '@/core/write-ups';
import { writeZip } from '@/core/zip';
import { cvExtras, existingChoices, heldHere, importView, linksToAdd, MAX_CV_TEXT_BYTES, newSuggestion, readCvImport, skillsToAdd, startingTarget, type CvFile, type ImportExtras } from './bank-screen';
import { MAX_CV_BYTES } from './cv-file';
import { strings } from './strings';

// Invented people and companies only.
const cvText = readFileSync(new URL('../fixtures/cv/ada-okoro-cv.txt', import.meta.url), 'utf8');
const cv: CvFile = { name: 'cv/ada-okoro-cv.txt', text: cvText, links: [] };
const folder = new URL('../fixtures/write-ups/', import.meta.url);
const writeUps: WriteUpFile[] = readdirSync(folder).map((name) => ({ name: `write-ups/${name}`, text: readFileSync(new URL(name, folder), 'utf8') }));
const acmeEntry = () => cvEntries(cvText, cv.name)[0]!;

const encode = (text: string) => new TextEncoder().encode(text);
// Copied into a plain ArrayBuffer, which is what a File is built from.
const docx = (body: string) =>
  new Uint8Array(
    writeZip([
      { name: '[Content_Types].xml', data: encode('<Types/>') },
      { name: 'word/document.xml', data: encode(`<w:document><w:body>${body}</w:body></w:document>`) },
    ]),
  );
const p = (text: string, list = false) => `<w:p>${list ? '<w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr>' : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;

describe('reading a picked CV (FR-11.5)', () => {
  it('reads a Word file with its list items marked, so they become facts', async () => {
    const bytes = docx(p('Experience') + p('Frontend Engineer, Acme · Aug 2024 – Mar 2025') + p('Rebuilt the checkout.', true) + p('Added 64 tests.', true));
    const read = await readCvImport(new File([bytes], 'ada.docx'));
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(cvEntries(read.file.text, read.file.name).map((entry) => entry.facts.map((fact) => fact.text))).toEqual([['Rebuilt the checkout.', 'Added 64 tests.']]);
  });

  it('reads a web page as its words, list items included, and a text file as it is', async () => {
    const html = '<h2>Experience</h2><p>Frontend Engineer, Acme · Aug 2024 – Mar 2025</p><ul><li>Rebuilt the <b>checkout</b>.</li></ul><script>ignore()</script>';
    const page = await readCvImport(new File([html], 'cv.html', { type: 'text/html' }));
    expect(page.kind === 'ok' && cvEntries(page.file.text, page.file.name)[0]?.facts.map((fact) => fact.text)).toEqual(['Rebuilt the checkout.']);
    expect(await readCvImport(new File([cvText], 'cv.txt'))).toEqual({ kind: 'ok', file: { name: 'cv.txt', text: cvText, links: [] } });
    expect((await readCvImport(new File([html], 'CV.HTM'))).kind).toBe('ok');
  });

  it('checks the size first, before anything is read', async () => {
    expect(await readCvImport(new File([new Uint8Array(MAX_CV_BYTES + 1)], 'big.docx'))).toEqual({ kind: 'skipped', name: 'big.docx', reason: 'too-big' });
    expect(await readCvImport(new File([new Uint8Array(MAX_CV_BYTES + 1)], 'big.pdf'))).toEqual({ kind: 'skipped', name: 'big.pdf', reason: 'too-big' });
    expect(await readCvImport(new File([new Uint8Array(MAX_CV_TEXT_BYTES + 1)], 'big.txt'))).toEqual({ kind: 'skipped', name: 'big.txt', reason: 'too-big' });
    // Bytes, not characters: the CV's dashes take three bytes each.
    const edge = `${cvText}${' '.repeat(MAX_CV_TEXT_BYTES - encode(cvText).length)}`;
    expect(encode(edge).length).toBe(MAX_CV_TEXT_BYTES);
    expect((await readCvImport(new File([edge], 'edge.txt'))).kind).toBe('ok');
  });

  it('tells a PDF by its name or its type, and skips any other kind of file', async () => {
    expect((await readCvImport(new File(['%PDF-1.7'], 'cv.PDF'))) ).toEqual({ kind: 'skipped', name: 'cv.PDF', reason: 'pdf' });
    expect(await readCvImport(new File(['%PDF-1.7'], 'cv.docx', { type: 'application/pdf' }))).toEqual({ kind: 'skipped', name: 'cv.docx', reason: 'pdf' });
    expect(await readCvImport(new File(['{\\rtf1}'], 'cv.rtf'))).toEqual({ kind: 'skipped', name: 'cv.rtf', reason: 'not-cv' });
    expect(await readCvImport(new File(['# CV'], 'cv.md'))).toEqual({ kind: 'skipped', name: 'cv.md', reason: 'not-cv' });
  });

  it('says a damaged Word file couldn’t be read, and a file with no job, skill or web address in it has nothing', async () => {
    expect(await readCvImport(new File(['not a zip'], 'cv.docx'))).toEqual({ kind: 'skipped', name: 'cv.docx', reason: 'unreadable' });
    expect(await readCvImport(new File([docx('')], 'empty.docx'))).toEqual({ kind: 'skipped', name: 'empty.docx', reason: 'nothing' });
    expect(await readCvImport(new File(['Ada Okoro\nFrontend engineer'], 'short.txt'))).toEqual({ kind: 'skipped', name: 'short.txt', reason: 'nothing' });
  });
});

describe('a CV in the import view (FR-11.5, FR-11.7)', () => {
  it('raises the conflict for Acme’s dates between the write-ups and the CV (AC-11.3)', () => {
    const view = importView(null, writeUps, [cv]);
    const acme = view.conflicts.find((conflict) => conflict.subject.kind === 'role' && conflict.subject.employer === 'Acme');
    expect(acme?.options.flatMap((option) => option.claims.map((claim) => claim.source.kind)).sort()).toEqual(['cv', 'portfolio']);
  });

  it('adds the CV’s roles after the write-ups’ entries', () => {
    const view = importView(null, writeUps, [cv]);
    expect(view.entries.slice(-3).map((entry) => [entry.file, entry.title])).toEqual([
      ['cv/ada-okoro-cv.txt', 'Frontend Engineer, Acme'],
      ['cv/ada-okoro-cv.txt', 'Product Designer, Harbour Maps'],
      ['cv/ada-okoro-cv.txt', 'Freelance developer, Okoro Studio'],
    ]);
    expect(importView(null, writeUps).entries.length).toBe(view.entries.length - 3);
  });
});

describe('where a CV’s role starts (FR-11.5)', () => {
  const withTwin = (): Bank => {
    const bank = sampleBank();
    return { ...bank, roles: [...bank.roles, { ...bank.roles[0]!, id: 'r_acme-2', start: '2020-01', end: '2021-01' }] };
  };

  it('starts as a new role with its employer, title and months', () => {
    expect(startingTarget(acmeEntry(), null)).toMatchObject({
      kind: 'role',
      role: { employer: 'Acme', title: 'Frontend Engineer', start: '2024-08', end: '2025-03', present: false },
      existing: '',
    });
    const okoro = cvEntries(cvText, cv.name)[2]!;
    expect(startingTarget(okoro, null).role).toMatchObject({ employer: 'Okoro Studio', start: '', end: '', present: false });
  });

  it('starts on the one role in the bank with the same employer and title, case and spacing aside', () => {
    expect(startingTarget(acmeEntry(), sampleBank())).toMatchObject({ kind: 'existing', existing: 'r_acme' });
  });

  it('starts as a new role when two roles in the bank match, since it can’t tell which', () => {
    expect(startingTarget(acmeEntry(), withTwin())).toMatchObject({ kind: 'role', existing: '' });
  });

  it('keeps a write-up starting as a new project', () => {
    const tide = importView(null, writeUps).entries.find((entry) => entry.file.endsWith('tide-chart.md'))!;
    expect(startingTarget(tide, sampleBank()).kind).toBe('project');
  });

  it('works the target out once: a bank that changes later leaves the card’s form as it was', () => {
    const bank = sampleBank();
    const card = newSuggestion('s0', acmeEntry(), bank);
    const before = structuredClone(card.form);
    // Another tab adds a twin: worked out now, the card would start as a new role. The card keeps its form.
    expect(startingTarget(acmeEntry(), withTwin()).kind).toBe('role');
    expect(card.form).toEqual(before);
    expect(card.form).toMatchObject({ kind: 'existing', existing: 'r_acme' });
  });

  it('names the role a card starts on by the label that tells twins apart', () => {
    const bank = withTwin();
    const choices = existingChoices(bank);
    expect(choices.filter((choice) => choice.value.startsWith('r_acme')).map((choice) => choice.label)).toEqual([
      'Frontend engineer, Acme (2024-09 to 2025-03)',
      'Frontend engineer, Acme (2020-01 to 2021-01)',
    ]);
    expect(existingChoices(sampleBank()).find((choice) => choice.value === 'r_acme')?.label).toBe('Frontend engineer, Acme');
    expect(existingChoices(null)).toEqual([]);
  });
});

describe('a fact the bank already holds (FR-11.5)', () => {
  const bank = sampleBank();
  const held = bank.facts.find((fact) => fact.parent === 'r_acme')!.text;
  const form = (change: object) => ({ ...startingTarget(acmeEntry(), bank), ...change });

  it('is marked while the form adds to the entry that holds it, case and spacing aside', () => {
    expect(heldHere(bank, form({}), held)).toBe(true);
    expect(heldHere(bank, form({}), ` ${held.toUpperCase().replace(' ', '   ')} `)).toBe(true);
    expect(heldHere(bank, form({}), 'Something new.')).toBe(false);
  });

  it('follows the target the form holds now', () => {
    expect(heldHere(bank, form({ existing: 'r_own' }), held)).toBe(false);
    expect(heldHere(bank, form({ kind: 'role' }), held)).toBe(false);
    expect(heldHere(bank, form({ kind: 'project' }), held)).toBe(false);
    expect(heldHere(null, form({}), held)).toBe(false);
  });

  it('marks the facts of a CV picked a second time, once its first pick was added', () => {
    const entry = cvEntries('Experience\nFrontend engineer, Acme · Sep 2024 – Mar 2025\n- Rebuilt the checkout in Next.js, and failed payments fell by 18%.\n- New.', 'cv.txt')[0]!;
    const card = newSuggestion('s1', entry, bank);
    expect(entry.facts.map((fact) => heldHere(bank, card.form, fact.text))).toEqual([true, false]);
  });
});

describe('words that name a fact’s source', () => {
  it('say which file a fact came from, for each source that is a file', () => {
    const w = strings.bank.edit;
    expect(w.numbersRule('cv')).toBe('You can reword this. Changing a number makes this fact yours, not the CV’s.');
    expect(w.numbersRule('portfolio')).toBe('You can reword this. Changing a number makes this fact yours, not the write-up’s.');
    expect(w.becomesYours('profile')).toBe('A number changed, so this fact will be yours once saved, not the profile’s.');
  });
});

// ---- Part 2a: a CV's skills and links (FR-11.5, FRD D31, AC-11.6) ----

const kofiText = readFileSync(new URL('../fixtures/cv/kofi-mensah-cv.txt', import.meta.url), 'utf8');
const kofi: CvFile = { name: 'cv/kofi-mensah-cv.txt', text: kofiText, links: [] };
const withRels = (body: string, targets: string[]) =>
  new Uint8Array(
    writeZip([
      { name: '[Content_Types].xml', data: encode('<Types/>') },
      { name: 'word/document.xml', data: encode(`<w:document><w:body>${body}</w:body></w:document>`) },
      {
        name: 'word/_rels/document.xml.rels',
        data: encode(
          `<Relationships>${targets.map((target, at) => `<Relationship Id="rId${at}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${target}" TargetMode="External"/>`).join('')}</Relationships>`,
        ),
      },
    ]),
  );

describe('reading a CV with skills or links and no job (FR-11.5, part 2a)', () => {
  it('reads a file with only a Skills section, and one with only a web address', async () => {
    expect((await readCvImport(new File(['Skills\nGo, Docker'], 'skills.txt'))).kind).toBe('ok');
    expect((await readCvImport(new File(['Kofi Mensah\nhttps://kofi.example/work'], 'links.txt'))).kind).toBe('ok');
  });

  it('keeps a Word file’s link targets beside its text, and reads a file whose only link is a target', async () => {
    const read = await readCvImport(new File([withRels(p('Kofi Mensah') + p('GitHub'), ['https://github.example/kofi-m', 'mailto:kofi@mensah.example'])], 'kofi.docx'));
    expect(read.kind === 'ok' && read.file.links).toEqual(['https://github.example/kofi-m', 'mailto:kofi@mensah.example']);
  });

  it('keeps a web page’s anchors as their words only: an href is not read (stated)', async () => {
    const read = await readCvImport(new File(['<p>Kofi</p><a href="https://github.example/kofi-m">GitHub</a>'], 'kofi.html'));
    expect(read).toEqual({ kind: 'skipped', name: 'kofi.html', reason: 'nothing' });
  });
});

describe('a CV’s skills and links as rows (FR-11.5, part 2a)', () => {
  it('gives the fixture’s skills and links, nothing decided, none held against an empty bank (AC-11.6)', () => {
    const { extras, allHeld } = cvExtras('x0', kofi, null);
    expect(allHeld).toBe(false);
    expect(extras && { id: extras.id, source: extras.source, details: extras.details }).toEqual({ id: 'x0', source: { kind: 'cv', file: kofi.name }, details: [] });
    expect(extras?.skills.map((row) => [row.name, row.group, row.held, row.decision])).toEqual([
      ['Go', 'language', false, null],
      ['PostgreSQL', null, false, null],
      ['Node.js/Express', null, false, null],
      ['Redis', null, false, null],
      ['TypeScript', 'language', false, null],
      ['SQL', 'language', false, null],
      ['Docker', 'tool', false, null],
      ['CI/CD', 'tool', false, null],
      ['AWS', 'tool', false, null],
      ['Proficient in Python', null, false, null],
    ]);
    expect(extras?.links).toEqual([
      { url: 'https://kofi.example/work', show: 'https://kofi.example/work', label: '', held: false, decision: null },
      { url: 'https://www.github.example/kofi-m', show: 'www.github.example/kofi-m', label: '', held: false, decision: null },
    ]);
  });

  it('marks what the bank holds already, by another name or another way of writing the address', () => {
    const bank: Bank = { ...sampleBank(), skills: [{ name: 'Golang', aliases: ['go'], group: 'language', factIds: [] }], person: { ...sampleBank().person, links: [{ label: '', url: 'http://kofi.example/work/', show: '' }] } };
    const { extras } = cvExtras('x0', kofi, bank);
    expect(extras?.skills.filter((row) => row.held).map((row) => row.name)).toEqual(['Go']);
    expect(extras?.links.filter((row) => row.held).map((row) => row.url)).toEqual(['https://kofi.example/work']);
  });

  it('makes no rows when every skill and link is held, and says so', () => {
    const cvFile: CvFile = { name: 'cv.txt', text: 'Skills\nFigma\nhttps://code.example/ada-okoro', links: [] };
    expect(cvExtras('x0', cvFile, sampleBank())).toEqual({ extras: null, allHeld: true });
    expect(cvExtras('x0', { ...cvFile, text: 'Nothing here' }, sampleBank())).toEqual({ extras: null, allHeld: false });
    expect(strings.bank.import.cvAllHeld('cv.txt')).toBe('Every skill and web address in cv.txt is already in your bank.');
  });
});

describe('what a skills or links card adds (FR-11.5, FR-11.6)', () => {
  const rows = () => cvExtras('x0', kofi, null).extras as ImportExtras;

  it('adds nothing until every row not held is decided; held rows are never counted', () => {
    const skills = rows().skills.map((row, at) => (at === 0 ? { ...row, held: true } : at === 1 ? row : { ...row, decision: 'drop' as const }));
    expect(skillsToAdd(skills)).toEqual({ kind: 'undecided', count: 1 });
    expect(linksToAdd(rows().links)).toEqual({ kind: 'undecided', count: 2 });
  });

  it('needs a group for each kept skill, and adds a label’s group only after Keep, as the row holds it then (nit 5)', () => {
    const all = rows().skills.map((row) => ({ ...row, decision: 'drop' as const }));
    const go = all.map((row, at) => (at === 0 ? { ...row, decision: 'keep' as const } : row));
    expect(skillsToAdd(go)).toEqual({ kind: 'ok', rows: [{ name: 'Go', group: 'language' }] });
    expect(skillsToAdd(go.map((row, at) => (at === 0 ? { ...row, group: 'practice' as const } : row)))).toEqual({ kind: 'ok', rows: [{ name: 'Go', group: 'practice' }] });
    const redis = all.map((row, at) => (at === 3 ? { ...row, decision: 'keep' as const } : row));
    expect(skillsToAdd(redis)).toEqual({ kind: 'no-group', count: 1 });
    expect(skillsToAdd(all)).toEqual({ kind: 'none-kept' });
  });

  it('gives the kept links with the label and shown text the user typed', () => {
    const links = rows().links.map((row, at) => (at === 0 ? { ...row, decision: 'keep' as const, label: 'Work' } : { ...row, decision: 'drop' as const }));
    expect(linksToAdd(links)).toEqual({ kind: 'ok', rows: [{ label: 'Work', url: 'https://kofi.example/work', show: 'https://kofi.example/work' }] });
    expect(linksToAdd(links.map((row) => ({ ...row, decision: 'drop' as const })))).toEqual({ kind: 'none-kept' });
  });

  it('words every problem a card can show', () => {
    const im = strings.bank.import;
    expect(im.cvSkills.left(1)).toBe('1 skill is not decided yet.');
    expect(im.cvSkills.noGroup(2)).toBe('2 kept skills need a group.');
    expect(im.cvSkills.add(1)).toBe('Add 1 skill');
    expect(im.cvLinks.added(2)).toBe('Added 2 links to your details.');
    expect(im.cvSkipped('cv.txt', 'nothing')).toBe(
      'No job with dates, skill or web address was found in cv.txt. A job needs its title, employer and dates on one line, or on lines next to each other. Skills need a Skills heading.',
    );
  });
});
