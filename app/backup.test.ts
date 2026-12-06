import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { fakeIndexedDb } from '@/fixtures/idb';
import { BOMB_ZIP, BY_HAND_ZIP, NEWER_ZIP } from '@/fixtures/backup-zips';
import { sampleBank } from '@/fixtures/bank';
import { BANK_VERSION, writeBank } from '@/core/bank';
import { APPLICATIONS_CSV_HEADER, writeApplicationsCsv, type ApplicationRow } from '@/core/applications';
import { writePostingMd, type Posting } from '@/core/posting';
import { writeBrief, type Brief } from '@/core/brief';
import type { AppApplication } from './data';
import { saveData, type ApplicationRecord } from './storage';
import { LEADS_CSV_HEADER } from '@/core/leads-csv';
import { NOTES_MAX } from '@/core/lead';
import { emptyProfile, type Profile } from '@/core/profile';
import { buildSampleFinds, buildSamplePipeline } from '@/core/sample-leads';
import { readZip, writeZip } from '@/core/zip';
import { backupFiles, backupZip, mergeBackup, readBackup } from './backup';
import { emptyData, type AppData, type RunRecord } from './data';
import { inflateRaw } from './inflate';
import { applyInMemory } from './memory-records';

const NOW = new Date('2026-11-15T12:00:00Z');
const KEY = 'test-key-not-real-0000';

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

// Invented people only: the sample leads, made "real" for the round trip.
function realData(): AppData {
  const finds = buildSampleFinds(NOW);
  const leads = [...buildSamplePipeline(NOW), ...finds.posts, ...finds.funding, ...finds.community].map((lead) => ({
    ...lead,
    sample: false,
    notes: lead.company === 'Quarry & Finch' ? 'Said to write again in January.' : '',
  }));
  const profile: Profile = {
    ...emptyProfile(),
    roles: ['Design engineer'],
    skills: ['React', 'Motion'],
    location: 'Lagos, Nigeria',
    remote: 'remote',
    floor: '$60k a year',
    proofLinks: [{ url: 'https://ada.example/work', line: 'A booking app' }],
  };
  const run: RunRecord = {
    at: '2026-11-15T09:00:00.000Z',
    date: '2026-11-15',
    status: 'completed',
    kept: 3,
    dropped: [{ company: 'Brindle Talent', reason: 'recruiter', sourceUrl: 'https://news.ycombinator.com/item?id=2' }],
    sample: false,
    provider: 'gemini',
    report: '# Hunt: 2026-11-15\n\nCompleted.\n',
    reportName: '2026-11-15.md',
  };
  const sampleRun: RunRecord = { ...run, at: '2026-11-15T10:00:00.000Z', sample: true, reportName: '2026-11-15.md', report: '# sample\n' };
  const sampleLead = { ...leads[0]!, key: 'https://sample.example/x|sample co', company: 'Sample Co', sample: true };
  const base = emptyData();
  return {
    ...base,
    profile,
    leads: [...leads, sampleLead],
    runs: [run, sampleRun],
    settings: { ...base.settings, welcomeDone: true, provider: 'gemini' },
  };
}

describe('the backup (FR-9.2, AC-9.2)', () => {
  it('round-trips the leads, people, statuses, notes, profile and history into a fresh browser', async () => {
    const data = realData();
    const read = await readBackup(backupZip(data, NOW), inflateRaw);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const { data: restored, summary } = mergeBackup(emptyData(), read.incoming, false);

    expect(restored.leads).toEqual(data.leads.filter((lead) => !lead.sample));
    expect(restored.profile).toEqual(data.profile);
    expect(restored.runs).toEqual(data.runs.filter((run) => !run.sample));
    expect(summary).toEqual({ added: data.leads.length - 1, alreadyHere: 0, profile: 'added', runsAdded: 1, reportsKeptAway: [], needsReview: 0, blocked: 0, bank: 'none', applications: { added: 0, same: 0, kept: 0, replaced: 0, orphans: 0, refused: 0, marked: 0, reset: 0, notesTaken: 0, removedLeftOut: [], versions: 0, versionsReplaced: 0, versionsToCheck: 0, versionsNewer: 0 } });
  });

  it("writes the skill's files, with the leads.csv header exactly as FRD §11.2 says", async () => {
    const names = backupFiles(realData()).map((file) => file.name);
    expect(names).toEqual(['profile.md', 'leads.csv', 'runs/2026-11-15.md', 'get-me-hired.json']);
    const files = await readZip(backupZip(realData(), NOW));
    const csv = new TextDecoder().decode(files.find((file) => file.name === 'leads.csv')?.data);
    expect(csv.split('\n')[0]).toBe(LEADS_CSV_HEADER.join(','));
  });

  it('never exports sample leads, sample runs, or a key (FR-1.4, §11.1)', () => {
    const data = realData();
    const text = new TextDecoder().decode(backupZip(data, NOW));
    expect(text).not.toContain('Sample Co');
    expect(text).not.toContain('# sample');
    expect(text).not.toContain(KEY);
    expect(text).not.toMatch(/"keys"|apiKey/);
  });

  it('reads a backup someone zipped by hand, ignoring stray paths and refusing unsafe values', async () => {
    const read = await readBackup(fromBase64(BY_HAND_ZIP), inflateRaw);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const { leads, profile, runs, needsReview } = read.incoming;
    expect(profile?.roles).toEqual(['Frontend engineer']);
    expect(leads.map((lead) => lead.company)).toEqual(['Quillstack', 'Mosswood']);
    expect(leads[0]?.people[0]?.contacts).toEqual([
      { method: 'email', value: 'ana@quillstack.example', label: 'published', evidence: 'https://news.ycombinator.com/item?id=90000101' },
    ]);
    // An address with "?subject=" and a "javascript:" form are refused at the seam (AC-6.5).
    expect(leads[1]?.people.flatMap((person) => person.contacts)).toEqual([]);
    expect(runs.map((run) => run.reportName)).toEqual(['2026-11-10.md']);
    // Its lists match in length, so the row itself is fine: only the unsafe values were refused.
    expect(needsReview).toBe(0);
    // The planted key in the JSON is never read.
    expect(JSON.stringify(read.incoming)).not.toContain('planted-key');
  });

  it('refuses a backup from a newer version (FRD §11.4)', async () => {
    expect(await readBackup(fromBase64(NEWER_ZIP), inflateRaw)).toEqual({ ok: false, problem: 'newer' });
  });

  it('stops unpacking a ZIP bomb as soon as it passes the limit', async () => {
    expect(await readBackup(fromBase64(BOMB_ZIP), inflateRaw)).toEqual({ ok: false, problem: 'too-big' });
  });

  it('says plainly when a file is not a ZIP, or not a backup', async () => {
    expect(await readBackup(new TextEncoder().encode('company,role\n'), inflateRaw)).toEqual({ ok: false, problem: 'not-zip' });
    const other = writeZip([{ name: 'photo.txt', data: new TextEncoder().encode('hello') }]);
    expect(await readBackup(other, inflateRaw)).toEqual({ ok: false, problem: 'not-backup' });
  });
});

