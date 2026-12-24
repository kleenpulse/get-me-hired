import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { SEEN_AFTER_MS } from './question';
import { mountSecondPress, pressOn, pressUp, slidUnder } from './second-press';

// A double click never presses what slid under it (app/second-press.ts). Seeing a list move takes a browser: these hold
// the decision, and which events of a press go with it.

interface Named {
  text?: string;
  label?: string;
  oneOf?: string;
  /** The control this stands in, for an icon inside a button. Plain text on the page has none. */
  inside?: Element;
  control?: boolean;
}
const element = ({ text = '', label, oneOf, inside, control = true }: Named = {}): Element => {
  const names: Record<string, string | undefined> = { 'aria-label': label, 'data-one-of': oneOf };
  const it = {
    textContent: text,
    matches: () => control && !inside,
    closest: (what: string) => (what === '.scrollbar' ? null : (inside ?? (control ? it : null))),
    getAttribute: (name: string) => names[name] ?? null,
  };
  return it as unknown as Element;
};
/** Gives the same element to another entry, as React does for a row keyed by its place. */
const rename = (thing: Element, { text = '', label, oneOf }: Named) => Object.assign(thing, element({ text, label, oneOf }), { closest: (what: string) => (what === '.scrollbar' ? null : thing) });

const at = (on: Element, ms = 0, x = 100, y = 100) => pressOn(on, x, y, ms);
/** What stands on the screen now: one thing everywhere, but for the places given. */
const now = (rest: Element | null, places: Record<number, Element | null> = {}) => (x: number) => (x in places ? places[x]! : rest);

describe('slidUnder', () => {
  const first = element({ label: 'Remove Go' });
  const next = element({ label: 'Remove React' });

  it('stops a press on what took the place of the thing pressed', () => {
    expect(slidUnder(at(first), at(next, 90), now(next))).toBe(true);
  });

  it('takes every press that is no part of a double click: the first, a later one, one further off', () => {
    expect(slidUnder(null, at(next, 90), now(null))).toBe(false);
    expect(slidUnder(at(first), at(next, SEEN_AFTER_MS), now(next))).toBe(false);
    expect(slidUnder(at(first), at(next, SEEN_AFTER_MS - 1), now(next))).toBe(true);
    expect(slidUnder(at(first), at(next, 90, 124), now(next))).toBe(true);
    expect(slidUnder(at(first), at(next, 90, 125), now(next))).toBe(false);
    expect(slidUnder(at(first), at(next, 90, 100, 76), now(next))).toBe(true);
    expect(slidUnder(at(first), at(next, 90, 100, 75), now(next))).toBe(false);
    // 18 and 18 px off are 25.5 px: the distance, not each way by itself.
    expect(slidUnder(at(first), at(next, 90, 118, 118), now(next))).toBe(false);
  });

  it('takes the same thing pressed twice, from any part of it', () => {
    expect(slidUnder(at(first), at(first, 90), now(first))).toBe(false);
    const icon = element({ inside: first });
    expect(slidUnder(at(icon), at(first, 90), now(icon))).toBe(false);
    expect(slidUnder(at(first), at(icon, 90), now(first))).toBe(false);
    // An arrow that moved its row away from the pointer by less than its own size.
    expect(slidUnder(at(first), at(first, 90), now(next))).toBe(false);
  });

  it('takes a neighbour while the page stayed as it was', () => {
    expect(slidUnder(at(first), at(next, 90, 118), now(first))).toBe(false);
    expect(slidUnder(at(first), at(next, 90, 118), now(element({ inside: first })))).toBe(false);
  });

  it('stops a press on the same element once it stands for another entry', () => {
    const byName = element({ label: 'Remove Go' });
    const pressed = at(byName);
    rename(byName, { label: 'Remove React' });
    expect(slidUnder(pressed, at(byName, 90), now(byName))).toBe(true);

    const byText = element({ text: 'Edit' });
    const edit = at(byText);
    rename(byText, { text: 'Done' });
    expect(slidUnder(edit, at(byText, 90), now(byText))).toBe(true);
  });

  it('tells two entries with one name apart by the count of their list', () => {
    const same = element({ label: 'Remove this link', oneOf: '3' });
    const pressed = at(same);
    expect(slidUnder(pressed, at(same, 90), now(same))).toBe(false);
    rename(same, { label: 'Remove this link', oneOf: '2' });
    expect(slidUnder(pressed, at(same, 90), now(same))).toBe(true);
  });

  it('goes by the element alone where no control was pressed: a word is selected by a double click', () => {
    const words = element({ text: 'Two of three', control: false });
    const pressed = at(words);
    Object.assign(words, { textContent: 'Three of three' });
    expect(slidUnder(pressed, at(words, 90), now(words))).toBe(false);
    // An option that was no control of ours closed its list: the page under it is pressed next.
    expect(slidUnder(pressed, at(next, 90), now(next))).toBe(true);
  });

  it('stops a press where the page left nothing at the last one’s place', () => {
    expect(slidUnder(at(first), at(next, 90), now(null))).toBe(true);
  });

  it('takes what a press slipped onto: it was there before', () => {
    // Down on one at 100, up on its neighbour at 200, which chooses neither.
    const slipped = pressUp(at(first), 200, 100, 50, now(null, { 100: first, 200: next }));
    expect(slidUnder(slipped, at(next, 140, 200), now(null, { 100: first, 200: next }))).toBe(false);
    // The place that counts is the one the pointer was left at.
    expect(slidUnder(slipped, at(next, 140, 100), now(next))).toBe(false);
  });

  it('stops a press when what stood at either end of the last one is gone', () => {
    const slipped = pressUp(at(first), 200, 100, 50, now(null, { 100: first, 200: next }));
    const other = element({ label: 'Remove Bun' });
    expect(slidUnder(slipped, at(other, 140, 200), now(null, { 100: first, 200: other }))).toBe(true);
    expect(slidUnder(slipped, at(next, 140, 200), now(null, { 100: other, 200: next }))).toBe(true);
  });

  it('counts the time from where the last one came up, and a place outside the window as nothing that could go', () => {
    const late = pressUp(at(first), 200, 100, 500, now(null, { 100: first, 200: next }));
    const other = element({ label: 'Remove Bun' });
    expect(slidUnder(late, at(other, 500 + SEEN_AFTER_MS - 1, 200), now(other))).toBe(true);
    expect(slidUnder(late, at(other, 500 + SEEN_AFTER_MS, 200), now(other))).toBe(false);
    const outside = pressUp(at(first), -5, 100, 50, now(null, { 100: first }));
    expect(slidUnder(outside, at(next, 140, 5), now(null, { 100: first, 5: next }))).toBe(false);
  });
});

