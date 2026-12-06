// Format 8 (FRD §11.3, §11.4, D26): fresh posts switched off, or a lead read from a search preview. Stored data
// and get-me-hired.json (a backup ZIP and the linked folder) say 8 by the same rule, so an app that reads only 7
// refuses them and never saves the switch or the mark away. Every person, company and post ID is invented.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeIndexedDb } from '@/fixtures/idb';
import { memFolder } from '@/fixtures/mem-folder';
import type { Lead } from '@/core/lead';
import { leadKey } from '@/core/lead-key';
import { backupFiles, backupZip, mergeBackup, readBackup, readBackupFiles } from './backup';
import { emptyData, FILE_FORMAT_VERSION, FORMAT_VERSION, formatVersionFor, needsPostsFormat, type AppData, type HuntCheckpoint } from './data';
import { readFolder } from './folder';
import { planFolderWrite, writeFolder } from './folder-write';
import { inflateRaw } from './inflate';
import { DEFAULT_SOURCES } from './sources';
import { loadData, saveData } from './storage';

const NOW = new Date('2026-12-06T12:00:00Z');
const POST = 'https://www.linkedin.com/posts/ada-okoro-invented_hiring-activity-7535281884364801234-ab1c';
const dec = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : '');

function postLead(marked: boolean, extra: Partial<Lead> = {}): Lead {
  return {
    key: leadKey(POST, 'Tidewell'),
    foundOn: '2026-12-06',
    type: 'post',
    company: 'Tidewell',
    companyUrl: '',
    about: '',
    role: 'Founding engineer',
    fit: '',
    postedAt: '2026-12-06T09:00:00.000Z',
    postedAtApprox: false,
    likes: 'unknown',
    round: '',
    location: '',
    people: [],
    hooks: [],
    sources: [{ kind: 'post', url: POST, seen: '2026-12-06', ...(marked ? { readFrom: 'search-preview' as const } : {}) }],
    signals: ['pay-unknown', 'dm-or-form'],
    tier: 'C',
    status: 'new',
    statusHistory: [{ status: 'new', at: '2026-12-06T09:00:00.000Z' }],
    snoozeUntil: null,
    attention: null,
    notes: '',
    sample: false,
    ...extra,
  };
}

const postsOff = (data: AppData = emptyData()): AppData => ({ ...data, settings: { ...data.settings, sources: { ...DEFAULT_SOURCES, posts: false } } });
const jsonOf = (files: readonly { name: string; data: Uint8Array }[]) =>
  JSON.parse(dec(files.find((file) => file.name === 'get-me-hired.json')?.data)) as { format_version: number; settings: { sources: Record<string, boolean> }; leads: Record<string, { sources: unknown[] }> };

describe('the rule (needsPostsFormat)', () => {
  it('is 8 for fresh posts switched off, or a lead holding the preview mark, saved or in a stopped hunt', () => {
    // The ceilings are 9 now: a funding region off (app/regions-format.test.ts). Posts alone still say 8.
    expect(FORMAT_VERSION).toBe(9);
    expect(FILE_FORMAT_VERSION).toBe(9);
    expect(needsPostsFormat(emptyData())).toBe(false);
    expect(needsPostsFormat(postsOff())).toBe(true);
    expect(needsPostsFormat({ ...emptyData(), leads: [postLead(true)] })).toBe(true);
    expect(needsPostsFormat({ ...emptyData(), leads: [postLead(false)] })).toBe(false);
    const stopped: HuntCheckpoint = { at: NOW.toISOString(), date: '2026-12-06', provider: 'gemini', steps: [], leads: [postLead(true)], dropped: [], usage: { calls: 0, inputTokens: 0, outputTokens: 0, unreported: 0 }, chargedUsd: 0 };
    expect(needsPostsFormat({ ...emptyData(), huntInProgress: stopped })).toBe(true);
    // Odd stored data never throws inside a save.
    expect(needsPostsFormat({ ...emptyData(), leads: [{} as Lead, { sources: [null] } as unknown as Lead] })).toBe(false);
    expect(needsPostsFormat({ settings: {} as AppData['settings'] })).toBe(false);
  });

  it('wins over every lower number, and gives the old number back once posts are on and no lead is marked', () => {
    const data: AppData = { ...emptyData(), removedApplications: ['2026-12-01-acme-engineer'], cvFolders: ['2026-12-01-birch-engineer'] };
    expect(formatVersionFor(data)).toBe(7);
    expect(formatVersionFor(postsOff(data))).toBe(8);
    expect(formatVersionFor({ ...data, leads: [postLead(true)] })).toBe(8);
    expect(formatVersionFor({ ...postsOff(data), settings: emptyData().settings })).toBe(7);
    expect(formatVersionFor(emptyData())).toBe(1);
    expect(formatVersionFor({ ...emptyData(), leads: [postLead(false)] })).toBe(1);
  });
});

