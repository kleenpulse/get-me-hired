// AC-13.3: coverage reads as counts, and no percent sign appears on the evidence screen. This checks the app's own
// words for the Fit and Evidence cards and the coverage readout. A fact's own words are exempt: they are the user's
// true statements, shown whole ("failed payments fell by 18%"), not a score the app gives.

import { describe, expect, it } from 'vitest';
import { strings } from './strings';

function words(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function') {
    const sample = { musts: 8, backed: 6, partly: 1, gap: 1, undecided: 0, toCheck: 1 };
    return [String((value as (...args: unknown[]) => unknown)(sample, 'x', 3))];
  }
  if (value && typeof value === 'object') return Object.values(value).flatMap(words);
  return [];
}

describe('no percent on the evidence screen (AC-13.3)', () => {
  it('holds no "%" in the Fit and Evidence words, the coverage readout included', () => {
    const all = [...words(strings.applications.fit), ...words(strings.applications.evidence)];
    expect(all.length).toBeGreaterThan(20);
    for (const text of all) expect(text, text).not.toContain('%');
    expect(strings.applications.evidence.coverage({ musts: 8, backed: 6, partly: 1, gap: 1, undecided: 0, toCheck: 0 })).toBe('6 of 8 musts backed · 1 partly · 1 gap · 0 not decided');
  });
});
