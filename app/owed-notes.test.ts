import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newApplicationRow } from '@/core/applications';
import { NOTES_MAX, type Lead } from '@/core/lead';
import { emptyData, type AppData } from './data';
import { meetNotes, onlyNotesChanged, owedNotes, type NoteHome } from './owed-notes';
import { revisionOf, StaleDataError } from './storage';
import { needsRekey, TabSync, type SyncStorage } from './tab-sync';

const met = (held: string, from: string, typed: string) => {
  const { notes, news } = meetNotes(held, from, typed);
  return [notes, news];
};

describe('typed words meet the note as it is now', () => {
  it('nobody else changed it: the typed words', () => {
    expect(met('Old', 'Old', 'New text')).toEqual(['New text', null]);
    expect(met('Old', 'Old', '')).toEqual(['', null]);
    expect(met('Same', 'Old', 'Same')).toEqual(['Same', null]);
  });

  it('another tab changed it: both, theirs first, and it is said', () => {
    expect(met('Theirs.', '', 'Mine.')).toEqual(['Theirs.\n\nMine.', 'both']);
    expect(met('Theirs.', 'Old', 'New text')).toEqual(['Theirs.\n\nNew text', 'both']);
  });

  it('the typed words hold all of theirs: the typed words', () => {
    expect(met('Call Bo', 'Call', 'Call Bo at 5')).toEqual(['Call Bo at 5', null]);
  });

  it('they emptied it and I added to it: my words stay, with nothing to say, since none are lost', () => {
    expect(met('', 'Old', 'Old plus')).toEqual(['Old plus', null]);
  });

  it('theirs holds mine as whole lines: theirs, and it is said only when I had taken something out', () => {
    expect(met('A\nB\nC', 'A', 'A\nB')).toEqual(['A\nB\nC', null]);
    expect(met('X\nA\nC', 'A\nB', 'A')).toEqual(['X\nA\nC', 'theirs']);
  });

  it('they only added lines below: mine, then their lines, and the old text is there once', () => {
    expect(met('Call Bo.\n\nAsk about pay.', 'Call Bo.', 'Call Bo on Friday.')).toEqual(['Call Bo on Friday.\n\nAsk about pay.', 'both']);
    // What I took out stays out.
    expect(met('A\nB\nC', 'A\nB', 'A')).toEqual(['A\nC', 'both']);
    expect(met('A\nB', 'A', '')).toEqual(['B', 'both']);
    // I already hold all of theirs.
    expect(met('A\nB', 'A', 'A\nB\nC')).toEqual(['A\nB\nC', null]);
  });

  it('I only added lines below, and they changed the rest: theirs, then my lines', () => {
    expect(met('Call Bo on Friday.', 'Call Bo.', 'Call Bo.\n\nAsk about pay.')).toEqual(['Call Bo on Friday.\n\nAsk about pay.', 'both']);
  });

  it('both added a line to a long note: both lines fit, since the note itself is there once', () => {
    const long = 'word '.repeat(567).trimEnd();
    expect(long.length).toBeGreaterThan(NOTES_MAX / 2);
    expect(met(`${long}\nOTHER`, long, `${long}\nMINE`)).toEqual([`${long}\nOTHER\nMINE`, 'both']);
  });

  it('one change in each tab: every line nobody changed is there once, every new line too (2,000 seeded meetings)', () => {
    let seed = 11;
    const pick = (count: number) => (seed = (seed * 48271) % 2147483647) % count;
    const from = Array.from({ length: 6 }, (_, at) => `old${at}`);
    const changed = (name: string) => {
      const at = pick(from.length);
      const gone = pick(3);
      return { lines: [...from.slice(0, at), ...Array.from({ length: pick(3) }, (_, n) => name + n), ...from.slice(at + gone)], at, gone };
    };
    for (let round = 0; round < 2000; round += 1) {
      const [theirs, mine] = [changed('theirs'), changed('mine')];
      const [held, typed] = [theirs.lines.join('\n'), mine.lines.join('\n')];
      const { notes, news } = meetNotes(held, from.join('\n'), typed);
      const story = JSON.stringify({ held, typed, notes, news });
      const times = (line: string) => notes.split('\n').filter((one) => one === line).length;
      for (const line of theirs.lines.filter((one) => one.startsWith('theirs'))) expect(times(line), story).toBe(1);
      if (news !== 'theirs') for (const line of mine.lines.filter((one) => one.startsWith('mine'))) expect(times(line), story).toBe(1);
      const [first, last] = [Math.min(theirs.at, mine.at), Math.max(theirs.at + theirs.gone, mine.at + mine.gone)];
      for (const [at, line] of from.entries()) if (at < first || at >= last) expect(times(line), story).toBe(1);
      // A line one side took out stays out, unless one text holds all of the other: then that text stands as it is.
      const apart = theirs.at + theirs.gone <= mine.at || mine.at + mine.gone <= theirs.at;
      if (apart && !typed.includes(held) && !held.includes(typed)) for (const [at, line] of from.entries()) expect(times(line), story).toBe(theirs.lines.includes(line) && mine.lines.includes(line) ? 1 : 0);
    }
  });

  it('both went on from the last word: the old text once, then theirs, then mine', () => {
    expect(met('Met them. Ask about pay.', 'Met them.', 'Met them. Call Friday.')).toEqual(['Met them. Ask about pay.\n\nCall Friday.', 'both']);
  });

  it('a word made longer is a change, not an addition, on either side: both whole', () => {
    expect(met('Call Bo', 'Call', 'Callers')).toEqual(['Call Bo\n\nCallers', 'both']);
    expect(met('Callers', 'Call', 'Call Bo')).toEqual(['Callers\n\nCall Bo', 'both']);
  });

  it('a word that only happens to be inside theirs is kept as its own', () => {
    expect(met('Call Bo at 5', '', '5')).toEqual(['Call Bo at 5\n\n5', 'both']);
  });

  it('I emptied it and they changed it: theirs, and it is said', () => {
    expect(met('Theirs.', 'Old', '')).toEqual(['Theirs.', 'theirs']);
  });

  it('what I typed over still ends the note: only that end changes, so words typed on are not doubled', () => {
    expect(met('A\n\nB', 'B', 'B more')).toEqual(['A\n\nB more', null]);
    expect(met('A\n\nB', 'B', '')).toEqual(['A', null]);
    // Only as lines of its own.
    expect(met('Call Bo', 'Bo', 'Ann')).toEqual(['Call Bo\n\nAnn', 'both']);
    // Below it too: "B more" typed over the "B" this tab saved, when their line came after it.
    expect(met('B\nA', 'B', 'B more')).toEqual(['B more\nA', 'both']);
  });

  it('loses no added word without saying so, whatever each side did (2,000 seeded meetings)', () => {
    let seed = 7;
    const pick = (count: number) => (seed = (seed * 48271) % 2147483647) % count;
    const edited = (from: string, name: string) => {
      const lines = from.split('\n');
      for (let step = 0; step <= pick(3); step += 1) {
        const at = pick(lines.length);
        const word = `${name}${step}`;
        const how = pick(5);
        if (how === 0) lines.unshift(word, '');
        else if (how === 1) lines.push(word);
        else if (how === 2) lines[lines.length - 1] += ` ${word}`;
        else if (how === 3) lines[at] = word;
        else lines.splice(at, 1);
      }
      return lines.join('\n').trimEnd();
    };
    const words = (text: string) => text.split(/\s+/).filter(Boolean);
    for (let round = 0; round < 2000; round += 1) {
      const from = Array.from({ length: pick(4) }, (_, at) => `old${at}`).join('\n');
      const [held, typed] = [edited(from, 'theirs'), edited(from, 'mine')];
      const { notes, news } = meetNotes(held, from, typed);
      const [result, story] = [words(notes), JSON.stringify({ from, held, typed, notes, news })];
      for (const word of words(held)) if (word.startsWith('theirs')) expect(result, story).toContain(word);
      if (news !== 'theirs') for (const word of words(typed)) if (word.startsWith('mine')) expect(result, story).toContain(word);
      expect(notes.length, story).toBeLessThanOrEqual(held.length + typed.length + 2);
    }
  });

  it('a note one side wrote anew, as long as the old one, is no addition: both whole', () => {
    expect(meetNotes('Rang Bo', 'Call', 'Call Ann')).toEqual({ notes: 'Rang Bo\n\nCall Ann', news: 'both' });
    expect(meetNotes('Call Ann', 'Call', 'Rang Bo')).toEqual({ notes: 'Call Ann\n\nRang Bo', news: 'both' });
  });

  it('each tab changed other lines of the note: each change in its own place, and no line twice', () => {
    const old = ['One', 'Two', 'Three', 'Four', 'Five'];
    const but = (at: number, ...lines: string[]) => [...old.slice(0, at), ...lines, ...old.slice(at + 1)].join('\n');
    const from = old.join('\n');
    expect(meetNotes(but(1, 'Two!'), from, but(3, 'Four?'))).toEqual({ notes: 'One\nTwo!\nThree\nFour?\nFive', news: 'both' });
    expect(meetNotes(but(3, 'Four!'), from, but(1, 'Two?'))).toEqual({ notes: 'One\nTwo?\nThree\nFour!\nFive', news: 'both' });
    // Next to each other, and lines taken out.
    expect(meetNotes(but(1, 'Two!'), from, but(2, 'Three?'))).toEqual({ notes: 'One\nTwo!\nThree?\nFour\nFive', news: 'both' });
    expect(meetNotes(but(1), from, but(2))).toEqual({ notes: 'One\nFour\nFive', news: 'both' });
    expect(meetNotes(but(0), from, but(4))).toEqual({ notes: 'Two\nThree\nFour', news: 'both' });
  });

  it('both changed the same line of a note: that line twice, theirs first, and the rest once', () => {
    expect(meetNotes('One\nTwo!\nThree', 'One\nTwo\nThree', 'One\nTwo?\nThree')).toEqual({ notes: 'One\nTwo!\n\nTwo?\nThree', news: 'both' });
    expect(meetNotes('One\nTwo. Theirs.\nThree', 'One\nTwo.\nThree', 'One\nTwo. Mine.\nThree')).toEqual({
      notes: 'One\nTwo. Theirs.\n\nMine.\nThree',
      news: 'both',
    });
  });

  it('the changes only partly overlap: each side keeps its lines there whole, theirs first', () => {
    expect(meetNotes('One\nTwo!\nThree!\nFour\nFive', 'One\nTwo\nThree\nFour\nFive', 'One\nTwo\nThree?\nFour?\nFive')).toEqual({
      notes: 'One\nTwo!\nThree!\nFour\n\nTwo\nThree?\nFour?\nFive',
      news: 'both',
    });
  });

  it('a line they wrote again is a line of its own', () => {
    expect(meetNotes('Ring\nRing', 'Ring', 'Bo')).toEqual({ notes: 'Bo\nRing', news: 'both' });
  });

  it('one side took a line out that the other changed: the changed line stays', () => {
    expect(meetNotes('One\nThree', 'One\nTwo\nThree', 'One\nTwo, and more\nThree').notes).toBe('One\nTwo, and more\nThree');
    expect(meetNotes('One\nTwo, and more\nThree', 'One\nTwo\nThree', 'One\nThree')).toEqual({ notes: 'One\nTwo, and more\nThree', news: 'theirs' });
  });

  it('typed, and taken back to what it was before the save: their note is left alone', () => {
    expect(meetNotes('Something else.', 'Mine.', 'Mine.')).toEqual({ notes: 'Something else.', news: null });
  });

  it('nothing typed over an empty note loses nothing, so nothing is said', () => {
    expect(meetNotes('Theirs.', '', '')).toEqual({ notes: 'Theirs.', news: null });
  });

  it('both together are too long for a note: theirs, and it is said', () => {
    const theirs = 'a'.repeat(NOTES_MAX - 6);
    expect(met(theirs, '', 'Mine')).toEqual([`${theirs}\n\nMine`, 'both']);
    expect(met(theirs, '', 'Mine.')).toEqual([theirs, 'theirs']);
    expect(met(`${'a'.repeat(NOTES_MAX - 3)}\n\nB`, 'B', 'Be')).toEqual([`${'a'.repeat(NOTES_MAX - 3)}\n\nB`, 'theirs']);
    expect(met(`Old\n${theirs}`, 'Old', 'Old, and more')).toEqual([`Old\n${theirs}`, 'theirs']);
  });
});

