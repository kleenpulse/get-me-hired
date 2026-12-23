import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { mountHeldEnter, repeatsPress } from './held-enter';

/** Stands for an element: `inside` is the tag names from it up to the page. */
const element = (...inside: string[]) => ({ closest: (tag: string) => (inside.includes(tag) ? {} : null) }) as unknown as EventTarget;
const key = (change: Partial<{ key: string; repeat: boolean; target: EventTarget | null }> = {}) => ({ key: 'Enter', repeat: true, target: element('button', 'div'), ...change });

describe('a held Enter presses a button once', () => {
  it('stops a repeat on a button, and on an icon or a label inside one', () => {
    expect(repeatsPress(key())).toBe(true);
    expect(repeatsPress(key({ target: element('svg', 'button', 'li') }))).toBe(true);
  });

  it('leaves the first press alone, and every other key', () => {
    expect(repeatsPress(key({ repeat: false }))).toBe(false);
    for (const other of [' ', 'Tab', 'ArrowDown', 'Escape', 'a']) expect(repeatsPress(key({ key: other }))).toBe(false);
  });

  it('leaves a repeat in a field, a text area, a link or nowhere alone', () => {
    for (const tag of ['input', 'textarea', 'a']) expect(repeatsPress(key({ target: element(tag, 'form') }))).toBe(false);
    // The page itself has no closest(), and an event can have no target.
    expect(repeatsPress(key({ target: {} as EventTarget }))).toBe(false);
    expect(repeatsPress(key({ target: null }))).toBe(false);
  });

  it('stops only the browser’s press: the event still reaches every handler', () => {
    const listen = vi.fn();
    mountHeldEnter({ addEventListener: listen });
    expect(listen).toHaveBeenCalledExactlyOnceWith('keydown', expect.any(Function), { capture: true });
    const heard = listen.mock.calls[0]![1] as (event: unknown) => void;
    const event = (change: Parameters<typeof key>[0]) => ({ ...key(change), preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() });
    const repeat = event({});
    heard(repeat);
    expect(repeat.preventDefault).toHaveBeenCalledOnce();
    expect(repeat.stopPropagation).not.toHaveBeenCalled();
    expect(repeat.stopImmediatePropagation).not.toHaveBeenCalled();
    const first = event({ repeat: false });
    heard(first);
    expect(first.preventDefault).not.toHaveBeenCalled();
  });

  it('is started once, before the app is drawn', () => {
    const main = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
    expect(main.match(/mountHeldEnter\(\);/g)).toHaveLength(1);
    expect(main.indexOf('mountHeldEnter();')).toBeLessThan(main.indexOf('createRoot(root)'));
  });
});
