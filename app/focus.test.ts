import { describe, expect, it } from 'vitest';
import { focusFell, focusLeft, focusLost } from './focus';

describe('focusFell', () => {
  const body = { id: 'body' } as unknown as Element;
  const button = { id: 'button' } as unknown as Element;

  it('is true when nothing holds the focus, or the page itself does', () => {
    expect(focusFell(null, body)).toBe(true);
    expect(focusFell(body, body)).toBe(true);
  });

  it('is false when a control holds it', () => {
    expect(focusFell(button, body)).toBe(false);
  });
});

describe('focusLost', () => {
  const body = { id: 'body' } as unknown as Element;
  const control = (extra: object) => ({ id: 'control', ...extra }) as unknown as Element;

  it('is true when the focus fell to the page', () => {
    expect(focusLost(null, body)).toBe(true);
    expect(focusLost(body, body)).toBe(true);
  });

  it('is true when the control holding it is disabled: a button, or a field', () => {
    expect(focusLost(control({ tagName: 'BUTTON', disabled: true }), body)).toBe(true);
    expect(focusLost(control({ tagName: 'INPUT', disabled: true }), body)).toBe(true);
  });

  it('is false when a control that can be used holds it', () => {
    expect(focusLost(control({ tagName: 'BUTTON', disabled: false }), body)).toBe(false);
    expect(focusLost(control({ tagName: 'H3' }), body)).toBe(false);
  });

  it('is false for a control that only says it is disabled: the browser leaves the focus on it', () => {
    const said = { id: 'said', getAttribute: (name: string) => (name === 'aria-disabled' ? 'true' : null) } as unknown as Element;
    expect(focusLost(said, body)).toBe(false);
  });
});

describe('focusLeft: a blur, and what holds the focus as it is sent', () => {
  const button = {} as Element;
  const body = {} as Element;

  it('says yes when the focus went elsewhere on the page, or to nothing', () => {
    expect(focusLeft(button, body)).toBe(true);
    expect(focusLeft(button, {} as Element)).toBe(true);
    expect(focusLeft(button, null)).toBe(true);
  });

  it('says no when the window was left: the page still holds it there', () => {
    expect(focusLeft(button, button)).toBe(false);
  });
});
