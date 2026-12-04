import { describe, expect, it } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import type { Bank } from './bank';
import { CV_SECTIONS, CV_VERSION, MAX_CV_ITEMS, MAX_CV_TEXT, cvProblems, lineWords, readCv, rolesNewestFirst, summaryWords, writeCv, type CvLine, type CvVersion } from './cv';

// The fixture's invented person. Roles, newest first: r_own (2025-04 to present), r_acme (2024-09 to 2025-03).
// Facts: f_acme-checkout under r_acme, f_tide-components under the project p_tide-chart.
const version = (): CvVersion => ({
  revision: 1,
  bankVersionAt: '2026-12-03T10:00:00.000Z',
  template: 'plain',
  pageBudget: 1,
  touch: 'choose-order',
  headline: 'Frontend engineer',
  summary: { from: 's_main', text: '' },
  sections: ['summary', 'experience', 'projects', 'skills', 'education', 'awards'],
  roles: [
    { id: 'r_own', mode: 'line', facts: [] },
    { id: 'r_acme', mode: 'full', facts: [{ factIds: ['f_acme-checkout'], backs: ['q_1'] }] },
  ],
  projects: [{ id: 'p_tide-chart', facts: [{ factIds: ['f_tide-components'], backs: [] }] }],
  skills: [
    { name: 'React', shownAs: 'React.js' },
    { name: 'Next.js', shownAs: 'Next.js' },
  ],
  waivers: [{ check: 'length', reason: 'Two pages asked for', at: '2026-12-03T10:05:00.000Z' }],
});

/** The version as a file's parsed JSON, for a test to break one field of. */
const file = (change: (value: Record<string, any>) => void): string => {
  const value = JSON.parse(writeCv(version())) as Record<string, any>;
  change(value);
  return JSON.stringify(value);
};

const problemsOf = (text: string): string[] => {
  const read = readCv(text);
  if (read.kind !== 'invalid') throw new Error(`read as ${read.kind}`);
  return read.problems;
};

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
};

/** A second fact under r_acme, a fact marked "not for CVs", and a role with r_acme's own months, after it in the bank. */
const widerBank = (): Bank => {
  const bank = sampleBank();
  bank.roles.push({ id: 'r_tie', employer: 'Tide Works', title: 'Contract developer', start: '2024-09', end: '2025-03', kind: 'contract', stack: [] });
  bank.facts.push(
    { id: 'f_acme-forms', parent: 'r_acme', text: 'Rewrote 12 forms in React.', skills: ['React'], numbers: ['12'], from: { kind: 'self', ref: 'typed in the app' }, flags: {}, order: 1 },
    { id: 'f_acme-private', parent: 'r_acme', text: 'Ran the on-call rota.', skills: [], numbers: [], from: { kind: 'self', ref: 'typed in the app' }, flags: { notForCv: true }, order: 2 },
  );
  return bank;
};

