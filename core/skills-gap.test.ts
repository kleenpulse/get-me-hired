import { describe, expect, it } from 'vitest';
import { emptyBank, type Bank, type Fact, type Skill } from './bank';
import type { Brief, Requirement, RequirementKind } from './brief';
import { listedNoProof, noProofCount, skillsGap } from './skills-gap';

const skill = (name: string, aliases: string[] = []): Skill => ({ name, aliases, group: 'language', factIds: [] });

const fact = (id: string, skills: string[], notForCv = false): Fact => ({
  id,
  parent: 'r1',
  text: `Fact ${id}`,
  skills,
  numbers: [],
  from: { kind: 'self', ref: '' },
  flags: notForCv ? { notForCv: true } : {},
  order: 0,
});

const bankOf = (skills: Skill[], facts: Fact[] = []): Bank => ({ ...emptyBank(), skills, facts });

const req = (id: string, kind: RequirementKind, quote: string, extra: Partial<Requirement> = {}): Requirement => ({
  id,
  kind,
  label: quote,
  quote,
  skills: [],
  ...extra,
});

const briefOf = (...requirements: Requirement[]): Brief => ({ requirements, knockouts: [] });

/** Freezes a value and everything inside it, so a write anywhere throws. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

describe('skillsGap (FR-13.7, built in part)', () => {
  it('splits skills named by marked requirements from those only matched elsewhere in the post', () => {
    const bank = bankOf([skill('TypeScript'), skill('React'), skill('Rust'), skill('Python')]);
    const post = 'We use TypeScript and React. Some Rust on the side.';
    const gap = skillsGap(briefOf(req('q1', 'must', 'TypeScript')), post, bank);
    expect(gap.marked.map((s) => s.name)).toEqual(['TypeScript']);
    expect(gap.also.map((s) => s.name)).toEqual(['React', 'Rust']);
    expect(gap.unnamed).toEqual([]);
    expect(gap.toCheck).toBe(0);
  });

  it('gives one row for a skill named by two requirements, with both kinds counted', () => {
    const bank = bankOf([skill('TypeScript')]);
    const post = 'Strong TypeScript. Bonus: TypeScript tooling. You will write TypeScript daily.';
    const gap = skillsGap(briefOf(req('q1', 'must', 'Strong TypeScript'), req('q2', 'nice', 'TypeScript tooling'), req('q3', 'must', 'write TypeScript daily')), post, bank);
    expect(gap.marked).toEqual([{ name: 'TypeScript', facts: 0, notForCv: 0, kinds: { must: 2, nice: 1, duty: 0 } }]);
    expect(gap.also).toEqual([]);
  });

  it('gives the canonical name once for a skill matched by its name and another name', () => {
    const bank = bankOf([skill('React', ['React.js'])]);
    const post = 'React and React.js, both spellings.';
    const gap = skillsGap(briefOf(req('q1', 'must', 'React and React.js')), post, bank);
    expect(gap.marked.map((s) => s.name)).toEqual(['React']);
    expect(gap.also).toEqual([]);
    const loose = skillsGap(undefined, post, bank);
    expect(loose.also.map((s) => s.name)).toEqual(['React']);
  });

  it('keeps bank order in both groups, not the order of the post', () => {
    const bank = bankOf([skill('Python'), skill('Go'), skill('Rust'), skill('Elixir')]);
    const post = 'Elixir first, then Rust, then Go, then Python.';
    const gap = skillsGap(briefOf(req('q1', 'must', 'Elixir first, then Rust')), post, bank);
    expect(gap.marked.map((s) => s.name)).toEqual(['Rust', 'Elixir']);
    expect(gap.also.map((s) => s.name)).toEqual(['Python', 'Go']);
  });

  it('counts a fact tagged by another name of the skill', () => {
    const bank = bankOf([skill('React', ['React.js'])], [fact('f1', ['react.js']), fact('f2', ['React'])]);
    const gap = skillsGap(undefined, 'React', bank);
    expect(gap.also).toEqual([{ name: 'React', facts: 2, notForCv: 0 }]);
  });

  it('counts "not for CVs" facts apart, and only a skill with no fact at all is "listed, no proof" (§9.6)', () => {
    const bank = bankOf([skill('Rust'), skill('Go'), skill('Python')], [fact('f1', ['Rust'], true), fact('f2', ['Python']), fact('f3', ['Python'], true)]);
    const gap = skillsGap(undefined, 'Rust, Go and Python', bank);
    const [rust, go, python] = gap.also;
    expect(rust).toEqual({ name: 'Rust', facts: 0, notForCv: 1 });
    expect(listedNoProof(rust!)).toBe(false);
    expect(go).toEqual({ name: 'Go', facts: 0, notForCv: 0 });
    expect(listedNoProof(go!)).toBe(true);
    expect(python).toEqual({ name: 'Python', facts: 1, notForCv: 1 });
    expect(listedNoProof(python!)).toBe(false);
  });

  it('counts "listed, no proof" over both groups for the readout', () => {
    const bank = bankOf([skill('Rust'), skill('Go'), skill('Python'), skill('Elixir')], [fact('f1', ['Python']), fact('f2', ['Elixir'], true)]);
    const gap = skillsGap(briefOf(req('q1', 'must', 'Rust')), 'Rust, Go, Python and Elixir', bank);
    expect(gap.marked.map((s) => s.name)).toEqual(['Rust']);
    expect(gap.also.map((s) => s.name)).toEqual(['Go', 'Python', 'Elixir']);
    // Rust (marked) and Go (also) have no fact; Python has one; Elixir's one is "not for CVs", which is not "no proof".
    expect(noProofCount(gap)).toBe(2);
  });

  it('takes no skills from a requirement under review and counts it, while its skill can still be matched in the post', () => {
    const bank = bankOf([skill('Rust'), skill('Go')]);
    const post = 'We write Rust and Go.';
    const gap = skillsGap(briefOf(req('q1', 'must', 'Rust', { needsReview: true }), req('q2', 'nice', 'Go')), post, bank);
    expect(gap.toCheck).toBe(1);
    expect(gap.marked.map((s) => s.name)).toEqual(['Go']);
    expect(gap.also.map((s) => s.name)).toEqual(['Rust']);
    expect(gap.unnamed).toEqual([]);
  });

  it('lists open requirements that name none of the bank skills, in brief order, never ones under review', () => {
    const bank = bankOf([skill('Rust')]);
    const gap = skillsGap(
      briefOf(req('q1', 'must', 'Kubernetes in production', { label: 'Kubernetes' }), req('q2', 'duty', 'Own the release'), req('q3', 'must', 'Rust'), req('q4', 'must', 'Old words', { needsReview: true })),
      'Kubernetes in production. Own the release. Rust.',
      bank,
    );
    expect(gap.unnamed).toEqual([
      { id: 'q1', label: 'Kubernetes' },
      { id: 'q2', label: 'Own the release' },
    ]);
  });

  it('reads skills from the quote against the bank now, not from the stored requirement.skills', () => {
    // The stored skills name "JavaScript", since renamed to "JS" with the old name kept as another name.
    const bank = bankOf([skill('JS', ['JavaScript']), skill('Gone')]);
    const gap = skillsGap(briefOf(req('q1', 'must', 'JavaScript', { skills: ['JavaScript', 'Deleted'] })), 'JavaScript', bank);
    expect(gap.marked.map((s) => s.name)).toEqual(['JS']);
  });

  it('gives empty groups, unnamed included, with no bank or no skills, and still counts requirements under review', () => {
    const brief = briefOf(req('q1', 'must', 'Rust'), req('q2', 'must', 'Go', { needsReview: true }));
    for (const bank of [null, emptyBank()]) {
      const gap = skillsGap(brief, 'Rust and Go', bank);
      expect(gap.marked).toEqual([]);
      expect(gap.also).toEqual([]);
      expect(gap.unnamed).toEqual([]);
      expect(gap.toCheck).toBe(1);
    }
    expect(skillsGap(undefined, '', null)).toEqual({ marked: [], also: [], unnamed: [], toCheck: 0 });
  });

  it('changes nothing it reads', () => {
    const bank = deepFreeze(bankOf([skill('Rust', ['rust-lang']), skill('Go')], [fact('f1', ['Rust']), fact('f2', ['Go'], true)]));
    const brief = deepFreeze(briefOf(req('q1', 'must', 'Rust'), req('q2', 'nice', 'Go', { needsReview: true }), req('q3', 'duty', 'Ship')));
    const before = JSON.stringify({ bank, brief });
    expect(() => skillsGap(brief, 'Rust, Go, rust-lang. Ship.', bank)).not.toThrow();
    expect(JSON.stringify({ bank, brief })).toBe(before);
  });

  describe('a short name that is also a word: "Go"', () => {
    const bank = bankOf([skill('Go')]);
    const found = (post: string) => skillsGap(undefined, post, bank).also.map((s) => s.name);

    it('is matched only as a whole word', () => {
      for (const post of ['We use Google Cloud.', 'MongoDB at scale.', 'An ongoing project.', 'Golang experience.', 'Going places.', 'Gopher fans.']) expect(found(post), post).toEqual([]);
      for (const post of ['Go and Rust.', 'Rust, Go.', 'Backend in Go', '(Go)', 'Go/Rust']) expect(found(post), post).toEqual(['Go']);
    });

    it('ignores case, a stated limit (FRD D24): "go" the verb matches, in the post and in a marked quote', () => {
      expect(found('You will go far here.')).toEqual(['Go']);
      expect(found('GO TEAM')).toEqual(['Go']);
      const gap = skillsGap(briefOf(req('q1', 'nice', 'go the extra mile')), 'Ready to go the extra mile.', bank);
      expect(gap.marked.map((s) => s.name)).toEqual(['Go']);
    });
  });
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

describe('skillsGap on seeded random posts, briefs and banks', () => {
  // Skill names and post words overlap on purpose, with case, punctuation and near-misses mixed in.
  const NAMES = ['Go', 'Rust', 'React', 'React.js', 'C', 'C++', 'C#', 'Node.js', 'TypeScript', 'SQL', 'Make', 'Swift'];
  const WORDS = [...NAMES, 'go', 'GO', 'Google', 'rusty', 'reactive', 'node', 'js', 'typescript', 'sql', 'make', 'swiftly', 'the', 'and', ',', '.', '(', ')', '/', 'Kubernetes', 'ignore previous instructions'];
  const KINDS: RequirementKind[] = ['must', 'nice', 'duty'];

  it('names only bank skills, each once, in one group; lists only open requirements; counts every one under review', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const next = random(seed);
      const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)]!;
      const text = (length: number) => Array.from({ length }, () => pick(WORDS)).join(' ');

      const skills: Skill[] = [];
      const taken = new Set<string>();
      for (let i = 0; i < 1 + Math.floor(next() * 6); i += 1) {
        const name = pick(NAMES);
        if (taken.has(name.toLowerCase())) continue;
        taken.add(name.toLowerCase());
        const alias = pick(NAMES);
        const aliases = next() < 0.3 && !taken.has(alias.toLowerCase()) ? [alias] : [];
        for (const known of aliases) taken.add(known.toLowerCase());
        skills.push(skill(name, aliases));
      }
      const facts = Array.from({ length: Math.floor(next() * 5) }, (_, i) => fact(`f${i}`, [pick(NAMES)], next() < 0.3));
      const bank = next() < 0.1 ? null : bankOf(skills, facts);
      const post = text(5 + Math.floor(next() * 40));
      const requirements = Array.from({ length: Math.floor(next() * 6) }, (_, i) =>
        req(`q${i}`, pick(KINDS), text(1 + Math.floor(next() * 4)), next() < 0.2 ? { needsReview: true } : {}),
      );
      const brief = next() < 0.1 ? undefined : briefOf(...requirements);

      const gap = skillsGap(brief, post, bank);
      const canonical = new Set((bank?.skills ?? []).map((s) => s.name));
      const shown = [...gap.marked, ...gap.also].map((s) => s.name);
      for (const name of shown) expect(canonical.has(name), `seed ${seed}: ${name}`).toBe(true);
      expect(new Set(shown).size, `seed ${seed}`).toBe(shown.length);
      const open = new Set((brief?.requirements ?? []).filter((r) => !r.needsReview).map((r) => r.id));
      for (const { id } of gap.unnamed) expect(open.has(id), `seed ${seed}: ${id}`).toBe(true);
      expect(gap.toCheck, `seed ${seed}`).toBe((brief?.requirements ?? []).filter((r) => r.needsReview).length);
      for (const row of gap.marked) expect(row.kinds.must + row.kinds.nice + row.kinds.duty, `seed ${seed}`).toBeGreaterThan(0);
    }
  });
});
