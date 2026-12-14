import { describe, expect, it } from 'vitest';
import { commitLedger } from './commit-ledger';

describe('the copies a commit writes itself (one commit, one transaction)', () => {
  it('knows a result noted while its entry is open', () => {
    const ledger = commitLedger<object>();
    const current = {};
    const result = {};
    const entry = ledger.open();
    entry.note(result, current);
    entry.close();
    expect(ledger.made(result)).toBe(true);
  });

  it('knows every result of one pass, as when React runs the change twice in development', () => {
    const ledger = commitLedger<object>();
    const current = {};
    const first = {};
    const second = {};
    const entry = ledger.open();
    entry.note(first, current);
    entry.note(second, current);
    entry.close();
    expect(ledger.made(first)).toBe(true);
    expect(ledger.made(second)).toBe(true);
  });

  it('never knows a result made after the entry closed, so the save effect writes it', () => {
    // React runs the change again in a later render when an update before it was skipped (a rebase): that copy
    // was never written by the commit, which had already written the first one.
    const ledger = commitLedger<object>();
    const current = {};
    const entry = ledger.open();
    entry.note({}, current);
    entry.close();
    const rebased = {};
    entry.note(rebased, {});
    expect(ledger.made(rebased)).toBe(false);
  });

  it('never knows a result that changed nothing', () => {
    const ledger = commitLedger<object>();
    const current = {};
    const entry = ledger.open();
    entry.note(current, current);
    entry.close();
    expect(ledger.made(current)).toBe(false);
  });

  it('keeps two entries apart: closing one leaves the next open', () => {
    const ledger = commitLedger<object>();
    const one = ledger.open();
    one.close();
    const two = ledger.open();
    const result = {};
    one.note({}, {});
    two.note(result, {});
    two.close();
    expect(ledger.made(result)).toBe(true);
  });

  it('never knows an object no entry noted', () => {
    const ledger = commitLedger<object>();
    expect(ledger.made({})).toBe(false);
  });
});
