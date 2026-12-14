import { describe, expect, it } from 'vitest';
import { heldProblems, pruneHeld, type CardMemory } from './bank-screen';

const memory = (entries: [string, CardMemory][]): ReadonlyMap<string, CardMemory> => new Map(entries);
const problem = (text: string, attempt: number) => ({ text, attempt });

describe('heldProblems', () => {
  it('stores a refusal under the name, and leaves other names alone', () => {
    const y = { problem: problem('Y was refused.', 1), rename: null };
    const next = heldProblems(memory([['Y', y]]), 'X', { kind: 'refuse', text: 'X was refused.', attempt: 2 });
    expect(next.get('X')).toEqual({ problem: problem('X was refused.', 2), rename: null });
    expect(next.get('Y')).toBe(y);
  });

  it('start clears the name’s refusal; a refusal after it is stored with the attempt it is given (the panel’s counter supplies a higher one)', () => {
    let held = heldProblems(new Map(), 'X', { kind: 'refuse', text: 'Taken.', attempt: 1 });
    held = heldProblems(held, 'X', { kind: 'start' });
    expect(held.has('X')).toBe(false);
    held = heldProblems(held, 'X', { kind: 'refuse', text: 'Taken.', attempt: 2 });
    expect(held.get('X')?.problem?.attempt).toBe(2);
  });

  it('start and clear touch only the refusal: a rename draft under the name stays', () => {
    const held = memory([['X', { problem: problem('Taken.', 1), rename: 'X Lang' }]]);
    expect(heldProblems(held, 'X', { kind: 'start' }).get('X')).toEqual({ problem: null, rename: 'X Lang' });
    expect(heldProblems(held, 'X', { kind: 'clear' }).get('X')).toEqual({ problem: null, rename: 'X Lang' });
  });

  it('a draft is set and dropped on its own, and an entry holding nothing is removed', () => {
    let held = heldProblems(new Map(), 'X', { kind: 'draft', text: 'X Lang' });
    expect(held.get('X')).toEqual({ problem: null, rename: 'X Lang' });
    held = heldProblems(held, 'X', { kind: 'draft', text: null });
    expect(held.has('X')).toBe(false);
  });

  it('never changes the map passed in, and gives it back when nothing changes', () => {
    const before = memory([['X', { problem: problem('Taken.', 1), rename: null }]]);
    const copy = new Map(before);
    heldProblems(before, 'X', { kind: 'clear' });
    heldProblems(before, 'Y', { kind: 'refuse', text: 'No.', attempt: 2 });
    expect(before).toEqual(copy);
    expect(heldProblems(before, 'Y', { kind: 'start' })).toBe(before);
  });

  it('keeps a name that is an object key word as a name', () => {
    const held = heldProblems(new Map(), '__proto__', { kind: 'refuse', text: 'Taken.', attempt: 1 });
    expect(held.get('__proto__')).toEqual({ problem: problem('Taken.', 1), rename: null });
    expect(held.get('constructor')).toBeUndefined();
    expect(heldProblems(held, '__proto__', { kind: 'clear' }).size).toBe(0);
  });
});

describe('pruneHeld', () => {
  const entry = (text: string): CardMemory => ({ problem: problem(text, 1), rename: null });

  it('drops a name the bank no longer holds, and keeps a held one', () => {
    const held = memory([
      ['X', entry('x')],
      ['Y', entry('y')],
    ]);
    const next = pruneHeld(held, ['Y'], new Set());
    expect([...next.keys()]).toEqual(['Y']);
  });

  it('keeps a gone name while a run on it is in flight, its rename draft included', () => {
    const held = memory([['X', { problem: null, rename: 'X Lang' }]]);
    expect(pruneHeld(held, ['X Lang'], new Set(['X']))).toBe(held);
  });

  it('gives the map back when nothing is dropped, and never changes the one passed in', () => {
    const held = memory([['X', entry('x')]]);
    expect(pruneHeld(held, ['X'], new Set())).toBe(held);
    pruneHeld(held, [], new Set());
    expect(held.has('X')).toBe(true);
  });
});
