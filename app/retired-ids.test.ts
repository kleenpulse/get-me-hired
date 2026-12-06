// Retired ids in the app's data, backups and merges (FRD D24): stored data goes to format 3 so an older tab stops
// saving, a backup stays at format 2 with bank.json at version 2, and two banks that meet keep both lists.

import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeIndexedDb } from '@/fixtures/idb';
import { sampleBank } from '@/fixtures/bank';
import { emptyBank, idHash, type Bank } from '@/core/bank';
import { addProject, addRole, removeEntry, removeFact, type EditResult } from '@/core/bank-edit';
import { backupFiles, mergeBackup, readBackupFiles } from './backup';
import { emptyData, FORMAT_VERSION, formatVersionFor, type AppData } from './data';
import { bankRepair } from './evidence-repair';
import { loadData, saveData, type ApplicationRecord } from './storage';

const ok = (result: EditResult): Bank => {
  if (result.kind !== 'ok') throw new Error(result.problem);
  return result.bank;
};
const dec = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : undefined);
/** sampleBank that once held a project named `name` and lost it: the same content, one retired id. */
const once = (name: string, start = sampleBank()) => ok(removeEntry(ok(addProject(start, { name, tagline: '', stack: [] })), `p_${name.toLowerCase()}`));
const withBank = (bank: Bank | null): AppData => ({ ...emptyData(), bank });
const incomingOf = (bank: Bank | null) => {
  const read = readBackupFiles(backupFiles(withBank(bank)));
  if (!read.ok) throw new Error(read.problem);
  return read.incoming;
};

afterEach(() => vi.unstubAllGlobals());

describe('the stored format (FRD D24)', () => {
  it('is 3 only for a bank that holds retired ids, so an app that reads only 2 stops saving over it', () => {
    // 4 is a run whose report the user deleted (app/delete-reports.test.ts); 5 is an application that holds notes
    // (app/application-notes.test.ts); 6 is a list of removed applications (app/application-remove.test.ts); 7 is a
    // record that holds a CV version (app/cv-store.test.ts); 8 is fresh posts switched off or a lead read from a
    // search preview (app/posts-format.test.ts); 9 is a funding region switched away from its default
    // (app/regions-format.test.ts).
    expect(FORMAT_VERSION).toBe(9);
    expect(formatVersionFor(withBank(null))).toBe(1);
    expect(formatVersionFor(withBank(sampleBank()))).toBe(2);
    expect(formatVersionFor(withBank(once('Kettle')))).toBe(3);
  });

  it('is stamped 3 in IndexedDB, and read back', async () => {
    const idb = fakeIndexedDb({});
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    await saveData(withBank(once('Kettle')), 0);
    const loaded = await loadData();
    expect(loaded?.formatVersion).toBe(3);
    expect(loaded?.bank?.retiredIdHashes).toEqual([idHash('p_kettle')]);
  });
});

describe('a backup with retired ids', () => {
  it('says format 2, and its bank.json says version 2 with the list (pinned)', () => {
    const files = backupFiles(withBank(ok(removeFact(sampleBank(), 'f_tide-components'))));
    expect(JSON.parse(dec(files.find((file) => file.name === 'get-me-hired.json')?.data) ?? '{}')).toMatchObject({ format_version: 2 });
    const bankJson = dec(files.find((file) => file.name === 'bank.json')?.data) ?? '';
    expect(JSON.parse(bankJson)).toMatchObject({ version: 2, retiredIdHashes: [idHash('f_tide-components')] });
    expect(createHash('sha256').update(bankJson).digest('hex')).toBe('6f4cc056ac8a57dfd36a16a736b71814cf1f47848f889ab5b2d497ffad7b8faf');
  });
});

describe('two banks meet in a backup (R4)', () => {
  it('banks that differ only in their lists are the same bank, and the list becomes both', () => {
    const merged = mergeBackup(withBank(once('Kettle')), incomingOf(once('Lantern')), false, false);
    expect(merged.summary.bank).toBe('same');
    expect(merged.data.bank?.retiredIdHashes).toEqual([idHash('p_kettle'), idHash('p_lantern')].sort());
  });

  it('a kept bank and a replaced one both carry both lists; a replace retires my ids the backup lacks', () => {
    const mine = once('Kettle');
    const theirs = once('Lantern', ok(removeEntry(sampleBank(), 'r_own')));
    const kept = mergeBackup(withBank(mine), incomingOf(theirs), false, false);
    expect(kept.summary.bank).toBe('kept');
    expect(kept.data.bank?.roles.map((role) => role.id)).toContain('r_own');
    // r_own is live in the kept bank, so it is never listed.
    expect(kept.data.bank?.retiredIdHashes).toEqual([idHash('p_kettle'), idHash('p_lantern')].sort());
    const replaced = mergeBackup(withBank(mine), incomingOf(theirs), false, true);
    expect(replaced.summary.bank).toBe('replaced');
    expect(replaced.data.bank?.retiredIdHashes).toEqual([idHash('p_kettle'), idHash('p_lantern'), idHash('r_own')].sort());
  });

  it('a bank added where there was none keeps its list; with no bank.json, mine is kept as it is', () => {
    expect(mergeBackup(withBank(null), incomingOf(once('Lantern')), false, false).data.bank?.retiredIdHashes).toEqual([idHash('p_lantern')]);
    const mine = once('Kettle');
    expect(mergeBackup(withBank(mine), incomingOf(null), false, false).data.bank).toBe(mine);
  });
});

describe('a change to the list alone writes no application record (R4)', () => {
  it('bankRepair gives null for every record', () => {
    const before = sampleBank();
    const after = { ...before, retiredIdHashes: [idHash('p_gone')] };
    const held: ApplicationRecord = {
      folder: 'a',
      posting: { link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text: 'You know React.' },
      brief: { requirements: [{ id: 'q1', kind: 'must', label: 'React', quote: 'React', skills: ['React'] }], knockouts: [], evidence: [{ requirementId: 'q1', factIds: ['f_tide-components'], strength: 'backed' }] },
      writtenAt: 1,
    };
    expect(bankRepair(before, after)!.each!(held)).toBeNull();
  });
});

describe('a bank set to null and made again (R4)', () => {
  it('starts with no list: the ids the old bank retired can be handed out again (the stated limit)', () => {
    const lost = ok(removeEntry(ok(addRole(emptyBank(), { employer: 'Tidewater', title: 'Engineer', start: '2023-01', end: 'present', kind: 'employee', stack: [] })), 'r_tidewater'));
    expect(lost.retiredIdHashes).toEqual([idHash('r_tidewater')]);
    // Delete everything sets the bank to null; the next edit starts from emptyBank, as editBank does.
    const again = ok(addRole(emptyBank(), { employer: 'Tidewater', title: 'Engineer', start: '2023-01', end: 'present', kind: 'employee', stack: [] }));
    expect(again.roles[0]!.id).toBe('r_tidewater');
  });
});
