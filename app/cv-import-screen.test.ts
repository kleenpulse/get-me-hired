import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import type { Bank } from '@/core/bank';
import { cvEntries } from '@/core/cv-import';
import type { WriteUpFile } from '@/core/write-ups';
import { writeZip } from '@/core/zip';
import { existingChoices, heldHere, importView, MAX_CV_TEXT_BYTES, newSuggestion, readCvImport, startingTarget, type CvFile } from './bank-screen';
import { MAX_CV_BYTES } from './cv-file';
import { strings } from './strings';

// Invented people and companies only.
const cvText = readFileSync(new URL('../fixtures/cv/ada-okoro-cv.txt', import.meta.url), 'utf8');
const cv: CvFile = { name: 'cv/ada-okoro-cv.txt', text: cvText };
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
    expect(await readCvImport(new File([cvText], 'cv.txt'))).toEqual({ kind: 'ok', file: { name: 'cv.txt', text: cvText } });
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

  it('says a damaged Word file couldn’t be read, and a file with no job in it has none', async () => {
    expect(await readCvImport(new File(['not a zip'], 'cv.docx'))).toEqual({ kind: 'skipped', name: 'cv.docx', reason: 'unreadable' });
    expect(await readCvImport(new File([docx('')], 'empty.docx'))).toEqual({ kind: 'skipped', name: 'empty.docx', reason: 'no-roles' });
    expect(await readCvImport(new File(['Ada Okoro\nFrontend engineer'], 'short.txt'))).toEqual({ kind: 'skipped', name: 'short.txt', reason: 'no-roles' });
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
