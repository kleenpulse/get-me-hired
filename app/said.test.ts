// Where the words about something that left a list stand (app/said.ts).

import { describe, expect, it } from 'vitest';
import { focusAfterLeave } from './card-leave';
import { heldElsewhere, indexAfterLeave, keyAfterLeave } from './said';

describe('what stands at the place of the one that left (indexAfterLeave)', () => {
  it('is the next one', () => {
    expect(indexAfterLeave('b', ['a', 'b', 'c'], ['a', 'c'])).toBe(1);
    expect(indexAfterLeave('a', ['a', 'b', 'c'], ['b', 'c'])).toBe(0);
  });

  it('is the one before when it was the last', () => {
    expect(indexAfterLeave('c', ['a', 'b', 'c'], ['a', 'b'])).toBe(1);
  });

  it('is the one after the nearest above still shown when others went too', () => {
    expect(indexAfterLeave('c', ['a', 'b', 'c', 'd', 'e'], ['a', 'd', 'e'])).toBe(1);
    expect(indexAfterLeave('c', ['a', 'b', 'c', 'd', 'e'], ['d', 'e'])).toBe(0);
  });

  it('is the first one when the list it left is not known', () => {
    expect(indexAfterLeave('c', [], ['a', 'b'])).toBe(0);
    expect(indexAfterLeave('c', ['a', 'b'], ['a', 'b'])).toBe(0);
  });

  it('is nothing when nothing is shown', () => {
    expect(indexAfterLeave('a', ['a'], [])).toBeNull();
  });
});

describe('what the words stand above (keyAfterLeave)', () => {
  const left = { key: 'b', before: ['a', 'b', 'c', 'd'] };

  it('is worked out again as the list changes, and is the line at the top once nothing is shown', () => {
    expect(keyAfterLeave(left, ['a', 'c', 'd'])).toBe('c');
    expect(keyAfterLeave(left, ['a', 'd'])).toBe('d');
    expect(keyAfterLeave(left, ['a'])).toBe('a');
    expect(keyAfterLeave(left, ['new'])).toBe('new');
    expect(keyAfterLeave(left, [])).toBeNull();
  });

  it('is the line at the top when nothing left a list', () => {
    expect(keyAfterLeave(null, ['a'])).toBeNull();
    expect(keyAfterLeave(undefined, ['a'])).toBeNull();
  });

  it('is always something shown, or the top line, whatever list it left and whatever is left of it', () => {
    const all = ['a', 'b', 'c', 'd', 'e'];
    for (const key of all) {
      const others = all.filter((k) => k !== key);
      for (let bits = 0; bits < 2 ** others.length; bits++) {
        const shown = others.filter((_, i) => bits & (1 << i));
        const above = keyAfterLeave({ key, before: all }, shown);
        if (shown.length === 0) expect(above).toBeNull();
        else expect(shown).toContain(above);
        // The words and the focus are never parted: the same place, from the same rule.
        expect(focusAfterLeave(key, all, shown, true)).toBe(above === null ? 'main' : shown.indexOf(above));
      }
    }
  });
});

describe('whether the user holds the focus in a place of their own (heldElsewhere)', () => {
  // Stand-ins for elements: each holds the ones named in it.
  const el = (id = '', inside: object[] = [], disabled = false) => {
    const self = { id, disabled, contains: (other: unknown) => other === self || inside.includes(other as object) };
    return self as unknown as Element;
  };
  const body = el('body');
  const title = el('title');
  const pressed = el('pressed');
  const reason = el('reason');
  const sentence = el('sentence', [reason]);
  const near = [title, sentence];

  it('not while the focus is on the page, or on nothing', () => {
    expect(heldElsewhere(body, body, near)).toBe(false);
    expect(heldElsewhere(null, body, near)).toBe(false);
  });

  it('not while the main content has it: the last card of Today went, and the focus with it', () => {
    expect(heldElsewhere(el('main'), body, [undefined, sentence])).toBe(false);
  });

  it('not while it is on what took it after the press, on the control that was pressed, or in the sentence', () => {
    expect(heldElsewhere(title, body, near)).toBe(false);
    expect(heldElsewhere(pressed, body, [pressed, sentence])).toBe(false);
    expect(heldElsewhere(sentence, body, near)).toBe(false);
    expect(heldElsewhere(reason, body, near)).toBe(false);
  });

  it('not while a control that went disabled still has it: no key can use it there', () => {
    expect(heldElsewhere(el('off', [], true), body, near)).toBe(false);
  });

  it('yes, in a field or on a button elsewhere', () => {
    expect(heldElsewhere(el('field'), body, near)).toBe(true);
    expect(heldElsewhere(el('button'), body, near)).toBe(true);
    expect(heldElsewhere(el('field'), body, [null, undefined])).toBe(true);
  });
});
