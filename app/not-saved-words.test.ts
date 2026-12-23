import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { strings } from './strings';

// A change that wasn't saved comes back the same way whether another tab saved first or storage failed, so a sentence
// that names only the other tab is wrong half the time.
describe('a sentence for a change that wasn’t saved names both causes', () => {
  it('every one of them, read from strings.ts so a new one can’t be missed', () => {
    const lines = readFileSync(new URL('./strings.ts', import.meta.url), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.includes('at the same moment') && !line.startsWith('//') && !line.startsWith('*'));
    const oneCause = lines.filter((line) => !line.includes('at the same moment, or this browser couldn’t save.')).map((line) => line.split(':')[0]);
    expect(lines.length).toBeGreaterThan(oneCause.length);
    // A Save to the linked folder that couldn't bring its files in: the owner is asked about its words apart.
    expect(oneCause).toEqual(['mergeNotSaved']);
  });

  it('the three that named only the other tab, word for word', () => {
    const nothing = 'Nothing was saved: another tab saved changes at the same moment, or this browser couldn’t save. Try again.';
    expect(strings.bank.edit.notSaved).toBe(nothing);
    expect(strings.applications.notSaved).toBe(nothing);
    expect(strings.lead.notDeleted('Bo Ferris')).toBe('Bo Ferris was not deleted: another tab saved changes at the same moment, or this browser couldn’t save. Try again.');
  });
});
