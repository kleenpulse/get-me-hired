import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import { emptyBank, idHash, readBank, sameBank, writeBank, type Bank } from '@/core/bank';
import { addSummary, CHAR_LIMIT, DEFAULT_CHAR_LIMIT, editFact, MAX_AVOID_CHARS, MAX_SAMPLES, summaryProblems } from '@/core/bank-edit';
import type { FactDecision } from '@/core/bank-import';
import type { WriteUpFile } from '@/core/write-ups';
import { strings } from './strings';
import {
  acceptInto,
  addedLine,
  arrowAfterMove,
  beforeRowChange,
  holdsTyping,
  startTyping,
  tabSwitch,
  bankCounts,
  entryLabels,
  linkableFacts,
  startingLinks,
  summaryMarks,
  lostOnMerge,
  mergeChoice,
  shownUnder,
  canSettle,
  conflictKey,
  importView,
  MAX_WRITE_UP_BYTES,
  MAX_WRITE_UPS,
  readLimitField,
  readMonth,
  readWriteUpFiles,
  settleInto,
  settledKey,
  startingTarget,
  targetOf,
  targetProblems,
  type TargetForm,
} from './bank-screen';
import { emptyData, type AppData } from './data';
import { revisionOf, StaleDataError } from './storage';
import { TabSync } from './tab-sync';

const folder = new URL('../fixtures/write-ups/', import.meta.url);
const writeUps: WriteUpFile[] = readdirSync(folder).map((name) => ({ name: `write-ups/${name}`, text: readFileSync(new URL(name, folder), 'utf8') }));
const entryFor = (name: string) => importView(null, writeUps).entries.find((entry) => entry.file.endsWith(name))!;
const keepAll = (count: number): FactDecision[] => Array.from({ length: count }, () => ({ kind: 'keep' }));

/** A bank whose Acme dates differ from the write-up's (Sep 2024 to Mar 2025). */
function bankWithOtherDates(): Bank {
  const bank = sampleBank();
  return { ...bank, roles: bank.roles.map((role) => (role.id === 'r_acme' ? { ...role, start: '2024-10' } : role)) };
}

describe('the import view (FR-11.4, AC-11.1)', () => {
  it('gives 3 suggested entries from the 3 write-ups, with no provider and no bank', () => {
    const view = importView(null, writeUps);
    expect(view.entries).toHaveLength(3);
    expect(view.entries.map((entry) => entry.title).sort()).toEqual(['Checkout rebuild at Acme', 'Map Lint: a linter for GeoJSON', 'Tide Chart']);
    expect(view.conflicts).toEqual([]);
  });

  it('raises a conflict when a write-up gives other dates than the bank, and the bank can take the pick (FR-11.7)', () => {
    const bank = bankWithOtherDates();
    const view = importView(bank, writeUps);
    expect(view.conflicts).toHaveLength(1);
    const conflict = view.conflicts[0]!;
    expect(conflict.options.map((option) => option.value)).toEqual([
      { field: 'dates', start: '2024-10', end: '2025-03' },
      { field: 'dates', start: '2024-09', end: '2025-03' },
    ]);
    expect(conflict.options[1]?.claims[0]?.source).toEqual({ kind: 'portfolio', ref: 'write-ups/acme-checkout.md' });
    expect(canSettle(bank, conflict)).toBe(true);
    expect(canSettle(null, conflict)).toBe(false);
    expect(conflictKey(conflict)).toBe('role|acme|frontend engineer|dates');
  });

  it('agrees with a bank that holds the same dates: no conflict', () => {
    expect(importView(sampleBank(), writeUps).conflicts).toEqual([]);
  });
});

