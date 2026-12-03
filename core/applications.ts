// The applications list (FRD §6.19, §11.7, §8.4): one row per job the user
// starts in the CV half, in `applications.csv`. Rows are read the way
// leads-csv.ts reads leads: the header must match exactly, and an odd row
// still loads, marked for review, with any fields past the last column kept,
// so nothing from the file is lost.
//
// Status moves follow §8.4. The app never marks an application `applied` on its
// own (§8.5): moveApplication runs only on the user's action. A long-quiet
// `applied` is only suggested as `no-reply`; the user confirms.
//
// Reading of §8.4 to confirm: `withdrawn` is a closed status, but no row of the
// table lists a move into it. Here the user may withdraw a live application:
// from `applied`, `reply` or `interview`.
//
// §11.7 says ";" separates items inside a field, but none of its columns holds
// a list today, so a ";" is kept as part of the text, like any other character.
// Like leads.csv, a cell a spreadsheet would take for a formula (one starting
// with "=", "+", "-", "@", a tab or a carriage return) is written with a leading
// "'" and read back without it: the formula guard in csv.ts (D25).

import { parseCsv, writeCsv, type WriteCsvOptions } from './csv';
import { slug } from './bank-import';
import { isDay } from './dates';
import type { Lead } from './lead';
import { leadKey } from './lead-key';
import { webAddress } from './web-address';

// A real calendar date written YYYY-MM-DD. It lives with the other date helpers, and is still exported from here.
export { isDay };

export const APPLICATIONS_CSV_HEADER = [
  'created_on',
  'company',
  'role',
  'posting_url',
  'found_via',
  'ats',
  'status',
  'applied_on',
  'folder',
  'musts',
  'musts_backed',
  'lines_changed',
  'touch',
  'template',
  'pages',
  'outcome',
  'outcome_on',
  'next_action_on',
  'lead_source_url',
] as const;

export type ApplicationColumn = (typeof APPLICATIONS_CSV_HEADER)[number];
export type ApplicationRow = Record<ApplicationColumn, string>;

