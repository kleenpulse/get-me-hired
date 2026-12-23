import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearOfferDialog, type ClearOffer } from '@/components/ClearOffer';
import type { LinkedFolder } from './folder';
import { canLinkFolder, linkedFolder, linkNow } from './linked-folder';

const load = vi.hoisted(() => ({ handle: async (): Promise<unknown> => null, link: async (): Promise<unknown> => null }));
vi.mock('./storage', () => ({ loadFolderHandle: () => load.handle(), loadLink: () => load.link() }));
afterEach(() => vi.unstubAllGlobals());

describe('the linked folder, asked for by the delete dialog', () => {
  const asked = vi.fn(async (): Promise<unknown> => null);
  const browser = (picker: boolean) => vi.stubGlobal('window', picker ? { showDirectoryPicker: () => {} } : {});

  it('is none, with storage not opened, where the browser can’t link one', async () => {
    browser(false);
    asked.mockClear();
    load.handle = asked;
    expect(canLinkFolder()).toBe(false);
    expect(await linkedFolder()).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });

  it('is the stored handle, or none when nothing is stored', async () => {
    browser(true);
    const handle = { name: 'jobs' };
    load.handle = async () => handle;
    expect(await linkedFolder()).toBe(handle);
    for (const nothing of [null, undefined]) {
      load.handle = async () => nothing;
      expect(await linkedFolder()).toBeNull();
    }
  });

  it('fails when the read fails, so the caller can try again: "no folder" would lose the one offer to clear the copies', async () => {
    browser(true);
    load.handle = () => Promise.reject(new Error('The read failed'));
    await expect(linkedFolder()).rejects.toThrow('The read failed');
  });
});

describe('whether a folder is the linked one still, asked at a press', () => {
  const BASE = { bank: 'hash' };
  const compared = vi.fn();
  /** A folder drawn on the card. Two handles for one folder are two objects: only the browser can tell. */
  const shown = (name: string, isSameEntry = async (other: { name: string }) => (compared(), other.name === name)) => ({ name, isSameEntry }) as unknown as LinkedFolder;
  const stored = (handle: unknown, id: string | null) => {
    compared.mockClear();
    load.link = async () => ({ handle, id, base: BASE });
  };

  it('the same link is the same folder, with no need to compare the two', async () => {
    stored({ name: 'jobs' }, 'one');
    expect(await linkNow(shown('jobs'), 'one')).toEqual({ is: 'same', id: 'one', base: BASE });
    expect(compared).not.toHaveBeenCalled();
  });

  it('another link to the same folder is the same, with that link’s id and settled copies', async () => {
    for (const [now, before] of [['two', 'one'], ['two', null], [null, 'one'], [null, null]] as const) {
      stored({ name: 'jobs' }, now);
      expect(await linkNow(shown('jobs'), before)).toEqual({ is: 'same', id: now, base: BASE });
      expect(compared).toHaveBeenCalledTimes(1);
    }
  });

  it('another folder, none, and one the browser can’t compare are a change', async () => {
    stored({ name: 'other' }, 'two');
    expect(await linkNow(shown('jobs'), 'one')).toEqual({ is: 'changed' });
    expect(await linkNow(shown('jobs', () => Promise.reject(new Error('no'))), 'one')).toEqual({ is: 'changed' });
    // Two links with no id are never taken for one by that alone.
    stored({ name: 'other' }, null);
    expect(await linkNow(shown('jobs'), null)).toEqual({ is: 'changed' });
    for (const id of ['one', null]) {
      stored(undefined, id);
      expect(await linkNow(shown('jobs'), id)).toEqual({ is: 'changed' });
    }
  });

  it('a link that can’t be read is neither', async () => {
    load.link = () => Promise.reject(new Error('The read failed'));
    expect(await linkNow(shown('jobs'), 'one')).toEqual({ is: 'unread' });
  });
});

describe('the offer to clear the copies, before its code has loaded', () => {
  it('is a dialog that names the person from its first draw', () => {
    const offer: ClearOffer = { person: { name: 'Ana Okoro', addresses: [], byName: true }, folder: {} as ClearOffer['folder'] };
    const html = renderToStaticMarkup(createElement(ClearOfferDialog, { offer, onClose: () => {} }));
    expect(html).toMatch(/^<dialog /);
    expect(html).toContain('Clear the copies in your folder that still hold Ana Okoro?');
    expect(html).toContain('<p role="status"');
  });
});