describe('settling a conflict (FR-11.7)', () => {
  const data = (): AppData => ({ ...emptyData(), bank: bankWithOtherDates() });
  const conflict = () => importView(bankWithOtherDates(), writeUps).conflicts[0]!;

  it('applies only the value the user picked, to that one role', () => {
    const given = data();
    const { data: next, result } = settleInto(given, conflict(), { option: 1 });
    expect(result).toEqual({ kind: 'ok' });
    expect(next.bank?.roles.find((role) => role.id === 'r_acme')).toMatchObject({ start: '2024-09', end: '2025-03' });
    expect(next.bank?.roles.find((role) => role.id === 'r_own')).toEqual(sampleBank().roles[1]);
    expect(next.bank?.facts).toEqual(sampleBank().facts);
    // A real change is new data holding another bank.
    expect(next).not.toBe(given);
    expect(sameBank(given.bank!, next.bank!)).toBe(false);
  });

  it('gives the data back as it was when the pick is the value the bank holds, so nothing is written', () => {
    const given = data();
    const own = settleInto(given, conflict(), { option: 0 });
    expect(own.result).toEqual({ kind: 'ok' });
    expect(own.data).toBe(given);
    // The bank's own months, typed under "Neither, I'll type it".
    const typed = settleInto(given, conflict(), { typed: { field: 'dates', start: '2024-10', end: '2025-03' } });
    expect(typed.result).toEqual({ kind: 'ok' });
    expect(typed.data).toBe(given);
  });

  it('gives newer data back as it was when its bank already holds the value picked', () => {
    // The card was drawn when the bank said 2024-10. Since then the bank took the write-up's 2024-09.
    const newer: AppData = { ...emptyData(), bank: sampleBank() };
    const late = settleInto(newer, conflict(), { option: 1 });
    expect(late.result).toEqual({ kind: 'ok' });
    expect(late.data).toBe(newer);
  });

  it('compares the whole bank: retired ids and a field the app doesn’t know are kept, and make no change', () => {
    const bank = { ...bankWithOtherDates(), retiredIdHashes: [idHash('f_gone')], madeBy: 'another app' } as Bank;
    const given: AppData = { ...emptyData(), bank };
    const asked = importView(bank, writeUps).conflicts[0]!;
    expect(settleInto(given, asked, { option: 0 }).data).toBe(given);
    const changed = settleInto(given, asked, { option: 1 });
    expect(changed.result).toEqual({ kind: 'ok' });
    expect(changed.data).not.toBe(given);
    expect(changed.data.bank).toMatchObject({ retiredIdHashes: [idHash('f_gone')], madeBy: 'another app' });
  });

  it('takes a value the user typed, through the same checks', () => {
    const typed = settleInto(data(), conflict(), { typed: { field: 'dates', start: '2024-08', end: 'present' } });
    expect(typed.data.bank?.roles.find((role) => role.id === 'r_acme')).toMatchObject({ start: '2024-08', end: 'present' });
    const years = settleInto(data(), conflict(), { typed: { field: 'dates', start: '2024', end: '2025' } });
    expect(years.result.kind).toBe('invalid');
    expect(years.data).toEqual(data());
  });

  it('changes nothing when there is no bank', () => {
    const empty = emptyData();
    expect(settleInto(empty, conflict(), { option: 0 })).toEqual({ data: empty, result: { kind: 'invalid', problem: 'There is no bank yet.' } });
  });
});

