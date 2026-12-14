// The fact bank, `bank.json` (FRD §6.11, §11.6): every true thing a CV may say
// about the user. A CV line needs a fact behind it (principle 8), so this file is
// what the CV half reads from and never writes into on its own.
//
// Reading follows §11.4: an older `version` is read, a newer one is refused with
// its number, and a field this app doesn't know is kept as it is and listed, never
// dropped in silence. Writing gives the same bytes for the same bank (AC-16.4),
// with the fields in the order of §11.6.

import { webAddress } from './web-address';

/**
 * The newest bank.json this app reads. A file is written with the version its contents need: 2 only when it holds
 * retired ids, else 1, so a bank with nothing new keeps its bytes and an older app still reads it (FRD §11.4).
 */
export const BANK_VERSION = 2;

export interface PersonLink {
  label: string;
  url: string;
  /** The text printed on the CV, such as "github.com/example". */
  show: string;
}

export interface Person {
  name: string;
  email: string;
  phone: string;
  place: string;
  timeZone: string;
  overlap: string;
  workStatus: string;
  yearsOfExperience: number;
  links: PersonLink[];
}

/**
 * A stock summary, as the user wrote it. It may hold a number no linked fact backs (saved as typed, FRD D24), so
 * anything that puts a summary on a CV takes it from usableSummaries in bank-edit.ts, never from this list.
 */
export interface Summary {
  id: string;
  text: string;
  factIds: string[];
}

export const ROLE_KINDS = ['employee', 'contract', 'client', 'own'] as const;
export type RoleKind = (typeof ROLE_KINDS)[number];

export interface Role {
  id: string;
  employer: string;
  title: string;
  /** `YYYY-MM`. */
  start: string;
  /** `YYYY-MM`, or "present". */
  end: string;
  kind: RoleKind;
  stack: string[];
  link?: string;
}

export interface Project {
  id: string;
  name: string;
  tagline: string;
  link?: string;
  /** The repository's address. */
  source?: string;
  date?: string;
  stack: string[];
}

export const FACT_SOURCES = ['portfolio', 'cv', 'profile', 'self'] as const;
export type FactSource = (typeof FACT_SOURCES)[number];

export interface Fact {
  id: string;
  /** A role id or a project id. */
  parent: string;
  /** The master wording. */
  text: string;
  skills: string[];
  /** As written in `text`, such as "212". */
  numbers: string[];
  /** Where the fact came from. `ref` is a file path or a note. */
  from: { kind: FactSource; ref: string };
  /** A public address that proves it. */
  proof?: string;
  flags: { alwaysShow?: boolean; notForCv?: boolean };
  /** Position under its parent. */
  order: number;
}

export const SKILL_GROUPS = ['language', 'framework', 'tool', 'platform', 'practice'] as const;
export type SkillGroup = (typeof SKILL_GROUPS)[number];

export interface Skill {
  name: string;
  aliases: string[];
  group: SkillGroup;
  factIds: string[];
}

/** One line of text: line breaks and runs of space folded to one space, ends trimmed. */
export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** A skill name or tag as compared: one line, lowercase. */
export const nameKey = (text: string) => oneLine(text).toLowerCase();

/** Whether a fact's tag names this skill: its name or another name, case and spacing aside. */
export function ownsTag(skill: Pick<Skill, 'name' | 'aliases'>, tag: string): boolean {
  const key = nameKey(tag);
  return [skill.name, ...skill.aliases].some((known) => nameKey(known) === key);
}

export interface Education {
  school: string;
  field: string;
  degree: string;
  start: string;
  end: string;
}

export interface Bank {
  version: 1 | 2;
  person: Person;
  /** The only headlines a CV may use. */
  headlines: string[];
  summaries: Summary[];
  roles: Role[];
  projects: Project[];
  facts: Fact[];
  skills: Skill[];
  education: Education[];
  awards: { text: string; year: string }[];
  voice: { avoid: string[]; maxChars: number; samples: string[] };
  /**
   * A short hash (idHash) of every id that has left the bank, so none is handed out again (FRD D24): a tab still
   * showing an old entry is told it is gone instead of changing a new one. Hashes, not ids, since an id is made from
   * the user's words. Written only when not empty (then version 2).
   */
  retiredIdHashes?: string[];
}

export function emptyBank(): Bank {
  return {
    version: 1,
    person: { name: '', email: '', phone: '', place: '', timeZone: '', overlap: '', workStatus: '', yearsOfExperience: 0, links: [] },
    headlines: [],
    summaries: [],
    roles: [],
    projects: [],
    facts: [],
    skills: [],
    education: [],
    awards: [],
    voice: { avoid: [], maxChars: 0, samples: [] },
  };
}

