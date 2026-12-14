import { describe, expect, it } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import { BANK_VERSION, bankProblems, emptyBank, holdsNumber, idHash, readBank, sameBank, writeBank, type Bank } from './bank';
import { renameSkill, setSkillGroup, type EditResult } from './bank-edit';

describe('bank.json (FRD §11.6)', () => {
  it('loads what it writes, to an equal bank and the same bytes (AC-16.4)', () => {
    const text = writeBank(sampleBank());
    const read = readBank(text);
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.bank).toEqual(sampleBank());
    expect(read.unknown).toEqual([]);
    expect(writeBank(read.bank)).toBe(text);
  });

  it('writes fields in the order of §11.6, whatever order they came in', () => {
    const shuffled = JSON.parse(writeBank(sampleBank())) as Record<string, unknown>;
    const reversed = Object.fromEntries(Object.entries(shuffled).reverse());
    const read = readBank(JSON.stringify(reversed));
    expect(read.kind === 'ok' && writeBank(read.bank)).toBe(writeBank(sampleBank()));
    expect(Object.keys(JSON.parse(writeBank(sampleBank())) as object)).toEqual([
      'version', 'person', 'headlines', 'summaries', 'roles', 'projects', 'facts', 'skills', 'education', 'awards', 'voice',
    ]);
  });

  it('an empty bank round-trips too', () => {
    const read = readBank(writeBank(emptyBank()));
    expect(read).toEqual({ kind: 'ok', bank: emptyBank(), unknown: [] });
  });

  it('refuses a bank from a newer app, and never reads it in part (§11.4)', () => {
    const newer = { ...JSON.parse(writeBank(sampleBank())), version: BANK_VERSION + 1, someNewField: true };
    expect(readBank(JSON.stringify(newer))).toEqual({ kind: 'newer', version: BANK_VERSION + 1 });
  });

  it('keeps a field it does not know, lists it, and writes it back', () => {
    const value = JSON.parse(writeBank(sampleBank()));
    value.pronouns = 'they/them';
    value.facts[0].reviewedOn = '2026-11-30';
    value.person.links[0].kind = 'code';
    const read = readBank(JSON.stringify(value));
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.unknown.sort()).toEqual(['bank.facts[0].reviewedOn', 'bank.person.links[0].kind', 'bank.pronouns']);
    const again = JSON.parse(writeBank(read.bank));
    expect(again.pronouns).toBe('they/them');
    expect(again.facts[0].reviewedOn).toBe('2026-11-30');
    expect(again.person.links[0].kind).toBe('code');
    expect(Object.keys(again).at(-1)).toBe('pronouns');
  });

  it('names every field that is wrong or missing', () => {
    const value = JSON.parse(writeBank(sampleBank()));
    delete value.facts[0].from;
    value.roles[0].start = 'Sep 2024';
    value.roles[1].kind = 'boss';
    value.skills[0].group = 'magic';
    value.person.yearsOfExperience = 'six';
    const read = readBank(JSON.stringify(value));
    expect(read.kind).toBe('invalid');
    if (read.kind !== 'invalid') return;
    expect(read.problems).toEqual([
      'bank.person.yearsOfExperience: must be a number',
      'bank.roles[0].start: must be a month, YYYY-MM',
      'bank.roles[1].kind: must be one of employee, contract, client, own',
      'bank.facts[0].from: is missing',
      'bank.skills[0].group: must be one of language, framework, tool, platform, practice',
    ]);
  });

  it('refuses text that is not a bank', () => {
    expect(readBank('not json')).toEqual({ kind: 'invalid', problems: ['bank: is not JSON'] });
    expect(readBank('[]')).toEqual({ kind: 'invalid', problems: ['bank: must be an object'] });
    expect(readBank('{"version":"1"}')).toEqual({ kind: 'invalid', problems: ['bank.version: must be a whole number from 1'] });
  });

  it('checks how the parts fit together', () => {
    const bank = sampleBank();
    bank.facts.push({ ...bank.facts[0]!, id: 'f_acme-checkout', parent: 'r_nowhere', numbers: ['99'] });
    bank.skills[2]!.factIds = ['f_gone'];
    bank.skills[2]!.aliases = ['react.js'];
    expect(bankProblems(bank)).toEqual([
      'bank.facts[2].id: "f_acme-checkout" is also used by bank.facts[0]',
      'bank.facts[2].parent: "r_nowhere" is not a role or a project',
      'bank.facts[2].numbers[0]: "99" is not in the fact\'s text',
      'bank.skills[2].factIds[0]: "f_gone" is not a fact',
      'bank.skills[2]: "react.js" is also a name of bank.skills[0]',
    ]);
    expect(readBank(JSON.stringify(bank)).kind).toBe('invalid');
  });

  it('keeps a skill with no fact: "listed, no proof" (FR-11.3)', () => {
    expect(bankProblems(sampleBank())).toEqual([]);
    expect(sampleBank().skills.find((skill) => skill.name === 'Figma')?.factIds).toEqual([]);
  });
});