describe('adding a suggestion to the bank (FR-11.6)', () => {
  it('starts a bank from nothing, and the bank reads back the same (AC-16.4)', () => {
    const tide = entryFor('tide-chart.md');
    const form = startingTarget(tide);
    const { data, result } = acceptInto(emptyData(), tide, { target: targetOf(form), facts: keepAll(tide.facts.length) });
    expect(result.kind).toBe('ok');
    expect(data.bank?.projects).toEqual([{ id: 'p_tide-chart', name: 'Tide Chart', tagline: '', link: 'https://tide-chart.example', date: '2025-06', stack: ['TypeScript', 'React', 'D3', 'Vite'] }]);
    const read = readBank(writeBank(data.bank!));
    expect(read.kind === 'ok' && read.bank).toEqual(data.bank);
  });

  it('leaves no trace of a dropped fact (AC-11.4)', () => {
    const tide = entryFor('tide-chart.md');
    const decisions: FactDecision[] = tide.facts.map((_, index) => (index === 0 ? { kind: 'drop' } : { kind: 'keep' }));
    const { data } = acceptInto(emptyData(), tide, { target: targetOf(startingTarget(tide)), facts: decisions });
    expect(writeBank(data.bank!)).not.toContain('42 components');
  });

  it('gives the data back unchanged when the target is gone', () => {
    const start: AppData = { ...emptyData(), bank: sampleBank() };
    const tide = entryFor('tide-chart.md');
    const { data, result } = acceptInto(start, tide, { target: { kind: 'existing', id: 'p_gone' }, facts: keepAll(tide.facts.length) });
    expect(result.kind).toBe('invalid');
    expect(data).toBe(start);
  });

  it('gives the data back as it was when nothing is added to an entry the bank holds', () => {
    const start: AppData = { ...emptyData(), bank: sampleBank() };
    const tide = entryFor('tide-chart.md');
    const dropAll: FactDecision[] = tide.facts.map(() => ({ kind: 'drop' }));
    for (const id of ['p_tide-chart', 'r_acme']) {
      const dropped = acceptInto(start, tide, { target: { kind: 'existing', id }, facts: dropAll });
      expect(dropped.result).toMatchObject({ kind: 'ok', parent: id, factIds: [] });
      expect(dropped.data).toBe(start);
      const none = acceptInto(start, { ...tide, facts: [] }, { target: { kind: 'existing', id }, facts: [] });
      expect(none.result).toMatchObject({ kind: 'ok', factIds: [] });
      expect(none.data).toBe(start);
    }
    // One kept fact is a change.
    const kept = acceptInto(start, tide, { target: { kind: 'existing', id: 'p_tide-chart' }, facts: [{ kind: 'keep' }, ...dropAll.slice(1)] });
    expect(kept.data).not.toBe(start);
    expect(kept.data.bank?.facts).toHaveLength(sampleBank().facts.length + 1);
  });

  it('still adds a new project with every fact dropped, to a bank and to none', () => {
    const tide = entryFor('tide-chart.md');
    const dropAll: FactDecision[] = tide.facts.map(() => ({ kind: 'drop' }));
    for (const start of [emptyData(), { ...emptyData(), bank: sampleBank() }] as AppData[]) {
      const { data, result } = acceptInto(start, tide, { target: targetOf(startingTarget(tide)), facts: dropAll });
      expect(result).toMatchObject({ kind: 'ok', factIds: [] });
      expect(data.bank?.projects).toHaveLength((start.bank?.projects.length ?? 0) + 1);
    }
  });

  it('writes a bank that adding nothing still put right, and says nothing was added', () => {
    // A bank edited by hand whose retired list names an id it holds: any change takes that hash off the list.
    const start: AppData = { ...emptyData(), bank: { ...sampleBank(), version: 2, retiredIdHashes: [idHash('r_acme')] } as Bank };
    const tide = entryFor('tide-chart.md');
    const { data, result } = acceptInto(start, tide, { target: { kind: 'existing', id: 'r_acme' }, facts: tide.facts.map(() => ({ kind: 'drop' })) });
    expect(result).toMatchObject({ kind: 'ok', factIds: [] });
    expect(data).not.toBe(start);
    expect(data.bank?.retiredIdHashes).toBeUndefined();
    expect(addedLine('existing', result.kind === 'ok' ? result.factIds.length : -1, 'Acme')).toEqual({ text: 'Nothing was added to Acme.', saved: false });
  });

  it('says what was added, and is lime only when something was', () => {
    expect(addedLine('existing', 0, 'Tide')).toEqual({ text: 'Nothing was added to Tide.', saved: false });
    expect(addedLine('existing', 1, 'Tide')).toEqual({ text: 'Added 1 fact to Tide.', saved: true });
    expect(addedLine('existing', 2, 'Tide')).toEqual({ text: 'Added 2 facts to Tide.', saved: true });
    for (const kind of ['project', 'role'] as const) {
      // A new entry is itself what was added, with facts or without.
      expect(addedLine(kind, 0, 'Tide')).toEqual({ text: 'Added Tide to your bank, with 0 facts.', saved: true });
      expect(addedLine(kind, 1, 'Tide')).toEqual({ text: 'Added Tide to your bank, with 1 fact.', saved: true });
      expect(addedLine(kind, 2, 'Tide')).toEqual({ text: 'Added Tide to your bank, with 2 facts.', saved: true });
    }
  });

  it("builds on another tab's bank, never over it (FRD D24)", async () => {
    // One stored record shared by two tabs, with saveData's revision check.
    let record: AppData | null = { ...emptyData(), bank: null, revision: 1 };
    const storage = {
      load: async () => record,
      save: async (data: AppData, base: number) => {
        if (revisionOf(record) !== base) throw new StaleDataError();
        record = { ...data, revision: base + 1 };
        return base + 1;
      },
    };
    let shown: AppData | null = null;
    const mine = new TabSync(storage, { replace: (data) => (shown = data), dropped: () => {}, newer: () => {} });
    mine.start(record);

    // The other tab adds the Acme write-up as a role.
    const acme = entryFor('acme-checkout.md');
    const theirs = acceptInto(emptyData(), acme, {
      target: { kind: 'role', employer: 'Acme', title: 'Frontend engineer', start: '2024-09', end: '2025-03', roleKind: 'employee', stack: [] },
      facts: keepAll(acme.facts.length),
    });
    record = { ...theirs.data, revision: 2 };

    // This tab reads it in, then adds Tide Chart to the data it now holds.
    await mine.reload();
    expect(shown).not.toBeNull();
    const tide = entryFor('tide-chart.md');
    const { data } = acceptInto(shown!, tide, { target: targetOf(startingTarget(tide)), facts: keepAll(tide.facts.length) });
    expect(await mine.write(data)).toBe('saved');
    expect(record?.bank?.roles.map((role) => role.employer)).toEqual(['Acme']);
    expect(record?.bank?.projects.map((project) => project.name)).toEqual(['Tide Chart']);
    expect(record?.bank?.facts.length).toBe(acme.facts.length + tide.facts.length);
  });
});

