import { describe, expect, it } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import { emptyBank, idHash, liveIds, readBank, writeBank, type Bank } from './bank';
import {
  addAlias,
  addPersonLinks,
  setPersonDetails,
  addAvoid,
  addAward,
  addEducation,
  addFact,
  addHeadline,
  addProject,
  addRole,
  addSample,
  addSkill,
  addSummary,
  charLimit,
  editAward,
  editEducation,
  editFact,
  editHeadline,
  editRole,
  editSample,
  editSummary,
  entryReach,
  factReach,
  mergeEntries,
  mergeReach,
  moveFactTo,
  splitEntry,
  moveFact,
  moveHeadline,
  numbersOf,
  removeAlias,
  removeAvoid,
  removeAward,
  removeEducation,
  removeEntry,
  removeFact,
  removeHeadline,
  removeSample,
  removeSkill,
  removeSummary,
  renameSkill,
  roleTwice,
  setCharLimit,
  setSkillGroup,
  skillReach,
  summaryNumbers,
  summaryProblems,
  updatePerson,
  usableAvoid,
  usableSummaries,
  type EditResult,
} from './bank-edit';
import { acceptSuggestion } from './bank-import';
import { coverage, evidenceAfterBankChange, evidenceFromSkills, resolveEvidence } from './brief';

const ok = (result: EditResult): Bank => {
  if (result.kind !== 'ok') throw new Error(result.problem);
  return result.bank;
};
const role = { employer: 'Tidewater', title: 'Engineer', start: '2023-01', end: 'present', kind: 'employee' as const, stack: ['Go'] };

describe('editing a fact (FR-11.8)', () => {
  const bank = sampleBank();

  it('works the numbers out from the words, never as typed', () => {
    const next = ok(editFact(bank, 'f_acme-checkout', { text: 'Rebuilt the checkout in Next.js; failed payments fell by 18%.', skills: ['Next.js'] }));
    expect(next.facts.find((fact) => fact.id === 'f_acme-checkout')?.numbers).toEqual(['18']);
    expect(numbersOf('Cut 1.8 MB to 240 KB.')).toEqual(['1.8', '240']);
  });

  it('keeps its source for a reword with the same numbers, and makes it the user\'s own when a number changes or goes (FIX 1)', () => {
    const reworded = ok(editFact(bank, 'f_acme-checkout', { text: 'Rebuilt the Next.js checkout, and failed payments fell by 18%.', skills: [] }));
    expect(reworded.facts.find((fact) => fact.id === 'f_acme-checkout')?.from).toEqual({ kind: 'portfolio', ref: 'write-ups/acme-checkout.md' });
    const changed = ok(editFact(bank, 'f_acme-checkout', { text: 'Rebuilt the checkout, and failed payments fell by 28%.', skills: [] }));
    expect(changed.facts.find((fact) => fact.id === 'f_acme-checkout')?.from).toEqual({ kind: 'self', ref: 'typed in the app' });
    const gone = ok(editFact(bank, 'f_acme-checkout', { text: 'Rebuilt the checkout, and failed payments fell.', skills: [] }));
    expect(gone.facts.find((fact) => fact.id === 'f_acme-checkout')?.from.kind).toBe('self');
  });

  it('keeps its text on one line, never empty, and refuses both flags at once', () => {
    const folded = ok(editFact(bank, 'f_acme-checkout', { text: '  Rebuilt   the\ncheckout ', skills: [] }));
    expect(folded.facts.find((fact) => fact.id === 'f_acme-checkout')?.text).toBe('Rebuilt the checkout');
    expect(editFact(bank, 'f_acme-checkout', { text: '   ', skills: [] })).toMatchObject({ kind: 'invalid', code: 'empty' });
    expect(editFact(bank, 'f_acme-checkout', { text: 'x', skills: [], notForCv: true, alwaysShow: true })).toMatchObject({ kind: 'invalid', code: 'both-flags' });
  });

  it('tags only skills the bank holds, and keeps each skill\'s facts in step both ways', () => {
    expect(editFact(bank, 'f_acme-checkout', { text: 'x', skills: ['Cobol'] })).toMatchObject({ kind: 'invalid', code: 'unknown-skill' });
    const next = ok(editFact(bank, 'f_acme-checkout', { text: 'Rebuilt the checkout in React.', skills: ['react.js'] }));
    expect(next.facts.find((fact) => fact.id === 'f_acme-checkout')?.skills).toEqual(['React']);
    expect(next.skills.find((skill) => skill.name === 'React')?.factIds).toContain('f_acme-checkout');
    expect(next.skills.find((skill) => skill.name === 'Next.js')?.factIds).not.toContain('f_acme-checkout');
  });

  it('refuses a proof that is not a web address', () => {
    expect(editFact(bank, 'f_acme-checkout', { text: 'x', skills: [], proof: 'javascript:alert(1)' })).toMatchObject({ kind: 'invalid', code: 'not-a-link' });
  });
});

describe('the import\'s own Edit, under the same rule (FIX 1)', () => {
  it('keeps the file as the source for a reword, and makes an edit that changes a number the user\'s own', () => {
    const entry = { file: 'write-ups/x.md', title: 'X', link: '', date: '', stack: [], dates: [], facts: [{ text: 'Cut load time by 40%.', heading: '', numbers: [], dates: [] }] };
    const target = { kind: 'project' as const, name: 'X', stack: [] };
    const reword = acceptSuggestion(emptyBank(), entry, { target, facts: [{ kind: 'edit', text: 'Cut the load time by 40%.' }] });
    const changed = acceptSuggestion(emptyBank(), entry, { target, facts: [{ kind: 'edit', text: 'Cut load time by 45%.' }] });
    expect(reword.kind === 'ok' && reword.bank.facts[0]?.from).toEqual({ kind: 'portfolio', ref: 'write-ups/x.md' });
    expect(changed.kind === 'ok' && changed.bank.facts[0]?.from).toEqual({ kind: 'self', ref: 'typed in the app' });
  });
});

describe('roles, projects and skills', () => {
  it('starts a bank by hand: a role, a skill, a tagged fact, and evidence by skill can link it (FIX 2)', () => {
    let bank = ok(addRole(emptyBank(), role));
    bank = ok(addSkill(bank, { name: 'Go', group: 'language' }));
    const roleId = bank.roles[0]!.id;
    bank = ok(addFact(bank, roleId, { text: 'Wrote the tide service in Go.', skills: ['go'] }));
    const fact = bank.facts[0]!;
    expect(fact.from).toEqual({ kind: 'self', ref: 'typed in the app' });
    expect(bank.skills[0]?.factIds).toEqual([fact.id]);
    const evidence = evidenceFromSkills({ requirements: [{ id: 'q1', kind: 'must', label: 'Go', quote: 'Go', skills: ['Go'] }], knockouts: [] }, bank);
    expect(evidence[0]?.factIds).toEqual([fact.id]);
  });

  it('refuses a skill whose name is already a name or alias, case and spacing aside', () => {
    const bank = sampleBank();
    expect(addSkill(bank, { name: '  react  ', group: 'framework' })).toMatchObject({ kind: 'invalid', code: 'skill-taken' });
    expect(addSkill(bank, { name: 'REACTJS', group: 'framework' })).toMatchObject({ kind: 'invalid', code: 'skill-taken' });
  });

  it('checks months: real ones, an end not before its start (equal is fine), "present" only as the end', () => {
    expect(addRole(emptyBank(), { ...role, start: '2023-13' })).toMatchObject({ code: 'not-a-month' });
    expect(addRole(emptyBank(), { ...role, start: 'present' })).toMatchObject({ code: 'not-a-month' });
    expect(addRole(emptyBank(), { ...role, start: '2023-05', end: '2023-04' })).toMatchObject({ code: 'end-before-start' });
    expect(addRole(emptyBank(), { ...role, start: '2023-05', end: '2023-05' }).kind).toBe('ok');
  });

  it('warns, never refuses, on a role with the employer and title the bank already holds', () => {
    const bank = ok(addRole(emptyBank(), role));
    expect(roleTwice(bank, { employer: ' tidewater ', title: 'ENGINEER' })).toBe(true);
    const twice = ok(addRole(bank, role));
    expect(twice.roles.map((item) => item.id)).toEqual(['r_tidewater', 'r_tidewater-2']);
    expect(ok(editRole(twice, 'r_tidewater', { ...role, title: 'Lead engineer' })).roles[0]?.title).toBe('Lead engineer');
  });

  it('removes a role with its facts, and leaves no id behind: skills, summaries and evidence', () => {
    const bank = sampleBank();
    expect(entryReach(bank, 'r_acme')).toEqual({ facts: 1, emptiedSummaries: 1 });
    const next = ok(removeEntry(bank, 'r_acme'));
    expect(next.facts.some((fact) => fact.parent === 'r_acme')).toBe(false);
    expect(next.skills.flatMap((skill) => skill.factIds)).not.toContain('f_acme-checkout');
    expect(next.summaries[0]?.factIds).toEqual([]);
    // An application that linked the removed fact now reads it as gone: its strength becomes undecided.
    const { evidence } = resolveEvidence({ requirements: [{ id: 'q1', kind: 'must', label: 'x', quote: 'x', skills: [] }], evidence: [{ requirementId: 'q1', factIds: ['f_acme-checkout'], strength: 'backed' }] }, next);
    expect(evidence).toEqual([{ requirementId: 'q1', factIds: [], strength: null }]);
  });

  it('removes one fact the same way, and moves facts within their parent', () => {
    const bank = sampleBank();
    expect(factReach(bank, 'f_acme-checkout')).toEqual({ emptiedSummaries: 1 });
    expect(ok(removeFact(bank, 'f_acme-checkout')).facts.map((fact) => fact.id)).toEqual(['f_tide-components']);
    let moved = ok(addFact(bank, 'p_tide-chart', { text: 'A second tide fact.', skills: [] }));
    moved = ok(moveFact(moved, moved.facts.at(-1)!.id, 'up'));
    const order = moved.facts.filter((fact) => fact.parent === 'p_tide-chart').sort((a, b) => a.order - b.order).map((fact) => fact.text);
    expect(order).toEqual(['A second tide fact.', 'Built a chart library of 42 components.']);
  });
});

