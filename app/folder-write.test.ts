import { createHash } from 'node:crypto';
import { sampleBank } from '@/fixtures/bank';
import { APPLICATIONS_CSV_HEADER, parseApplicationsCsv, writeApplicationsCsv, type ApplicationRow } from '@/core/applications';
import { idHash, writeBank } from '@/core/bank';
import { addProject, editFact, removeEntry } from '@/core/bank-edit';
import { readPostingMd, writePostingMd, type Posting } from '@/core/posting';
import { quoteInPost, readBrief, writeBrief, type Brief } from '@/core/brief';
import { mergeBackup } from './backup';
import { readFolder } from './folder';
import { baseAfterRead, rowText } from './folder-sync';
import { emptyBase, type ApplicationRecord, type FolderBase } from './storage';
import { describe, expect, it } from 'vitest';
import { writeCsv } from '@/core/csv';
import { rowToLead } from '@/core/lead-row';
import { LEADS_CSV_HEADER, parseLeadsCsv } from '@/core/leads-csv';
import { emptyProfile, writeProfileMd } from '@/core/profile';
import { buildSampleFinds } from '@/core/sample-leads';
import { parseCsv } from '@/core/csv';
import { backupFiles } from './backup';
import { emptyData, FORMAT_VERSION, type AppApplication, type AppData, type RunRecord } from './data';
import { BACKUP_FOLDER, planFolderWrite, pruneBackups, writeFolder, type WritableFolder } from './folder-write';

const NOW = new Date('2026-11-15T12:00:00Z');
const DAY = '2026-11-15';
const enc = (text: string) => new TextEncoder().encode(text);
const dec = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : undefined);

/**
 * An in-memory folder that can be written. Every change is logged in order,
 * and a write can be made to fail when its new copy is closed.
 */
function memFolder(files: Map<string, Uint8Array>, options: { failOn?: string; caseless?: boolean } = {}) {
  const log: string[] = [];
  const dirs = new Set<string>();
  // With `caseless`, names are matched the way a disk that ignores case matches them.
  const resolve = (path: string) => {
    if (!options.caseless) return path;
    const lower = path.toLowerCase();
    for (const key of [...files.keys(), ...dirs]) {
      const parts = key.split('/');
      for (let at = parts.length; at > 0; at--) {
        const prefix = parts.slice(0, at).join('/');
        if (prefix.toLowerCase() === lower) return prefix;
      }
    }
    return path;
  };
  const isDir = (path: string) => dirs.has(path) || [...files.keys()].some((name) => name.startsWith(`${path}/`));
  const make = (prefix: string, name: string): WritableFolder => ({
    name,
    async getFileHandle(child, opts) {
      const path = resolve(`${prefix}${child}`);
      if (isDir(path)) throw new DOMException('a folder', 'TypeMismatchError');
      if (!files.has(path)) {
        if (!opts?.create) throw new DOMException('missing', 'NotFoundError');
        files.set(path, new Uint8Array());
        log.push(`create ${path}`);
      }
      return {
        getFile: async () => {
          const data = files.get(path) ?? new Uint8Array();
          return { size: data.length, arrayBuffer: async () => data.slice().buffer };
        },
        createWritable: async () => {
          let next: Uint8Array = new Uint8Array();
          return {
            write: async (data: Uint8Array) => {
              next = data;
            },
            close: async () => {
              if (options.failOn === path) throw new Error('disk full');
              files.set(path, next);
              log.push(`write ${path}`);
            },
            abort: async () => {
              log.push(`abort ${path}`);
            },
          };
        },
      };
    },
    async getDirectoryHandle(child, opts) {
      const path = resolve(`${prefix}${child}`);
      if (!isDir(path)) {
        if (!opts?.create) throw new DOMException('missing', 'NotFoundError');
        dirs.add(path);
      }
      return make(`${path}/`, child);
    },
    async removeEntry(child, opts) {
      const path = `${prefix}${child}`;
      if (isDir(path)) {
        // Like the real API: a folder goes only when asked to go with everything in it.
        if (!opts?.recursive) throw new DOMException('not empty', 'InvalidModificationError');
        for (const name of [...files.keys()]) if (name.startsWith(`${path}/`)) files.delete(name);
        for (const dir of [...dirs]) if (dir === path || dir.startsWith(`${path}/`)) dirs.delete(dir);
        log.push(`remove ${path}/`);
        return;
      }
      files.delete(path);
      log.push(`remove ${path}`);
    },
    async *values() {
      const seen = new Map<string, 'file' | 'directory'>();
      for (const path of [...files.keys(), ...dirs]) {
        if (!path.startsWith(prefix)) continue;
        const [first, ...rest] = path.slice(prefix.length).split('/');
        if (first) seen.set(first, rest.length > 0 || dirs.has(`${prefix}${first}`) ? 'directory' : 'file');
      }
      for (const [child, kind] of seen) yield { kind, name: child };
    },
  });
  return { folder: make('', 'job-hunt'), log, files };
}

const profile = { ...emptyProfile(), roles: ['Design engineer'], skills: ['React'], location: 'Lagos, Nigeria', floor: '$60k a year' };

function appData(changes: Partial<AppData> = {}): AppData {
  const leads = buildSampleFinds(NOW).community.map((lead) => ({ ...lead, sample: false }));
  return { ...emptyData(), leads, profile, ...changes };
}

const run = (report: string, reportName: string, at = `${DAY}T09:00:00.000Z`): RunRecord => ({ at, date: DAY, status: 'completed', kept: 1, dropped: [], sample: false, report, reportName });

/** A leads.csv row the way the skill writes it, from a few changes to a clean row. */
const clean: Record<string, string> = {
  found_on: DAY,
  type: 'post',
  company: 'Kettle Labs',
  company_url: 'https://kettle.example',
  source_url: 'https://news.example/post/1',
  posted_at: '2026-11-15T08:00:00Z',
  age_hours: '4',
  likes: '12',
  round: '',
  role: 'Design engineer',
  fit: 'React and motion',
  people: 'Ada Obi (Founder)',
  contacts: 'ada@kettle.example',
  contact_confidence: 'published (https://kettle.example/team)',
  hooks: 'Ships every week',
  status: 'new',
  next_action_on: '',
};
const fields = (changes: Record<string, string>, extra: string[] = []) => [...LEADS_CSV_HEADER.map((name) => changes[name] ?? clean[name] ?? ''), ...extra];
const csv = (...rows: string[][]) => writeCsv([[...LEADS_CSV_HEADER], ...rows]);