export type BankRead =
  /** `unknown`: the paths of fields this app doesn't know. They are kept, and written back. */
  | { kind: 'ok'; bank: Bank; unknown: string[] }
  /** Written by a newer app (§11.4): refused, never read in part. */
  | { kind: 'newer'; version: number }
  /** Not a bank this app can read: each problem names the path of a field. */
  | { kind: 'invalid'; problems: string[] };

type Json = Record<string, unknown>;
type Check = (value: unknown, path: string) => void;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The fields of each object, in the order they are written. `?` marks an
 * optional one. Anything else on an object is unknown: kept and listed.
 */
const SHAPES = {
  bank: ['version', 'person', 'headlines', 'summaries', 'roles', 'projects', 'facts', 'skills', 'education', 'awards', 'voice', 'retiredIdHashes?'],
  person: ['name', 'email', 'phone', 'place', 'timeZone', 'overlap', 'workStatus', 'yearsOfExperience', 'links'],
  link: ['label', 'url', 'show'],
  summary: ['id', 'text', 'factIds'],
  role: ['id', 'employer', 'title', 'start', 'end', 'kind', 'stack', 'link?'],
  project: ['id', 'name', 'tagline', 'link?', 'source?', 'date?', 'stack'],
  fact: ['id', 'parent', 'text', 'skills', 'numbers', 'from', 'proof?', 'flags', 'order'],
  from: ['kind', 'ref'],
  flags: ['alwaysShow?', 'notForCv?'],
  skill: ['name', 'aliases', 'group', 'factIds'],
  education: ['school', 'field', 'degree', 'start', 'end'],
  award: ['text', 'year'],
  voice: ['avoid', 'maxChars', 'samples'],
} as const;

type ShapeName = keyof typeof SHAPES;

const fieldName = (field: string) => field.replace(/\?$/, '');

/** Checks a whole bank. Collects every problem and every unknown field, so one read can name them all. */
function inspect(value: Json): { problems: string[]; unknown: string[] } {
  const problems: string[] = [];
  const unknown: string[] = [];
  const problem = (path: string, what: string) => problems.push(`${path}: ${what}`);

  const string: Check = (v, path) => {
    if (typeof v !== 'string') problem(path, 'must be text');
  };
  const number: Check = (v, path) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) problem(path, 'must be a number');
  };
  const boolean: Check = (v, path) => {
    if (typeof v !== 'boolean') problem(path, 'must be true or false');
  };
  const oneOf =
    (allowed: readonly string[]): Check =>
    (v, path) => {
      if (typeof v !== 'string' || !allowed.includes(v)) problem(path, `must be one of ${allowed.join(', ')}`);
    };
  const list =
    (item: Check): Check =>
    (v, path) => {
      if (!Array.isArray(v)) return problem(path, 'must be a list');
      v.forEach((entry, index) => item(entry, `${path}[${index}]`));
    };
  const object =
    (shape: ShapeName, fields: Record<string, Check>): Check =>
    (v, path) => {
      if (!isObject(v)) return problem(path, 'must be an object');
      const known = new Set(SHAPES[shape].map(fieldName));
      for (const key of Object.keys(v)) if (!known.has(key)) unknown.push(`${path}.${key}`);
      for (const field of SHAPES[shape]) {
        const name = fieldName(field);
        const optional = field.endsWith('?');
        if (!Object.hasOwn(v, name)) {
          if (!optional) problem(`${path}.${name}`, 'is missing');
          continue;
        }
        fields[name]?.(v[name], `${path}.${name}`);
      }
    };

  const strings = list(string);
  const month: Check = (v, path) => {
    if (typeof v !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) problem(path, 'must be a month, YYYY-MM');
  };
  const endMonth: Check = (v, path) => {
    if (v !== 'present') month(v, path);
  };

  object('bank', {
    version: number,
    person: object('person', {
      name: string,
      email: string,
      phone: string,
      place: string,
      timeZone: string,
      overlap: string,
      workStatus: string,
      yearsOfExperience: number,
      links: list(object('link', { label: string, url: string, show: string })),
    }),
    headlines: strings,
    summaries: list(object('summary', { id: string, text: string, factIds: strings })),
    roles: list(
      object('role', {
        id: string,
        employer: string,
        title: string,
        start: month,
        end: endMonth,
        kind: oneOf(ROLE_KINDS),
        stack: strings,
        link: string,
      }),
    ),
    projects: list(object('project', { id: string, name: string, tagline: string, link: string, source: string, date: string, stack: strings })),
    facts: list(
      object('fact', {
        id: string,
        parent: string,
        text: string,
        skills: strings,
        numbers: strings,
        from: object('from', { kind: oneOf(FACT_SOURCES), ref: string }),
        proof: string,
        flags: object('flags', { alwaysShow: boolean, notForCv: boolean }),
        order: number,
      }),
    ),
    skills: list(object('skill', { name: string, aliases: strings, group: oneOf(SKILL_GROUPS), factIds: strings })),
    education: list(object('education', { school: string, field: string, degree: string, start: string, end: string })),
    awards: list(object('award', { text: string, year: string })),
    voice: object('voice', { avoid: strings, maxChars: number, samples: strings }),
    retiredIdHashes: strings,
  })(value, 'bank');

  return { problems, unknown };
}