describe('the person (FR-11.1)', () => {
  it('keeps what the user typed, folded to one line, and checks years and links', () => {
    const bank = sampleBank();
    const next = ok(updatePerson(bank, { ...bank.person, place: '  Lisbon,\n Portugal ', yearsOfExperience: 7 }));
    expect(next.person).toMatchObject({ place: 'Lisbon, Portugal', yearsOfExperience: 7 });
    expect(updatePerson(bank, { ...bank.person, yearsOfExperience: 61 })).toMatchObject({ code: 'years' });
    expect(updatePerson(bank, { ...bank.person, yearsOfExperience: 2.5 })).toMatchObject({ code: 'years' });
    expect(updatePerson(bank, { ...bank.person, links: [{ label: 'x', url: 'ftp://x.example', show: 'x' }] })).toMatchObject({ code: 'not-a-link' });
  });

  it('adds new links after the held ones, checking only the new rows (FR-11.5, part 2a)', () => {
    // A file may hold values the form would refuse: they never block an add, and are kept as held (FRD D29).
    const bank: Bank = { ...sampleBank(), person: { ...sampleBank().person, yearsOfExperience: 99, links: [{ label: 'Old', url: 'https://old.example', show: 'old' }] } };
    expect(updatePerson(bank, bank.person)).toMatchObject({ code: 'years' });
    const next = ok(addPersonLinks(bank, [{ label: ' Work ', url: 'https://kofi.example/work', show: 'kofi.example/work' }]));
    expect(next.person.links).toEqual([
      { label: 'Old', url: 'https://old.example', show: 'old' },
      { label: 'Work', url: 'https://kofi.example/work', show: 'kofi.example/work' },
    ]);
    expect(next.person.yearsOfExperience).toBe(99);
  });

  it('refuses a new link the person has, however it is written, or that another new row has', () => {
    const bank = sampleBank();
    // http or https, www. and a trailing slash are one link.
    expect(addPersonLinks(bank, [{ label: '', url: 'http://www.code.example/ada-okoro/', show: '' }])).toMatchObject({ code: 'link-taken' });
    expect(
      addPersonLinks(bank, [
        { label: '', url: 'https://kofi.example/a', show: 'a' },
        { label: '', url: 'https://www.kofi.example/a/', show: 'b' },
      ]),
    ).toMatchObject({ code: 'link-taken', problem: 'b is already in your details.' });
    expect(addPersonLinks(bank, [{ label: '', url: 'ftp://x.example', show: '' }])).toMatchObject({ code: 'not-a-link' });
    expect(addPersonLinks(bank, [{ label: '', url: ' ', show: '' }])).toMatchObject({ code: 'empty' });
    expect(addPersonLinks(bank, [{ label: 'x'.repeat(601), url: 'https://kofi.example', show: '' }])).toMatchObject({ code: 'too-long' });
    expect(addPersonLinks(bank, [])).toMatchObject({ code: 'empty' });
  });

  it('sets the place and time zone only over the values shown, all or nothing (FR-11.5, part 2b)', () => {
    // The bank holds a value the form would refuse: it never blocks a detail, and is kept as held (FRD D29).
    const bank: Bank = { ...sampleBank(), person: { ...sampleBank().person, yearsOfExperience: 99 } };
    const next = ok(setPersonDetails(bank, { place: { from: 'Kenya', to: ' Abuja,  Nigeria ' }, timeZone: { from: 'UTC+3', to: 'UTC+1' } }));
    expect([next.person.place, next.person.timeZone, next.person.yearsOfExperience]).toEqual(['Abuja, Nigeria', 'UTC+1', 99]);
    expect(setPersonDetails(bank, { place: { from: 'Kenya', to: 'Abuja' } })).toMatchObject({ count: 1 });
    // Set where the bank had none.
    const blank: Bank = { ...bank, person: { ...bank.person, place: '' } };
    expect(ok(setPersonDetails(blank, { place: { from: '', to: 'Lagos' } })).person.place).toBe('Lagos');
    // Over a value the user was not shown: refused, and the other field is not set either.
    expect(setPersonDetails(bank, { timeZone: { from: 'UTC+3', to: 'UTC+1' }, place: { from: 'Lagos', to: 'Abuja' } })).toMatchObject({ code: 'moved' });
    expect(setPersonDetails(bank, { place: { from: 'kenya', to: 'Abuja' } })).toMatchObject({ code: 'moved' });
    expect(setPersonDetails(bank, { place: { from: 'Kenya', to: '  ' } })).toMatchObject({ code: 'empty' });
    expect(setPersonDetails(bank, { place: { from: 'Kenya', to: 'x'.repeat(601) } })).toMatchObject({ code: 'too-long' });
    expect(setPersonDetails(bank, {})).toMatchObject({ code: 'empty' });
    // The bank passed in is never changed.
    expect(bank.person.place).toBe('Kenya');
  });
});

