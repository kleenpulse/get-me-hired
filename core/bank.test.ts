import { describe, expect, it } from 'vitest';
import { BANK_VERSION, bankProblems, emptyBank, readBank, writeBank, type Bank } from './bank';

// An invented person and invented companies.
function sampleBank(): Bank {
  return {
    version: 1,
    person: {
      name: 'Ada Okoro',
      email: 'ada@okoro.example',
      phone: '+254 700 000 000',
      place: 'Kenya',
      timeZone: 'UTC+3',
      overlap: 'EU hours and US mornings',
      workStatus: 'Open to remote roles',
      yearsOfExperience: 6,
      links: [{ label: 'GitHub', url: 'https://github.com/ada-okoro-example', show: 'github.com/ada-okoro-example' }],
    },
    headlines: ['Frontend engineer'],
    summaries: [{ id: 's_main', text: 'Frontend engineer who ships checkout flows.', factIds: ['f_acme-checkout'] }],
    roles: [
      { id: 'r_acme', employer: 'Acme', title: 'Frontend engineer', start: '2024-09', end: '2025-03', kind: 'employee', stack: ['TypeScript'] },
      { id: 'r_own', employer: 'Self', title: 'Freelance developer', start: '2025-04', end: 'present', kind: 'own', stack: [], link: 'https://ada-okoro.example' },
    ],
    projects: [{ id: 'p_tide-chart', name: 'Tide Chart', tagline: 'Tide tables for small harbours', link: 'https://tide-chart.example', date: '2025-06', stack: ['React'] }],
    facts: [
      {
        id: 'f_acme-checkout',
        parent: 'r_acme',
        text: 'Rebuilt the checkout in Next.js, and failed payments fell by 18%.',
        skills: ['Next.js'],
        numbers: ['18'],
        from: { kind: 'portfolio', ref: 'write-ups/acme-checkout.md' },
        flags: {},
        order: 0,
      },
      {
        id: 'f_tide-components',
        parent: 'p_tide-chart',
        text: 'Built a chart library of 42 components.',
        skills: ['React'],
        numbers: ['42'],
        from: { kind: 'self', ref: 'typed in the app' },
        proof: 'https://github.com/ada-okoro-example/tide-chart',
        flags: { alwaysShow: true },
        order: 0,
      },
    ],
    skills: [
      { name: 'React', aliases: ['React.js', 'ReactJS'], group: 'framework', factIds: ['f_tide-components'] },
      { name: 'Next.js', aliases: [], group: 'framework', factIds: ['f_acme-checkout'] },
      { name: 'Figma', aliases: [], group: 'tool', factIds: [] },
    ],
    education: [{ school: 'Lakeside University', field: 'Computer science', degree: 'BSc', start: '2015', end: '2019' }],
    awards: [{ text: 'Hack week first prize', year: '2021' }],
    voice: { avoid: ['spearheaded', 'leveraged'], maxChars: 180, samples: ['I build the parts of a product people touch.'] },
  };
}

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
