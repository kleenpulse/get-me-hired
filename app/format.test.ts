import { describe, expect, it } from 'vitest';
import { datedDay, roleText, shortDate } from './format';
import { strings } from './strings';

describe('the role, in words (AC-6.2)', () => {
  it('shows the role when there is one', () => {
    expect(roleText({ type: 'post', role: 'Design Engineer', signals: [] })).toBe('Design Engineer');
  });

  it('says "unknown" when a hiring post has no role we could confirm', () => {
    expect(roleText({ type: 'post', role: '', signals: [] })).toBe(strings.unknown);
  });

  it('says "No open role listed" only for a funding lead that lists none', () => {
    expect(roleText({ type: 'funding', role: '', signals: ['no-open-role'] })).toBe('No open role listed');
    expect(roleText({ type: 'funding', role: '', signals: [] })).toBe(strings.unknown);
  });
});

describe('a day with its year when the year is not this one', () => {
  it('is the short date inside this year', () => {
    expect(datedDay('2026-12-20', '2026-12-03')).toBe(shortDate('2026-12-20'));
    expect(datedDay('2026-01-01', '2026-12-31')).toBe(shortDate('2026-01-01'));
  });

  it('names the year for a day of another year, before or after', () => {
    for (const [day, year] of [
      ['2025-12-03', '2025'],
      ['2027-01-01', '2027'],
    ] as const) {
      const words = datedDay(day, '2026-12-03');
      expect(words).toContain(year);
      expect(words).not.toBe(shortDate(day));
    }
  });
});

describe('a date cell that is no real day', () => {
  it('comes back as written, never as a guess and never as a throw', () => {
    for (const cell of ['last week', '', '2026-02-30', '2026-12-3', '12/20/2026']) {
      expect(shortDate(cell)).toBe(cell);
      expect(datedDay(cell, '2026-12-03')).toBe(cell);
    }
  });

  it('leaves a real day as it was read before', () => {
    expect(shortDate('2026-11-14')).toBe(new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(new Date(2026, 10, 14)));
  });
});
