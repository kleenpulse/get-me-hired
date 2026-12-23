// Words typed just before the page goes: left in localStorage, and taken in at the next open. What a browser lets a
// closing page do is measured by hand; here is what is left, when, and what comes of it.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newApplicationRow } from '@/core/applications';
import { NOTES_MAX } from '@/core/lead';
import { buildSampleFinds } from '@/core/sample-leads';
import { fakeIndexedDb } from '@/fixtures/idb';
import { emptyData, FORMAT_VERSION, type AppData } from './data';
import { clearLeftNotes, LEFT_VERSION, leftNotes, takeIn, takeLeftNotes } from './left-notes';
import { owedNotes, type LeftNote } from './owed-notes';
import { loadData, loadSavedState, recordKey, saveData, takeOnce } from './storage';

const FOLDER = '2026-12-20-tidewater-engineer';
const [first, second] = buildSampleFinds(new Date('2026-12-20T09:00:00.000Z')).funding.map((lead) => ({ ...lead, sample: false, notes: '' }));
const row = newApplicationRow({ createdOn: '2026-12-20', company: 'Tidewater', role: 'Engineer', postingUrl: '', foundVia: 'other', folder: FOLDER });
const saved = (notes = '', appNotes?: string): AppData => ({
  ...emptyData(),
  revision: 7,
  leads: [{ ...first!, notes }, second!],
  applications: [{ row, extraFields: [], needsReview: [], ...(appNotes ? { notes: appNotes } : {}) }],
});

const onLead = (typed: string, from = ''): LeftNote => ({ home: { kind: 'lead', key: first!.key }, from, typed });
const onApplication = (typed: string, from = ''): LeftNote => ({ home: { kind: 'application', folder: FOLDER }, from, typed });
const left = (notes: LeftNote[], id = 'a', revision = 7) => ({ id, revision, notes });
const PREFIX = 'get-me-hired:left-notes:';

/** A stand-in for localStorage. */
function fakeLocalStorage(initial: Record<string, string> = {}) {
  const held = new Map(Object.entries(initial));
  return {
    held,
    get length() {
      return held.size;
    },
    key: (at: number) => [...held.keys()][at] ?? null,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
  };
}
const refuse = () => {
  throw new Error('storage is blocked');
};
const refusing = { length: 1, key: refuse, getItem: refuse, setItem: refuse, removeItem: refuse };

afterEach(() => vi.unstubAllGlobals());

describe('what the next open makes of the words left behind', () => {
  it('puts them on the lead and on the application', () => {
    const { data, news } = takeIn(saved(), [left([onLead('Call Ana'), onApplication('Sent on Monday')])]);
    expect(data!.leads.map((lead) => lead.notes)).toEqual(['Call Ana', '']);
    expect(data!.applications![0]!.notes).toBe('Sent on Monday');
    expect(news).toBeNull();
  });

  it('changes nothing when an ordinary save stored them after all', () => {
    const data = saved('Call Ana');
    const after = takeIn(data, [left([onLead('Call Ana')])]);
    expect(after.data).toBe(data);
    expect(after.news).toBeNull();
  });

  it('keeps both when the note was changed since, days later or not, and says so', () => {
    const { data, news } = takeIn({ ...saved('Bring the CV'), revision: 90 }, [left([onLead('Call Ana')])]);
    expect(data!.leads[0]!.notes).toBe('Bring the CV\n\nCall Ana');
    expect(news).toBe('both');
  });

  it('says that they are lost when the lead or the application is gone, or the note would be too long', () => {
    const none = { ...saved(), leads: [], applications: [] };
    expect(takeIn(none, [left([onLead('Call Ana')])])).toEqual({ data: none, news: 'theirs' });
    expect(takeIn(none, [left([onApplication('Call Ana')])])).toEqual({ data: none, news: 'theirs' });
    const full = saved('x'.repeat(NOTES_MAX));
    expect(takeIn(full, [left([onLead('Call Ana')])])).toEqual({ data: full, news: 'theirs' });
  });

  it('says that words were lost, also when others were joined after or before them', () => {
    const lost: LeftNote = { home: { kind: 'lead', key: 'gone' }, from: '', typed: 'x' };
    expect(takeIn(saved('Bring the CV'), [left([lost, onLead('Call Ana')])]).news).toBe('theirs');
    expect(takeIn(saved('Bring the CV'), [left([onLead('Call Ana'), lost])]).news).toBe('theirs');
  });

  it('says that a note was joined, also when the words after it simply landed', () => {
    expect(takeIn(saved('Bring the CV'), [left([onLead('Call Ana'), onApplication('Sent')])]).news).toBe('both');
  });

  it('takes two pages’ words for one note, one after the other', () => {
    const { data, news } = takeIn(saved('Old'), [left([onLead('Old\nCall Ana', 'Old')]), left([onLead('Old\nSend the CV', 'Old')], 'b')]);
    expect(data!.leads[0]!.notes).toBe('Old\nCall Ana\nSend the CV');
    expect(news).toBe('both');
  });

  it('drops them unsaid when everything was deleted since: no data, or data saved fewer times than their page had seen', () => {
    expect(takeIn(null, [left([onLead('Call Ana')])])).toEqual({ data: null, news: null });
    const since = { ...saved(), revision: 6 };
    const after = takeIn(since, [left([onLead('Call Ana')])]);
    expect(after.data).toBe(since);
    expect(after.news).toBeNull();
  });
});