describe('planning a save to a linked folder (FR-9.3)', () => {
  it('writes the same bytes as the export to an empty folder, with no sample leads and no keys', () => {
    const data = appData();
    data.leads.push({ ...buildSampleFinds(NOW).funding[0]!, company: 'Sample Only Co', sample: true });
    const plan = planFolderWrite([], data);
    const exported = backupFiles(data);
    expect(new Map(plan.writes.map((file) => [file.name, dec(file.data)]))).toEqual(new Map(exported.map((file) => [file.name, dec(file.data)])));
    expect(plan.writes.map((file) => dec(file.data)).join('')).not.toContain('Sample Only Co');
    expect(plan.writes.map((file) => file.name).sort()).toEqual(['get-me-hired.json', 'leads.csv', 'profile.md']);
  });

  it('never overwrites a report: a different one with the same name gets the next free name', () => {
    const existing = [
      { name: 'runs/2026-11-15.md', data: enc('# Theirs\n') },
      { name: 'runs/2026-11-15-2.md', data: enc('# Theirs too\n') },
    ];
    const data = appData({ runs: [run('# Ours\n', '2026-11-15.md'), run('# Theirs\n', '2026-11-15.md', `${DAY}T10:00:00.000Z`)] });
    const plan = planFolderWrite(existing, data);
    const names = plan.writes.map((file) => file.name);
    expect(names).toContain('runs/2026-11-15-3.md');
    expect(names).not.toContain('runs/2026-11-15.md');
    expect(names).not.toContain('runs/2026-11-15-2.md');
    expect(dec(plan.writes.find((file) => file.name === 'runs/2026-11-15-3.md')?.data)).toBe('# Ours\n');
    // The JSON points each run at the file that holds its words.
    const json = JSON.parse(dec(plan.writes.find((file) => file.name === 'get-me-hired.json')?.data) ?? '{}') as { runs: { report_name: string }[] };
    expect(json.runs.map((entry) => entry.report_name)).toEqual(['2026-11-15-3.md', '2026-11-15.md']);
  });

  it('writes new reports first and get-me-hired.json last, and skips files that would not change', () => {
    const data = appData({ runs: [run('# Ours\n', '2026-11-15.md')] });
    const first = planFolderWrite([], data);
    expect(first.writes.map((file) => file.name)).toEqual(['runs/2026-11-15.md', 'leads.csv', 'profile.md', 'get-me-hired.json']);
    expect(planFolderWrite(first.writes, data).writes).toEqual([]);
  });

  it('never writes over a profile.md the app can’t read, and leaves one that reads the same', () => {
    const odd = [{ name: 'profile.md', data: enc('just some notes\n') }];
    expect(planFolderWrite(odd, appData()).writes.map((file) => file.name)).not.toContain('profile.md');
    const same = [{ name: 'profile.md', data: enc(`${writeProfileMd(profile)}\n\n`) }];
    expect(planFolderWrite(same, appData()).writes.map((file) => file.name)).not.toContain('profile.md');
  });
});

describe('saving to a linked folder (FR-9.3)', () => {
  it('keeps every row the app can’t hold, repeats of a key, and takes out only blocked leads', async () => {
    const good = fields({});
    const odd = fields({ company: 'Odd Status Co', source_url: 'https://news.example/post/2', status: 'maybe-later' });
    const extra = fields({ company: 'Extra Column Co', source_url: 'https://news.example/post/3' }, ['kept as is']);
    const repeat = fields({ fit: 'A second row with the same key' });
    const badContact = fields({ company: 'Mailto Co', source_url: 'https://news.example/post/4', contacts: 'hi@mailto.example?subject=x' });
    const blocked = fields({ company: 'Blocked Co', company_url: 'https://blocked.example', source_url: 'https://news.example/post/5' });
    const { folder, files } = memFolder(new Map([['leads.csv', enc(csv(good, odd, extra, repeat, badContact, blocked))]]));

    // This browser has the clean lead, moved on to emailed.
    const parsed = parseLeadsCsv(csv(good));
    if (!parsed.ok) throw new Error('bad csv');
    const lead = rowToLead(parsed.leads[0]!);
    const emailed = { ...lead, status: 'emailed' as const, statusHistory: [...lead.statusHistory, { status: 'emailed' as const, at: `${DAY}T11:00:00.000Z` }] };
    const current = { ...emptyData(), leads: [emailed], doNotContact: [{ kind: 'domain' as const, value: 'blocked.example', addedOn: DAY }] };

    const result = await writeFolder(folder, current, DAY);
    if (!result.ok) throw new Error(result.problem);
    expect(result.keptAsWritten).toBe(4);
    expect(result.blockedRows).toBe(1);

    const rows = parseCsv(dec(files.get('leads.csv')) ?? '');
    expect(rows[0]).toEqual([...LEADS_CSV_HEADER]);
    const body = rows.slice(1);
    expect(body).toHaveLength(5);
    // Written by the app: the clean row, now with this browser's status.
    expect(body[0]?.[2]).toBe('Kettle Labs');
    expect(body[0]?.[15]).toBe('emailed');
    // The post's age as the skill measured it is kept.
    expect(body[0]?.[6]).toBe('4');
    // Kept with every cell's text as the file had it.
    expect(body).toContainEqual(odd);
    expect(body).toContainEqual(extra);
    expect(body).toContainEqual(repeat);
    expect(body).toContainEqual(badContact);
    expect(body.some((row) => row[2] === 'Blocked Co')).toBe(false);
  });

  it('merges the folder in first, so leads and runs the skill added since are kept', async () => {
    const skills = fields({ company: 'Added By Skill', source_url: 'https://news.example/post/9' });
    // Another browser saved here: its JSON lists a run this browser doesn't have.
    const theirs = backupFiles({ ...emptyData(), runs: [run('# From elsewhere\n', '2026-11-14.md', '2026-11-14T09:00:00.000Z')] });
    const json = theirs.find((file) => file.name === 'get-me-hired.json')!;
    const { folder, files } = memFolder(
      new Map([
        ['leads.csv', enc(csv(skills))],
        ['get-me-hired.json', json.data],
        ['runs/2026-11-14.md', enc('# From elsewhere\n')],
      ]),
    );
    const result = await writeFolder(folder, appData(), DAY);
    if (!result.ok) throw new Error(result.problem);
    expect(result.summary?.added).toBe(1);
    // Merged in, so the app writes it, rather than only leaving it as it was.
    expect(result.keptAsWritten).toBe(0);
    const written = JSON.parse(dec(files.get('get-me-hired.json')) ?? '{}') as { runs: { at: string; report_name: string }[] };
    expect(written.runs).toContainEqual(expect.objectContaining({ at: '2026-11-14T09:00:00.000Z', report_name: '2026-11-14.md' }));
    expect(result.incoming?.leads.map((lead) => lead.company)).toEqual(['Added By Skill']);
    expect(dec(files.get('leads.csv'))).toContain('Added By Skill');
    expect(dec(files.get('leads.csv'))).toContain(appData().leads[0]!.company);
  });

  it('copies the folder to a dated backup before the first save of the day, and only once', async () => {
    const before = enc(csv(fields({})));
    const { folder, files, log } = memFolder(new Map([['leads.csv', before], ['runs/2026-11-14.md', enc('# Old\n')]]));
    const first = await writeFolder(folder, appData(), DAY);
    if (!first.ok) throw new Error(first.problem);
    expect(first.backedUp).toBe(true);
    expect(files.get(`${BACKUP_FOLDER}/backups/${DAY}/leads.csv`)).toEqual(before);
    expect(dec(files.get(`${BACKUP_FOLDER}/backups/${DAY}/runs/2026-11-14.md`))).toBe('# Old\n');
    // Every backup file is written before any of the folder's own files.
    const firstOwn = log.findIndex((entry) => entry.startsWith('write ') && !entry.includes(BACKUP_FOLDER));
    const lastBackup = log.findLastIndex((entry) => entry.startsWith('write ') && entry.includes(BACKUP_FOLDER));
    expect(lastBackup).toBeLessThan(firstOwn);

    const second = await writeFolder(folder, { ...appData(), runs: [run('# New\n', '2026-11-15.md')] }, DAY);
    if (!second.ok) throw new Error(second.problem);
    expect(second.backedUp).toBe(false);
    expect(files.get(`${BACKUP_FOLDER}/backups/${DAY}/leads.csv`)).toEqual(before);
  });

  it('a save with nothing new writes nothing', async () => {
    const { folder, log } = memFolder(new Map());
    const data = appData();
    const first = await writeFolder(folder, data, DAY);
    if (!first.ok) throw new Error(first.problem);
    const writes = log.length;
    const again = await writeFolder(folder, data, DAY);
    if (!again.ok) throw new Error(again.problem);
    expect(again.wrote).toBe(0);
    expect(log.slice(writes)).toEqual([]);
  });

  it('a write that fails keeps the old file and writes nothing after it', async () => {
    const before = enc(csv(fields({})));
    const { folder, files, log } = memFolder(new Map([['leads.csv', before]]), { failOn: 'leads.csv' });
    const result = await writeFolder(folder, { ...appData(), runs: [run('# Ours\n', '2026-11-15.md')] }, DAY);
    expect(result).toMatchObject({ ok: false, problem: 'write-failed' });
    expect(files.get('leads.csv')).toEqual(before);
    expect(log).toContain('abort leads.csv');
    expect(files.has('get-me-hired.json')).toBe(false);
    expect(files.has('profile.md')).toBe(false);
  });

  it('a new file that fails is removed again, not left empty', async () => {
    const { folder, files } = memFolder(new Map(), { failOn: 'runs/2026-11-15.md' });
    const result = await writeFolder(folder, { ...appData(), runs: [run('# Ours\n', '2026-11-15.md')] }, DAY);
    expect(result).toMatchObject({ ok: false, problem: 'write-failed' });
    expect(files.has('runs/2026-11-15.md')).toBe(false);
    expect(files.has('leads.csv')).toBe(false);
  });

  it.each([
    ['a leads.csv with another header', 'leads.csv', 'name,email\nAda,ada@x.example\n', 'not-backup'],
    ['a damaged get-me-hired.json', 'get-me-hired.json', '{ not json', 'damaged'],
    ['a newer format', 'get-me-hired.json', JSON.stringify({ format_version: FORMAT_VERSION + 1 }), 'newer'],
  ])('never writes over %s', async (_, name, text, problem) => {
    const { folder, log, files } = memFolder(new Map([[name, enc(text)]]));
    const result = await writeFolder(folder, appData(), DAY);
    expect(result).toMatchObject({ ok: false, problem });
    expect(log).toEqual([]);
    expect(dec(files.get(name))).toBe(text);
  });
});

