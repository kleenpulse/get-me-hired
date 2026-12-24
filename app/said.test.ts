// Where the words about something that left a list stand (app/said.ts).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { focusAfterLeave } from './card-leave';
import type { LastPress } from './last-press';
import { heldElsewhere, indexAfterLeave, keyAfterLeave, wentOn } from './said';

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

  it('yes, when what was pressed is the page: a browser that gives a clicked button no focus names that', () => {
    // Everything is in the page, so it is no place the words belong to.
    const field = el('field');
    const page = el('body', [field]);
    expect(heldElsewhere(field, page, [title, page])).toBe(true);
  });

  it('yes, in a field or on a button elsewhere', () => {
    expect(heldElsewhere(el('field'), body, near)).toBe(true);
    expect(heldElsewhere(el('button'), body, near)).toBe(true);
    expect(heldElsewhere(el('field'), body, [null, undefined])).toBe(true);
  });
});

describe('what the user did since the press an answer belongs to (wentOn)', () => {
  type Box = { top: number; bottom: number };
  // Stand-ins for elements: each holds the ones named in it, and knows the card it stands in.
  const el = ({ inside = [], card = null, box = { top: 100, bottom: 140 }, gone = false }: { inside?: object[]; card?: Element | null; box?: Box; gone?: boolean } = {}) => {
    const self = { isConnected: !gone, getBoundingClientRect: () => box, closest: () => card, contains: (other: unknown) => other === self || inside.includes(other as object) };
    return self as unknown as Element;
  };
  const view = { scrollY: 1000, innerHeight: 640 };
  const body = el();
  const press = (on: Element, more: Partial<LastPress> = {}): LastPress => ({ on, top: 1100, bottom: 1140, scrolled: false, ...more });
  const off = { top: -900, bottom: -860 };

  const button = el();
  const card = el({ inside: [button] });
  const title = el({ card });
  const sentence = el({ card });
  const near = [title, sentence];

  it('nothing, when nothing was pressed yet', () => {
    expect(wentOn(null, body, near, view)).toBe('here');
  });

  it('nothing, while the last press is the one it answers, or another in the same card', () => {
    expect(wentOn(press(button), body, near, view)).toBe('here');
    expect(wentOn(press(title), body, [title], view)).toBe('here');
    const field = el();
    expect(wentOn(press(field), body, [title, el({ inside: [field] })], view)).toBe('here');
  });

  it('nothing, when what was pressed is gone: its row left, or the question it was a yes to closed', () => {
    expect(wentOn(press(el({ gone: true })), body, near, view)).toBe('here');
    expect(wentOn(press(el({ box: { top: 0, bottom: 0 } })), body, near, view)).toBe('here');
  });

  it('elsewhere, when another place was pressed or went to since, on the screen or not, scrolled or not', () => {
    for (const box of [{ top: 100, bottom: 140 }, off]) for (const scrolled of [false, true]) expect(wentOn(press(el({ box }), { scrolled }), body, near, view)).toBe('elsewhere');
    // An empty part of the page is a place too, and the page is none the words belong to.
    const page = el({ inside: [button, title] });
    expect(wentOn(press(page), page, [title, page], view)).toBe('elsewhere');
    expect(wentOn(press(el()), body, [null, undefined], view)).toBe('elsewhere');
  });

  it('scrolled, only when they scrolled and the place of the press left the screen: above it or below it', () => {
    for (const box of [off, { top: 640, bottom: 680 }]) {
      const away = el({ box });
      expect(wentOn(press(away, { scrolled: true }), body, [away], view)).toBe('scrolled');
      // The page got shorter, or something came in above: no user moved it.
      expect(wentOn(press(away), body, [away], view)).toBe('here');
    }
    // A trackpad's last events, right after the press: still in sight, a part of it at least.
    for (const box of [{ top: 100, bottom: 140 }, { top: -30, bottom: 10 }, { top: 630, bottom: 670 }]) {
      const near2 = el({ box });
      expect(wentOn(press(near2, { scrolled: true }), body, [near2], view)).toBe('here');
    }
  });

  it('for something gone, by the place it had on the page', () => {
    const gone = el({ gone: true, box: { top: 0, bottom: 0 } });
    expect(wentOn(press(gone, { scrolled: true }), body, near, view)).toBe('here');
    expect(wentOn(press(gone, { scrolled: true }), body, near, { ...view, scrollY: 3000 })).toBe('scrolled');
    expect(wentOn(press(gone, { scrolled: true }), body, near, { ...view, scrollY: 0 })).toBe('scrolled');
  });
});

describe('the one gate', () => {
  const code = readFileSync(new URL('./said.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n');

  it('is asked by both ways out, before anything moves', () => {
    expect(code).toContain("  if (mayMove([target, sentence, pressed]) !== 'focus and page') return;\n  const active");
    expect(code).toContain("  const may = mayMove([target, sentence, pressed]);\n  if (may === 'nothing') return;\n  target?.focus({ preventScroll: may === 'focus' });\n  if (may === 'focus and page') showBoth(target, sentence);");
    expect(code.match(/scrollIntoView\(/g)).toHaveLength(2);
    expect(code.match(/\.focus\(/g)).toHaveLength(1);
  });

  it('gives a user who only scrolled on the focus with no scroll, and one who went on nothing', () => {
    expect(code).toContain("if (heldElsewhere(document.activeElement, document.body, near)) return 'nothing';");
    expect(code).toContain("return went === 'here' ? 'focus and page' : went === 'scrolled' ? 'focus' : 'nothing';");
  });
});
