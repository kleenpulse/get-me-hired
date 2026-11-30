import { describe, expect, it } from 'vitest';
import { emptyBank, readBank, writeBank, type Bank } from './bank';
import { bankClaims, findConflicts, resolveConflict, type Claim } from './bank-conflicts';

// An invented person's bank and invented sources.
function bank(): Bank {
  return {
    ...emptyBank(),
    roles: [
      { id: 'r_acme', employer: 'Acme', title: 'Frontend engineer', start: '2024-09', end: '2025-03', kind: 'employee', stack: [] },
      { id: 'r_harbour', employer: 'Harbour Maps', title: 'Designer', start: '2019-01', end: '2022-06', kind: 'employee', stack: [], link: 'https://harbour.example' },
    ],
    projects: [{ id: 'p_tide', name: 'Tide Chart', tagline: '', link: 'https://tide-chart.example', stack: [] }],
  };
}

const acmeDates = (start: string, end: string, ref: string, quote: string): Claim => ({
  subject: { kind: 'role', employer: 'Acme' },
  value: { field: 'dates', start, end },
  source: { kind: ref.endsWith('.md') ? 'portfolio' : 'cv', ref },
  quote,
});

describe('conflicts between sources (FR-11.7)', () => {
  it('shows every value with all its sources, and picks none', () => {
    const claims = [
      ...bankClaims(bank()),
      acmeDates('2024-09', '2025-03', 'write-ups/acme-checkout.md', 'at Acme from Sep 2024 to Mar 2025'),
      acmeDates('2024-08', '2025-03', 'cv/ada-okoro-cv.txt', 'Frontend Engineer, Acme · Aug 2024 – Mar 2025'),
    ];
    const conflicts = findConflicts(claims);
    expect(conflicts).toHaveLength(1);
    const [conflict] = conflicts;
    expect(conflict?.subject).toEqual({ kind: 'role', employer: 'Acme' });
    expect(conflict?.field).toBe('dates');
    expect(conflict?.options.map((option) => [option.value, option.claims.map((claim) => claim.source.ref)])).toEqual([
      [{ field: 'dates', start: '2024-09', end: '2025-03' }, ['r_acme', 'write-ups/acme-checkout.md']],
      [{ field: 'dates', start: '2024-08', end: '2025-03' }, ['cv/ada-okoro-cv.txt']],
    ]);
    expect(conflict?.options[1]?.claims[0]?.quote).toBe('Frontend Engineer, Acme · Aug 2024 – Mar 2025');
  });

  it('raises nothing where the sources agree', () => {
    expect(findConflicts([...bankClaims(bank()), acmeDates('2024-09', '2025-03', 'cv/cv.txt', 'Acme, Sep 2024 – Mar 2025')])).toEqual([]);
    expect(findConflicts([])).toEqual([]);
  });

  it('shows a coarser value as a different one, never merged into the finer', () => {
    const [conflict] = findConflicts([...bankClaims(bank()), acmeDates('2024', '2025', 'cv/cv.txt', 'Acme, 2024 – 2025')]);
    expect(conflict?.options.map((option) => option.value)).toEqual([
      { field: 'dates', start: '2024-09', end: '2025-03' },
      { field: 'dates', start: '2024', end: '2025' },
    ]);
  });

  it('compares links as web addresses: host case and a root slash agree, scheme, www and path case differ', () => {
    const link = (url: string, ref: string): Claim => ({ subject: { kind: 'project', name: 'tide  chart' }, value: { field: 'link', url }, source: { kind: 'cv', ref }, quote: url });
    expect(findConflicts([...bankClaims(bank()), link('https://TIDE-chart.example/', 'a')])).toEqual([]);
    for (const other of ['http://tide-chart.example', 'https://www.tide-chart.example', 'https://tide-chart.example/Docs']) {
      expect(findConflicts([...bankClaims(bank()), link(other, 'b')])).toHaveLength(1);
    }
  });

  it('treats only the same name, case and spacing aside, as the same subject', () => {
    const other = { ...acmeDates('2024-08', '2025-03', 'cv/cv.txt', 'Acme Ltd'), subject: { kind: 'role' as const, employer: 'Acme Ltd' } };
    expect(findConflicts([...bankClaims(bank()), other])).toEqual([]);
    const spaced = { ...acmeDates('2024-08', '2025-03', 'cv/cv.txt', 'ACME'), subject: { kind: 'role' as const, employer: '  ACME ' } };
    expect(findConflicts([...bankClaims(bank()), spaced])).toHaveLength(1);
  });

  it('keeps options in the order their values first appear', () => {
    const a = acmeDates('2024-08', '2025-03', 'cv/a.txt', 'a');
    const b = acmeDates('2024-09', '2025-03', 'write-ups/b.md', 'b');
    const c = acmeDates('2024-08', '2025-03', 'cv/c.txt', 'c');
    expect(findConflicts([a, b, c])[0]?.options.map((option) => option.claims.map((claim) => claim.quote))).toEqual([['a', 'c'], ['b']]);
    expect(findConflicts([b, a, c])[0]?.options.map((option) => option.claims.map((claim) => claim.quote))).toEqual([['b'], ['a', 'c']]);
  });
});

