// Today's two decisions when a lead card leaves its list (app/card-leave.ts).

import { describe, expect, it } from 'vitest';
import { focusAfterLeave, wordToSay } from './card-leave';

describe('where focus goes when a card leaves Today (focusAfterLeave)', () => {
  it('goes to the card now in its place', () => {
    expect(focusAfterLeave({ key: 'b', index: 1 }, ['a', 'c', 'd'], true)).toBe(1);
  });

  it('goes to the card before it when it was the last', () => {
    expect(focusAfterLeave({ key: 'd', index: 3 }, ['a', 'b', 'c'], true)).toBe(2);
  });

  it('goes to the main content when no card is left', () => {
    expect(focusAfterLeave({ key: 'a', index: 0 }, [], true)).toBe('main');
  });

  it('moves nothing while the focused card is still shown', () => {
    expect(focusAfterLeave({ key: 'b', index: 1 }, ['a', 'b'], true)).toBeNull();
  });

  it('moves nothing when focus is somewhere else on the page', () => {
    expect(focusAfterLeave({ key: 'b', index: 1 }, ['a'], false)).toBeNull();
  });

  it('moves nothing when no card held focus', () => {
    expect(focusAfterLeave(null, ['a'], true)).toBeNull();
  });
});

describe('what Today says when a card’s sentence arrives (wordToSay)', () => {
  it('says a delete’s sentence when its card already left (the delete committed before the sentence came)', () => {
    expect(wordToSay('q', 'Eve Quarry was deleted.', new Set(['n', 'k']))).toBe('Eve Quarry was deleted.');
  });

  it('says nothing when the card is still shown: the card says it itself', () => {
    expect(wordToSay('t', 'Bo Ferris is on your do-not-contact list.', new Set(['t', 'n']))).toBeNull();
  });

  it('keeps nothing: a card that leaves later for another reason gets no old sentence', () => {
    const shown = new Set(['t', 'n']);
    // Block one of two people: the card stays, and nothing is said or kept.
    expect(wordToSay('t', 'Bo Ferris is on your do-not-contact list.', shown)).toBeNull();
    // The card later leaves (marked emailed): no sentence arrives, so there is nothing to say; the decision
    // needs a sentence passed in, and Today holds none.
    shown.delete('t');
    expect(focusAfterLeave({ key: 't', index: 0 }, [...shown], true)).toBe(0);
  });

  it('says nothing for an empty sentence (a failed delete)', () => {
    expect(wordToSay('q', '', new Set())).toBeNull();
  });
});
