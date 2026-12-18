import { describe, expect, it } from 'vitest';
import { emptyBank, sameBank, type Bank } from '@/core/bank';
import { bankClaims, findConflicts, type Claim, type ClaimValue, type Conflict } from '@/core/bank-conflicts';
import type { WriteUpFile } from '@/core/write-ups';
import { draftFor, importView, NO_DRAFT, optionKey, pickedOption, pruneHeld, settledAfter, settledKey, settleInto, type ConflictDraft } from './bank-screen';
import { emptyData } from './data';

const dates = (start: string, end = '2025-03'): ClaimValue => ({ field: 'dates', start, end });
const link = (url: string): ClaimValue => ({ field: 'link', url });
const conflict = (...values: ClaimValue[]): Conflict => ({
  subject: { kind: 'role', employer: 'Acme', title: 'Frontend Engineer' },
  field: values[0]?.field ?? 'dates',
  options: values.map((value) => ({ value, claims: [] })),
});
const drafts = (entries: [string, ConflictDraft][]): ReadonlyMap<string, ConflictDraft> => new Map(entries);
/** A draft with one value picked, by the key written out: these tests don't lean on optionKey. */
const picked = (key: string): ConflictDraft => ({ ...NO_DRAFT, picked: { kind: 'value', key } });

describe('optionKey', () => {
  it('is a value’s dates, or its link with the spaces around it gone', () => {
    expect(optionKey(dates('2024-09'))).toBe('2024-09..2025-03');
    expect(optionKey(dates('2024-09', 'present'))).toBe('2024-09..present');
    expect(optionKey(link('  https://ada-okoro.example/acme  '))).toBe('https://ada-okoro.example/acme');
  });

  it('is, for dates, the text settledKey joins: one settled key means the same set of dates', () => {
    const shown = conflict(dates('2024-10'), dates('2024-09'));
    expect(settledKey(shown)).toBe(`role|acme|frontend engineer|dates|${optionKey(dates('2024-09'))}|${optionKey(dates('2024-10'))}`);
  });
});

describe('pickedOption', () => {
  const pick = { kind: 'value', key: '2024-09..2025-03' } as const;

  it('finds the picked value where it stands now, after the tiles changed places', () => {
    const before = conflict(dates('2024-08'), dates('2024-09'), dates('2024-10'));
    const after = conflict(dates('2024-08'), dates('2024-10'), dates('2024-09'));
    expect(settledKey(after)).toBe(settledKey(before));
    expect(pickedOption(before, pick)).toBe(1);
    expect(pickedOption(after, pick)).toBe(2);
  });

  it('gives no place for nothing picked, for typed words, and for a value the card doesn’t hold', () => {
    const shown = conflict(dates('2024-08'), dates('2024-10'));
    expect(pickedOption(shown, null)).toBeNull();
    expect(pickedOption(shown, { kind: 'typed' })).toBeNull();
    expect(pickedOption(shown, pick)).toBeNull();
  });
});

