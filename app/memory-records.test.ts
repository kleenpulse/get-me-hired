import { describe, expect, it } from 'vitest';
import type { Posting } from '@/core/posting';
import { applyInMemory } from './memory-records';
import type { ApplicationRecord } from './storage';

const posting = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });

describe('records kept in memory when nothing can be stored (FRD D24)', () => {
  it('keeps a new record, so the post can be opened after it is made', () => {
    const records = new Map<string, ApplicationRecord>();
    expect(applyInMemory(records, { create: [{ folder: 'a', posting: posting('One') }] })).toBe(true);
    expect(records.get('a')).toEqual({ folder: 'a', posting: posting('One'), writtenAt: 1 });
  });

  it('refuses a new record whose folder is taken, and changes nothing', () => {
    const records = new Map<string, ApplicationRecord>([['a', { folder: 'a', posting: posting('Mine'), writtenAt: 3 }]]);
    expect(applyInMemory(records, { create: [{ folder: 'b', posting: posting('New') }, { folder: 'a', posting: posting('Theirs') }] })).toBe(false);
    expect([...records.keys()]).toEqual(['a']);
    expect(records.get('a')?.posting.text).toBe('Mine');
  });

  it('replaces and changes records, counting writtenAt up', () => {
    const records = new Map<string, ApplicationRecord>([
      ['a', { folder: 'a', posting: posting('Jane'), writtenAt: 1 }],
      ['b', { folder: 'b', posting: posting('Other'), writtenAt: 1 }],
    ]);
    applyInMemory(records, { replace: [{ folder: 'b', posting: posting('Backup') }], each: (record) => (record.posting.text === 'Jane' ? { posting: posting('(removed)') } : null) });
    expect(records.get('a')).toMatchObject({ posting: { text: '(removed)' }, writtenAt: 2 });
    expect(records.get('b')).toMatchObject({ posting: { text: 'Backup' }, writtenAt: 2 });
  });
});

describe('a change that names one new folder twice (FIX 2)', () => {
  it('is refused and changes nothing, as storage refuses it', () => {
    const records = new Map<string, ApplicationRecord>();
    expect(applyInMemory(records, { create: [{ folder: 'a', posting: posting('One') }, { folder: 'a', posting: posting('Two') }] })).toBe(false);
    expect(records.size).toBe(0);
  });
});
