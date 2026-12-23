import { describe, expect, it } from 'vitest';
import { isAnswer, SEEN_AFTER_MS } from './question';

describe('a press answers a question only once it could be seen', () => {
  it('is no answer before that: the second press of a double click, or one made before the question was drawn', () => {
    expect(isAnswer(1000, 1000)).toBe(false);
    expect(isAnswer(1000, 1200)).toBe(false);
    expect(isAnswer(1000, 1000 + SEEN_AFTER_MS - 1)).toBe(false);
    expect(isAnswer(1000, 940)).toBe(false);
  });

  it('is no answer while no question is open', () => {
    expect(isAnswer(Infinity, 1000)).toBe(false);
  });

  it('is an answer from then on', () => {
    expect(isAnswer(1000, 1000 + SEEN_AFTER_MS)).toBe(true);
    expect(isAnswer(1000, 60_000)).toBe(true);
  });

  it('waits longer than a slow double click', () => {
    // Windows' default time between the two clicks.
    expect(SEEN_AFTER_MS).toBeGreaterThan(500);
  });
});