describe('any sequence of edits leaves a bank that reads back, with no dangling id (seeded)', () => {
  it('holds for 400 random sequences of 15 edits', () => {
    let state = 1234;
    const next = () => {
      state = (state * 1103515245 + 12345) % 2 ** 31;
      return state / 2 ** 31;
    };
    const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)] as T;
    const words = ['Built', 'a', 'tide', 'chart', 'with', '42', 'parts', 'in', '1.8', 'MB', 'Go', 'React', '18%', 'for', 'Acme'];
    for (let run = 0; run < 400; run++) {
      // One tag spelled in lower case, as a file edited outside the app may hold it (review FIX 1).
      const start = sampleBank();
      const tagged = start.facts.findIndex((fact) => fact.skills.length > 0);
      let bank = tagged === -1 ? start : { ...start, facts: start.facts.map((fact, at) => (at === tagged ? { ...fact, skills: fact.skills.map((tag) => tag.toLowerCase()) } : fact)) };
      // And one parent whose orders hold a gap and a tie, as a file may (part 2c, R3).
      const gapped = bank.facts[0]?.parent;
      bank = { ...bank, facts: bank.facts.map((fact) => (fact.parent === gapped ? { ...fact, order: fact.order === 0 ? 0 : 4 } : fact)) };
      // Every id seen live in this run, and every one that has left (FRD D24).
      const seen = new Set(liveIds(bank));
      const gone = new Set<string>();
      for (let step = 0; step < 15; step++) {
        const parents = [...bank.roles, ...bank.projects].map((item) => item.id);
        const facts = bank.facts.map((fact) => fact.id);
        const text = Array.from({ length: 1 + Math.floor(next() * 6) }, () => pick(words)).join(' ');
        const skills = bank.skills.filter(() => next() < 0.3).map((skill) => skill.name);
        const skillNames = bank.skills.map((skill) => skill.name);
        const aliased = bank.skills.filter((skill) => skill.aliases.length > 0);
        const headlines = bank.headlines;
        const summaryIds = bank.summaries.map((summary) => summary.id);
        const linkedFacts = facts.filter(() => next() < 0.3);
        const choice = Math.floor(next() * 23);
        const touched = new Set<string>();
        const result =
          choice === 0 ? addRole(bank, { ...role, employer: pick(['Acme', 'Tidewater', 'Kettle']) })
          : choice === 1 && parents.length > 0 ? addFact(bank, pick(parents), { text, skills })
          : choice === 2 && facts.length > 0 ? editFact(bank, pick(facts), { text, skills, notForCv: next() < 0.2 })
          : choice === 3 && facts.length > 0 ? removeFact(bank, pick(facts))
          : choice === 4 && parents.length > 0 ? removeEntry(bank, pick(parents))
          : choice === 5 && facts.length > 0 ? moveFact(bank, pick(facts), next() < 0.5 ? 'up' : 'down')
          : choice === 6 ? addSkill(bank, { name: pick(['Rust', 'Go', 'react', 'Kotlin']), group: 'language' })
          : choice === 7 && skillNames.length > 0 ? renameSkill(bank, pick(skillNames), pick(['Rust', 'GO', 'React.js', 'Kotlin', 'TypeScript', 'react']))
          : choice === 8 && skillNames.length > 0 ? addAlias(bank, pick(skillNames), pick(['Rust', 'golang', 'React.js', 'TS', 'react']))
          : choice === 9 && aliased.length > 0 ? (() => { const skill = pick(aliased); return removeAlias(bank, skill.name, pick(skill.aliases)); })()
          : choice === 10 && skillNames.length > 0 ? removeSkill(bank, pick(skillNames))
          : choice === 11 && skillNames.length > 0 ? setSkillGroup(bank, pick(skillNames), pick(['tool', 'language'] as const))
          : choice === 12 && facts.length > 0 && parents.length > 0 ? (() => { const id = pick(facts); const to = pick(parents); touched.add(to).add(bank.facts.find((fact) => fact.id === id)!.parent); return moveFactTo(bank, id, to); })()
          : choice === 13 && parents.length > 1 ? (() => { const from = pick(parents); const to = pick(parents); touched.add(to); return mergeEntries(bank, from, to); })()
          : choice === 14 && facts.length > 0 ? (() => { const id = pick(facts); const from = bank.facts.find((fact) => fact.id === id)!.parent; touched.add(from); const input = bank.roles.some((known) => known.id === from) ? { ...role, employer: 'Split Co' } : { name: 'Split', tagline: '', stack: [] }; const result = splitEntry(bank, from, [id], input); if (result.kind === 'ok' && result.id) touched.add(result.id); return result; })()
          : choice === 15 ? addHeadline(bank, pick(['Frontend engineer', 'FRONTEND  engineer', 'Design engineer', 'Tide maker']))
          : choice === 16 && headlines.length > 0 ? (() => { const at = Math.floor(next() * headlines.length); return editHeadline(bank, at, headlines[at]!, pick(['Frontend engineer', 'design engineer', 'Tide maker', 'Map maker'])); })()
          : choice === 17 && headlines.length > 0 ? (() => { const at = Math.floor(next() * headlines.length); return removeHeadline(bank, at, headlines[at]!); })()
          : choice === 18 && headlines.length > 0 ? (() => { const at = Math.floor(next() * headlines.length); return moveHeadline(bank, at, headlines[at]!, next() < 0.5 ? 'up' : 'down'); })()
          : choice === 19 ? addSummary(bank, { text, factIds: linkedFacts })
          : choice === 20 && summaryIds.length > 0 ? (() => { const summary = pick(bank.summaries); return editSummary(bank, summary.id, summary, { text, factIds: linkedFacts }); })()
          : choice === 21 && summaryIds.length > 0 ? removeSummary(bank, pick(summaryIds))
          : addProject(bank, { name: pick(['Map Lint', 'Tide']), tagline: '', stack: [] });
        if (result.kind === 'ok') bank = result.bank;
        else touched.clear();
        // Every parent a move, merge or split touched holds its facts at exactly 0..n-1 (R3).
        for (const parent of touched) {
          const orders = bank.facts.filter((fact) => fact.parent === parent).map((fact) => fact.order).sort((a, b) => a - b);
          expect(orders, `run ${run} step ${step}: ${parent}`).toEqual(orders.map((_, at) => at));
        }
        const read = readBank(writeBank(bank));
        expect(read.kind, `run ${run} step ${step}`).toBe('ok');
        // No id is handed out twice; every id that left is retired; no live id is listed.
        const live = liveIds(bank);
        const listed = new Set(bank.retiredIdHashes ?? []);
        for (const id of live) {
          expect(gone.has(id), `run ${run} step ${step}: ${id} handed out again`).toBe(false);
          expect(listed.has(idHash(id)), `run ${run} step ${step}: ${id} live and listed`).toBe(false);
          seen.add(id);
        }
        for (const id of seen) if (!live.has(id)) gone.add(id);
        for (const id of gone) expect(listed.has(idHash(id)), `run ${run} step ${step}: ${id} not retired`).toBe(true);
        const factIds = new Set(bank.facts.map((fact) => fact.id));
        for (const id of [...bank.skills.flatMap((skill) => skill.factIds), ...bank.summaries.flatMap((summary) => summary.factIds)]) {
          expect(factIds.has(id), `run ${run} step ${step}: ${id}`).toBe(true);
        }
        // A tag names the skill whose name it spells, case and spacing aside, and that skill lists the fact.
        const owner = (tag: string) => bank.skills.find((known) => known.name.trim().toLowerCase() === tag.trim().toLowerCase());
        for (const fact of bank.facts) {
          for (const skill of fact.skills) expect(owner(skill)?.factIds, `run ${run} step ${step}: ${skill}`).toContain(fact.id);
        }
        // No name or other name is held twice across skills, case and spacing aside.
        const held = bank.skills.flatMap((skill) => [skill.name, ...skill.aliases]).map((name) => name.trim().toLowerCase());
        expect(new Set(held).size, `run ${run} step ${step}: ${held.join(', ')}`).toBe(held.length);
        // The bank started app-made, so no headline is held twice, case and spacing aside (part 2b, R4).
        const lines = bank.headlines.map((line) => line.replace(/\s+/g, ' ').trim().toLowerCase());
        expect(new Set(lines).size, `run ${run} step ${step}: ${lines.join(', ')}`).toBe(lines.length);
        // Ids stay unique across roles, projects, facts and summaries.
        const ids = [...bank.roles, ...bank.projects, ...bank.facts, ...bank.summaries].map((item) => item.id);
        expect(new Set(ids).size, `run ${run} step ${step}`).toBe(ids.length);
      }
    }
  }, 30_000);
});

describe('stored evidence follows the bank (FRD D24, review FIX)', () => {
  const MUST = { id: 'q1', kind: 'must' as const, label: 'React', quote: 'React', skills: [] };
  const start = () => {
    const withRole = ok(addRole(emptyBank(), role));
    const roleId = withRole.roles[0]!.id;
    const bank = ok(addFact(withRole, roleId, { text: 'Rebuilt the checkout in React and failed payments fell by 18%.', skills: [] }));
    const fact = bank.facts[0]!;
    const evidence = [{ requirementId: 'q1', factIds: [fact.id], strength: 'backed' as const }];
    return { bank, roleId, fact, evidence };
  };

  it('drops a deleted fact from stored evidence, and the retyped fact backs nothing (the reviewer\'s scenario)', () => {
    const { bank, roleId, fact, evidence } = start();
    expect(coverage({ requirements: [MUST], knockouts: [] }, evidence).backed).toBe(1);
    const removed = ok(removeFact(bank, fact.id));
    const repaired = evidenceAfterBankChange(evidence, bank, removed);
    expect(repaired).toEqual({ evidence: [{ requirementId: 'q1', factIds: [], strength: null }], reset: 1 });
    // A bank that lost its retired list (one set to null and made again) can hand the freed id out again; the
    // repaired evidence names it no more.
    const { retiredIdHashes: _list, ...unlisted } = removed;
    const retyped = ok(addFact(unlisted, roleId, { text: 'Rebuilt the checkout in React and nobody ever used it.', skills: [] }));
    expect(retyped.facts[0]!.id).toBe(fact.id);
    const stored = repaired!.evidence;
    expect(evidenceAfterBankChange(stored, removed, retyped)).toBeNull();
    expect(coverage({ requirements: [MUST], knockouts: [] }, resolveEvidence({ requirements: [MUST], evidence: stored }, retyped).evidence).backed).toBe(0);
  });

  it('never gives a new fact an id stored evidence still names', () => {
    const { bank, roleId, fact } = start();
    const removed = ok(removeFact(bank, fact.id));
    const retyped = ok(addFact(removed, roleId, { text: 'Rebuilt the checkout in React and nobody ever used it.', skills: [] }, new Set([fact.id])));
    expect(retyped.facts[0]!.id).not.toBe(fact.id);
    const entry = { file: 'write-ups/x.md', title: 'X', link: '', date: '', stack: [], dates: [], facts: [{ text: 'Rebuilt the checkout in React and failed payments fell by 18%.', heading: '', numbers: [], dates: [] }] };
    const imported = acceptSuggestion(removed, entry, { target: { kind: 'existing', id: roleId }, facts: [{ kind: 'keep' }] }, new Set([fact.id]));
    expect(imported.kind === 'ok' && imported.bank.facts.map((known) => known.id)).not.toContain(fact.id);
  });

  it('drops a link to a fact the change itself made, so a free id is never inherited inside one save', () => {
    const { bank, roleId, fact, evidence } = start();
    const removed = ok(removeFact(bank, fact.id));
    // Evidence that still names the freed id (a brief brought in from a file, say) meets a fact made now.
    const retyped = ok(addFact(removed, roleId, { text: 'Rebuilt the checkout in React and nobody ever used it.', skills: [] }));
    expect(evidenceAfterBankChange(evidence, removed, retyped)).toEqual({ evidence: [{ requirementId: 'q1', factIds: [], strength: null }], reset: 1 });
  });

  it('sets a strength undecided when a linked fact\'s numbers change, and keeps it through a reword', () => {
    const { bank, fact, evidence } = start();
    const reworded = ok(editFact(bank, fact.id, { text: 'Rebuilt the checkout in React; failed payments fell by 18%.', skills: [] }));
    expect(evidenceAfterBankChange(evidence, bank, reworded)).toBeNull();
    const renumbered = ok(editFact(bank, fact.id, { text: 'Rebuilt the checkout in React and failed payments fell by 28%.', skills: [] }));
    expect(evidenceAfterBankChange(evidence, bank, renumbered)).toEqual({ evidence: [{ requirementId: 'q1', factIds: [fact.id], strength: null }], reset: 1 });
  });

  it('drops a link to a fact marked not for CVs', () => {
    const { bank, fact, evidence } = start();
    const hidden = ok(editFact(bank, fact.id, { text: fact.text, skills: [], notForCv: true }));
    expect(evidenceAfterBankChange(evidence, bank, hidden)?.evidence).toEqual([{ requirementId: 'q1', factIds: [], strength: null }]);
  });

  it('takes both facts out when their role is deleted, and leaves evidence of other facts alone', () => {
    const { bank, roleId, fact } = start();
    const two = ok(addFact(bank, roleId, { text: 'Wrote the payments runbook.', skills: [] }));
    const other = ok(addProject(two, { name: 'Side project', tagline: '', date: '', link: '', stack: [] }));
    const projectId = other.projects[0]!.id;
    const three = ok(addFact(other, projectId, { text: 'Shipped a CLI in Go.', skills: [] }));
    const [, second] = three.facts.filter((known) => known.parent === roleId);
    const kept = three.facts.find((known) => known.parent === projectId)!;
    const evidence = [
      { requirementId: 'q1', factIds: [fact.id, second!.id], strength: 'partly' as const },
      { requirementId: 'q2', factIds: [kept.id], strength: 'backed' as const },
    ];
    const gone = ok(removeEntry(three, roleId));
    expect(evidenceAfterBankChange(evidence, three, gone)).toEqual({
      evidence: [
        { requirementId: 'q1', factIds: [], strength: null },
        { requirementId: 'q2', factIds: [kept.id], strength: 'backed' },
      ],
      reset: 1,
    });
  });

  it('changes nothing for an edit that touches no linked fact', () => {
    const { bank, evidence } = start();
    expect(evidenceAfterBankChange(evidence, bank, ok(addSkill(bank, { name: 'Go', group: 'language' })))).toBeNull();
  });
});

