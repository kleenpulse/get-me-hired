import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyBank, holdsNumber, readBank, writeBank, type Bank } from './bank';
import { acceptSuggestion, slug, type Acceptance, type EntryTarget } from './bank-import';
import { cvEntries } from './cv-import';
import { importWriteUps } from './write-ups';

const folder = new URL('../fixtures/write-ups/', import.meta.url);
const entries = importWriteUps(readdirSync(folder).map((name) => ({ name: `write-ups/${name}`, text: readFileSync(new URL(name, folder), 'utf8') })));
const tide = entries.find((entry) => entry.file.endsWith('tide-chart.md'))!;
const acme = entries.find((entry) => entry.file.endsWith('acme-checkout.md'))!;

// An invented person's bank, with one field this app doesn't know.
function baseBank(): Bank {
  const bank: Bank = {
    ...emptyBank(),
    roles: [{ id: 'r_acme', employer: 'Acme', title: 'Frontend engineer', start: '2024-09', end: '2025-03', kind: 'employee', stack: ['TypeScript'] }],
    facts: [
      {
        id: 'f_acme-first',
        parent: 'r_acme',
        text: 'Shipped the new login page.',
        skills: ['React'],
        numbers: [],
        from: { kind: 'self', ref: 'typed in the app' },
        flags: {},
        order: 0,
      },
    ],
    skills: [
      { name: 'React', aliases: ['React.js'], group: 'framework', factIds: ['f_acme-first'] },
      { name: 'Playwright', aliases: [], group: 'tool', factIds: [] },
    ],
  };
  return Object.assign(bank, { extra: { note: 'kept' } });
}

const project: EntryTarget = { kind: 'project', name: 'Tide Chart', link: 'https://tide-chart.example', date: '2025-06', stack: ['TypeScript', 'React'] };

