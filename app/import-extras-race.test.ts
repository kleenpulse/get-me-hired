import { describe, expect, it } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import type { Bank } from '@/core/bank';
import { addPersonLinks, type EditResult } from '@/core/bank-edit';
import { addSkills } from '@/core/cv-import';
import { addOrRemark, type LinkRow, type SkillRow } from './bank-screen';
import { strings } from './strings';

// A card's rows as the screen holds them. onChange takes rows or an update, so a change that comes while an add waits
// lands on the rows held then, as React's state would. The card's own controls make none (app/form-draft.test.ts); the
// update stays all the same, for whatever else reaches the rows meanwhile.
function cardState<Row>(start: Row[]) {
  let rows = start;
  const changes: number[] = [];
  return {
    get rows() {
      return rows;
    },
    changes,
    onChange: (next: Row[] | ((current: Row[]) => Row[])) => {
      changes.push(1);
      rows = typeof next === 'function' ? next(rows) : next;
    },
  };
}

// useEdit's run, held until released, then applied to `bank` (the newest, after another tab's add). A refusal is
// null, as useEdit gives it.
function heldRun(bank: Bank) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const run = async (change: (bank: Bank) => EditResult) => {
    await gate;
    const result = change(bank);
    return result.kind === 'ok' ? result : null;
  };
  return { run, release: () => release() };
}

const withSkill = (name: string): Bank => ({ ...sampleBank(), skills: [...sampleBank().skills, { name, aliases: [], group: 'language', factIds: [] }] });

const skill = (name: string, group: SkillRow['group'], decision: SkillRow['decision'] = 'keep'): SkillRow => ({ name, group, held: false, decision });

describe('an add refused as taken keeps what changed on the rows while it waited', () => {
  it('skills: a decision and a group changed during the add stay, and the taken row is held', async () => {
    const card = cardState<SkillRow>([skill('Zig', 'language'), skill('Elixir', 'language'), skill('Blender', 'tool')]);
    const clicked = card.rows;
    const { run, release } = heldRun(withSkill('Zig'));
    const notes: string[] = [];
    const done: string[] = [];
    const adding = addOrRemark({
      run,
      rows: clicked,
      change: (bank) => addSkills(bank, clicked.map((row) => ({ name: row.name, group: row.group ?? 'tool' }))),
      taken: 'skill-taken',
      onChange: card.onChange,
      onDone: (message) => done.push(message),
      refuse: (text) => notes.push(text),
    });
    // While the add waits: Elixir dropped, Blender's group changed.
    card.onChange((rows) => rows.map((row) => (row.name === 'Elixir' ? { ...row, decision: 'drop' } : row)));
    card.onChange((rows) => rows.map((row) => (row.name === 'Blender' ? { ...row, group: 'practice' } : row)));
    release();
    expect(await adding).toBeNull();
    expect(card.rows).toEqual([
      { name: 'Zig', group: 'language', held: true, decision: null },
      { name: 'Elixir', group: 'language', held: false, decision: 'drop' },
      { name: 'Blender', group: 'practice', held: false, decision: 'keep' },
    ]);
    expect([notes, done]).toEqual([[strings.bank.import.remarked], []]);
  });

  it('links: a label and a decision changed during the add stay', async () => {
    const link = (url: string): LinkRow => ({ url, show: url, label: '', held: false, decision: 'keep' });
    const card = cardState<LinkRow>([link('https://kofi.example/work'), link('https://blog.example/kofi')]);
    const clicked = card.rows;
    const taken: Bank = { ...sampleBank(), person: { ...sampleBank().person, links: [...sampleBank().person.links, { label: '', url: 'https://kofi.example/work', show: '' }] } };
    const { run, release } = heldRun(taken);
    const adding = addOrRemark({
      run,
      rows: clicked,
      change: (bank) => addPersonLinks(bank, clicked.map((row) => ({ label: row.label, url: row.url, show: row.show }))),
      taken: 'link-taken',
      onChange: card.onChange,
      onDone: () => {},
      refuse: () => {},
    });
    card.onChange((rows) => rows.map((row, at) => (at === 1 ? { ...row, label: 'Blog', decision: 'drop' } : row)));
    release();
    expect(await adding).toBeNull();
    expect(card.rows.map((row) => [row.held, row.decision, row.label])).toEqual([
      [true, null, ''],
      [false, 'drop', 'Blog'],
    ]);
  });

  it('closes the card when every row is held now, and changes no rows', async () => {
    const card = cardState<SkillRow>([skill('Zig', 'language')]);
    const { run, release } = heldRun(withSkill('Zig'));
    const done: string[] = [];
    const adding = addOrRemark({
      run,
      rows: card.rows,
      change: (bank) => addSkills(bank, [{ name: 'Zig', group: 'language' }]),
      taken: 'skill-taken',
      onChange: card.onChange,
      onDone: (message) => done.push(message),
      refuse: () => {},
    });
    release();
    expect(await adding).toBeNull();
    expect([done, card.changes.length]).toEqual([[strings.bank.import.heldNow], 0]);
  });

  it('marks nothing after another refusal', async () => {
    const card = cardState<SkillRow>([skill('Zig', 'language')]);
    const { run, release } = heldRun(withSkill('Zig'));
    const notes: string[] = [];
    const adding = addOrRemark({
      run,
      rows: card.rows,
      change: (bank) => addSkills(bank, []),
      taken: 'skill-taken',
      onChange: card.onChange,
      onDone: () => {},
      refuse: (text) => notes.push(text),
    });
    release();
    expect(await adding).toBeNull();
    expect([notes, card.changes.length, card.rows[0]?.held]).toEqual([[], 0, false]);
  });
});