describe('importing into data already here (FR-6.8)', () => {
  it("keeps this browser's status, marks and notes for a lead in both, and only adds what it lacks", async () => {
    const data = realData();
    const read = await readBackup(backupZip(data, NOW), inflateRaw);
    if (!read.ok) throw new Error('backup unreadable');
    const mine = { ...data.leads[0]!, status: 'replied' as const, notes: 'Mine', statusHistory: [{ status: 'replied' as const, at: '2026-11-14T08:00:00.000Z' }] };
    const current: AppData = { ...emptyData(), leads: [mine], profile: { ...emptyProfile(), roles: ['Mine'] } };

    const { data: merged, summary } = mergeBackup(current, read.incoming, false);
    const lead = merged.leads.find((entry) => entry.key === mine.key);
    expect(lead?.status).toBe('replied');
    expect(lead?.notes).toBe('Mine');
    // The backup's history is added, in time order, and nothing moves the status back.
    expect(lead?.statusHistory.at(-1)).toEqual({ status: 'replied', at: '2026-11-14T08:00:00.000Z' });
    expect(lead?.statusHistory.length).toBeGreaterThan(1);
    expect(merged.profile?.roles).toEqual(['Mine']);
    expect(summary.profile).toBe('kept');
    expect(summary.alreadyHere).toBe(1);

    expect(mergeBackup(current, read.incoming, true).data.profile).toEqual(data.profile);
  });

  it('brings settings only into a fresh browser', async () => {
    const data = realData();
    data.settings.dailyTarget = 12;
    const read = await readBackup(backupZip(data, NOW), inflateRaw);
    if (!read.ok) throw new Error('backup unreadable');
    expect(mergeBackup(emptyData(), read.incoming, false).data.settings.dailyTarget).toBe(12);
    const used: AppData = { ...emptyData(), leads: [data.leads[0]!] };
    expect(mergeBackup(used, read.incoming, false).data.settings.dailyTarget).toBe(20);
  });
});

describe('a hostile backup', () => {
  const zipWith = (extras: unknown) =>
    writeZip([
      { name: 'get-me-hired.json', data: new TextEncoder().encode(JSON.stringify(extras)) },
      { name: 'leads.csv', data: new TextEncoder().encode(`${LEADS_CSV_HEADER.join(',')}\n`) },
    ]);
  const settingsOf = async (settings: unknown) => {
    const read = await readBackup(zipWith({ format_version: 1, settings }), inflateRaw);
    if (!read.ok) throw new Error('backup unreadable');
    return read.incoming.settings;
  };
  const cadence = (followupDelays: unknown, closeAfter: unknown, dailyTarget: unknown = 20) => ({
    daily_target: dailyTarget,
    cadence: { followupDelays, closeAfter },
  });

  it('keeps settings that are in range (FRD §8.2)', async () => {
    expect(await settingsOf(cadence([5, 7], 7, 12))).toEqual({ dailyTarget: 12, cadence: { followupDelays: [5, 7], closeAfter: 7 } });
    expect(await settingsOf(cadence([], 3))).toEqual({ dailyTarget: 20, cadence: { followupDelays: [], closeAfter: 3 } });
  });

  it('ignores settings out of range, which could otherwise freeze the app for good', async () => {
    for (const bad of [
      cadence([1e9], 7),
      cadence([5, 7], 1e9),
      cadence([2.5], 7),
      cadence([-1], 7),
      cadence([5, 5, 5, 5], 7),
      cadence([2], 7),
      cadence([11], 7),
      cadence('5', 7),
      cadence([5, 7], 7, 0),
      cadence([5, 7], 7, 1e9),
      cadence([5, 7], 7, 2.5),
    ]) {
      expect(await settingsOf(bad)).toBeNull();
    }
  });

  it('keeps only drop reasons the app knows', async () => {
    const read = await readBackup(
      zipWith({
        format_version: 1,
        runs: [
          {
            at: '2026-11-15T09:00:00.000Z',
            date: '2026-11-15',
            status: 'completed',
            kept: 0,
            dropped: [
              { company: 'Fennel', reason: 'location', sourceUrl: 'https://fennel.example', extra: 'ignored' },
              { company: 'Odd', reason: 'because I said so', sourceUrl: 'https://odd.example' },
            ],
          },
        ],
      }),
      inflateRaw,
    );
    if (!read.ok) throw new Error('backup unreadable');
    expect(read.incoming.runs[0]?.dropped).toEqual([{ company: 'Fennel', reason: 'location', sourceUrl: 'https://fennel.example' }]);
  });

  it('never unpacks an entry it will not read', async () => {
    const wanted: string[] = [];
    const inflate: typeof inflateRaw = async (data, max) => {
      wanted.push('inflated');
      return inflateRaw(data, max);
    };
    // The hand-made fixture holds ../evil.txt and notes/secret.txt beside the 4 backup files.
    const read = await readBackup(fromBase64(BY_HAND_ZIP), inflate);
    expect(read.ok).toBe(true);
    expect(wanted).toHaveLength(4);
  });
});

