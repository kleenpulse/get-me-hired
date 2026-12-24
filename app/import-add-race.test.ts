import { describe, expect, it } from 'vitest';
import type { SuggestedEntry } from '@/core/write-ups';
import { addGate, newSuggestion, refusedSuggestion, type Suggestion } from './bank-screen';

const entry: SuggestedEntry = {
  title: 'Tide Chart',
  link: '',
  date: '',
  stack: [],
  dates: [],
  file: 'tide-chart.md',
  facts: [
    { text: 'Drew the tide for 40 harbours.', heading: '', numbers: [], dates: [] },
    { text: 'Cut the load time by half.', heading: '', numbers: [], dates: [] },
  ],
};

// The card as Bank holds it: every change is an update of what is held then.
function heldCard(start: Suggestion) {
  let held = start;
  return {
    get held() {
      return held;
    },
    onChange: (update: (held: Suggestion) => Suggestion) => {
      held = update(held);
    },
  };
}

// An add held open until it is let go.
function heldWork<T>(answer: T) {
  let release = () => {};
  let runs = 0;
  const open = new Promise<void>((resolve) => {
    release = resolve;
  });
  const work = async () => {
    runs++;
    await open;
    return answer;
  };
  return { work, release: () => release(), runs: () => runs };
}

// The card's own controls change nothing while its add runs (app/form-draft.test.ts). A refusal is still put on the card as
// it is held then: whatever else reached it meanwhile stays.
describe('a refused add keeps what changed on the card while it ran', () => {
  it('a decision, a typed name and an edit made during the add stay', async () => {
    const start = newSuggestion('s0', entry, null);
    const card = heldCard({ ...start, decisions: ['keep', 'edit'] });
    const gate = addGate(new Set(), () => {});
    const { work, release } = heldWork({ kind: 'invalid' as const });
    const adding = gate('s0', work).then(() => card.onChange((held) => refusedSuggestion(held, 'No.')));
    card.onChange((held) => ({ ...held, decisions: ['drop', 'edit'] }));
    card.onChange((held) => ({ ...held, form: { ...held.form, project: { ...held.form.project, name: 'Typed while it ran' } } }));
    card.onChange((held) => ({ ...held, edits: ['', 'My words.'] }));
    const before = card.held;
    release();
    await adding;
    expect(card.held).toEqual({ ...before, showErrors: true, problem: 'No.', attempt: 1 });
    expect([card.held.decisions, card.held.form.project.name, card.held.edits]).toEqual([['drop', 'edit'], 'Typed while it ran', ['', 'My words.']]);
  });

  it('the same words again are a new refusal, and the card passed in is not changed', () => {
    const start = newSuggestion('s0', entry, null);
    const once = refusedSuggestion(start, 'No.');
    expect([start.attempt, start.problem, once.attempt, refusedSuggestion(once, 'No.').attempt]).toEqual([0, null, 1, 2]);
  });
});

describe('addGate: one add at a time for each card', () => {
  it('a second add on the same card runs nothing, also through a gate made by a later render', async () => {
    const running = new Set<string>();
    const shown: string[][] = [];
    const show = (now: ReadonlySet<string>) => shown.push([...now]);
    const { work, release, runs } = heldWork('added');
    const first = addGate(running, show)('s0', work);
    const second = addGate(running, show)('s0', work);
    expect([runs(), shown]).toEqual([1, [['s0']]]);
    release();
    expect(await second).toBeNull();
    expect(await first).toBe('added');
    expect(shown).toEqual([['s0'], []]);
  });

  it('another card adds meanwhile, and each one ends alone', async () => {
    const running = new Set<string>();
    const shown: string[][] = [];
    const gate = addGate(running, (now) => shown.push([...now]));
    const a = heldWork('a');
    const b = heldWork('b');
    const [first, second] = [gate('x0-skills', a.work), gate('x0-links', b.work)];
    a.release();
    expect(await first).toBe('a');
    expect([...running]).toEqual(['x0-links']);
    b.release();
    expect(await second).toBe('b');
    expect(shown).toEqual([['x0-skills'], ['x0-skills', 'x0-links'], ['x0-links'], []]);
  });

  it('an add that throws lets the card go, and the error comes through', async () => {
    const running = new Set<string>();
    const gate = addGate(running, () => {});
    await expect(gate('s0', () => Promise.reject(new Error('gone')))).rejects.toThrow('gone');
    expect(running.size).toBe(0);
    expect(await gate('s0', async () => 'again')).toBe('again');
  });
});
