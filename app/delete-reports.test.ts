// Deleting the saved reports that still mention a deleted person (FR-9.5, FRD D24).
// Invented companies, people and addresses throughout.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeIndexedDb } from '@/fixtures/idb';
import { memFolder } from '@/fixtures/mem-folder';
import type { HuntStep } from '@/core/hunt';
import type { Lead, Person } from '@/core/lead';
import { writeLeadsCsv } from '@/core/leads-csv';
import { DEFAULT_CADENCE } from '@/core/lifecycle';
import { backupFiles, mergeBackup, readBackupFiles } from './backup';
import { emptyData, formatVersionFor, type AppData, type RunRecord } from './data';
import { deletePerson, deleteShownReports, longerLeft, personToFind, reportsNaming, reportsStillNaming, type ShownReport } from './erase';
import { readFolder } from './folder';
import { planFolderWrite, writeFolder } from './folder-write';
import { addFound } from './found';
import { applyRetention } from './retention';
import { writeRunReport } from './run-report';
import { loadData, saveData } from './storage';

const enc = (text: string) => new TextEncoder().encode(text);
const dec = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : undefined);

function person(name: string, email: string): Person {
  return { name, role: 'Founder', contacts: [{ method: 'email', value: email, label: 'published', evidence: 'https://news.ycombinator.com/item?id=1' }], emailedOn: [], followupsSent: [] };
}

function lead(company: string, id: number, people: Person[]): Lead {
  const url = `https://news.ycombinator.com/item?id=${id}`;
  return {
    key: `${url}|${company.toLowerCase()}`,
    foundOn: '2026-11-15',
    type: 'post',
    company,
    companyUrl: '',
    about: 'Builds tide charts.',
    role: 'Frontend Engineer',
    fit: 'They want React.',
    postedAt: '2026-11-14T15:00:00.000Z',
    postedAtApprox: false,
    likes: 'n/a',
    round: '',
    location: 'Remote',
    people,
    hooks: [],
    sources: [{ kind: 'community', url, seen: '2026-11-15' }],
    signals: [],
    tier: 'A',
    status: 'new',
    statusHistory: [{ status: 'new', at: '2026-11-15T09:00:00.000Z' }],
    snoozeUntil: null,
    attention: null,
    notes: '',
    sample: false,
  };
}

const ANA = person('Ana Okoro', 'ana@okoro.example');
const JOANA = person('Joana Reis', 'joana@okoro.example');
const OKORO = lead('Okoro Labs', 1, [ANA, JOANA]);
const STEPS: HuntStep[] = [{ id: 'community', state: 'done', count: 1 }];

// Written by the app: the scrub takes Ana out of every line it made, so it is not listed.
const APP_REPORT = writeRunReport({ date: '2026-11-15', status: 'completed', sample: false, provider: 'gemini', kept: [OKORO], dropped: [], steps: STEPS, failedSources: [], unread: 0, usage: null, leads: [OKORO], cadence: DEFAULT_CADENCE });
// Written by the skill in its own shape: the scrub takes the address out and leaves the name, so it is listed.
const SKILL = '# Hunt: 2026-11-16\n\n- Okoro Labs: write to Ana Okoro (ana@okoro.example), founder.\n';
const SKILL_TOO = '# Hunt: 2026-11-16, later\n\n- Asked Ana Okoro again. Also joana@okoro.example.\n';

const run = (at: string, reportName: string, report: string, extra: Partial<RunRecord> = {}): RunRecord => ({
  at,
  date: at.slice(0, 10),
  status: 'completed',
  kept: 1,
  dropped: [],
  sample: false,
  report,
  reportName,
  ...extra,
});

// Two reports the skill wrote on one day come in as loose runs with the same `at` (backup.ts).
const LOOSE = '2026-11-16T00:00:00.000Z';
function data(runs: RunRecord[] = [run('2026-11-15T10:00:00.000Z', '2026-11-15.md', APP_REPORT), run(LOOSE, '2026-11-16.md', SKILL), run(LOOSE, '2026-11-16-2.md', SKILL_TOO)]): AppData {
  return { ...emptyData(), leads: [OKORO], runs };
}

/** The delete with the shown reports ticked, as the action applies it. */
function deleteWith(before: AppData, shown: readonly ShownReport[]) {
  const find = personToFind(before, OKORO.key, 0, 'Ana Okoro')!;
  const after = deletePerson(before, OKORO.key, 0, 'Ana Okoro')!;
  return { find, after, ...deleteShownReports(before, after, find, shown) };
}

