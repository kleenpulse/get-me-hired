// "Delete a person" (FR-9.5, AC-9.5) for the CV half's applications (FRD D24).
// A pasted job post can name a recruiter, or hold their email address.
//
// - Addresses come out of everything an application stores: the posting's text
//   and link, every cell of its row, and the fields past its last column.
// - The name comes out of the posting's text only, and only for an application
//   tied to that person's lead, never when the name is the company's (the
//   caller decides both; see app/erase.ts). An unrelated post that names
//   someone else with the same name is left alone.
// - Each match is replaced where it stands. Text outside the replaced spans is
//   byte for byte what it was.
// - The posting's link and the row's posting_url go through one function, so
//   two links that were equal stay equal. A link that no longer reads as a web
//   address once the address is out is emptied, never kept broken.
// - A posting that changed says so (`changed`), so it is never shown as
//   received.
//
// - An address is matched whole, never inside a longer one: deleting
//   ana@okoro.example leaves joana@okoro.example, jo.ana@okoro.example and
//   ana@okoro.example.net as they are (see addressMatches for the edges).
//
// The property, tested with seeded random input (application-scrub.test.ts):
// after the scrub, the text names the person nowhere (namesPerson is false)
// and holds no whole address of theirs, whatever the text and the name, even a
// name like "removed"; a longer address that contains theirs is left as it is,
// byte for byte, and counted (longerAddresses) so the user can be told; and it
// always ends. Code can't tell a longer address from theirs run into a word:
// "Contactana@okoro.example" (a space lost when a PDF was pasted) is left, and
// so are two copies run together ("ana@okoro.exampleana@okoro.example"), since
// each spoils the other's edge. Both are counted as longer addresses left.

import { APPLICATIONS_CSV_HEADER, type ApplicationRow } from './applications';
import type { Bank } from './bank';
import { checkBriefWithEvidence, readBrief, writeBrief, type Brief } from './brief';
import { nameSpans, namesPerson } from './name-match';
import type { Posting } from './posting';
import { webAddress } from './web-address';

/** What a removed name or address leaves behind. */
export const REMOVED = '(removed)';
/** Stand-ins, tried in order, for a name that "(removed)" itself would name. The empty one always works. */
const STAND_INS = [REMOVED, '(—)', ''];
/** Passes before a stand-in is given up for the empty one, which always ends. */
const MAX_PASSES = 20;


/**
 * The text in lower case, one character at a time, with a map back to the
 * original, so finding an address and cutting it out read the same letters.
 * Lower-casing the whole string and then cutting with a regular expression
 * would not: U+212A (the Kelvin sign) lower-cases to "k", which a regular
 * expression without the u flag never matches. A final sigma is read as sigma.
 */
function lowerWithMap(original: string): { text: string; from: { start: number; end: number }[] } {
  let text = '';
  const from: { start: number; end: number }[] = [];
  let at = 0;
  for (const char of original) {
    const start = at;
    at += char.length;
    for (const piece of char.toLowerCase().replace(/ς/g, 'σ')) {
      text += piece;
      for (let i = 0; i < piece.length; i++) from.push({ start, end: at });
    }
  }
  return { text, from };
}

type Span = { start: number; end: number };

/**
 * What may stand right before an address for it to be matched whole: not a
 * character of an address's local part (a letter, a digit, ".", "_", "%", "+"
 * or "-"; "%" is one, as in "a%b@x.y", so "%40" before an address is not an
 * edge), and not any other letter, digit or combining mark. So "mailto:", "<",
 * "(", a space or the start of the text count; "joana@", "jo.ana@" and
 * "x+ana@" don't.
 */
const GLUED_BEFORE = /[A-Za-z0-9._%+\-\p{L}\p{N}\p{M}]/u;
/**
 * What may not stand right after it: a letter, a digit, a combining mark or
 * "-", which would carry its domain on ("examples", "example-x"). A "." carries
 * it on only before a letter or digit (".example.net"), so a sentence's last
 * "." is an edge, and so are ">" and ")".
 */