describe('the target form', () => {
  const form = (change: Partial<TargetForm>): TargetForm => ({ ...startingTarget(entryFor('tide-chart.md')), ...change });

  it('offers months from a write-up only when it holds one range with months at both ends', () => {
    const acme = startingTarget(entryFor('acme-checkout.md'));
    expect(acme.role).toMatchObject({ start: '2024-09', end: '2025-03', present: false });
    // Tide Chart's range "November 2024 to June 2025" is its only one, and has months.
    expect(startingTarget(entryFor('tide-chart.md')).role).toMatchObject({ start: '2024-11', end: '2025-06' });
    expect(startingTarget({ ...entryFor('acme-checkout.md'), dates: [{ text: '2023 to 2024', start: '2023', end: '2024' }] }).role).toMatchObject({ start: '', end: '' });
  });

  it('names every problem by its field before anything is tried', () => {
    expect(targetProblems(form({ project: { name: ' ', link: 'ftp://x.example', date: '', stack: [] } }), null)).toEqual({ name: 'empty', link: 'not-a-link' });
    const role = { employer: 'Acme', title: 'Engineer', start: '2025-03', end: '2024-09', present: false, roleKind: 'employee' as const, stack: [] };
    expect(targetProblems(form({ kind: 'role', role }), null)).toEqual({ end: 'end-before-start' });
    expect(targetProblems(form({ kind: 'role', role: { ...role, start: 'March', end: '', employer: '' } }), null)).toEqual({ employer: 'empty', start: 'not-a-month', end: 'empty' });
    expect(targetProblems(form({ kind: 'role', role: { ...role, end: '', present: true } }), null)).toEqual({});
    expect(targetProblems(form({ kind: 'existing', existing: 'p_tide-chart' }), sampleBank())).toEqual({});
    expect(targetProblems(form({ kind: 'existing', existing: 'p_gone' }), sampleBank())).toEqual({ existing: 'gone' });
    expect(targetProblems(form({ kind: 'existing', existing: '' }), sampleBank())).toEqual({ existing: 'empty' });
  });

  it('reads a month only as YYYY-MM', () => {
    expect(readMonth(' 2024-09 ')).toBe('2024-09');
    expect(readMonth('2024-13')).toBeNull();
    expect(readMonth('Sep 2024')).toBeNull();
  });
});