describe('which saved reports still mention them after the delete', () => {
  it('lists the skill\'s reports by run and file name, with their stored text, and not the app\'s own', () => {
    const shown = reportsStillNaming(data(), OKORO.key, 0, 'Ana Okoro');
    expect(shown).toEqual([
      { at: LOOSE, reportName: '2026-11-16.md', date: '2026-11-16', text: SKILL },
      { at: LOOSE, reportName: '2026-11-16-2.md', date: '2026-11-16', text: SKILL_TOO },
    ]);
  });

  it('lists nothing for a person who isn\'t at that place, and never a sample run', () => {
    expect(reportsStillNaming(data(), OKORO.key, 0, 'Joana Reis')).toEqual([]);
    expect(reportsStillNaming(data([run(LOOSE, '2026-11-16.md', SKILL, { sample: true })]), OKORO.key, 0, 'Ana Okoro')).toEqual([]);
  });

  it('never lists a report that holds only a longer address that contains theirs', () => {
    expect(reportsStillNaming(data([run(LOOSE, '2026-11-16.md', '- Asked joana@okoro.example and jo.ana@okoro.example.\n')]), OKORO.key, 0, 'Ana Okoro')).toEqual([]);
  });

  it('matches only their addresses when the name is the company\'s, encoded ones included', () => {
    const company = { ...lead('Okoro Labs', 2, [person('okoro', 'okoro@okoro.example')]) };
    const runs = [run(LOOSE, '2026-11-16.md', '- okoro wrote the post.\n'), run(LOOSE, '2026-11-16-2.md', '- okoro: mailto:okoro%40okoro.example\n')];
    const shown = reportsStillNaming({ ...emptyData(), leads: [company], runs }, company.key, 0, 'okoro');
    expect(shown.map((report) => report.reportName)).toEqual(['2026-11-16-2.md']);
  });
});

describe('deleting the reports the user ticked', () => {
  it('deletes a ticked report whose lines this delete changed: the text shown is the stored one, before the scrub', () => {
    const shown = reportsStillNaming(data(), OKORO.key, 0, 'Ana Okoro');
    const { data: out, deleted, find } = deleteWith(data(), shown);
    expect(deleted).toBe(2);
    expect(out.runs[1]).toEqual({ at: LOOSE, date: '2026-11-16', status: 'completed', kept: 1, dropped: [], sample: false, reportName: '2026-11-16.md', reportDeleted: true });
    expect(out.runs[2]).toMatchObject({ reportName: '2026-11-16-2.md', reportDeleted: true });
    expect(out.runs[2]).not.toHaveProperty('report');
    // The app's own report keeps its scrubbed text.
    expect(out.runs[0]?.report).toBeDefined();
    expect(reportsNaming(out, find)).toEqual([]);
  });

  it('tells two reports of one day apart by file name: only the one shown goes (R1)', () => {
    const [first] = reportsStillNaming(data(), OKORO.key, 0, 'Ana Okoro');
    const { data: out, deleted, find } = deleteWith(data(), [first!]);
    expect(deleted).toBe(1);
    expect(out.runs[1]).toMatchObject({ reportName: '2026-11-16.md', reportDeleted: true });
    expect(out.runs[2]?.report).toBe(deletePerson(data(), OKORO.key, 0, 'Ana Okoro')!.runs[2]?.report);
    expect(out.runs[2]?.reportDeleted).toBeUndefined();
    expect(reportsNaming(out, find)).toEqual([{ date: '2026-11-16', reportName: '2026-11-16-2.md' }]);
  });

  it('keeps a report whose text changed after it was shown, and one that was never shown (R2)', () => {
    const shown = reportsStillNaming(data(), OKORO.key, 0, 'Ana Okoro');
    const changed = data([run('2026-11-15T10:00:00.000Z', '2026-11-15.md', APP_REPORT), run(LOOSE, '2026-11-16.md', `${SKILL}- Edited in another tab.\n`), run(LOOSE, '2026-11-16-2.md', SKILL_TOO)]);
    const { data: out, deleted, find } = deleteWith(changed, shown);
    expect(deleted).toBe(1);
    expect(out.runs[1]?.reportDeleted).toBeUndefined();
    expect(reportsNaming(out, find)).toEqual([{ date: '2026-11-16', reportName: '2026-11-16.md' }]);
    // A report that newly mentions them is never deleted: it wasn't on the list.
    const newer = data([...changed.runs, run('2026-11-17T10:00:00.000Z', '2026-11-17.md', '- Ana Okoro again.\n')]);
    expect(deleteWith(newer, shown).data.runs[3]?.report).toBe('- Ana Okoro again.\n');
  });

  it('changes nothing with nothing ticked', () => {
    const { after, data: out, deleted } = deleteWith(data(), []);
    expect(deleted).toBe(0);
    expect(out).toBe(after);
  });

  it('counts the longer addresses left after the reports are deleted, so a deleted one adds none (R3)', () => {
    const addresses = ['ana@okoro.example'];
    const shown = reportsStillNaming(data(), OKORO.key, 0, 'Ana Okoro');
    const { after, data: out } = deleteWith(data(), shown);
    expect(longerLeft(after, OKORO.key, addresses)).toContain('joana@okoro.example');
    // joana@ is still in the app's own report, in Joana's contact line; never in a deleted one.
    expect(out.runs.filter((entry) => entry.reportDeleted).some((entry) => entry.report?.includes('joana@'))).toBe(false);
    const withoutApp = deleteWith(data([run(LOOSE, '2026-11-16.md', SKILL), run(LOOSE, '2026-11-16-2.md', SKILL_TOO)]), reportsStillNaming(data([run(LOOSE, '2026-11-16.md', SKILL), run(LOOSE, '2026-11-16-2.md', SKILL_TOO)]), OKORO.key, 0, 'Ana Okoro'));
    expect(longerLeft(withoutApp.after, OKORO.key, addresses)).toEqual(['joana@okoro.example']);
    expect(longerLeft(withoutApp.data, OKORO.key, addresses)).toEqual([]);
  });
});