const GLUED_AFTER = /[A-Za-z0-9\-\p{L}\p{N}\p{M}]/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** The whole code point that ends at `at`, or "" at the start. A lone surrogate is read as itself. */
function codePointBefore(text: string, at: number): string {
  if (at <= 0) return '';
  const low = text.charCodeAt(at - 1);
  if (low >= 0xdc00 && low <= 0xdfff && at >= 2) {
    const high = text.charCodeAt(at - 2);
    if (high >= 0xd800 && high <= 0xdbff) return text.slice(at - 2, at);
  }
  return text.charAt(at - 1);
}

/** The whole code point that starts at `at`, or "" at the end. */
function codePointAt(text: string, at: number): string {
  const point = text.codePointAt(at);
  return point === undefined ? '' : String.fromCodePoint(point);
}

/** True when nothing of an address can stand on either side of original[start, end): it is a whole address there. */
function wholeAt(original: string, start: number, end: number): boolean {
  if (GLUED_BEFORE.test(codePointBefore(original, start))) return false;
  const after = codePointAt(original, end);
  if (GLUED_AFTER.test(after)) return false;
  return !(after === '.' && LETTER_OR_DIGIT.test(codePointAt(original, end + 1)));
}

/** Spans in order, overlaps joined. */
function joined(found: Span[]): Span[] {
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const spans: Span[] = [];
  for (const span of found) {
    const last = spans.at(-1);
    if (last && span.start < last.end) last.end = Math.max(last.end, span.end);
    else spans.push({ ...span });
  }
  return spans;
}

/**
 * Where the addresses sit in the text, as spans of the original, in order,
 * overlaps joined; and apart, the matches that sit inside a longer address and
 * are left (none of them inside a span that is cut). Both are read on the
 * original text's code points, never on UTF-16 units or on the lower-cased copy:
 * a match that starts or ends inside one original character (a letter that
 * lower-cases to two) is glued to that character, so it is not whole.
 */
function addressMatches(text: string, addresses: readonly string[]): { spans: Span[]; longer: Span[] } {
  const { text: lower, from } = lowerWithMap(text);
  const found: Span[] = [];
  const rejected: Span[] = [];
  for (const address of addresses) {
    const wanted = lowerWithMap(address.trim()).text;
    if (!wanted) continue;
    for (let at = lower.indexOf(wanted); at !== -1; at = lower.indexOf(wanted, at + 1)) {
      const first = from[at];
      const last = from[at + wanted.length - 1];
      if (!first || !last) continue;
      const before = from[at - 1];
      const after = from[at + wanted.length];
      const split = (before !== undefined && before.start === first.start) || (after !== undefined && after.start === last.start);
      const span = { start: first.start, end: last.end };
      (!split && wholeAt(text, span.start, span.end) ? found : rejected).push(span);
    }
  }
  const spans = joined(found);
  // Both lists are in order and hold no overlaps, so one walk through them together finds what is cut (linear).
  const longer: Span[] = [];
  let next = 0;
  for (const span of joined(rejected)) {
    while (next < spans.length && (spans[next]?.end ?? 0) <= span.start) next++;
    const cut = spans[next];
    if (!cut || cut.start >= span.end) longer.push(span);
  }
  return { spans, longer };
}

function addressSpans(text: string, addresses: readonly string[]): Span[] {
  return addressMatches(text, addresses).spans;
}

/**
 * The text as written and, when it holds percent-escapes, with each run of them
 * decoded once. Run by run, so a stray "42%" elsewhere can't stop an encoded
 * address from being read.
 */
export function percentReadings(value: string): string[] {
  if (!value.includes('%')) return [value];
  const decoded = value.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
  return decoded === value ? [value] : [value, decoded];
}

/** What can make up an address and the word it is run into, for naming a longer address left. */
const ADDRESS_PART = /[\p{L}\p{N}\p{M}._%+@\-]/u;

/**
 * The longer addresses, in lower case and each once, that hold one of the
 * addresses inside them and so are left as they are (as written, or with its
 * percent-escapes decoded once). For telling the user what a delete left;
 * never used to cut anything.
 */
