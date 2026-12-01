import { describe, expect, it } from 'vitest';
import type { Bank } from './bank';
import {
  addKnockout,
  addRequirement,
  appReading,
  checkBrief,
  confirmBrief,
  MAX_BRIEF_ITEMS,
  resolveEvidence,
  suggestedStrength,
  yearsAsked,
  coverage,
  evidenceFromSkills,
  linkFact,
  quoteInPost,
  readBrief,
  removeRequirement,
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
    const { brief, couldNotConfirm } = confirmBrief(drafted, POST, bank);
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
    expect(addRequirement(empty, POST, bank, { kind: 'must', quote: '5+ years of React' })).toEqual({ kind: 'invalid', problem: 'These words are not in the post.', code: 'not-in-post' });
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
    expect(coverage(brief, evidence)).toEqual({ musts: 3, backed: 0, partly: 0, gap: 2, undecided: 1, toCheck: 0 });
    const set = setStrength(evidence, 'q1', 'backed');
    if (set.kind !== 'ok') throw new Error(set.problem);
    evidence = set.evidence;
    expect(coverage(brief, evidence)).toEqual({ musts: 3, backed: 1, partly: 0, gap: 2, undecided: 0, toCheck: 0 });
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

describe('what a draft or a file can\'t slip past', () => {
  it('finds a requirement\'s skills again from its quote and the bank, whatever was drafted (FR-12.5)', () => {
    const withKube = {
      ...bank,
      skills: [...bank.skills, { name: 'Kubernetes', aliases: [], group: 'platform', factIds: ['f_kube'] }],
      facts: [...bank.facts, { id: 'f_kube', parent: 'r_acme', text: 'Ran Kubernetes.', skills: ['Kubernetes'], numbers: [], from: { kind: 'self', ref: '' }, flags: {}, order: 3 }],
    } as unknown as Pick<Bank, 'skills' | 'facts'>;
    const drafted: Brief = { requirements: [{ id: 'q1', kind: 'must', label: 'React', quote: '3+ YEARS of react', skills: ['Kubernetes', 'React', 'Cobol'] }], knockouts: [] };
    const { brief } = confirmBrief(drafted, POST, withKube);
    expect(brief.requirements[0]?.skills).toEqual(['React']);
    expect(evidenceFromSkills(brief, withKube)[0]?.factIds).toEqual(['f_react', 'f_both']);
  });

  it('replaces a drafted label that holds a number the quote doesn\'t', () => {
    const drafted: Brief = {
      requirements: [
        { id: 'q1', kind: 'must', label: '10+ years of React', quote: '3+ years of React', skills: [] },
        { id: 'q2', kind: 'must', label: 'Three years of React', quote: '3+ years of React', skills: [] },
      ],
      knockouts: [],
    };
    expect(confirmBrief(drafted, POST, bank).brief.requirements.map((requirement) => requirement.label)).toEqual(['3+ years of React', 'Three years of React']);
  });

  it('never searches a quote past its limit, and counts it under "could not confirm"', () => {
    const long = `${'a '.repeat(10_000)}zzz`;
    const post = 'a '.repeat(50_000);
    const start = performance.now();
    const { brief, couldNotConfirm } = confirmBrief({ requirements: [{ id: 'q1', kind: 'must', label: 'x', quote: long, skills: [] }], knockouts: [{ kind: 'years', quote: long }] }, post, bank);
    expect(performance.now() - start).toBeLessThan(200);
    expect(brief.requirements).toEqual([]);
    expect(couldNotConfirm.requirements).toHaveLength(1);
    expect(couldNotConfirm.knockouts).toHaveLength(1);
    expect(addRequirement(empty, post, bank, { kind: 'must', quote: long })).toEqual({ kind: 'invalid', problem: 'A quote can be 1,000 characters at most. Mark a shorter part of the post.', code: 'too-long' });
    expect(addKnockout(empty, post, { kind: 'years', quote: long }).kind).toBe('invalid');
    const sentence = `${'We build tide charts for small harbours and need careful people. '.repeat(4)}`.trim();
    expect(sentence.length).toBeGreaterThan(250);
    expect(quoteInPost(`Intro.\n${sentence}\nEnd.`, sentence)).toBe(sentence);
  });

  it('never finds "C+" inside "C++"', () => {
    expect(quoteInPost('We use C++ daily.', 'C+')).toBeNull();
    expect(quoteInPost('We use C++ daily.', 'C++')).toBe('C++');
  });

  it('never links a fact marked "not for CVs"', () => {
    const hidden = { ...bank, facts: bank.facts.map((fact) => (fact.id === 'f_ts' ? { ...fact, flags: { notForCv: true } } : fact)) } as Pick<Bank, 'skills' | 'facts'>;
    const brief: Brief = { requirements: [{ id: 'q1', kind: 'must', label: 'TS', quote: 'strong TypeScript', skills: ['TypeScript'] }], knockouts: [] };
    const evidence = evidenceFromSkills(brief, hidden);
    expect(evidence[0]?.factIds).toEqual(['f_both']);
    expect(linkFact(evidence, hidden, 'q1', 'f_ts')).toEqual({ kind: 'invalid', problem: 'This fact is marked "not for CVs", so it can\'t back a requirement.' });
  });
});

describe('checking a brief against its post, marking rather than dropping', () => {
  const clean: Brief = {
    requirements: [{ id: 'q1', kind: 'must', label: '3+ years of React', quote: '3+ years of React', skills: ['React'] }],
    knockouts: [{ kind: 'hours', quote: 'Must overlap 4 hours with Pacific Time.' }],
  };

  it('gives a brief that agrees with its post back unchanged, byte for byte', () => {
    const { brief, marked } = checkBrief(clean, POST, bank);
    expect(marked).toBe(0);
    expect(writeBrief(brief)).toBe(writeBrief(clean));
  });

  it('marks a quote the post lacks, with no skills, and keeps it; finds skills again; replaces an untrue label', () => {
    const from: Brief = {
      requirements: [
        { id: 'q1', kind: 'must', label: '5+ years of React', quote: '5+ years of React', skills: ['React', 'Cobol'] },
        { id: 'q2', kind: 'must', label: '10 years of TypeScript', quote: 'strong TypeScript', skills: ['Cobol'] },
      ],
      knockouts: [{ kind: 'place', quote: 'Must live in Lisbon' }],
    };
    const { brief, marked } = checkBrief(from, POST, bank);
    expect(marked).toBe(2);
    expect(brief.requirements[0]).toEqual({ id: 'q1', kind: 'must', label: '5+ years of React', quote: '5+ years of React', skills: [], needsReview: true });
    expect(brief.requirements[1]).toEqual({ id: 'q2', kind: 'must', label: 'strong TypeScript', quote: 'strong TypeScript', skills: ['TypeScript'] });
    expect(brief.knockouts[0]).toEqual({ kind: 'place', quote: 'Must live in Lisbon', needsReview: true });
    const read = readBrief(writeBrief(brief));
    expect(read.kind === 'ok' && read.brief).toEqual(brief);
  });

  it('clears a mark once the post holds the quote again', () => {
    const { brief } = checkBrief({ ...clean, requirements: [{ ...clean.requirements[0]!, needsReview: true }] }, POST, bank);
    expect(brief.requirements[0]?.needsReview).toBeUndefined();
  });

  it('refuses a brief.json with too many items, or a mark that is not true or false, before searching anything', () => {
    const many = { version: 1, requirements: Array.from({ length: MAX_BRIEF_ITEMS + 1 }, (_, i) => ({ id: `q${i}`, kind: 'must', label: 'x', quote: 'x', skills: [] })), knockouts: [] };
    expect(readBrief(JSON.stringify(many)).kind).toBe('invalid');
    const odd = { version: 1, requirements: [{ id: 'q1', kind: 'must', label: 'x', quote: 'x', skills: [], needsReview: 'yes' }], knockouts: [] };
    expect(readBrief(JSON.stringify(odd))).toEqual({ kind: 'invalid', problems: ['brief.requirements[0].needsReview: must be true or false'] });
  });
});

describe('a brief.json read with care', () => {
  it('refuses two requirements with one id, and a text field past its cap', () => {
    const twice = { version: 1, requirements: [{ id: 'q1', kind: 'must', label: 'a', quote: 'a', skills: [] }, { id: 'q1', kind: 'nice', label: 'b', quote: 'b', skills: [] }], knockouts: [] };
    expect(readBrief(JSON.stringify(twice))).toEqual({ kind: 'invalid', problems: ['brief.requirements[1].id: "q1" is used twice'] });
    const long = { version: 1, requirements: [{ id: 'q1', kind: 'must', label: 'x'.repeat(10_001), quote: 'a', skills: [] }], knockouts: [] };
    expect(readBrief(JSON.stringify(long)).kind).toBe('invalid');
  });
});

describe('the fit check, by code (FR-13.1, §9.5)', () => {
  const years = (quote: string, needsReview?: boolean) => ({ kind: 'years' as const, quote, ...(needsReview ? { needsReview } : {}) });

  it('reads the one number right before "years" or "yrs"', () => {
    expect(yearsAsked('7+ years of Rust')).toBe(7);
    expect(yearsAsked('20 people, 7+ years with Go')).toBe(7);
    expect(yearsAsked('at least 5 yrs')).toBe(5);
    expect(yearsAsked('3-5 years')).toBeNull();
    expect(yearsAsked('3 to 5 years')).toBeNull();
    expect(yearsAsked('7 years of Go and 3 years of Rust')).toBeNull();
    expect(yearsAsked('lots of experience')).toBeNull();
    expect(yearsAsked('100 years of history')).toBeNull();
    expect(yearsAsked('7.5 years')).toBeNull();
  });

  it('never reads "fine": more than held is likely blocked, the rest is check this', () => {
    expect(appReading(years('7+ years of Rust'), { yearsOfExperience: 8 })).toBe('check');
    expect(appReading(years('7+ years of Rust'), { yearsOfExperience: 5 })).toBe('blocked');
    // 0 is a bank that never said: never "blocked" for it.
    expect(appReading(years('7+ years of Rust'), { yearsOfExperience: 0 })).toBe('check');
    expect(appReading(years('7+ years of Rust'), null)).toBe('check');
    expect(appReading(years('3-5 years'), { yearsOfExperience: 1 })).toBe('check');
    expect(appReading({ kind: 'place', quote: 'US only' }, { yearsOfExperience: 9 })).toBe('check');
    expect(appReading(years('7+ years', true), { yearsOfExperience: 1 })).toBeNull();
  });
});

describe('the evidence map read against the bank as it is now (FR-13.2, FRD D24)', () => {
  const withFacts = (ids: string[], notForCv: string[] = []) =>
    ({ facts: ids.map((id) => ({ id, parent: 'r_acme', text: id, skills: ['React'], numbers: [], from: { kind: 'self', ref: '' }, flags: notForCv.includes(id) ? { notForCv: true } : {}, order: 0 })), skills: [] }) as unknown as Pick<Bank, 'facts' | 'skills'>;
  const requirements: Brief['requirements'] = [
    { id: 'q1', kind: 'must', label: 'React', quote: '3+ years of React', skills: ['React'] },
    { id: 'q2', kind: 'must', label: 'TS', quote: 'strong TypeScript', skills: [] },
    { id: 'q3', kind: 'must', label: 'Gone', quote: 'gone', skills: [], needsReview: true },
  ];

  it('keeps a strength whose links all resolve', () => {
    const { evidence, reset } = resolveEvidence({ requirements, evidence: [{ requirementId: 'q1', factIds: ['f_1'], strength: 'backed' }] }, withFacts(['f_1']));
    expect(evidence).toEqual([{ requirementId: 'q1', factIds: ['f_1'], strength: 'backed' }]);
    expect(reset).toBe(0);
  });

  it('drops a link to a fact the bank lacks or holds as not for CVs, and makes its strength undecided', () => {
    const { evidence, reset } = resolveEvidence(
      { requirements, evidence: [{ requirementId: 'q1', factIds: ['f_1', 'f_gone'], strength: 'backed' }, { requirementId: 'q2', factIds: ['f_2'], strength: 'partly' }] },
      withFacts(['f_1', 'f_2'], ['f_2']),
    );
    expect(evidence).toEqual([
      { requirementId: 'q1', factIds: ['f_1'], strength: null },
      { requirementId: 'q2', factIds: [], strength: null },
    ]);
    expect(reset).toBe(2);
  });

  it('drops entries for a requirement the brief lacks or marked needsReview, which coverage counts apart', () => {
    const { evidence } = resolveEvidence({ requirements, evidence: [{ requirementId: 'q9', factIds: [], strength: 'gap' }, { requirementId: 'q3', factIds: ['f_1'], strength: 'backed' }] }, withFacts(['f_1']));
    expect(evidence).toEqual([]);
    expect(coverage({ requirements, knockouts: [] }, evidence)).toEqual({ musts: 2, backed: 0, partly: 0, gap: 2, undecided: 0, toCheck: 1 });
  });

  it('counts a must as undecided, never backed, once its fact is gone from the bank', () => {
    const brief: Brief = { requirements, knockouts: [], evidence: [{ requirementId: 'q1', factIds: ['f_1'], strength: 'backed' }] };
    const { evidence } = resolveEvidence(brief, withFacts([]));
    expect(coverage(brief, evidence)).toEqual({ musts: 2, backed: 0, partly: 0, gap: 1, undecided: 1, toCheck: 1 });
    expect(evidence[0]).toEqual({ requirementId: 'q1', factIds: [], strength: null });
  });

  it('suggests backed for a linked fact with the skill, partly for a skill with no fact, and stores nothing', () => {
    const bank = { facts: withFacts(['f_1']).facts, skills: [{ name: 'React', aliases: [], group: 'framework', factIds: ['f_1'] }, { name: 'Go', aliases: [], group: 'language', factIds: [] }] } as unknown as Pick<Bank, 'facts' | 'skills'>;
    expect(suggestedStrength(requirements[0]!, { requirementId: 'q1', factIds: ['f_1'], strength: null }, bank)).toBe('backed');
    expect(suggestedStrength({ ...requirements[0]!, skills: ['Go'] }, undefined, bank)).toBe('partly');
    expect(suggestedStrength(requirements[1]!, undefined, bank)).toBeNull();
  });

  it('round-trips evidence and readings, folds repeated fact ids, and refuses a repeated requirement id', () => {
    const brief: Brief = { requirements, knockouts: [{ kind: 'place', quote: 'US only', reading: 'fine' }], evidence: [{ requirementId: 'q1', factIds: ['f_1'], strength: null }] };
    const read = readBrief(writeBrief(brief));
    expect(read.kind === 'ok' && read.brief).toEqual(brief);
    const folded = readBrief(JSON.stringify({ version: 1, requirements, knockouts: [], evidence: [{ requirementId: 'q1', factIds: ['f_1', 'f_1'], strength: 'gap' }] }));
    expect(folded.kind === 'ok' && folded.brief.evidence).toEqual([{ requirementId: 'q1', factIds: ['f_1'], strength: 'gap' }]);
    const twice = readBrief(JSON.stringify({ version: 1, requirements, knockouts: [], evidence: [{ requirementId: 'q1', factIds: [], strength: null }, { requirementId: 'q1', factIds: [], strength: null }] }));
    expect(twice.kind).toBe('invalid');
    expect(readBrief(JSON.stringify({ version: 1, requirements: [], knockouts: [{ kind: 'place', quote: 'x', reading: 'great' }] })).kind).toBe('invalid');
  });
});

describe('a requirement removed never leaves its evidence to the next one (FIX)', () => {
  const bank = { skills: [] };
  const base: Brief = {
    requirements: [
      { id: 'q1', kind: 'nice', label: 'curiosity', quote: 'strong TypeScript', skills: [] },
      { id: 'q2', kind: 'must', label: '3+ years of React', quote: '3+ years of React', skills: [] },
    ],
    knockouts: [{ kind: 'hours', quote: 'Must overlap 4 hours with Pacific Time.' }],
    evidence: [
      { requirementId: 'q1', factIds: ['f_ts'], strength: 'partly' },
      { requirementId: 'q2', factIds: ['f_react'], strength: 'backed' },
    ],
  };

  it('removes the evidence with the requirement, so the next one marked starts as a gap', () => {
    const removed = removeRequirement(base, 'q2');
    expect(removed.evidence).toEqual([{ requirementId: 'q1', factIds: ['f_ts'], strength: 'partly' }]);
    const added = addRequirement(removed, POST, bank, { kind: 'must', quote: 'Nice to have: Go or Rust' });
    if (added.kind !== 'ok') throw new Error(added.problem);
    const fresh = added.brief.requirements.at(-1)!;
    expect(added.brief.evidence?.some((entry) => entry.requirementId === fresh.id)).toBe(false);
    expect(coverage(added.brief, added.brief.evidence ?? []).gap).toBe(1);
  });

  it('never gives a new requirement an id the evidence still names, from a file or an older copy', () => {
    const stale: Brief = { ...base, requirements: [base.requirements[0]!] };
    const added = addRequirement(stale, POST, bank, { kind: 'must', quote: 'Nice to have: Go or Rust' });
    if (added.kind !== 'ok') throw new Error(added.problem);
    expect(added.brief.requirements.at(-1)?.id).toBe('q3');
  });

  it('leaves the other entries as they were when a knockout or a requirement goes', () => {
    expect(removeRequirement(base, 'q1').evidence).toEqual([{ requirementId: 'q2', factIds: ['f_react'], strength: 'backed' }]);
    const noKnockout: Brief = { ...base, knockouts: [] };
    expect(noKnockout.evidence).toEqual(base.evidence);
  });
});

describe('a fact tag counts for a skill by its name or another name (AC-13.1)', () => {
  const fact = (id: string, skills: string[], notForCv = false) =>
    ({ id, parent: 'r_acme', text: `Fact ${id}.`, skills, numbers: [], from: { kind: 'self', ref: '' }, flags: notForCv ? { notForCv: true } : {}, order: 0 }) as Bank['facts'][number];
  const skill = (name: string, aliases: string[], factIds: string[] = []) => ({ name, aliases, group: 'framework', factIds }) as Bank['skills'][number];
  const must = (skills: string[], quote = 'React'): Brief => ({ requirements: [{ id: 'q1', kind: 'must', label: quote, quote, skills }], knockouts: [] });

  it('links a fact tagged with another name of the skill the requirement names', () => {
    const aliasBank = { skills: [skill('React', ['ReactJS'], ['f_1'])], facts: [fact('f_1', ['ReactJS'])] };
    expect(evidenceFromSkills(must(['React']), aliasBank)).toEqual([{ requirementId: 'q1', factIds: ['f_1'], strength: null }]);
  });

  it('links through the skill when the quote spells another name, and a tag in another case', () => {
    const aliasBank = { skills: [skill('React', ['ReactJS'], ['f_1'])], facts: [fact('f_1', ['react'])] };
    const brief = must(skillsIn('5 years of ReactJS', aliasBank), '5 years of ReactJS');
    expect(brief.requirements[0]?.skills).toEqual(['React']);
    expect(evidenceFromSkills(brief, aliasBank)[0]?.factIds).toEqual(['f_1']);
  });

  it('sets case and inner spacing aside in a tag, as the Skills tab does', () => {
    const spaced = { skills: [skill('React Native', ['RN'], ['f_1', 'f_2'])], facts: [fact('f_1', ['  react   native ']), fact('f_2', ['rn'])] };
    expect(evidenceFromSkills(must(['React Native'], 'React Native'), spaced)[0]?.factIds).toEqual(['f_1', 'f_2']);
  });

  it('still never links a fact marked "not for CVs", whatever name it is tagged with', () => {
    const hidden = { skills: [skill('React', ['ReactJS'], ['f_1'])], facts: [fact('f_1', ['ReactJS'], true)] };
    expect(evidenceFromSkills(must(['React']), hidden)).toEqual([{ requirementId: 'q1', factIds: [], strength: 'gap' }]);
    expect(suggestedStrength(must(['React']).requirements[0]!, { requirementId: 'q1', factIds: ['f_1'], strength: null }, hidden)).toBe(null);
  });

  it('matches a name the bank no longer holds only by its own spelling, never through another skill', () => {
    const renamed = { skills: [skill('Vue', ['VueJS'], ['f_2'])], facts: [fact('f_1', ['react']), fact('f_2', ['VueJS'])] };
    expect(evidenceFromSkills(must(['React']), renamed)[0]?.factIds).toEqual(['f_1']);
  });

  it('never links a fact tagged only with another skill\'s names', () => {
    const two = { skills: [skill('React', ['ReactJS'], ['f_1']), skill('Vue', ['VueJS'], ['f_2'])], facts: [fact('f_1', ['ReactJS']), fact('f_2', ['vuejs'])] };
    expect(evidenceFromSkills(must(['React']), two)[0]?.factIds).toEqual(['f_1']);
  });

  it('links a fact tagged for either skill when a hand-edited file has two skills owning one name, and throws nothing', () => {
    const clash = { skills: [skill('Go', ['Golang'], ['f_1']), skill('Golang', [], ['f_2'])], facts: [fact('f_1', ['Go']), fact('f_2', ['golang']), fact('f_3', ['Rust'])] };
    expect(evidenceFromSkills(must(['Golang'], 'Golang'), clash)[0]?.factIds).toEqual(['f_1', 'f_2']);
    expect(suggestedStrength(must(['Golang'], 'Golang').requirements[0]!, { requirementId: 'q1', factIds: ['f_1'], strength: null }, clash)).toBe('backed');
  });

  it('suggests backed through a fact tagged with another name, and partly for a requirement holding another name of a skill with no fact', () => {
    const aliasBank = { skills: [skill('React', ['ReactJS'], ['f_1']), skill('Go', ['Golang'])], facts: [fact('f_1', ['reactjs'])] };
    expect(suggestedStrength(must(['React']).requirements[0]!, { requirementId: 'q1', factIds: ['f_1'], strength: null }, aliasBank)).toBe('backed');
    expect(suggestedStrength(must(['golang'], 'Golang').requirements[0]!, undefined, aliasBank)).toBe('partly');
  });

  /** A small seeded generator (mulberry32), so a failing case can be run again. */
  function random(seed: number) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // The rule before this change: a tag counted only when it spelled a name the requirement holds, by trim and lowercase.
  const oldFactIds = (names: string[], facts: Bank['facts']) => {
    const keys = new Set(names.map((name) => name.trim().toLowerCase()));
    return facts.filter((item) => !item.flags.notForCv && item.skills.some((tag) => keys.has(tag.trim().toLowerCase()))).map((item) => item.id);
  };
  const oldSuggested = (names: string[], linked: string[], held: Pick<Bank, 'facts' | 'skills'>) => {
    const keys = new Set(names.map((name) => name.trim().toLowerCase()));
    if (keys.size === 0) return null;
    if (held.facts.some((item) => linked.includes(item.id) && !item.flags.notForCv && item.skills.some((tag) => keys.has(tag.trim().toLowerCase())))) return 'backed';
    if (held.skills.some((known) => keys.has(known.name.trim().toLowerCase()) && known.factIds.length === 0)) return 'partly';
    return null;
  };

  it('never drops a match the old rule made, for 400 seeded banks and requirements (seed 20261201)', () => {
    const next = random(20261201);
    const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)] as T;
    const NAMES = ['React', 'ReactJS', 'React Native', 'RN', 'TypeScript', 'TS', 'Go', 'Golang', 'C++', 'Next.js', 'Cobol'];
    const spell = (name: string) =>
      pick([name, name.toLowerCase(), name.toUpperCase(), ` ${name} `, name.replace(' ', '   '), `${name}\t`]);
    let oldLinked = 0;
    let oldSuggestions = 0;
    for (let run = 0; run < 400; run++) {
      const skills = Array.from({ length: 1 + Math.floor(next() * 4) }, () => skill(spell(pick(NAMES)), next() < 0.6 ? [spell(pick(NAMES))] : []));
      const facts = Array.from({ length: Math.floor(next() * 7) }, (_, at) => fact(`f_${at}`, Array.from({ length: Math.floor(next() * 3) }, () => spell(pick(NAMES))), next() < 0.2));
      for (const known of skills) known.factIds = facts.filter(() => next() < 0.4).map((item) => item.id);
      const held = { skills, facts };
      const names = Array.from({ length: Math.floor(next() * 3) }, () => spell(pick(NAMES)));
      const brief = must(names);
      const linked = facts.filter(() => next() < 0.5).map((item) => item.id);

      const now = evidenceFromSkills(brief, held)[0]?.factIds ?? [];
      const old = oldFactIds(names, facts);
      oldLinked += old.length;
      for (const id of old) expect(now, `run ${run}: ${JSON.stringify({ names, skills, facts })}`).toContain(id);

      const before = oldSuggested(names, linked, held);
      if (before) oldSuggestions += 1;
      const after = suggestedStrength(brief.requirements[0]!, { requirementId: 'q1', factIds: linked, strength: null }, held);
      if (before === 'backed') expect(after, `run ${run}`).toBe('backed');
      if (before === 'partly') expect(['backed', 'partly'], `run ${run}`).toContain(after);
    }
    // The property is only worth something when the old rule matched: an edit to NAMES must not leave it checking nothing.
    expect(oldLinked).toBeGreaterThan(25);
    expect(oldSuggestions).toBeGreaterThan(25);
  });
});
