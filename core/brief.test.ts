import { describe, expect, it } from 'vitest';
import type { Bank } from './bank';
import {
  addKnockout,
  addRequirement,
  confirmBrief,
  coverage,
  evidenceFromSkills,
  linkFact,
  quoteInPost,
  readBrief,
  setStrength,
  skillsIn,
  unlinkFact,
  writeBrief,
  type Brief,
} from './brief';

// An invented post and an invented person's bank.
const POST = `Frontend Engineer at Acme

We need someone with 3+ years of React and strong TypeScript.
You will build the checkout with Next.js.

Nice to have: Go or Rust, and some C++.
Must overlap 4 hours with Pacific Time.
This is not a junior role.`;

const bank = {
  skills: [
    { name: 'React', aliases: ['React.js'], group: 'framework', factIds: ['f_react'] },
    { name: 'TypeScript', aliases: ['TS'], group: 'language', factIds: ['f_ts', 'f_both'] },
    { name: 'Go', aliases: [], group: 'language', factIds: [] },
    { name: 'C', aliases: [], group: 'language', factIds: [] },
    { name: 'Figma', aliases: [], group: 'tool', factIds: [] },
  ],
  facts: [
    { id: 'f_react', parent: 'r_acme', text: 'Built a React app.', skills: ['React'], numbers: [], from: { kind: 'self', ref: '' }, flags: {}, order: 0 },
    { id: 'f_ts', parent: 'r_acme', text: 'Moved 3 apps to TypeScript.', skills: ['TypeScript'], numbers: ['3'], from: { kind: 'self', ref: '' }, flags: {}, order: 1 },
    { id: 'f_both', parent: 'r_acme', text: 'A typed React library.', skills: ['typescript', 'React'], numbers: [], from: { kind: 'self', ref: '' }, flags: {}, order: 2 },
  ],
} as unknown as Pick<Bank, 'skills' | 'facts'>;

const empty: Brief = { requirements: [], knockouts: [] };

describe('a quote is in the post, or it is not (AC-12.4)', () => {
  it('finds a quote with case, spacing, dash and quote styles aside, and keeps the post\'s own words', () => {
    expect(quoteInPost(POST, '3+ YEARS of  react')).toBe('3+ years of React');
    expect(quoteInPost('A “full-stack” role', '"full–stack" role')).toBe('“full-stack” role');
  });

  it('finds a quote across a line break and across two paragraphs, as the post has it', () => {
    expect(quoteInPost(POST, 'strong TypeScript. You will build')).toBe('strong TypeScript.\nYou will build');
    expect(quoteInPost(POST, 'with Next.js. Nice to have')).toBe('with Next.js.\n\nNice to have');
  });

  it('refuses a near miss: another number, a dropped "not", another word, or part of a number', () => {
    expect(quoteInPost(POST, '5+ years of React')).toBeNull();
    expect(quoteInPost('We need 15+ years of React.', '5+ years of React')).toBeNull();
    expect(quoteInPost(POST, 'This is a junior role')).toBeNull();
    expect(quoteInPost(POST, 'Must overlap 4 hours with Eastern Time')).toBeNull();
    expect(quoteInPost(POST, 'Should overlap 4 hours')).toBeNull();
    expect(quoteInPost(POST, '   ')).toBeNull();
  });

  it('drops what a draft quoted wrong, counts it apart, and keeps the post\'s words for the rest', () => {
    const drafted: Brief = {
      requirements: [
        { id: 'q1', kind: 'must', label: 'React', quote: '5+ years of React', skills: ['React'] },
        { id: 'q2', kind: 'must', label: 'TypeScript', quote: 'STRONG typescript', skills: ['TypeScript'] },
      ],
      knockouts: [
        { kind: 'time-zone', quote: 'must overlap 4 hours with pacific time' },
        { kind: 'years', quote: 'at least 8 years' },
      ],
    };
    const { brief, couldNotConfirm } = confirmBrief(drafted, POST);
    expect(brief.requirements.map((requirement) => requirement.quote)).toEqual(['strong TypeScript']);
    expect(brief.knockouts).toEqual([{ kind: 'time-zone', quote: 'Must overlap 4 hours with Pacific Time' }]);
    expect(couldNotConfirm.requirements.map((requirement) => requirement.id)).toEqual(['q1']);
    expect(couldNotConfirm.knockouts.map((knockout) => knockout.quote)).toEqual(['at least 8 years']);
  });
});

describe('a brief built by hand (FR-12.5, FR-12.7, AC-12.3, AC-12.5)', () => {
  it('adds a requirement from the post, with the skills its own quote names', () => {
    const added = addRequirement(empty, POST, bank, { kind: 'must', quote: '3+ years of react and strong typescript' });
    expect(added).toEqual({
      kind: 'ok',
      brief: { requirements: [{ id: 'q1', kind: 'must', label: '3+ years of React and strong TypeScript', quote: '3+ years of React and strong TypeScript', skills: ['React', 'TypeScript'] }], knockouts: [] },
    });
    expect(addRequirement(empty, POST, bank, { kind: 'must', quote: '5+ years of React' })).toEqual({ kind: 'invalid', problem: 'These words are not in the post.' });
  });

  it('names skills by whole words only', () => {
    expect(skillsIn('Go or Rust, and some C++', bank)).toEqual(['Go']);
    expect(skillsIn('Worked at Google on React.js', bank)).toEqual(['React']);
    expect(skillsIn('C and C++', bank)).toEqual(['C']);
  });

  it('marks a knockout with its quote, and never decides the user fails it', () => {
    const added = addKnockout(empty, POST, { kind: 'time-zone', quote: 'Must overlap 4 hours with Pacific Time' });
    expect(added).toEqual({ kind: 'ok', brief: { requirements: [], knockouts: [{ kind: 'time-zone', quote: 'Must overlap 4 hours with Pacific Time' }] } });
  });
});