describe('writeCv and readCv', () => {
  it('round-trips a version, and writes the same bytes each time (FR-14.1)', () => {
    const text = writeCv(version());
    expect(writeCv(version())).toBe(text);
    const read = readCv(text);
    expect(read).toEqual({ kind: 'ok', cv: version(), unknown: [] });
    if (read.kind === 'ok') expect(writeCv(read.cv)).toBe(text);
  });

  it('writes the version first, then the fields in the order of §11.8, with one newline at the end', () => {
    const text = writeCv(version());
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.endsWith('\n\n')).toBe(false);
    const value = JSON.parse(text) as Record<string, any>;
    expect(value.version).toBe(CV_VERSION);
    expect(Object.keys(value)).toEqual(['version', 'revision', 'bankVersionAt', 'template', 'pageBudget', 'touch', 'headline', 'summary', 'sections', 'roles', 'projects', 'skills', 'waivers']);
    expect(Object.keys(value.roles[1])).toEqual(['id', 'mode', 'facts']);
    // A line with no text and no mark writes neither field.
    expect(Object.keys(value.roles[1].facts[0])).toEqual(['factIds', 'backs']);
  });

  it('writes the fields in order whatever order the version holds them in, at every level', () => {
    const cv = version();
    cv.roles[1]!.facts.push({ factIds: [], text: 'Mentored two interns.', writtenByUser: true, backs: [] });
    /** The same value with every object's fields in the opposite order. Lists keep their order. */
    const backwards = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(backwards);
      if (typeof value !== 'object' || value === null) return value;
      return Object.fromEntries(
        Object.entries(value)
          .reverse()
          .map(([key, inner]) => [key, backwards(inner)]),
      );
    };
    const shuffled = backwards(cv) as CvVersion;
    expect(Object.keys(shuffled)[0]).toBe('waivers');
    expect(Object.keys(shuffled.roles[1]!.facts[1]!)).toEqual(['backs', 'writtenByUser', 'text', 'factIds']);
    expect(writeCv(shuffled)).toBe(writeCv(cv));
  });

  it('keeps a field it does not know at every level, lists it, and writes a hand-made file back byte for byte', () => {
    const handMade = `{
  "version": 1,
  "revision": 2,
  "bankVersionAt": "2026-12-03T10:00:00.000Z",
  "template": "plain",
  "pageBudget": 2,
  "touch": "reword",
  "headline": "Frontend engineer",
  "summary": {
    "from": "written",
    "text": "I build the parts of a product people touch.",
    "tone": "plain"
  },
  "sections": [
    "experience",
    "skills"
  ],
  "roles": [
    {
      "id": "r_acme",
      "mode": "full",
      "facts": [
        {
          "factIds": [
            "f_acme-checkout"
          ],
          "text": "Rebuilt the checkout, and failed payments fell by 18%.",
          "backs": [],
          "acceptedAt": "2026-12-03"
        },
        {
          "factIds": [],
          "text": "Mentored two interns.",
          "writtenByUser": true,
          "backs": []
        }
      ],
      "collapsed": false
    }
  ],
  "projects": [
    {
      "id": "p_tide-chart",
      "facts": [
        {
          "factIds": [
            "f_tide-components"
          ],
          "backs": [
            "q_1"
          ],
          "pinned": true
        }
      ],
      "note": {
        "by": "hand"
      }
    }
  ],
  "skills": [
    {
      "name": "React",
      "shownAs": "React.js",
      "level": 3
    }
  ],
  "waivers": [
    {
      "check": "length",
      "reason": "Two pages asked for",
      "at": "2026-12-03T10:05:00.000Z",
      "by": "me"
    }
  ],
  "pageSize": "A4"
}
`;
    const read = readCv(handMade);
    if (read.kind !== 'ok') throw new Error(JSON.stringify(read));
    expect(read.unknown).toEqual([
      'cv.pageSize',
      'cv.summary.tone',
      'cv.roles[0].collapsed',
      'cv.roles[0].facts[0].acceptedAt',
      'cv.projects[0].note',
      'cv.projects[0].facts[0].pinned',
      'cv.skills[0].level',
      'cv.waivers[0].by',
    ]);
    expect(writeCv(read.cv)).toBe(handMade);
  });

  it('keeps a field named like one of Object\'s own, and changes no prototype', () => {
    // An own field named "__proto__", as JSON.parse makes of a file that holds one.
    const own = (target: object) => Object.defineProperty(target, '__proto__', { value: { polluted: true }, enumerable: true, writable: true, configurable: true });
    const text = file((value) => {
      own(value);
      Object.assign(value, { constructor: 'x' });
      own(value.roles[1].facts[0]);
    });
    expect(text.match(/"__proto__"/g)).toHaveLength(2);
    const read = readCv(text);
    if (read.kind !== 'ok') throw new Error(JSON.stringify(read));
    expect(read.unknown).toEqual(['cv.__proto__', 'cv.constructor', 'cv.roles[1].facts[0].__proto__']);
    const written = writeCv(read.cv);
    expect(written.match(/"__proto__"/g)).toHaveLength(2);
    expect(written).toContain('"constructor": "x"');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const again = readCv(written);
    expect(again.kind === 'ok' && writeCv(again.cv)).toBe(written);
  });

  it('refuses a newer version with its number, whatever else the file holds (§11.4)', () => {
    expect(readCv('{"version": 2}')).toEqual({ kind: 'newer', version: 2 });
    expect(readCv(file((value) => void (value.version = 7)))).toEqual({ kind: 'newer', version: 7 });
  });

  it('refuses what is not a cv.json at all', () => {
    expect(problemsOf('not json')).toEqual(['cv: is not JSON']);
    for (const text of ['[]', 'null', '5', '"cv"']) expect(problemsOf(text)).toEqual(['cv: must be an object']);
    for (const bad of [0, 1.5, -1, '1', null]) expect(problemsOf(file((value) => void (value.version = bad)))).toEqual(['cv.version: must be a whole number from 1']);
    expect(problemsOf(file((value) => void delete value.version))).toEqual(['cv.version: must be a whole number from 1']);
  });

  const line = (value: Record<string, any>) => value.roles[1].facts[0] as Record<string, any>;
  const projectLine = (value: Record<string, any>) => value.projects[0].facts[0] as Record<string, any>;
  it.each<[string, (value: Record<string, any>) => void, string]>([
    ['a revision of 0', (v) => void (v.revision = 0), 'cv.revision: must be a whole number from 1'],
    ['a revision that is not whole', (v) => void (v.revision = 1.5), 'cv.revision: must be a whole number from 1'],
    ['a revision in text', (v) => void (v.revision = '1'), 'cv.revision: must be a whole number from 1'],
    ['no revision', (v) => void delete v.revision, 'cv.revision: must be a whole number from 1'],
    ['a bank time that is no time', (v) => void (v.bankVersionAt = 'yesterday-ish'), 'cv.bankVersionAt: must be a time'],
    ['an empty bank time', (v) => void (v.bankVersionAt = ''), 'cv.bankVersionAt: must be a time'],
    ['a bank time that is a number', (v) => void (v.bankVersionAt = 5), 'cv.bankVersionAt: must be text'],
    ['an empty template', (v) => void (v.template = ''), 'cv.template: must be one line, not empty'],
    ['a template of spaces', (v) => void (v.template = '  '), 'cv.template: must be one line, not empty'],
    ['a template of two lines', (v) => void (v.template = 'plain\nwide'), 'cv.template: must be one line, not empty'],
    ['a template that is a number', (v) => void (v.template = 7), 'cv.template: must be text'],
    ['a page budget of 3', (v) => void (v.pageBudget = 3), 'cv.pageBudget: must be 1 or 2'],
    ['a page budget in text', (v) => void (v.pageBudget = '1'), 'cv.pageBudget: must be 1 or 2'],
    ['a touch level it does not know', (v) => void (v.touch = 'rewrite'), 'cv.touch: must be one of choose-order, reword'],
    ['a headline that is a number', (v) => void (v.headline = 5), 'cv.headline: must be text'],
    ['no headline', (v) => void delete v.headline, 'cv.headline: must be text'],
    ['a summary that is text', (v) => void (v.summary = 's_main'), 'cv.summary: must be an object'],
    ['a summary from a number', (v) => void (v.summary.from = 5), 'cv.summary.from: must be text'],
    ['a summary with no text', (v) => void delete v.summary.text, 'cv.summary.text: must be text'],
    ['sections that are no list', (v) => void (v.sections = 'summary'), 'cv.sections: must be a list'],
    ['a section it does not know', (v) => void (v.sections = ['summary', 'hobbies']), `cv.sections[1]: must be one of ${CV_SECTIONS.join(', ')}`],
    ['a section listed twice', (v) => void (v.sections = ['skills', 'summary', 'skills']), 'cv.sections[2]: "skills" is listed twice'],
    ['roles that are no list', (v) => void (v.roles = {}), 'cv.roles: must be a list'],
    ['a role that is text', (v) => void (v.roles[0] = 'r_own'), 'cv.roles[0]: must be an object'],
    ['a role with no id', (v) => void delete v.roles[0].id, 'cv.roles[0].id: must be text'],
    ['a role mode it does not know', (v) => void (v.roles[0].mode = 'half'), 'cv.roles[0].mode: must be one of full, line'],
    ['a role whose facts are no list', (v) => void (v.roles[0].facts = null), 'cv.roles[0].facts: must be a list'],
    ['a line that is text', (v) => void (v.roles[1].facts[0] = 'f_acme-checkout'), 'cv.roles[1].facts[0]: must be an object'],
    ['fact ids that are no list', (v) => void (line(v).factIds = 'f_acme-checkout'), 'cv.roles[1].facts[0].factIds: must be a list'],
    ['a fact id that is a number', (v) => void (line(v).factIds = ['f_acme-checkout', 5]), 'cv.roles[1].facts[0].factIds[1]: must be text'],
    ['a line text that is a number', (v) => void (line(v).text = 5), 'cv.roles[1].facts[0].text: must be text'],
    ['a line text of null', (v) => void (line(v).text = null), 'cv.roles[1].facts[0].text: must be text'],
    ['a written-by mark in text', (v) => void (line(v).writtenByUser = 'yes'), 'cv.roles[1].facts[0].writtenByUser: must be true or false'],
    ['a line with no backs', (v) => void delete line(v).backs, 'cv.roles[1].facts[0].backs: must be a list'],
    ['a backs entry that is a number', (v) => void (line(v).backs = [5]), 'cv.roles[1].facts[0].backs[0]: must be text'],
    ['projects that are no list', (v) => void delete v.projects, 'cv.projects: must be a list'],
    ['a project that is a list', (v) => void (v.projects[0] = []), 'cv.projects[0]: must be an object'],
    ['a project id that is a number', (v) => void (v.projects[0].id = 5), 'cv.projects[0].id: must be text'],
    ['a project whose facts are no list', (v) => void (v.projects[0].facts = 'none'), 'cv.projects[0].facts: must be a list'],
    ['a project line with no fact ids', (v) => void delete projectLine(v).factIds, 'cv.projects[0].facts[0].factIds: must be a list'],
    ['skills that are no list', (v) => void (v.skills = 'React'), 'cv.skills: must be a list'],
    ['a skill that is text', (v) => void (v.skills[0] = 'React'), 'cv.skills[0]: must be an object'],
    ['a skill name that is a number', (v) => void (v.skills[0].name = 5), 'cv.skills[0].name: must be text'],
    ['a skill with no shown name', (v) => void delete v.skills[0].shownAs, 'cv.skills[0].shownAs: must be text'],
    ['waivers that are no list', (v) => void delete v.waivers, 'cv.waivers: must be a list'],
    ['a waiver that is text', (v) => void (v.waivers[0] = 'length'), 'cv.waivers[0]: must be an object'],
    ['a waiver check that is a number', (v) => void (v.waivers[0].check = 5), 'cv.waivers[0].check: must be text'],
    ['a waiver with no reason', (v) => void delete v.waivers[0].reason, 'cv.waivers[0].reason: must be text'],
    ['a waiver time that is a number', (v) => void (v.waivers[0].at = 5), 'cv.waivers[0].at: must be text'],
  ])('refuses %s, naming the field', (_name, change, problem) => {
    expect(problemsOf(file(change))).toEqual([problem]);
  });

  it('names every problem in one read', () => {
    expect(
      problemsOf(
        file((value) => {
          value.revision = 0;
          value.touch = 'rewrite';
          value.skills[1].name = 5;
        }),
      ),
    ).toEqual(['cv.revision: must be a whole number from 1', 'cv.touch: must be one of choose-order, reword', 'cv.skills[1].name: must be text']);
  });

  it('accepts a written-by mark of false, and a text beside it', () => {
    const read = readCv(file((value) => Object.assign(value.roles[1].facts[0], { text: 'Rebuilt the checkout.', writtenByUser: false })));
    expect(read.kind).toBe('ok');
  });

  it('refuses a text past the cap, and reads one at the cap', () => {
    const long = 'x'.repeat(MAX_CV_TEXT + 1);
    expect(problemsOf(file((value) => void (value.headline = long)))).toEqual([`cv.headline: is longer than ${MAX_CV_TEXT} characters`]);
    expect(problemsOf(file((value) => void (value.roles[1].facts[0].factIds = [long])))).toEqual([`cv.roles[1].facts[0].factIds[0]: is longer than ${MAX_CV_TEXT} characters`]);
    expect(readCv(file((value) => void (value.headline = 'x'.repeat(MAX_CV_TEXT)))).kind).toBe('ok');
  });

  // 501 items, each one wrong for its list and holding a text past the cap: a list over the cap gives the one
  // problem and none for its items, so none of them was looked at.
  const tooMany = () => Array.from({ length: MAX_CV_ITEMS + 1 }, () => ({ wrong: 'x'.repeat(MAX_CV_TEXT + 1) }));
  it.each<[string, (value: Record<string, any>) => void]>([
    ['cv.sections', (v) => void (v.sections = tooMany())],
    ['cv.roles', (v) => void (v.roles = tooMany())],
    ['cv.roles[1].facts', (v) => void (v.roles[1].facts = tooMany())],
    ['cv.roles[1].facts[0].factIds', (v) => void (v.roles[1].facts[0].factIds = tooMany())],
    ['cv.roles[1].facts[0].backs', (v) => void (v.roles[1].facts[0].backs = tooMany())],
    ['cv.projects', (v) => void (v.projects = tooMany())],
    ['cv.projects[0].facts', (v) => void (v.projects[0].facts = tooMany())],
    ['cv.skills', (v) => void (v.skills = tooMany())],
    ['cv.waivers', (v) => void (v.waivers = tooMany())],
  ])('refuses %s over the cap before reading any item of it', (path, change) => {
    expect(problemsOf(file(change))).toEqual([`${path}: holds more than ${MAX_CV_ITEMS}`]);
  });

  it('reads a list at the cap', () => {
    const read = readCv(file((value) => void (value.roles[1].facts[0].backs = Array.from({ length: MAX_CV_ITEMS }, (_, at) => `q_${at}`))));
    expect(read.kind).toBe('ok');
  });

  it('never writes a file it would refuse: seeded versions round-trip to equal versions and equal bytes', () => {
    // mulberry32: the same versions on every run.
    let seed = 20261203;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const upTo = (n: number) => Math.floor(random() * (n + 1));
    const pick = <T>(items: readonly T[]): T => items[upTo(items.length - 1)] as T;
    const words = ['Acme', 'checkout', '18%', 'React.js', 'C++', '"quoted"', 'naïve', '日本語', 'line\nbreak', 'tab\there', '\\', '</script>', '', ' '];
    const text = () => Array.from({ length: upTo(4) }, () => pick(words)).join(' ');
    const list = <T>(most: number, make: () => T): T[] => Array.from({ length: upTo(most) }, make);
    const aLine = (): CvLine => ({
      factIds: list(3, text),
      ...(random() < 0.4 ? { text: text() } : {}),
      ...(random() < 0.3 ? { writtenByUser: random() < 0.5 } : {}),
      backs: list(3, text),
    });
    for (let run = 0; run < 300; run += 1) {
      const sections = CV_SECTIONS.filter(() => random() < 0.6);
      const cv: CvVersion = {
        revision: 1 + upTo(5),
        bankVersionAt: pick(['2026-12-03T10:00:00.000Z', '2026-12-03', '2026-01-01T00:00:00+01:00']),
        template: pick(['plain', 'Two words', 'x']),
        pageBudget: pick([1, 2] as const),
        touch: pick(['choose-order', 'reword'] as const),
        headline: text(),
        summary: { from: pick(['written', 's_main', text()]), text: text() },
        sections: random() < 0.5 ? sections : [...sections].reverse(),
        roles: list(4, () => ({ id: text(), mode: pick(['full', 'line'] as const), facts: list(4, aLine) })),
        projects: list(3, () => ({ id: text(), facts: list(3, aLine) })),
        skills: list(5, () => ({ name: text(), shownAs: text() })),
        waivers: list(2, () => ({ check: text(), reason: text(), at: text() })),
      };
      const written = writeCv(cv);
      const read = readCv(written);
      expect(read).toEqual({ kind: 'ok', cv, unknown: [] });
      if (read.kind === 'ok') expect(writeCv(read.cv)).toBe(written);
    }
  });
});

