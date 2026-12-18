import { describe, expect, it } from 'vitest';
import type { ClaimValue, Conflict } from '@/core/bank-conflicts';
import { draftFor, NO_DRAFT, optionKey, pickedOption, pruneHeld, settledKey, type ConflictDraft } from './bank-screen';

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

  it('is what settledKey joins, so one settled key means the same set of option keys', () => {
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
