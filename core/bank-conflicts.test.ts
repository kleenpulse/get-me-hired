import { describe, expect, it } from 'vitest';
import { emptyBank, readBank, writeBank, type Bank } from './bank';
import { bankClaims, findConflicts, resolveConflict, type Claim, type Conflict } from './bank-conflicts';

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

/** A promotion: two true roles at one company. */
function promoted(): Bank {
  return {
    ...emptyBank(),
    roles: [
      { id: 'r_acme', employer: 'Acme', title: 'Engineer', start: '2020-01', end: '2022-06', kind: 'employee', stack: [] },
      { id: 'r_acme-2', employer: 'Acme', title: 'Senior Engineer', start: '2022-07', end: 'present', kind: 'employee', stack: [] },
    ],
  };
}

const acmeDates = (start: string, end: string, ref: string, quote: string, title?: string): Claim => ({
  subject: { kind: 'role', employer: 'Acme', ...(title ? { title } : {}) },
  value: { field: 'dates', start, end },
  source: { kind: ref.endsWith('.md') ? 'portfolio' : 'cv', ref },
  quote,
});

const conflictsOf = (claims: Claim[]) => findConflicts(claims).conflicts;

describe('conflicts between sources (FR-11.7)', () => {
  it('shows every value with all its sources, and picks none', () => {
    const report = findConflicts([
      ...bankClaims(bank()),
      acmeDates('2024-09', '2025-03', 'write-ups/acme-checkout.md', 'at Acme from Sep 2024 to Mar 2025'),
      acmeDates('2024-08', '2025-03', 'cv/ada-okoro-cv.txt', 'Frontend Engineer, Acme · Aug 2024 – Mar 2025', 'Frontend Engineer'),
    ]);
    expect(report.untied).toEqual([]);
    expect(report.conflicts).toHaveLength(1);
    const [conflict] = report.conflicts;
    expect(conflict?.subject).toEqual({ kind: 'role', employer: 'Acme', title: 'Frontend engineer' });
    expect(conflict?.field).toBe('dates');
    expect(conflict?.options.map((option) => [option.value, option.claims.map((claim) => claim.source.ref)])).toEqual([
      [{ field: 'dates', start: '2024-09', end: '2025-03' }, ['r_acme', 'write-ups/acme-checkout.md']],
      [{ field: 'dates', start: '2024-08', end: '2025-03' }, ['cv/ada-okoro-cv.txt']],
    ]);
    expect(conflict?.options[1]?.claims[0]?.quote).toBe('Frontend Engineer, Acme · Aug 2024 – Mar 2025');
  });

  it('raises nothing where the sources agree', () => {
    expect(conflictsOf([...bankClaims(bank()), acmeDates('2024-09', '2025-03', 'cv/cv.txt', 'Acme, Sep 2024 – Mar 2025')])).toEqual([]);
    expect(findConflicts([])).toEqual({ conflicts: [], untied: [] });
  });

  it('shows a coarser value as a different one, never merged into the finer', () => {
    const [conflict] = conflictsOf([...bankClaims(bank()), acmeDates('2024', '2025', 'cv/cv.txt', 'Acme, 2024 – 2025')]);
    expect(conflict?.options.map((option) => option.value)).toEqual([
      { field: 'dates', start: '2024-09', end: '2025-03' },
      { field: 'dates', start: '2024', end: '2025' },
    ]);
  });

  it('compares links as web addresses: host case and a root slash agree, scheme, www and path case differ', () => {
    const link = (url: string, ref: string): Claim => ({ subject: { kind: 'project', name: 'tide  chart' }, value: { field: 'link', url }, source: { kind: 'cv', ref }, quote: url });
    expect(conflictsOf([...bankClaims(bank()), link('https://TIDE-chart.example/', 'a')])).toEqual([]);
    expect(conflictsOf([...bankClaims(bank()), link('tide-chart.example', 'a')])).toEqual([]);
    for (const other of ['http://tide-chart.example', 'https://www.tide-chart.example', 'https://tide-chart.example/Docs']) {
      expect(conflictsOf([...bankClaims(bank()), link(other, 'b')])).toHaveLength(1);
    }
  });

  it('treats only the same name, case and spacing aside, as the same employer', () => {
    const other = { ...acmeDates('2024-08', '2025-03', 'cv/cv.txt', 'Acme Ltd'), subject: { kind: 'role' as const, employer: 'Acme Ltd' } };
    expect(findConflicts([...bankClaims(bank()), other])).toEqual({ conflicts: [], untied: [other] });
    const spaced = { ...acmeDates('2024-08', '2025-03', 'cv/cv.txt', 'ACME'), subject: { kind: 'role' as const, employer: '  ACME ' } };
    expect(conflictsOf([...bankClaims(bank()), spaced])).toHaveLength(1);
  });

  it('keeps options in the order their values first appear', () => {
    const a = acmeDates('2024-08', '2025-03', 'cv/a.txt', 'a', 'Engineer');
    const b = acmeDates('2024-09', '2025-03', 'write-ups/b.md', 'b', 'Engineer');
    const c = acmeDates('2024-08', '2025-03', 'cv/c.txt', 'c', 'Engineer');
    expect(conflictsOf([a, b, c])[0]?.options.map((option) => option.claims.map((claim) => claim.quote))).toEqual([['a', 'c'], ['b']]);
    expect(conflictsOf([b, a, c])[0]?.options.map((option) => option.claims.map((claim) => claim.quote))).toEqual([['b'], ['a', 'c']]);
  });
});