describe('rolesNewestFirst', () => {
  it('puts a role still held first, then by end month, then by start month', () => {
    const bank = sampleBank();
    bank.roles = [
      { ...bank.roles[0]!, id: 'r_old', start: '2019-01', end: '2021-06' },
      { ...bank.roles[0]!, id: 'r_long', start: '2018-01', end: '2024-02' },
      { ...bank.roles[0]!, id: 'r_now', start: '2025-04', end: 'present' },
      { ...bank.roles[0]!, id: 'r_short', start: '2023-01', end: '2024-02' },
      { ...bank.roles[0]!, id: 'r_also-now', start: '2022-01', end: 'present' },
    ];
    expect(rolesNewestFirst(bank).map((role) => role.id)).toEqual(['r_now', 'r_also-now', 'r_short', 'r_long', 'r_old']);
  });

  it('keeps two roles with the same months in the bank\'s own order, and leaves the bank as it was', () => {
    const bank = deepFreeze(widerBank());
    expect(rolesNewestFirst(bank).map((role) => role.id)).toEqual(['r_own', 'r_acme', 'r_tie']);
    const swapped = { roles: [bank.roles[2]!, bank.roles[1]!, bank.roles[0]!] };
    expect(rolesNewestFirst(swapped).map((role) => role.id)).toEqual(['r_own', 'r_tie', 'r_acme']);
    expect(swapped.roles.map((role) => role.id)).toEqual(['r_tie', 'r_own', 'r_acme']);
  });
});