describe('keeping the backups small (FR-9.3)', () => {
  /** 20 complete day folders, one without the marker, a stray folder and a day-named file. */
  function backupsFolder() {
    const files = new Map<string, Uint8Array>([
      ['leads.csv', enc(csv(fields({})))],
      ['notes.txt', enc('not ours')],
      [`${BACKUP_FOLDER}/backups/notes/keep.txt`, enc('a folder someone made')],
      [`${BACKUP_FOLDER}/backups/manual/.complete`, enc('named like no day')],
      [`${BACKUP_FOLDER}/backups/2026-01-01/leads.csv`, enc('cut short')],
      [`${BACKUP_FOLDER}/backups/2026-09-30`, enc('a file, not a folder')],
      [`${BACKUP_FOLDER}/other/2026-10-01/.complete`, new Uint8Array()],
    ]);
    for (let day = 1; day <= 20; day += 1) {
      const name = `2026-10-${String(day).padStart(2, '0')}`;
      files.set(`${BACKUP_FOLDER}/backups/${name}/leads.csv`, enc(`backup ${name}`));
      files.set(`${BACKUP_FOLDER}/backups/${name}/.complete`, new Uint8Array());
    }
    return memFolder(files);
  }
  /** A whole folder removed under backups/: the only thing pruning does. */
  const prunes = (entry: string) => /^remove \.get-me-hired\/backups\/[^/]+\/$/.test(entry);
  const dayFolders = (files: Map<string, Uint8Array>) =>
    [...new Set([...files.keys()].flatMap((name) => name.match(/^\.get-me-hired\/backups\/([^/]+)\//)?.[1] ?? []))].sort();

  it('deletes exactly the oldest complete day folders past 14, and nothing else', async () => {
    const { folder, files, log } = backupsFolder();
    const before = new Map(files);
    expect(await pruneBackups(folder)).toEqual(['2026-10-06', '2026-10-05', '2026-10-04', '2026-10-03', '2026-10-02', '2026-10-01']);
    expect(log).toEqual(['2026-10-06', '2026-10-05', '2026-10-04', '2026-10-03', '2026-10-02', '2026-10-01'].map((day) => `remove ${BACKUP_FOLDER}/backups/${day}/`));
    expect(dayFolders(files)).toEqual(['2026-01-01', ...Array.from({ length: 14 }, (_, i) => `2026-10-${String(i + 7).padStart(2, '0')}`), 'manual', 'notes']);
    // Everything not in a deleted day folder is byte for byte as it was.
    for (const [name, data] of before) {
      if (/^\.get-me-hired\/backups\/2026-10-0[1-6]\//.test(name)) continue;
      expect(files.get(name)).toEqual(data);
    }
  });

  it('prunes only after a save that made a new backup and succeeded', async () => {
    // The save made today's backup: 21 complete, so the 7 oldest go.
    const saved = backupsFolder();
    const result = await writeFolder(saved.folder, appData(), DAY);
    if (!result.ok) throw new Error(result.problem);
    expect(result.backedUp).toBe(true);
    expect(dayFolders(saved.files)).not.toContain('2026-10-07');
    expect(dayFolders(saved.files)).toContain('2026-10-08');
    expect(dayFolders(saved.files)).toContain(DAY);

    // A save that fails partway deletes nothing.
    const failed = backupsFolder();
    const failing = memFolder(failed.files, { failOn: 'leads.csv' });
    expect(await writeFolder(failing.folder, appData(), DAY)).toMatchObject({ ok: false, problem: 'write-failed' });
    expect(failing.log.some(prunes)).toBe(false);
    expect(dayFolders(failed.files)).toContain('2026-10-01');

    // A save on a day that already has its backup makes no new one, so it deletes nothing either.
    const today = backupsFolder();
    today.files.set(`${BACKUP_FOLDER}/backups/${DAY}/leads.csv`, enc('this morning'));
    today.files.set(`${BACKUP_FOLDER}/backups/${DAY}/.complete`, new Uint8Array());
    const again = await writeFolder(today.folder, appData(), DAY);
    if (!again.ok) throw new Error(again.problem);
    expect(again.backedUp).toBe(false);
    expect(again.wrote).toBeGreaterThan(0);
    expect(today.log.some(prunes)).toBe(false);
    expect(dayFolders(today.files)).toContain('2026-10-01');
  });

  it('says when kept rows may still hold people deleted here', async () => {
    // The skill's row names two people; this browser deleted one of them.
    const row = fields({ status: 'maybe-later', people: 'Ada Obi (Founder); Femi Ade (CTO)', contacts: 'ada@kettle.example; femi@kettle.example', contact_confidence: 'guess; guess' });
    const { folder, files } = memFolder(new Map([['leads.csv', enc(csv(row))]]));
    const parsed = parseLeadsCsv(csv(row));
    if (!parsed.ok) throw new Error('bad csv');
    const lead = rowToLead(parsed.leads[0]!);
    const erased = { ...lead, people: lead.people.filter((person) => person.name !== 'Femi Ade') };
    const result = await writeFolder(folder, { ...emptyData(), leads: [erased] }, DAY);
    if (!result.ok) throw new Error(result.problem);
    expect(result.keptAsWritten).toBe(1);
    expect(result.heldPeople).toBe(1);
    expect(dec(files.get('leads.csv'))).toContain('Femi Ade');

    // The same row, with nobody deleted, isn't counted.
    const untouched = memFolder(new Map([['leads.csv', enc(csv(row))]]));
    const plain = await writeFolder(untouched.folder, { ...emptyData(), leads: [lead] }, DAY);
    if (!plain.ok) throw new Error(plain.problem);
    expect(plain.heldPeople).toBe(0);
  });
});

describe('the CV files in a linked folder (FR-9.8, FRD D24)', () => {
  const FOLDER = '2026-11-30-acme-frontend-engineer';
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  const blank = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow;
  const app = (change: Partial<ApplicationRow> = {}): AppApplication => ({
    row: { ...blank, created_on: '2026-11-30', company: 'Acme', role: 'Frontend engineer', status: 'draft', folder: FOLDER, ...change },
    extraFields: [],
    needsReview: [],
  });
  const post = (text: string, changed?: Posting['changed']): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text, ...(changed ? { changed } : {}) });
  const record = (text: string, changed?: Posting['changed']): ApplicationRecord => ({ folder: FOLDER, posting: post(text, changed), writtenAt: 1 });
  const POST_PATH = `applications/${FOLDER}/posting.md`;
  const rowFile = (...apps: AppApplication[]) => enc(writeApplicationsCsv(apps));
  const base = (change: Partial<FolderBase> = {}): FolderBase => ({ ...emptyBase(), ...change });
  const cvData = (change: Partial<AppData> = {}) => appData({ applications: [app()], bank: sampleBank(), ...change });

  it('writes every CV file into an empty folder, as the export writes them, at format version 2', () => {
    const records = [record('We are hiring a frontend engineer.')];
    const plan = planFolderWrite([], cvData(), { records, hashOf: hash });
    const exported = new Map(backupFiles(cvData(), records).map((file) => [file.name, dec(file.data)]));
    for (const name of [POST_PATH, 'bank.json', 'applications.csv']) expect(dec(plan.writes.find((file) => file.name === name)?.data)).toBe(exported.get(name));
    expect(JSON.parse(dec(plan.writes.find((file) => file.name === 'get-me-hired.json')?.data) ?? '{}')).toMatchObject({ format_version: 2 });
    expect(plan.nextBase).toEqual({ bank: hash(writeBank(sampleBank())), rows: { [FOLDER]: hash(rowText(app())) }, posts: { [FOLDER]: hash(writePostingMd(post('We are hiring a frontend engineer.'))) }, briefs: {} });
  });

  describe('bank.json, written only over the copy this browser last settled', () => {
    const theirs = { ...sampleBank(), headlines: ['Edited by hand'] };
    const folderWith = (bank: typeof theirs) => [{ name: 'bank.json', data: enc(writeBank(bank)) }];

    it('skips a copy that is already the same, and settles it', () => {
      const plan = planFolderWrite(folderWith(sampleBank()), cvData(), { hashOf: hash });
      expect(plan.writes.map((file) => file.name)).not.toContain('bank.json');
      expect(plan.nextBase.bank).toBe(hash(writeBank(sampleBank())));
    });

    it('writes over the copy it last settled, and keeps its bytes for today\'s backup', () => {
      const plan = planFolderWrite(folderWith(theirs), cvData(), { base: base({ bank: hash(writeBank(theirs)) }), hashOf: hash });
      expect(plan.writes.map((file) => file.name)).toContain('bank.json');
      expect(plan.preserve.map((file) => [file.name, dec(file.data)])).toContainEqual(['bank.json', writeBank(theirs)]);
    });

    it('writes a bank edited by hand over the settled copy (FR-11.8)', () => {
      const fact = sampleBank().facts[0]!;
      const edited = editFact(sampleBank(), fact.id, { text: `${fact.text} Reworded by hand.`, proof: fact.proof, skills: fact.skills });
      if (edited.kind !== 'ok') throw new Error(edited.problem);
      const plan = planFolderWrite(folderWith(sampleBank()), cvData({ bank: edited.bank }), { base: base({ bank: hash(writeBank(sampleBank())) }), hashOf: hash });
      expect(dec(plan.writes.find((file) => file.name === 'bank.json')?.data)).toBe(writeBank(edited.bank));
      expect(plan.nextBase.bank).toBe(hash(writeBank(edited.bank)));
      expect(plan.cvLeft).toBe(0);
    });

    it('leaves a copy changed since it was settled, and counts it', () => {
      const plan = planFolderWrite(folderWith(theirs), cvData(), { base: base({ bank: hash(writeBank(sampleBank())) }), hashOf: hash });
      expect(plan.writes.map((file) => file.name)).not.toContain('bank.json');
      expect(plan.cvLeft).toBe(1);
    });

    it('leaves a bank.json it can\'t read, and never writes over it', () => {
      const plan = planFolderWrite([{ name: 'bank.json', data: enc('{ broken') }], cvData(), { base: base(), hashOf: hash });
      expect(plan.writes.map((file) => file.name)).not.toContain('bank.json');
      expect(plan.cvLeft).toBe(1);
    });
  });

  describe('application rows, one by one (FIX 1)', () => {
    it('keeps a status another browser saved, when this browser never read it, and counts it', async () => {
      // The desktop marked it applied and saved; this laptop still has it as draft, as it last settled.
      const files = new Map<string, Uint8Array>([['applications.csv', rowFile(app({ status: 'applied', applied_on: '2026-11-30' }))]]);
      const { folder } = memFolder(files);
      const result = await writeFolder(folder, cvData({ bank: null }), DAY, { base: base({ rows: { [FOLDER]: hash(rowText(app())) } }) });
      if (!result.ok) throw new Error(result.problem);
      expect(dec(files.get('applications.csv'))).toContain('applied');
      expect(result.cvLeft).toBe(1);
    });

    it('writes this browser\'s change over a row unchanged since it was settled', async () => {
      const files = new Map<string, Uint8Array>([['applications.csv', rowFile(app())]]);
      const { folder } = memFolder(files);
      const mine = cvData({ bank: null, applications: [app({ status: 'ready' })] });
      const result = await writeFolder(folder, mine, DAY, { base: base({ rows: { [FOLDER]: hash(rowText(app())) } }) });
      if (!result.ok) throw new Error(result.problem);
      expect(dec(files.get('applications.csv'))).toBe(writeApplicationsCsv([app({ status: 'ready' })]));
      expect(result.nextBase.rows[FOLDER]).toBe(hash(rowText(app({ status: 'ready' }))));
    });

    it('carries rows it can\'t use with every cell\'s text as written', () => {
      const odd = { ...app({ folder: '../odd' }), needsReview: [] };
      const plan = planFolderWrite([{ name: 'applications.csv', data: rowFile(odd, app()) }], cvData({ bank: null }), { hashOf: hash });
      const written = plan.writes.find((file) => file.name === 'applications.csv');
      expect(written === undefined || dec(written.data)?.includes('../odd')).toBe(true);
      expect(plan.cvKeptAsWritten).toBe(1);
    });

    it('never writes over an applications.csv it can\'t read', () => {
      const plan = planFolderWrite([{ name: 'applications.csv', data: enc('not,the,header\n') }], cvData({ bank: null }), { hashOf: hash });
      expect(plan.writes.map((file) => file.name)).not.toContain('applications.csv');
      expect(plan.cvLeft).toBe(1);
    });
  });

  describe('posts (FIX 1)', () => {
    const original = post('Contact Jane at jane@acme.example or Bo at bo@acme.example.');
    const settled = base({ posts: { [FOLDER]: hash(writePostingMd(original)) } });

    it('leaves a post another browser changed, even with the same changed count, and counts it', () => {
      const theirs = post('Contact (removed) at (removed) or Bo at bo@acme.example.', { count: 1, on: '2026-11-30' });
      const mine = record('Contact Jane at jane@acme.example or (removed) at (removed).', { count: 1, on: '2026-11-30' });
      const plan = planFolderWrite([{ name: POST_PATH, data: enc(writePostingMd(theirs)) }], cvData({ bank: null }), { records: [mine], base: settled, hashOf: hash });
      expect(plan.writes.map((file) => file.name)).not.toContain(POST_PATH);
      expect(plan.cvLeft).toBe(1);
    });

    it('writes an erasure over a post unchanged since it was settled', () => {
      const mine = record('Contact Jane at jane@acme.example or (removed) at (removed).', { count: 1, on: '2026-12-01' });
      const plan = planFolderWrite([{ name: POST_PATH, data: enc(writePostingMd(original)) }], cvData({ bank: null }), { records: [mine], base: settled, hashOf: hash });
      expect(dec(plan.writes.find((file) => file.name === POST_PATH)?.data)).toBe(writePostingMd(mine.posting));
      expect(plan.preserve.map((file) => file.name)).toContain(POST_PATH);
    });

    it('never writes over a posting.md it can\'t read', () => {
      const plan = planFolderWrite([{ name: POST_PATH, data: enc('no header at all') }], cvData({ bank: null }), { records: [record('Mine.')], base: settled, hashOf: hash });
      expect(plan.writes.map((file) => file.name)).not.toContain(POST_PATH);
      expect(plan.cvLeft).toBe(1);
    });

    it('never writes a post that is there but was never read: a name in another case, on a disk that ignores case', async () => {
      const upper = 'applications/2026-11-30-ACME-frontend-engineer/posting.md';
      const files = new Map<string, Uint8Array>([[upper, enc(writePostingMd(post('Written by hand.')))]]);
      const { folder } = memFolder(files, { caseless: true });
      const result = await writeFolder(folder, cvData({ bank: null }), DAY, { records: [record('Mine.')] });
      if (!result.ok) throw new Error(result.problem);
      expect(dec(files.get(upper))).toBe(writePostingMd(post('Written by hand.')));
      expect(result.cvLeft).toBeGreaterThanOrEqual(1);
      expect(result.nextBase.posts[FOLDER]).toBeUndefined();
    });
  });

  it('Read, keep yours, then Save: writes what the user kept', async () => {
    const theirs = { ...sampleBank(), headlines: ['Edited by hand'] };
    const files = new Map<string, Uint8Array>([['bank.json', enc(writeBank(theirs))]]);
    const { folder } = memFolder(files);
    const read = await readFolder(folder);
    if (!read.ok) throw new Error(read.problem);
    const settledBase = await baseAfterRead(read.incoming, emptyBase());
    const result = await writeFolder(folder, cvData({ applications: [] }), DAY, { base: settledBase });
    if (!result.ok) throw new Error(result.problem);
    expect(dec(files.get('bank.json'))).toBe(writeBank(sampleBank()));
  });

  describe('a copy in today\'s backup before any whole file is written over (FIX 2)', () => {
    const v = (headline: string) => ({ ...sampleBank(), headlines: [headline] });
    const settle = (bank: ReturnType<typeof v>) => base({ bank: hash(writeBank(bank)) });

    it('keeps a hand edit made after the day\'s first copy, and a second one the same day', async () => {
      const files = new Map<string, Uint8Array>([['bank.json', enc(writeBank(v('09:00')))]]);
      const { folder } = memFolder(files);
      // 09:00: the first save of the day copies the folder as it was.
      await writeFolder(folder, cvData({ applications: [], bank: v('App A') }), DAY, { base: settle(v('09:00')) });
      // 10:00: an edit by hand; 11:00: Read, keep mine; 11:05: Save.
      files.set('bank.json', enc(writeBank(v('10:00'))));
      const first = await writeFolder(folder, cvData({ applications: [], bank: v('App B') }), DAY, { base: settle(v('10:00')) });
      if (!first.ok) throw new Error(first.problem);
      // 12:00: another edit by hand, kept the same way.
      files.set('bank.json', enc(writeBank(v('12:00'))));
      await writeFolder(folder, cvData({ applications: [], bank: v('App C') }), DAY, { base: settle(v('12:00')) });
      const kept = [...files].filter(([name]) => name.startsWith(`${BACKUP_FOLDER}/backups/${DAY}/bank`)).map(([, data]) => dec(data));
      expect(kept).toContain(writeBank(v('09:00')));
      expect(kept).toContain(writeBank(v('10:00')));
      expect(kept).toContain(writeBank(v('12:00')));
      expect(dec(files.get('bank.json'))).toBe(writeBank(v('App C')));
    });

    it('copies nothing more when today\'s backup already holds those bytes', async () => {
      const files = new Map<string, Uint8Array>([['bank.json', enc(writeBank(v('09:00')))]]);
      const { folder } = memFolder(files);
      await writeFolder(folder, cvData({ applications: [], bank: v('App A') }), DAY, { base: settle(v('09:00')) });
      const before = [...files.keys()].filter((name) => name.startsWith(`${BACKUP_FOLDER}/`)).sort();
      expect(before.filter((name) => /bank-[0-9a-f]{8}\.json$/.test(name))).toEqual([]);
      expect(dec(files.get(`${BACKUP_FOLDER}/backups/${DAY}/bank.json`))).toBe(writeBank(v('09:00')));
    });
  });

  it('daily copies hold the CV files the folder had', async () => {
    const files = new Map<string, Uint8Array>([
      ['bank.json', enc(writeBank(sampleBank()))],
      ['applications.csv', rowFile(app())],
      [POST_PATH, enc(writePostingMd(post('A post.')))],
    ]);
    const { folder } = memFolder(files);
    await writeFolder(folder, cvData({ applications: [app({ status: 'ready' })] }), DAY, { records: [record('A post.')], base: base({ rows: { [FOLDER]: hash(rowText(app())) } }) });
    for (const name of ['bank.json', 'applications.csv', POST_PATH]) expect(files.has(`${BACKUP_FOLDER}/backups/${DAY}/${name}`), name).toBe(true);
  });

  it('a save cut short, then a change here, ends with the post left as it is and counted', async () => {
    const files = new Map<string, Uint8Array>([[POST_PATH, enc(writePostingMd(post('Original post.')))]]);
    const settled = base({ posts: { [FOLDER]: hash(writePostingMd(post('Original post.'))) } });
    const failing = memFolder(files, { failOn: 'get-me-hired.json' });
    const cut = await writeFolder(failing.folder, cvData({ bank: null, applications: [] }), DAY, { records: [record('First change.')], base: settled });
    expect(cut.ok).toBe(false);
    // The base was not stored; the post now holds the first change. A second change, then Save.
    const { folder } = memFolder(files);
    const second = await writeFolder(folder, cvData({ bank: null, applications: [] }), DAY, { records: [record('Second change.')], base: settled });
    if (!second.ok) throw new Error(second.problem);
    expect(dec(files.get(POST_PATH))).toBe(writePostingMd(post('First change.')));
    expect(second.cvLeft).toBe(1);
  });
});

describe('brief.json in a linked folder, decided with its post (FRD D24)', () => {
  const FOLDER = '2026-11-30-acme-frontend-engineer';
  const POST_PATH = `applications/${FOLDER}/posting.md`;
  const BRIEF_PATH = `applications/${FOLDER}/brief.json`;
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  const post = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });
  const ORIGINAL = post('Contact Jane Doe. We need 3+ years of React and strong TypeScript.');
  const ERASED = post('Contact (removed). We need 3+ years of React and strong TypeScript.');
  const brief = (label: string, quote = '3+ years of React'): Brief => ({ requirements: [{ id: 'q1', kind: 'must', label, quote, skills: [] }], knockouts: [] });
  const record = (posting: Posting, theBrief?: Brief): ApplicationRecord => ({ folder: FOLDER, posting, ...(theBrief ? { brief: theBrief } : {}), writtenAt: 1 });
  const settled = (posting: Posting, theBrief?: Brief): FolderBase => ({
    ...emptyBase(),
    posts: { [FOLDER]: hash(writePostingMd(posting)) },
    briefs: theBrief ? { [FOLDER]: hash(writeBrief(theBrief)) } : {},
  });
  const folderOf = (posting: Posting, theBrief?: Brief) =>
    new Map<string, Uint8Array>([[POST_PATH, enc(writePostingMd(posting))], ...(theBrief ? [[BRIEF_PATH, enc(writeBrief(theBrief))] as [string, Uint8Array]] : [])]);
  const data = () => appData({ applications: [], bank: null });

  /** The property of every save: each unmarked quote in a folder's brief.json is in that folder's posting.md. */
  function pairHolds(files: Map<string, Uint8Array>) {
    const briefText = dec(files.get(BRIEF_PATH));
    const postText = dec(files.get(POST_PATH));
    if (!briefText || !postText) return;
    const read = readBrief(briefText);
    if (read.kind !== 'ok') return;
    const text = readPostingMd(postText);
    if (text.kind !== 'ok') return;
    for (const item of [...read.brief.requirements, ...read.brief.knockouts]) {
      if (!item.needsReview) expect(quoteInPost(text.posting.text, item.quote), item.quote).not.toBeNull();
    }
  }

  it('writes brief.json into an empty folder, as the export writes it', async () => {
    const files = new Map<string, Uint8Array>();
    const { folder } = memFolder(files);
    const result = await writeFolder(folder, data(), DAY, { records: [record(ORIGINAL, brief('React'))] });
    if (!result.ok) throw new Error(result.problem);
    expect(dec(files.get(BRIEF_PATH))).toBe(writeBrief(brief('React')));
    expect(result.nextBase.briefs[FOLDER]).toBe(hash(writeBrief(brief('React'))));
    pairHolds(files);
  });

  it('leaves the brief with its post when the post was changed elsewhere, counts it, and keeps its base', async () => {
    // Browser B deleted a person: the folder's post changed. Here, the brief is still the settled one.
    const files = folderOf(ERASED, brief('React'));
    const { folder } = memFolder(files);
    const base = settled(ORIGINAL, brief('React'));
    const result = await writeFolder(folder, data(), DAY, { records: [record(ORIGINAL, brief('React, changed here', 'Contact Jane Doe'))], base });
    if (!result.ok) throw new Error(result.problem);
    expect(dec(files.get(BRIEF_PATH))).toBe(writeBrief(brief('React')));
    expect(dec(files.get(POST_PATH))).toBe(writePostingMd(ERASED));
    expect(result.cvLeft).toBe(2);
    expect(result.nextBase.briefs[FOLDER]).toBe(base.briefs[FOLDER]);
    pairHolds(files);
  });

  it('counts a brief left under a post that was written', async () => {
    const files = folderOf(ORIGINAL, brief('Edited elsewhere'));
    const { folder } = memFolder(files);
    const result = await writeFolder(folder, data(), DAY, { records: [record(ERASED, brief('Mine'))], base: settled(ORIGINAL, brief('Settled')) });
    if (!result.ok) throw new Error(result.problem);
    expect(dec(files.get(POST_PATH))).toBe(writePostingMd(ERASED));
    expect(dec(files.get(BRIEF_PATH))).toBe(writeBrief(brief('Edited elsewhere')));
    expect(result.cvLeft).toBe(1);
  });

  it('writes both when both are the settled copies, the old bytes copied first', async () => {
    const files = folderOf(ORIGINAL, brief('React'));
    const { folder } = memFolder(files);
    const result = await writeFolder(folder, data(), DAY, { records: [record(ERASED, brief('React, after the deletion'))], base: settled(ORIGINAL, brief('React')) });
    if (!result.ok) throw new Error(result.problem);
    expect(dec(files.get(POST_PATH))).toBe(writePostingMd(ERASED));
    expect(dec(files.get(BRIEF_PATH))).toBe(writeBrief(brief('React, after the deletion')));
    expect([...files.values()].map(dec)).toContain(writeBrief(brief('React')));
    expect(result.cvLeft).toBe(0);
    pairHolds(files);
  });

  it('writes an emptied brief by the same rule, so a removal here reaches the folder', async () => {
    const files = folderOf(ORIGINAL, brief('React'));
    const { folder } = memFolder(files);
    const empty: Brief = { requirements: [], knockouts: [] };
    await writeFolder(folder, data(), DAY, { records: [record(ORIGINAL, empty)], base: settled(ORIGINAL, brief('React')) });
    expect(dec(files.get(BRIEF_PATH))).toBe(writeBrief(empty));
  });

  it('never writes over a brief.json it can\'t read, and counts one this browser never took in', async () => {
    const unreadable = folderOf(ORIGINAL);
    unreadable.set(BRIEF_PATH, enc('{ broken'));
    const first = await writeFolder(memFolder(unreadable).folder, data(), DAY, { records: [record(ORIGINAL, brief('Mine'))], base: settled(ORIGINAL) });
    if (!first.ok) throw new Error(first.problem);
    expect(dec(unreadable.get(BRIEF_PATH))).toBe('{ broken');
    expect(first.cvLeft).toBe(1);

    const theirs = folderOf(ORIGINAL, brief('Only in the folder'));
    const second = await writeFolder(memFolder(theirs).folder, data(), DAY, { records: [record(ORIGINAL)], base: settled(ORIGINAL) });
    if (!second.ok) throw new Error(second.problem);
    expect(dec(theirs.get(BRIEF_PATH))).toBe(writeBrief(brief('Only in the folder')));
    expect(second.cvLeft).toBe(1);
  });

  it('reads a base stored before briefs were carried', async () => {
    const files = folderOf(ORIGINAL);
    const { folder } = memFolder(files);
    const old = { bank: null, rows: {}, posts: { [FOLDER]: hash(writePostingMd(ORIGINAL)) } } as unknown as FolderBase;
    const result = await writeFolder(folder, data(), DAY, { records: [record(ORIGINAL, brief('React'))], base: old });
    if (!result.ok) throw new Error(result.problem);
    expect(dec(files.get(BRIEF_PATH))).toBe(writeBrief(brief('React')));
  });

  it('reads a brief from the folder and checks it against its post: a forged quote comes in marked', async () => {
    const files = folderOf(ORIGINAL, brief('Rust', '5 years of Rust'));
    const read = await readFolder(memFolder(files).folder);
    if (!read.ok) throw new Error(read.problem);
    const merged = mergeBackup(emptyData(), read.incoming, false);
    expect(merged.records.create?.[0]?.brief?.requirements[0]).toMatchObject({ quote: '5 years of Rust', needsReview: true });
    // The base takes the brief as it was read, before the mark: the next Save writes the marked one back.
    const settledBase = await baseAfterRead(read.incoming, emptyBase());
    expect(settledBase.briefs[FOLDER]).toBe(hash(writeBrief(brief('Rust', '5 years of Rust'))));
  });
});

describe('evidence across a bank the folder brings (FRD D24, PR 8)', () => {
  const FOLDER = '2026-11-30-acme-frontend-engineer';
  const BRIEF_PATH = `applications/${FOLDER}/brief.json`;
  const POST_PATH = `applications/${FOLDER}/posting.md`;
  const POST: Posting = { link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text: 'We need 3+ years of React.' };
  const req = { id: 'q1', kind: 'must' as const, label: '3+ years of React', quote: '3+ years of React', skills: [] };
  const backed: Brief = { requirements: [req], knockouts: [], evidence: [{ requirementId: 'q1', factIds: ['f_x'], strength: 'backed' }] };
  const UNDECIDED = [{ requirementId: 'q1', factIds: [], strength: null }];
  const bankOf = (text: string) => ({
    ...sampleBank(),
    facts: [{ id: 'f_x', parent: sampleBank().roles[0]!.id, text, skills: [], numbers: [], from: { kind: 'self' as const, ref: '' }, flags: {}, order: 0 }],
    summaries: [],
    skills: [],
  });

  it('a Read takes the folder\'s brief with its links only where the folder\'s bank and this one agree', async () => {
    const files = new Map<string, Uint8Array>([
      ['bank.json', enc(writeBank(bankOf('Rebuilt the checkout in React.')))],
      [POST_PATH, enc(writePostingMd(POST))],
      [BRIEF_PATH, enc(writeBrief(backed))],
    ]);
    const { folder } = memFolder(files);
    const read = await readFolder(folder);
    if (!read.ok) throw new Error(read.problem);
    const other = mergeBackup(appData({ applications: [], bank: bankOf('Wrote the onboarding guide.') }), read.incoming, false, false);
    expect(other.records.create?.[0]?.brief?.evidence).toEqual(UNDECIDED);
    const same = mergeBackup(appData({ applications: [], bank: bankOf('Rebuilt the checkout in React.') }), read.incoming, false, false);
    expect(same.records.create?.[0]?.brief?.evidence).toEqual(backed.evidence);
  });

  it('a Save plans briefs as they will be once the folder\'s bank comes in, so no dropped link goes out', async () => {
    // This browser has no bank; the folder has one, so it is added on Read, and the held link can only dangle.
    const files = new Map<string, Uint8Array>([['bank.json', enc(writeBank(bankOf('Rebuilt the checkout in React.')))]]);
    const { folder } = memFolder(files);
    const held: ApplicationRecord = { folder: FOLDER, posting: POST, brief: backed, writtenAt: 1 };
    const result = await writeFolder(folder, appData({ applications: [], bank: null }), DAY, { records: [held] });
    if (!result.ok) throw new Error(result.problem);
    const written = readBrief(dec(files.get(BRIEF_PATH))!);
    expect(written.kind === 'ok' && written.brief.evidence).toEqual(UNDECIDED);
  });
});

describe('the formula guard in the folder (FRD §11.2, D25)', () => {
  const FOLDER = '2026-11-30-acme-frontend-engineer';
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  const blank = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow;
  const app = (change: Partial<ApplicationRow> = {}): AppApplication => ({
    row: { ...blank, created_on: '2026-11-30', company: 'Acme', role: 'Frontend engineer', status: 'draft', folder: FOLDER, ...change },
    extraFields: [],
    needsReview: [],
  });

  it('keeps a legacy leads.csv row it can\'t hold, with a =cmd cell: written guarded, counted as kept, same values read back', async () => {
    const odd = fields({ company: 'Odd Status Co', source_url: 'https://news.example/post/2', status: 'maybe-later', fit: '=cmd|calc' });
    const legacy = [[...LEADS_CSV_HEADER], odd].map((row) => row.join(',')).join('\n') + '\n';
    expect(legacy).toContain(',=cmd|calc,');
    const { folder, files } = memFolder(new Map([['leads.csv', enc(legacy)]]));
    const result = await writeFolder(folder, { ...emptyData(), profile }, DAY);
    if (!result.ok) throw new Error(result.problem);
    expect(result.keptAsWritten).toBe(1);
    const text = dec(files.get('leads.csv')) ?? '';
    expect(text).toContain(",'=cmd|calc,");
    expect(parseCsv(text).slice(1)).toEqual([odd]);
    for (const row of parseCsv(text, { formulaGuard: false })) for (const cell of row) expect(/^[=+\-@\t\r]/.test(cell)).toBe(false);
  });

  it('keeps a reviewed applications.csv row with a =cmd cell: written guarded, counted, same values', () => {
    const odd = { ...app({ folder: '../odd', role: '=cmd|calc' }), needsReview: [] };
    const legacy = `${APPLICATIONS_CSV_HEADER.join(',')}\n${APPLICATIONS_CSV_HEADER.map((name) => odd.row[name]).join(',')}\n`;
    const plan = planFolderWrite([{ name: 'applications.csv', data: enc(legacy) }], appData({ applications: [app()], bank: null }), { hashOf: hash });
    expect(plan.cvKeptAsWritten).toBe(1);
    const written = dec(plan.writes.find((file) => file.name === 'applications.csv')?.data) ?? '';
    expect(written).toContain("'=cmd|calc");
    const parsed = parseApplicationsCsv(written);
    expect(parsed.ok && parsed.applications.some((entry) => entry.row.role === '=cmd|calc' && entry.row.folder === '../odd')).toBe(true);
  });

  it('a settled row with a trigger cell (a company named @Home Labs) hashes the same, and is written guarded with nothing left', async () => {
    const phone = app({ company: '@Home Labs' });
    const legacy = `${APPLICATIONS_CSV_HEADER.join(',')}\n${APPLICATIONS_CSV_HEADER.map((name) => phone.row[name]).join(',')}\n`;
    // The base was stored before the guard, from the same values.
    const settled = { ...emptyBase(), rows: { [FOLDER]: hash(rowText(phone)) } };
    expect(rowText(phone)).toContain(',@Home Labs,');
    const { folder, files } = memFolder(new Map([['applications.csv', enc(legacy)]]));
    const result = await writeFolder(folder, appData({ applications: [{ ...phone, row: { ...phone.row, status: 'ready' } }], bank: null }), DAY, { base: settled });
    if (!result.ok) throw new Error(result.problem);
    expect(result.cvLeft).toBe(0);
    expect(dec(files.get('applications.csv'))).toContain(",'@Home Labs,");
  });
});

describe('a copy of every file a Save writes over (the owner\'s rule, FRD D24)', () => {
  const today = (name: string) => `${BACKUP_FOLDER}/backups/${DAY}/${name}`;
  const besides = (files: Map<string, Uint8Array>, prefix: string) => [...files.keys()].filter((name) => name.startsWith(`${BACKUP_FOLDER}/backups/${DAY}/${prefix}`)).sort();

  it('keeps a hand edit to leads.csv made after the day\'s first copy, hashed beside it', async () => {
    const { folder, files } = memFolder(new Map([['leads.csv', enc(csv(fields({})))]]));
    const first = await writeFolder(folder, appData(), DAY);
    if (!first.ok) throw new Error(first.problem);
    // The skill edits the file by hand after the first Save.
    const edited = csv(fields({ fit: 'Edited by the skill at 11:00' }));
    files.set('leads.csv', enc(edited));
    const second = await writeFolder(folder, appData(), DAY);
    if (!second.ok) throw new Error(second.problem);
    expect(second.copied).toBeGreaterThanOrEqual(1);
    const copies = besides(files, 'leads');
    expect(copies.map((name) => dec(files.get(name)))).toContain(edited);
    expect(copies.length).toBeGreaterThanOrEqual(2);
  });

  it('copies get-me-hired.json and profile.md when it writes over them, and a profile.md edited by hand', async () => {
    const { folder, files } = memFolder(new Map([['get-me-hired.json', enc('{"format_version":1}\n')], ['profile.md', enc(writeProfileMd({ ...profile, roles: ['Edited by hand'] }))]]));
    const result = await writeFolder(folder, appData(), DAY);
    if (!result.ok) throw new Error(result.problem);
    expect(dec(files.get(today('get-me-hired.json')))).toBe('{"format_version":1}\n');
    expect(dec(files.get(today('profile.md')))).toBe(writeProfileMd({ ...profile, roles: ['Edited by hand'] }));
  });

  it('copies nothing it doesn\'t write over: an equal or unreadable profile.md, and a Save with nothing to write', () => {
    const same = planFolderWrite([{ name: 'profile.md', data: enc(writeProfileMd(profile)) }], appData());
    expect(same.preserve.map((file) => file.name)).not.toContain('profile.md');
    const odd = planFolderWrite([{ name: 'profile.md', data: enc('Not a profile the app can read.') }], appData());
    expect(odd.preserve.map((file) => file.name)).not.toContain('profile.md');
    const exported = backupFiles(appData());
    const nothing = planFolderWrite(exported, appData());
    expect(nothing.writes).toEqual([]);
    expect(nothing.preserve).toEqual([]);
  });

  it('copies exactly the files it writes over, and no others', () => {
    const existing = [
      { name: 'leads.csv', data: enc(csv(fields({ fit: 'Old' }))) },
      { name: 'get-me-hired.json', data: enc('{"format_version":1}\n') },
    ];
    const plan = planFolderWrite(existing, appData());
    const replaced = plan.writes.map((file) => file.name).filter((name) => existing.some((file) => file.name === name)).sort();
    expect(plan.preserve.map((file) => file.name).sort()).toEqual(replaced);
    for (const copy of plan.preserve) expect(dec(copy.data)).toBe(dec(existing.find((file) => file.name === copy.name)?.data));
  });
});

describe('retired ids in a linked folder settle (FRD D24, review R4)', () => {
  const once = (name: string) => {
    const added = addProject(sampleBank(), { name, tagline: '', stack: [] });
    if (added.kind !== 'ok') throw new Error(added.problem);
    const gone = removeEntry(added.bank, `p_${name.toLowerCase()}`);
    if (gone.kind !== 'ok') throw new Error(gone.problem);
    return gone.bank;
  };
  /** A folder Read in a browser: merge what the folder holds, and settle the base from it. */
  const readInto = async (folder: Parameters<typeof readFolder>[0], data: AppData, base: FolderBase) => {
    const read = await readFolder(folder);
    if (!read.ok) throw new Error(read.problem);
    return { data: mergeBackup(data, read.incoming, false, false).data, base: await baseAfterRead(read.incoming, base) };
  };

  it('two browsers with different lists: after one round each, a second round writes nothing and leaves nothing', async () => {
    const files = new Map<string, Uint8Array>();
    const { folder } = memFolder(files);
    // A saves first; B reads, which merges the lists, and saves; A reads.
    const savedA = await writeFolder(folder, appData({ bank: once('Kettle') }), DAY);
    if (!savedA.ok) throw new Error(savedA.problem);
    let b = await readInto(folder, appData({ bank: once('Lantern') }), emptyBase());
    expect(b.data.bank?.retiredIdHashes).toEqual([idHash('p_kettle'), idHash('p_lantern')].sort());
    const savedB = await writeFolder(folder, b.data, DAY, { base: b.base });
    if (!savedB.ok) throw new Error(savedB.problem);
    expect(savedB.cvLeft).toBe(0);
    b = { data: b.data, base: savedB.nextBase };
    let a = await readInto(folder, appData({ bank: once('Kettle') }), savedA.nextBase);
    expect(writeBank(a.data.bank!)).toBe(writeBank(b.data.bank!));

    // The second round: the same bytes everywhere, so nothing is written and nothing is left.
    const before = new Map(files);
    for (const [data, base] of [[a.data, a.base], [b.data, b.base]] as const) {
      const again = await writeFolder(folder, data, DAY, { base });
      if (!again.ok) throw new Error(again.problem);
      expect(again.cvLeft).toBe(0);
      expect(dec(files.get('bank.json'))).toBe(dec(before.get('bank.json')));
      if (data === a.data) a = { data, base: again.nextBase };
    }
    expect([...files.keys()].filter((name) => !name.startsWith(BACKUP_FOLDER)).every((name) => dec(files.get(name)) === dec(before.get(name)))).toBe(true);
  });
});
