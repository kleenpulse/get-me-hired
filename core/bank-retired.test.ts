// Ids are never handed out twice (FRD D24): every id that leaves the bank is retired, as a short hash.

import { describe, expect, it } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import { emptyBank, idHash, mergedRetired, readBank, retireGone, writeBank, type Bank } from './bank';
import { addFact, addProject, addRole, addSummary, editFact, editRole, mergeEntries, removeEntry, removeFact, removeSummary, splitEntry, type EditResult } from './bank-edit';
import { acceptSuggestion } from './bank-import';
import { bankClaims, findConflicts, resolveConflict, type Claim } from './bank-conflicts';

const ok = (result: EditResult): Bank => {
  if (result.kind !== 'ok') throw new Error(result.problem);
  return result.bank;
};
const role = { employer: 'Tidewater', title: 'Engineer', start: '2023-01', end: 'present', kind: 'employee' as const, stack: [] };
const retired = (bank: Bank, ...ids: string[]) => ids.every((id) => (bank.retiredIdHashes ?? []).includes(idHash(id)));

describe('the hash of a retired id', () => {
  it('is FNV-1a, 32 bits, 8 hex characters, over the id\'s UTF-8 bytes (values from an independent implementation)', () => {
    expect(idHash('')).toBe('811c9dc5');
    expect(idHash('a')).toBe('e40c292c');
    expect(idHash('foobar')).toBe('bf9cf968');
    expect(idHash('r_tidewater')).toBe('2e914f5d');
  });
});

describe('every removal retires what left, in one place (R2)', () => {
  it('a role with its facts, a fact, a merged-away entry and a summary', () => {
    const bank = sampleBank();
    expect(retired(ok(removeEntry(bank, 'r_acme')), 'r_acme', 'f_acme-checkout')).toBe(true);
    expect(retired(ok(removeFact(bank, 'f_tide-components')), 'f_tide-components')).toBe(true);
    expect(retired(ok(mergeEntries(bank, 'r_own', 'r_acme')), 'r_own')).toBe(true);
    expect(retired(ok(removeSummary(bank, 's_main')), 's_main')).toBe(true);
    // An edit that removes nothing leaves no list at all, so the bank writes its old bytes.
    const edited = ok(editRole(bank, 'r_acme', { ...role, employer: 'Acme', title: 'Frontend engineer', start: '2024-09', end: '2025-03' }));
    expect(edited.retiredIdHashes).toBeUndefined();
  });

  it('never hands a retired id out again: an add, a fact, a summary and an import each take the next one', () => {
    const gone = ok(removeEntry(ok(addRole(emptyBank(), role)), 'r_tidewater'));
    expect(ok(addRole(gone, role)).roles[0]!.id).toBe('r_tidewater-2');
    const text = 'Wrote the tide service in Go.';
    const added = ok(addFact(sampleBank(), 'r_acme', { text, skills: [] }));
    const first = added.facts.at(-1)!.id;
    expect(first).toBe('f_wrote-the-tide-service-in-go');
    const bank = ok(removeFact(added, first));
    expect(ok(addFact(bank, 'r_acme', { text, skills: [] })).facts.at(-1)!.id).toBe(`${first}-2`);
    const entry = { file: 'write-ups/x.md', title: 'X', link: '', date: '', stack: [], dates: [], facts: [{ text, heading: '', numbers: [], dates: [] }] };
    const imported = acceptSuggestion(bank, entry, { target: { kind: 'existing', id: 'r_acme' }, facts: [{ kind: 'keep' }] });
    expect(imported.kind === 'ok' && imported.bank.facts.at(-1)!.id).toBe(`${first}-2`);
    const noSummary = ok(removeSummary(sampleBank(), 's_main'));
    const again = ok(addSummary(noSummary, { text: 'Main', factIds: [] }));
    expect(again.summaries.at(-1)!.id).toBe('s_main-2');
  });

  it('the twins case: merge r_x-2 into r_x, split a new one off, and it is r_x-3, not r_x-2 (FRD D24)', () => {
    let bank = ok(addRole(ok(addRole(emptyBank(), role)), role));
    expect(bank.roles.map((known) => known.id)).toEqual(['r_tidewater', 'r_tidewater-2']);
    bank = ok(addFact(bank, 'r_tidewater-2', { text: 'Shipped the tide service.', skills: [] }));
    bank = ok(mergeEntries(bank, 'r_tidewater-2', 'r_tidewater'));
    const split = splitEntry(bank, 'r_tidewater', [bank.facts[0]!.id], role);
    expect(split).toMatchObject({ kind: 'ok', id: 'r_tidewater-3' });
  });
});