describe('reading the picked files', () => {
  it('reads Markdown files, and names the ones it skipped and why', async () => {
    const read = await readWriteUpFiles([
      new File(['# One\n\n- A fact.\n'], 'one.md'),
      new File(['not markdown'], 'notes.txt'),
      new File([new Uint8Array(MAX_WRITE_UP_BYTES + 1)], 'huge.md'),
    ]);
    expect(read.files).toEqual([{ name: 'one.md', text: '# One\n\n- A fact.\n' }]);
    expect(read.skipped).toEqual([
      { name: 'notes.txt', reason: 'not-markdown' },
      { name: 'huge.md', reason: 'too-big' },
    ]);
    expect(read.overLimit).toBe(0);
  });

  it(`reads at most ${MAX_WRITE_UPS} files, and counts the rest`, async () => {
    const many = Array.from({ length: MAX_WRITE_UPS + 3 }, (_, index) => new File(['- x\n'], `${index}.md`));
    const read = await readWriteUpFiles(many);
    expect(read.files).toHaveLength(MAX_WRITE_UPS);
    expect(read.overLimit).toBe(3);
  });
});

describe('the readout', () => {
  it('counts the bank, and the facts with no proof link', () => {
    expect(bankCounts(null)).toEqual({ roles: 0, projects: 0, facts: 0, skills: 0, noProof: 0 });
    expect(bankCounts(sampleBank())).toEqual({ roles: 2, projects: 1, facts: 2, skills: 3, noProof: 1 });
    expect(bankCounts(emptyBank())).toEqual({ roles: 0, projects: 0, facts: 0, skills: 0, noProof: 0 });
  });
});

describe('remembering a settled conflict for the session', () => {
  it('knows it again by its subject, field and values, and a new value makes it a new disagreement', () => {
    const conflict = importView(bankWithOtherDates(), writeUps).conflicts[0]!;
    expect(settledKey(conflict)).toBe('role|acme|frontend engineer|dates|2024-09..2025-03|2024-10..2025-03');
    const reordered = { ...conflict, options: [...conflict.options].reverse() };
    expect(settledKey(reordered)).toBe(settledKey(conflict));
    const later = { ...conflict, options: [...conflict.options, { value: { field: 'dates' as const, start: '2024-08', end: '2025-03' }, claims: [] }] };
    expect(settledKey(later)).not.toBe(settledKey(conflict));
  });
});