describe('draftFor', () => {
  it('holds a pick, typed words and a refusal under one key, and leaves another key alone', () => {
    const other = picked('2019-02..2022-06');
    const typed: ConflictDraft = { picked: { kind: 'typed' }, typed: { start: '2024-07', end: '2025-03', present: false, link: '' }, problem: { text: 'No.', attempt: 3 } };
    const next = draftFor(drafts([['Y', other]]), 'X', typed);
    expect(next.get('X')).toEqual(typed);
    expect(next.get('Y')).toBe(other);
  });

  it('removes the entry of a draft that is back to nothing picked, nothing typed and no refusal', () => {
    const held = drafts([['X', picked('2024-09..2025-03')]]);
    expect(draftFor(held, 'X', { ...NO_DRAFT, typed: { ...NO_DRAFT.typed } }).has('X')).toBe(false);
    // Typed words alone are held: "Neither" may be picked again and find them.
    expect(draftFor(held, 'X', { ...NO_DRAFT, typed: { ...NO_DRAFT.typed, link: 'https://x.example' } }).has('X')).toBe(true);
  });

  it('never changes the map passed in, and gives it back when nothing changes', () => {
    const draft = picked('2024-09..2025-03');
    const held = drafts([['X', draft]]);
    expect(draftFor(held, 'X', { ...draft, typed: { ...draft.typed } })).toBe(held);
    expect(draftFor(held, 'Y', NO_DRAFT)).toBe(held);
    draftFor(held, 'X', NO_DRAFT);
    draftFor(held, 'X', { ...draft, problem: { text: 'No.', attempt: 1 } });
    expect(held.get('X')).toBe(draft);
    expect(held.size).toBe(1);
  });

  it('says the same words again as a new refusal: another attempt is another draft', () => {
    const first: ConflictDraft = { ...NO_DRAFT, problem: { text: 'Pick a value first.', attempt: 1 } };
    const held = draftFor(drafts([]), 'X', first);
    const next = draftFor(held, 'X', { ...first, problem: { text: 'Pick a value first.', attempt: 2 } });
    expect(next).not.toBe(held);
    expect(next.get('X')?.problem?.attempt).toBe(2);
  });

  it('keeps a key that is an object key word as a key', () => {
    const held = draftFor(drafts([]), '__proto__', picked('2024-09..2025-03'));
    expect(held.get('__proto__')?.picked).toEqual({ kind: 'value', key: '2024-09..2025-03' });
    expect(draftFor(held, '__proto__', NO_DRAFT).size).toBe(0);
  });
});

describe('pruneHeld, over conflict drafts', () => {
  const held = drafts([
    ['X', picked('2024-09..2025-03')],
    ['Y', picked('2019-02..2022-06')],
  ]);

  it('drops the draft of a conflict no longer in the list, and keeps a listed one', () => {
    expect([...pruneHeld(held, ['Y'], new Set()).keys()]).toEqual(['Y']);
  });

  it('keeps the draft of a conflict gone from the list while its settle is in flight', () => {
    expect(pruneHeld(held, ['Y'], new Set(['X']))).toBe(held);
    expect(pruneHeld(held, [], new Set(['X', 'Y']))).toBe(held);
  });

  it('drops every draft with no settle running when no key is listed', () => {
    expect([...pruneHeld(held, [], new Set(['X'])).keys()]).toEqual(['X']);
  });
});