describe('the do-not-contact list in a backup (FR-5.7)', () => {
  const blocked: AppData['doNotContact'] = [
    { kind: 'domain', value: 'quarryfinch.example', addedOn: '2026-11-14' },
    { kind: 'email', value: 'someone@else.example', addedOn: '2026-11-14' },
  ];

  it('travels in the backup, and comes back', async () => {
    const data = { ...realData(), doNotContact: blocked };
    const read = await readBackup(backupZip(data, NOW), inflateRaw);
    if (!read.ok) throw new Error('backup unreadable');
    expect(read.incoming.doNotContact.map((entry) => entry.value)).toEqual(['quarryfinch.example', 'someone@else.example']);
  });

  it('only grows on import, and keeps a blocked lead out even when the backup holds it', async () => {
    const read = await readBackup(backupZip(realData(), NOW), inflateRaw);
    if (!read.ok) throw new Error('backup unreadable');
    const here: AppData = { ...emptyData(), doNotContact: blocked };
    const { data, summary } = mergeBackup(here, read.incoming, false);
    expect(data.doNotContact).toEqual(blocked);
    expect(data.leads.map((lead) => lead.company)).not.toContain('Quarry & Finch');
    expect(summary.blocked).toBe(1);
  });
});

describe('the round trip keeps notes', () => {
  it('brings a note back exactly', async () => {
    const data = realData();
    expect(data.leads.some((lead) => lead.notes === 'Said to write again in January.')).toBe(true);
    const read = await readBackup(backupZip(data, NOW), inflateRaw);
    if (!read.ok) throw new Error('backup unreadable');
    expect(read.incoming.leads.find((lead) => lead.company === 'Quarry & Finch')?.notes).toBe('Said to write again in January.');
  });
});

describe('notes in a backup (FR-6.7)', () => {
  it('come in cleaned and capped, like typed notes', async () => {
    const data = realData();
    const lead = data.leads[0]!;
    data.leads[0] = { ...lead, notes: `ok${'x'.repeat(NOTES_MAX + 10)}` };
    const result = await readBackup(backupZip(data, NOW), inflateRaw);
    if (!result.ok) throw new Error('backup unreadable');
    const notes = result.incoming.leads.find((entry) => entry.key === lead.key)?.notes ?? '';
    expect(notes).toHaveLength(NOTES_MAX);
    expect(notes.startsWith('okx')).toBe(true);
  });
});

describe('the monthly cap in a backup (AC-4.13)', () => {
  const zipWith = (extras: unknown) =>
    writeZip([
      { name: 'get-me-hired.json', data: new TextEncoder().encode(JSON.stringify(extras)) },
      { name: 'leads.csv', data: new TextEncoder().encode(`${LEADS_CSV_HEADER.join(',')}\n`) },
    ]);
  const read = async (extras: unknown) => {
    const result = await readBackup(zipWith({ format_version: 1, ...(extras as object) }), inflateRaw);
    if (!result.ok) throw new Error('backup unreadable');
    return result.incoming;
  };
  const settings = (monthlyCap: unknown) => ({ daily_target: 20, cadence: { followupDelays: [5], closeAfter: 7 }, monthly_cap: monthlyCap });
  const run = (listCost: unknown) => ({ at: '2026-11-15T09:00:00.000Z', date: '2026-11-15', status: 'completed', kept: 0, dropped: [], list_cost: listCost });

  it('travels in the backup with each run’s cost', async () => {
    const data: AppData = {
      ...emptyData(),
      settings: { ...emptyData().settings, monthlyCap: 40 },
      runs: [{ at: '2026-11-15T09:00:00.000Z', date: '2026-11-15', status: 'completed', kept: 0, dropped: [], sample: false, listCost: 0.03, unreported: 1 }],
    };
    const result = await readBackup(backupZip(data, NOW), inflateRaw);
    if (!result.ok) throw new Error('backup unreadable');
    expect(result.incoming.settings?.monthlyCap).toBe(40);
    expect(result.incoming.runs[0]).toMatchObject({ listCost: 0.03, unreported: 1 });
  });

  it('keeps a cap in range, and ignores one outside it while keeping the other settings', async () => {
    expect((await read({ settings: settings(50) })).settings?.monthlyCap).toBe(50);
    for (const bad of [0, -5, 2.5, 501, 1e9, '10', null]) {
      const incoming = await read({ settings: settings(bad) });
      expect(incoming.settings).not.toBeNull();
      expect(incoming.settings).not.toHaveProperty('monthlyCap');
    }
  });

  it('carries the retention period in range, and which reports retention deleted (FR-9.7)', async () => {
    const data: AppData = {
      ...emptyData(),
      settings: { ...emptyData().settings, retentionDays: 90 },
      runs: [{ at: '2026-01-10T09:00:00.000Z', date: '2026-01-10', status: 'completed', kept: 2, dropped: [], sample: false, reportExpired: true }],
    };
    const result = await readBackup(backupZip(data, NOW), inflateRaw);
    if (!result.ok) throw new Error('backup unreadable');
    expect(result.incoming.settings?.retentionDays).toBe(90);
    expect(result.incoming.runs[0]).toMatchObject({ reportExpired: true, kept: 2 });
    for (const bad of [29, 366, 90.5, '90', null]) {
      const incoming = await read({ settings: { ...settings(5), retention_days: bad } });
      expect(incoming.settings).not.toHaveProperty('retentionDays');
    }
  });

  it('carries the source switches, and takes only a real true or false (FR-10.3)', async () => {
    const data: AppData = { ...emptyData(), settings: { ...emptyData().settings, sources: { community: false, funding: false, posts: true } } };
    const result = await readBackup(backupZip(data, NOW), inflateRaw);
    if (!result.ok) throw new Error('backup unreadable');
    expect(result.incoming.settings?.sources).toEqual({ community: false, funding: false, posts: true });
    // A backup from before the funding switch: funding comes in on, as in a fresh browser, and fresh posts too.
    const older = await read({ settings: { ...settings(5), sources: { community: false } } });
    expect(older.settings?.sources).toEqual({ community: false, funding: true, posts: true });
    for (const bad of [{ community: 'false' }, 'off', null, {}, { community: true, funding: 'on' }, { community: true, posts: 'off' }]) {
      const incoming = await read({ settings: { ...settings(5), sources: bad } });
      expect(incoming.settings).not.toBeNull();
      expect(incoming.settings).not.toHaveProperty('sources');
    }
  });

  it('carries run on open, and takes only a real true or false (FR-4.2)', async () => {
    const data: AppData = { ...emptyData(), settings: { ...emptyData().settings, runOnOpen: true } };
    const result = await readBackup(backupZip(data, NOW), inflateRaw);
    if (!result.ok) throw new Error('backup unreadable');
    expect(result.incoming.settings?.runOnOpen).toBe(true);
    for (const bad of ['true', 1, null]) {
      const incoming = await read({ settings: { ...settings(5), run_on_open: bad } });
      expect(incoming.settings).not.toHaveProperty('runOnOpen');
    }
    expect((await read({ settings: { ...settings(5), run_on_open: false } })).settings?.runOnOpen).toBe(false);
  });

  it('reads a cost that is not a sane dollar figure as unknown, never as $0', async () => {
    expect((await read({ runs: [run(0.5)] })).runs[0]?.listCost).toBe(0.5);
    expect((await read({ runs: [run(null)] })).runs[0]?.listCost).toBeNull();
    for (const bad of [-1, 1e9, '0.5', Number.NaN]) expect((await read({ runs: [run(bad)] })).runs[0]?.listCost).toBeNull();
    expect((await read({ runs: [{ ...run(0), list_cost: undefined }] })).runs[0]).not.toHaveProperty('listCost');
  });
});