describe('stored data', () => {
  afterEach(() => vi.unstubAllGlobals());

  const stored = async (data: AppData) => {
    const idb = fakeIndexedDb({});
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    await saveData(data, 0);
    return (await loadData())?.formatVersion;
  };

  it('is stamped 8 in IndexedDB with posts off, and with a marked lead, through saveData', async () => {
    expect(await stored(postsOff())).toBe(8);
    expect(await stored({ ...emptyData(), leads: [postLead(true)] })).toBe(8);
    expect(await stored(emptyData())).toBe(1);
  });
});

describe('get-me-hired.json in a backup ZIP', () => {
  it('says 8 with posts off, writes `posts: false`, and reads it back', async () => {
    const json = jsonOf(backupFiles(postsOff()));
    expect(json.format_version).toBe(8);
    expect(json.settings.sources).toEqual({ community: true, funding: true, posts: false });
    const read = await readBackup(backupZip(postsOff(), NOW), inflateRaw);
    if (!read.ok) throw new Error('backup unreadable');
    expect(read.incoming.settings?.sources).toEqual({ community: true, funding: true, posts: false });
  });

  it('with default settings writes no `posts` and keeps its number', () => {
    const json = jsonOf(backupFiles(emptyData()));
    expect(json.format_version).toBe(1);
    expect(json.settings.sources).toEqual({ community: true, funding: true });
    expect(dec(backupFiles(emptyData()).find((file) => file.name === 'get-me-hired.json')?.data)).not.toContain('posts');
  });

  it('says 8 with a marked lead, writes the mark as `readFrom`, and keeps it through a read and a merge', async () => {
    const data = { ...emptyData(), leads: [postLead(true)] };
    const json = jsonOf(backupFiles(data));
    expect(json.format_version).toBe(8);
    expect(json.leads[postLead(true).key]?.sources).toEqual([{ kind: 'post', url: POST, seen: '2026-12-06', readFrom: 'search-preview' }]);
    const read = await readBackup(backupZip(data, NOW), inflateRaw);
    if (!read.ok) throw new Error('backup unreadable');
    expect(read.incoming.leads[0]?.sources).toEqual(postLead(true).sources);
    // Into an empty browser, and over this browser's copy of the lead with no mark: the mark is kept.
    expect(mergeBackup(emptyData(), read.incoming, false).data.leads[0]?.sources).toEqual(postLead(true).sources);
    const mine = { ...emptyData(), leads: [postLead(true)] };
    expect(mergeBackup(mine, read.incoming, false).data.leads[0]?.sources).toEqual(postLead(true).sources);
  });

  it('keeps the mark only as written: any other value is left out', () => {
    for (const odd of ['search', 'SEARCH-PREVIEW', true, 1, null]) {
      const files = backupFiles({ ...emptyData(), leads: [postLead(true)] }).map((file) =>
        file.name === 'get-me-hired.json' ? { name: file.name, data: new TextEncoder().encode(dec(file.data).replace('"readFrom": "search-preview"', `"readFrom": ${JSON.stringify(odd)}`)) } : file,
      );
      const read = readBackupFiles(files);
      if (!read.ok) throw new Error('backup unreadable');
      expect(read.incoming.leads[0]?.sources[0], String(odd)).not.toHaveProperty('readFrom');
    }
  });

  it('a sample lead never carries the mark into a file: samples are left out', () => {
    expect(jsonOf(backupFiles({ ...emptyData(), leads: [postLead(true, { sample: true })] })).format_version).toBe(1);
  });

  it('a file that says 8 is refused by an app that reads only 7, by the same check this app uses', () => {
    // app/backup.ts: `if (version > FILE_FORMAT_VERSION) return { ok: false, problem: 'newer' }`, with 7 there.
    expect(jsonOf(backupFiles(postsOff())).format_version).toBeGreaterThan(7);
    expect(jsonOf(backupFiles({ ...emptyData(), leads: [postLead(true)] })).format_version).toBeGreaterThan(7);
  });
});

describe('get-me-hired.json in the linked folder', () => {
  it('says 8 with posts off, and with a marked lead', () => {
    for (const data of [postsOff(), { ...emptyData(), leads: [postLead(true)] }]) {
      expect(jsonOf(planFolderWrite([], data).writes).format_version).toBe(8);
    }
    expect(jsonOf(planFolderWrite([], emptyData()).writes).format_version).toBe(1);
  });

  it('round-trips `posts: false` and the mark through a Save and a Read', async () => {
    const { folder } = memFolder(new Map());
    const data = postsOff({ ...emptyData(), leads: [postLead(true)] });
    const saved = await writeFolder(folder, data, '2026-12-06');
    expect(saved.ok).toBe(true);
    const read = await readFolder(folder);
    if (!read.ok) throw new Error(read.problem);
    expect(read.incoming.settings?.sources).toEqual({ community: true, funding: true, posts: false });
    expect(read.incoming.leads[0]?.sources).toEqual(postLead(true).sources);
  });
});