describe('mountSecondPress', () => {
  type Heard = (event: unknown) => void;
  const start = () => {
    const heard = new Map<string, Heard>();
    /** What stands on the screen, by its height: `it` everywhere else. */
    const under: { it: Element | null; at: Record<number, Element> } = { it: null, at: {} };
    const addEventListener = vi.fn((type: string, listener: Heard) => void heard.set(type, listener));
    mountSecondPress({ addEventListener, document: { elementFromPoint: (_: number, y: number) => under.at[y] ?? under.it } } as unknown as Parameters<typeof mountSecondPress>[0]);
    /** Sends one event, and says what became of it: '' for left alone. */
    const send = (type: string, target: Element, timeStamp: number, more: object = {}) => {
      const event = { type, target, timeStamp, button: 0, isPrimary: true, clientX: 50, clientY: 50, detail: 1, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn(), ...more };
      heard.get(type)!(event);
      return [event.preventDefault.mock.calls.length > 0 && 'prevented', event.stopImmediatePropagation.mock.calls.length > 0 && 'stopped'].filter(Boolean).join(' and ');
    };
    const press = (target: Element, ms: number, more: object = {}) => ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].map((type) => send(type, target, type.endsWith('down') ? ms : ms + 20, more));
    return { addEventListener, under, send, press };
  };
  const first = element({ label: 'Remove Go' });
  const next = element({ label: 'Remove React' });
  const LEFT_ALONE = ['', '', '', '', ''];
  // Preventing the mousedown keeps the focus where it is, and preventing the click keeps a link or a box as it is.
  const STOPPED = ['stopped', 'prevented and stopped', 'stopped', 'prevented and stopped', 'prevented and stopped'];

  it('hears a press before every other listener', () => {
    const { addEventListener } = start();
    expect(addEventListener.mock.calls.map(([type]) => type)).toEqual(['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'pointercancel']);
    for (const call of addEventListener.mock.calls as unknown[][]) expect(call[2]).toEqual({ capture: true });
  });

  it('takes the first press, and stops all of the second on what slid under it', () => {
    const { under, press } = start();
    under.it = first;
    expect(press(first, 1000)).toEqual(LEFT_ALONE);
    under.it = next;
    expect(press(next, 1110)).toEqual(STOPPED);
  });

  it('counts the time from the end of the press it took, not from one it stopped', () => {
    const { under, press } = start();
    press(first, 1000);
    under.it = next;
    expect(press(next, 1300)).toEqual(STOPPED);
    expect(press(next, 1619)).toEqual(STOPPED);
    expect(press(next, 1620)).toEqual(LEFT_ALONE);
  });

  it('goes by where the press ended: an option chosen with the button held down', () => {
    const { under, send, press } = start();
    under.it = next;
    send('pointerdown', first, 1000);
    send('pointerup', next, 1500, { clientY: 200 });
    expect(press(next, 1600)).toEqual(LEFT_ALONE);
    // The list opened over its trigger, and closed as the option was chosen: the trigger stands where it was.
    const option = element({ text: 'Kampala' });
    const held = start();
    held.under.at = { 50: first, 200: option };
    held.send('pointerdown', first, 1000);
    held.send('pointerup', option, 1500, { clientY: 200 });
    held.under.at = { 50: first, 200: next };
    expect(held.press(next, 1600, { clientY: 200 })).toEqual(STOPPED);
  });

  it('takes the neighbour a press slipped onto, whatever the event says a finger was lifted from', () => {
    const { under, send, press } = start();
    under.at = { 50: first, 200: next };
    send('pointerdown', first, 1000);
    send('pointerup', first, 1200, { clientY: 200 });
    expect(press(next, 1300, { clientY: 200 })).toEqual(LEFT_ALONE);
  });

  it('leaves the page’s own scrollbar alone: it brings its thumb under the pointer', () => {
    const { under, press } = start();
    const inBar = () => Object.assign(element({ control: false }), { closest: (what: string) => (what === '.scrollbar' ? element() : null) });
    const track = inBar();
    const thumb = inBar();
    under.it = track;
    expect(press(track, 1000)).toEqual(LEFT_ALONE);
    under.it = thumb;
    expect(press(thumb, 1100)).toEqual(LEFT_ALONE);
    // Whoever moved the page by its bar isn't surprised by what stands there after it.
    under.it = next;
    expect(press(next, 1200)).toEqual(LEFT_ALONE);
    // And one on the bar right after a press on the page: a list that got shorter moves its thumb too.
    const page = start();
    page.press(first, 1000);
    page.under.it = thumb;
    expect(page.press(thumb, 1100)).toEqual(LEFT_ALONE);
    page.under.it = next;
    expect(page.press(next, 1200)).toEqual(LEFT_ALONE);
  });

  it('knows the bar by the class it is made with', () => {
    expect(readFileSync(new URL('./scrollbar.ts', import.meta.url), 'utf8')).toContain("bar.className = 'scrollbar';");
    expect(readFileSync(new URL('./second-press.ts', import.meta.url), 'utf8')).toContain("const SCROLLBAR = '.scrollbar';");
  });

  it('never stops a click that a key made', () => {
    const { under, press, send } = start();
    press(first, 1000);
    under.it = next;
    send('pointerdown', next, 1100);
    expect(send('click', next, 1110, { detail: 0 })).toBe('');
    // And one stopped press stops no more than its own click: some tools for the blind send a click with no press.
    press(first, 3000);
    press(next, 3100);
    expect(send('click', next, 3200)).toBe('');
  });

  it('leaves another button of the mouse and a second finger alone', () => {
    const { under, press, send } = start();
    press(first, 1000);
    under.it = next;
    send('pointerdown', next, 1100);
    expect([send('pointerdown', next, 1200, { button: 2 }), send('mousedown', next, 1200, { button: 2 })]).toEqual(['', '']);
    expect(press(next, 1300)).toEqual(STOPPED);
    expect(send('pointerdown', next, 1400, { isPrimary: false })).toBe('');
    // Neither is a press of its own to go by: the time still runs from the first.
    expect(press(next, 1500)).toEqual(STOPPED);
  });

  it('forgets a finger that went on to scroll', () => {
    const { under, send, press } = start();
    send('pointerdown', first, 1000);
    send('pointercancel', first, 1100);
    under.it = next;
    expect(press(next, 1200)).toEqual(LEFT_ALONE);
  });

  it('is started once, before the app is drawn', () => {
    const main = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
    expect(main.match(/mountSecondPress\(\);/g)).toHaveLength(1);
    expect(main.indexOf('mountSecondPress();')).toBeLessThan(main.indexOf('createRoot(root)'));
  });
});

describe('the X of a row that has no id says how many stand in its list', () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

  it.each([
    ['a requirement or a knockout', './screens/Applications.tsx', 'label={b.remove(text)} data-one-of={brief.requirements.length + brief.knockouts.length}'],
    ['a link of the person', './screens/BankEdit.tsx', 'label={p.removeLink} data-one-of={person.links.length}'],
    ['a word to avoid', './screens/BankParts.tsx', 'label={v.removeAvoid(held)} data-one-of={bank.voice.avoid.length}'],
    ['a proof link', './screens/Profile.tsx', 'label={p.remove(number)} data-one-of={links.length}'],
    ['a background fact', './screens/Profile.tsx', 'label={b.remove(index + 1)} data-one-of={facts.length}'],
  ])('%s', (_, path, words) => {
    expect(source(path).replace(/\s+/g, ' ')).toContain(words);
  });
});