// The export of realData() at NOW, hashed from main before the fact bank joined the backup (bb7d454).
const BEFORE_THE_BANK = {
  zip: 'ab433d36ca7411acee22d116f84ea9707db511bee68c37c16542d1c0869b1e56',
  files: {
    'profile.md': '1d65684aa8bbe2cb941e6747c4d922b27c8db3f90e4d44850d29d61aa026a3fe',
    'leads.csv': '94118072745d31117ef2df37ac854cbbec1cdd6b5ddbb3149d0a3ed1b5853e22',
    'runs/2026-11-15.md': 'fe57fa455b22821749aa8ea47f6811183b01753221e68d4232c09af10f3b076e',
    'get-me-hired.json': '38d412d0b2b8f0ddd45231167ecb5358b6db1fe242ab13cbfdc3a7098a5a1cbb',
  },
};

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const enc = new TextEncoder();
const dec = new TextDecoder();
const extrasOf = (files: { name: string; data: Uint8Array }[]) =>
  JSON.parse(dec.decode(files.find((file) => file.name === 'get-me-hired.json')?.data)) as { format_version: number };

describe('the fact bank in the backup (FR-9.8, AC-16.3, FRD D24)', () => {
  it('leaves a backup with no bank byte for byte as it was, file by file', () => {
    const files = backupFiles(realData());
    // One entry per file, so a failure names the file that changed.
    expect(Object.fromEntries(files.map((file) => [file.name, sha(file.data)]))).toEqual(BEFORE_THE_BANK.files);
    expect(sha(backupZip(realData(), NOW))).toBe(BEFORE_THE_BANK.zip);
    expect(extrasOf(files).format_version).toBe(1);
  });

  it('writes bank.json before get-me-hired.json, at format version 2, only when there is a bank', () => {
    const files = backupFiles({ ...realData(), bank: sampleBank() });
    expect(files.map((file) => file.name)).toEqual(['profile.md', 'leads.csv', 'runs/2026-11-15.md', 'bank.json', 'get-me-hired.json']);
    expect(dec.decode(files.find((file) => file.name === 'bank.json')?.data)).toBe(writeBank(sampleBank()));
    expect(extrasOf(files).format_version).toBe(2);
    // The other files are the same bytes as with no bank.
    for (const [name, hash] of Object.entries(BEFORE_THE_BANK.files)) {
      if (name !== 'get-me-hired.json') expect(sha(files.find((file) => file.name === name)!.data)).toBe(hash);
    }
    expect(backupFiles({ ...realData(), bank: null }).some((file) => file.name === 'bank.json')).toBe(false);
  });

  it('restores the bank into a fresh browser, after Delete everything (AC-16.3)', async () => {
    const read = await readBackup(backupZip({ ...realData(), bank: sampleBank() }, NOW), inflateRaw);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.incoming.bankProblem).toBeNull();
    const { data, summary } = mergeBackup(emptyData(), read.incoming, false);
    expect(data.bank).toEqual(sampleBank());
    expect(summary.bank).toBe('added');
  });

  it('never picks between two banks: yours is kept unless you say so, and the same bank is "same"', async () => {
    const theirs = { ...sampleBank(), headlines: ['Design engineer'] };
    const read = await readBackup(backupZip({ ...emptyData(), bank: theirs }, NOW), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const mine = { ...emptyData(), bank: sampleBank() };

    const kept = mergeBackup(mine, read.incoming, false);
    expect(kept.data.bank).toEqual(sampleBank());
    expect(kept.summary.bank).toBe('kept');

    const replaced = mergeBackup(mine, read.incoming, false, true);
    expect(replaced.data.bank).toEqual(theirs);
    expect(replaced.summary.bank).toBe('replaced');

    const same = mergeBackup({ ...emptyData(), bank: theirs }, read.incoming, false, true);
    expect(same.summary.bank).toBe('same');
    expect(same.data.bank).toEqual(theirs);
  });

  it.each([
    ['a newer bank.json', JSON.stringify({ version: BANK_VERSION + 1 }), 'newer'],
    ['a damaged bank.json', '{ "version": 1, "roles": ', 'damaged'],
    ['a bank.json that fails its checks', JSON.stringify({ ...JSON.parse(writeBank(sampleBank())), facts: [{ id: 'f_x', parent: 'r_nowhere' }] }), 'damaged'],
  ] as const)('refuses %s alone: the rest of the backup comes in, and your bank stays', async (_label, bankJson, problem) => {
    const files = backupFiles(realData()).map((file) => ({ name: file.name, data: file.data }));
    const read = await readBackup(writeZip([...files, { name: 'bank.json', data: enc.encode(bankJson) }], NOW), inflateRaw);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.incoming.bank).toBeNull();
    expect(read.incoming.bankProblem).toBe(problem);
    const { data, summary } = mergeBackup({ ...emptyData(), bank: sampleBank() }, read.incoming, false, true);
    expect(summary.bank).toBe(problem);
    expect(data.bank).toEqual(sampleBank());
    expect(data.leads.length).toBe(realData().leads.length - 1);
  });

  it('reads a ZIP that holds only bank.json as a backup', async () => {
    const read = await readBackup(writeZip([{ name: 'bank.json', data: enc.encode(writeBank(sampleBank())) }], NOW), inflateRaw);
    expect(read.ok && read.incoming.bank).toEqual(sampleBank());
  });

  it('holds bank.json to the same size limit as every other file', async () => {
    const huge = new Uint8Array(21 * 1024 * 1024).fill(32);
    const read = await readBackup(writeZip([{ name: 'bank.json', data: huge }], NOW), inflateRaw);
    expect(read).toEqual({ ok: false, problem: 'too-big' });
  });
});

