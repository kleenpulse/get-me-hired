import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastPress, mountLastPress, noteOf, type LastPress } from './last-press';

// What the page knows of the user's last press (app/last-press.ts). What it is for: app/said.test.ts, wentOn.

/** Stands for an element: `inside` is the selectors it, or something around it, answers to. */
const element = ({ id = '', tagName = 'BUTTON', inside = [] as string[], top = 100 } = {}) =>
  ({ id, tagName, closest: (selector: string) => (inside.includes(selector) ? {} : null), getBoundingClientRect: () => ({ top, bottom: top + 40 }) }) as unknown as Element;
const event = (type: string, target: unknown, more: object = {}) => ({ type, target, isTrusted: true, ctrlKey: false, metaKey: false, altKey: false, ...more }) as unknown as Event;
const key = (name: string, target: unknown, more: object = {}) => event('keydown', target, { key: name, ...more });

beforeEach(() => void vi.stubGlobal('scrollY', 1000));
afterEach(() => void vi.unstubAllGlobals());

const button = element();
const other = element({ top: 300 });
const before: LastPress = { on: button, top: 1100, bottom: 1140, scrolled: false };
const scrolled = { ...before, scrolled: true };

describe('the last press', () => {
  it('is a click, a key or a focus, and where it was made on the page', () => {
    for (const made of [event('click', other), key('Enter', other), key('a', other), key('Escape', other), key('Tab', other), event('focusin', other)]) expect(noteOf(before, made)).toEqual({ on: other, top: 1300, bottom: 1340, scrolled: false });
    expect(noteOf(null, event('click', other))).toEqual({ on: other, top: 1300, bottom: 1340, scrolled: false });
  });

  it('is an empty part of the page too when it is clicked, but not when the focus only fell there', () => {
    for (const page of [element({ id: 'main', tagName: 'MAIN' }), element({ tagName: 'BODY' })]) {
      expect(noteOf(before, event('click', page))?.on).toBe(page);
      expect(noteOf(before, event('focusin', page))).toBe(before);
      expect(noteOf(before, key('Enter', page))).toBe(before);
    }
  });

  describe('that ended somewhere else than it began', () => {
    // The browser gives the click to whatever holds both ends.
    const card = {};
    const inCard = (more: object = {}) => Object.assign(element({ top: 300 }), { closest: (selector: string) => (selector === 'dialog, article, section' ? card : null), contains: () => false }, more);
    const holds = (tagName: string, id = '') => Object.assign(element({ tagName, id }), { contains: () => true });
    const began = inCard();

    it('is what the pointer went down on, when that stands in a card and the click fell outside it', () => {
      // An option chosen with the button held down, words selected and let go in the margin, or between two cards.
      for (const outside of [holds('BODY'), holds('MAIN', 'main'), holds('DIV')]) expect(noteOf(before, event('click', outside, { detail: 1 }), began)).toEqual({ on: began, top: 1300, bottom: 1340, scrolled: false });
    });

    it('is the click’s own place inside one card, and on an empty part of the page', () => {
      const button = inCard({ contains: () => true });
      expect(noteOf(before, event('click', button, { detail: 1 }), began)?.on).toBe(button);
      const page = holds('BODY');
      expect(noteOf(before, event('click', page, { detail: 1 }), page)?.on).toBe(page);
    });

    it('is never an older one: a key’s click has no pointer, and another card’s holds nothing of it', () => {
      expect(noteOf(before, event('click', holds('BODY'), { detail: 0 }), began)?.on).not.toBe(began);
      expect(noteOf(before, event('click', other, { detail: 0 }), began)?.on).toBe(other);
      const elsewhere = Object.assign(element(), { contains: () => false });
      expect(noteOf(before, event('click', elsewhere, { detail: 1 }), began)?.on).toBe(elsewhere);
    });
  });

  it('is never a click made by code, nor something that is no element', () => {
    expect(noteOf(before, event('click', other, { isTrusted: false }))).toBe(before);
    for (const none of [null, {}]) expect(noteOf(before, event('click', none))).toBe(before);
  });

  it('ends the scroll before it; a focus the app gave back after one does not', () => {
    for (const made of [event('click', other), key('Enter', other)]) expect(noteOf(scrolled, made)?.scrolled).toBe(false);
    expect(noteOf(scrolled, event('focusin', other))).toEqual({ on: other, top: 1300, bottom: 1340, scrolled: true });
    expect(noteOf(null, event('focusin', other))?.scrolled).toBe(false);
  });
});

describe('a scroll of the user’s own', () => {
  it('is the wheel, a finger, a key that scrolls, or the page’s bar', () => {
    const bar = element({ inside: ['.scrollbar'] });
    for (const made of [event('wheel', other), event('touchmove', other), event('pointerdown', bar)]) expect(noteOf(before, made)).toEqual(scrolled);
    for (const name of [' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']) expect(noteOf(before, key(name, button))).toEqual(scrolled);
    // The click that ends a drag of the bar is no press either.
    expect(noteOf(scrolled, event('click', bar))).toBe(scrolled);
  });

  it('is not a finger or a mouse going down on anything else: a swipe starts on whatever is under it', () => {
    expect(noteOf(before, event('pointerdown', other))).toBe(before);
  });

  it('says nothing before the first press', () => {
    expect(noteOf(null, event('wheel', other))).toBeNull();
  });
});

describe('a key that does nothing to the page', () => {
  it('leaves the note as it is: Shift, copy, find', () => {
    for (const name of ['Shift', 'Control', 'Alt', 'Meta']) expect(noteOf(scrolled, key(name, button))).toBe(scrolled);
    for (const held of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) expect(noteOf(scrolled, key('c', button, held))).toBe(scrolled);
  });
});

describe('mountLastPress', () => {
  it('listens for the whole page, before every handler, and stops nothing', () => {
    const listen = vi.fn();
    mountLastPress({ addEventListener: listen });
    expect(listen.mock.calls.map(([type]) => type as string).sort()).toEqual(['click', 'focusin', 'keydown', 'pointerdown', 'touchmove', 'wheel']);
    for (const [, , options] of listen.mock.calls) expect(options).toEqual({ capture: true, passive: true });
    const heard = listen.mock.calls[0]![1] as (event: Event) => void;
    heard(event('click', button));
    expect(lastPress()).toEqual(before);
    heard(event('wheel', other));
    expect(lastPress()).toEqual(scrolled);
    // The pointer goes down on a list's button and comes up on an option: the browser gives the click to the page.
    const trigger = Object.assign(element({ top: 300 }), { closest: (selector: string) => (selector === 'dialog, article, section' ? {} : null) });
    heard(event('pointerdown', trigger));
    expect(lastPress()).toEqual(scrolled);
    heard(event('click', Object.assign(element({ tagName: 'BODY' }), { contains: () => true }), { detail: 1 }));
    expect(lastPress()?.on).toBe(trigger);
  });

  it('is started once, before the app is drawn', () => {
    const main = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
    expect(main.match(/mountLastPress\(\);/g)).toHaveLength(1);
    expect(main.indexOf('mountLastPress();')).toBeLessThan(main.indexOf('createRoot(root)'));
  });
});
