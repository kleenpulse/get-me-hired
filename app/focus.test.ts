import { describe, expect, it } from 'vitest';
import { focusFell } from './focus';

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