describe('what the screen names for a merge (part 2c)', () => {
  const role = (id: string, change: Partial<Bank['roles'][number]> = {}): Bank['roles'][number] => ({ id, employer: 'Acme', title: 'Engineer', start: '2021-01', end: '2023-03', kind: 'employee', stack: [], ...change });
  const project = (id: string, change: Partial<Bank['projects'][number]> = {}): Bank['projects'][number] => ({ id, name: 'Tide chart', tagline: '', stack: [], ...change });

  it('tells twins apart: dates for roles, then the date or link for projects, then a number (R2)', () => {
    const labels = entryLabels({
      roles: [role('r1'), role('r2', { start: '2024-01', end: 'present' }), role('r3', { employer: 'Kettle' })],
      projects: [project('p1', { date: '2024' }), project('p2', { link: 'https://tide.example' }), project('p3'), project('p4')],
    });
    expect(labels.get('r1')).toBe('Engineer, Acme (2021-01 to 2023-03)');
    expect(labels.get('r2')).toBe('Engineer, Acme (2024-01 to now)');
    expect(labels.get('r3')).toBe('Engineer, Kettle');
    expect(new Set([...labels.values()]).size).toBe(labels.size);
    expect(labels.get('p1')).toBe('Tide chart (2024)');
    expect(labels.get('p2')).toBe('Tide chart (https://tide.example)');
    expect([labels.get('p3'), labels.get('p4')]).toEqual(['Tide chart #1', 'Tide chart #2']);
    // Same dates too: the number tells them apart.
    const same = entryLabels({ roles: [role('a'), role('b')], projects: [] });
    expect(same.get('a')).not.toBe(same.get('b'));
  });

  it('names, by value, what a merge drops, and leaves out what the source doesn\'t hold (R1)', () => {
    const full = role('r1', { kind: 'contract', link: 'https://acme.example', stack: ['Go', 'Postgres'] });
    const bank = { roles: [full, role('r2', { employer: 'Kettle', start: '2024-01', end: 'present' })], projects: [project('p1', { tagline: 'A chart', date: '2024', link: 'https://tide.example', source: 'https://code.example/tide', stack: ['TS'] }), project('p2')] };
    expect(lostOnMerge(bank, 'r1')).toEqual(['2021-01 to 2023-03', 'Contract', 'https://acme.example', 'Go, Postgres']);
    expect(lostOnMerge(bank, 'p1')).toEqual(['A chart', '2024', 'https://tide.example', 'https://code.example/tide', 'TS']);
    expect(lostOnMerge(bank, 'p2')).toEqual([]);
    expect(shownUnder(bank, 'r2')).toBe('Engineer, Kettle, 2024-01 to now');
    const m = strings.bank.merge;
    expect(m.confirm('Engineer, Acme', 'Engineer, Kettle', shownUnder(bank, 'r2'), 3, lostOnMerge(bank, 'r1'), 1)).toBe(
      'Merge Engineer, Acme into Engineer, Kettle? Its 3 facts move there, and will show under Engineer, Kettle, 2024-01 to now. These go with it: 2021-01 to 2023-03; Contract; https://acme.example; Go, Postgres. 1 application links these facts: it stays linked. This can’t be undone.',
    );
    expect(m.confirm('Tide chart', 'Map', 'Map', 0, lostOnMerge(bank, 'p2'), 0)).toBe('Merge Tide chart into Map? It has no facts. This can’t be undone.');
  });
});

describe('the entry a merge goes into, from what is offered now (review FIX)', () => {
  const offered = [{ id: 'r1' }, { id: 'r2' }];
  it('keeps the pick while it is offered, falls to the first when another tab took it away, and gives none when nothing is left', () => {
    expect(mergeChoice(offered, 'r2')).toEqual({ id: 'r2' });
    expect(mergeChoice(offered, 'r_gone')).toEqual({ id: 'r1' });
    expect(mergeChoice(offered, '')).toEqual({ id: 'r1' });
    expect(mergeChoice([], 'r2')).toBeNull();
  });
});