describe('leaving words behind as the page goes', () => {
  let storage: ReturnType<typeof fakeLocalStorage>;
  beforeEach(() => {
    storage = fakeLocalStorage();
    vi.stubGlobal('localStorage', storage);
  });
  const records = () => [...storage.held.values()].map((text) => JSON.parse(text) as Record<string, unknown>);

  it('leaves what is owed, over what each note held before, with the revision given', () => {
    leftNotes().leave([onLead('Call Ana', 'Old')], 41);
    expect([...storage.held.keys()]).toEqual([expect.stringMatching(/^get-me-hired:left-notes:[a-z0-9]{8,}$/)]);
    expect(records()).toEqual([{ version: 1, id: expect.any(String) as string, revision: 41, notes: [onLead('Call Ana', 'Old')] }]);
  });

  it('leaves nothing when nothing is owed', () => {
    leftNotes().leave([], 7);
    expect(storage.held.size).toBe(0);
  });

  it('writes over its own record, with a new id each time, and never over another page’s', () => {
    const [one, two] = [leftNotes(), leftNotes()];
    one.leave([onLead('one')], 7);
    const before = records()[0]!.id;
    one.leave([onLead('one'), onApplication('two')], 7);
    expect(records()).toHaveLength(1);
    expect(records()[0]!.notes).toHaveLength(2);
    expect(records()[0]!.id).not.toBe(before);
    two.leave([onLead('three')], 7);
    expect(records()).toHaveLength(2);
  });

  it('removes its record when the page comes back, and its words are its own to save', () => {
    const page = leftNotes();
    leftNotes().leave([onLead('another page’s')], 7);
    page.leave([onLead('x')], 7);
    expect(page.back()).toBe('mine');
    expect(records()).toHaveLength(1);
    expect(records()[0]!.notes).toEqual([onLead('another page’s')]);
  });

  it('says so when another tab took them in meanwhile, once', () => {
    const page = leftNotes();
    page.leave([onLead('x')], 7);
    storage.held.clear();
    expect(page.back()).toBe('taken');
    // Back again with nothing left since: what is owed now was typed after.
    expect(page.back()).toBe('mine');
  });

  it('leaves its next words under a new key each time it comes back, whoever has its last ones', () => {
    const page = leftNotes();
    const keys = () => [...storage.held.keys()];
    leftNotes().leave([onLead('another page’s')], 7);
    const [other] = keys();
    page.leave([onLead('one')], 7);
    const first = keys()[1]!;
    // The first round: its record is still there, so back() removes that one and no other.
    expect(page.back()).toBe('mine');
    expect(keys()).toEqual([other]);
    page.leave([onLead('two')], 7);
    const second = keys()[1]!;
    // The second: another tab took it in. That is judged by the key it was left under.
    storage.held.delete(second);
    expect(page.back()).toBe('taken');
    page.leave([onLead('three')], 7);
    const third = keys()[1]!;
    expect(new Set([other, first, second, third]).size).toBe(4);
    // A remove of the old keys that comes late ends nothing.
    storage.removeItem(first);
    storage.removeItem(second);
    expect(records().map(({ notes }) => notes)).toEqual([[onLead('another page’s')], [onLead('three')]]);
    clearLeftNotes();
    expect(keys()).toEqual([]);
  });

  it('keeps its key while it goes: the boxes, then the page, write over one record', () => {
    const page = leftNotes();
    page.leave([onLead('one')], 7);
    const [key] = storage.held.keys();
    page.leave([onLead('one'), onApplication('two')], 7);
    expect([...storage.held.keys()]).toEqual([key]);
    // Nothing left, nothing decided: the key stays its own.
    const quiet = leftNotes();
    expect(quiet.back()).toBe('mine');
  });

  it('its words stay its own when it left nothing, or could not', () => {
    expect(leftNotes().back()).toBe('mine');
    vi.stubGlobal('localStorage', refusing);
    const page = leftNotes();
    expect(() => page.leave([onLead('x')], 7)).not.toThrow();
    expect(page.back()).toBe('mine');
  });

  it('a read that is refused on the way back throws nothing', () => {
    const page = leftNotes();
    page.leave([onLead('x')], 7);
    vi.stubGlobal('localStorage', refusing);
    expect(page.back()).toBe('mine');
  });

  it('Delete everything removes every page’s, and nothing else', () => {
    storage.held.set('get-me-hired:display', '{}');
    storage.held.set(`${PREFIX}newer`, '{"version":9}');
    leftNotes().leave([onLead('one')], 7);
    leftNotes().leave([onLead('two')], 7);
    clearLeftNotes();
    expect([...storage.held.keys()]).toEqual(['get-me-hired:display']);
    vi.stubGlobal('localStorage', refusing);
    expect(() => clearLeftNotes()).not.toThrow();
  });

  it('what is owed: the words, over what the note held before the first of them', () => {
    const owed = owedNotes();
    const data = saved('Old');
    const home = { kind: 'lead', key: first!.key } as const;
    const one = owed.typed(data, home, 'Old, call', 'Old').change(data);
    owed.typed(one, home, 'Old, call Ana', 'Old, call');
    expect(owed.all()).toEqual([onLead('Old, call Ana', 'Old')]);
    owed.stored(one);
    expect(owed.all()).toHaveLength(1);
    owed.clear();
    expect(owed.all()).toEqual([]);
  });
});