export function longerAddresses(text: string, addresses: readonly string[]): string[] {
  const out = new Set<string>();
  for (const reading of percentReadings(text)) {
    // The spans are in order: one that starts inside the word grown last is in that same word, so it is skipped,
    // and each character is grown over once (a run of glued copies stays linear).
    let grownTo = 0;
    for (const span of addressMatches(reading, addresses).longer) {
      if (span.start < grownTo) continue;
      let start = span.start;
      for (let point = codePointBefore(reading, start); point && ADDRESS_PART.test(point); point = codePointBefore(reading, start)) start -= point.length;
      let end = span.end;
      for (let point = codePointAt(reading, end); point && ADDRESS_PART.test(point); point = codePointAt(reading, end)) end += point.length;
      grownTo = end;
      const word = percentReadings(reading.slice(start, end)).at(-1) ?? '';
      out.add(word.trim().replace(/^\.+|\.+$/g, '').toLowerCase());
    }
  }
  return [...out];
}

/** True when the text holds one of the addresses whole, case aside (see addressMatches). */
export function holdsAddress(text: string, addresses: readonly string[]): boolean {
  return addressSpans(text, addresses).length > 0;
}

/**
 * The text with every whole match of the addresses replaced, case aside. Found and cut
 * by the same reading of the text (`addressSpans`), so what is found is always
 * cut; and a pass that changes nothing ends the loop, whatever the text.
 */
export function withoutAddresses(text: string, addresses: readonly string[], plain = false): string {
  let out = text;
  for (let pass = 0; ; pass++) {
    const spans = addressSpans(out, addresses);
    if (spans.length === 0) return out;
    // Past the limit only the empty stand-in is used: each pass then makes the text shorter, so it ends.
    const put = pass < MAX_PASSES && !plain ? REMOVED : '';
    let next = '';
    let at = 0;
    for (const span of spans) {
      next += out.slice(at, span.start) + put;
      at = span.end;
    }
    next += out.slice(at);
    if (next === out) return out;
    out = next;
  }
}

/** The text with every whole match of the name replaced, span by span. */
export function withoutName(text: string, name: string, plain = false): string {
  const stand = plain ? '' : (STAND_INS.find((candidate) => !namesPerson(candidate, name)) ?? '');
  let out = text;
  for (let pass = 0; ; pass++) {
    const spans = nameSpans(out, name);
    if (spans.length === 0) return out;
    // Past the limit only the empty stand-in is used: each pass then makes the text shorter, so it ends.
    const put = pass < MAX_PASSES ? stand : '';
    let next = '';
    let at = 0;
    for (const span of spans) {
      next += out.slice(at, span.start) + put;
      at = span.end;
    }
    out = next + out.slice(at);
  }
}

/**
 * A link with the addresses out, written or percent-encoded, or "" when what is
 * left isn't a web address. An encoded address glued to another escape
 * ("?q=%20ana%40okoro.example": the "0" of "%20" sits right before it) is not
 * whole in the raw link, so it isn't cut there; the decoded link still holds it
 * whole, so the whole link is emptied. That is intended: a link is never kept
 * holding the address. A link holding only a longer address
 * ("joana%40okoro.example") is kept whole. A stated limit: "%" is an edge after
 * an address, so one followed by an encoded letter ("ana@okoro.example%73",
 * decoded "...examples") is cut; nobody encodes letters in a link.
 */
export function scrubLink(link: string, addresses: readonly string[]): string {
  const decoded = (() => {
    try {
      return decodeURIComponent(link);
    } catch {
      return link;
    }
  })();
  if (!holdsAddress(link, addresses) && !holdsAddress(decoded, addresses)) return link;
  const encoded = addresses.map((address) => address.replace(/@/g, '%40'));
  const out = withoutAddresses(withoutAddresses(link, addresses), encoded);
  let outDecoded: string;
  try {
    outDecoded = decodeURIComponent(out);
  } catch {
    return '';
  }
  return webAddress(out) !== null && !holdsAddress(outDecoded, addresses) ? out : '';
}

export interface StoredApplication {
  row: ApplicationRow;
  /** Fields past the last column, kept from an imported file. */
  extraFields: string[];
}

export interface ScrubResult {
  application: StoredApplication;
  /** The posting after the scrub, or null when there was none. */
  posting: Posting | null;
  /** True when anything stored for the application changed. */
  changed: boolean;
}