describe('what the bank keeps exactly', () => {
  it('keeps and writes back a field named like one of Object’s own', () => {
    const value = JSON.parse(writeBank(sampleBank()));
    const text = JSON.stringify(value).replace(/\}$/, ',"constructor":1,"toString":"x","__proto__":{"a":1},"extra":true}');
    const read = readBank(text);
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.unknown).toEqual(['bank.constructor', 'bank.toString', 'bank.__proto__', 'bank.extra']);
    const written = JSON.parse(writeBank(read.bank)) as Record<string, unknown>;
    expect(Object.keys(written).slice(-4)).toEqual(['constructor', 'toString', '__proto__', 'extra']);
    expect(Object.getOwnPropertyDescriptor(written, '__proto__')?.value).toEqual({ a: 1 });
  });

  it('matches a fact’s number only as a whole number', () => {
    expect(holdsNumber('Shipped 212 things', '12')).toBe(false);
    expect(holdsNumber('Cut it to 12.5 s', '12')).toBe(false);
    expect(holdsNumber('Grew to 1,200 users', '200')).toBe(false);
    expect(holdsNumber('Shipped 12 things.', '12')).toBe(true);
    expect(holdsNumber('Fell by 18%', '18')).toBe(true);
    expect(holdsNumber('Cut load to 1.8 MB', '1.8')).toBe(true);
    expect(holdsNumber('Grew to 1,200 users', '1,200')).toBe(true);
    expect(holdsNumber('Anything', '')).toBe(false);
    const bank = sampleBank();
    bank.facts[0]!.numbers = ['8', ''];
    expect(bankProblems(bank)).toEqual([
      `bank.facts[0].numbers[0]: "8" is not in the fact's text`,
      `bank.facts[0].numbers[1]: "" is not in the fact's text`,
    ]);
  });
});

describe('an edit that changed nothing (sameBank)', () => {
  const edited = (result: EditResult): Bank => {
    if (result.kind !== 'ok') throw new Error(`not ok: ${result.kind}`);
    return result.bank;
  };

  it('is the same bank after a rename to the same name, or a pick of the group a skill has', () => {
    const bank = sampleBank();
    expect(sameBank(bank, edited(renameSkill(bank, 'React', 'React')))).toBe(true);
    const regrouped = edited(setSkillGroup(bank, 'Figma', 'tool'));
    expect(regrouped).not.toBe(bank);
    expect(sameBank(bank, regrouped)).toBe(true);
  });

  it('is the same bank for an equal copy built apart', () => {
    expect(sameBank(sampleBank(), sampleBank())).toBe(true);
  });

  it('is another bank after a real rename or another group', () => {
    const bank = sampleBank();
    expect(sameBank(bank, edited(renameSkill(bank, 'React', 'React Native')))).toBe(false);
    expect(sameBank(bank, edited(setSkillGroup(bank, 'Figma', 'language')))).toBe(false);
  });

  it('is another bank when only a field it does not know changed', () => {
    const bank = sampleBank();
    const one = { ...bank, extra: 'one' } as unknown as Bank;
    const two = { ...bank, extra: 'two' } as unknown as Bank;
    expect(sameBank(one, two)).toBe(false);
    expect(sameBank(one, { ...one })).toBe(true);
  });

  it('is another bank when only a retired id hash was added', () => {
    const bank = sampleBank();
    expect(sameBank(bank, { ...bank, retiredIdHashes: [idHash('f_gone')] })).toBe(false);
  });
});

describe('addresses in a bank (every one a web address)', () => {
  it('refuses a javascript:, data: or other non-web address, and names each field', () => {
    const bank = sampleBank();
    bank.facts[1]!.proof = 'javascript:alert(document.domain)';
    bank.projects[0]!.link = 'javascript:alert(1)';
    bank.projects[0]!.source = 'ftp://code.example/tide';
    bank.person.links[0]!.url = 'data:text/html,<b>hi</b>';
    bank.roles[1]!.link = 'mailto:ada@okoro.example';
    const read = readBank(writeBank(bank));
    expect(read.kind).toBe('invalid');
    expect(read.kind === 'invalid' && read.problems).toEqual([
      'bank.person.links[0].url: must be an http or https address',
      'bank.roles[1].link: must be an http or https address',
      'bank.projects[0].link: must be an http or https address',
      'bank.projects[0].source: must be an http or https address',
      'bank.facts[1].proof: must be an http or https address',
    ]);
  });

  it('takes http and https addresses as they are written', () => {
    const bank = sampleBank();
    bank.facts[1]!.proof = 'http://code.example/ada-okoro/tide-chart';
    expect(readBank(writeBank(bank)).kind).toBe('ok');
  });
});