describe('a suggestion reaches the bank only on the user\'s word (FR-11.6)', () => {
  it('adds a new project with the fields the user confirmed, and each kept fact with its source', () => {
    const acceptance: Acceptance = {
      target: project,
      facts: [{ kind: 'keep', skills: ['react.js'] }, { kind: 'edit', text: 'Cut the first load to 240 KB.' }, { kind: 'drop' }, { kind: 'drop' }],
    };
    const result = acceptSuggestion(baseBank(), tide, acceptance);
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.parent).toBe('p_tide-chart');
    expect(result.bank.projects).toEqual([
      { id: 'p_tide-chart', name: 'Tide Chart', tagline: '', link: 'https://tide-chart.example', date: '2025-06', stack: ['TypeScript', 'React'] },
    ]);
    expect(result.bank.facts.slice(1)).toEqual([
      {
        id: 'f_built-a-chart-library-of-42',
        parent: 'p_tide-chart',
        text: 'Built a chart library of 42 components for tide curves, moon phases and wind arrows.',
        skills: ['React'],
        numbers: ['42'],
        from: { kind: 'portfolio', ref: 'write-ups/tide-chart.md' },
        flags: {},
        order: 0,
      },
      {
        id: 'f_cut-the-first-load-to-240',
        parent: 'p_tide-chart',
        text: 'Cut the first load to 240 KB.',
        skills: [],
        // Read from the user's words, not the write-up's ("1.8" was in the suggestion).
        numbers: ['240'],
        // Its numbers changed ("1.8" went), so it no longer says what the file says: it is the user's own.
        from: { kind: 'self', ref: 'typed in the app' },
        flags: {},
        order: 1,
      },
    ]);
    expect(result.factIds).toEqual(['f_built-a-chart-library-of-42', 'f_cut-the-first-load-to-240']);
    expect(result.bank.skills[0]?.factIds).toEqual(['f_acme-first', 'f_built-a-chart-library-of-42']);
    // The result is a bank that reads back, the unknown field included.
    const read = readBank(writeBank(result.bank));
    expect(read.kind === 'ok' && read.unknown).toEqual(['bank.extra']);
  });

  it('leaves no trace of a dropped fact (AC-11.4)', () => {
    const result = acceptSuggestion(baseBank(), tide, { target: project, facts: [{ kind: 'keep' }, { kind: 'drop' }, { kind: 'drop' }, { kind: 'drop' }] });
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    const written = writeBank(result.bank);
    // The three dropped facts: their text, the words only they hold, their counts, and the ids they would have had.
    for (const dropped of tide.facts.slice(1)) expect(written).not.toContain(dropped.text);
    for (const trace of ['1.8', '240', '310', 'commits', 'SVG', 'canvas', '500', 'f_cut', 'f_wrote', 'f_plain']) {
      expect(written).not.toContain(trace);
    }
    expect(result.bank.facts.map((fact) => fact.id)).toEqual(['f_acme-first', 'f_built-a-chart-library-of-42']);
  });

  it('never changes the bank passed in', () => {
    const bank = baseBank();
    const before = writeBank(bank);
    acceptSuggestion(bank, tide, { target: project, facts: [{ kind: 'keep', skills: ['React'] }, { kind: 'keep' }, { kind: 'keep' }, { kind: 'keep' }] });
    acceptSuggestion(bank, acme, { target: { kind: 'existing', id: 'r_acme' }, facts: [{ kind: 'keep', skills: ['Playwright'] }, { kind: 'drop' }, { kind: 'drop' }] });
    expect(writeBank(bank)).toBe(before);
    expect(bank.skills[0]?.factIds).toEqual(['f_acme-first']);
  });

  it('joins a role already in the bank without changing it, and continues its order', () => {
    const result = acceptSuggestion(baseBank(), acme, {
      target: { kind: 'existing', id: 'r_acme' },
      facts: [{ kind: 'keep' }, { kind: 'keep', skills: ['Playwright'] }, { kind: 'drop' }],
    });
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.bank.roles).toEqual(baseBank().roles);
    expect(result.bank.facts.filter((fact) => fact.parent === 'r_acme').map((fact) => [fact.order, fact.numbers])).toEqual([
      [0, []],
      [1, ['18']],
      [2, ['64']],
    ]);
    expect(result.bank.skills[1]?.factIds).toEqual(['f_added-64-playwright-tests-that-run']);
  });

  it('adds a new role only with months the user gives', () => {
    const role = (start: string, end: string) =>
      acceptSuggestion(emptyBank(), acme, {
        target: { kind: 'role', employer: 'Acme', title: 'Frontend engineer', start, end, roleKind: 'employee', stack: ['Next.js'] },
        facts: [{ kind: 'keep' }, { kind: 'drop' }, { kind: 'drop' }],
      });
    const ok = role('2024-09', '2025-03');
    expect(ok.kind === 'ok' && ok.bank.roles).toEqual([
      { id: 'r_acme', employer: 'Acme', title: 'Frontend engineer', start: '2024-09', end: '2025-03', kind: 'employee', stack: ['Next.js'] },
    ]);
    expect(role('2024-09', 'present').kind).toBe('ok');
    expect(role('Sep 2024', '2025-03')).toEqual({ kind: 'invalid', problems: ['bank.roles[0].start: must be a month, YYYY-MM'] });
    expect(role('2024', '2025')).toEqual({
      kind: 'invalid',
      problems: ['bank.roles[0].start: must be a month, YYYY-MM', 'bank.roles[0].end: must be a month, YYYY-MM'],
    });
  });

  it('refuses a wrong decision with a reason, and changes nothing', () => {
    const bank = baseBank();
    const before = writeBank(bank);
    expect(acceptSuggestion(bank, tide, { target: project, facts: [{ kind: 'keep' }] })).toEqual({
      kind: 'invalid',
      problems: ['facts: 1 decisions for 4 suggested facts'],
    });
    expect(acceptSuggestion(bank, tide, { target: { kind: 'existing', id: 'p_nowhere' }, facts: tide.facts.map(() => ({ kind: 'drop' })) })).toEqual({
      kind: 'invalid',
      problems: ['target.id: "p_nowhere" is not a role or a project'],
    });
    expect(
      acceptSuggestion(bank, tide, { target: project, facts: [{ kind: 'edit', text: '   ' }, { kind: 'keep', skills: ['Cobol'] }, { kind: 'drop' }, { kind: 'drop' }] }),
    ).toEqual({ kind: 'invalid', problems: ['facts[0].text: is empty', 'facts[1].skills: "Cobol" is not a skill in the bank'] });
    expect(acceptSuggestion(bank, tide, { target: { ...project, name: ' ' }, facts: tide.facts.map(() => ({ kind: 'drop' })) })).toEqual({
      kind: 'invalid',
      problems: ['target.name: is empty'],
    });
    expect(writeBank(bank)).toBe(before);
  });

  it('makes the same ids for the same input, and never reuses one the bank holds', () => {
    const decisions: Acceptance = { target: project, facts: [{ kind: 'keep' }, { kind: 'drop' }, { kind: 'drop' }, { kind: 'drop' }] };
    const first = acceptSuggestion(baseBank(), tide, decisions);
    const again = acceptSuggestion(baseBank(), tide, decisions);
    expect(first.kind === 'ok' && again.kind === 'ok' && first.factIds).toEqual(again.kind === 'ok' && again.factIds);
    // Accepting the same entry twice: every new id gets a suffix.
    const twice = first.kind === 'ok' ? acceptSuggestion(first.bank, tide, decisions) : first;
    expect(twice.kind === 'ok' && [twice.parent, ...twice.factIds]).toEqual(['p_tide-chart-2', 'f_built-a-chart-library-of-42-2']);
  });

  it('makes id parts from any name', () => {
    expect(slug('Checkout rebuild at Acme')).toBe('checkout-rebuild-at-acme');
    expect(slug('Café — Zürich!')).toBe('cafe-zurich');
    expect(slug('???')).toBe('entry');
  });
});