export const APPLICATION_STATUSES = ['draft', 'ready', 'applied', 'reply', 'interview', 'offer', 'rejected', 'no-reply', 'withdrawn', 'skipped'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export const FOUND_VIA = ['google', 'wellfound', 'linkedin', 'get-me-hired', 'referral', 'other'] as const;
export const ATS = ['greenhouse', 'ashby', 'lever', 'workday', 'other', 'unknown'] as const;
export const TOUCH = ['choose-order', 'reword'] as const;
/** An outcome, in order: each one is further than the one before. */
export const OUTCOMES = ['reply', 'interview', 'offer'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Where each status may move (§8.4). Closed statuses move nowhere. */
export const APPLICATION_MOVES: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  draft: ['ready', 'skipped'],
  ready: ['applied', 'draft'],
  applied: ['reply', 'interview', 'rejected', 'no-reply', 'withdrawn'],
  reply: ['interview', 'rejected', 'withdrawn'],
  interview: ['offer', 'rejected', 'withdrawn'],
  offer: [],
  rejected: [],
  'no-reply': [],
  withdrawn: [],
  skipped: ['draft'],
};

/** Why a row is marked "Needs review" on import. The row still loads. */
export type ApplicationReview =
  | 'field-count'
  | 'unknown-status'
  | 'unknown-found-via'
  | 'unknown-ats'
  | 'unknown-touch'
  | 'unknown-outcome'
  | 'bad-date'
  | 'bad-count'
  /** The folder isn't a name the app makes (isApplicationFolder), so no files are read or kept for it. */
  | 'bad-folder'
  /** An earlier row in the file names the same folder. */
  | 'shared-folder';

export interface ImportedApplication {
  row: ApplicationRow;
  /** Empty when the row is fine. */
  needsReview: ApplicationReview[];
  /** 1-based row number in the file, counting the header as row 1. */
  rowNumber: number;
  /** Fields past the last column, kept so nothing from the file is lost. */
  extraFields: string[];
}

export type ApplicationsCsvResult =
  | { ok: true; applications: ImportedApplication[] }
  | { ok: false; reason: 'empty' | 'wrong-header'; found: string[] };

const isOneOf = <T extends string>(values: readonly T[], value: string): value is T => (values as readonly string[]).includes(value);

const DATE_COLUMNS = ['created_on', 'applied_on', 'outcome_on', 'next_action_on'] as const;
const COUNT_COLUMNS = ['musts', 'musts_backed', 'lines_changed', 'pages'] as const;

/** True when a date cell is not a real day. `created_on` is required; the other dates may be empty. */
export function hasBadDate(row: ApplicationRow): boolean {
  return DATE_COLUMNS.some((column) => (row[column] || column === 'created_on') && !isDay(row[column]));
}

function review(row: ApplicationRow, fieldCount: number): ApplicationReview[] {
  const reasons: ApplicationReview[] = [];
  if (fieldCount !== APPLICATIONS_CSV_HEADER.length) reasons.push('field-count');
  if (!isOneOf(APPLICATION_STATUSES, row.status)) reasons.push('unknown-status');
  if (row.found_via && !isOneOf(FOUND_VIA, row.found_via)) reasons.push('unknown-found-via');
  if (row.ats && !isOneOf(ATS, row.ats)) reasons.push('unknown-ats');
  if (row.touch && !isOneOf(TOUCH, row.touch)) reasons.push('unknown-touch');
  if (row.outcome && !isOneOf(OUTCOMES, row.outcome)) reasons.push('unknown-outcome');
  if (hasBadDate(row)) reasons.push('bad-date');
  if (COUNT_COLUMNS.some((column) => row[column] !== '' && !/^\d+$/.test(row[column]))) reasons.push('bad-count');
  return reasons;
}

/** Reads `applications.csv` (§11.7). The header must match exactly (spaces around names are allowed). */
export function parseApplicationsCsv(text: string): ApplicationsCsvResult {
  const [header, ...records] = parseCsv(text);
  if (!header) return { ok: false, reason: 'empty', found: [] };
  const found = header.map((name) => name.trim());
  const matches = found.length === APPLICATIONS_CSV_HEADER.length && APPLICATIONS_CSV_HEADER.every((name, index) => found[index] === name);
  if (!matches) return { ok: false, reason: 'wrong-header', found };
  return {
    ok: true,
    applications: records.map((fields, index) => {
      const row = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name, column) => [name, fields[column] ?? ''])) as ApplicationRow;
      return { row, needsReview: review(row, fields.length), rowNumber: index + 2, extraFields: fields.slice(APPLICATIONS_CSV_HEADER.length) };
    }),
  };
}

/** Writes `applications.csv`: the header, then each row, with any extra fields it was read with kept at the end. */
export function writeApplicationsCsv(rows: readonly { row: ApplicationRow; extraFields?: readonly string[] }[], options?: WriteCsvOptions): string {
  return writeCsv([[...APPLICATIONS_CSV_HEADER], ...rows.map(({ row, extraFields }) => [...APPLICATIONS_CSV_HEADER.map((name) => row[name]), ...(extraFields ?? [])])], options);
}

/**
 * An application's folder (§11.1): `<created date>-<company slug>-<role slug>`.
 * When that name is taken (the same job started twice in a day, or names the
 * slug can't spell, which all become "entry"), "-2", "-3" and so on are added,
 * as runs/ does, so two applications never share a folder.
 */
export function applicationFolder(createdOn: string, company: string, role: string, taken: Iterable<string> = []): string {
  const base = `${createdOn}-${slug(company)}-${slug(role)}`;
  const used = new Set(taken);
  let name = base;
  for (let n = 2; used.has(name); n++) name = `${base}-${n}`;
  return name;
}

/** The longest folder name kept: a date, two slugs of at most 40 characters each, and room for "-N". */
export const MAX_FOLDER_LENGTH = 120;
const FOLDER = /^(\d{4}-\d{2}-\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * True for a folder name the app makes (applicationFolder): a real date, then
 * lower-case letters, digits and single dashes, and not too long. Nothing else
 * becomes a storage key, a ZIP entry or a directory name, so a name from a file
 * can't hold a slash, a backslash or "..".
 */
export function isApplicationFolder(name: string): boolean {
  const match = FOLDER.exec(name);
  return match !== null && name.length <= MAX_FOLDER_LENGTH && isDay(match[1] ?? '');
}

/**
 * The folders whose application can hold notes (FR-19.7): a name the app makes,
 * named by exactly one row. Notes are kept in get-me-hired.json by folder (FRD
 * §11.3), so a name two rows share could not say whose they are. The rows are
 * counted here, never read from a review mark: a file marks only the second row
 * of a shared folder.
 */
export function notesFolders(rows: readonly Pick<ApplicationRow, 'folder'>[]): Set<string> {
  const count = new Map<string, number>();
  for (const { folder } of rows) count.set(folder, (count.get(folder) ?? 0) + 1);
  return new Set([...count].filter(([folder, named]) => named === 1 && isApplicationFolder(folder)).map(([folder]) => folder));
}

/**
 * A list of folder names as kept for removed applications (FR-19.8, FRD §11.3):
 * from any value, only the strings that are names the app makes, each once,
 * sorted. Anything else in the value is left out, so a file can't put a name
 * on the list that could never be an application's.
 */
export function folderNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((name): name is string => typeof name === 'string' && isApplicationFolder(name)))].sort();
}