// A settled conflict is remembered by the values it holds once its pick is in the bank (settledAfter), so its card
// doesn't come back because the pick changed the bank's value.
describe('settledAfter', () => {
  const acme = (start = '2024-08'): Bank => ({
    ...emptyBank(),
    roles: [{ id: 'acme-frontend', employer: 'Acme', title: 'Frontend Engineer', start, end: '2025-03', kind: 'employee', stack: [] }],
  });
  const writeUp = (name: string, from: string, to = 'Mar 2025'): WriteUpFile => ({ name, text: `# Work at Acme\n\nI was a frontend engineer at Acme from ${from} to ${to}.\n` });
  const sep = writeUp('acme-sep.md', 'Sep 2024');
  const oct = writeUp('acme-oct.md', 'Oct 2024');
  const years = writeUp('acme-years.md', '2024', '2025');
  const shown = (bank: Bank, files: WriteUpFile[]) => importView(bank, files).conflicts.find((found) => found.subject.kind === 'role' && found.subject.employer === 'Acme');
  const KEY = 'role|acme|frontend engineer|dates';

  /** Every pick the card offers on a conflict: each of its values, and values typed under "Neither, I’ll type it". */
  const picksOn = (asked: Conflict): { name: string; pick: { option: number } | { typed: ClaimValue }; value: ClaimValue }[] => [
    ...asked.options.map((option, index) => ({ name: `option ${optionKey(option.value)}`, pick: { option: index }, value: option.value })),
    ...[dates('2024-07'), dates('2024-09'), dates('2024-08'), dates('2024-07', 'present')].map((value) => ({ name: `typed ${optionKey(value)}`, pick: { typed: value }, value })),
  ];

  it('is the key the conflict has once the pick is in the bank, for every pick a card offers', () => {
    const left: string[] = [];
    const refused: string[] = [];
    const unchanged: string[] = [];
    for (const files of [[sep], [sep, oct], [sep, oct, years]]) {
      const asked = shown(acme(), files)!;
      for (const { name, pick, value } of picksOn(asked)) {
        const start = { ...emptyData(), bank: acme() };
        const change = settleInto(start, asked, pick);
        const row = `${files.length} file(s), ${name}`;
        if (change.result.kind !== 'ok') {
          refused.push(row);
          continue;
        }
        // The data comes back as it was exactly when the pick leaves the bank the same bank: then nothing is written.
        expect(change.data === start, row).toBe(sameBank(start.bank, change.data.bank!));
        if (sameBank(start.bank, change.data.bank!)) unchanged.push(row);
        const after = shown(change.data.bank!, files);
        if (!after) continue;
        left.push(row);
        expect(settledKey(after), row).toBe(settledAfter(asked, value));
      }
    }
    // Only a value with no months is refused, and the rows that leave a conflict are the ones the card came back in.
    expect(refused).toEqual(['3 file(s), option 2024..2025']);
    expect(left).toContain('1 file(s), typed 2024-07..2025-03');
    expect(left).toContain('2 file(s), option 2024-09..2025-03');
    expect(left).toContain('2 file(s), typed 2024-07..2025-03');
    expect(left).toHaveLength(18);
    // The bank's own value, picked or typed, in each set of files: the picks that change nothing.
    expect(unchanged).toEqual([
      '1 file(s), option 2024-08..2025-03',
      '1 file(s), typed 2024-08..2025-03',
      '2 file(s), option 2024-08..2025-03',
      '2 file(s), typed 2024-08..2025-03',
      '3 file(s), option 2024-08..2025-03',
      '3 file(s), typed 2024-08..2025-03',
    ]);
  });

  it('is the conflict’s own key when the bank’s value is the pick', () => {
    for (const files of [[sep], [sep, oct]]) {
      const asked = shown(acme(), files)!;
      expect(settledAfter(asked, dates('2024-08'))).toBe(settledKey(asked));
    }
  });

  it('leaves the bank’s old value out, unless a source gives it too', () => {
    expect(settledAfter(shown(acme(), [sep])!, dates('2024-07'))).toBe(`${KEY}|2024-07..2025-03|2024-09..2025-03`);
    const aug = writeUp('acme-aug.md', 'Aug 2024');
    expect(settledAfter(shown(acme(), [aug, sep])!, dates('2024-09'))).toBe(`${KEY}|2024-08..2025-03|2024-09..2025-03`);
  });

  it('holds one value when the pick is what every source says: no conflict is left to hide', () => {
    const asked = shown(acme(), [sep])!;
    expect(settledAfter(asked, dates('2024-09'))).toBe(`${KEY}|2024-09..2025-03`);
    expect(shown(settleInto({ ...emptyData(), bank: acme() }, asked, { option: 1 }).data.bank!, [sep])).toBeUndefined();
  });

  it('keeps a source’s value with no months in the key after a pick with months', () => {
    const asked = shown(acme(), [sep, years])!;
    const key = settledAfter(asked, dates('2024-09'));
    expect(key).toBe(`${KEY}|2024-09..2025-03|2024..2025`);
    expect(settledKey(shown(acme('2024-09'), [sep, years])!)).toBe(key);
  });

  it('is another key once a file gives a new value or the bank’s value changes again, and the same key for the same values', () => {
    const asked = shown(acme(), [sep])!;
    const key = settledAfter(asked, dates('2024-07'));
    expect(settledKey(shown(acme('2024-07'), [sep])!)).toBe(key);
    expect(settledKey(shown(acme('2024-07'), [sep, writeUp('acme-again.md', 'Sep 2024')])!)).toBe(key);
    expect(settledKey(shown(acme('2024-07'), [sep, oct])!)).not.toBe(key);
    expect(settledKey(shown(acme('2024-06'), [sep])!)).not.toBe(key);
    // Typed back to what it was before the pick: the user is asked again.
    expect(settledKey(shown(acme('2024-08'), [sep])!)).not.toBe(key);
  });

  it('never changes the conflict passed in', () => {
    const asked = shown(acme(), [sep, oct])!;
    const before = JSON.stringify(asked);
    settledAfter(asked, dates('2024-07'));
    settledAfter(asked, asked.options[1]!.value);
    expect(JSON.stringify(asked)).toBe(before);
  });

  // No reader of a write-up or a CV makes a link claim today, so these claims are made by hand.
  describe('for links', () => {
    const tide = (link?: string): Bank => ({ ...emptyBank(), projects: [{ id: 'tide', name: 'Tide Chart', tagline: '', stack: [], ...(link ? { link } : {}) }] });
    const says = (ref: string, url: string, name = 'Tide Chart'): Claim => ({ subject: { kind: 'project', name }, value: link(url), source: { kind: 'portfolio', ref }, quote: url });
    const found = (bank: Bank, sources: Claim[]) => findConflicts([...bankClaims(bank), ...sources]).conflicts[0];
    /** The pick put in the bank, and the conflict that is left, as the Import tab would find it. */
    const settle = (bank: Bank, sources: Claim[], pick: { option: number } | { typed: ClaimValue }) => {
      const asked = found(bank, sources)!;
      const start = { ...emptyData(), bank };
      const change = settleInto(start, asked, pick);
      expect(change.result).toEqual({ kind: 'ok' });
      expect(change.data === start).toBe(sameBank(bank, change.data.bank!));
      return { asked, after: found(change.data.bank!, sources) };
    };
    const a = says('a.md', 'tide.example');
    const b = says('b.md', 'https://TIDE.example');
    const c = says('c.md', 'https://other.example/tide');

    it('gives one key to one address spelled two ways, whichever file came first', () => {
      const bank = tide('https://tide.example/app');
      expect(found(bank, [a, b])!.options).toHaveLength(2);
      expect(settledKey(found(bank, [b, a])!)).toBe(settledKey(found(bank, [a, b])!));
      expect(settledKey(found(bank, [a, b])!)).toBe('project|tide chart|link|https://tide.example/|https://tide.example/app');
    });

    it('is the key after a picked link, a typed link another source spells its own way, and a new typed link', () => {
      const bank = tide('https://tide.example/app');
      const picked = settle(bank, [a, b, c], { option: 1 });
      expect(picked.after).toBeDefined();
      expect(settledKey(picked.after!)).toBe(settledAfter(picked.asked, picked.asked.options[1]!.value));
      for (const typed of [link('tide.example/'), link('https://third.example/x')]) {
        const { asked, after } = settle(bank, [a, b, c], { typed });
        expect(after).toBeDefined();
        expect(settledKey(after!)).toBe(settledAfter(asked, typed));
      }
    });

    it('gives the data back as it was for the bank’s own link, and new data for another link', () => {
      const bank = tide('https://tide.example/app');
      const asked = found(bank, [c])!;
      const own = asked.options.findIndex((option) => option.claims.some((claim) => claim.source.kind === 'bank'));
      expect(asked.options).toHaveLength(2);
      const start = { ...emptyData(), bank };
      expect(settleInto(start, asked, { option: own })).toEqual({ data: start, result: { kind: 'ok' } });
      expect(settleInto(start, asked, { option: own }).data).toBe(start);
      const other = settleInto(start, asked, { option: 1 - own });
      expect(other.result).toEqual({ kind: 'ok' });
      expect(other.data).not.toBe(start);
      expect(other.data.bank?.projects[0]?.link).toBe('https://other.example/tide');
    });

    it('is the key after the pick when the bank held no link before it', () => {
      const { asked, after } = settle(tide(), [a, c], { option: 0 });
      expect(settledKey(after!)).toBe(settledAfter(asked, a.value));
    });

    it('knows a name by its words, as findConflicts does: a source’s extra space is not another conflict', () => {
      const spaced = says('a.md', 'tide.example', 'Tide  Chart');
      const { asked, after } = settle(tide(), [spaced, c], { option: 0 });
      // Before the pick the first claim is the source’s; after it, the bank’s.
      expect(asked.subject).toEqual({ kind: 'project', name: 'Tide  Chart' });
      expect(after!.subject).toEqual({ kind: 'project', name: 'Tide Chart' });
      expect(settledKey(after!)).toBe(settledAfter(asked, spaced.value));
    });
  });
});
