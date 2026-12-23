// Today's two decisions when a lead card leaves its list (app/card-leave.ts).

import { describe, expect, it } from 'vitest';
import { focusAfterLeave, outcomeForToday } from './card-leave';

describe('where focus goes when a card leaves Today (focusAfterLeave)', () => {
  it('goes to the card now in its place', () => {
    expect(focusAfterLeave('b', ['a', 'b', 'c', 'd'], ['a', 'c', 'd'], true)).toBe(1);
    expect(focusAfterLeave('a', ['a', 'b', 'c'], ['b', 'c'], true)).toBe(0);
  });

  it('goes to the next card still there when one save took out others above and below it too', () => {
    expect(focusAfterLeave('c', ['a', 'b', 'c', 'd', 'e'], ['b', 'd', 'e'], true)).toBe(1);
    expect(focusAfterLeave('c', ['a', 'b', 'c', 'd', 'e'], ['a', 'b', 'e'], true)).toBe(2);
    expect(focusAfterLeave('c', ['a', 'b', 'c', 'd', 'e'], ['d', 'e'], true)).toBe(0);
  });

  it('goes to a new card that took the place of the last one', () => {
    expect(focusAfterLeave('c', ['a', 'b', 'c'], ['a', 'b', 'new'], true)).toBe(2);
  });

  it('goes to the card before it when it was the last', () => {
    expect(focusAfterLeave('d', ['a', 'b', 'c', 'd'], ['a', 'b', 'c'], true)).toBe(2);
  });

  it('goes to the main content when no card is left', () => {
    expect(focusAfterLeave('a', ['a'], [], true)).toBe('main');
  });

  it('moves nothing while the focused card is still shown', () => {
    expect(focusAfterLeave('b', ['a', 'b', 'c'], ['a', 'b'], true)).toBeNull();
  });

  it('moves nothing when focus is somewhere else on the page', () => {
    expect(focusAfterLeave('b', ['a', 'b'], ['a'], false)).toBeNull();
  });

  it('moves nothing when no card held focus', () => {
    expect(focusAfterLeave(null, ['a', 'b'], ['a'], true)).toBeNull();
  });
});

describe('who shows a card’s outcome when it arrives (outcomeForToday)', () => {
  // Invented people. The offer stands for the folder offer a delete makes with a folder linked.
  const deleted = { said: 'Eve Quarry was deleted.' };
  const withNotes = {
    said: 'Eve Quarry was deleted.',
    done: '1 saved report was deleted. The counts stay in History.',
    left: '1 longer address that contains theirs was left as it is.',
    offer: { person: 'eve' },
  };

  it('hands Today a delete’s outcome when its card already left (the delete committed before the outcome came)', () => {
    expect(outcomeForToday('q', deleted, new Set(['n', 'k']))).toBe(deleted);
  });

  it('hands over the whole outcome, notes and folder offer included, when the card is gone', () => {
    expect(outcomeForToday('q', withNotes, new Set(['n']))).toEqual(withNotes);
  });

  it('hands Today nothing when the card is still shown: the card shows all of it itself, never a part', () => {
    expect(outcomeForToday('q', withNotes, new Set(['q', 'n']))).toBeNull();
    expect(outcomeForToday('t', { said: 'Bo Ferris is on your do-not-contact list.' }, new Set(['t', 'n']))).toBeNull();
  });

  it('gives every outcome exactly one owner: Today when the card is gone, the card when it is shown', () => {
    for (const shown of [new Set<string>(), new Set(['q']), new Set(['n']), new Set(['q', 'n'])]) {
      const today = outcomeForToday('q', withNotes, shown);
      const card = shown.has('q');
      // Exactly one of the two shows it, and Today's copy is the whole outcome, never a partial one.
      expect(today !== null).toBe(!card);
      if (today) expect(today).toEqual(withNotes);
    }
  });

  it('keeps nothing: a card that leaves later for another reason hands over no old outcome', () => {
    const shown = new Set(['t', 'n']);
    // Block one of two people: the card stays, and Today takes nothing.
    expect(outcomeForToday('t', { said: 'Bo Ferris is on your do-not-contact list.' }, shown)).toBeNull();
    // The card later leaves (marked emailed): no outcome arrives, so there is nothing to show; the decision
    // needs an outcome passed in, and Today holds none.
    shown.delete('t');
    expect(focusAfterLeave('t', ['t', 'n'], [...shown], true)).toBe(0);
  });

  it('hands over nothing for an empty sentence', () => {
    expect(outcomeForToday('q', { said: '' }, new Set())).toBeNull();
  });
});