export type MoveResult = { kind: 'ok'; row: ApplicationRow } | { kind: 'refused'; reason: string };

/**
 * The row after the user moves it to `to` (§8.4), on `today` (YYYY-MM-DD).
 * Moving to `applied` sets `applied_on` when it is empty. Reaching `reply`,
 * `interview` or `offer` records the outcome and its date when it is further
 * than the one recorded (FR-19.4): an outcome is never taken back by a later
 * move, since it happened. The row passed in is not changed.
 */
export function moveApplication(row: ApplicationRow, to: ApplicationStatus, today: string): MoveResult {
  if (!isDay(today)) return { kind: 'refused', reason: `"${today}" is not a date.` };
  if (!isOneOf(APPLICATION_STATUSES, row.status)) return { kind: 'refused', reason: `"${row.status}" is not a status this app knows: fix the row first.` };
  if (!APPLICATION_MOVES[row.status].includes(to)) return { kind: 'refused', reason: `An application can't move from ${row.status} to ${to}.` };
  const next: ApplicationRow = { ...row, status: to };
  if (to === 'applied' && !next.applied_on) next.applied_on = today;
  if (isOneOf(OUTCOMES, to)) {
    const was = isOneOf(OUTCOMES, row.outcome) ? OUTCOMES.indexOf(row.outcome) : -1;
    if (OUTCOMES.indexOf(to) > was) {
      next.outcome = to;
      next.outcome_on = today;
    }
  }
  return { kind: 'ok', row: next };
}

/** The cells a move writes (moveApplication). Nothing else of a row changes with a move. */
export const MOVE_CELLS = ['status', 'applied_on', 'outcome', 'outcome_on'] as const satisfies readonly ApplicationColumn[];
export type MoveCells = Pick<ApplicationRow, (typeof MOVE_CELLS)[number]>;

/**
 * One move the user made, kept for a short while so it can be undone (§8.5): which row it was (its folder
 * and the cells that say which application it is), and the four cells a move writes, before and after.
 */
export interface MoveRecord {
  folder: string;
  created_on: string;
  company: string;
  role: string;
  before: MoveCells;
  after: MoveCells;
}

const moveCells = (row: ApplicationRow): MoveCells => ({ status: row.status, applied_on: row.applied_on, outcome: row.outcome, outcome_on: row.outcome_on });

/** The record of a move: the row before it and the row moveApplication gave. */
export function moveRecord(before: ApplicationRow, after: ApplicationRow): MoveRecord {
  return { folder: before.folder, created_on: before.created_on, company: before.company, role: before.role, before: moveCells(before), after: moveCells(after) };
}

/**
 * Undoes one move (§8.5): the inverse of the user's last move on this row, not a move of §8.4's table. It is
 * guarded on the row as it is now: only while this is the row the move was made on, and its four move cells
 * are still what that move left, they go back to what they were before it. So a sent date the move set comes
 * off, and one that was there before stays. Every other cell keeps what it holds now (a next-action date set
 * in the meantime is kept). Null when the row has moved again or been changed since, so Undo can say it
 * can't. The row passed in is not changed.
 */
export function undoMove(row: ApplicationRow, record: MoveRecord): ApplicationRow | null {
  if (row.folder !== record.folder || row.created_on !== record.created_on || row.company !== record.company || row.role !== record.role) return null;
  if (MOVE_CELLS.some((cell) => row[cell] !== record.after[cell])) return null;
  const back: ApplicationRow = { ...row };
  for (const cell of MOVE_CELLS) back[cell] = record.before[cell];
  return back;
}

