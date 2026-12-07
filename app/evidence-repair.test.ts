// Stored evidence follows the bank in the bank's own save (FRD D24): in
// IndexedDB, in one transaction, and in memory when saving is off.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeIndexedDb } from '@/fixtures/idb';
import { emptyBank, type Bank } from '@/core/bank';
import {
  addAlias,
  addAvoid,
  addAward,
  addEducation,
  addFact,
  addHeadline,
  addRole,
  addSample,
  addSkill,
  addSummary,
  editAward,
  editEducation,
  editFact,
  editHeadline,
  editSample,
  editSummary,
  mergeEntries,
  moveHeadline,
  removeAlias,
  removeAvoid,
  removeAward,
  removeEducation,
  removeFact,
  removeHeadline,
  removeSample,
  removeSummary,
  renameSkill,
  setCharLimit,
  splitEntry,
  type EditResult,
} from '@/core/bank-edit';
import type { Brief } from '@/core/brief';
import { emptyData, formatVersionFor } from './data';
import { bankRepair, evidenceFactIds, repairedRecord } from './evidence-repair';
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
    await saveData({ ...emptyData(), bank: removed }, 1, bankRepair(bank, removed));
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
    await saveData({ ...emptyData(), bank: retyped }, 2, bankRepair(removed, retyped));
    const after = await loadApplicationRecords();
    expect(after.flatMap((known) => known.brief?.evidence ?? []).every((entry) => entry.factIds.length === 0 && entry.strength === null)).toBe(true);
  });

  it('in memory, when saving is off: the same repair', () => {
    const records = new Map<string, ApplicationRecord>([
      ['a', record('a', [fact.id])],
      ['c', record('c', null)],
    ]);
    const removed = ok(removeFact(bank, fact.id));
    expect(applyInMemory(records, bankRepair(bank, removed)!)).toBe(true);
    expect(records.get('a')).toMatchObject({ brief: { evidence: [{ requirementId: 'q1', factIds: [], strength: null }] }, writtenAt: 2 });
    expect(records.get('c')).toMatchObject({ writtenAt: 1 });
  });

  it('names every fact id the stored evidence holds, for a new fact to avoid', () => {
    expect([...evidenceFactIds([record('a', [fact.id, 'f_x']), record('c', null)])].sort()).toEqual([fact.id, 'f_x'].sort());
  });

  it('carries no record change when there is no bank after', () => {
    expect(bankRepair(bank, null)).toBeUndefined();
    expect(bankRepair(null, null)).toBeUndefined();
  });
});