describe('the evidence map and coverage (FR-13.2, FR-13.3, FR-13.5)', () => {
  const brief: Brief = {
    requirements: [
      { id: 'q1', kind: 'must', label: 'TypeScript', quote: 'strong TypeScript', skills: ['TypeScript'] },
      { id: 'q2', kind: 'must', label: 'Go', quote: 'Go', skills: ['Go'] },
      { id: 'q3', kind: 'must', label: 'Next.js', quote: 'Next.js', skills: [] },
      { id: 'q4', kind: 'nice', label: 'React', quote: 'React', skills: ['react'] },
    ],
    knockouts: [],
  };

  it('links a requirement naming TypeScript to every fact tagged TypeScript, and leaves its strength to the user (AC-13.1)', () => {
    const evidence = evidenceFromSkills(brief, bank);
    expect(evidence).toEqual([
      { requirementId: 'q1', factIds: ['f_ts', 'f_both'], strength: null },
      // A skill the bank lists with no fact ("listed, no proof") backs nothing: a gap.
      { requirementId: 'q2', factIds: [], strength: 'gap' },
      { requirementId: 'q3', factIds: [], strength: 'gap' },
      { requirementId: 'q4', factIds: ['f_react', 'f_both'], strength: null },
    ]);
  });

  it('counts the musts only, as counts, with undecided ones apart (AC-13.3)', () => {
    let evidence = evidenceFromSkills(brief, bank);
    expect(coverage(brief, evidence)).toEqual({ musts: 3, backed: 0, partly: 0, gap: 2, undecided: 1 });
    const set = setStrength(evidence, 'q1', 'backed');
    if (set.kind !== 'ok') throw new Error(set.problem);
    evidence = set.evidence;
    expect(coverage(brief, evidence)).toEqual({ musts: 3, backed: 1, partly: 0, gap: 2, undecided: 0 });
  });

  it('never links a fact the bank doesn\'t hold (AC-13.2), and turns a gap into an open link', () => {
    const evidence = evidenceFromSkills(brief, bank);
    expect(linkFact(evidence, bank, 'q2', 'f_999')).toEqual({ kind: 'invalid', problem: '"f_999" is not a fact in the bank.' });
    const linked = linkFact(evidence, bank, 'q3', 'f_react');
    expect(linked.kind === 'ok' && linked.evidence[2]).toEqual({ requirementId: 'q3', factIds: ['f_react'], strength: null });
    expect(linkFact(evidence, bank, 'q9', 'f_react').kind).toBe('invalid');
  });

  it('allows "backed" or "partly" only with a linked fact, and "gap" only with none', () => {
    const evidence = evidenceFromSkills(brief, bank);
    expect(setStrength(evidence, 'q2', 'backed')).toEqual({ kind: 'invalid', problem: 'Link a fact first: nothing in the bank backs this yet.' });
    expect(setStrength(evidence, 'q1', 'gap')).toEqual({ kind: 'invalid', problem: 'Remove the linked facts first: a gap has none.' });
    const unlinked = unlinkFact(unlinkFact(evidence, 'q1', 'f_ts'), 'q1', 'f_both');
    expect(unlinked[0]).toEqual({ requirementId: 'q1', factIds: [], strength: 'gap' });
  });
});

describe('brief.json', () => {
  const brief = {
    requirements: [{ id: 'q1', kind: 'must', label: 'React', quote: '3+ years of React', skills: ['React'], note: 'kept' }],
    knockouts: [{ kind: 'time-zone', quote: 'Must overlap 4 hours with Pacific Time' }],
    drafted_by: 'hand',
  } as unknown as Brief;

  it('reads what it writes, the same bytes, with unknown fields kept and listed', () => {
    const text = writeBrief(brief);
    const read = readBrief(text);
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.unknown.sort()).toEqual(['brief.drafted_by', 'brief.requirements[0].note']);
    expect(writeBrief(read.brief)).toBe(text);
    expect(Object.keys(JSON.parse(text) as object)).toEqual(['version', 'requirements', 'knockouts', 'drafted_by']);
  });

  it('refuses a newer brief, and names what is wrong in a broken one', () => {
    expect(readBrief('{"version":2,"requirements":[],"knockouts":[]}')).toEqual({ kind: 'newer', version: 2 });
    expect(readBrief('{"version":1,"requirements":[{"id":"q1","kind":"maybe","label":"x","quote":1,"skills":"React"}],"knockouts":{}}')).toEqual({
      kind: 'invalid',
      problems: [
        'brief.requirements[0].quote: must be text',
        'brief.requirements[0].kind: must be one of must, nice, duty',
        'brief.requirements[0].skills: must be a list of text',
        'brief.knockouts: must be a list',
      ],
    });
    expect(readBrief('nope')).toEqual({ kind: 'invalid', problems: ['brief: is not JSON'] });
  });
});