const lead = (key: string, notes = '') => ({ key, notes, status: 'new' }) as unknown as Lead;
const FOLDER = '2026-12-20-acme-engineer';
const row = (folder = FOLDER) => newApplicationRow({ createdOn: '2026-12-20', company: 'Acme', role: 'Engineer', postingUrl: '', foundVia: 'other', folder });
const A: NoteHome = { kind: 'lead', key: 'a' };
const B: NoteHome = { kind: 'lead', key: 'b' };
const APP: NoteHome = { kind: 'application', folder: FOLDER };

const start = (notes = ''): AppData => ({
  ...emptyData(),
  revision: 1,
  leads: [lead('a', notes), lead('b')],
  applications: [{ row: row(), extraFields: [], needsReview: [], ...(notes ? { notes } : {}) }],
});
const noteOf = (data: AppData, home: NoteHome) =>
  home.kind === 'lead' ? data.leads.find((one) => one.key === home.key)?.notes : data.applications?.find((one) => one.row.folder === home.folder)?.notes;
const withLeadNote = (data: AppData, notes: string): AppData => ({ ...data, leads: data.leads.map((one) => (one.key === 'a' ? { ...one, notes } : one)) });
const withTarget = (data: AppData, dailyTarget: number): AppData => ({ ...data, settings: { ...data.settings, dailyTarget } });