describe('two roles at one company are two things', () => {
  it('never puts two roles the bank holds in conflict', () => {
    expect(findConflicts(bankClaims(promoted()))).toEqual({ conflicts: [], untied: [] });
  });

  it('ties a titled claim to its own role only, and resolving it leaves the other role as it was', () => {
    const cv = acmeDates('2022-08', 'present', 'cv/cv.txt', 'Senior Engineer, Acme: Aug 2022 – now', 'Senior Engineer');
    const { conflicts, untied } = findConflicts([...bankClaims(promoted()), cv]);
    expect(untied).toEqual([]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.subject).toEqual({ kind: 'role', employer: 'Acme', title: 'Senior Engineer' });
    expect(conflicts[0]?.options.map((option) => option.claims.map((claim) => claim.source.ref))).toEqual([['r_acme-2'], ['cv/cv.txt']]);
    const result = resolveConflict(promoted(), conflicts[0]!, 1);
    expect(result.kind === 'ok' && result.id).toBe('r_acme-2');
    if (result.kind !== 'ok') return;
    expect(result.bank.roles[0]).toEqual(promoted().roles[0]);
    expect(result.bank.roles[1]).toMatchObject({ id: 'r_acme-2', start: '2022-08', end: 'present' });
  });

  it('sets apart a claim with no title when two roles at the employer are in play', () => {
    const writeUp = acmeDates('2021-01', '2023-01', 'write-ups/acme.md', 'at Acme from Jan 2021 to Jan 2023');
    expect(findConflicts([...bankClaims(promoted()), writeUp])).toEqual({ conflicts: [], untied: [writeUp] });
  });

  it('sets apart a new claim when the bank holds two roles with the same employer and title', () => {
    const twice = bank();
    twice.roles.push({ ...twice.roles[0]!, id: 'r_acme-2', start: '2021-01', end: '2022-01' });
    const cv = acmeDates('2024-08', '2025-03', 'cv/cv.txt', 'Frontend engineer, Acme', 'Frontend engineer');
    expect(findConflicts([...bankClaims(twice), cv])).toEqual({ conflicts: [], untied: [cv] });
  });
});

describe('settling a conflict with the user\'s pick', () => {
  const conflict = conflictsOf([...bankClaims(bank()), acmeDates('2024-08', '2025-03', 'cv/cv.txt', 'Acme · Aug 2024 – Mar 2025')])[0]!;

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
    const years = conflictsOf([...bankClaims(bank()), acmeDates('2024', '2025', 'cv/cv.txt', 'Acme, 2024 – 2025')])[0]!;
    expect(resolveConflict(bank(), years, 1)).toEqual({ kind: 'invalid', problem: 'This value has no months. Type the months instead.' });
    const present = conflictsOf([...bankClaims(bank()), acmeDates('2024-08', 'present', 'cv/cv.txt', 'Acme, Aug 2024 – now')])[0]!;
    expect(resolveConflict(bank(), present, 1).kind === 'ok').toBe(true);
  });

  it('sets a link as its source wrote it, and refuses one that is not a web address', () => {
    const link = (url: string) =>
      conflictsOf([...bankClaims(bank()), { subject: { kind: 'project', name: 'Tide Chart' }, value: { field: 'link', url }, source: { kind: 'cv', ref: 'cv/cv.txt' }, quote: url }])[0]!;
    const result = resolveConflict(bank(), link('https://tide-chart.example/Docs'), 1);
    expect(result.kind === 'ok' && result.bank.projects[0]?.link).toBe('https://tide-chart.example/Docs');
    expect(resolveConflict(bank(), link('javascript:alert(1)'), 1)).toEqual({ kind: 'invalid', problem: 'This link is not an http or https address.' });
  });

  it('asks which one when the bank holds two for the subject, and says when it holds none', () => {
    const two = bank();
    two.roles.push({ ...two.roles[0]!, id: 'r_acme-2', start: '2021-01', end: '2022-01' });
    expect(resolveConflict(two, conflict, 1)).toEqual({ kind: 'invalid', problem: 'The bank has 2 of a role as Frontend engineer at Acme: say which.' });
    const picked = resolveConflict(two, conflict, 1, 'r_acme-2');
    expect(picked.kind === 'ok' && picked.bank.roles.map((role) => role.start)).toEqual(['2024-09', '2019-01', '2024-08']);
    expect(resolveConflict(emptyBank(), conflict, 1)).toEqual({ kind: 'invalid', problem: 'The bank has no role as Frontend engineer at Acme.' });
    expect(resolveConflict(two, conflict, 1, 'r_gone')).toEqual({ kind: 'invalid', problem: 'The bank has no role as Frontend engineer at Acme with the id r_gone.' });
  });

  it('never applies a conflict with no title to a role', () => {
    const noTitle: Conflict = { ...conflict, subject: { kind: 'role', employer: 'Acme' } };
    expect(resolveConflict(bank(), noTitle, 1)).toEqual({ kind: 'invalid', problem: 'The bank has no role as (no title) at Acme.' });
  });
});