describe('evidence across a bank replaced whole (FRD D24, PR 8)', () => {
  const fact = (id: string, text: string, notForCv = false) => ({ id, parent: 'r_a', text, skills: [], numbers: [], from: { kind: 'self' as const, ref: '' }, flags: notForCv ? { notForCv: true } : {}, order: 0 });
  const linked = [{ requirementId: 'q1', factIds: ['f_x'], strength: 'backed' as const }];
  const UNDECIDED = [{ requirementId: 'q1', factIds: [], strength: null }];

  it('keeps a link to a fact with the same words under the same id', () => {
    expect(evidenceAfterBankChange(linked, { facts: [fact('f_x', 'Wrote the guide.')] }, { facts: [fact('f_x', 'Wrote the guide.')] }, 'replace')).toBeNull();
  });

  it('drops a link when the id names other words, compared exactly as stored', () => {
    expect(evidenceAfterBankChange(linked, { facts: [fact('f_x', 'Wrote the guide.')] }, { facts: [fact('f_x', 'Wrote the onboarding guide.')] }, 'replace')).toEqual({ evidence: UNDECIDED, reset: 1 });
    expect(evidenceAfterBankChange(linked, { facts: [fact('f_x', 'Wrote the guide.')] }, { facts: [fact('f_x', 'Wrote the guide. ')] }, 'replace')?.evidence).toEqual(UNDECIDED);
  });

  it('drops a link to a fact not for CVs in the new bank, and every link when nothing vouches for the ids', () => {
    expect(evidenceAfterBankChange(linked, { facts: [fact('f_x', 'Wrote the guide.')] }, { facts: [fact('f_x', 'Wrote the guide.', true)] }, 'replace')?.evidence).toEqual(UNDECIDED);
    expect(evidenceAfterBankChange(linked, { facts: [] }, { facts: [fact('f_x', 'Wrote the guide.')] }, 'replace')?.evidence).toEqual(UNDECIDED);
  });

  it('keeps a reworded fact linked on a hand edit, where the id is the same fact', () => {
    expect(evidenceAfterBankChange(linked, { facts: [fact('f_x', 'Wrote the guide.')] }, { facts: [fact('f_x', 'Wrote the onboarding guide.')] })).toBeNull();
  });
});

describe('skills by hand (FR-11.8, FR-11.3, part 2a)', () => {
  const start = () => {
    let bank = ok(addRole(emptyBank(), role));
    bank = ok(addSkill(bank, { name: 'React', group: 'framework' }));
    bank = ok(addSkill(bank, { name: 'Go', group: 'language' }));
    bank = ok(addAlias(bank, 'React', 'React.js'));
    bank = ok(addFact(bank, bank.roles[0]!.id, { text: 'Built the dashboard in React.', skills: ['React'] }));
    return bank;
  };
  const names = (bank: Bank) => bank.skills.flatMap((skill) => [skill.name, ...skill.aliases]);

  it('renames a skill, keeps the old name as another name, and retags its facts', () => {
    const bank = ok(renameSkill(start(), 'React', 'ReactJS'));
    expect(bank.skills.find((skill) => skill.name === 'ReactJS')?.aliases).toEqual(['React.js', 'React']);
    expect(bank.facts[0]!.skills).toEqual(['ReactJS']);
    expect(bank.skills.find((skill) => skill.name === 'ReactJS')?.factIds).toEqual([bank.facts[0]!.id]);
    // The old name stays taken: no new skill can have it.
    expect(addSkill(bank, { name: 'react', group: 'tool' })).toMatchObject({ kind: 'invalid', code: 'skill-taken' });
  });

  it('renames to one of its own other names, both ways round, with no name held twice (R1)', () => {
    const there = ok(renameSkill(start(), 'React', 'React.js'));
    expect(there.skills.find((skill) => skill.name === 'React.js')?.aliases).toEqual(['React']);
    const back = ok(renameSkill(there, 'React.js', 'React'));
    expect(back.skills.find((skill) => skill.name === 'React')?.aliases).toEqual(['React.js']);
    expect(new Set(names(back).map((name) => name.toLowerCase())).size).toBe(names(back).length);
  });

  it('adds no other name for a change of case only', () => {
    const bank = ok(renameSkill(start(), 'Go', 'GO'));
    expect(bank.skills.find((skill) => skill.name === 'GO')?.aliases).toEqual([]);
  });

  it('refuses a name or other name another skill holds, either way round, and its own', () => {
    expect(renameSkill(start(), 'Go', 'react.js')).toMatchObject({ kind: 'invalid', code: 'skill-taken' });
    expect(renameSkill(start(), 'Go', ' REACT ')).toMatchObject({ kind: 'invalid', code: 'skill-taken' });
    expect(addAlias(start(), 'Go', 'React')).toMatchObject({ kind: 'invalid', code: 'skill-taken' });
    expect(addAlias(start(), 'React', 'react')).toMatchObject({ kind: 'invalid', problem: '"react" is already a name of this skill.' });
    expect(addAlias(start(), 'React', 'x'.repeat(601))).toMatchObject({ kind: 'invalid', code: 'too-long' });
    expect(renameSkill(start(), 'React', '   ')).toMatchObject({ kind: 'invalid', code: 'empty' });
  });

  it('finds a skill by its exact name only, so a stale tab never edits another (R2)', () => {
    // Tab A renames React; tab B, still showing React, then edits its other names.
    const a = ok(renameSkill(start(), 'React', 'ReactJS'));
    expect(removeAlias(a, 'React', 'React.js')).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(addAlias(a, 'React', 'ReactJS 19')).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(setSkillGroup(a, 'React', 'tool')).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(removeSkill(a, 'React.js')).toMatchObject({ kind: 'invalid', code: 'not-found' });
    // The other name the rename added is still there.
    expect(a.skills.find((skill) => skill.name === 'ReactJS')?.aliases).toContain('React');
    expect(removeAlias(a, 'ReactJS', 'react')).toMatchObject({ kind: 'invalid', code: 'not-found' });
  });

  it('changes a group, and deletes a skill: facts stay, untagged', () => {
    expect(ok(setSkillGroup(start(), 'Go', 'tool')).skills.find((skill) => skill.name === 'Go')?.group).toBe('tool');
    expect(setSkillGroup(start(), 'Go', 'nope' as never)).toMatchObject({ kind: 'invalid', code: 'group' });
    expect(skillReach(start(), 'React')).toEqual({ facts: 1 });
    const gone = ok(removeSkill(start(), 'React'));
    expect(gone.skills.map((skill) => skill.name)).toEqual(['Go']);
    expect(gone.facts).toHaveLength(1);
    expect(gone.facts[0]!.skills).toEqual([]);
  });

  it('refuses an import that picked a skill deleted since, with the unknown-skill reason', () => {
    const gone = ok(removeSkill(start(), 'React'));
    const entry = { file: 'write-ups/x.md', title: 'X', link: '', date: '', stack: [], dates: [], facts: [{ text: 'Shipped it.', heading: '', numbers: [], dates: [] }] };
    const result = acceptSuggestion(gone, entry, { target: { kind: 'project', name: 'X', stack: [] }, facts: [{ kind: 'keep', skills: ['React'] }] });
    expect(result.kind).toBe('invalid');
  });
});