/**
 * True when `number` is in `text` as a whole number: "12" is not in "212" or
 * "12.5", and an empty one is never there. The truth guard leans on this.
 */
export function holdsNumber(text: string, number: string): boolean {
  if (!/\d/.test(number)) return false;
  const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\d.,])${escaped}(?!\\d|[.,]\\d)`).test(text);
}

/**
 * How the parts of a bank fit together, once its shape is right: ids are
 * unique, a fact's parent is a role or a project, every id a summary or a skill
 * names is a fact, and each number a fact lists is in its text.
 */
export function bankProblems(bank: Bank): string[] {
  const problems: string[] = [];
  const ids = new Map<string, string>();
  const claim = (id: string, path: string) => {
    const first = ids.get(id);
    if (first) problems.push(`${path}.id: "${id}" is also used by ${first}`);
    else ids.set(id, path);
  };
  bank.roles.forEach((role, index) => claim(role.id, `bank.roles[${index}]`));
  bank.projects.forEach((project, index) => claim(project.id, `bank.projects[${index}]`));
  bank.facts.forEach((fact, index) => claim(fact.id, `bank.facts[${index}]`));
  bank.summaries.forEach((summary, index) => claim(summary.id, `bank.summaries[${index}]`));

  const parents = new Set([...bank.roles.map((role) => role.id), ...bank.projects.map((project) => project.id)]);
  const facts = new Set(bank.facts.map((fact) => fact.id));
  bank.facts.forEach((fact, index) => {
    if (!parents.has(fact.parent)) problems.push(`bank.facts[${index}].parent: "${fact.parent}" is not a role or a project`);
    fact.numbers.forEach((number, at) => {
      if (!holdsNumber(fact.text, number)) problems.push(`bank.facts[${index}].numbers[${at}]: "${number}" is not in the fact's text`);
    });
  });
  const factRefs = (list: string[], path: string) =>
    list.forEach((id, at) => {
      if (!facts.has(id)) problems.push(`${path}[${at}]: "${id}" is not a fact`);
    });
  bank.summaries.forEach((summary, index) => factRefs(summary.factIds, `bank.summaries[${index}].factIds`));
  bank.skills.forEach((skill, index) => factRefs(skill.factIds, `bank.skills[${index}].factIds`));

  // Every address is a web address (http or https), so no screen is handed a javascript: or data: link from a file.
  const web = (value: string | undefined, path: string) => {
    if (value !== undefined && webAddress(value) === null) problems.push(`${path}: must be an http or https address`);
  };
  bank.person.links.forEach((link, index) => web(link.url, `bank.person.links[${index}].url`));
  bank.roles.forEach((role, index) => web(role.link, `bank.roles[${index}].link`));
  bank.projects.forEach((project, index) => {
    web(project.link, `bank.projects[${index}].link`);
    web(project.source, `bank.projects[${index}].source`);
  });
  bank.facts.forEach((fact, index) => web(fact.proof, `bank.facts[${index}].proof`));

  const names = new Map<string, string>();
  bank.skills.forEach((skill, index) => {
    for (const name of [skill.name, ...skill.aliases]) {
      const key = name.trim().toLowerCase();
      const first = names.get(key);
      if (first) problems.push(`bank.skills[${index}]: "${name}" is also a name of ${first}`);
      else names.set(key, `bank.skills[${index}]`);
    }
  });
  return problems;
}

/** Reads `bank.json` (§11.4, §11.6). It never changes what it reads, and never fills in a fact. */
export function readBank(text: string): BankRead {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: 'invalid', problems: ['bank: is not JSON'] };
  }
  if (!isObject(value)) return { kind: 'invalid', problems: ['bank: must be an object'] };
  const version = value.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { kind: 'invalid', problems: ['bank.version: must be a whole number from 1'] };
  }
  if (version > BANK_VERSION) return { kind: 'newer', version };
  const { problems, unknown } = inspect(value);
  if (problems.length > 0) return { kind: 'invalid', problems };
  const bank = value as unknown as Bank;
  const links = bankProblems(bank);
  if (links.length > 0) return { kind: 'invalid', problems: links };
  return { kind: 'ok', bank, unknown };
}