/** One tab wired as state.tsx wires it, over a store another tab saves to. Each change is run twice, as React may. */
function tab(first: AppData) {
  let record = first;
  /** Whether each save to come fails. One not listed doesn't. */
  let fails: boolean[] = [];
  let hold: Promise<void> = Promise.resolve();
  const storage: SyncStorage = {
    load: async () => record,
    save: async (data, base) => {
      await hold;
      if (fails.shift()) throw new Error('The save failed');
      if (revisionOf(record) !== base) throw new StaleDataError();
      record = { ...data, revision: base + 1 };
      return base + 1;
    },
  };
  const notes = owedNotes();
  const noteCopies = new WeakSet<AppData>();
  const said: string[] = [];
  let lastWriteFailed = false;
  let writes = Promise.resolve();
  const sync = new TabSync(storage, {
    replace: (read) => {
      const { data, news } = notes.onto(read);
      loaded = read;
      shown = data;
      if (news) said.push(news);
      save();
    },
    dropped: (copy) => {
      if (!noteCopies.has(copy) || lastWriteFailed) said.push('dropped');
    },
    newer: () => said.push('newer'),
    restore: (own) => {
      loaded = own;
      shown = notes.again(own);
      save();
    },
  });
  let shown = sync.start(first)!;
  let loaded = shown;
  const keep = (copy: AppData, writing: Promise<string>) => {
    const done = writing.then((outcome) => {
      if (outcome === 'saved') {
        lastWriteFailed = false;
        notes.stored(copy);
      } else if (outcome === 'failed') lastWriteFailed = true;
    });
    writes = writes.then(() => done);
  };
  const save = () => {
    if (shown === loaded) return;
    if (onlyNotesChanged(loaded, shown)) noteCopies.add(shown);
    loaded = shown;
    keep(shown, sync.write(shown));
  };
  const change = (make: (data: AppData) => AppData) => {
    make(shown);
    shown = make(shown);
    save();
  };
  return {
    sync,
    said,
    shown: () => shown,
    record: () => record,
    change,
    /** The user typed `typed` over `from`, and the box saves it. Gives what the note became. */
    type: (home: NoteHome, typed: string, from: string) => {
      const edit = notes.typed(shown, home, typed, from);
      change(edit.change);
      if (edit.news) said.push(edit.news);
      return edit.notes;
    },
    /** A change that takes itself back when it isn't saved (TakeBack). */
    changeOrTakeBack: (make: (data: AppData) => AppData) => {
      const to = shown;
      shown = make(shown);
      const unstored = loaded !== to;
      loaded = shown;
      keep(shown, sync.write(shown, undefined, { to, unstored }));
    },
    clear: () => notes.clear(),
    otherTabSaves: (make: (data: AppData) => AppData) => {
      record = { ...make(record), revision: revisionOf(record) + 1 };
    },
    failSaves: (...next: boolean[]) => {
      fails = next;
    },
    /** Holds this tab's saves until the function given back is called. */
    holdSaves: () => {
      let release = () => {};
      hold = new Promise((done) => {
        release = done;
      });
      return () => release();
    },
    /** Until no write is waiting, those made meanwhile too. */
    settled: async () => {
      for (let seen: unknown = null; seen !== writes; ) {
        seen = writes;
        await writes;
      }
    },
  };
}

