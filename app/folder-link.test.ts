import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import { fakeIndexedDb } from '@/fixtures/idb';
import { memFolder } from '@/fixtures/mem-folder';
import { mergeBackup, type Incoming } from './backup';
import { emptyData, type AppData } from './data';
import { readFolder, type LinkedFolder } from './folder';
import { saveToLinkedFolder, settleRead } from './folder-save';
import { emptyBase } from './folder-sync';
import { clearLink, loadLink, saveLink } from './storage';
import { strings } from './strings';

// The link is stored in the browser, so every tab shares it: while one tab saves to a folder or asks about its files,
// another can unlink it or link another one. A Save must write only to the folder it was pressed for, and only while
// that one is linked, and what it settles belongs to that link alone (FR-9.3, FRD D24).

const DAY = '2026-12-23';
const f = strings.data.folder;
const data: AppData = { ...emptyData(), bank: sampleBank() };

const setUp = () => {
  const idb = fakeIndexedDb({ data });
  vi.stubGlobal('indexedDB', idb.factory);
  return idb;
};
afterEach(() => vi.unstubAllGlobals());

/** A folder on disk, as a tab holds it. `asked` runs while the browser's own question is open. */
const disk = (name: string, asked?: () => Promise<unknown>) => {
  const made = memFolder(new Map());
  const folder = {
    ...made.folder,
    name,
    queryPermission: async () => (asked ? 'prompt' : 'granted'),
    requestPermission: async () => {
      await asked?.();
      return 'granted';
    },
    isSameEntry: async (other: { name: string }) => other.name === name,
  } as unknown as LinkedFolder;
  return { ...made, folder };
};
/** What the store keeps of a handle here: its name, which is all `isSameEntry` above looks at. */
const linkTo = async (name: string) => ({ id: await saveLink({ name }) });

const actions = (during?: () => Promise<unknown>) => ({
  savedSnapshot: async () => {
    await during?.();
    return { data, records: [], stands: () => true };
  },
  importBackup: async (incoming: Incoming) => ({ ...mergeBackup(data, incoming, false).summary, saved: true }),
});
const CHANGED = { ok: false, changed: true, text: f.linkChanged };

describe('a Save pressed for a link', () => {
  it('goes on settling under it: link, Save, Save', async () => {
    setUp();
    const jobs = disk('jobs');
    const link = await linkTo('jobs');
    expect(await saveToLinkedFolder(jobs.folder, actions(), DAY, link)).toMatchObject({ ok: true });
    const first = await loadLink();
    expect(first.id).toBe(link.id);
    expect(first.base.bank).not.toBeNull();
    expect(await saveToLinkedFolder(jobs.folder, actions(), DAY, link)).toEqual({ ok: true, tone: 'info', text: f.nothingToSave });
    expect(await loadLink()).toEqual(first);
  });

  it.each([
    { meanwhile: 'was unlinked', change: async (id: string) => clearLink(id), left: null },
    { meanwhile: 'gave way to another one', change: async () => linkTo('other'), left: 'other' },
    // The same folder, but a new link: the settled copies it was pressed over are gone, so the user presses again.
    { meanwhile: 'was unlinked and linked again', change: async () => linkTo('jobs'), left: 'jobs' },
  ])('writes nothing once the folder $meanwhile, before it or while the browser asks', async ({ change, left }) => {
    for (const when of ['before', 'while asking', 'as the data is read']) {
      setUp();
      const link = await linkTo('jobs');
      const act = () => change(link.id);
      if (when === 'before') await act();
      const jobs = disk('jobs', when === 'while asking' ? act : undefined);
      expect(await saveToLinkedFolder(jobs.folder, actions(when === 'as the data is read' ? act : undefined), DAY, link), when).toEqual(CHANGED);
      expect(jobs.log, when).toEqual([]);
      const now = await loadLink();
      expect(now.handle, when).toEqual(left ? { name: left } : undefined);
      expect(now.base, when).toEqual(emptyBase());
    }
  });

  it('that has begun to write goes on in its own folder, and settles nothing for the one linked since', async () => {
    setUp();
    const link = await linkTo('jobs');
    const jobs = disk('jobs');
    let other: { id: string } | null = null;
    const during = {
      ...jobs.folder,
      getFileHandle: async (name: string, options?: { create?: boolean }) => {
        if (options?.create && !other) other = await linkTo('other');
        return (jobs.folder as unknown as { getFileHandle: (name: string, options?: { create?: boolean }) => Promise<never> }).getFileHandle(name, options);
      },
    } as unknown as LinkedFolder;
    expect(await saveToLinkedFolder(during, actions(), DAY, link)).toMatchObject({ ok: true });
    expect(jobs.files.has('bank.json')).toBe(true);
    expect(await loadLink()).toEqual({ handle: { name: 'other' }, id: other!.id, base: emptyBase() });
  });

  it('writes nothing when the link can’t be read again', async () => {
    const idb = setUp();
    const link = await linkTo('jobs');
    const jobs = disk('jobs');
    const blocked = async () => vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked'); } });
    expect(await saveToLinkedFolder(jobs.folder, actions(blocked), DAY, link)).toEqual({ ok: false, text: f.notStarted });
    expect(jobs.log).toEqual([]);
    expect(idb.records.has('folder')).toBe(true);
  });
});