export type NextActionResult = { kind: 'ok'; row: ApplicationRow; needsReview: ApplicationReview[] } | { kind: 'refused'; reason: string };

/**
 * The application after the user sets its next-action date (FR-19.7) to `day`,
 * on `today` (both YYYY-MM-DD), or clears it with an empty `day`. A date must
 * be a real day, today or later: one already past would be due the moment it is
 * saved. Any status may hold a date, one the app doesn't know included. Only
 * `next_action_on` changes in the row, and the row passed in is not changed.
 *
 * The cell may have come from a file as words that are no date, which marks the
 * row for review ('bad-date'). This change puts the cell right, so the mark goes
 * once no date cell of the row is bad. No other mark is touched.
 */
export function setNextAction(
  application: { row: ApplicationRow; needsReview: readonly ApplicationReview[] },
  day: string,
  today: string,
): NextActionResult {
  if (!isDay(today)) return { kind: 'refused', reason: `"${today}" is not a date.` };
  if (day !== '' && !isDay(day)) return { kind: 'refused', reason: 'That is not a date.' };
  if (day !== '' && day < today) return { kind: 'refused', reason: 'Pick today or a later day.' };
  const row: ApplicationRow = { ...application.row, next_action_on: day };
  const needsReview = hasBadDate(row) ? [...application.needsReview] : application.needsReview.filter((reason) => reason !== 'bad-date');
  return { kind: 'ok', row, needsReview };
}

/**
 * What a row's next-action date is on `today`, for a screen to put in words:
 * none, a day ahead, today, a day already past, or `odd` for a cell from a
 * file that is no real day, which is shown as written and never guessed at.
 */
export type NextAction = { kind: 'none' } | { kind: 'odd'; value: string } | { kind: 'ahead' | 'today' | 'past'; day: string };

export function nextAction(row: ApplicationRow, today: string): NextAction {
  const value = row.next_action_on;
  if (value === '') return { kind: 'none' };
  if (!isDay(value)) return { kind: 'odd', value };
  return { kind: value > today ? 'ahead' : value === today ? 'today' : 'past', day: value };
}

/** Days from `from` to `to`, both YYYY-MM-DD. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * The rows `applied` for at least `days` days, to suggest as `no-reply` (§8.5).
 * A suggestion only: the user confirms each one. A row with no `applied_on`
 * can't be timed, so it is never suggested.
 */
export function noReplySuggestions(rows: readonly ApplicationRow[], today: string, days = 21): ApplicationRow[] {
  return rows.filter((row) => row.status === 'applied' && isDay(row.applied_on) && daysBetween(row.applied_on, today) >= days);
}

/** A name with case and spacing set aside. */
const sameName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
/** Query parameters that only say where a click came from, never which job it is. */
const TRACKING = /^(utm_.*|gh_src|source|src|ref|referrer|referer|fbclid|gclid|mc_cid|mc_eid|lever-source.*|lever-origin)$/i;

/**
 * A posting link with what never names a job set aside, to spot the same
 * posting: the scheme, `www.`, the host's case, a trailing slash, the fragment
 * and tracking parameters. Every other query parameter is kept, in sorted
 * order, since many job sites name the job there (?id=, ?gh_jid=). Text that
 * isn't a web address is compared trimmed, case aside.
 */
function sameLink(url: string): string {
  const text = url.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(withScheme)) return text.toLowerCase();
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return text.toLowerCase();
  const kept = [...parsed.searchParams].filter(([name]) => !TRACKING.test(name)).sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  const query = kept.length > 0 ? `?${new URLSearchParams(kept).toString()}` : '';
  return `${parsed.host.replace(/^www\./, '')}${parsed.pathname.replace(/\/+$/, '')}${query}`;
}

/** Statuses of an application that was sent: applied, and everything after it. */
const SENT = new Set<string>(['applied', 'reply', 'interview', 'offer', 'rejected', 'no-reply', 'withdrawn']);

export interface DuplicateWarnings {
  /** Applications with the same posting link. */
  sameLink: ApplicationRow[];
  /** Applications with the same company and role. */
  sameRole: ApplicationRow[];
  /**
   * How many applications were already sent to this company (applied or later; a draft or a skipped job was
   * never sent): a third or later one is worth a second thought (RESEARCH §10).
   */
  toCompany: number;
}