describe('numbers, links and skills the bank can hold', () => {
  const keepAs = (text: string) =>
    acceptSuggestion(emptyBank(), { ...tide, facts: [{ text, heading: '', numbers: [], dates: [] }] }, {
      target: { kind: 'project', name: 'Costs', stack: [] },
      facts: [{ kind: 'keep' }],
    });

  it('keeps a true fact whatever way it writes its numbers', () => {
    const stored = (text: string) => {
      const result = keepAs(text);
      expect(result.kind).toBe('ok');
      return result.kind === 'ok' ? result.bank.facts[0]!.numbers : [];
    };
    expect(stored('Cut costs by 3,5% in a year')).toEqual(['3,5']);
    expect(stored('Grew to 12,5 MB')).toEqual(['12,5']);
    expect(stored('Saved $1,200.50 a month')).toEqual(['1,200.50']);
    expect(stored('Ran steps 1,2 and 3 nightly')).toEqual(['1,2', '3']);
    expect(stored('Shipped 42 components and 1,200 tests')).toEqual(['42', '1,200']);
    for (const text of ['Cut costs by 3,5% in a year', 'Saved $1,200.50 a month', 'Ran steps 1,2 and 3 nightly']) {
      const result = keepAs(text);
      if (result.kind === 'ok') for (const number of result.bank.facts[0]!.numbers) expect(holdsNumber(text, number)).toBe(true);
    }
  });

  it('refuses a link that is not http or https', () => {
    const result = acceptSuggestion(emptyBank(), tide, {
      target: { kind: 'project', name: 'Tide Chart', link: 'javascript:alert(1)', stack: [] },
      facts: tide.facts.map(() => ({ kind: 'drop' })),
    });
    expect(result).toEqual({ kind: 'invalid', problems: ['target.link: must be an http or https address'] });
  });

  it('tags the skill it found, even when its name has a space around it', () => {
    const bank = baseBank();
    bank.skills[0]!.name = ' React';
    const result = acceptSuggestion(bank, tide, { target: project, facts: [{ kind: 'keep', skills: ['react', 'React.js'] }, { kind: 'drop' }, { kind: 'drop' }, { kind: 'drop' }] });
    expect(result.kind === 'ok' && result.bank.skills[0]?.factIds).toEqual(['f_acme-first', 'f_built-a-chart-library-of-42']);
    expect(result.kind === 'ok' && result.bank.facts.at(-1)?.skills).toEqual([' React']);
  });

  it('makes the project the user chose even when every fact is dropped', () => {
    const result = acceptSuggestion(emptyBank(), tide, { target: project, facts: tide.facts.map(() => ({ kind: 'drop' })) });
    expect(result.kind === 'ok' && [result.bank.projects.length, result.bank.facts.length]).toEqual([1, 0]);
  });
});

describe('a fact from a CV (FR-11.5)', () => {
  const cv = cvEntries('Experience\nFrontend engineer, Acme · Sep 2024 – Mar 2025\n- Added 64 Playwright tests.\n- Cut the bundle by 40%.', 'cv/ada.docx')[0]!;

  it('keeps the CV as its source, and an edit that changes a number makes it the user\'s', () => {
    const result = acceptSuggestion(baseBank(), cv, {
      target: { kind: 'existing', id: 'r_acme' },
      facts: [{ kind: 'keep' }, { kind: 'edit', text: 'Cut the bundle by 45%.' }],
    });
    if (result.kind !== 'ok') throw new Error(result.problems.join('; '));
    const added = result.bank.facts.filter((fact) => result.factIds.includes(fact.id));
    expect(added.map((fact) => [fact.text, fact.from])).toEqual([
      ['Added 64 Playwright tests.', { kind: 'cv', ref: 'cv/ada.docx' }],
      ['Cut the bundle by 45%.', { kind: 'self', ref: 'typed in the app' }],
    ]);
    expect(readBank(writeBank(result.bank)).kind).toBe('ok');
  });

  it('keeps the CV as its source after an edit that keeps the numbers', () => {
    const result = acceptSuggestion(baseBank(), cv, { target: { kind: 'existing', id: 'r_acme' }, facts: [{ kind: 'edit', text: 'Wrote 64 Playwright tests.' }, { kind: 'drop' }] });
    expect(result.kind === 'ok' && result.bank.facts.at(-1)?.from).toEqual({ kind: 'cv', ref: 'cv/ada.docx' });
  });

  it('still gives a write-up\'s fact its write-up as its source', () => {
    const result = acceptSuggestion(baseBank(), tide, { target: project, facts: tide.facts.map(() => ({ kind: 'keep' as const })) });
    expect(result.kind === 'ok' && result.bank.facts.at(-1)?.from).toEqual({ kind: 'portfolio', ref: tide.file });
  });
});