const TOMBSTONE = run('2026-11-15T10:00:00.000Z', '2026-11-15.md', '', { reportDeleted: true });
delete (TOMBSTONE as { report?: string }).report;

describe('a deleted report stays deleted (R4)', () => {
  it('is left exactly as it is by retention', () => {
    const before = { ...emptyData(), runs: [TOMBSTONE] };
    const after = applyRetention(before, '2027-11-15', 180);
    expect(after.runs[0]).toBe(TOMBSTONE);
  });

  it('keeps its name taken: a hunt that day and a folder save both pick the next one', () => {
    const now = new Date(2026, 10, 15, 12, 0, 0);
    const found = addFound({ ...emptyData(), runs: [TOMBSTONE] }, { status: 'completed', leads: [], dropped: [], steps: STEPS }, now, false, 'gemini');
    expect(found.runs.at(-1)?.reportName).toBe('2026-11-15-2.md');
    // The folder's copy is gone, and a report that asks for the tombstone's name gets the next free one.
    const plan = planFolderWrite([], { ...emptyData(), runs: [TOMBSTONE, run('2026-11-15T11:00:00.000Z', '2026-11-15.md', '# New\n')] });
    expect(plan.writes.map((file) => file.name).filter((name) => name.startsWith('runs/'))).toEqual(['runs/2026-11-15-2.md']);
  });

  it('is written with its name, the mark and no file; the export keeps its version', () => {
    const files = backupFiles({ ...emptyData(), runs: [TOMBSTONE] });
    const json = JSON.parse(dec(files.find((file) => file.name === 'get-me-hired.json')?.data) ?? '{}');
    expect(json.format_version).toBe(1);
    expect(json.runs[0]).toMatchObject({ report_name: '2026-11-15.md', report_deleted: true });
    expect(files.some((file) => file.name.startsWith('runs/'))).toBe(false);
  });

  it('is read back as deleted even with the file there, and wins over report_expired', () => {
    const files = backupFiles({ ...emptyData(), runs: [TOMBSTONE] });
    const json = JSON.parse(dec(files.find((file) => file.name === 'get-me-hired.json')?.data) ?? '{}');
    json.runs[0].report_expired = true;
    const read = readBackupFiles([...files.filter((file) => file.name !== 'get-me-hired.json'), { name: 'get-me-hired.json', data: enc(JSON.stringify(json)) }, { name: 'runs/2026-11-15.md', data: enc(SKILL) }]);
    if (!read.ok) throw new Error(read.problem);
    // One run, the deleted one: the file is named by it, so it never comes in as a loose report.
    expect(read.incoming.runs).toHaveLength(1);
    expect(read.incoming.runs[0]).toMatchObject({ ...TOMBSTONE });
    expect(read.incoming.runs[0]).not.toHaveProperty('report');
    expect(read.incoming.runs[0]).not.toHaveProperty('reportExpired');
  });

  it('reads a mark with no usable name as a plain run with no report', () => {
    const json = { format_version: 1, runs: [{ at: TOMBSTONE.at, date: TOMBSTONE.date, status: 'completed', kept: 1, dropped: [], provider: null, problem: null, report_name: '../x.md', report_deleted: true }] };
    const read = readBackupFiles([{ name: 'get-me-hired.json', data: enc(JSON.stringify(json)) }]);
    if (!read.ok) throw new Error(read.problem);
    expect(read.incoming.runs[0]).not.toHaveProperty('reportName');
    expect(read.incoming.runs[0]).not.toHaveProperty('report');
    expect(read.incoming.runs[0]?.reportDeleted).toBeUndefined();
  });

  it('is never undone by an import, and an incoming mark never deletes a report here (stated both ways)', () => {
    const withReport = run(TOMBSTONE.at, '2026-11-15.md', SKILL);
    const toIncoming = (runs: RunRecord[]) => {
      const read = readBackupFiles(backupFiles({ ...emptyData(), runs }));
      if (!read.ok) throw new Error(read.problem);
      return read.incoming;
    };
    expect(mergeBackup({ ...emptyData(), runs: [TOMBSTONE] }, toIncoming([withReport]), false).data.runs).toEqual([TOMBSTONE]);
    expect(toIncoming([TOMBSTONE]).runs[0]).toMatchObject({ reportDeleted: true });
    expect(mergeBackup({ ...emptyData(), runs: [withReport] }, toIncoming([TOMBSTONE]), false).data.runs).toEqual([withReport]);
  });
});