describe('the CV parts tab (part 2b)', () => {
  it('names each number no linked fact holds in the check-first mark, with its own line (R1)', () => {
    const start = sampleBank();
    const added = addSummary({ ...start, person: { ...start.person, yearsOfExperience: 8 } }, { text: 'Built 3D maps and a 24/7 on-call rota since 2019.', factIds: ['f_tide-components'] });
    if (added.kind !== 'ok') throw new Error(added.problem);
    expect(summaryMarks(summaryProblems(added.bank, added.bank.summaries.at(-1)!))).toEqual([
      'Link a fact that holds 3, or take it out.',
      'Link a fact that holds 24, or take it out.',
      'Link a fact that holds 7, or take it out.',
      'Link a fact that holds 2019, or take it out.',
    ]);
    expect(summaryMarks([{ kind: 'no-facts' }, { kind: 'not-for-cv', count: 2 }])).toEqual([strings.bank.parts.noFacts, strings.bank.parts.notForCv(2)]);
  });

  it('offers only facts a CV may show, under their entries, and starts an edit without a fact marked not for CVs since', () => {
    const hidden = editFact(sampleBank(), 'f_acme-checkout', { text: 'Rebuilt the checkout in Next.js, and failed payments fell by 18%.', skills: ['Next.js'], notForCv: true });
    if (hidden.kind !== 'ok') throw new Error(hidden.problem);
    expect(linkableFacts(sampleBank()).map((group) => [group.label, group.facts.map((fact) => fact.id)])).toEqual([
      ['Frontend engineer, Acme', ['f_acme-checkout']],
      ['Tide Chart', ['f_tide-components']],
    ]);
    expect(linkableFacts(hidden.bank).map((group) => group.id)).toEqual(['p_tide-chart']);
    expect(startingLinks(hidden.bank, ['f_acme-checkout', 'f_tide-components'])).toEqual({ kept: ['f_tide-components'], unlinked: 1 });
  });
});

describe('a delete or a move with an edit form open on the CV parts tab (review FIX 1)', () => {
  const asked: string[] = [];
  const ask = (answer: boolean) => async () => (asked.push('asked'), answer);
  const headlineForm = { section: 'headlines', kind: 'edit', index: 2 };

  it('closes an edit form on the same list first, asking only when it holds typed words', async () => {
    asked.length = 0;
    expect(await beforeRowChange(headlineForm, 'headlines', true, ask(false))).toBe('stay');
    expect(await beforeRowChange(headlineForm, 'headlines', true, ask(true))).toBe('close-and-go');
    expect(asked).toHaveLength(2);
    expect(await beforeRowChange(headlineForm, 'headlines', false, ask(false))).toBe('close-and-go');
    expect(asked).toHaveLength(2);
  });

  it('leaves alone a form on another list, a new row\'s form, a summary\'s form and no form', async () => {
    asked.length = 0;
    expect(await beforeRowChange(headlineForm, 'awards', true, ask(false))).toBe('go');
    expect(await beforeRowChange({ section: 'headlines', kind: 'new' }, 'headlines', true, ask(false))).toBe('go');
    expect(await beforeRowChange({ section: 'summaries', kind: 'edit' }, 'summaries', true, ask(false))).toBe('go');
    expect(await beforeRowChange(null, 'headlines', true, ask(false))).toBe('go');
    expect(asked).toHaveLength(0);
  });
});

describe('Bank tabs ask first when a form holds typed words (FRD D24)', () => {
  it('tracks each form on its own: one saved never hides another still typed in', () => {
    expect(holdsTyping()).toBe(false);
    const stopA = startTyping();
    expect(holdsTyping()).toBe(true);
    const stopB = startTyping();
    stopB();
    // A single slot would be empty now, and A's words unguarded.
    expect(holdsTyping()).toBe(true);
    stopB();
    expect(holdsTyping()).toBe(true);
    stopA();
    expect(holdsTyping()).toBe(false);
  });

  it('asks once, and only with typed words; staying moves nothing', async () => {
    let asked = 0;
    const ask = (answer: boolean) => async () => {
      asked += 1;
      return answer;
    };
    expect(await tabSwitch('entries', 'skills', false, ask(false))).toBe('go');
    expect(asked).toBe(0);
    expect(await tabSwitch('entries', 'skills', true, ask(true))).toBe('go');
    expect(asked).toBe(1);
    expect(await tabSwitch('entries', 'skills', true, ask(false))).toBe('stay');
    expect(asked).toBe(2);
    expect(await tabSwitch('entries', 'entries', true, ask(true))).toBe('stay');
    expect(asked).toBe(2);
  });
});