describe('two things the bank holds are never in conflict, whatever their kind', () => {
  /** Two projects with one name. */
  function twoSites(): Bank {
    return {
      ...emptyBank(),
      projects: [
        { id: 'p_site', name: 'Website', tagline: '', link: 'https://one.example', stack: [] },
        { id: 'p_site-2', name: 'Website', tagline: '', link: 'https://two.example', stack: [] },
      ],
    };
  }
  /** A role typed in but not finished: no title yet. */
  function untitled(): Bank {
    return {
      ...emptyBank(),
      roles: [
        { id: 'r_acme', employer: 'Acme', title: '', start: '2020-01', end: '2022-06', kind: 'employee', stack: [] },
        { id: 'r_acme-2', employer: 'Acme', title: 'Engineer', start: '2022-07', end: 'present', kind: 'employee', stack: [] },
      ],
    };
  }

  it('raises nothing from the bank alone', () => {
    expect(findConflicts(bankClaims(twoSites()))).toEqual({ conflicts: [], untied: [] });
    expect(findConflicts(bankClaims(untitled()))).toEqual({ conflicts: [], untied: [] });
  });

  it('sets apart a new claim about two bank projects with one name', () => {
    const cv: Claim = { subject: { kind: 'project', name: 'website' }, value: { field: 'link', url: 'https://three.example' }, source: { kind: 'cv', ref: 'cv/cv.txt' }, quote: 'Website: three.example' };
    expect(findConflicts([...bankClaims(twoSites()), cv])).toEqual({ conflicts: [], untied: [cv] });
  });

  it('keeps an untitled bank role its own, and settles a titled claim against the titled role only', () => {
    const cv = acmeDates('2022-08', 'present', 'cv/cv.txt', 'Engineer, Acme: Aug 2022 – now', 'Engineer');
    const { conflicts, untied } = findConflicts([...bankClaims(untitled()), cv]);
    expect(untied).toEqual([]);
    expect(conflicts.map((conflict) => conflict.options.map((option) => option.claims.map((claim) => claim.source.ref)))).toEqual([[['r_acme-2'], ['cv/cv.txt']]]);
    const before = writeBank(untitled()).split('\n');
    const result = resolveConflict(untitled(), conflicts[0]!, 1);
    expect(result.kind === 'ok' && result.id).toBe('r_acme-2');
    if (result.kind !== 'ok') return;
    const after = writeBank(result.bank).split('\n');
    expect(before.flatMap((line, at) => (line === after[at] ? [] : [line.trim()]))).toEqual(['"start": "2022-07",']);
  });

  it('counts an untitled bank role as a role in play, so an untitled claim there is set apart', () => {
    const writeUp = acmeDates('2021-01', '2023-01', 'write-ups/acme.md', 'at Acme from Jan 2021 to Jan 2023');
    expect(findConflicts([...bankClaims(untitled()), writeUp])).toEqual({ conflicts: [], untied: [writeUp] });
  });

  it('sets apart two untitled claims that disagree where no titled role is in play', () => {
    const a = acmeDates('2021-01', '2023-01', 'write-ups/a.md', 'a');
    const b = acmeDates('2021-02', '2023-01', 'write-ups/b.md', 'b');
    expect(findConflicts([a, b])).toEqual({ conflicts: [], untied: [a, b] });
  });
});