/** Puts an object's known fields first, in the order of §11.6, then any unknown ones as they came. */
function ordered(shape: ShapeName, value: Json, inner: Partial<Record<string, (v: unknown) => unknown>> = {}): Json {
  // No prototype, so a field named like one of Object's own ("constructor", "__proto__") is stored and written like any other.
  const out: Json = Object.create(null) as Json;
  for (const field of SHAPES[shape]) {
    const name = fieldName(field);
    if (Object.hasOwn(value, name)) out[name] = inner[name] ? inner[name](value[name]) : value[name];
  }
  for (const key of Object.keys(value)) if (!Object.hasOwn(out, key)) out[key] = value[key];
  return out;
}

const each = (shape: ShapeName, inner?: Partial<Record<string, (v: unknown) => unknown>>) => (list: unknown) =>
  (list as Json[]).map((item) => ordered(shape, item, inner));

/**
 * Writes `bank.json`: the version its contents need (2 with retired ids, else 1), fields in a fixed order, two-space
 * indent, one newline at the end. An empty retired list is left out.
 */
export function writeBank(bank: Bank): string {
  const { retiredIdHashes, ...rest } = bank;
  const retired = retiredIdHashes && retiredIdHashes.length > 0 ? { retiredIdHashes } : {};
  const out = ordered('bank', { ...(rest as unknown as Json), ...retired, version: 'retiredIdHashes' in retired ? 2 : 1 }, {
    person: (person) => ordered('person', person as Json, { links: each('link') }),
    summaries: each('summary'),
    roles: each('role'),
    projects: each('project'),
    facts: each('fact', { from: (from) => ordered('from', from as Json), flags: (flags) => ordered('flags', flags as Json) }),
    skills: each('skill'),
    education: each('education'),
    awards: each('award'),
    voice: (voice) => ordered('voice', voice as Json),
  });
  return `${JSON.stringify(out, null, 2)}\n`;
}

/**
 * True when two banks would be the same bank.json: `writeBank` writes every field, unknown ones and the retired
 * hashes included, and gives the same bytes for the same bank (AC-16.4). An edit that gives the same bank changed
 * nothing, so nothing needs saving.
 */
export function sameBank(a: Bank, b: Bank): boolean {
  return a === b || writeBank(a) === writeBank(b);
}

/**
 * A short hash of an id (FNV-1a, 32 bits, 8 hex characters). It answers "was this id handed out?" without the file
 * holding the id, whose words come from the user's text. Not a secret: anyone who guesses the words can find it
 * again. A collision only blocks an id that was never used, and freshId moves to the next one.
 */
export function idHash(id: string): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(id)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Every id the bank holds now: roles, projects, facts and summaries share one set of ids. */
export function liveIds(bank: Pick<Bank, 'roles' | 'projects' | 'facts' | 'summaries'>): Set<string> {
  return new Set([...bank.roles, ...bank.projects, ...bank.facts, ...bank.summaries].map((item) => item.id));
}

/** The ids a new item may not take: the live ones and every retired one, plus any the caller adds. */
export interface TakenIds {
  has(id: string): boolean;
  add(id: string): void;
}

export function takenIds(bank: Bank, extra: Iterable<string> = []): TakenIds {
  const live = new Set([...liveIds(bank), ...extra]);
  const retired = new Set(bank.retiredIdHashes ?? []);
  return { has: (id) => live.has(id) || retired.has(idHash(id)), add: (id) => void live.add(id) };
}

/**
 * The one step every change to a bank ends with (FRD D24): each id live in `before` and gone from `after` is
 * retired, and a listed hash that matches a live id (a hand-edited file) is dropped. Sorted, no repeats, so two
 * browsers holding the same set write the same bytes and a linked folder settles; an empty list is left out, so a
 * bank that never lost an id is unchanged.
 */
export function retireGone(before: Bank | null, after: Bank): Bank {
  const live = liveIds(after);
  const gone = before ? [...liveIds(before)].filter((id) => !live.has(id)).map(idHash) : [];
  const liveHashes = new Set([...live].map(idHash));
  const hashes = [...new Set([...(after.retiredIdHashes ?? []), ...gone])].filter((hash) => !liveHashes.has(hash)).sort();
  const { retiredIdHashes: _old, ...rest } = after;
  if (hashes.length === 0) return after.retiredIdHashes === undefined ? after : (rest as Bank);
  if (after.retiredIdHashes && hashes.length === after.retiredIdHashes.length && hashes.every((hash, at) => hash === after.retiredIdHashes![at])) return after;
  return { ...rest, retiredIdHashes: hashes } as Bank;
}

/**
 * The retired list after two banks meet (a backup or the linked folder): mine, theirs, and every id my bank held
 * that the merged bank doesn't, without any id the merged bank holds live, sorted. Whichever bank won.
 */
export function mergedRetired(mine: Bank | null, theirs: Bank | null, merged: Bank): Bank {
  const carried = { ...merged, retiredIdHashes: [...(mine?.retiredIdHashes ?? []), ...(theirs?.retiredIdHashes ?? []), ...(merged.retiredIdHashes ?? [])] };
  return retireGone(mine, carried);
}