describe('typed notes are owed until a write stores them (NFR-7)', () => {
  it.each([A, APP])('another tab saved first: they are put on its data, saved, and nothing is said (%o)', async (home) => {
    const t = tab(start());
    t.otherTabSaves((data) => withTarget(data, 9));
    expect(t.type(home, 'Mine.', '')).toBe('Mine.');
    await t.settled();
    expect(noteOf(t.record(), home)).toBe('Mine.');
    expect(noteOf(t.shown(), home)).toBe('Mine.');
    expect(t.record().settings.dailyTarget).toBe(9);
    expect(t.said).toEqual([]);
    expect(t.record()).not.toHaveProperty('tabNotes');
  });

  it('refused twice, by two saves', async () => {
    const t = tab(start());
    const release = t.holdSaves();
    t.otherTabSaves((data) => withTarget(data, 9));
    t.type(A, 'Mine.', '');
    release();
    // The second save of the other tab lands between the read and the save that follows it.
    const load = t.sync.run(async () => t.otherTabSaves((data) => withTarget(data, 11)));
    await load;
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('Mine.');
    expect(t.record().settings.dailyTarget).toBe(11);
    expect(t.said).toEqual([]);
  });

  it('refused twice under words another tab put above: they are not doubled', async () => {
    const t = tab(start('B'));
    t.otherTabSaves((data) => withLeadNote(data, 'A\n\nB'));
    t.type(A, 'C', 'B');
    void t.sync.run(async () => t.otherTabSaves((data) => withTarget(data, 11)));
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('A\n\nC');
    expect(t.record().settings.dailyTarget).toBe(11);
    expect(t.said).toEqual([]);
  });

  it('another tab saved the very same words: nothing is left to save', async () => {
    const t = tab(start());
    t.otherTabSaves((data) => withLeadNote(data, 'Mine.'));
    t.type(A, 'Mine.', '');
    await t.settled();
    expect(noteOf(t.shown(), A)).toBe('Mine.');
    expect(revisionOf(t.record())).toBe(2);
    expect(t.said).toEqual([]);
  });

  it('typed while another tab’s data was being read', async () => {
    const t = tab(start());
    t.otherTabSaves((data) => withTarget(data, 9));
    const reading = t.sync.reload();
    t.type(A, 'Mine.', '');
    await reading;
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('Mine.');
    expect(t.record().settings.dailyTarget).toBe(9);
    expect(t.said).toEqual([]);
  });

  it('a second edit before the first is stored is still over the first one’s note, so nobody seems to have changed it', async () => {
    const t = tab(start('Old'));
    const release = t.holdSaves();
    t.otherTabSaves((data) => withTarget(data, 9));
    t.type(A, 'Old plus', 'Old');
    t.type(A, 'New text', 'Old plus');
    release();
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('New text');
    expect(t.said).toEqual([]);
  });

  it('another tab changed the same note: both are kept and it is said once', async () => {
    const t = tab(start());
    t.otherTabSaves((data) => withLeadNote(data, 'A'));
    t.type(A, 'B', '');
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('A\n\nB');
    expect(t.said).toEqual(['both']);
    // The box takes that in, so the next edit is over both.
    expect(t.type(A, 'A\n\nB, then C', 'A\n\nB')).toBe('A\n\nB, then C');
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('A\n\nB, then C');
    expect(t.said).toEqual(['both']);
  });

  it('words typed on between the save and its refusal are not doubled', async () => {
    const t = tab(start());
    t.otherTabSaves((data) => withLeadNote(data, 'A'));
    t.type(A, 'B', '');
    await t.settled();
    // The box still holds "B more", typed over the "B" it saved.
    expect(t.type(A, 'B more', 'B')).toBe('A\n\nB more');
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('A\n\nB more');
    expect(t.said).toEqual(['both']);
  });

  it('words still waiting when the changed note was read in meet it too', async () => {
    const t = tab(start('Old'));
    t.otherTabSaves((data) => withLeadNote(data, 'Theirs.'));
    await t.sync.reload();
    expect(t.type(A, 'Mine.', 'Old')).toBe('Theirs.\n\nMine.');
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('Theirs.\n\nMine.');
    expect(t.said).toEqual(['both']);
  });

  it('the lead is gone from the data read: said, and never put back later', async () => {
    const t = tab(start());
    t.otherTabSaves((data) => ({ ...data, leads: [] }));
    t.type(A, 'Mine.', '');
    await t.settled();
    expect(t.said).toEqual(['theirs']);
    // Nothing is left to save either.
    expect(revisionOf(t.record())).toBe(2);
    t.otherTabSaves((data) => ({ ...data, leads: [lead('a', 'Theirs.')] }));
    await t.sync.reload();
    await t.settled();
    expect(noteOf(t.shown(), A)).toBe('Theirs.');
    expect(t.said).toEqual(['theirs']);
    // Words that were still waiting when it went.
    t.otherTabSaves((data) => ({ ...data, leads: [] }));
    await t.sync.reload();
    t.type(A, 'More.', '');
    expect(t.said).toEqual(['theirs', 'theirs']);
  });

  it('a later copy that is stored ends the debt by order, whatever that copy holds', async () => {
    const t = tab(start());
    t.failSaves(true, true);
    t.type(A, 'Mine.', '');
    t.type(B, 'Kept.', '');
    // The lead goes here (a blocked domain), and that copy is stored.
    t.change((data) => ({ ...data, leads: data.leads.filter((one) => one.key !== 'a') }));
    await t.settled();
    expect(noteOf(t.record(), B)).toBe('Kept.');
    t.otherTabSaves((data) => ({ ...data, leads: [lead('a'), ...data.leads] }));
    await t.sync.reload();
    await t.settled();
    expect(noteOf(t.shown(), A)).toBe('');
    expect(t.said).toEqual([]);
  });

  it('a write that failed keeps the debt: the words outlive a read, and what else that copy held is said', async () => {
    const t = tab(start());
    t.failSaves(true);
    t.change((data) => withTarget(data, 9));
    t.type(A, 'Mine.', '');
    t.otherTabSaves((data) => data);
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('Mine.');
    expect(t.record().settings.dailyTarget).not.toBe(9);
    expect(t.said).toEqual(['dropped']);
  });

  it('a refused copy that held another change says so, and the words are kept all the same', async () => {
    const t = tab(start());
    t.otherTabSaves((data) => data);
    t.change((data) => withTarget(data, 9));
    t.type(A, 'Mine.', '');
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('Mine.');
    expect(t.said).toEqual(['dropped']);
  });

  it('a change taken back leaves the words typed before it and after it', async () => {
    const t = tab(start());
    const release = t.holdSaves();
    t.type(A, 'Before.', '');
    t.changeOrTakeBack((data) => withTarget(data, 9));
    t.type(A, 'Before. After.', 'Before.');
    t.type(B, 'Later.', '');
    // The first note is stored; the change after it fails, and every copy built on it goes.
    t.failSaves(false, true);
    release();
    await t.settled();
    expect(noteOf(t.record(), A)).toBe('Before. After.');
    expect(noteOf(t.record(), B)).toBe('Later.');
    expect(t.record().settings.dailyTarget).not.toBe(9);
    expect(t.said).toEqual([]);
  });

  it('a change that failed and was taken back gives the words typed since back as they are', async () => {
    const t = tab(start('Old'));
    t.failSaves(true);
    t.changeOrTakeBack((data) => withTarget(data, 9));
    t.type(A, 'New text', 'Old');
    await t.settled();
    expect(noteOf(t.shown(), A)).toBe('New text');
    expect(noteOf(t.record(), A)).toBe('New text');
    expect(t.shown().settings.dailyTarget).not.toBe(9);
    expect(t.said).toEqual([]);
  });

  it('a second edit made before the first is drawn is over the first', () => {
    const notes = owedNotes();
    const drawn = start('Old');
    const first = notes.typed(drawn, A, 'First.', 'Old');
    const second = notes.typed(drawn, A, 'Second.', 'First.');
    expect([second.notes, second.news]).toEqual(['Second.', null]);
    const copy = second.change(first.change(drawn));
    expect(noteOf(copy, A)).toBe('Second.');
    // This tab's own copy that holds them already is shown as it is, and nothing is drawn or saved for it.
    expect(notes.again(copy)).toBe(copy);
    expect(noteOf(notes.again(drawn), A)).toBe('Second.');
  });

  it('nothing is owed after Delete everything', async () => {
    const t = tab(start());
    t.failSaves(true);
    t.type(A, 'Mine.', '');
    await t.settled();
    t.clear();
    t.otherTabSaves((data) => withTarget(data, 9));
    await t.sync.reload();
    await t.settled();
    expect(noteOf(t.shown(), A)).toBe('');
  });

  it('a folder two applications share holds no note', () => {
    const notes = owedNotes();
    const shared: AppData = { ...start(), applications: [row(), row()].map((one) => ({ row: one, extraFields: [], needsReview: [] })) };
    const edit = notes.typed(shared, APP, 'Mine.', '');
    expect(edit.news).toBe('theirs');
    expect(edit.change(shared)).toBe(shared);
  });
});

