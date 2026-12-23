import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearOfferDialog, type ClearOffer } from '@/components/ClearOffer';
import { canLinkFolder, linkedFolder } from './linked-folder';

const load = vi.hoisted(() => ({ handle: async (): Promise<unknown> => null }));
vi.mock('./storage', () => ({ loadFolderHandle: () => load.handle() }));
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

describe('the offer to clear the copies, before its code has loaded', () => {
  it('is a dialog that names the person from its first draw', () => {
    const offer: ClearOffer = { person: { name: 'Ana Okoro', addresses: [], byName: true }, folder: {} as ClearOffer['folder'] };
    const html = renderToStaticMarkup(createElement(ClearOfferDialog, { offer, onClose: () => {} }));
    expect(html).toMatch(/^<dialog /);
    expect(html).toContain('Clear the copies in your folder that still hold Ana Okoro?');
    expect(html).toContain('<p role="status"');
  });
});