describe('settling a conflict with the user\'s pick', () => {
  const conflict = findConflicts([...bankClaims(bank()), acmeDates('2024-08', '2025-03', 'cv/cv.txt', 'Acme · Aug 2024 – Mar 2025')])[0]!;

  it('changes only the one field of the one role', () => {
    const before = bank();
    const result = resolveConflict(before, conflict, 1);
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.id).toBe('r_acme');
    const old = writeBank(before).split('\n');
    const now = writeBank(result.bank).split('\n');
    expect(now.length).toBe(old.length);
    expect(old.flatMap((line, at) => (line === now[at] ? [] : [[line.trim(), now[at]?.trim()]]))).toEqual([['"start": "2024-09",', '"start": "2024-08",']]);
    expect(readBank(writeBank(result.bank)).kind).toBe('ok');
    // The bank passed in is not changed, and the same pick twice changes nothing more.
    expect(writeBank(before)).toBe(writeBank(bank()));
    const again = resolveConflict(result.bank, conflict, 1);
    expect(again.kind === 'ok' && writeBank(again.bank)).toBe(writeBank(result.bank));
  });

  it('refuses a pick that is not one of the values shown', () => {
    expect(resolveConflict(bank(), conflict, 2)).toEqual({ kind: 'invalid', problem: 'Pick one of the 2 values shown.' });
    expect(resolveConflict(bank(), conflict, -1).kind).toBe('invalid');
  });

  it('asks for months when the pick has only years, and never fills one in', () => {
    const years = findConflicts([...bankClaims(bank()), acmeDates('2024', '2025', 'cv/cv.txt', 'Acme, 2024 – 2025')])[0]!;
    expect(resolveConflict(bank(), years, 1)).toEqual({ kind: 'invalid', problem: 'This value has no months. Type the months instead.' });
    const present = findConflicts([...bankClaims(bank()), acmeDates('2024-08', 'present', 'cv/cv.txt', 'Acme, Aug 2024 – now')])[0]!;
    expect(resolveConflict(bank(), present, 1).kind === 'ok').toBe(true);
  });

  it('sets a link as its source wrote it, and refuses one that is not a web address', () => {
    const link = (url: string) =>
      findConflicts([...bankClaims(bank()), { subject: { kind: 'project', name: 'Tide Chart' }, value: { field: 'link', url }, source: { kind: 'cv', ref: 'cv/cv.txt' }, quote: url }])[0]!;
    const result = resolveConflict(bank(), link('https://tide-chart.example/Docs'), 1);
    expect(result.kind === 'ok' && result.bank.projects[0]?.link).toBe('https://tide-chart.example/Docs');
    expect(resolveConflict(bank(), link('javascript:alert(1)'), 1)).toEqual({ kind: 'invalid', problem: 'This link is not an http or https address.' });
  });

  it('asks which one when the bank holds two for the subject, and says when it holds none', () => {
    const two = bank();
    two.roles.push({ ...two.roles[0]!, id: 'r_acme-2', start: '2021-01', end: '2022-01' });
    expect(resolveConflict(two, conflict, 1)).toEqual({ kind: 'invalid', problem: 'The bank has 2 of a role at Acme: say which.' });
    const picked = resolveConflict(two, conflict, 1, 'r_acme-2');
    expect(picked.kind === 'ok' && picked.bank.roles.map((role) => role.start)).toEqual(['2024-09', '2019-01', '2024-08']);
    expect(resolveConflict(emptyBank(), conflict, 1)).toEqual({ kind: 'invalid', problem: 'The bank has no role at Acme.' });
    expect(resolveConflict(two, conflict, 1, 'r_gone')).toEqual({ kind: 'invalid', problem: 'The bank has no role at Acme with the id r_gone.' });
  });
});