/** What the list already holds that looks like this new application (FR-19.5). It warns; it never blocks. */
export function duplicateWarnings(rows: readonly ApplicationRow[], next: Pick<ApplicationRow, 'company' | 'role' | 'posting_url'>): DuplicateWarnings {
  const company = sameName(next.company);
  const link = next.posting_url ? sameLink(next.posting_url) : '';
  return {
    sameLink: link ? rows.filter((row) => row.posting_url && sameLink(row.posting_url) === link) : [],
    sameRole: rows.filter((row) => sameName(row.company) === company && sameName(row.role) === sameName(next.role)),
    toCompany: rows.filter((row) => sameName(row.company) === company && SENT.has(row.status)).length,
  };
}

/**
 * The key of the lead an application came from (§11.2), by the lead key's own
 * rule, or null when it names none. A lead the list no longer holds is not an
 * error: the caller looks the key up and may find nothing.
 */
export function applicationLeadKey(row: ApplicationRow): string | null {
  return row.lead_source_url.trim() ? leadKey(row.lead_source_url, row.company) : null;
}

/**
 * The leads an application can be started from (FR-12.10): status `new` or
 * `emailed`, never a sample lead (there are no sample applications), and not
 * yet tied to an application (applicationLeadKey). Newest found first, then in
 * the order given. A lead matched only by an application typed by hand, which
 * names no lead, is still listed: the duplicate guard speaks for that at the
 * form.
 */
export function leadsWithoutApplication(leads: readonly Lead[], rows: readonly ApplicationRow[]): Lead[] {
  const tied = new Set(rows.map(applicationLeadKey));
  return leads
    .filter((lead) => !lead.sample && (lead.status === 'new' || lead.status === 'emailed') && !tied.has(lead.key))
    .sort((a, b) => (a.foundOn < b.foundOn ? 1 : a.foundOn > b.foundOn ? -1 : 0));
}

/**
 * What the New application form starts with from a lead (FR-12.10): its
 * company, its role (empty when it lists none) and its link. The link is the
 * lead's first source, carried only when that source is a hiring post or a
 * community thread and is a web address: a funding lead's source is a news
 * article, not a job post, so the field starts empty (the owner's reading of
 * "carry over the link", 2026-12-03). The user can change every field.
 */
export function fromLead(lead: Pick<Lead, 'company' | 'role' | 'sources'>): { company: string; role: string; link: string } {
  const source = lead.sources[0];
  const carried = source && source.kind !== 'funding' && webAddress(source.url) !== null;
  return { company: lead.company, role: lead.role, link: carried ? source.url : '' };
}

/**
 * The address that ties an application for `company` to this lead, to keep in
 * `lead_source_url`, or '' when the two can't be tied. They are tied only
 * through the lead key (applicationLeadKey), which is made from the address
 * and the company: so the company must still be the lead's, case and spacing
 * aside, and the lead's own key must have been made from its first source (a
 * lead from a file may hold another). Checked against the lead's key itself,
 * so a row made with the result names this lead or no lead, never another.
 */
export function tiedSourceUrl(lead: Pick<Lead, 'key' | 'sources'>, company: string): string {
  const source = lead.sources[0]?.url ?? '';
  return source.trim() !== '' && leadKey(source, company) === lead.key ? source : '';
}

/**
 * The row of an application the user starts (FR-12.1, FR-12.10): a draft, with
 * every cell the user didn't give left empty. `foundVia` is written as the user
 * chose it, started from a lead or not. A lead decides one cell only,
 * `lead_source_url` (tiedSourceUrl), and is never changed.
 */
export function newApplicationRow(input: {
  createdOn: string;
  company: string;
  role: string;
  postingUrl: string;
  foundVia: string;
  folder: string;
  lead?: Pick<Lead, 'key' | 'sources'> | null;
}): ApplicationRow {
  const company = input.company.trim();
  return {
    ...(Object.fromEntries(APPLICATIONS_CSV_HEADER.map((column) => [column, ''])) as ApplicationRow),
    created_on: input.createdOn,
    company,
    role: input.role.trim(),
    posting_url: input.postingUrl,
    found_via: input.foundVia,
    ats: 'unknown',
    status: 'draft',
    folder: input.folder,
    lead_source_url: input.lead ? tiedSourceUrl(input.lead, company) : '',
  };
}