describe('a backup whose bank.json holds a non-web address', () => {
  it('is refused alone as damaged, so no screen gets the link, and the leads still come in', async () => {
    const bank = sampleBank();
    bank.facts[1]!.proof = 'javascript:alert(document.domain)';
    const read = await readBackup(backupZip({ ...realData(), bank }, NOW), inflateRaw);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.incoming.bank).toBeNull();
    expect(read.incoming.bankProblem).toBe('damaged');
    const { data } = mergeBackup(emptyData(), read.incoming, false);
    expect(data.bank).toBeNull();
    expect(data.leads.length).toBe(realData().leads.length - 1);
  });
});

describe('the applications in the backup (FR-9.8, AC-16.3, FRD D24)', () => {
  const FOLDER = '2026-11-30-acme-frontend-engineer';
  const row = (change: Partial<ApplicationRow> = {}): ApplicationRow => ({
    ...(Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow),
    created_on: '2026-11-30',
    company: 'Acme',
    role: 'Frontend engineer',
    status: 'draft',
    folder: FOLDER,
    ...change,
  });
  const app = (change: Partial<ApplicationRow> = {}): AppApplication => ({ row: row(change), extraFields: [], needsReview: [] });
  const posting = (text = 'We are hiring a frontend engineer to build our checkout and our design system.'): Posting => ({
    link: '',
    source: 'paste',
    receivedAt: '2026-11-30T09:00:00.000Z',
    text,
  });
  const record = (folder = FOLDER, text?: string): ApplicationRecord => ({ folder, posting: posting(text), writtenAt: 1 });
  const names = (files: { name: string }[]) => files.map((file) => file.name);

  it('writes applications.csv and each post, at format version 2, before get-me-hired.json', () => {
    const files = backupFiles({ ...emptyData(), applications: [app()] }, [record()]);
    expect(names(files)).toEqual(['leads.csv', 'applications.csv', `applications/${FOLDER}/posting.md`, 'get-me-hired.json']);
    expect(dec.decode(files.find((file) => file.name === `applications/${FOLDER}/posting.md`)?.data)).toBe(writePostingMd(posting()));
    expect(extrasOf(files).format_version).toBe(2);
  });

  it('writes a post with no row, and calls that version 2 (FIX 4)', () => {
    const files = backupFiles(emptyData(), [record('2026-11-29-orphan-co-role')]);
    expect(names(files)).toContain('applications/2026-11-29-orphan-co-role/posting.md');
    expect(names(files)).not.toContain('applications.csv');
    expect(extrasOf(files).format_version).toBe(2);
  });

  it('restores every application and its post into a fresh browser (AC-16.3)', async () => {
    const read = await readBackup(backupZip({ ...emptyData(), applications: [app()] }, NOW, [record()]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const merged = mergeBackup(emptyData(), read.incoming, false);
    expect(merged.data.applications).toEqual([app()]);
    expect(merged.records).toEqual({ create: [{ folder: FOLDER, posting: posting() }], replace: [] });
    expect(merged.summary.applications).toMatchObject({ added: 1, refused: 0 });
  });

  it('never uses a folder name the app does not make, and never reads a post outside one', async () => {
    const csv = writeApplicationsCsv([app({ folder: '../escape' }), app(), app({ role: 'Same folder again' })]);
    const zip = writeZip(
      [
        { name: 'applications.csv', data: enc.encode(csv) },
        { name: `applications/${FOLDER}/posting.md`, data: enc.encode(writePostingMd(posting())) },
        { name: 'applications/../posting.md', data: enc.encode(writePostingMd(posting('Outside'))) },
        { name: 'applications/2026-11-30-Bad_Name/posting.md', data: enc.encode(writePostingMd(posting('Bad name'))) },
      ],
      NOW,
    );
    const read = await readBackup(zip, inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    expect(read.incoming.applications.map((entry) => entry.needsReview)).toEqual([['bad-folder'], [], ['shared-folder']]);
    expect(read.incoming.postings.map((entry) => entry.folder)).toEqual([FOLDER]);
    expect(read.incoming.postingsRefused).toBe(2);
    const merged = mergeBackup(emptyData(), read.incoming, false);
    // All three rows come in; only the good folder gets its post.
    expect(merged.data.applications).toHaveLength(3);
    expect(merged.records.create).toEqual([{ folder: FOLDER, posting: posting() }]);
  });

  it('refuses a broken applications.csv alone: the leads come in, and the applications here stay', async () => {
    const files = backupFiles(realData()).map((file) => ({ name: file.name, data: file.data }));
    const read = await readBackup(writeZip([...files, { name: 'applications.csv', data: enc.encode('not,the,header\n') }], NOW), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    expect(read.incoming.applicationsDamaged).toBe(true);
    const merged = mergeBackup({ ...emptyData(), applications: [app()] }, read.incoming, false, false, { records: [record()], replace: false });
    expect(merged.data.applications).toEqual([app()]);
    expect(merged.summary.applications.refused).toBe(1);
    expect(merged.data.leads.length).toBe(realData().leads.length - 1);
  });

  it('keeps yours when the backup differs, unless you choose the backup copy, and calls the same bytes "same"', async () => {
    const theirsZip = backupZip({ ...emptyData(), applications: [app({ status: 'applied', applied_on: '2026-11-30' })] }, NOW, [
      record(FOLDER, 'Their copy of the post, which differs from mine in its words here.'),
    ]);
    const read = await readBackup(theirsZip, inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const mine = { ...emptyData(), applications: [app()] };

    const kept = mergeBackup(mine, read.incoming, false, false, { records: [record()], replace: false });
    expect(kept.data.applications).toEqual([app()]);
    expect(kept.records).toEqual({ create: [], replace: [] });
    expect(kept.summary.applications).toMatchObject({ kept: 1, replaced: 0 });

    const replaced = mergeBackup(mine, read.incoming, false, false, { records: [record()], replace: true });
    expect(replaced.data.applications).toEqual([app({ status: 'applied', applied_on: '2026-11-30' })]);
    expect(replaced.records.replace).toHaveLength(1);
    expect(replaced.summary.applications).toMatchObject({ replaced: 1 });

    const sameRead = await readBackup(backupZip(mine, NOW, [record()]), inflateRaw);
    if (!sameRead.ok) throw new Error('unreadable');
    expect(mergeBackup(mine, sameRead.incoming, false, false, { records: [record()], replace: true }).summary.applications).toMatchObject({ same: 1, replaced: 0, added: 0 });
  });

  it('brings in a post with no row as an orphan, and never drops one held here', async () => {
    const read = await readBackup(backupZip(emptyData(), NOW, [record('2026-11-29-orphan-co-role')]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const merged = mergeBackup({ ...emptyData(), applications: [app()] }, read.incoming, false, false, { records: [record()], replace: false });
    expect(merged.records.create).toEqual([{ folder: '2026-11-29-orphan-co-role', posting: posting() }]);
    expect(merged.summary.applications.orphans).toBe(1);
    expect(merged.data.applications).toEqual([app()]);
  });
});

describe('a backup that names one post twice (FIX 2)', () => {
  const FOLDER = '2026-11-30-acme-frontend-engineer';
  const post = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });

  it('reads the first post for a folder, counts the second as refused, and the save lands', async () => {
    const zip = writeZip(
      [
        { name: `applications/${FOLDER}/posting.md`, data: enc.encode(writePostingMd(post('First copy of the post.'))) },
        { name: `applications/${FOLDER}/posting.md`, data: enc.encode(writePostingMd(post('Second copy of the post.'))) },
      ],
      NOW,
    );
    const read = await readBackup(zip, inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    expect(read.incoming.postings).toEqual([{ folder: FOLDER, posting: post('First copy of the post.') }]);
    expect(read.incoming.postingsRefused).toBe(1);
    const merged = mergeBackup(emptyData(), read.incoming, false);
    expect(merged.records.create).toEqual([{ folder: FOLDER, posting: post('First copy of the post.') }]);
    expect(merged.summary.applications).toMatchObject({ orphans: 1, refused: 1 });

    const idb = fakeIndexedDb({ data: { ...emptyData(), revision: 1 } });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    await expect(saveData(merged.data, 1, merged.records)).resolves.toBe(2);
    expect(idb.records.get(`application/${FOLDER}`)).toMatchObject({ posting: { text: 'First copy of the post.' } });
    vi.unstubAllGlobals();
  });
});

describe('briefs in the backup (FR-9.8, FRD D24)', () => {
  const FOLDER = '2026-11-30-acme-frontend-engineer';
  const blank = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow;
  const app: AppApplication = { row: { ...blank, created_on: '2026-11-30', company: 'Acme', role: 'Frontend engineer', status: 'draft', folder: FOLDER }, extraFields: [], needsReview: [] };
  const post = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });
  const POST = post('We need 3+ years of React and strong TypeScript. Must overlap 4 hours with Pacific Time.');
  const clean: Brief = {
    requirements: [{ id: 'q1', kind: 'must', label: '3+ years of React', quote: '3+ years of React', skills: ['React'] }],
    knockouts: [{ kind: 'hours', quote: 'Must overlap 4 hours with Pacific Time.' }],
  };
  const withReact = { ...emptyData(), bank: { ...sampleBank(), skills: [{ name: 'React', aliases: [], group: 'framework' as const, factIds: [] }], facts: [], summaries: [] } };
  const zipOf = (files: { name: string; text: string }[]) => writeZip(files.map(({ name, text }) => ({ name, data: enc.encode(text) })), NOW);

  it('round-trips a clean brief byte for byte', async () => {
    const read = await readBackup(backupZip({ ...emptyData(), applications: [app] }, NOW, [{ folder: FOLDER, posting: POST, brief: clean, writtenAt: 1 }]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const merged = mergeBackup(withReact, read.incoming, false);
    expect(writeBrief(merged.records.create?.[0]?.brief ?? { requirements: [], knockouts: [] })).toBe(writeBrief(clean));
    expect(merged.summary.applications.marked).toBe(0);
  });

  it('never trusts a brief as written: a quote the post lacks is marked, skills are the bank\'s, an untrue label is replaced, and the summary counts it (FIX 2)', async () => {
    const forged: Brief = {
      requirements: [
        { id: 'q1', kind: 'must', label: '10+ years of React', quote: '3+ years of React', skills: ['React', 'Cobol'] },
        { id: 'q2', kind: 'must', label: 'Rust', quote: '5 years of Rust', skills: ['Rust'] },
      ],
      knockouts: [],
    };
    const read = await readBackup(zipOf([
      { name: `applications/${FOLDER}/posting.md`, text: writePostingMd(POST) },
      { name: `applications/${FOLDER}/brief.json`, text: writeBrief(forged) },
    ]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const merged = mergeBackup(withReact, read.incoming, false);
    const brief = merged.records.create?.[0]?.brief;
    expect(brief?.requirements[0]).toEqual({ id: 'q1', kind: 'must', label: '3+ years of React', quote: '3+ years of React', skills: ['React'] });
    expect(brief?.requirements[1]).toMatchObject({ quote: '5 years of Rust', skills: [], needsReview: true });
    expect(merged.summary.applications.marked).toBe(1);
  });

  it('calls a backup with no brief.json "same", and keeps the brief held here (FIX 3)', async () => {
    const read = await readBackup(backupZip({ ...emptyData(), applications: [app] }, NOW, [{ folder: FOLDER, posting: POST, writtenAt: 1 }]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const held = [{ folder: FOLDER, posting: POST, brief: clean, writtenAt: 3 }];
    const merged = mergeBackup({ ...withReact, applications: [app] }, read.incoming, false, false, { records: held, replace: true });
    expect(merged.summary.applications).toMatchObject({ same: 1, replaced: 0, kept: 0 });
    expect(merged.records).toEqual({ create: [], replace: [] });
  });

  it('on a replace with a new post and no brief.json, keeps the held brief and checks it against the new post (FIX 3)', async () => {
    const newPost = post('We need 3+ years of React. Fully remote.');
    const read = await readBackup(backupZip({ ...emptyData(), applications: [app] }, NOW, [{ folder: FOLDER, posting: newPost, writtenAt: 1 }]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const held = [{ folder: FOLDER, posting: POST, brief: clean, writtenAt: 3 }];
    const merged = mergeBackup({ ...withReact, applications: [app] }, read.incoming, false, false, { records: held, replace: true });
    const record = merged.records.replace?.[0];
    expect(record?.posting).toEqual(newPost);
    expect(record?.brief?.requirements[0]?.needsReview).toBeUndefined();
    expect(record?.brief?.knockouts[0]).toMatchObject({ quote: 'Must overlap 4 hours with Pacific Time.', needsReview: true });
    expect(merged.summary.applications.marked).toBe(1);
  });

  it('refuses a brief with no post anywhere, and a newer brief.json, each alone', async () => {
    const read = await readBackup(zipOf([
      { name: `applications/${FOLDER}/brief.json`, text: writeBrief(clean) },
      { name: 'applications/2026-11-29-other-co-role/posting.md', text: writePostingMd(POST) },
      { name: 'applications/2026-11-29-other-co-role/brief.json', text: JSON.stringify({ version: 99 }) },
    ]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    expect(read.incoming.briefsRefused).toBe(1);
    const merged = mergeBackup(withReact, read.incoming, false);
    expect(merged.records.create?.map((record) => [record.folder, record.brief])).toEqual([['2026-11-29-other-co-role', undefined]]);
    expect(merged.summary.applications.refused).toBe(2);
  });
});

describe('evidence in a backup (FRD D24)', () => {
  const FOLDER = '2026-11-30-acme-frontend-engineer';
  const POST: Posting = { link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text: 'We need 3+ years of React.' };
  const req = { id: 'q1', kind: 'must' as const, label: '3+ years of React', quote: '3+ years of React', skills: [] };
  const bankWith = (ids: string[]) => ({ ...emptyData(), bank: { ...sampleBank(), facts: ids.map((id, order) => ({ id, parent: sampleBank().roles[0]!.id, text: `Fact ${id}.`, skills: [], numbers: [], from: { kind: 'self' as const, ref: '' }, flags: {}, order })), summaries: [], skills: [] } });

  it('keeps the strengths of your own backup when every link still resolves', async () => {
    const brief: Brief = { requirements: [req], knockouts: [], evidence: [{ requirementId: 'q1', factIds: ['f_a'], strength: 'backed' }] };
    const read = await readBackup(backupZip(bankWith(['f_a']), NOW, [{ folder: FOLDER, posting: POST, brief, writtenAt: 1 }]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const merged = mergeBackup(emptyData(), read.incoming, false);
    expect(merged.records.create?.[0]?.brief?.evidence).toEqual(brief.evidence);
    expect(merged.summary.applications.reset).toBe(0);
  });

  it('drops a forged link to a fact the bank lacks, and the strength comes in undecided, counted', async () => {
    const brief: Brief = { requirements: [req], knockouts: [], evidence: [{ requirementId: 'q1', factIds: ['f_999'], strength: 'backed' }] };
    const read = await readBackup(backupZip(bankWith(['f_a']), NOW, [{ folder: FOLDER, posting: POST, brief, writtenAt: 1 }]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const merged = mergeBackup(emptyData(), read.incoming, false);
    expect(merged.records.create?.[0]?.brief?.evidence).toEqual([{ requirementId: 'q1', factIds: [], strength: null }]);
    expect(merged.summary.applications.reset).toBe(1);
  });
});

describe('evidence across a bank from somewhere else (FRD D24, PR 8)', () => {
  const FOLDER = '2026-11-30-acme-frontend-engineer';
  const HELD = '2026-11-29-tidewater-engineer';
  const POST: Posting = { link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text: 'We need 3+ years of React.' };
  const req = { id: 'q1', kind: 'must' as const, label: '3+ years of React', quote: '3+ years of React', skills: [] };
  const backed = (id: string): Brief => ({ requirements: [req], knockouts: [], evidence: [{ requirementId: 'q1', factIds: [id], strength: 'backed' }] });
  const UNDECIDED = [{ requirementId: 'q1', factIds: [], strength: null }];
  const bankOf = (facts: [string, string][]) => ({
    ...sampleBank(),
    facts: facts.map(([id, text], order) => ({ id, parent: sampleBank().roles[0]!.id, text, skills: [], numbers: [], from: { kind: 'self' as const, ref: '' }, flags: {}, order })),
    summaries: [],
    skills: [],
  });
  const OLD = bankOf([['f_x', 'Rebuilt the checkout in React.']]);
  const NEW = bankOf([['f_x', 'Wrote the onboarding guide.']]);
  const held = (folder: string, brief?: Brief): ApplicationRecord => ({ folder, posting: POST, ...(brief ? { brief } : {}), writtenAt: 1 });
  const zipWith = async (bank: ReturnType<typeof bankOf> | null, brief: Brief) => {
    const read = await readBackup(backupZip({ ...emptyData(), bank }, NOW, [{ folder: FOLDER, posting: POST, brief, writtenAt: 1 }]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    return read.incoming;
  };

  it('a brief taken from an older backup, the bank kept: a link to an id another fact took here is dropped, counted', async () => {
    const incoming = await zipWith(OLD, backed('f_x'));
    const merged = mergeBackup({ ...emptyData(), bank: NEW }, incoming, false, false, { records: [held(FOLDER)], replace: true });
    expect(merged.summary.bank).toBe('kept');
    expect(merged.records.replace?.[0]?.brief?.evidence).toEqual(UNDECIDED);
    expect(merged.summary.applications.reset).toBe(1);
  });

  it('the same backup with its bank taken too: the link is kept', async () => {
    const incoming = await zipWith(OLD, backed('f_x'));
    const merged = mergeBackup({ ...emptyData(), bank: NEW }, incoming, false, true, { records: [held(FOLDER)], replace: true });
    expect(merged.summary.bank).toBe('replaced');
    expect(merged.records.replace?.[0]?.brief?.evidence).toEqual(backed('f_x').evidence);
    expect(merged.summary.applications.reset).toBe(0);
  });

  it('a brief.json with no bank.json beside it: nothing vouches for its ids, so its links are dropped', async () => {
    const incoming = await zipWith(null, backed('f_x'));
    const merged = mergeBackup({ ...emptyData(), bank: OLD }, incoming, false);
    expect(merged.records.create?.[0]?.brief?.evidence).toEqual(UNDECIDED);
    expect(merged.summary.applications.reset).toBe(1);
  });

  it('your own export restored after Delete everything keeps every strength', async () => {
    const incoming = await zipWith(OLD, backed('f_x'));
    const merged = mergeBackup(emptyData(), incoming, false);
    expect(merged.summary.bank).toBe('added');
    expect(merged.records.create?.[0]?.brief?.evidence).toEqual(backed('f_x').evidence);
    expect(merged.summary.applications.reset).toBe(0);
  });

  it('a bank replaced whole reads the records held here across it, and leaves the ones taken from the backup', async () => {
    const incoming = await zipWith(NEW, backed('f_x'));
    const mine = held(HELD, backed('f_x'));
    const same = held('2026-11-28-same-words', backed('f_y'));
    const current = { ...emptyData(), bank: bankOf([['f_x', 'Rebuilt the checkout in React.'], ['f_y', 'Wrote the onboarding guide.']]) };
    const theirsBank = bankOf([['f_x', 'Wrote the onboarding guide.'], ['f_y', 'Wrote the onboarding guide.']]);
    const merged = mergeBackup(current, { ...incoming, bank: theirsBank }, false, true, { records: [mine, same], replace: false });
    const each = merged.records.each!;
    expect(each(mine)).toEqual({ brief: { ...mine.brief!, evidence: UNDECIDED } });
    expect(each(same)).toBeNull();
    const taken = merged.records.create?.[0];
    expect(taken?.folder).toBe(FOLDER);
    expect(each({ ...taken!, writtenAt: 1 } as ApplicationRecord)).toBeNull();
    expect(merged.summary.applications.reset).toBe(1);
  });

  it("a record replaced with this browser's own brief is read across the new bank", async () => {
    // The backup has another post for the folder and no brief: the brief held here is kept, under the backup's bank.
    const read = await readBackup(backupZip({ ...emptyData(), bank: NEW }, NOW, [{ folder: FOLDER, posting: { ...POST, text: 'We need 3+ years of React. Remote.' }, writtenAt: 1 }]), inflateRaw);
    if (!read.ok) throw new Error('unreadable');
    const merged = mergeBackup({ ...emptyData(), bank: OLD }, read.incoming, false, true, { records: [held(FOLDER, backed('f_x'))], replace: true });
    expect(merged.records.replace?.[0]?.brief?.evidence).toEqual(UNDECIDED);
    expect(merged.summary.applications.reset).toBe(1);
  });

  it('a bank added where there was none drops every held link: they could only dangle', async () => {
    const incoming = await zipWith(OLD, backed('f_x'));
    const merged = mergeBackup(emptyData(), incoming, false, false, { records: [held(HELD, backed('f_x'))], replace: false });
    expect(merged.records.each!(held(HELD, backed('f_x')))).toEqual({ brief: { ...backed('f_x'), evidence: UNDECIDED } });
  });

  it('a bank kept carries no change to the records held here', async () => {
    const incoming = await zipWith(OLD, backed('f_x'));
    const merged = mergeBackup({ ...emptyData(), bank: NEW }, incoming, false, false, { records: [held(HELD, backed('f_x'))], replace: false });
    expect(merged.records.each).toBeUndefined();
  });

  it('in IndexedDB, the save repairs the held record and never rewrites the one taken from the backup', async () => {
    const incoming = await zipWith(NEW, backed('f_x'));
    const mine = held(HELD, backed('f_x'));
    const idb = fakeIndexedDb({ data: { ...emptyData(), bank: OLD, formatVersion: 2, revision: 1 }, [`application/${HELD}`]: mine });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    try {
      const merged = mergeBackup({ ...emptyData(), bank: OLD }, incoming, false, true, { records: [mine], replace: false });
      await saveData(merged.data, 1, merged.records);
      expect(idb.records.get(`application/${HELD}`)).toEqual({ ...mine, brief: { ...mine.brief!, evidence: UNDECIDED }, writtenAt: 2 });
      expect(idb.records.get(`application/${FOLDER}`)).toMatchObject({ brief: { evidence: backed('f_x').evidence }, writtenAt: 1 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('in memory, the same', async () => {
    const incoming = await zipWith(NEW, backed('f_x'));
    const mine = held(HELD, backed('f_x'));
    const records = new Map([[HELD, mine]]);
    const merged = mergeBackup({ ...emptyData(), bank: OLD }, incoming, false, true, { records: [mine], replace: false });
    expect(applyInMemory(records, merged.records)).toBe(true);
    expect(records.get(HELD)).toEqual({ ...mine, brief: { ...mine.brief!, evidence: UNDECIDED }, writtenAt: 2 });
    expect(records.get(FOLDER)).toMatchObject({ brief: { evidence: backed('f_x').evidence }, writtenAt: 1 });
  });
});