describe('a fact tag spelled another way, from a file edited outside the app (review FIX 1)', () => {
  /** React with the other name React.js, and one fact whose tag is spelled `tag`, read back through readBank. */
  const read = (tag: string) => {
    let bank = ok(addRole(emptyBank(), role));
    bank = ok(addSkill(bank, { name: 'React', group: 'framework' }));
    bank = ok(addAlias(bank, 'React', 'React.js'));
    bank = ok(addFact(bank, bank.roles[0]!.id, { text: 'Built the dashboard.', skills: [] }));
    const edited = { ...bank, facts: bank.facts.map((fact) => ({ ...fact, skills: [tag] })) };
    const back = readBank(writeBank(edited));
    if (back.kind !== 'ok') throw new Error('unreadable');
    return back.bank;
  };

  for (const tag of ['react', 'React.js']) {
    it(`counts, renames and deletes a tag spelled "${tag}"`, () => {
      const bank = read(tag);
      expect(skillReach(bank, 'React')).toEqual({ facts: 1 });
      const renamed = ok(renameSkill(bank, 'React', 'ReactJS'));
      expect(renamed.facts[0]!.skills).toEqual(['ReactJS']);
      expect(renamed.skills.find((skill) => skill.name === 'ReactJS')?.factIds).toEqual([renamed.facts[0]!.id]);
      const gone = ok(removeSkill(bank, 'React'));
      expect(gone.facts[0]!.skills).toEqual([]);
      // A new React later finds no fact still tagged with it, so nothing is suggested for it.
      const again = ok(addSkill(gone, { name: 'React', group: 'framework' }));
      expect(again.skills.find((skill) => skill.name === 'React')?.factIds).toEqual([]);
      const brief = { requirements: [{ id: 'q1', kind: 'must' as const, label: 'React', quote: 'React', skills: ['React'] }], knockouts: [] };
      // No fact is linked: the suggestion is a gap, as for any requirement nothing backs.
      expect(evidenceFromSkills(brief, again)).toEqual([{ requirementId: 'q1', factIds: [], strength: 'gap' }]);
    });
  }

  it('leaves one tag for the skill when a stray tag is already spelled like the new name', () => {
    const bank = read('React');
    const stray = { ...bank, facts: bank.facts.map((fact) => ({ ...fact, skills: ['React', 'reactjs'] })) };
    expect(ok(renameSkill(stray, 'React', 'ReactJS')).facts[0]!.skills).toEqual(['ReactJS']);
  });

  it('keeps a fact tagged with another name on the skill when that other name is removed', () => {
    const bank = ok(removeAlias(read('React.js'), 'React', 'React.js'));
    expect(bank.facts[0]!.skills).toEqual(['React']);
    expect(bank.skills.find((skill) => skill.name === 'React')?.factIds).toEqual([bank.facts[0]!.id]);
  });
});

describe('merging and splitting entries (FR-11.8, part 2c)', () => {
  const roleB = { employer: 'Acme', title: 'Engineer', start: '2021-01', end: '2023-03', kind: 'contract' as const, stack: ['Go', 'Postgres'], link: 'https://acme.example' };
  /** Two roles, X (Tidewater) with three facts and Y (Acme) with one; a project P with one fact. */
  const start = () => {
    let bank = ok(addRole(emptyBank(), role));
    bank = ok(addRole(bank, roleB));
    bank = ok(addProject(bank, { name: 'Tide chart', tagline: 'A chart', stack: [] }));
    const [x, y] = bank.roles.map((known) => known.id) as [string, string];
    const p = bank.projects[0]!.id;
    for (const text of ['First thing.', 'Second thing.', 'Third thing.']) bank = ok(addFact(bank, x, { text, skills: [] }));
    bank = ok(addFact(bank, y, { text: 'Acme thing.', skills: [] }));
    bank = ok(addFact(bank, p, { text: 'Chart thing.', skills: [] }));
    return { bank, x, y, p };
  };
  const under = (bank: Bank, parent: string) => bank.facts.filter((fact) => fact.parent === parent).sort((a, b) => a.order - b.order).map((fact) => [fact.text, fact.order]);
  const sameFacts = (a: Bank, b: Bank) => {
    // Ids, words, numbers, skills and sources never change; only parent and order may.
    const strip = (bank: Bank) => bank.facts.map(({ parent: _p, order: _o, ...rest }) => rest).sort((m, n) => m.id.localeCompare(n.id));
    expect(strip(b)).toEqual(strip(a));
    expect(b.skills.map((skill) => skill.factIds)).toEqual(a.skills.map((skill) => skill.factIds));
    expect(b.summaries).toEqual(a.summaries);
  };

  it('merges facts after the target\'s own, in their order, keeps the target\'s fields, and drops the source', () => {
    const { bank, x, y } = start();
    const merged = mergeEntries(bank, x, y);
    expect(merged).toMatchObject({ kind: 'ok', id: y, count: 3 });
    const after = ok(merged);
    expect(under(after, y)).toEqual([['Acme thing.', 0], ['First thing.', 1], ['Second thing.', 2], ['Third thing.', 3]]);
    expect(after.roles.map((known) => known.id)).toEqual([y]);
    expect(after.roles[0]).toEqual(bank.roles.find((known) => known.id === y));
    sameFacts(bank, after);
    expect(mergeReach(bank, x)).toEqual({ facts: 3 });
  });

  it('refuses a merge across kinds, into itself, or with either side gone', () => {
    const { bank, x, y, p } = start();
    expect(mergeEntries(bank, x, p)).toMatchObject({ kind: 'invalid', code: 'kind' });
    expect(mergeEntries(bank, x, x)).toMatchObject({ kind: 'invalid' });
    expect(mergeEntries(bank, 'r_gone', y)).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(mergeEntries(bank, x, 'r_gone')).toMatchObject({ kind: 'invalid', code: 'not-found' });
  });

  it('splits picked facts into a new entry in their order, numbers both again, and checks the input as an add', () => {
    const { bank, x } = start();
    const facts = bank.facts.filter((fact) => fact.parent === x);
    const result = splitEntry(bank, x, [facts[2]!.id, facts[0]!.id], { ...role, employer: 'Kettle', title: 'Designer' });
    expect(result).toMatchObject({ kind: 'ok', count: 2 });
    const after = ok(result);
    const made = (result as { id: string }).id;
    expect(after.roles.find((known) => known.id === made)).toMatchObject({ employer: 'Kettle', title: 'Designer' });
    expect(under(after, made)).toEqual([['First thing.', 0], ['Third thing.', 1]]);
    expect(under(after, x)).toEqual([['Second thing.', 0]]);
    sameFacts(bank, after);
    expect(splitEntry(bank, x, [], role)).toMatchObject({ kind: 'invalid', code: 'empty' });
    expect(splitEntry(bank, x, [facts[0]!.id], { name: 'Wrong kind', tagline: '', stack: [] })).toMatchObject({ kind: 'invalid', code: 'kind' });
    expect(splitEntry(bank, x, [facts[0]!.id], { ...role, start: '2024-13' })).toMatchObject({ kind: 'invalid', code: 'not-a-month' });
  });

  it('moves one fact to the end of another entry, numbering both again; a role-to-project move is allowed there', () => {
    const { bank, x, p } = start();
    const first = bank.facts.find((fact) => fact.parent === x)!;
    const after = ok(moveFactTo(bank, first.id, p));
    expect(under(after, p)).toEqual([['Chart thing.', 0], ['First thing.', 1]]);
    expect(under(after, x)).toEqual([['Second thing.', 0], ['Third thing.', 1]]);
    expect(ok(moveFactTo(bank, first.id, x))).toBe(bank);
  });

  it('reads a file\'s gaps and ties by order then place, and leaves every parent it touches at 0..n-1 (R3)', () => {
    const { bank, x, y } = start();
    // As a file might hold them: X's orders 0, 5, 5 (a gap and a tie); Y's one fact at 7.
    const orders = new Map([['First thing.', 0], ['Second thing.', 5], ['Third thing.', 5], ['Acme thing.', 7]]);
    const read = readBank(writeBank({ ...bank, facts: bank.facts.map((fact) => ({ ...fact, order: orders.get(fact.text) ?? fact.order })) }));
    if (read.kind !== 'ok') throw new Error('unreadable');
    const file = read.bank;
    expect(under(ok(mergeEntries(file, x, y)), y)).toEqual([['Acme thing.', 0], ['First thing.', 1], ['Second thing.', 2], ['Third thing.', 3]]);
    const third = file.facts.find((fact) => fact.text === 'Third thing.')!;
    const made = splitEntry(file, x, [third.id], { ...role, employer: 'Kettle' });
    expect(under(ok(made), x)).toEqual([['First thing.', 0], ['Second thing.', 1]]);
    expect(under(ok(made), (made as { id: string }).id)).toEqual([['Third thing.', 0]]);
  });

  it('refuses stale views on the newest data, and counts what really moved (R4)', () => {
    const { bank, x, y } = start();
    const facts = bank.facts.filter((fact) => fact.parent === x);
    // Tab A merges X into Y; tab B, still showing X, splits X or merges into X.
    const a = ok(mergeEntries(bank, x, y));
    expect(splitEntry(a, x, [facts[0]!.id], role)).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(mergeEntries(a, y, x)).toMatchObject({ kind: 'invalid', code: 'not-found' });
    // Tab A splits one fact off X; tab B, whose confirm counted 3, merges X into Y: 2 move.
    const split = ok(splitEntry(bank, x, [facts[0]!.id], { ...role, employer: 'Kettle' }));
    expect(mergeEntries(split, x, y)).toMatchObject({ kind: 'ok', count: 2 });
    // A split whose pick names a fact no longer under X fails whole.
    expect(splitEntry(split, x, [facts[0]!.id, facts[1]!.id], role)).toMatchObject({ kind: 'invalid', code: 'not-found' });
    // A suggestion waiting on the Import tab whose target was merged away is refused, with the parent reason.
    const entry = { file: 'write-ups/x.md', title: 'X', link: '', date: '', stack: [], dates: [], facts: [{ text: 'Shipped it.', heading: '', numbers: [], dates: [] }] };
    expect(acceptSuggestion(a, entry, { target: { kind: 'existing', id: x }, facts: [{ kind: 'keep' }] }).kind).toBe('invalid');
  });
});