describe('cvProblems', () => {
  const problems = (change: (cv: CvVersion) => void, bank: Bank = widerBank()) => {
    const cv = version();
    change(cv);
    return cvProblems(cv, bank);
  };
  const acmeLines = (cv: CvVersion) => cv.roles[1]!.facts;

  it('finds nothing wrong with a version that fits its bank', () => {
    expect(cvProblems(version(), sampleBank())).toEqual([]);
    expect(cvProblems(version(), widerBank())).toEqual([]);
  });

  it('changes neither the version nor the bank, also when it finds problems', () => {
    const bank = deepFreeze(widerBank());
    const good = deepFreeze(version());
    expect(cvProblems(good, bank)).toEqual([]);
    const bad = version();
    bad.headline = 'Astronaut';
    bad.summary = { from: 's_gone', text: 'copy' };
    bad.roles.reverse();
    bad.roles[0]!.facts.push({ factIds: ['f_tide-components', 'f_missing'], backs: [] });
    bad.skills.push({ name: 'React', shownAs: 'Reactive' });
    const before = JSON.stringify(bad);
    expect(cvProblems(deepFreeze(bad), bank).length).toBeGreaterThan(5);
    expect(JSON.stringify(bad)).toBe(before);
    expect(bank).toEqual(widerBank());
  });

  describe('the headline (FR-14.4)', () => {
    it('must be one of the bank\'s, spelled as the bank spells it', () => {
      expect(problems((cv) => void (cv.headline = 'Backend engineer'))).toEqual(['cv.headline: "Backend engineer" is not one of the bank\'s headlines']);
      expect(problems((cv) => void (cv.headline = 'frontend engineer'))).toEqual(['cv.headline: "frontend engineer" is not one of the bank\'s headlines']);
    });

    it('may be empty: no headline', () => {
      expect(problems((cv) => void (cv.headline = ''))).toEqual([]);
    });
  });

  describe('the summary', () => {
    it('must name a summary the bank holds', () => {
      expect(problems((cv) => void (cv.summary = { from: 's_gone', text: '' }))).toEqual(['cv.summary.from: "s_gone" is not a summary in the bank']);
    });

    it('must name one the bank may put on a CV (usableSummaries)', () => {
      const bank = widerBank();
      bank.summaries[0]!.text = 'Frontend engineer who shipped 40 checkout flows.';
      expect(problems(() => {}, bank)).toEqual(['cv.summary.from: "s_main" can\'t be used on a CV as it stands in the bank']);
    });

    it('holds no copy of a named summary\'s words (AC-14.1)', () => {
      expect(problems((cv) => void (cv.summary = { from: 's_main', text: 'Frontend engineer who ships checkout flows.' }))).toEqual([
        'cv.summary.text: must be empty when "from" names a summary: the page prints the bank\'s words',
      ]);
    });

    it('takes the user\'s own text as it is, empty too', () => {
      expect(problems((cv) => void (cv.summary = { from: 'written', text: 'I shipped 900 things.' }))).toEqual([]);
      expect(problems((cv) => void (cv.summary = { from: 'written', text: '' }))).toEqual([]);
    });

    it('reads "written" as the user\'s own even when a bank from a file holds a summary with that id', () => {
      const bank = widerBank();
      bank.summaries.push({ id: 'written', text: 'A summary a file gave the id "written".', factIds: ['f_acme-checkout'] });
      const cv = version();
      cv.summary = { from: 'written', text: '' };
      expect(cvProblems(cv, bank)).toEqual([]);
      // Never the bank's words for that id: the version holds no summary.
      expect(summaryWords(cv, bank)).toEqual({ kind: 'written', text: '' });
    });
  });

  describe('lines', () => {
    it('a line with no text holds exactly one fact', () => {
      expect(problems((cv) => void (acmeLines(cv)[0] = { factIds: [], backs: [] }))).toEqual(['cv.roles[1].facts[0].factIds: a line with no text holds exactly one fact']);
      expect(problems((cv) => void (acmeLines(cv)[0] = { factIds: ['f_acme-checkout', 'f_acme-forms'], backs: [] }))).toEqual([
        'cv.roles[1].facts[0].factIds: a line with no text holds exactly one fact',
      ]);
      // A mark of false is no mark.
      expect(problems((cv) => void (acmeLines(cv)[0] = { factIds: [], writtenByUser: false, backs: [] }))).toEqual(['cv.roles[1].facts[0].factIds: a line with no text holds exactly one fact']);
    });

    it('a reworded line is refused at "choose-order" and allowed at "reword" (AC-14.6)', () => {
      const reword = (cv: CvVersion) => void (acmeLines(cv)[0] = { factIds: ['f_acme-checkout'], text: 'Rebuilt the checkout in Next.js.', backs: [] });
      expect(problems(reword)).toEqual(['cv.roles[1].facts[0].text: a reworded line is only allowed when touch is "reword"']);
      expect(
        problems((cv) => {
          reword(cv);
          cv.touch = 'reword';
        }),
      ).toEqual([]);
    });

    it('a reworded line may join facts, and needs at least one', () => {
      expect(
        problems((cv) => {
          cv.touch = 'reword';
          acmeLines(cv)[0] = { factIds: ['f_acme-checkout', 'f_acme-forms'], text: 'Rebuilt the checkout and 12 forms.', backs: [] };
        }),
      ).toEqual([]);
      expect(
        problems((cv) => {
          cv.touch = 'reword';
          acmeLines(cv)[0] = { factIds: [], text: 'Rebuilt the checkout.', backs: [] };
        }),
      ).toEqual(['cv.roles[1].facts[0].factIds: a reworded line needs at least one fact']);
    });

    it('does NOT check a reword\'s words against its facts: that is the truth guard\'s work (FRD §6.15)', () => {
      // AC-14.2's own case. The guard, not built, is what drops it; here it fits the bank, and it comes back as a reword.
      const cv = version();
      cv.touch = 'reword';
      const reworded: CvLine = { factIds: ['f_acme-checkout'], text: 'Wrote over 250 commits and added GraphQL.', backs: [] };
      cv.roles[1]!.facts[0] = reworded;
      expect(cvProblems(cv, widerBank())).toEqual([]);
      expect(lineWords(reworded, widerBank())).toEqual({ kind: 'reword', text: 'Wrote over 250 commits and added GraphQL.' });
    });

    it('a line written by the user needs its words, and may hold no fact, at either touch level (FR-15.8)', () => {
      const own = (cv: CvVersion) => void acmeLines(cv).push({ factIds: [], text: 'Cut load time by 40%.', writtenByUser: true, backs: [] });
      expect(problems(own)).toEqual([]);
      expect(
        problems((cv) => {
          own(cv);
          cv.touch = 'reword';
        }),
      ).toEqual([]);
      expect(problems((cv) => void acmeLines(cv).push({ factIds: [], writtenByUser: true, backs: [] }))).toEqual([
        'cv.roles[1].facts[1].text: is missing: a line written by the user needs its words',
      ]);
    });

    it('a line written by the user may keep a fact, which is checked like any other', () => {
      expect(problems((cv) => void (acmeLines(cv)[0] = { factIds: ['f_acme-checkout'], text: 'Rebuilt the checkout myself.', writtenByUser: true, backs: [] }))).toEqual([]);
      expect(problems((cv) => void acmeLines(cv).push({ factIds: ['f_missing'], text: 'Mine.', writtenByUser: true, backs: [] }))).toEqual([
        'cv.roles[1].facts[1].factIds[0]: "f_missing" is not a fact in the bank',
      ]);
    });

    it('a text may not be empty, whoever wrote it', () => {
      expect(
        problems((cv) => {
          cv.touch = 'reword';
          acmeLines(cv)[0] = { factIds: ['f_acme-checkout'], text: ' \n', backs: [] };
        }),
      ).toEqual(['cv.roles[1].facts[0].text: must not be empty']);
      expect(problems((cv) => void acmeLines(cv).push({ factIds: [], text: '', writtenByUser: true, backs: [] }))).toEqual(['cv.roles[1].facts[1].text: must not be empty']);
    });

    it('a fact must be in the bank', () => {
      expect(problems((cv) => void (acmeLines(cv)[0]!.factIds = ['f_999']))).toEqual(['cv.roles[1].facts[0].factIds[0]: "f_999" is not a fact in the bank']);
    });

    it('a fact marked "not for CVs" is never on a version (FR-11.10)', () => {
      expect(problems((cv) => void acmeLines(cv).push({ factIds: ['f_acme-private'], backs: [] }))).toEqual(['cv.roles[1].facts[1].factIds[0]: "f_acme-private" is marked "not for CVs"']);
    });

    it('a fact sits only under its own role or project, so no employer is given work it did not have (FR-15.4)', () => {
      // A project's fact under a role.
      expect(problems((cv) => void (cv.roles[0] = { id: 'r_own', mode: 'full', facts: cv.projects.pop()!.facts }))).toEqual([
        'cv.roles[0].facts[0].factIds[0]: "f_tide-components" belongs to "p_tide-chart", not to "r_own"',
      ]);
      // A role's fact under another role, and under a project.
      expect(problems((cv) => void (cv.roles[2] = { id: 'r_tie', mode: 'full', facts: cv.roles[1]!.facts.splice(0) }))).toEqual([
        'cv.roles[2].facts[0].factIds[0]: "f_acme-checkout" belongs to "r_acme", not to "r_tie"',
      ]);
      expect(problems((cv) => void cv.projects[0]!.facts.push(...cv.roles[1]!.facts.splice(0)))).toEqual([
        'cv.projects[0].facts[1].factIds[0]: "f_acme-checkout" belongs to "r_acme", not to "p_tide-chart"',
      ]);
    });

    it('no fact is in two lines, or twice in one', () => {
      expect(problems((cv) => void acmeLines(cv).push({ factIds: ['f_acme-checkout'], backs: [] }))).toEqual([
        'cv.roles[1].facts[1].factIds[0]: "f_acme-checkout" is already in cv.roles[1].facts[0]',
      ]);
      expect(
        problems((cv) => {
          cv.touch = 'reword';
          acmeLines(cv)[0] = { factIds: ['f_acme-forms', 'f_acme-forms'], text: 'Rewrote 12 forms.', backs: [] };
        }),
      ).toEqual(['cv.roles[1].facts[0].factIds[1]: "f_acme-forms" is already in cv.roles[1].facts[0]']);
    });
  });

  describe('roles and projects', () => {
    it('a role must be in the bank, and listed once', () => {
      expect(problems((cv) => void cv.roles.push({ id: 'r_gone', mode: 'line', facts: [] }))).toEqual(['cv.roles[2].id: "r_gone" is not a role in the bank']);
      expect(problems((cv) => void cv.roles.push({ id: 'r_acme', mode: 'line', facts: [] }))).toEqual(['cv.roles[2].id: "r_acme" is listed twice']);
    });

    it('a role shown as one line holds no lines (FR-14.2)', () => {
      expect(problems((cv) => void (cv.roles[1]!.mode = 'line'))).toEqual(['cv.roles[1].facts: a role shown as one line holds no lines']);
    });

    it('roles stand newest first (FR-14.3)', () => {
      expect(problems((cv) => void cv.roles.reverse())).toEqual(['cv.roles[1].id: "r_own" must stand before "r_acme": roles are newest first']);
    });

    it('two roles with the same months stand in the bank\'s order, so the right order is never marked', () => {
      expect(problems((cv) => void cv.roles.push({ id: 'r_tie', mode: 'line', facts: [] }))).toEqual([]);
      expect(problems((cv) => void cv.roles.splice(1, 0, { id: 'r_tie', mode: 'line', facts: [] }))).toEqual([
        'cv.roles[2].id: "r_acme" must stand before "r_tie": roles are newest first',
      ]);
    });

    it('a version may leave a role out, and a role it does not know does not hide a wrong order', () => {
      expect(problems((cv) => void cv.roles.shift())).toEqual([]);
      expect(
        problems((cv) => {
          cv.roles.reverse();
          cv.roles.splice(1, 0, { id: 'r_gone', mode: 'line', facts: [] });
        }),
      ).toEqual(['cv.roles[1].id: "r_gone" is not a role in the bank', 'cv.roles[2].id: "r_own" must stand before "r_acme": roles are newest first']);
    });

    it('a project must be in the bank, and listed once', () => {
      expect(problems((cv) => void cv.projects.push({ id: 'p_gone', facts: [] }))).toEqual(['cv.projects[1].id: "p_gone" is not a project in the bank']);
      expect(problems((cv) => void cv.projects.push({ id: 'p_tide-chart', facts: [] }))).toEqual(['cv.projects[1].id: "p_tide-chart" is listed twice']);
      // A role is not a project.
      expect(problems((cv) => void cv.projects.push({ id: 'r_tie', facts: [] }))).toEqual(['cv.projects[1].id: "r_tie" is not a project in the bank']);
    });
  });

  describe('skills (FR-14.5, FR-15.5)', () => {
    it('a skill is named by the bank\'s own name, never by another name of it', () => {
      expect(problems((cv) => void (cv.skills[0] = { name: 'React.js', shownAs: 'React.js' }))).toEqual(['cv.skills[0].name: "React.js" is not a skill\'s own name in the bank']);
      expect(problems((cv) => void (cv.skills[0] = { name: 'GraphQL', shownAs: 'GraphQL' }))).toEqual(['cv.skills[0].name: "GraphQL" is not a skill\'s own name in the bank']);
    });

    it('is shown as its own name or one of its other names, as the bank spells it', () => {
      expect(problems((cv) => void (cv.skills[0] = { name: 'React', shownAs: 'React' }))).toEqual([]);
      expect(problems((cv) => void (cv.skills[0] = { name: 'React', shownAs: 'ReactJS' }))).toEqual([]);
      expect(problems((cv) => void (cv.skills[0] = { name: 'React', shownAs: 'react.js' }))).toEqual(['cv.skills[0].shownAs: "react.js" is not a name of "React" in the bank']);
      expect(problems((cv) => void (cv.skills[0] = { name: 'React', shownAs: 'Next.js' }))).toEqual(['cv.skills[0].shownAs: "Next.js" is not a name of "React" in the bank']);
    });

    it('never lists "React" and "React.js" together (AC-14.5)', () => {
      expect(problems((cv) => void cv.skills.push({ name: 'React', shownAs: 'React' }))).toEqual(['cv.skills[2].name: "React" is listed twice']);
    });

    it('may list a skill with no fact: "listed, no proof" is the user\'s to show (FR-11.3)', () => {
      expect(problems((cv) => void cv.skills.push({ name: 'Figma', shownAs: 'Figma' }))).toEqual([]);
    });
  });
});