describe('taking them in, once', () => {
  let fake: ReturnType<typeof fakeIndexedDb>;
  let storage: ReturnType<typeof fakeLocalStorage>;
  const record = (notes: LeftNote[], id = 'a', revision = 7) => JSON.stringify({ version: LEFT_VERSION, id, revision, notes });
  const setUp = (records: Record<string, unknown>, waiting: Record<string, string>) => {
    fake = fakeIndexedDb(records);
    storage = fakeLocalStorage(Object.fromEntries(Object.entries(waiting).map(([key, text]) => [PREFIX + key, text])));
    vi.stubGlobal('indexedDB', fake.factory);
    vi.stubGlobal('IDBKeyRange', fake.keyRange);
    vi.stubGlobal('localStorage', storage);
  };
  const stored = () => fake.records.get('data') as AppData;
  const taken = () => fake.records.get('left-notes-taken');
  const waiting = () => [...storage.held.keys()].map((key) => key.replace(PREFIX, ''));
  const application = { folder: FOLDER, posting: { text: 'We need an engineer.' }, writtenAt: 3 };

  it('doesn’t open the store when no page left words', async () => {
    setUp({ data: saved() }, {});
    storage.held.set('get-me-hired:display', '{}');
    expect(await takeLeftNotes()).toEqual({ wrote: false, news: null });
    expect(fake.transactions()).toBe(0);
  });

  it('writes the data one revision on with the ids it took, and removes the record', async () => {
    setUp({ data: saved() }, { x: record([onLead('Call Ana')]) });
    expect(await takeLeftNotes()).toEqual({ wrote: true, news: null });
    expect(stored().leads[0]!.notes).toBe('Call Ana');
    expect(stored().revision).toBe(8);
    expect(taken()).toEqual(['a']);
    expect(waiting()).toEqual([]);
  });

  it('takes them once: another tab that read the record too, or a browser that stopped before it was removed', async () => {
    const text = record([onLead('Call Ana Monday', 'Call Ana')]);
    setUp({ data: saved('Call Ana') }, { x: text });
    expect(await takeLeftNotes()).toEqual({ wrote: true, news: null });
    // The note went on, and the record is there again: put on once more, "Monday" would be in the note twice.
    storage.held.set(`${PREFIX}x`, text);
    fake.records.set('data', { ...stored(), leads: [{ ...stored().leads[0]!, notes: 'Call Ana Monday 3pm' }] });
    expect(await takeLeftNotes()).toEqual({ wrote: false, news: null });
    expect(stored().leads[0]!.notes).toBe('Call Ana Monday 3pm');
    expect(waiting()).toEqual([]);
  });

  it('the id is kept also when there was nothing to put on, so a loss is said once', async () => {
    setUp({ data: { ...saved(), leads: [] } }, { x: record([onLead('Call Ana')]) });
    const before = stored();
    expect(await takeLeftNotes()).toEqual({ wrote: false, news: 'theirs' });
    expect(stored()).toBe(before);
    expect(taken()).toEqual(['a']);
    storage.held.set(`${PREFIX}x`, record([onLead('Call Ana')]));
    expect(await takeLeftNotes()).toEqual({ wrote: false, news: null });
  });

  it('keeps the last hundred ids', async () => {
    const old = Array.from({ length: 100 }, (_, at) => `old${at}`);
    setUp({ data: saved(), 'left-notes-taken': old }, { x: record([onLead('Call Ana')]) });
    await takeLeftNotes();
    expect(taken()).toEqual([...old.slice(1), 'a']);
  });

  it('leaves a record its page has written again since', async () => {
    setUp({ data: saved() }, { x: record([onLead('Call Ana')]) });
    const taking = takeLeftNotes();
    storage.held.set(`${PREFIX}x`, record([onLead('Call Ana Monday', 'Call Ana')], 'b'));
    await taking;
    expect(waiting()).toEqual(['x']);
    await takeLeftNotes();
    expect(stored().leads[0]!.notes).toBe('Call Ana Monday');
    expect(waiting()).toEqual([]);
  });

  it('stamps the format as a save does: the first note on an application makes it 5', async () => {
    setUp({ [recordKey(FOLDER)]: application }, { x: record([onApplication('Sent on Monday')], 'a', 1) });
    await saveData(saved(), 0);
    expect(stored().formatVersion).toBeLessThan(5);
    await takeLeftNotes();
    expect(stored().applications![0]!.notes).toBe('Sent on Monday');
    expect(stored().formatVersion).toBe(5);
    // An ordinary save of the same contents stores the same thing, but for the revision.
    const after = structuredClone(stored());
    await saveData((await loadData())!, 2);
    expect({ ...stored(), revision: 0 }).toEqual({ ...after, revision: 0 });
  });

  it('keeps storage’s own list of the records with a CV version, and the format it needs', async () => {
    const withCv = { ...application, cv: { kept: true } };
    setUp({ data: { ...saved(), formatVersion: 7, cvFolders: [FOLDER] }, [recordKey(FOLDER)]: withCv }, { x: record([onLead('Call Ana')]) });
    await takeLeftNotes();
    expect(stored().leads[0]!.notes).toBe('Call Ana');
    expect(stored().cvFolders).toEqual([FOLDER]);
    expect(stored().formatVersion).toBe(7);
    expect(fake.records.get(recordKey(FOLDER))).toEqual(withCv);
  });

  it('after Delete everything the store stays empty, and the record goes', async () => {
    setUp({}, { x: record([onLead('Call Ana')]) });
    expect(await takeLeftNotes()).toEqual({ wrote: false, news: null });
    expect(fake.records.size).toBe(0);
    expect(waiting()).toEqual([]);
  });

  it('leaves everything alone when the data is in a newer format', async () => {
    setUp({ data: { ...saved(), formatVersion: FORMAT_VERSION + 1 } }, { x: record([onLead('Call Ana')]) });
    const before = stored();
    expect(await takeLeftNotes()).toEqual({ wrote: false, news: null });
    expect(stored()).toBe(before);
    expect(taken()).toBeUndefined();
    expect(waiting()).toEqual(['x']);
  });

  it('leaves a newer app’s record where it is, still takes the others, and removes damaged ones unread', async () => {
    const whole = { version: LEFT_VERSION, id: 'z', revision: 7, notes: [onLead('damaged')] };
    const note = onLead('damaged');
    const damaged = [
      '',
      '{not json',
      'null',
      '"junk"',
      JSON.stringify({ ...whole, version: undefined }),
      JSON.stringify({ ...whole, version: 0 }),
      JSON.stringify({ ...whole, id: 4 }),
      JSON.stringify({ ...whole, revision: undefined }),
      JSON.stringify({ ...whole, notes: 'x' }),
      JSON.stringify({ ...whole, notes: [note, null] }),
      JSON.stringify({ ...whole, notes: [{ home: note.home, from: '' }] }),
      JSON.stringify({ ...whole, notes: [{ home: note.home, typed: 'x' }] }),
      JSON.stringify({ ...whole, notes: [{ from: '', typed: 'x' }] }),
      JSON.stringify({ ...whole, notes: [{ ...note, home: { kind: 'lead' } }] }),
      JSON.stringify({ ...whole, notes: [{ ...note, home: { kind: 'application', key: 'x' } }] }),
      JSON.stringify({ ...whole, notes: [{ ...note, home: { kind: 'bank', key: 'x' } }] }),
    ];
    setUp({ data: saved() }, {
      newer: JSON.stringify({ version: LEFT_VERSION + 1, words: 'other' }),
      x: record([onLead('Call Ana')]),
      ...Object.fromEntries(damaged.map((text, at) => [`bad${at}`, text])),
    });
    expect(await takeLeftNotes()).toEqual({ wrote: true, news: null });
    expect(stored().leads[0]!.notes).toBe('Call Ana');
    expect(waiting()).toEqual(['newer']);
    // Alone, a newer record doesn't even open the store.
    const before = fake.transactions();
    await takeLeftNotes();
    expect(fake.transactions()).toBe(before);
  });

  it('one that is stopped changes nothing: the record waits for the next open', async () => {
    setUp({ data: saved() }, { x: record([onLead('Call Ana')]) });
    const before = stored();
    vi.stubGlobal('indexedDB', {
      open: () => {
        const request = fake.factory.open();
        const { transaction } = request.result;
        request.result = {
          ...request.result,
          transaction: () => {
            const made = transaction();
            setTimeout(() => made.abort(), 1);
            return made;
          },
        };
        return request;
      },
    });
    await expect(takeLeftNotes()).rejects.toThrow('stopped');
    expect(stored()).toBe(before);
    expect(taken()).toBeUndefined();
    expect(waiting()).toEqual(['x']);
  });

  it('rejects where storage is refused, for the caller to open the app as without it', async () => {
    vi.stubGlobal('localStorage', refusing);
    await expect(takeLeftNotes()).rejects.toThrow('blocked');
  });

  it('a list that isn’t one counts as empty', async () => {
    setUp({ data: saved(), 'left-notes-taken': 'junk' }, {});
    expect(await takeOnce(['a'], (data, fresh) => ({ data, news: [...fresh] }))).toEqual({ wrote: false, news: ['a'] });
    expect(taken()).toEqual(['a']);
  });

  it('nothing of it is read for a backup', async () => {
    setUp({ data: saved(), [recordKey(FOLDER)]: application, 'left-notes-taken': ['a'] }, { x: record([onLead('Call Ana')]) });
    const state = await loadSavedState();
    expect(state.records.map((one) => one.folder)).toEqual([FOLDER]);
    expect(JSON.stringify(state)).not.toMatch(/Call Ana|taken/);
  });
});