describe('CV parts by hand: headlines, summaries, education and awards (FR-11.1, FR-11.8, part 2b)', () => {
  const linked = (text: string, factIds: string[], years = 6) => {
    const bank = sampleBank();
    return ok(addSummary({ ...bank, person: { ...bank.person, yearsOfExperience: years } }, { text, factIds }));
  };
  const last = (bank: Bank) => bank.summaries.at(-1)!;
  /** A summary as the screen showed it. */
  const shown = (bank: Bank, id: string) => {
    const summary = bank.summaries.find((known) => known.id === id)!;
    return { text: summary.text, factIds: summary.factIds };
  };
  const unbacked = (bank: Bank) => summaryProblems(bank, last(bank)).find((problem) => problem.kind === 'unbacked');

  it('lets a CV use only summaries with no problem, and saves one with a problem as typed', () => {
    const bank = linked('Cut failed payments by 18% for 1,200 shops.', []);
    expect(last(bank).text).toBe('Cut failed payments by 18% for 1,200 shops.');
    expect(summaryProblems(bank, last(bank))).toEqual([{ kind: 'no-facts' }, { kind: 'unbacked', numbers: ['18', '1,200'] }]);
    expect(usableSummaries(bank).map((summary) => summary.id)).toEqual(['s_main']);
    const backed = ok(editSummary(bank, last(bank).id, shown(bank, last(bank).id), { text: 'Cut failed payments by 18%.', factIds: ['f_acme-checkout'] }));
    expect(usableSummaries(backed).map((summary) => summary.id)).toEqual(['s_main', last(bank).id]);
  });

  it('refuses a summary\'s shape problems and changes nothing: an unknown, repeated or not-for-CV fact, empty or too long', () => {
    const bank = sampleBank();
    const before = writeBank(bank);
    expect(addSummary(bank, { text: 'Ships things.', factIds: ['f_gone'] })).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(editSummary(bank, 's_main', shown(bank, 's_main'), { text: 'Ships things.', factIds: ['f_acme-checkout', 'f_gone'] })).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(addSummary(bank, { text: 'Ships things.', factIds: ['f_acme-checkout', 'f_acme-checkout'] })).toMatchObject({ kind: 'invalid', code: 'fact-twice' });
    expect(addSummary(bank, { text: '  \n ', factIds: [] })).toMatchObject({ kind: 'invalid', code: 'empty' });
    expect(addSummary(bank, { text: 'x'.repeat(601), factIds: [] })).toMatchObject({ kind: 'invalid', code: 'too-long' });
    const hidden = ok(editFact(bank, 'f_acme-checkout', { text: 'Rebuilt the checkout.', skills: [], notForCv: true }));
    expect(addSummary(hidden, { text: 'Ships things.', factIds: ['f_acme-checkout'] })).toMatchObject({ kind: 'invalid', code: 'not-for-cv' });
    expect(editSummary(bank, 's_gone', { text: '', factIds: [] }, { text: 'Ships things.', factIds: [] })).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(removeSummary(bank, 's_gone')).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(writeBank(bank)).toBe(before);
  });

  it('passes a number written only as the years of experience, judged at each place it is written', () => {
    expect(unbacked(linked('8 years of React.', ['f_tide-components'], 8))).toBeUndefined();
    expect(unbacked(linked('8+ years of React.', ['f_tide-components'], 8))).toBeUndefined();
    expect(unbacked(linked('9 years of React.', ['f_tide-components'], 8))?.numbers).toEqual(['9']);
    expect(unbacked(linked('0 years of React.', ['f_tide-components'], 0))?.numbers).toEqual(['0']);
    expect(unbacked(linked('Helped 8 shops.', ['f_tide-components'], 8))?.numbers).toEqual(['8']);
    expect(unbacked(linked('8 years, and 8 shops.', ['f_tide-components'], 8))?.numbers).toEqual(['8']);
  });

  it('names each number the reviewer\'s five sentences hold that no linked fact backs (R1)', () => {
    const marks = (text: string, factIds = ['f_tide-components']) => unbacked(linked(text, factIds, 8))?.numbers ?? [];
    expect(marks('Frontend engineer with 8 years of experience building B2B SaaS.')).toEqual([]);
    // A year is a date the CV would claim; "24/7" and "3D" read as numbers.
    expect(marks('Built 3D maps and a 24/7 on-call rota since 2019.')).toEqual(['3', '24', '7', '2019']);
    // Digits inside a word are names: Web3, ES2022, a11y, p95.
    expect(marks('Web3 and ES2022, Node 20, top 5% on a11y; p95 under 200ms')).toEqual(['20', '5', '200']);
    // A number in words isn't caught: a stated limit (FRD D24).
    expect(marks('Senior engineer. Led a team of five.')).toEqual([]);
    expect(marks('Cut failed payments by 18% for 1,200 shops (from 2.5k).')).toEqual(['18', '1,200', '2.5']);
    expect(marks('Cut failed payments by 18% for 1,200 shops (from 2.5k).', ['f_acme-checkout'])).toEqual(['1,200', '2.5']);
    expect(summaryNumbers('Since 2019, and 2015-2019 at Acme.')).toEqual(['2019', '2015']);
  });

  describe('a year backed by the dates of a role the summary links to (the owner\'s call, 2026-11-30)', () => {
    // sampleBank: f_acme-checkout under r_acme (2024-09 to 2025-03); f_tide-components under a project; r_own from
    // 2025-04 to present, with no fact.
    const withOwnFact = () => {
      const bank = sampleBank();
      return { ...bank, facts: [...bank.facts, { ...bank.facts[0]!, id: 'f_own-site', parent: 'r_own', text: 'Built client sites.', numbers: [], order: 0 }] };
    };
    const marks = (bank: Bank, text: string, factIds: string[]) => summaryProblems(bank, { text, factIds }).find((problem) => problem.kind === 'unbacked')?.numbers ?? [];

    it('passes a start or end year of a linked role, and nothing for "present"', () => {
      expect(marks(sampleBank(), 'Frontend engineer since 2024.', ['f_acme-checkout'])).toEqual([]);
      expect(marks(sampleBank(), 'At Acme until 2025.', ['f_acme-checkout'])).toEqual([]);
      expect(marks(sampleBank(), 'From 2024 to 2025 at Acme.', ['f_acme-checkout'])).toEqual([]);
      expect(marks(sampleBank(), 'Shipping since 2023.', ['f_acme-checkout'])).toEqual(['2023']);
      // r_own runs to "present": its start year passes, and no year stands for "present".
      expect(marks(withOwnFact(), 'Freelance since 2025, still in 2026.', ['f_own-site'])).toEqual(['2026']);
    });

    it('passes each linked role\'s years, and none of a role the summary doesn\'t link to', () => {
      expect(marks(withOwnFact(), 'Acme in 2024, freelance in 2025.', ['f_acme-checkout', 'f_own-site'])).toEqual([]);
      expect(marks(withOwnFact(), 'Freelance since 2025.', ['f_acme-checkout'])).toEqual([]);
      expect(marks(withOwnFact(), 'At Acme since 2024.', ['f_own-site'])).toEqual(['2024']);
    });

    it('never takes a project\'s date, and stops once the only linking fact is marked not for CVs', () => {
      const bank = sampleBank();
      const project = bank.projects[0]!;
      const dated = { ...bank, projects: [{ ...project, date: '2024-05' }] };
      expect(marks(dated, 'Building tide charts since 2024.', ['f_tide-components'])).toEqual(['2024']);
      expect(marks(bank, 'Frontend engineer since 2024.', ['f_acme-checkout'])).toEqual([]);
      const hidden = ok(editFact(bank, 'f_acme-checkout', { text: bank.facts[0]!.text, skills: ['Next.js'], notForCv: true }));
      expect(marks(hidden, 'Frontend engineer since 2024.', ['f_acme-checkout'])).toEqual(['2024']);
    });

    it('reads a role\'s date only by its shape: an odd start gives no year', () => {
      const bank = sampleBank();
      const odd = { ...bank, roles: bank.roles.map((role) => (role.id === 'r_acme' ? { ...role, start: '2024 or so', end: 'present' } : role)) };
      expect(marks(odd, 'Frontend engineer since 2024.', ['f_acme-checkout'])).toEqual(['2024']);
      const yearOnly = { ...bank, roles: bank.roles.map((role) => (role.id === 'r_acme' ? { ...role, start: '2024' } : role)) };
      expect(marks(yearOnly, 'Frontend engineer since 2024.', ['f_acme-checkout'])).toEqual([]);
    });

    it('still passes a year a linked fact holds, as before', () => {
      const bank = sampleBank();
      const held = ok(editFact(bank, 'f_tide-components', { text: 'Shipped the 2019 tide tables.', skills: [] }));
      expect(marks(held, 'Tide tables since 2019.', ['f_tide-components'])).toEqual([]);
    });

    it('stated limits: any standalone 19xx or 20xx is read as a year, and an end year passes for "since"', () => {
      // No fact says 2024 shops: the year of the role passes it all the same (FRD D24).
      expect(marks(sampleBank(), 'Served 2024 shops.', ['f_acme-checkout'])).toEqual([]);
      // 2025 is r_acme's END year; "since 2025" passes though the role started in 2024.
      expect(marks(sampleBank(), 'At Acme since 2025.', ['f_acme-checkout'])).toEqual([]);
    });
  });

  it('marks a linked fact later set "not for CVs", and its numbers no longer back the summary (R2)', () => {
    const bank = linked('Cut failed payments by 18%.', ['f_acme-checkout']);
    expect(summaryProblems(bank, last(bank))).toEqual([]);
    const hidden = ok(editFact(bank, 'f_acme-checkout', { text: 'Rebuilt the checkout in Next.js, and failed payments fell by 18%.', skills: ['Next.js'], notForCv: true }));
    expect(summaryProblems(hidden, last(hidden))).toEqual([{ kind: 'not-for-cv', count: 1 }, { kind: 'unbacked', numbers: ['18'] }]);
    expect(usableSummaries(hidden).map((summary) => summary.id)).not.toContain(last(bank).id);
    // The fact edited to 28%: the summary's 18% is marked again.
    const changed = ok(editFact(bank, 'f_acme-checkout', { text: 'Failed payments fell by 28%.', skills: [] }));
    expect(unbacked(changed)?.numbers).toEqual(['18']);
  });

  /** sampleBank as a file edited outside the app might hold it: a field this app doesn't know on each list's records. */
  const fileBank = (change: (json: Record<string, unknown>) => void = () => {}) => {
    const json = JSON.parse(writeBank(sampleBank())) as Record<string, unknown> & { summaries: Record<string, unknown>[]; education: Record<string, unknown>[]; awards: Record<string, unknown>[] };
    json.summaries[0]!.tone = 'warm';
    json.education[0]!.honours = 'First';
    json.awards[0]!.link = 'https://prize.example';
    change(json);
    const read = readBank(JSON.stringify(json));
    if (read.kind !== 'ok') throw new Error('unreadable');
    return read.bank;
  };
  const education = { school: 'Lakeside University', field: 'Computer science', degree: 'BSc', start: '2015', end: '2019' };
  const award = { text: 'Hack week first prize', year: '2021' };

  it('keeps a field a file added to a summary, an education row and an award through an edit (R3)', () => {
    const bank = fileBank();
    let next = ok(editSummary(bank, 's_main', shown(bank, 's_main'), { text: 'Ships checkout flows.', factIds: ['f_acme-checkout'] }));
    next = ok(editEducation(next, 0, education, { ...education, degree: 'MSc' }));
    next = ok(editAward(next, 0, award, { text: 'Hack week prize', year: '2022' }));
    const written = JSON.parse(writeBank(next)) as { summaries: unknown[]; education: unknown[]; awards: unknown[] };
    expect(written.summaries[0]).toMatchObject({ text: 'Ships checkout flows.', tone: 'warm' });
    expect(written.education[0]).toMatchObject({ degree: 'MSc', honours: 'First' });
    expect(written.awards[0]).toMatchObject({ text: 'Hack week prize', year: '2022', link: 'https://prize.example' });
  });

  it('edits or deletes one of a pair a file holds and leaves the other; only new text is checked for a repeat (R4)', () => {
    const bank = fileBank((json) => {
      json.headlines = ['Frontend engineer', 'Frontend engineer'];
      json.education = [education, education];
    });
    expect(ok(editHeadline(bank, 1, 'Frontend engineer', 'Design engineer')).headlines).toEqual(['Frontend engineer', 'Design engineer']);
    expect(ok(removeHeadline(bank, 0, 'Frontend engineer')).headlines).toEqual(['Frontend engineer']);
    // Keeping its words, with a new case or spacing, makes no new pair.
    expect(ok(editHeadline(bank, 0, 'Frontend engineer', 'frontend  engineer')).headlines).toEqual(['frontend engineer', 'Frontend engineer']);
    expect(addHeadline(bank, ' FRONTEND engineer ')).toMatchObject({ kind: 'invalid', code: 'headline-taken' });
    const two = ok(addHeadline(ok(removeHeadline(bank, 1, 'Frontend engineer')), 'Design engineer'));
    expect(editHeadline(two, 1, 'Design engineer', 'frontend engineer')).toMatchObject({ kind: 'invalid', code: 'headline-taken' });
    expect(ok(editEducation(bank, 1, education, { ...education, degree: 'MSc' })).education.map((row) => row.degree)).toEqual(['BSc', 'MSc']);
    expect(ok(removeEducation(bank, 0, education)).education).toHaveLength(1);
  });

  it('matches a number without its unit or what it counts: a stated limit (FIX 2, FRD D24)', () => {
    const start = sampleBank();
    const bank = ok(addFact(start, 'r_acme', { text: 'Cut failed payments by 18% across 42 shops.', skills: [] }));
    const swapped = ok(addSummary(bank, { text: 'Grew 18 shops to 42% share.', factIds: [bank.facts.at(-1)!.id] }));
    expect(summaryProblems(swapped, last(swapped))).toEqual([]);
    expect(usableSummaries(swapped).map((summary) => summary.id)).toContain(last(swapped).id);
  });

  it('refuses an edit made against a row another tab changed, and moves headlines by place', () => {
    const bank = ok(addHeadline(sampleBank(), 'Design engineer'));
    const summary = shown(bank, 's_main');
    expect(editSummary(bank, 's_main', { ...summary, text: 'Older words.' }, { text: 'New words.', factIds: [] })).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(editSummary(bank, 's_main', { ...summary, factIds: [] }, { text: 'New words.', factIds: [] })).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(editHeadline(bank, 0, 'Old words', 'New')).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(removeHeadline(bank, 5, 'Design engineer')).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(ok(moveHeadline(bank, 1, 'Design engineer', 'up')).headlines).toEqual(['Design engineer', 'Frontend engineer']);
    expect(ok(moveHeadline(bank, 1, 'Design engineer', 'down')).headlines).toEqual(bank.headlines);
    expect(editEducation(bank, 0, { ...education, school: 'Elsewhere' }, education)).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(removeAward(bank, 0, { ...award, year: '1999' })).toMatchObject({ kind: 'invalid', code: 'not-found' });
  });

  it('checks education dates as a year or a month, and an end not before its start at the coarser of the two', () => {
    const bank = sampleBank();
    const add = (start: string, end: string) => addEducation(bank, { ...education, start, end });
    expect(add('2019', '2019-09').kind).toBe('ok');
    expect(add('2019-09', '2019').kind).toBe('ok');
    expect(add('2019-09', 'present').kind).toBe('ok');
    expect(add('', '').kind).toBe('ok');
    expect(add('2020-01', '2019')).toMatchObject({ code: 'end-before-start' });
    expect(add('2019-13', '')).toMatchObject({ code: 'not-a-month' });
    expect(add('present', '')).toMatchObject({ code: 'not-a-month' });
    expect(addEducation(bank, { ...education, school: ' ' })).toMatchObject({ code: 'empty' });
    // A file's odd dates must be put right before an edit saves; deleting the row still works.
    const odd = fileBank((json) => {
      json.education = [{ ...education, start: 'Fall 2015' }];
    });
    const shown = { ...education, start: 'Fall 2015' };
    expect(editEducation(odd, 0, shown, { ...shown, degree: 'MSc' })).toMatchObject({ code: 'not-a-month' });
    expect(ok(removeEducation(odd, 0, shown)).education).toEqual([]);
  });

  it('checks an award\'s year as four digits or empty', () => {
    const bank = sampleBank();
    expect(ok(addAward(bank, { text: ' Best  talk ', year: '' })).awards.at(-1)).toEqual({ text: 'Best talk', year: '' });
    expect(addAward(bank, { text: 'Best talk', year: '24' })).toMatchObject({ code: 'not-a-year' });
    expect(addAward(bank, { text: '', year: '2024' })).toMatchObject({ code: 'empty' });
  });
});