describe('a copy that differs by notes alone', () => {
  const data = start();

  it('the numbers a copy carries never make the screens start over', () => {
    expect(needsRekey(data, { ...data, tabNotes: { 'lead a': 1 } })).toBe(false);
  });

  it('is one whose leads and applications are the same but for their notes', () => {
    expect(onlyNotesChanged(data, withLeadNote(data, 'x'))).toBe(true);
    expect(onlyNotesChanged(data, { ...data, applications: [{ ...data.applications![0]!, notes: 'x' }], tabNotes: { x: 1 } })).toBe(true);
  });

  it('is not one with any other change, no change, or nothing before it', () => {
    expect(onlyNotesChanged(data, withTarget(withLeadNote(data, 'x'), 9))).toBe(false);
    expect(onlyNotesChanged(data, { ...data, leads: data.leads.map((one) => ({ ...one, notes: 'x', status: 'skip' as const })) })).toBe(false);
    expect(onlyNotesChanged(data, { ...data, leads: data.leads.slice(1) })).toBe(false);
    expect(onlyNotesChanged(data, { ...data, applications: [] })).toBe(false);
    expect(onlyNotesChanged(data, data)).toBe(false);
    expect(onlyNotesChanged(null, data)).toBe(false);
  });
});

describe('the wiring (it needs a browser: these hold only where each step stands)', () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const state = source('./state.tsx');

  it('a read gets the notes owed before it is shown, and the copy read is what a save is compared with', () => {
    // The one way out before it: everything was deleted in the other tab, so nothing is owed.
    expect(state).toMatch(/replace: \(read, deleted\) => \{\n\s+if \(deleted\) \{[^}]*\}\);\n\s+return;\n\s+\}\n[^\n]*\n\s+const \{ data: next, news \} = typedNotes\.current\.onto\(read\);/);
    expect(state).toContain('loaded.current = read;');
    expect(state).toMatch(/setData\(next\);\n\s+tellNotes\(news\);/);
    expect(state).toContain('flushSync(() => setData(typedNotes.current.again(next)));');
  });

  it('every write that lands ends the debt, and so do Delete everything and another tab that took the words in', () => {
    expect(state.match(/typedNotes\.current\.stored\(next\)/g)).toHaveLength(2);
    // The second: a page back from the browser's cache, whose words were taken in meanwhile (left-notes.ts).
    expect(state.match(/typedNotes\.current\.clear\(\)/g)).toHaveLength(2);
  });

  it('a copy a commit writes with records, or whose caller answers for it, is never taken for notes alone', () => {
    expect(state).toContain('handOver(made, Boolean(recordChange) || takingBack);');
    expect(state).toContain('if (!spokenFor.current.has(copy) || lastWriteFailed.current) setChangedElsewhere(\'dropped\');');
  });

  it('both boxes use the one hook, and nothing else saves notes', () => {
    expect(source('../components/LeadCard.tsx')).toContain('useNotes(');
    expect(source('./screens/Applications.tsx')).toContain('useNotes(');
    const hook = source('./use-notes.ts');
    // Waiting words meet a changed note before the box takes it in.
    expect(hook).toMatch(/if \(held === lastSaved\.current\) return;\n[^\n]*\n\s+if \(saver\.current\?\.flush\(\)\) return;/);
    expect(hook).toContain('if (now !== notes) saver.current?.saved(now);');
  });
});