describe('stored requirements read their skills again when the bank\'s skills change (part 2a)', () => {
  const skillsBank = () => {
    let bank = ok(addSkill(withRole, { name: 'React', group: 'framework' }));
    bank = ok(addAlias(bank, 'React', 'React.js'));
    return ok(addFact(bank, roleId, { text: 'Rebuilt the checkout in React and failed payments fell by 18%.', skills: ['React'] }));
  };
  const req = (id: string, quote: string, skills: string[], needsReview = false) => ({ id, kind: 'must' as const, label: quote, quote, skills, ...(needsReview ? { needsReview: true } : {}) });
  const withBrief = (folder: string, theBrief: Brief): ApplicationRecord => ({ folder, posting: post, brief: theBrief, writtenAt: 1 });

  it('removing another name drops the skill from a requirement that matched only through it, and keeps one that names it', () => {
    const before = skillsBank();
    const after = ok(removeAlias(before, 'React', 'React.js'));
    const record = withBrief('a', { requirements: [req('q1', 'React.js', ['React']), req('q2', 'React', ['React'])], knockouts: [] });
    expect(repairedRecord(record, before, after)).toEqual({ brief: { requirements: [req('q1', 'React.js', []), req('q2', 'React', ['React'])], knockouts: [] }, reset: 0, skills: true });
  });

  it('a rename rewrites the name, leaves a requirement under review and every strength alone, and skips a record with nothing to change', () => {
    const before = skillsBank();
    const after = ok(renameSkill(before, 'React', 'ReactJS'));
    const evidence = [{ requirementId: 'q1', factIds: [before.facts[0]!.id], strength: 'backed' as const }];
    const record = withBrief('a', { requirements: [req('q1', 'React', ['React']), req('q2', 'gone words', [], true)], knockouts: [], evidence });
    const repaired = repairedRecord(record, before, after);
    expect(repaired?.brief.requirements).toEqual([req('q1', 'React', ['ReactJS']), req('q2', 'gone words', [], true)]);
    expect(repaired?.brief.evidence).toEqual(evidence);
    expect(repairedRecord(withBrief('b', { requirements: [req('q1', 'Kubernetes', [])], knockouts: [] }), before, after)).toBeNull();
  });

  it('runs the skills rule on the evidence rule\'s result, so one never undoes the other (R3)', () => {
    const before = skillsBank();
    const fact = before.facts[0]!;
    const renumbered = ok(editFact(before, fact.id, { text: 'Rebuilt the checkout in React and failed payments fell by 28%.', skills: ['React'] }));
    const after = ok(renameSkill(renumbered, 'React', 'ReactJS'));
    const record = withBrief('a', { requirements: [req('q1', 'React', ['React'])], knockouts: [], evidence: [{ requirementId: 'q1', factIds: [fact.id], strength: 'backed' }] });
    const each = bankRepair(before, after)!.each!;
    expect(each(record)).toEqual({
      brief: { requirements: [req('q1', 'React', ['ReactJS'])], knockouts: [], evidence: [{ requirementId: 'q1', factIds: [fact.id], strength: null }] },
    });
  });

  it('the first skill ever added reaches stored requirements, with no bank before (R3)', () => {
    const after = ok(addSkill(emptyBank(), { name: 'React', group: 'framework' }));
    expect(bankRepair(null, after)!.each!(withBrief('a', { requirements: [req('q1', 'React', [])], knockouts: [] }))).toEqual({
      brief: { requirements: [req('q1', 'React', ['React'])], knockouts: [] },
    });
  });

  it('a requirement marked before a skill existed gains it on any skills edit, even one about another skill (R4)', () => {
    // React was added after q1 was marked, and the brief was never checked since: q1 still has no skills.
    const before = skillsBank();
    const after = ok(addSkill(before, { name: 'Go', group: 'language' }));
    expect(repairedRecord(withBrief('a', { requirements: [req('q1', 'React', [])], knockouts: [] }), before, after)?.brief.requirements).toEqual([req('q1', 'React', ['React'])]);
  });

  it('in IndexedDB and in memory: only records whose requirements change are written, evidence byte for byte the same', async () => {
    const before = skillsBank();
    const after = ok(removeAlias(before, 'React', 'React.js'));
    const evidence = [{ requirementId: 'q1', factIds: [before.facts[0]!.id], strength: 'partly' as const }];
    const changed = withBrief('a', { requirements: [req('q1', 'React.js', ['React'])], knockouts: [], evidence });
    const same = withBrief('b', { requirements: [req('q1', 'React', ['React'])], knockouts: [] });
    const idb = fakeIndexedDb({ data: { ...emptyData(), bank: before, formatVersion: 2, revision: 1 }, [recordKey('a')]: changed, [recordKey('b')]: same });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    await saveData({ ...emptyData(), bank: after }, 1, bankRepair(before, after));
    expect(idb.records.get(recordKey('a'))).toEqual({ ...changed, brief: { ...changed.brief!, requirements: [req('q1', 'React.js', [])] }, writtenAt: 2 });
    expect(idb.records.get(recordKey('b'))).toEqual(same);
    const records = new Map([
      ['a', changed],
      ['b', same],
    ]);
    expect(applyInMemory(records, bankRepair(before, after)!)).toBe(true);
    expect(records.get('a')).toEqual({ ...changed, brief: { ...changed.brief!, requirements: [req('q1', 'React.js', [])] }, writtenAt: 2 });
    expect(records.get('b')).toEqual(same);
  });
});

describe('a merge or a split writes no application record (part 2c)', () => {
  it('leaves evidence and requirement skills alone, in IndexedDB too', async () => {
    let before = ok(addSkill(withRole, { name: 'React', group: 'framework' }));
    before = ok(addRole(before, { employer: 'Acme', title: 'Engineer', start: '2021-01', end: '2023-03', kind: 'employee', stack: [] }));
    const acme = before.roles.find((known) => known.employer === 'Acme')!.id;
    before = ok(addFact(before, roleId, { text: 'Rebuilt the checkout in React and failed payments fell by 18%.', skills: ['React'] }));
    before = ok(addFact(before, roleId, { text: 'Wrote the runbook.', skills: [] }));
    const [fact] = before.facts;
    const held: ApplicationRecord = {
      folder: 'a',
      posting: post,
      brief: { requirements: [{ id: 'q1', kind: 'must', label: 'React', quote: 'React', skills: ['React'] }], knockouts: [], evidence: [{ requirementId: 'q1', factIds: [fact!.id], strength: 'backed' }] },
      writtenAt: 1,
    };
    const merged = ok(mergeEntries(before, roleId, acme));
    const split = ok(splitEntry(before, roleId, [fact!.id], { employer: 'Kettle', title: 'Designer', start: '2022-01', end: 'present', kind: 'employee', stack: [] }));
    for (const after of [merged, split]) expect(bankRepair(before, after)!.each!(held)).toBeNull();
    const idb = fakeIndexedDb({ data: { ...emptyData(), bank: before, formatVersion: 2, revision: 1 }, [recordKey('a')]: held });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    await saveData({ ...emptyData(), bank: merged }, 1, bankRepair(before, merged));
    expect(idb.records.get(recordKey('a'))).toEqual(held);
  });
});