describe('the voice by hand (FR-10.7, FR-11.8, FRD D29)', () => {
  /** A bank whose voice a file wrote, with a field the app doesn't know inside it. */
  const voiceBank = (voice: Record<string, unknown> = {}) => {
    const json = JSON.parse(writeBank(sampleBank())) as Record<string, unknown>;
    json.voice = { avoid: [], maxChars: 0, samples: [], tone: 'dry', ...voice };
    const read = readBank(JSON.stringify(json));
    if (read.kind !== 'ok') throw new Error('unreadable');
    return read.bank;
  };
  const written = (bank: Bank) => (JSON.parse(writeBank(bank)) as { voice: Record<string, unknown> }).voice;

  it('adds and removes words to avoid by place, keeping the field a file added', () => {
    const bank = voiceBank();
    const one = ok(addAvoid(bank, '  spear   headed '));
    expect(one.voice.avoid).toEqual(['spear headed']);
    const two = ok(addAvoid(one, 'Passionate'));
    expect(written(two)).toEqual({ avoid: ['spear headed', 'Passionate'], maxChars: 0, samples: [], tone: 'dry' });
    expect(ok(removeAvoid(two, 0, 'spear headed')).voice.avoid).toEqual(['Passionate']);
    expect(written(ok(removeAvoid(two, 0, 'spear headed'))).tone).toBe('dry');
    expect(removeAvoid(two, 0, 'Passionate')).toMatchObject({ kind: 'invalid', code: 'not-found' });
    expect(removeAvoid(two, 7, 'Passionate')).toMatchObject({ kind: 'invalid', code: 'not-found' });
    // The bank passed in is never changed.
    expect(bank.voice.avoid).toEqual([]);
  });

  it('refuses an empty, long or repeated word, and a list at 100', () => {
    const bank = voiceBank({ avoid: ['Leveraged'] });
    expect(addAvoid(bank, '   ')).toMatchObject({ code: 'empty' });
    expect(addAvoid(bank, 'x'.repeat(61))).toMatchObject({ code: 'too-long' });
    expect(addAvoid(bank, 'x'.repeat(60)).kind).toBe('ok');
    expect(addAvoid(bank, ' leveraged ')).toMatchObject({ code: 'avoid-taken' });
    const full = voiceBank({ avoid: Array.from({ length: 100 }, (_, at) => `word ${at}`) });
    expect(addAvoid(full, 'one more')).toMatchObject({ code: 'too-many' });
  });

  it('shows a file\'s 101 words, a long one and a pair as held, and still removes them', () => {
    const many = Array.from({ length: 101 }, (_, at) => `word ${at}`);
    const bank = voiceBank({ avoid: [...many, 'y'.repeat(80), 'Led', 'Led'] });
    expect(bank.voice.avoid).toHaveLength(104);
    const fewer = ok(removeAvoid(bank, 101, 'y'.repeat(80)));
    expect(fewer.voice.avoid).toHaveLength(103);
    expect(ok(removeAvoid(fewer, 102, 'Led')).voice.avoid.slice(-1)).toEqual(['Led']);
  });

  it('gives the voice check each word with text once, in its first spelling (nit 2)', () => {
    expect(usableAvoid({ avoid: ['', '  ', 'Led', 'led', ' Drove  growth '] })).toEqual(['Led', 'Drove growth']);
    expect(usableAvoid({ avoid: [] })).toEqual([]);
  });

  it('sets the character limit over the value shown: 0 or a whole number from 40 to 600', () => {
    const bank = voiceBank();
    expect(written(ok(setCharLimit(bank, 0, 150)))).toMatchObject({ maxChars: 150, tone: 'dry' });
    expect(ok(setCharLimit(ok(setCharLimit(bank, 0, 150)), 150, 0)).voice.maxChars).toBe(0);
    expect(setCharLimit(bank, 0, 40).kind).toBe('ok');
    expect(setCharLimit(bank, 0, 600).kind).toBe('ok');
    for (const value of [39, 601, 150.5, -150, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(setCharLimit(bank, 0, value)).toMatchObject({ kind: 'invalid', code: 'char-limit' });
    }
    expect(setCharLimit(bank, 150, 200)).toMatchObject({ kind: 'invalid', code: 'not-found' });
    // A file's value the app would never save is still the one shown, so it can be changed.
    expect(ok(setCharLimit(voiceBank({ maxChars: 9.5 }), 9.5, 0)).voice.maxChars).toBe(0);
  });

  it('holds a line to one number, and says when a file\'s limit can\'t be used (nit 1)', () => {
    const limit = (maxChars: number) => charLimit({ maxChars });
    expect(limit(0)).toEqual({ chars: 200, kind: 'default' });
    expect(limit(150)).toEqual({ chars: 150, kind: 'set' });
    expect(limit(40)).toEqual({ chars: 40, kind: 'set' });
    expect(limit(600)).toEqual({ chars: 600, kind: 'set' });
    for (const odd of [-5, 9, 9.5, 5000]) expect(limit(odd)).toEqual({ chars: 200, kind: 'unusable' });
  });

  it('adds, edits and removes up to 3 sample lines by place', () => {
    const bank = voiceBank();
    const one = ok(addSample(bank, ' Built  the checkout. '));
    expect(one.voice.samples).toEqual(['Built the checkout.']);
    expect(addSample(one, 'built the CHECKOUT.')).toMatchObject({ code: 'sample-taken' });
    expect(addSample(one, '')).toMatchObject({ code: 'empty' });
    expect(addSample(one, 'z'.repeat(601))).toMatchObject({ code: 'too-long' });
    const three = ok(addSample(ok(addSample(one, 'Cut the build to 4 minutes.')), 'Shipped a map.'));
    expect(addSample(three, 'A fourth line.')).toMatchObject({ code: 'too-many' });
    const edited = ok(editSample(three, 1, 'Cut the build to 4 minutes.', 'Cut the build to 3 minutes.'));
    expect(edited.voice.samples).toEqual(['Built the checkout.', 'Cut the build to 3 minutes.', 'Shipped a map.']);
    expect(written(edited).tone).toBe('dry');
    expect(editSample(three, 1, 'Older words.', 'New')).toMatchObject({ code: 'not-found' });
    expect(editSample(three, 1, 'Cut the build to 4 minutes.', 'shipped a map.')).toMatchObject({ code: 'sample-taken' });
    expect(ok(removeSample(three, 0, 'Built the checkout.')).voice.samples).toEqual(['Cut the build to 4 minutes.', 'Shipped a map.']);
    expect(written(ok(removeSample(three, 0, 'Built the checkout.'))).tone).toBe('dry');
    expect(removeSample(three, 0, 'Shipped a map.')).toMatchObject({ code: 'not-found' });
  });

  it('edits and removes a file\'s 5 samples and a pair, never adds past 3; only new text is checked', () => {
    const bank = voiceBank({ samples: ['One.', 'One.', 'Three.', 'Four.', 'w'.repeat(700)] });
    expect(addSample(bank, 'Six.')).toMatchObject({ code: 'too-many' });
    expect(ok(editSample(bank, 1, 'One.', 'one.')).voice.samples.slice(0, 2)).toEqual(['One.', 'one.']);
    expect(ok(editSample(bank, 1, 'One.', 'Two.')).voice.samples.slice(0, 2)).toEqual(['One.', 'Two.']);
    expect(ok(removeSample(bank, 4, 'w'.repeat(700))).voice.samples).toHaveLength(4);
  });

  it('round-trips every edit through bank.json, with the unknown field kept', () => {
    let bank = voiceBank();
    bank = ok(addAvoid(bank, 'Synergy'));
    bank = ok(setCharLimit(bank, 0, 180));
    bank = ok(addSample(bank, 'Wrote the parser.'));
    const read = readBank(writeBank(bank));
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.bank.voice).toEqual(bank.voice);
    expect(written(read.bank)).toEqual({ avoid: ['Synergy'], maxChars: 180, samples: ['Wrote the parser.'], tone: 'dry' });
  });

  it('builds a voice on an empty bank as a person edit would', () => {
    const next = ok(addAvoid(emptyBank(), 'Rockstar'));
    expect(next.voice).toEqual({ avoid: ['Rockstar'], maxChars: 0, samples: [] });
    expect(next.roles).toEqual([]);
  });
});
