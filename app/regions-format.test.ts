// Format 9 (FRD §11.3, §11.4, D27): a funding region switched away from its default, or a stopped hunt whose
// steps say no region was on. Stored data and get-me-hired.json (a backup ZIP and the linked folder) say 9, so an
// app that reads only 8 refuses them. The reason differs by path: stored, an 8-only app keeps `fundingRegions`
// (its reader spreads the saved settings) but never reads it, so it reads every listing; in a file, its reader
// builds settings field by field and drops the key on its next Save.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeIndexedDb } from '@/fixtures/idb';
import { memFolder } from '@/fixtures/mem-folder';
import { DEFAULT_REGIONS, type RegionSwitches } from '@/core/funding-sources';
import type { HuntStep } from '@/core/hunt';
import { backupFiles, backupZip, readBackup, readBackupFiles } from './backup';
import { emptyData, formatVersionFor, needsRegionsFormat, withDefaults, type AppData, type HuntCheckpoint } from './data';
import { readFolder } from './folder';
import { planFolderWrite, writeFolder } from './folder-write';
import { inflateRaw } from './inflate';
import { DEFAULT_SOURCES, regionsForFile } from './sources';
import { loadData, saveData } from './storage';

const NOW = new Date('2026-12-06T12:00:00Z');
const dec = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : '');
const withRegions = (regions: RegionSwitches, data: AppData = emptyData()): AppData => ({ ...data, settings: { ...data.settings, fundingRegions: regions } });
const ukOff = (data?: AppData) => withRegions({ ...DEFAULT_REGIONS, uk: false }, data);
const noneOn = (data?: AppData) => withRegions({ worldwide: false, uk: false, france: false }, data);
const jsonText = (files: readonly { name: string; data: Uint8Array }[]) => dec(files.find((file) => file.name === 'get-me-hired.json')?.data);
const jsonOf = (files: readonly { name: string; data: Uint8Array }[]) =>
  JSON.parse(jsonText(files)) as { format_version: number; settings: { funding_regions?: Record<string, boolean> } };

function stoppedWith(steps: HuntStep[]): HuntCheckpoint {
  return { at: NOW.toISOString(), date: '2026-12-06', provider: 'gemini', steps, leads: [], dropped: [], usage: { calls: 0, inputTokens: 0, outputTokens: 0, unreported: 0 }, chargedUsd: 0 };
}

describe('the rule (needsRegionsFormat)', () => {
  it('is 9 for any region away from its default, and for a stopped hunt that says no region was on', () => {
    expect(needsRegionsFormat(emptyData())).toBe(false);
    expect(needsRegionsFormat(ukOff())).toBe(true);
    expect(needsRegionsFormat(noneOn())).toBe(true);
    expect(needsRegionsFormat(withRegions({ ...DEFAULT_REGIONS, france: false }))).toBe(true);
    expect(needsRegionsFormat({ ...emptyData(), huntInProgress: stoppedWith([{ id: 'funding', state: 'skipped', count: null, skipReason: 'no-region' }]) })).toBe(true);
    expect(needsRegionsFormat({ ...emptyData(), huntInProgress: stoppedWith([{ id: 'funding', state: 'skipped', count: null, skipReason: 'switched-off' }]) })).toBe(false);
    // Odd stored data never throws inside a save, and a bad value is not a change.
    expect(needsRegionsFormat({ settings: {} as AppData['settings'] })).toBe(false);
    expect(needsRegionsFormat({ settings: { fundingRegions: 'no' } as unknown as AppData['settings'] })).toBe(false);
    expect(needsRegionsFormat({ huntInProgress: { steps: [null] } as unknown as HuntCheckpoint })).toBe(false);
  });

  it('wins over every lower number, and gives the old number back once every region is at its default', () => {
    const posts: AppData = { ...emptyData(), settings: { ...emptyData().settings, sources: { ...DEFAULT_SOURCES, posts: false } } };
    expect(formatVersionFor(posts)).toBe(8);
    expect(formatVersionFor(ukOff(posts))).toBe(9);
    expect(formatVersionFor(withRegions(DEFAULT_REGIONS, ukOff(posts)))).toBe(8);
    expect(formatVersionFor(ukOff())).toBe(9);
    expect(formatVersionFor(emptyData())).toBe(1);
  });
});