describe('headlines, summaries, education and awards write no application record (part 2b)', () => {
  it('leaves every stored brief alone, in IndexedDB too', async () => {
    let before = ok(addSkill(bank, { name: 'React', group: 'framework' }));
    before = ok(addHeadline(before, 'Frontend engineer'));
    before = ok(addSummary(before, { text: 'Cut failed payments by 18%.', factIds: [fact.id] }));
    before = ok(addEducation(before, { school: 'Lakeside University', field: '', degree: 'BSc', start: '2015', end: '2019' }));
    before = ok(addAward(before, { text: 'Hack week first prize', year: '2021' }));
    const summary = before.summaries[0]!.id;
    const education = before.education[0]!;
    const award = before.awards[0]!;
    const held: ApplicationRecord = {
      folder: 'a',
      posting: post,
      brief: { requirements: [{ id: 'q1', kind: 'must', label: 'React', quote: 'React', skills: ['React'] }], knockouts: [], evidence: [{ requirementId: 'q1', factIds: [fact.id], strength: 'backed' }] },
      writtenAt: 1,
    };
    const edits = [
      addHeadline(before, 'Design engineer'),
      editHeadline(before, 0, 'Frontend engineer', 'Lead engineer'),
      moveHeadline(ok(addHeadline(before, 'Design engineer')), 1, 'Design engineer', 'up'),
      removeHeadline(before, 0, 'Frontend engineer'),
      addSummary(before, { text: 'Ships checkout flows.', factIds: [] }),
      editSummary(before, summary, before.summaries[0]!, { text: 'Cut failed payments by 18% in React.', factIds: [fact.id] }),
      removeSummary(before, summary),
      addEducation(before, { school: 'Hill College', field: '', degree: '', start: '', end: '' }),
      editEducation(before, 0, education, { ...education, degree: 'MSc' }),
      removeEducation(before, 0, education),
      addAward(before, { text: 'Best talk', year: '' }),
      editAward(before, 0, award, { ...award, year: '2022' }),
      removeAward(before, 0, award),
    ].map(ok);
    for (const after of edits) expect(bankRepair(before, after)!.each!(held)).toBeNull();
    const idb = fakeIndexedDb({ data: { ...emptyData(), bank: before, formatVersion: 2, revision: 1 }, [recordKey('a')]: held });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    let revision = 1;
    let previous = before;
    for (const after of edits) {
      // A save over the wrong revision would throw: each of these is written.
      revision = await saveData({ ...emptyData(), bank: after }, revision, bankRepair(previous, after));
      previous = after;
      expect(idb.records.get(recordKey('a'))).toEqual(held);
    }
  });
});

describe('the voice writes no application record and moves no format version (FR-10.7, FRD D29)', () => {
  it('leaves every stored brief alone, in IndexedDB too, and the format where a bank puts it', async () => {
    let before = ok(addAvoid(bank, 'Synergy'));
    before = ok(addSample(before, 'Wrote the parser.'));
    const held: ApplicationRecord = {
      folder: 'a',
      posting: post,
      brief: { requirements: [{ id: 'q1', kind: 'must', label: 'Checkout', quote: 'checkout', skills: [] }], knockouts: [], evidence: [{ requirementId: 'q1', factIds: [fact.id], strength: 'backed' }] },
      writtenAt: 1,
    };
    const edits = [
      addAvoid(before, 'Rockstar'),
      removeAvoid(before, 0, 'Synergy'),
      setCharLimit(before, 0, 150),
      addSample(before, 'Shipped a map.'),
      editSample(before, 0, 'Wrote the parser.', 'Wrote the CSV parser.'),
      removeSample(before, 0, 'Wrote the parser.'),
    ].map(ok);
    for (const after of edits) {
      expect(bankRepair(before, after)!.each!(held)).toBeNull();
      expect(formatVersionFor({ bank: after, applications: [] })).toBe(formatVersionFor({ bank: before, applications: [] }));
    }
    // With no bank before, a voice edit makes one, as a person edit does: 1 becomes 2, and no higher.
    expect(formatVersionFor({ bank: null, applications: [] })).toBe(1);
    expect(formatVersionFor({ bank: ok(addAvoid(emptyBank(), 'Synergy')), applications: [] })).toBe(2);
    const idb = fakeIndexedDb({ data: { ...emptyData(), bank: before, formatVersion: 2, revision: 1 }, [recordKey('a')]: held });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    let revision = 1;
    let previous = before;
    for (const after of edits) {
      revision = await saveData({ ...emptyData(), bank: after }, revision, bankRepair(previous, after));
      previous = after;
      expect(idb.records.get(recordKey('a'))).toEqual(held);
    }
  });
});