describe('the wiring (it needs a browser: these hold only where each step stands)', () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const state = source('./state.tsx');
  const inOrder = (text: string, ...parts: string[]) => {
    let at = -1;
    for (const part of parts) {
      const next = text.indexOf(part, at + 1);
      expect(next, part).toBeGreaterThan(at);
      at = next;
    }
  };

  it('they are taken in before the first read, once per page load, and a take that fails doesn’t stop the app opening', () => {
    inOrder(state, 'takenIn.current ??= takeLeftNotes().then(', 'if (taken.wrote', "tabs.postMessage('saved');", 'return taken.news;', '() => null,', 'takenIn.current\n      .then((cameOfIt)', 'return loadData();', 'tabSync.start(saved)', 'tellNotes(news);');
    expect(state.match(/takeLeftNotes\(/g)).toHaveLength(1);
  });

  it('a closing page leaves its words, those handed over already too, and starts no save', () => {
    expect(state).toContain("window.addEventListener('pagehide', leaveOwed);");
    expect(state).toContain("leaveNotes: (key, notes, from) => typeNotes({ kind: 'lead', key }, notes, from, leaveOwed),");
    expect(state).toContain("leaveApplicationNotes: (folder, notes, from) => typeNotes({ kind: 'application', folder }, notes, from, leaveOwed),");
    expect(state).toMatch(/const leaveOwed = useCallback\(\(\) => \{\n\s+if \(canSave\.current\) left\.leave\(typedNotes\.current\.all\(\), tabSync\.currentRevision\(\)\);\n\s+\}, /);
  });

  it('a page that comes back saves its words, or forgets them when another tab took them, and reads again', () => {
    inOrder(state, 'if (!event.persisted) return;', "if (left.back() === 'mine') {", 'setData((current) => typedNotes.current.again(current));', 'return;', 'typedNotes.current.clear();', 'void readAgain().catch(() => {});', "window.addEventListener('pageshow', onBack);");
  });

  it('Delete everything removes what was left, and only once the store is cleared', () => {
    inOrder(state, 'await tabSync.clear(savingOffRef.current ? async () => {} : clearData);', 'clearLeftNotes();');
    expect(state).toMatch(/const startOver = useCallback\([^\n]*\n\s+huntControl\.current\?\.abort\(\);\n\s+typedNotes\.current\.clear\(\);/);
  });

  it('both boxes leave their words on pagehide, and save when the page is hidden', () => {
    const hook = source('./use-notes.ts');
    expect(hook).toContain('const onHide = () => saver.current?.leave();');
    expect(hook).toContain("if (document.visibilityState === 'hidden') saver.current?.flush();");
    expect(hook).toContain("document.addEventListener('visibilitychange', onHidden);");
    expect(hook).toContain("document.removeEventListener('visibilitychange', onHidden);");
    expect(source('../components/LeadCard.tsx')).toContain('(notes, from) => actions.leaveNotes(key, notes, from),');
    expect(source('./screens/Applications.tsx')).toContain('(notes, from) => actions.leaveApplicationNotes(folder, notes, from),');
  });
});