/**
 * The text with the addresses and the name out. Each cut leaves a stand-in, and
 * a stand-in can join the text beside it into the other: a name's "(removed)"
 * before "@x.y" spells an address that starts with "(removed)". So both are cut
 * again until neither is found, and if they keep making each other, they are
 * cut with nothing left in their place, which makes the text shorter each time,
 * so it ends.
 */
function withoutBoth(text: string, addresses: readonly string[], name: string): string {
  let out = text;
  for (let round = 0; round < MAX_PASSES; round++) {
    out = withoutName(withoutAddresses(out, addresses), name);
    if (!holdsAddress(out, addresses) && !namesPerson(out, name)) return out;
  }
  for (;;) {
    const next = withoutName(withoutAddresses(out, addresses, true), name, true);
    if (next === out) return out;
    out = next;
  }
}

/** A person as the scrub sees them: their name, and their email addresses. */
export interface ScrubbedPerson {
  name: string;
  addresses: readonly string[];
}

const lowered = (addresses: readonly string[]) => addresses.map((address) => address.trim().toLowerCase()).filter(Boolean);

/** A row and its extra fields with the person's addresses out of every cell. The link cell goes through scrubLink. */
export function scrubRow<T extends StoredApplication>(application: T, addresses: readonly string[]): { application: T; changed: boolean } {
  const wanted = lowered(addresses);
  const row = { ...application.row };
  for (const column of APPLICATIONS_CSV_HEADER) {
    // Both links go through scrubLink, so each stays a web address or is emptied, never left broken.
    row[column] = column === 'posting_url' || column === 'lead_source_url' ? scrubLink(row[column], wanted) : withoutAddresses(row[column], wanted);
  }
  const extraFields = application.extraFields.map((field) => withoutAddresses(field, wanted));
  const changed = APPLICATIONS_CSV_HEADER.some((column) => row[column] !== application.row[column]) || extraFields.some((field, index) => field !== application.extraFields[index]);
  return { application: changed ? { ...application, row, extraFields } : application, changed };
}

/**
 * A posting with the person taken out: their addresses always, their name only
 * when `byName` (the caller's call: an application tied to the person's lead,
 * whose name isn't the company's). The same posting comes back when nothing
 * changed; a changed one is marked, dated `today` (YYYY-MM-DD).
 */
export function scrubPosting(posting: Posting, person: ScrubbedPerson, byName: boolean, today: string): Posting {
  const addresses = lowered(person.addresses);
  const text = byName ? withoutBoth(posting.text, addresses, person.name) : withoutAddresses(posting.text, addresses);
  const link = scrubLink(posting.link, addresses);
  if (text === posting.text && link === posting.link) return posting;
  return { ...posting, text, link, changed: { count: (posting.changed?.count ?? 0) + 1, on: today } };
}

/**
 * A brief with the person taken out of every quote and label (the same rule as
 * the post: addresses always, the name when `byName`), then checked against the
 * post as it is now: a quote the post no longer holds is marked needsReview,
 * never kept as checked and never dropped (FRD D24).
 */