describe('a summary year backed by a linked role\'s dates (the owner\'s call, 2026-11-30)', () => {
  it('shows no mark line for a year that passes, and one for a year that doesn\'t', () => {
    expect(summaryMarks(summaryProblems(sampleBank(), { text: 'Frontend engineer since 2024.', factIds: ['f_acme-checkout'] }))).toEqual([]);
    expect(summaryMarks(summaryProblems(sampleBank(), { text: 'Frontend engineer since 2023.', factIds: ['f_acme-checkout'] }))).toEqual([strings.bank.parts.unbacked('2023')]);
  });
});

describe('the character limit field (FR-10.7, FRD D29, nit 3)', () => {
  it('reads only digits after a trim, empty as the default, and refuses a typed 0', () => {
    expect(readLimitField('')).toEqual({ kind: 'ok', value: 0 });
    expect(readLimitField('   ')).toEqual({ kind: 'ok', value: 0 });
    expect(readLimitField(' 150 ')).toEqual({ kind: 'ok', value: 150 });
    expect(readLimitField('5000')).toEqual({ kind: 'ok', value: 5000 });
    expect(readLimitField('0')).toEqual({ kind: 'zero' });
    expect(readLimitField('000')).toEqual({ kind: 'zero' });
    for (const typed of ['1e2', '0x40', '150.0', '-150', '+150', '1 50', '１５０', 'abc', '150px']) {
      expect(readLimitField(typed)).toEqual({ kind: 'not-digits' });
    }
  });
});

describe('the voice\'s sentences name the limits core holds (FRD D29, the owner\'s limits)', () => {
  it('fails when a limit moves on one side only', () => {
    const v = strings.bank.parts.voice;
    expect(v.avoidFieldHelp).toContain(`${MAX_AVOID_CHARS} characters`);
    expect(v.limitFieldHelp).toContain(`from ${CHAR_LIMIT.min} to ${CHAR_LIMIT.max}`);
    expect(v.limitFieldHelp).toContain(`use ${DEFAULT_CHAR_LIMIT}`);
    expect(v.limitZero).toContain(`${DEFAULT_CHAR_LIMIT}`);
    expect(v.limitUnusable(9.5)).toContain(`uses ${DEFAULT_CHAR_LIMIT}`);
    expect(v.samplesHelp).toContain(`Up to ${MAX_SAMPLES} lines`);
    expect(v.samplesFull(MAX_SAMPLES)).toBe(`You have ${MAX_SAMPLES} sample lines, the most you can add.`);
    expect(v.samplesFull(MAX_SAMPLES + 1)).toContain(`fewer than ${MAX_SAMPLES}.`);
  });
});

describe('arrowAfterMove: the arrow a moved fact keeps the focus on', () => {
  it('is the arrow that was pressed while it can be pressed again', () => {
    expect(arrowAfterMove(1, 3, 'up')).toBe('up');
    expect(arrowAfterMove(1, 3, 'down')).toBe('down');
    expect(arrowAfterMove(2, 4, 'up')).toBe('up');
  });

  it('is the other arrow at an edge', () => {
    expect(arrowAfterMove(0, 3, 'up')).toBe('down');
    expect(arrowAfterMove(2, 3, 'down')).toBe('up');
  });

  it('holds with two rows', () => {
    expect(arrowAfterMove(0, 2, 'up')).toBe('down');
    expect(arrowAfterMove(1, 2, 'down')).toBe('up');
    expect(arrowAfterMove(1, 2, 'up')).toBe('up');
    expect(arrowAfterMove(0, 2, 'down')).toBe('down');
  });

  it('is none with one row, or a place outside the list', () => {
    expect(arrowAfterMove(0, 1, 'up')).toBeNull();
    expect(arrowAfterMove(0, 1, 'down')).toBeNull();
    expect(arrowAfterMove(-1, 3, 'up')).toBeNull();
    expect(arrowAfterMove(3, 3, 'down')).toBeNull();
    expect(arrowAfterMove(0, 0, 'up')).toBeNull();
  });
});