describe('a Save for a folder, whatever is linked: the offer after "Delete a person", or a link this browser couldn’t store', () => {
  it('with another folder linked, saves to its own and settles nothing for the other', async () => {
    setUp();
    const jobs = disk('jobs');
    const other = await linkTo('other');
    expect(await saveToLinkedFolder(jobs.folder, actions(), DAY)).toMatchObject({ ok: true });
    expect(jobs.files.has('bank.json')).toBe(true);
    expect(await loadLink()).toEqual({ handle: { name: 'other' }, id: other.id, base: emptyBase() });
  });

  it('never takes the other folder’s settled copies for its own: a file changed outside is left', async () => {
    setUp();
    // Saved once to the other folder, so its bank.json is settled there.
    const link = await linkTo('other');
    await saveToLinkedFolder(disk('other').folder, actions(), DAY, link);
    const settled = (await loadLink()).base;
    const jobs = disk('jobs');
    await saveToLinkedFolder(jobs.folder, actions(), DAY);
    const theirs = jobs.files.get('bank.json')!;
    // The user changed their bank here since. In a folder with nothing settled, theirs is not this browser's to write over.
    const changed: AppData = { ...data, bank: { ...sampleBank(), person: { ...sampleBank().person, name: 'Someone Else' } } };
    const now = { ...actions(), savedSnapshot: async () => ({ data: changed, records: [], stands: () => true }) };
    expect(await saveToLinkedFolder(jobs.folder, now, DAY)).toMatchObject({ ok: true, tone: 'warning', text: expect.stringContaining(f.cvLeft(1)) });
    expect(jobs.files.get('bank.json')).toEqual(theirs);
    expect((await loadLink()).base).toEqual(settled);
  });

  it('with its folder linked, reads and stores what is settled under that link', async () => {
    setUp();
    const jobs = disk('jobs');
    const link = await linkTo('jobs');
    expect(await saveToLinkedFolder(jobs.folder, actions(), DAY)).toMatchObject({ ok: true });
    const now = await loadLink();
    expect(now.id).toBe(link.id);
    expect(now.base.bank).not.toBeNull();
  });

  it('with nothing linked, stores nothing', async () => {
    const idb = setUp();
    expect(await saveToLinkedFolder(disk('jobs').folder, actions(), DAY)).toMatchObject({ ok: true });
    expect([...idb.records.keys()]).toEqual(['data']);
  });
});

describe('what a confirmed Read settles', () => {
  const incoming = async () => {
    const jobs = disk('jobs');
    await saveToLinkedFolder(jobs.folder, actions(), DAY);
    const read = await readFolder(jobs.folder);
    if (!read.ok) throw new Error(read.problem);
    return read.incoming;
  };

  it('is stored under the link it was read from', async () => {
    setUp();
    const link = await linkTo('jobs');
    await settleRead(await incoming(), link);
    const now = await loadLink();
    expect(now.id).toBe(link.id);
    expect(now.base.bank).not.toBeNull();
  });

  it('is dropped once that link is gone, or when it was never stored', async () => {
    const read = await (setUp(), incoming());
    for (const change of [(id: string) => clearLink(id), () => linkTo('other'), () => linkTo('jobs')]) {
      const idb = setUp();
      const link = await linkTo('jobs');
      await change(link.id);
      const before = JSON.stringify([...idb.records]);
      await settleRead(read, link);
      await settleRead(read, null);
      expect(JSON.stringify([...idb.records])).toBe(before);
    }
  });
});
