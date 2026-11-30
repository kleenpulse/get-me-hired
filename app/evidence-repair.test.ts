// Stored evidence follows the bank in the bank's own save (FRD D24): in
// IndexedDB, in one transaction, and in memory when saving is off.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeIndexedDb } from '@/fixtures/idb';
import { emptyBank, type Bank } from '@/core/bank';
import { addFact, addRole, removeFact, type EditResult } from '@/core/bank-edit';
import type { Brief } from '@/core/brief';
import { emptyData } from './data';
import { evidenceFactIds, evidenceRepair } from './evidence-repair';
import { applyInMemory } from './memory-records';
import { loadApplicationRecords, recordKey, saveData, type ApplicationRecord } from './storage';

const ok = (result: EditResult): Bank => {
  if (result.kind !== 'ok') throw new Error(result.problem);
  return result.bank;
};

const post = { link: '', source: 'paste' as const, receivedAt: '2026-11-30T09:00:00.000Z', text: 'You know React.' };
const withRole = ok(addRole(emptyBank(), { employer: 'Tidewater', title: 'Engineer', start: '2023-01', end: 'present', kind: 'employee', stack: [] }));
const roleId = withRole.roles[0]!.id;
const bank = ok(addFact(withRole, roleId, { text: 'Rebuilt the checkout in React and failed payments fell by 18%.', skills: [] }));
const fact = bank.facts[0]!;
const brief = (factIds: string[]): Brief => ({
  requirements: [{ id: 'q1', kind: 'must', label: 'React', quote: 'React', skills: [] }],
  knockouts: [],
  evidence: [{ requirementId: 'q1', factIds, strength: 'backed' }],
});
const record = (folder: string, factIds: string[] | null): ApplicationRecord => ({ folder, posting: post, ...(factIds ? { brief: brief(factIds) } : {}), writtenAt: 1 });

afterEach(() => vi.unstubAllGlobals());

describe('a fact deleted in the bank leaves stored evidence in the same save', () => {
  it('in IndexedDB: the linked record loses the link and its strength; the others are not written', async () => {
    const idb = fakeIndexedDb({
      data: { ...emptyData(), bank, formatVersion: 2, revision: 1 },
      [recordKey('a')]: record('a', [fact.id]),
      [recordKey('b')]: record('b', ['f_other']),
      [recordKey('c')]: record('c', null),
    });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);

    const removed = ok(removeFact(bank, fact.id));
    await saveData({ ...emptyData(), bank: removed }, 1, evidenceRepair(bank, removed));
    const [a, b, c] = await loadApplicationRecords();
    expect(a).toEqual({ ...record('a', [fact.id]), brief: { ...brief([fact.id]), evidence: [{ requirementId: 'q1', factIds: [], strength: null }] }, writtenAt: 2 });
    // "f_other" was never in the bank, so it was dropped too: no stored link names an id the bank lacks.
    expect(b!.brief!.evidence).toEqual([{ requirementId: 'q1', factIds: [], strength: null }]);
    expect(c).toMatchObject({ writtenAt: 1 });
    expect(c!.brief).toBeUndefined();

    // The fact retyped afterwards may take the freed id, but nothing names it now.
    const reserved = evidenceFactIds(await loadApplicationRecords());
    expect(reserved.has(fact.id)).toBe(false);
    const retyped = ok(addFact(removed, roleId, { text: 'Rebuilt the checkout in React and nobody ever used it.', skills: [] }, reserved));
    await saveData({ ...emptyData(), bank: retyped }, 2, evidenceRepair(removed, retyped));
    const after = await loadApplicationRecords();
    expect(after.flatMap((known) => known.brief?.evidence ?? []).every((entry) => entry.factIds.length === 0 && entry.strength === null)).toBe(true);
  });

  it('in memory, when saving is off: the same repair', () => {
    const records = new Map<string, ApplicationRecord>([
      ['a', record('a', [fact.id])],
      ['c', record('c', null)],
    ]);
    const removed = ok(removeFact(bank, fact.id));
    expect(applyInMemory(records, evidenceRepair(bank, removed)!)).toBe(true);
    expect(records.get('a')).toMatchObject({ brief: { evidence: [{ requirementId: 'q1', factIds: [], strength: null }] }, writtenAt: 2 });
    expect(records.get('c')).toMatchObject({ writtenAt: 1 });
  });

  it('names every fact id the stored evidence holds, for a new fact to avoid', () => {
    expect([...evidenceFactIds([record('a', [fact.id, 'f_x']), record('c', null)])].sort()).toEqual([fact.id, 'f_x'].sort());
  });

  it('carries no record change when the bank did not change', () => {
    expect(evidenceRepair(null, bank)).toBeUndefined();
    expect(evidenceRepair(bank, null)).toBeUndefined();
  });
});