export function scrubBrief(brief: Brief, person: ScrubbedPerson, byName: boolean, post: string, bank: Pick<Bank, 'skills' | 'facts'>): Brief {
  const addresses = lowered(person.addresses);
  const clean = (text: string) => (byName ? withoutBoth(text, addresses, person.name) : withoutAddresses(text, addresses));
  // The brief's own structure is never touched: its field names, its ids and its kinds stay as they are, whatever
  // the person is called ("quote", "kind", "must", "q1"...). Its words are cleaned: each quote and label, and every
  // string in a field this app doesn't know (from a file, or a later version), at any depth, keys included.
  const text = (value: unknown) => (typeof value === 'string' ? clean(value) : value);
  const item = (value: object, known: ReadonlySet<string>, own: (out: Record<string, unknown>) => void) => {
    const out = scrubUnknown(value, known, clean);
    own(out);
    return out;
  };
  // An id is the app's own word, so it is never cleaned into "(removed)"; but one read from a file can hold
  // anything, and one that holds the person's details is given the next free "q<n>" instead.
  const ids = new Set(brief.requirements.map((requirement) => requirement.id));
  const idFor = (id: string) => {
    // "q1" is the app's own shape: never the person's details, even for a person named "q1".
    if (/^q\d+$/.test(id) || clean(id) === id) return id;
    let n = ids.size + 1;
    while (ids.has(`q${n}`)) n++;
    ids.add(`q${n}`);
    return `q${n}`;
  };
  const scrubbed = item(brief, BRIEF_FIELDS, (out) => {
    out.requirements = brief.requirements.map((requirement) =>
      item(requirement, REQUIREMENT_FIELDS, (inner) => {
        Object.assign(inner, { id: idFor(requirement.id), kind: requirement.kind, label: text(requirement.label), quote: text(requirement.quote), skills: requirement.skills });
        if (requirement.needsReview !== undefined) inner.needsReview = requirement.needsReview;
      }),
    );
    out.knockouts = brief.knockouts.map((knockout) =>
      item(knockout, KNOCKOUT_FIELDS, (inner) => {
        Object.assign(inner, { kind: knockout.kind, quote: text(knockout.quote) });
        if (knockout.needsReview !== undefined) inner.needsReview = knockout.needsReview;
        if (knockout.reading !== undefined) inner.reading = knockout.reading;
      }),
    );
    // Evidence holds ids and the user's strengths, no words: kept as it is, then read against the bank below.
    if (brief.evidence) out.evidence = brief.evidence;
  }) as unknown as Brief;
  const checked = checkBriefWithEvidence(scrubbed, post, bank).brief;
  if (readBrief(writeBrief(checked)).kind === 'ok') return checked;
  // Never expected, but an erasure must finish: the fields this app doesn't know are dropped from this brief,
  // so what is kept is only what the app can read and has cleaned (FRD D24).
  return checkBriefWithEvidence(
    {
      requirements: scrubbed.requirements.map(({ id, kind, label, quote, skills, needsReview }) => ({ id, kind, label, quote, skills, ...(needsReview !== undefined ? { needsReview } : {}) })),
      knockouts: scrubbed.knockouts.map(({ kind, quote, needsReview, reading }) => ({ kind, quote, ...(needsReview !== undefined ? { needsReview } : {}), ...(reading !== undefined ? { reading } : {}) })),
      ...(scrubbed.evidence ? { evidence: scrubbed.evidence } : {}),
    },
    post,
    bank,
  ).brief;
}

/** The field names a brief, a requirement and a knockout use. Never renamed, and never taken by a renamed one. */
const BRIEF_FIELDS = new Set(['version', 'requirements', 'knockouts', 'evidence']);
const REQUIREMENT_FIELDS = new Set(['id', 'kind', 'label', 'quote', 'skills', 'needsReview']);
const KNOCKOUT_FIELDS = new Set(['kind', 'quote', 'needsReview', 'reading']);

/**
 * The fields of an object this app doesn't know, cleaned at any depth, in a
 * new object with no prototype; the known ones are left for the caller. A key
 * that names the person is cleaned too, but never onto a known name or a key
 * already there: then it takes the next free "-2", "-3".
 */
function scrubUnknown(value: object, known: ReadonlySet<string>, clean: (text: string) => string): Record<string, unknown> {
  const out = Object.create(null) as Record<string, unknown>;
  const entries = Object.entries(value).filter(([key]) => !known.has(key));
  const taken = new Set([...known, ...entries.map(([key]) => key)]);
  for (const [key, item] of entries) {
    let name = clean(key);
    if (name !== key) {
      const base = name;
      for (let n = 2; taken.has(name) || name in out; n++) name = `${base}-${n}`;
      taken.add(name);
    }
    out[name] = scrubValue(item, clean);
  }
  return out;
}

/** A value of a field this app doesn't know: every string cleaned, at any depth, keys included. */
function scrubValue(value: unknown, clean: (text: string) => string): unknown {
  if (typeof value === 'string') return clean(value);
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, clean));
  if (typeof value === 'object' && value !== null) return scrubUnknown(value, new Set(), clean);
  return value;
}

/** One application, its row and its posting, with the person taken out (see scrubRow and scrubPosting). */
export function scrubApplication(application: StoredApplication, posting: Posting | null, person: ScrubbedPerson, byName: boolean, today: string): ScrubResult {
  const row = scrubRow(application, person.addresses);
  const next = posting ? scrubPosting(posting, person, byName, today) : null;
  return { application: row.application, posting: next, changed: row.changed || next !== posting };
}