describe('lineWords', () => {
  it('prints a fact\'s master wording from the bank, so a change there changes every line that did not override it (AC-14.1)', () => {
    const bank = widerBank();
    const plain: CvLine = { factIds: ['f_acme-checkout'], backs: [] };
    const reworded: CvLine = { factIds: ['f_acme-checkout'], text: 'Rebuilt the checkout, and failed payments fell by 18%.', backs: [] };
    expect(lineWords(plain, bank)).toEqual({ kind: 'master', text: 'Rebuilt the checkout in Next.js, and failed payments fell by 18%.' });
    bank.facts[0]!.text = 'Rebuilt the checkout in Next.js 15, and failed payments fell by 18%.';
    expect(lineWords(plain, bank)).toEqual({ kind: 'master', text: 'Rebuilt the checkout in Next.js 15, and failed payments fell by 18%.' });
    expect(lineWords(reworded, bank)).toEqual({ kind: 'reword', text: 'Rebuilt the checkout, and failed payments fell by 18%.' });
  });

  it('gives nothing for a line with no text and not exactly one fact, never the first of several', () => {
    expect(lineWords({ factIds: ['f_acme-checkout', 'f_acme-forms'], backs: [] }, widerBank())).toBeNull();
    expect(lineWords({ factIds: [], backs: [] }, widerBank())).toBeNull();
  });

  it('gives nothing when a fact is gone from the bank or marked "not for CVs", reworded or not', () => {
    const bank = widerBank();
    expect(lineWords({ factIds: ['f_999'], backs: [] }, bank)).toBeNull();
    expect(lineWords({ factIds: ['f_acme-private'], backs: [] }, bank)).toBeNull();
    expect(lineWords({ factIds: ['f_acme-checkout', 'f_999'], text: 'Rebuilt the checkout.', backs: [] }, bank)).toBeNull();
    expect(lineWords({ factIds: ['f_acme-private'], text: 'Ran on-call.', backs: [] }, bank)).toBeNull();
    expect(lineWords({ factIds: [], text: 'A reword of nothing.', backs: [] }, bank)).toBeNull();
  });

  it('says a line is the user\'s own, with or without a fact still in the bank', () => {
    const bank = widerBank();
    expect(lineWords({ factIds: [], text: 'Cut load time by 40%.', writtenByUser: true, backs: [] }, bank)).toEqual({ kind: 'user', text: 'Cut load time by 40%.' });
    expect(lineWords({ factIds: ['f_999'], text: 'Mine.', writtenByUser: true, backs: [] }, bank)).toEqual({ kind: 'user', text: 'Mine.' });
    expect(lineWords({ factIds: [], writtenByUser: true, backs: [] }, bank)).toBeNull();
  });

  it('gives nothing for an empty text', () => {
    const bank = widerBank();
    expect(lineWords({ factIds: ['f_acme-checkout'], text: '  ', backs: [] }, bank)).toBeNull();
    expect(lineWords({ factIds: [], text: '', writtenByUser: true, backs: [] }, bank)).toBeNull();
  });

  it('reads a mark of false as no mark', () => {
    expect(lineWords({ factIds: ['f_acme-checkout'], writtenByUser: false, backs: [] }, widerBank())?.kind).toBe('master');
    expect(lineWords({ factIds: ['f_acme-checkout'], text: 'Rebuilt it.', writtenByUser: false, backs: [] }, widerBank())?.kind).toBe('reword');
  });
});

describe('summaryWords', () => {
  it('prints a named summary from the bank as it reads now, never from the file', () => {
    const bank = widerBank();
    const cv = { summary: { from: 's_main', text: 'An old copy a file held.' } };
    expect(summaryWords(cv, bank)).toEqual({ kind: 'bank', text: 'Frontend engineer who ships checkout flows.' });
    bank.summaries[0]!.text = 'Frontend engineer who ships checkouts.';
    expect(summaryWords(cv, bank)).toEqual({ kind: 'bank', text: 'Frontend engineer who ships checkouts.' });
  });

  it('gives nothing for a summary the bank does not hold, or can\'t put on a CV', () => {
    const bank = widerBank();
    expect(summaryWords({ summary: { from: 's_gone', text: '' } }, bank)).toBeNull();
    bank.summaries[0]!.text = 'Frontend engineer who shipped 40 checkout flows.';
    expect(summaryWords({ summary: { from: 's_main', text: '' } }, bank)).toBeNull();
  });

  it('gives the user\'s own text as written', () => {
    expect(summaryWords({ summary: { from: 'written', text: 'I shipped 900 things.' } }, widerBank())).toEqual({ kind: 'written', text: 'I shipped 900 things.' });
  });
});