describe('stored data', () => {
  afterEach(() => vi.unstubAllGlobals());

  const stored = async (data: AppData) => {
    const idb = fakeIndexedDb({});
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    await saveData(data, 0);
    return loadData();
  };

  it('is stamped 9 with a region off, and reads the regions back', async () => {
    const loaded = await stored(ukOff());
    expect(loaded?.formatVersion).toBe(9);
    expect(loaded?.settings.fundingRegions).toEqual({ worldwide: true, uk: false, france: true });
    expect((await stored(emptyData()))?.formatVersion).toBe(1);
  });

  it('reads a bad stored value as the default, never the value itself (it comes after the spread)', () => {
    for (const odd of [{ uk: 'no' }, 'all', null, [true], { worldwide: 1 }]) {
      const saved = { ...emptyData(), settings: { ...emptyData().settings, fundingRegions: odd } } as unknown as AppData;
      expect(withDefaults(saved).settings.fundingRegions, JSON.stringify(odd)).toEqual(DEFAULT_REGIONS);
    }
    // Data saved before regions has none: every region on. A region it doesn't name comes in at its default.
    const { fundingRegions: _gone, ...before } = emptyData().settings;
    expect(withDefaults({ ...emptyData(), settings: before as AppData['settings'] }).settings.fundingRegions).toEqual(DEFAULT_REGIONS);
    const partial = { ...emptyData(), settings: { ...emptyData().settings, fundingRegions: { uk: false } } } as unknown as AppData;
    expect(withDefaults(partial).settings.fundingRegions).toEqual({ worldwide: true, uk: false, france: true });
  });
});

describe('get-me-hired.json in a backup ZIP', () => {
  it('says 9 with a region off, writes all three regions, and reads them back', async () => {
    const json = jsonOf(backupFiles(ukOff()));
    expect(json.format_version).toBe(9);
    expect(json.settings.funding_regions).toEqual({ worldwide: true, uk: false, france: true });
    const read = await readBackup(backupZip(noneOn(), NOW), inflateRaw);
    if (!read.ok) throw new Error('backup unreadable');
    expect(read.incoming.settings?.fundingRegions).toEqual({ worldwide: false, uk: false, france: false });
  });

  it('with default regions writes no key, so the file keeps its bytes', () => {
    expect(regionsForFile(DEFAULT_REGIONS)).toBeUndefined();
    expect(jsonOf(backupFiles(emptyData())).format_version).toBe(1);
    expect(jsonText(backupFiles(emptyData()))).not.toContain('funding_regions');
    // The same bytes as data that holds the regions at their defaults by hand.
    expect(jsonText(backupFiles(withRegions({ worldwide: true, uk: true, france: true })))).toBe(jsonText(backupFiles(emptyData())));
  });

  it('reads the regions all or nothing: one bad value leaves the regions here as they are', () => {
    for (const odd of [{ uk: false, france: 'x' }, 'uk', [false], null]) {
      const files = backupFiles(ukOff()).map((file) =>
        file.name === 'get-me-hired.json'
          ? { name: file.name, data: new TextEncoder().encode(dec(file.data).replace(/"funding_regions": \{[^}]*\}/, `"funding_regions": ${JSON.stringify(odd)}`)) }
          : file,
      );
      const read = readBackupFiles(files);
      if (!read.ok) throw new Error('backup unreadable');
      expect(read.incoming.settings, JSON.stringify(odd)).not.toHaveProperty('fundingRegions');
    }
  });

  it('a file that says 9 is refused by an app that reads only 8, by the same check this app uses', () => {
    // app/backup.ts: `if (version > FILE_FORMAT_VERSION) return { ok: false, problem: 'newer' }`, with 8 there.
    expect(jsonOf(backupFiles(ukOff())).format_version).toBeGreaterThan(8);
  });

  it('a stopped hunt is not in a file, so its steps never make the file say 9', () => {
    const data = { ...emptyData(), huntInProgress: stoppedWith([{ id: 'funding', state: 'skipped', count: null, skipReason: 'no-region' }]) };
    expect(jsonOf(backupFiles(data)).format_version).toBe(1);
  });
});

describe('get-me-hired.json in the linked folder', () => {
  it('says 9 with a region off, and keeps its number with default regions', () => {
    expect(jsonOf(planFolderWrite([], ukOff()).writes).format_version).toBe(9);
    expect(jsonOf(planFolderWrite([], emptyData()).writes).format_version).toBe(1);
  });

  it('round-trips the regions through a Save and a Read', async () => {
    const { folder } = memFolder(new Map());
    const saved = await writeFolder(folder, withRegions({ worldwide: false, uk: true, france: true }), '2026-12-06');
    expect(saved.ok).toBe(true);
    const read = await readFolder(folder);
    if (!read.ok) throw new Error(read.problem);
    expect(read.incoming.settings?.fundingRegions).toEqual({ worldwide: false, uk: true, france: true });
  });
});
