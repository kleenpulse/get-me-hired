import { describe, expect, it } from 'vitest';
import { folderSaveMessage, type SaveOutcome } from './folder-message';

const outcome = (change: Partial<SaveOutcome>): SaveOutcome => ({ wrote: 0, backedUp: false, keptAsWritten: 0, blockedRows: 0, heldPeople: 0, cvLeft: 0, added: 0, ...change });

describe('the words after a Save to the folder (FIX 1)', () => {
  it('says nothing changed only when nothing was written and nothing was left', () => {
    expect(folderSaveMessage(outcome({}), '2026-11-30')).toBe('Your folder already has everything here. Nothing was changed.');
  });

  it('says what was left when nothing was written', () => {
    const text = folderSaveMessage(outcome({ cvLeft: 1 }), '2026-11-30');
    expect(text).toMatch(/^Nothing was written to your folder\. 1 CV file or row in your folder was changed outside this browser/);
    expect(text).toContain('may still hold details of a person you deleted here');
    expect(text).not.toContain('already has everything');
  });

  it('says what was written and what was left', () => {
    const text = folderSaveMessage(outcome({ wrote: 2, cvLeft: 1, backedUp: true }), '2026-11-30');
    expect(text).toMatch(/^Saved 2 files to your folder\./);
    expect(text).toContain('.get-me-hired/backups/2026-11-30');
    expect(text).toContain('1 CV file or row in your folder was changed outside this browser');
  });
});