describe('a stale tab acting on an id given out again (R5)', () => {
  it('is told the entry is gone, and the new entry is untouched', () => {
    // Tab B still shows r_tidewater-2; tab A merged it away and split a new entry off. Every action B takes on
    // r_tidewater-2 runs on the newest data, as editBank applies it.
    let start = ok(addRole(ok(addRole(emptyBank(), role)), role));
    start = ok(addFact(start, 'r_tidewater-2', { text: 'Shipped the tide service.', skills: [] }));
    const merged = ok(mergeEntries(start, 'r_tidewater-2', 'r_tidewater'));
    const newest = ok(splitEntry(merged, 'r_tidewater', [merged.facts[0]!.id], { ...role, employer: 'Kettle' }));
    const fresh = newest.roles.find((known) => known.employer === 'Kettle')!;
    expect(fresh.id).not.toBe('r_tidewater-2');
    const stale = 'r_tidewater-2';
    for (const result of [
      editRole(newest, stale, { ...role, title: 'Stale edit' }),
      removeEntry(newest, stale),
      addFact(newest, stale, { text: 'A stale fact.', skills: [] }),
      mergeEntries(newest, stale, 'r_tidewater'),
      splitEntry(newest, stale, [newest.facts[0]!.id], role),
    ]) {
      expect(result).toMatchObject({ kind: 'invalid', code: 'not-found' });
    }
    expect(newest.roles.find((known) => known.id === fresh.id)).toEqual(fresh);
  });
});

describe('bank.json with retired ids', () => {
  it('holds none of a deleted fact\'s words, nor its id (R1)', () => {
    const bank = ok(addFact(sampleBank(), 'r_acme', { text: 'Planned the Kettle launch in secret.', skills: [] }));
    const id = bank.facts.at(-1)!.id;
    const written = writeBank(ok(removeFact(bank, id)));
    expect(written).not.toMatch(/kettle|secret|launch/i);
    expect(written).not.toContain(id);
    expect(written).toContain(idHash(id));
  });

  it('is version 2 with the list and 1 without it; reads 1 and 2, refuses 3', () => {
    const plain = writeBank(sampleBank());
    expect(JSON.parse(plain)).toMatchObject({ version: 1 });
    expect(plain).not.toContain('retiredIdHashes');
    const listed = writeBank(ok(removeFact(sampleBank(), 'f_tide-components')));
    expect(JSON.parse(listed)).toMatchObject({ version: 2, retiredIdHashes: [idHash('f_tide-components')] });
    expect(readBank(listed).kind).toBe('ok');
    expect(readBank(JSON.stringify({ ...JSON.parse(listed), version: 3 }))).toEqual({ kind: 'newer', version: 3 });
    expect(readBank(JSON.stringify({ ...JSON.parse(listed), retiredIdHashes: [7] })).kind).toBe('invalid');
  });

  it('a hand-edited file that lists a live id is read, and the next edit drops it (R3)', () => {
    const json = { ...JSON.parse(writeBank(sampleBank())), version: 2, retiredIdHashes: [idHash('r_acme'), idHash('r_gone')] };
    const read = readBank(JSON.stringify(json));
    if (read.kind !== 'ok') throw new Error('unreadable');
    const edited = ok(addProject(read.bank, { name: 'Map Lint', tagline: '', stack: [] }));
    expect(edited.retiredIdHashes).toEqual([idHash('r_gone')]);
    // A settled conflict goes through the same step.
    const cv: Claim = { subject: { kind: 'role', employer: 'Acme' }, value: { field: 'dates', start: '2024-08', end: '2025-03' }, source: { kind: 'cv', ref: 'cv/cv.txt' }, quote: 'Acme, Aug 2024 to Mar 2025' };
    const conflict = findConflicts([...bankClaims(read.bank), cv]).conflicts[0]!;
    const resolved = resolveConflict(read.bank, conflict, 1);
    expect(resolved.kind === 'ok' && resolved.bank.retiredIdHashes).toEqual([idHash('r_gone')]);
  });

  it('keeps the list sorted, so the same set always writes the same bytes', () => {
    const a = retireGone(null, { ...sampleBank(), retiredIdHashes: ['ffffffff', '00000001'] });
    const b = retireGone(null, { ...sampleBank(), retiredIdHashes: ['00000001', 'ffffffff', 'ffffffff'] });
    expect(a.retiredIdHashes).toEqual(['00000001', 'ffffffff']);
    expect(writeBank(a)).toBe(writeBank(b));
  });
});

describe('two banks meet (a backup or the linked folder, R4)', () => {
  /** sampleBank that once held an entry named `name` and lost it: the same content, one retired id. */
  const once = (name: string, start = sampleBank()) => ok(removeEntry(ok(addProject(start, { name, tagline: '', stack: [] })), `p_${name.toLowerCase()}`));

  it('the merged bank carries both lists and every id mine held that it doesn\'t, without its own live ids', () => {
    const mine = once('Kettle');
    const theirs = once('Lantern');
    const both = [idHash('p_kettle'), idHash('p_lantern')].sort();
    expect(mergedRetired(mine, theirs, mine).retiredIdHashes).toEqual(both);
    expect(mergedRetired(mine, theirs, theirs).retiredIdHashes).toEqual(both);
    // Theirs replaces mine and lacks r_own: my id retires too.
    const smaller = once('Lantern', ok(removeEntry(sampleBank(), 'r_own')));
    expect(mergedRetired(mine, smaller, smaller).retiredIdHashes).toEqual([...both, idHash('r_own')].sort());
    // An id theirs holds live is never listed, even though mine retired it: the stated limit (FRD D24).
    const lostTide = ok(removeFact(sampleBank(), 'f_tide-components'));
    expect(mergedRetired(lostTide, sampleBank(), sampleBank()).retiredIdHashes).toBeUndefined();
    // A bank added where there was none keeps its own list.
    expect(mergedRetired(null, theirs, theirs).retiredIdHashes).toEqual([idHash('p_lantern')]);
  });
});