describe('the stored format', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is 4 only with a deleted report, and stamped so in IndexedDB', async () => {
    expect(formatVersionFor({ bank: null, applications: [], runs: [TOMBSTONE] })).toBe(4);
    expect(formatVersionFor({ bank: null, applications: [], runs: [run(LOOSE, '2026-11-16.md', SKILL)] })).toBe(1);
    const idb = fakeIndexedDb({});
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    await saveData({ ...emptyData(), runs: [TOMBSTONE] }, 0);
    const loaded = await loadData();
    expect(loaded?.formatVersion).toBe(4);
    expect(loaded?.runs).toEqual([TOMBSTONE]);
  });
});

describe('a linked folder that holds the skill\'s report', () => {
  it('keeps the report deleted through Save and Read, and never changes the folder\'s file', async () => {
    // A skill folder: an empty leads.csv and one report with no JSON entry naming it.
    const { folder, files } = memFolder(new Map([['leads.csv', enc(writeLeadsCsv([]))], ['runs/2026-11-16.md', enc(SKILL)]]));
    const first = await readFolder(folder);
    if (!first.ok) throw new Error(first.problem);
    const here = mergeBackup({ ...emptyData(), leads: [OKORO] }, first.incoming, false).data;
    expect(here.runs).toHaveLength(1);
    const { data: deleted } = deleteWith(here, reportsStillNaming(here, OKORO.key, 0, 'Ana Okoro'));
    expect(deleted.runs[0]).toMatchObject({ reportName: '2026-11-16.md', reportDeleted: true });

    const saved = await writeFolder(folder, deleted, '2026-11-30');
    if (!saved.ok) throw new Error(saved.problem);
    expect(dec(files.get('runs/2026-11-16.md'))).toBe(SKILL);
    expect(JSON.parse(dec(files.get('get-me-hired.json')) ?? '{}').runs[0]).toMatchObject({ report_name: '2026-11-16.md', report_deleted: true });

    const again = await readFolder(folder);
    if (!again.ok) throw new Error(again.problem);
    const merged = mergeBackup(deleted, again.incoming, false).data;
    expect(merged.runs).toEqual(deleted.runs);
    expect(merged.runs.some((entry) => entry.report !== undefined)).toBe(false);
    // Another browser that never had the run reads the mark too, and isn't told a report was added.
    const fresh = mergeBackup(emptyData(), again.incoming, false);
    expect(fresh.data.runs[0]).toMatchObject({ reportName: '2026-11-16.md', reportDeleted: true });
    expect(fresh.summary.runsAdded).toBe(0);
  });
});
