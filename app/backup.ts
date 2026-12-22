// Backup and restore (FR-9.2, AC-9.2): one ZIP of the agent skill's files.
//
//   profile.md          the profile (FR-3.5)
//   leads.csv           the 17 columns (FRD §11.2)
//   runs/<date>.md      each hunt's report (FR-8.1)
//   bank.json           the fact bank (FR-9.8, §11.6), only when there is one
//   applications.csv    the applications list (§11.7), only when there are any
//   applications/<folder>/posting.md   each application's job post (FR-12.3)
//   applications/<folder>/brief.json   its brief, when it has one (FR-12.5)
//   applications/<folder>/cv.json      its CV version, when it has one (FR-14.1, §11.8)
//   get-me-hired.json   everything the CSV can't hold (§11.3)
//
// Never in a backup: keys (they are stored apart, and this file never sees
// them), and sample leads or sample runs (FR-1.4).
//
// Importing reads only those exact paths and ignores everything else. Every
// address and link from the file is checked again before it is kept, because a
// backup is a file from outside, like any other.

import { applyBlockList, blockEntryText, readBlockLine, sameEntry, type BlockEntry } from '@/core/block';
import { isPlainEmail, isWebUrl } from '@/core/evidence';
import { DROP_REASONS } from '@/core/hunt';
import { cleanNotes, SIGNALS, type Attention, type Contact, type Hook, type Lead, type LeadSource, type Person, type StatusChange } from '@/core/lead';
import { normaliseUrl } from '@/core/lead-key';
import { leadToRow, rowToLead } from '@/core/lead-row';
import { LEAD_STATUSES, parseLeadsCsv, writeLeadsCsv } from '@/core/leads-csv';
import type { Cadence } from '@/core/lifecycle';
import { isValidCadence, isValidDailyTarget, isValidMonthlyCap, isValidRetentionDays, MONTHLY_CAP_RANGE } from '@/core/settings-bounds';
import { looksLikeProfileMd, readProfileMd, writeProfileMd, type Profile } from '@/core/profile';
import { isProviderId } from '@/core/providers';
import { readZip, writeZip, ZipError, type Inflate, type ZipFile } from '@/core/zip';
import { emptyBank, mergedRetired, readBank, writeBank, type Bank } from '@/core/bank';
import { backedIds, cvProblems, namesTheSame, readCv, writeCv, type CvVersion } from '@/core/cv';
import { folderNames, isApplicationFolder, notesFolders, parseApplicationsCsv, writeApplicationsCsv } from '@/core/applications';
import { readPostingMd, writePostingMd, type Posting } from '@/core/posting';
import { checkBriefWithEvidence, evidenceAfterBankChange, readBrief, writeBrief, type Brief } from '@/core/brief';
import { settledLists } from './application-remove';
import { storedCv } from './cv-store';
import { bankRepair, repairedRecord } from './evidence-repair';
import { FILE_FORMAT_VERSION, needsPostsFormat, REPORT_FILE_NAME, type AppApplication, type AppData, type RunRecord } from './data';
import type { ApplicationRecord, RecordChange } from './storage';
import { readRegions, type RegionSwitches } from '@/core/funding-sources';
import { readSources, regionsForFile, sourcesForFile, type SourceSwitches } from './sources';

export const APP_VERSION = '0.1.0';

const PROFILE_PATH = 'profile.md';
const LEADS_PATH = 'leads.csv';
const EXTRAS_PATH = 'get-me-hired.json';
const BANK_PATH = 'bank.json';
const APPLICATIONS_PATH = 'applications.csv';
const POSTING_PATH = /^applications\/([^/]+)\/posting\.md$/;
const BRIEF_PATH = /^applications\/([^/]+)\/brief\.json$/;
const CV_FILE_PATH = /^applications\/([^/]+)\/cv\.json$/;
// Built from the one file-name pattern (data.ts), so the two can't drift apart.
const RUN_PATH = new RegExp(`^runs/(${REPORT_FILE_NAME.source.slice(1, -1)})$`);

/**
 * Whether backupFiles writes each record's cv.json itself, as a backup ZIP does. Left out, it is the linked
 * folder's side: no cv.json is written and no version makes the file say 7. The folder's writer decides each
 * cv.json on its own, by what this browser last settled there, and sets the number by what the folder will
 * hold (folder-write.ts, planCvFiles and planFolderWrite), so a caller that forgets the option can never
 * write a cv.json over a folder's.
 */
export interface VersionsOption {
  versions?: boolean;
}

/** The only paths the files are read from, in a backup ZIP and in the linked folder. Everything else is skipped unread. */
function isBackupPath(name: string): boolean {
  return (
    name === PROFILE_PATH ||
    name === LEADS_PATH ||
    name === EXTRAS_PATH ||
    name === BANK_PATH ||
    name === APPLICATIONS_PATH ||
    RUN_PATH.test(name) ||
    POSTING_PATH.test(name) ||
    BRIEF_PATH.test(name) ||
    CV_FILE_PATH.test(name)
  );
}

/** The extras for one lead in `get-me-hired.json` (§11.3), with the app's other fields. */
interface LeadExtras {
  people: Person[];
  sources: LeadSource[];
  signals: string[];
  tier: string;
  status_history: StatusChange[];
  snooze_until: string | null;
  notes: string;
  about: string;
  location: string;
  hooks: Hook[];
  attention: Attention | null;
}

interface RunExtras {
  at: string;
  date: string;
  status: RunRecord['status'];
  kept: number;
  dropped: RunRecord['dropped'];
  provider: string | null;
  problem: string | null;
  report_name: string | null;
  /** True when the report was deleted under retention (FR-9.7). */
  report_expired?: boolean;
  /** True when the report was deleted, by the user or by retention (FRD D24). report_name stays, and no file is written. */
  report_deleted?: boolean;
  /** The run's cost at the list price in US dollars, for the monthly cap. `null` when the model's price isn't known. */
  list_cost?: number | null;
  unreported?: number;
}

interface Extras {
  format_version: number;
  app_version: string;
  settings: {
    daily_target: number;
    cadence: Cadence;
    monthly_cap: number;
    run_on_open: boolean;
    sources: ReturnType<typeof sourcesForFile>;
    retention_days: number;
    /** Only when a region differs from its default (FRD §11.3, D27); then the file says 9. */
    funding_regions?: RegionSwitches;
  };
  leads: Record<string, LeadExtras>;
  runs: RunExtras[];
  do_not_contact: string[];
  /** The folder names of applications the user removed (FR-19.8, FRD §11.3), sorted. Written only when there are any. */
  removed_applications?: string[];
  /** The user's notes on applications, by folder (FRD §11.3). Written only when some application holds notes. */
  applications?: Record<string, { notes: string }>;
}

/**
 * The notes get-me-hired.json holds, by folder and sorted: only for a folder one row names (notesFolders), since
 * the key could not tell two rows apart. Notes on any other entry stay in the browser and are not written.
 */
function notesByFolder(applications: readonly AppApplication[]): [string, { notes: string }][] {
  const usable = notesFolders(applications.map((application) => application.row));
  return applications
    .flatMap((application): [string, { notes: string }][] => (application.notes && usable.has(application.row.folder) ? [[application.row.folder, { notes: application.notes }]] : []))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * The applications as read from a file, each with the notes the file's get-me-hired.json holds for its folder.
 * Read whatever the file's version says. Anything that is not a string under a folder one row names is left out,
 * and so is an entry no row names (FRD §11.3).
 */
function withFileNotes(applications: AppApplication[], held: unknown): AppApplication[] {
  if (!isObject(held)) return applications;
  const usable = notesFolders(applications.map((application) => application.row));
  return applications.map((application) => {
    const folder = application.row.folder;
    const entry = usable.has(folder) ? held[folder] : null;
    const notes = isObject(entry) && isString(entry.notes) ? cleanNotes(entry.notes) : '';
    return notes ? { ...application, notes } : application;
  });
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The files of a backup. Sample leads and runs are left out (FR-1.4), and there
 * is nothing about keys. The CV files are there only when there is CV data:
 * `bank.json` for a bank, `applications.csv` for rows, and a `posting.md` for
 * every application record, one with no row included, since a backup that
 * leaves stored data out is not a backup. The format version is worked out
 * from what the backup holds (FRD D24), so a backup with no CV data is byte for
 * byte what it was before the CV half. With notes on an application the file
 * says 5 and carries them under `applications`; with none it is byte for byte
 * what it was before notes (FRD §11.4). With removed applications the file says
 * 6 and carries their folder names under `removed_applications`; with none it
 * is byte for byte what it was before (FR-19.8). `allowedAgain` is never
 * written: it belongs to this browser alone. Nor is `cvFolders`.
 *
 * With `versions` (a backup ZIP), each record's CV version is written as its
 * `cv.json` (cvFile), and with one the file says 7; with none, or with
 * `versions` off (the linked folder), every file is byte for byte what it was
 * before CV versions (FRD §11.4).
 */
export function backupFiles(data: AppData, records: readonly ApplicationRecord[] = [], { versions = false }: VersionsOption = {}): ZipFile[] {
  const applications = data.applications ?? [];
  const postings = records.filter((record) => isApplicationFolder(record.folder)).sort((a, b) => (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0));
  const holdsCvData = data.bank != null || applications.length > 0 || postings.length > 0;
  const cvTexts = new Map<string, string>();
  if (versions) {
    for (const record of postings) {
      const file = cvFile(record);
      if (file.kind === 'file') cvTexts.set(record.folder, file.text);
    }
  }
  const leads = data.leads.filter((lead) => !lead.sample);
  const runs = data.runs.filter((run) => !run.sample);
  const notes = notesByFolder(applications);
  const removed = folderNames(data.removedApplications);
  // Written only when a region differs from its default, so a file with default settings keeps its bytes.
  const regions = readRegions(data.settings.fundingRegions);
  const fileRegions = regions ? regionsForFile(regions) : undefined;
  const extras: Extras = {
    // Never 3 or 4: bank.json carries its own version, so an app that reads 2 refuses only the bank (FRD §11.4).
    // 5 with notes, so an app that reads only 4 refuses the file and never writes over it without them.
    // 6 with removed applications, so an app that reads only 5 never brings one back or writes the file without the list.
    // 7 with a cv.json, so an app that reads only 6 never brings the rest in with the CVs left out.
    // 8 with fresh posts off or a lead read from a search preview, so an app that reads only 7 never saves either away.
    format_version: fileRegions ? 9 : needsPostsFormat({ settings: data.settings, leads }) ? 8 : cvTexts.size > 0 ? 7 : removed.length > 0 ? 6 : notes.length > 0 ? 5 : holdsCvData ? 2 : 1,
    app_version: APP_VERSION,
    settings: {
      daily_target: data.settings.dailyTarget,
      cadence: data.settings.cadence,
      monthly_cap: data.settings.monthlyCap,
      run_on_open: data.settings.runOnOpen,
      sources: sourcesForFile(data.settings.sources),
      retention_days: data.settings.retentionDays,
      ...(fileRegions ? { funding_regions: fileRegions } : {}),
    },
    leads: Object.fromEntries(
      leads.map((lead) => [
        lead.key,
        {
          people: lead.people,
          sources: lead.sources,
          signals: lead.signals,
          tier: lead.tier,
          status_history: lead.statusHistory,
          snooze_until: lead.snoozeUntil,
          notes: lead.notes,
          about: lead.about,
          location: lead.location,
          hooks: lead.hooks,
          attention: lead.attention,
        } satisfies LeadExtras,
      ]),
    ),
    runs: runs.map((run) => ({
      at: run.at,
      date: run.date,
      status: run.status,
      kept: run.kept,
      dropped: run.dropped,
      provider: run.provider ?? null,
      problem: run.problem ?? null,
      report_name: run.report && run.reportName ? run.reportName : deletedReport(run) ? run.reportName : null,
      ...(run.listCost !== undefined ? { list_cost: run.listCost } : {}),
      ...(run.unreported !== undefined ? { unreported: run.unreported } : {}),
      ...(run.reportExpired ? { report_expired: true } : {}),
      ...(deletedReport(run) ? { report_deleted: true } : {}),
    })),
    do_not_contact: data.doNotContact.map(blockEntryText),
    ...(removed.length > 0 ? { removed_applications: removed } : {}),
    ...(notes.length > 0 ? { applications: Object.fromEntries(notes) } : {}),
  };

  const files: ZipFile[] = [];
  if (data.profile) files.push({ name: PROFILE_PATH, data: encoder.encode(writeProfileMd(data.profile)) });
  files.push({ name: LEADS_PATH, data: encoder.encode(writeLeadsCsv(leads.map((lead) => leadToRow(lead, data.settings.cadence)))) });
  for (const run of runs) {
    if (run.report && run.reportName) files.push({ name: `runs/${run.reportName}`, data: encoder.encode(run.report) });
  }
  if (data.bank) files.push({ name: BANK_PATH, data: encoder.encode(writeBank(data.bank)) });
  if (applications.length > 0) files.push({ name: APPLICATIONS_PATH, data: encoder.encode(writeApplicationsCsv(applications)) });
  for (const record of postings) {
    files.push({ name: `applications/${record.folder}/posting.md`, data: encoder.encode(writePostingMd(record.posting)) });
    if (record.brief) files.push({ name: `applications/${record.folder}/brief.json`, data: encoder.encode(writeBrief(record.brief)) });
    const cv = cvTexts.get(record.folder);
    if (cv !== undefined) files.push({ name: `applications/${record.folder}/cv.json`, data: encoder.encode(cv) });
  }
  files.push({ name: EXTRAS_PATH, data: encoder.encode(`${JSON.stringify(extras, null, 2)}\n`) });
  return files;
}

/**
 * Whether JSON can carry a value whole: null, text, true or false, a finite number, and lists and plain objects
 * of those. A key of an object that holds `undefined` holds nothing, and JSON leaves it out, so it is carried;
 * in a list, `undefined` or a gap would be written as null, so it is not.
 */
function isPlainJson(value: unknown, path: Set<object> = new Set()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || path.has(value)) return false;
  const plain = Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null;
  if (!plain) return false;
  path.add(value);
  const whole = Array.isArray(value)
    ? Array.from(value).every((item) => isPlainJson(item, path))
    : Object.values(value).every((item) => item === undefined || isPlainJson(item, path));
  path.delete(value);
  return whole;
}

/**
 * A record's CV version as a backup's cv.json:
 * - `none`: the record holds no version.
 * - `file`: the file's text. A version this app reads is written by writeCv, so the same version gives the
 *   same bytes. Something stored there that this app can't read as a version is written as it is held, so a
 *   backup never leaves stored data out and a person can still open it; an import refuses that one file.
 * - `lost`: something is stored there that JSON can't carry whole (IndexedDB can hold a date, a map, a
 *   number too big for JSON). It is not written, and the download says so (cvsNotInBackup). That holds for
 *   a version this app reads too: storedCv reads it through JSON, which turns a date into text and empties a
 *   map, so a field this app doesn't know could pass the read and still not be what is held.
 */
export function cvFile(record: Pick<ApplicationRecord, 'cv'>): { kind: 'none' } | { kind: 'file'; text: string } | { kind: 'lost' } {
  const stored = storedCv(record);
  if (stored.kind === 'none') return { kind: 'none' };
  let whole = false;
  try {
    whole = isPlainJson(record.cv);
  } catch {
    // Nested too deep to walk: not written, and counted.
  }
  if (!whole) return { kind: 'lost' };
  return { kind: 'file', text: stored.kind === 'ok' ? writeCv(stored.cv) : `${JSON.stringify(record.cv, null, 2)}\n` };
}

/**
 * A record's CV version as the linked folder's cv.json (FRD D24, the owner's choice of 2026-12-04): only a
 * version this app reads is written there. Something stored that the app can't read as a version, or that JSON
 * can't carry whole, is `unwritable`: the folder is the working copy, and a cv.json the app can't read is never
 * written over again, so writing one would block every later save of a sound version for that application.
 * The Save says how many it left out.
 */
export function cvForFolder(record: Pick<ApplicationRecord, 'cv'>): { kind: 'none' } | { kind: 'file'; text: string } | { kind: 'unwritable' } {
  const file = cvFile(record);
  if (file.kind === 'none') return file;
  return file.kind === 'file' && storedCv(record).kind === 'ok' ? file : { kind: 'unwritable' };
}

/** How many stored CV versions a backup of these records can't hold (cvFile's `lost`), for the download to say. */
export function cvsNotInBackup(records: readonly ApplicationRecord[]): number {
  return records.filter((record) => isApplicationFolder(record.folder) && cvFile(record).kind === 'lost').length;
}

export function backupZip(data: AppData, now: Date, records: readonly ApplicationRecord[] = []): Uint8Array {
  return writeZip(backupFiles(data, records, { versions: true }), now);
}

export function backupFileName(today: string): string {
  return `get-me-hired-backup-${today}.zip`;
}

/** Why a file couldn't be read as a backup (FRD §10.2). */
export type ImportProblem = 'not-zip' | 'not-backup' | 'newer' | 'damaged' | 'too-big' | 'unsupported';

export interface Incoming {
  profile: Profile | null;
  leads: Lead[];
  runs: RunRecord[];
  settings: { dailyTarget: number; cadence: Cadence; monthlyCap?: number; runOnOpen?: boolean; sources?: SourceSwitches; fundingRegions?: RegionSwitches; retentionDays?: number } | null;
  /** Rows the lenient reader marked "Needs review". */
  needsReview: number;
  /** The backup's do-not-contact list, each line checked (FR-5.7). */
  doNotContact: BlockEntry[];
  /** The backup's fact bank (FR-9.8), or null when it has none or it couldn't be used. */
  bank: Bank | null;
  /**
   * Why the backup's bank.json wasn't used: from a newer version, or damaged. Only
   * the bank is refused, and the rest of the backup still comes in.
   */
  bankProblem: 'newer' | 'damaged' | null;
  /** The backup's applications, each row checked; a folder name the app doesn't make is marked for review. */
  applications: AppApplication[];
  /** The backup's posting.md files, by folder, each read through readPostingMd. */
  postings: { folder: string; posting: Posting }[];
  /** True when applications.csv was there but couldn't be read: its rows are left out, alone. */
  applicationsDamaged: boolean;
  /** posting.md files left out because they couldn't be read, or sit under a folder name the app doesn't make. */
  postingsRefused: number;
  /** The backup's brief.json files, by folder, each read through readBrief (not yet checked against a post). */
  briefs: { folder: string; brief: Brief }[];
  /** brief.json files left out: newer, damaged, repeated, or under a folder name the app doesn't make. */
  briefsRefused: number;
  /** The cv.json files, by folder, each read through readCv (shape only: never checked against a bank here). */
  versions?: { folder: string; cv: CvVersion }[];
  /** cv.json files left out: damaged, repeated, or under a folder name the app doesn't make. */
  versionsRefused?: number;
  /** cv.json files left out because a newer version of the app wrote them. Only those files: the rest comes in. */
  versionsNewer?: number;
  /** The names of report files no entry named, which came in as runs of their own ("loose", written by the skill). */
  looseReports?: string[];
  /** The file's list of removed applications (FR-19.8): only folder names the app makes, each once, sorted. */
  removedApplications?: string[];
}

export type ReadResult = { ok: true; incoming: Incoming } | { ok: false; problem: ImportProblem };

// Reading the JSON: every value is checked for its shape, and anything else is dropped.

const isString = (value: unknown): value is string => typeof value === 'string';
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isDay = (value: unknown): value is string => isString(value) && /^\d{4}-\d{2}-\d{2}$/.test(value);

function readContact(value: unknown): Contact | null {
  if (!isObject(value) || !isString(value.value)) return null;
  if (value.method === 'email') {
    if (!isPlainEmail(value.value)) return null;
    const label = value.label === 'published' || value.label === 'pattern' || value.label === 'guess' ? value.label : 'guess';
    const evidence = isString(value.evidence) ? value.evidence : undefined;
    // "Published" must point at a page (AC-5.3). Without one, it isn't shown as checked.
    const safeLabel = label === 'published' && !(evidence && isWebUrl(evidence)) ? 'guess' : label;
    return { method: 'email', value: value.value, label: safeLabel, ...(evidence && safeLabel !== 'guess' ? { evidence } : {}) };
  }
  if (value.method === 'dm') return { method: 'dm', value: value.value };
  if ((value.method === 'form' || value.method === 'apply') && isWebUrl(value.value)) return { method: value.method, value: value.value };
  return null;
}

function readPerson(value: unknown): Person | null {
  if (!isObject(value) || !isString(value.name)) return null;
  return {
    name: value.name,
    role: isString(value.role) ? value.role : '',
    contacts: Array.isArray(value.contacts) ? value.contacts.flatMap((contact) => readContact(contact) ?? []) : [],
    emailedOn: Array.isArray(value.emailedOn) ? value.emailedOn.filter(isDay) : [],
    followupsSent: Array.isArray(value.followupsSent) ? value.followupsSent.filter(isDay) : [],
  };
}

function readSource(value: unknown): LeadSource | null {
  if (!isObject(value) || !isString(value.url) || !isWebUrl(value.url)) return null;
  const kind = value.kind === 'post' || value.kind === 'funding' || value.kind === 'community' ? value.kind : 'post';
  const readBy = isProviderId(value.readBy) ? value.readBy : undefined;
  // The search preview mark (FRD D26): kept only as written, so a lead read from a preview never loses it.
  const readFrom = value.readFrom === 'search-preview' ? value.readFrom : undefined;
  return { kind, url: value.url, seen: isDay(value.seen) ? value.seen : '', ...(readBy ? { readBy } : {}), ...(readFrom ? { readFrom } : {}) };
}

function readHistory(value: unknown): StatusChange | null {
  if (!isObject(value) || !isString(value.at) || Number.isNaN(Date.parse(value.at))) return null;
  return (LEAD_STATUSES as readonly unknown[]).includes(value.status) ? { status: value.status as Lead['status'], at: value.at } : null;
}

/** Lays the JSON extras over a lead read from its CSV row. The 17 columns stay as the CSV has them. */
function withExtras(lead: Lead, extras: unknown): Lead {
  if (!isObject(extras)) return lead;
  const people = Array.isArray(extras.people) ? extras.people.flatMap((person) => readPerson(person) ?? []) : lead.people;
  const sources = Array.isArray(extras.sources) ? extras.sources.flatMap((source) => readSource(source) ?? []) : lead.sources;
  const history = Array.isArray(extras.status_history) ? extras.status_history.flatMap((change) => readHistory(change) ?? []) : [];
  const hooks = Array.isArray(extras.hooks)
    ? extras.hooks.flatMap((hook) => (isObject(hook) && isString(hook.text) && isString(hook.url) && isWebUrl(hook.url) ? [{ text: hook.text, url: hook.url }] : []))
    : lead.hooks;
  const tier = extras.tier === 'A' || extras.tier === 'B' || extras.tier === 'C' ? extras.tier : lead.tier;
  return {
    ...lead,
    people,
    sources: sources.length > 0 ? sources : lead.sources,
    signals: Array.isArray(extras.signals) ? extras.signals.filter((signal): signal is Lead['signals'][number] => (SIGNALS as readonly unknown[]).includes(signal)) : lead.signals,
    tier,
    statusHistory: history.length > 0 ? history : lead.statusHistory,
    snoozeUntil: isDay(extras.snooze_until) ? extras.snooze_until : null,
    // The user's own text, cleaned and capped as when typed (FR-6.7).
    notes: isString(extras.notes) ? cleanNotes(extras.notes) : lead.notes,
    about: isString(extras.about) ? extras.about : lead.about,
    location: isString(extras.location) ? extras.location : lead.location,
    hooks,
    attention: extras.attention === 'new-signal' || extras.attention === 'back-from-not-now' ? extras.attention : null,
  };
}

function isRunCost(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MONTHLY_CAP_RANGE.max;
}

/** A run whose report was deleted (by the user or by retention), with a name a report file can have; its name is what keeps the file away. */
function deletedReport(run: RunRecord): run is RunRecord & { reportName: string } {
  return run.reportDeleted === true && !run.report && typeof run.reportName === 'string' && RUN_PATH.test(`runs/${run.reportName}`);
}

function readRun(value: unknown, reports: Map<string, string>): RunRecord | null {
  if (!isObject(value) || !isString(value.at) || !isDay(value.date)) return null;
  const status = value.status === 'completed' || value.status === 'cancelled' || value.status === 'failed' ? value.status : null;
  if (!status) return null;
  const reportName = isString(value.report_name) ? value.report_name : null;
  // A deleted report stays deleted, even with its file there: the name is kept, the file is never read. Retention's
  // mark carries report_expired beside it, so History says which.
  const deleted = value.report_deleted === true && reportName !== null && RUN_PATH.test(`runs/${reportName}`);
  const report = reportName && !deleted ? reports.get(reportName) : undefined;
  const provider = isProviderId(value.provider) ? value.provider : null;
  return {
    at: value.at,
    date: value.date,
    status,
    kept: typeof value.kept === 'number' ? value.kept : 0,
    dropped: Array.isArray(value.dropped)
      ? value.dropped.flatMap((drop) =>
          // Only reasons the app knows, so a report can always name them (and nothing extra rides along).
          isObject(drop) && isString(drop.company) && isString(drop.sourceUrl) && (DROP_REASONS as readonly unknown[]).includes(drop.reason)
            ? [{ company: drop.company, reason: drop.reason as RunRecord['dropped'][number]['reason'], sourceUrl: drop.sourceUrl }]
            : [],
        )
      : [],
    sample: false,
    provider,
    // A cost that isn't a sane dollar figure counts as unknown, never as $0 (AC-4.13). No one run
    // can cost more than the highest cap, so a bigger figure is not believed either.
    ...(value.list_cost === undefined ? {} : { listCost: isRunCost(value.list_cost) ? value.list_cost : null }),
    ...(Number.isInteger(value.unreported) && (value.unreported as number) >= 0 ? { unreported: value.unreported as number } : {}),
    ...(deleted ? { reportName, reportDeleted: true as const, ...(value.report_expired === true ? { reportExpired: true } : {}) } : report && reportName ? { report, reportName } : value.report_expired === true ? { reportExpired: true } : {}),
  };
}

/**
 * Settings from a backup, only when every value is in the ranges the app
 * allows: FRD §8.2's delays of 3 to 10 working days, 0 to 3 follow-ups, and a
 * daily target of 1 to 100. Anything else is ignored, so the defaults stay. A
 * huge delay would make every follow-up date take minutes to work out, at every
 * open, which would leave the app stuck for good.
 */
function readSettings(value: unknown): Incoming['settings'] {
  if (!isObject(value) || !isValidDailyTarget(value.daily_target) || !isValidCadence(value.cadence)) return null;
  const sources = readSources(value.sources);
  // All or nothing, as the switches: a bad value leaves the regions here as they are.
  const regions = readRegions(value.funding_regions);
  return {
    dailyTarget: value.daily_target,
    cadence: { followupDelays: [...value.cadence.followupDelays], closeAfter: value.cadence.closeAfter },
    // Older backups have no cap, and one outside 1 to 500 dollars is ignored: the cap set here stays.
    ...(isValidMonthlyCap(value.monthly_cap) ? { monthlyCap: value.monthly_cap } : {}),
    // Only a real true or false. Anything else leaves the setting here as it is.
    ...(typeof value.run_on_open === 'boolean' ? { runOnOpen: value.run_on_open } : {}),
    // Each switch only as a real true or false. Anything else leaves the switches here as they are.
    // An older backup has no funding switch: it comes in on, as in a fresh browser.
    ...(sources ? { sources } : {}),
    ...(regions ? { fundingRegions: regions } : {}),
    ...(isValidRetentionDays(value.retention_days) ? { retentionDays: value.retention_days } : {}),
  };
}

/** Reads a backup ZIP. Only the exact paths above are read. Nothing is saved here. */
export async function readBackup(bytes: Uint8Array, inflate: Inflate): Promise<ReadResult> {
  let files: ZipFile[];
  try {
    files = await readZip(bytes, inflate, isBackupPath);
  } catch (error) {
    if (!(error instanceof ZipError)) return { ok: false, problem: 'damaged' };
    if (/not a ZIP/.test(error.message)) return { ok: false, problem: 'not-zip' };
    if (/too big|too many/.test(error.message)) return { ok: false, problem: 'too-big' };
    if (/compression/.test(error.message)) return { ok: false, problem: 'unsupported' };
    return { ok: false, problem: 'damaged' };
  }
  return readBackupFiles(files);
}

/**
 * Reads the skill's files, from a backup ZIP or a linked folder (FR-9.3): every
 * value is checked the same way, whichever it came from. Only the exact paths
 * of `isBackupPath` count, each application's cv.json among them, and a file
 * that says more than FILE_FORMAT_VERSION is refused as newer.
 */
export function readBackupFiles(given: readonly ZipFile[]): ReadResult {
  const files = given.filter((file) => isBackupPath(file.name));
  const text = (name: string) => {
    const file = files.find((entry) => entry.name === name);
    return file ? decoder.decode(file.data) : null;
  };
  const reports = new Map<string, string>();
  for (const file of files) {
    const match = file.name.match(RUN_PATH);
    if (match?.[1]) reports.set(match[1], decoder.decode(file.data));
  }

  const leadsText = text(LEADS_PATH);
  const profileText = text(PROFILE_PATH);
  const extrasText = text(EXTRAS_PATH);
  const bankText = text(BANK_PATH);
  const applicationsText = text(APPLICATIONS_PATH);
  const postingFiles = files.filter((file) => POSTING_PATH.test(file.name));
  const briefFiles = files.filter((file) => BRIEF_PATH.test(file.name));
  const cvFiles = files.filter((file) => CV_FILE_PATH.test(file.name));
  if (leadsText === null && profileText === null && extrasText === null && bankText === null && applicationsText === null && postingFiles.length === 0) {
    return { ok: false, problem: 'not-backup' };
  }

  let extras: Record<string, unknown> = {};
  if (extrasText !== null) {
    try {
      const parsed: unknown = JSON.parse(extrasText);
      if (!isObject(parsed)) return { ok: false, problem: 'not-backup' };
      extras = parsed;
    } catch {
      return { ok: false, problem: 'damaged' };
    }
    const version = extras.format_version;
    if (typeof version !== 'number' || !Number.isInteger(version)) return { ok: false, problem: 'not-backup' };
    // A newer format is refused (FRD §11.4). Version 2 only adds bank.json, so version 1 needs no migrating.
    // No file is written as 3 or 4; one that says so is read as 2. Notes and the list of removed applications
    // are read whatever the number is, and so is a cv.json. A ZIP and the linked folder have the one ceiling.
    if (version > FILE_FORMAT_VERSION) return { ok: false, problem: 'newer' };
  }

  let leads: Lead[] = [];
  let needsReview = 0;
  if (leadsText !== null) {
    const parsed = parseLeadsCsv(leadsText);
    if (!parsed.ok) {
      if (parsed.reason !== 'empty') return { ok: false, problem: 'not-backup' };
    } else {
      const leadExtras = isObject(extras.leads) ? extras.leads : {};
      leads = parsed.leads.map((imported) => {
        if (imported.needsReview.length > 0) needsReview += 1;
        const lead = rowToLead(imported);
        return withExtras(lead, leadExtras[lead.key]);
      });
    }
  }

  const listed = Array.isArray(extras.runs) ? extras.runs.flatMap((run) => readRun(run, reports) ?? []) : [];
  // Reports with no entry in the JSON (written by the skill) still come in, as completed runs.
  const named = new Set(listed.map((run) => run.reportName));
  const loose: RunRecord[] = [...reports.entries()]
    .filter(([name]) => !named.has(name))
    .map(([name, report]) => {
      const date = name.slice(0, 10);
      return { at: `${date}T00:00:00.000Z`, date, status: 'completed', kept: 0, dropped: [], sample: false, report, reportName: name };
    });

  // The bank is read on its own: a newer or damaged bank.json is refused alone (FRD D24).
  let bank: Bank | null = null;
  let bankProblem: Incoming['bankProblem'] = null;
  if (bankText !== null) {
    const read = readBank(bankText);
    if (read.kind === 'ok') bank = read.bank;
    else bankProblem = read.kind === 'newer' ? 'newer' : 'damaged';
  }

  const cv = readApplications(applicationsText, postingFiles, briefFiles, cvFiles);
  return {
    ok: true,
    incoming: {
      profile: profileText !== null && looksLikeProfileMd(profileText) ? readProfileMd(profileText) : null,
      leads,
      runs: [...listed, ...loose].sort((a, b) => a.at.localeCompare(b.at)),
      looseReports: loose.flatMap((run) => (run.reportName ? [run.reportName] : [])),
      settings: readSettings(extras.settings),
      needsReview,
      doNotContact: Array.isArray(extras.do_not_contact) ? extras.do_not_contact.flatMap((line) => readBlockLine(line, '') ?? []) : [],
      bank,
      bankProblem,
      ...cv,
      applications: withFileNotes(cv.applications, extras.applications),
      removedApplications: folderNames(extras.removed_applications),
    },
  };
}

/** The applications and their posts from a backup: each read and checked on its own, so one bad file is left out alone. */
function readApplications(
  csv: string | null,
  postingFiles: readonly ZipFile[],
  briefFiles: readonly ZipFile[] = [],
  cvFiles: readonly ZipFile[] = [],
): Pick<Incoming, 'applications' | 'postings' | 'applicationsDamaged' | 'postingsRefused' | 'briefs' | 'briefsRefused' | 'versions' | 'versionsRefused' | 'versionsNewer'> {
  const applications: AppApplication[] = [];
  let applicationsDamaged = false;
  if (csv !== null) {
    const parsed = parseApplicationsCsv(csv);
    if (!parsed.ok) applicationsDamaged = true;
    else {
      const seen = new Set<string>();
      for (const { row, extraFields, needsReview } of parsed.applications) {
        const review = [...needsReview];
        // A folder name becomes a storage key and a ZIP entry name, so only one the app makes is used.
        if (!isApplicationFolder(row.folder)) review.push('bad-folder');
        else if (seen.has(row.folder)) review.push('shared-folder');
        seen.add(row.folder);
        applications.push({ row, extraFields, needsReview: review });
      }
    }
  }
  const postings: Incoming['postings'] = [];
  let postingsRefused = 0;
  const posted = new Set<string>();
  for (const file of postingFiles) {
    const folder = file.name.match(POSTING_PATH)?.[1] ?? '';
    // A ZIP may name one file twice: only the first post for a folder is read, as only the first row is used.
    const read = isApplicationFolder(folder) && !posted.has(folder) ? readPostingMd(decoder.decode(file.data)) : null;
    if (read?.kind === 'ok') {
      postings.push({ folder, posting: read.posting });
      posted.add(folder);
    } else postingsRefused += 1;
  }
  // Briefs are read here, capped by readBrief; they are checked against their posts in the merge.
  const briefs: Incoming['briefs'] = [];
  let briefsRefused = 0;
  const briefed = new Set<string>();
  for (const file of briefFiles) {
    const folder = file.name.match(BRIEF_PATH)?.[1] ?? '';
    const read = isApplicationFolder(folder) && !briefed.has(folder) ? readBrief(decoder.decode(file.data)) : null;
    if (read?.kind === 'ok') {
      briefs.push({ folder, brief: read.brief });
      briefed.add(folder);
    } else briefsRefused += 1;
  }
  // CV versions are read here by readCv, which checks the shape only. A newer one is left out on its own and
  // counted apart, so the user is told to update; nothing else in the backup is refused for it.
  const versions: NonNullable<Incoming['versions']> = [];
  let versionsRefused = 0;
  let versionsNewer = 0;
  const versioned = new Set<string>();
  for (const file of cvFiles) {
    const folder = file.name.match(CV_FILE_PATH)?.[1] ?? '';
    const read = isApplicationFolder(folder) && !versioned.has(folder) ? readCv(decoder.decode(file.data)) : null;
    if (read?.kind === 'ok') {
      versions.push({ folder, cv: read.cv });
      versioned.add(folder);
    } else if (read?.kind === 'newer') versionsNewer += 1;
    else versionsRefused += 1;
  }
  return { applications, postings, applicationsDamaged, postingsRefused, briefs, briefsRefused, versions, versionsRefused, versionsNewer };
}

export interface ApplicationsMerge {
  /** Applications from the backup that this browser didn't have. */
  added: number;
  /** Applications that were the same here, byte for byte. */
  same: number;
  /** Applications that differ from this browser's, kept as this browser has them. */
  kept: number;
  /** Applications that differed and were replaced by the backup's, as the user chose. */
  replaced: number;
  /** Job posts with no row in the backup that were brought in all the same. */
  orphans: number;
  /** Rows and files left out because they couldn't be read, and briefs with no post to check them against. */
  refused: number;
  /** Brief items brought in whose quote the post doesn't hold: marked for review, never shown as checked. */
  marked: number;
  /**
   * Strengths set back to undecided because a link they rested on didn't hold: a fact the bank in force lacks
   * or holds as not for CVs, or, across a bank that came whole from elsewhere, a fact whose words differ there.
   */
  reset: number;
  /** Applications already here, with no notes, that took the file's notes (FR-19.7). */
  notesTaken: number;
  /**
   * Folder names whose row, post or brief was left out because the name is on the list of removed applications
   * (FR-19.8), sorted. Matched by folder name only, so another application under that name is left out too: the
   * user is told.
   */
  removedLeftOut: string[];
  /** CV versions brought in: with an application that came in, or for one held here that had no version. */
  versions: number;
  /** This browser's CV versions written over by the backup's, as the user chose. One this app couldn't read counts too. */
  versionsReplaced: number;
  /**
   * Of the versions brought in or written over, those to check before use (versionToCheck): cvProblems finds
   * something against the bank in force, or the version was made against a bank or a brief that reads
   * differently from the one it now stands beside. Said to the user; nothing stored says so afterwards.
   */
  versionsToCheck: number;
  /** cv.json files left out because a newer version of the app wrote them. */
  versionsNewer: number;
}

const rowBytes = (application: Pick<AppApplication, 'row' | 'extraFields'>) => writeApplicationsCsv([application]);
const postingBytes = (posting: Posting | undefined) => (posting ? writePostingMd(posting) : null);
const reviewCount = (brief: Brief | undefined) => (brief ? [...brief.requirements, ...brief.knockouts].filter((item) => item.needsReview).length : 0);

type TakenRecord = { folder: string; posting: Posting; brief?: Brief; cv?: CvVersion; writtenAt?: number };
/** The backup's version for a record held here with none: it comes in whatever else is decided, over the copy read. */
type VersionToAdd = { folder: string; readAt: number; cv: CvVersion; beside: Brief | undefined };
type RecordState =
  | { state: 'none' | 'refused' }
  | { state: 'same'; add?: VersionToAdd }
  | { state: 'new'; record: TakenRecord }
  /** `over`: the record holds a version of its own that the backup's would be written over. */
  | { state: 'differ'; record: TakenRecord; add?: VersionToAdd; over: boolean };

/**
 * The backup's applications brought in by folder (FRD D24). A folder this
 * browser doesn't hold comes in with its post and brief. A folder it holds is
 * "same" when the row, the post and the brief are the same bytes, and a backup
 * with no brief.json for it is no difference; otherwise this browser's is kept
 * unless the user chose the backup's. Every brief brought in, and every brief
 * kept under a post that changed, is checked against its post (checkBrief):
 * a quote the post doesn't hold is marked, never shown as checked. A brief with
 * no post anywhere is refused. Rows whose folder can't be used, or that share
 * one, come in as they are, marked for review, with no files. Nothing this
 * browser holds is dropped.
 *
 * Notes follow the lead rule in every case that ends with an entry held here
 * (FR-19.7): this browser's notes are kept when it has any, also when the user
 * chose the backup's copy; the file's are taken only when this browser has
 * none, and only for a folder one row names here (notesFolders). Notes are no
 * part of "differs".
 *
 * Every row, post and brief under a folder name in `removed` is left out and
 * its name listed in the summary (FR-19.8): the user removed that application,
 * and a file never brings it back. The caller gives only names this browser
 * holds no row and no record for, so nothing held here is hidden by the list.
 *
 * A CV version (a ZIP's cv.json) follows its record, by the owner's choices of
 * 2026-12-04 (FRD D24):
 * - it comes in with an application that comes in;
 * - for a record held here with no version it comes in too, tick or no tick,
 *   and that alone is no difference (as with notes): nothing of the user's is
 *   written over. It is set through `versions`, over the copy of the record
 *   read, so a record that moved since refuses the whole save;
 * - where both hold one and the bytes differ, or this browser holds one it
 *   can't read, that is a difference: this browser's is kept unless the user
 *   chose the backup's, and then the backup's is written over it, with no undo;
 * - a backup with no cv.json for a folder never takes this browser's away.
 * A version is stored as readCv gave it, never repaired and never refused for
 * what cvProblems finds: it is the user's own file coming back. Those to check
 * are counted for the message. A folder is never named in both `versions` and
 * `create` or `replace`.
 */
export function mergeApplications(
  current: readonly AppApplication[],
  held: readonly ApplicationRecord[],
  incoming: Pick<Incoming, 'applications' | 'postings' | 'briefs' | 'applicationsDamaged' | 'postingsRefused' | 'briefsRefused' | 'versions' | 'versionsRefused' | 'versionsNewer'>,
  {
    replace,
    bank = { skills: [], facts: [] },
    madeAgainst = null,
    removed = new Set(),
    versionBanks = { inForce: null, theirs: null },
  }: {
    /** Whether the user chose the backup's copy where an application differs. */
    replace: boolean;
    /** The bank as merged: a brief's skills are found again from it, and its evidence read against its facts. */
    bank?: Pick<Bank, 'skills' | 'facts'>;
    /**
     * The banks each brief's evidence was made against (FRD D24): the backup's for a brief it brings (null when
     * it carries no usable bank: then nothing vouches for its ids), and this browser's for one held here. A link
     * is kept only to a fact with the same words in that bank and in `bank`. Left out, both are `bank`.
     */
    madeAgainst?: { theirs: Pick<Bank, 'facts'> | null; held: Pick<Bank, 'facts'> | null } | null;
    /** The folder names of removed applications in force for this merge (FR-19.8). */
    removed?: ReadonlySet<string>;
    /**
     * The whole banks a version is read against (versionToCheck): the one in force once the merge lands, and
     * the backup's own (null when it carried none this app could use). Left out, every version taken is
     * counted to check.
     */
    versionBanks?: { inForce: Bank | null; theirs: Bank | null };
  },
): { applications: AppApplication[]; change: RecordChange; summary: ApplicationsMerge } {
  const applications = [...current];
  const summary: ApplicationsMerge = {
    added: 0,
    same: 0,
    kept: 0,
    replaced: 0,
    orphans: 0,
    refused: incoming.postingsRefused + incoming.briefsRefused + (incoming.versionsRefused ?? 0) + (incoming.applicationsDamaged ? 1 : 0),
    marked: 0,
    reset: 0,
    notesTaken: 0,
    removedLeftOut: [],
    versions: 0,
    versionsReplaced: 0,
    versionsToCheck: 0,
    versionsNewer: incoming.versionsNewer ?? 0,
  };
  const leftOut = new Set<string>();
  // The folders one row names here, before anything comes in: the file's notes go only to such an entry, since
  // with two rows on a folder here they could be either's. Notes an entry already holds stay whatever its folder.
  const holdsNotes = notesFolders(current.map((application) => application.row));
  /** The entry to hold for an application already here: the notes typed here, else the file's. */
  const withNotesOf = (entry: AppApplication, mine: AppApplication, theirs: AppApplication): AppApplication => {
    const notes = mine.notes || (holdsNotes.has(mine.row.folder) ? theirs.notes : '') || '';
    if (!mine.notes && notes) summary.notesTaken += 1;
    if ((entry.notes ?? '') === notes) return entry;
    const { notes: _other, ...rest } = entry;
    return notes ? { ...rest, notes } : rest;
  };
  const create: NonNullable<RecordChange['create']> = [];
  const replaceRecords: NonNullable<RecordChange['replace']> = [];
  const heldRecord = new Map(held.map((record) => [record.folder, record]));
  const theirPosting = new Map(incoming.postings.map(({ folder, posting }) => [folder, posting]));
  const theirBrief = new Map(incoming.briefs.map(({ folder, brief }) => [folder, brief]));
  const theirCv = new Map((incoming.versions ?? []).map(({ folder, cv }) => [folder, cv]));
  const versions: NonNullable<RecordChange['versions']> = [];
  // Counted only for records actually taken (see take): a check here may be for one that is kept as it is.
  const resets = new Map<Brief, number>();
  const NO_FACTS = { facts: [] };
  const fromBackup = madeAgainst ? (madeAgainst.theirs ?? NO_FACTS) : bank;
  const fromHere = madeAgainst ? (madeAgainst.held ?? NO_FACTS) : bank;
  const check = (brief: Brief, post: string, from: Pick<Bank, 'facts'>) => {
    const across = brief.evidence ? evidenceAfterBankChange(brief.evidence, from, bank, 'replace') : null;
    const checked = checkBriefWithEvidence(across ? { ...brief, evidence: across.evidence } : brief, post, bank);
    resets.set(checked.brief, checked.reset + (across?.reset ?? 0));
    return checked.brief;
  };

  /** What the backup's post and brief for a folder do to the record held here. */
  const recordFor = (folder: string): RecordState => {
    const posting = theirPosting.get(folder);
    const brief = theirBrief.get(folder);
    const cv = theirCv.get(folder);
    const mine = heldRecord.get(folder);
    if (!posting && !brief && !cv) return { state: 'none' };
    if (!mine) {
      // A brief is checked against its post, and a record is its post first: with no post anywhere, neither a
      // brief nor a CV version can be kept.
      if (!posting) return { state: 'refused' };
      return { state: 'new', record: { folder, posting, ...(brief ? { brief: check(brief, posting.text, fromBackup) } : {}), ...(cv ? { cv } : {}) } };
    }
    const post = posting ?? mine.posting;
    const theirs = brief ? check(brief, post.text, fromBackup) : undefined;
    const samePost = !posting || postingBytes(posting) === postingBytes(mine.posting);
    // No brief.json in the backup is no difference: the brief held here is never taken away.
    const sameBrief = !theirs || (mine.brief !== undefined && writeBrief(theirs) === writeBrief(mine.brief));
    // The version: none in the backup changes nothing; one for a record with none is added; the same bytes are
    // the same; anything else held here, one this app can't read included, is a difference.
    const held = storedCv(mine);
    const add: VersionToAdd | undefined = cv && held.kind === 'none' ? { folder, readAt: mine.writtenAt, cv, beside: mine.brief } : undefined;
    const over = cv !== undefined && held.kind !== 'none' && !(held.kind === 'ok' && writeCv(held.cv) === writeCv(cv));
    if (samePost && sameBrief && !over) return { state: 'same', ...(add ? { add } : {}) };
    const kept = theirs ?? (mine.brief ? check(mine.brief, post.text, fromHere) : undefined);
    // Built from this copy: the save refuses it if the record moved since (a brief saved in another tab).
    // The backup's version rides on the record when it is to be added or written over; the same one, or none,
    // leaves the stored one where it is.
    const record: TakenRecord = { folder, posting: post, ...(kept ? { brief: kept } : {}), ...(cv && (add || over) ? { cv } : {}), writtenAt: mine.writtenAt };
    return { state: 'differ', record, ...(add ? { add } : {}), over };
  };
  /**
   * Whether a version taken is to be checked before use, beside the brief its record will hold:
   * - cvProblems finds something against the bank in force (no bank is the empty bank);
   * - the backup carried no bank this app could use, or something the version names reads differently in
   *   the backup's bank and the bank in force, or one lacks it (namesTheSame). When the bank in force is the
   *   backup's own, added, replaced or the same, they read the same and this never counts;
   * - a line says it backs a requirement that the backup's brief and the brief in force don't both hold with
   *   the same words. Requirement ids are q1, q2, ... in every brief, so an id alone says nothing.
   */
  const versionToCheck = (cv: CvVersion, folder: string, beside: Brief | undefined): boolean => {
    const inForce = versionBanks.inForce ?? emptyBank();
    if (cvProblems(cv, inForce).length > 0) return true;
    if (!versionBanks.theirs || !namesTheSame(cv, versionBanks.theirs, inForce)) return true;
    const theirs = theirBrief.get(folder);
    return backedIds(cv).some((id) => {
      const made = theirs?.requirements.find((requirement) => requirement.id === id);
      const now = beside?.requirements.find((requirement) => requirement.id === id);
      return !made || !now || made.quote !== now.quote || made.kind !== now.kind;
    });
  };
  const countVersion = (cv: CvVersion, folder: string, beside: Brief | undefined, over: boolean) => {
    if (over) summary.versionsReplaced += 1;
    else summary.versions += 1;
    if (versionToCheck(cv, folder, beside)) summary.versionsToCheck += 1;
  };
  const take = (into: typeof create, record: TakenRecord, over = false) => {
    into.push(record);
    summary.marked += reviewCount(record.brief);
    summary.reset += record.brief ? (resets.get(record.brief) ?? 0) : 0;
    if (record.cv) countVersion(record.cv, record.folder, record.brief, over);
  };
  /** For a record held here that this merge does not write over: the backup's version, when it holds none. */
  const addToHeld = (record: RecordState) => {
    const add = record.state === 'same' || record.state === 'differ' ? record.add : undefined;
    if (!add) return;
    versions.push({ folder: add.folder, readAt: add.readAt, cv: add.cv });
    countVersion(add.cv, add.folder, add.beside, false);
  };

  const rowFolders = new Set<string>();
  for (const theirs of incoming.applications) {
    const folder = theirs.row.folder;
    // A removed application stays removed: every row under its name, a repeat included, and its files below.
    if (removed.has(folder)) {
      leftOut.add(folder);
      continue;
    }
    const usable = !theirs.needsReview.includes('bad-folder') && !theirs.needsReview.includes('shared-folder');
    if (!usable) {
      // Kept as it came, with no files, unless the same row is already here.
      if (applications.some((mine) => rowBytes(mine) === rowBytes(theirs))) summary.same += 1;
      else {
        applications.push(theirs);
        summary.added += 1;
      }
      continue;
    }
    rowFolders.add(folder);
    const mineIndex = applications.findIndex((mine) => mine.row.folder === folder);
    const record = recordFor(folder);
    if (record.state === 'refused') summary.refused += 1;
    if (mineIndex === -1 && !heldRecord.has(folder)) {
      applications.push(theirs);
      if (record.state === 'new') take(create, record.record);
      summary.added += 1;
      continue;
    }
    const mine = applications[mineIndex];
    const sameRow = mine !== undefined && rowBytes(mine) === rowBytes(theirs);
    const sameRecord = record.state === 'none' || record.state === 'same' || record.state === 'refused';
    const replaced = !(sameRow && sameRecord) && replace;
    // Same, kept or replaced: the entry held here ends with this browser's notes, or the file's when it has none.
    if (mine !== undefined) applications[mineIndex] = withNotesOf(replaced ? theirs : mine, mine, theirs);
    if (sameRow && sameRecord) {
      summary.same += 1;
      addToHeld(record);
    } else if (!replace) {
      summary.kept += 1;
      addToHeld(record);
    } else {
      if (mine === undefined) applications.push(theirs);
      if (record.state === 'differ') take(replaceRecords, record.record, record.over);
      else if (record.state === 'new') take(create, record.record);
      // Only the row differed: the record stays as it is, and a version it lacks still comes in.
      else addToHeld(record);
      summary.replaced += 1;
    }
  }

  // Posts and briefs with no row in the backup: kept too, since stored data is never left out (FRD D24).
  for (const folder of new Set([...theirPosting.keys(), ...theirBrief.keys(), ...theirCv.keys()])) {
    if (rowFolders.has(folder)) continue;
    if (removed.has(folder)) {
      leftOut.add(folder);
      continue;
    }
    const record = recordFor(folder);
    if (record.state === 'refused') summary.refused += 1;
    else if (record.state === 'new') {
      take(create, record.record);
      summary.orphans += 1;
    } else if (record.state === 'same') {
      summary.same += 1;
      addToHeld(record);
    } else if (record.state === 'differ') {
      if (!replace) {
        summary.kept += 1;
        addToHeld(record);
      } else {
        take(replaceRecords, record.record, record.over);
        summary.replaced += 1;
      }
    }
  }
  summary.removedLeftOut = [...leftOut].sort();
  return { applications, change: { create, replace: replaceRecords, ...(versions.length > 0 ? { versions } : {}) }, summary };
}

/**
 * What bringing files in answers. `saved` is false when nothing was brought in: another tab saved first or storage
 * failed, or, with `notRead`, what this browser holds couldn't be read, so nothing was merged at all. A caller that
 * passes over `notRead` still finds `saved` false, never "added".
 */
export type ImportOutcome = (MergeSummary & { saved: boolean }) | { saved: false; notRead: true };

export interface MergeSummary {
  added: number;
  /** Leads already here. This browser's status, marks and notes were kept. */
  alreadyHere: number;
  profile: 'added' | 'replaced' | 'kept' | 'none';
  /** Runs added; a run whose report was deleted elsewhere (by the user or by retention) is not counted as a report added. */
  runsAdded: number;
  /**
   * Report files no entry named that were left out because a deleted report here keeps their name (FRD D24), by
   * name, sorted. Matched by file name only, so another report under that name is left out too: the user is told.
   */
  reportsKeptAway: string[];
  needsReview: number;
  /** Leads left out because the do-not-contact list blocks their domain. */
  blocked: number;
  /**
   * The fact bank: `same` when the backup's is this browser's, byte for byte;
   * `kept` when they differ and the user kept theirs; `newer` and `damaged` when
   * the backup's bank.json was refused.
   */
  bank: 'added' | 'replaced' | 'kept' | 'same' | 'none' | 'newer' | 'damaged';
  applications: ApplicationsMerge;
}

/**
 * Brings a backup into the data already here, by lead key (FR-6.8). A lead in
 * both keeps this browser's status, emailed marks and notes, and only gains the
 * history entries and sources it didn't have, so nothing moves backwards. The
 * profile is replaced only when the user says so, and so is the fact bank: two
 * banks that differ are never merged or picked between by the app (FRD D24).
 */
/** Two banks are the same bank when they differ only in their retired lists, which merge on their own. */
const withoutRetired = (bank: Bank): Bank => {
  const { retiredIdHashes: _list, ...rest } = bank;
  return rest;
};

export function mergeBackup(
  current: AppData,
  incoming: Incoming,
  replaceProfile: boolean,
  replaceBank = false,
  /** The application records this browser holds, and whether the user chose the backup's where they differ. */
  applicationsHeld: { records: readonly ApplicationRecord[]; replace: boolean } = { records: [], replace: false },
): { data: AppData; summary: MergeSummary; records: RecordChange } {
  const byKey = new Map(current.leads.map((lead) => [lead.key, lead]));
  let added = 0;
  let alreadyHere = 0;
  for (const lead of incoming.leads) {
    const mine = byKey.get(lead.key);
    if (!mine) {
      byKey.set(lead.key, lead);
      added += 1;
      continue;
    }
    alreadyHere += 1;
    const seenHistory = new Set(mine.statusHistory.map((change) => `${change.status}|${change.at}`));
    const seenSources = new Set(mine.sources.map((source) => normaliseUrl(source.url)));
    byKey.set(lead.key, {
      ...mine,
      statusHistory: [...mine.statusHistory, ...lead.statusHistory.filter((change) => !seenHistory.has(`${change.status}|${change.at}`))].sort(
        (a, b) => a.at.localeCompare(b.at),
      ),
      sources: [...mine.sources, ...lead.sources.filter((source) => !seenSources.has(normaliseUrl(source.url)))],
    });
  }

  // The block list only grows on import: entries are added, never removed (FRD §13.2).
  const doNotContact = [...current.doNotContact, ...incoming.doNotContact.filter((entry) => !current.doNotContact.some((known) => sameEntry(known, entry)))];
  // Then it applies to every lead, the backup's included, so a blocked entry never comes back (FR-5.7).
  let blocked = 0;
  const leads = [...byKey.values()].flatMap((lead) => {
    const result = applyBlockList(lead, doNotContact);
    if (result.kind === 'drop') {
      blocked += 1;
      return [];
    }
    return [result.lead];
  });

  const knownRuns = new Set(current.runs.map((run) => run.at));
  // A file no entry names, under a name a deleted report here keeps, is that report coming back: it stays out. This
  // happens on the first Save after a delete, when the folder's get-me-hired.json doesn't name the file yet (FRD D24).
  const keptAway = new Set(current.runs.flatMap((run) => (run.reportDeleted && run.reportName ? [run.reportName] : [])));
  const loose = new Set(incoming.looseReports ?? []);
  const isKeptAway = (run: RunRecord) => !knownRuns.has(run.at) && run.reportName !== undefined && loose.has(run.reportName) && keptAway.has(run.reportName);
  const reportsKeptAway = [...new Set(incoming.runs.filter(isKeptAway).flatMap((run) => (run.reportName ? [run.reportName] : [])))].sort();
  const newRuns = incoming.runs.filter((run) => !knownRuns.has(run.at) && !isKeptAway(run));
  const fresh = current.leads.length === 0 && current.profile === null && current.runs.length === 0;
  const profile =
    incoming.profile === null ? 'none' : current.profile === null ? 'added' : replaceProfile ? 'replaced' : 'kept';
  const mine = current.bank ?? null;
  const bank: MergeSummary['bank'] =
    incoming.bankProblem ??
    (incoming.bank === null
      ? 'none'
      : mine === null
        ? 'added'
        : writeBank(withoutRetired(mine)) === writeBank(withoutRetired(incoming.bank))
          ? 'same'
          : replaceBank
            ? 'replaced'
            : 'kept');

  const mergedBank = bank === 'added' || bank === 'replaced' ? incoming.bank : mine;
  // The list of removed applications in force (FR-19.8): this browser's, and the file's names for applications
  // this browser doesn't hold and didn't allow again. A name with a row or a record here is never in force: a
  // file's list deletes nothing, and a held application is never hidden by a list.
  const heldBefore = new Set([...(current.applications ?? []).map((application) => application.row.folder), ...applicationsHeld.records.map((record) => record.folder)]);
  const allowedAgain = new Set(current.allowedAgain ?? []);
  const removed = new Set([
    ...(current.removedApplications ?? []).filter((name) => !heldBefore.has(name)),
    ...(incoming.removedApplications ?? []).filter((name) => !heldBefore.has(name) && !allowedAgain.has(name)),
  ]);
  const apps = mergeApplications(current.applications ?? [], applicationsHeld.records, incoming, {
    replace: applicationsHeld.replace,
    bank: { skills: mergedBank?.skills ?? [], facts: mergedBank?.facts ?? [] },
    // A refused bank.json vouches for nothing (incoming.bank is null then).
    madeAgainst: { theirs: incoming.bank, held: mine },
    removed,
    // Worked out here, against the bank as merged, in the step that builds the change.
    versionBanks: { inForce: mergedBank ?? null, theirs: incoming.bank },
  });
  // What this browser holds once the save lands: a name allowed again leaves that list when its application is back.
  const heldAfter = new Set([...heldBefore, ...apps.applications.map((application) => application.row.folder), ...(apps.change.create ?? []).map((record) => record.folder)]);

  // A bank that came whole from the backup: every record held here and not written from the backup in this
  // save has its evidence read across it, in the same transaction (FRD D24). Counted from the records as read.
  let records = apps.change;
  if ((bank === 'added' || bank === 'replaced') && incoming.bank) {
    const skip = new Set([...(apps.change.create ?? []), ...(apps.change.replace ?? [])].map((record) => record.folder));
    const before = mine ?? { facts: [] };
    records = { ...apps.change, ...bankRepair(before, incoming.bank, { across: 'replace', skip }) };
    for (const record of applicationsHeld.records) apps.summary.reset += repairedRecord(record, before, incoming.bank, { across: 'replace', skip })?.reset ?? 0;
  }

  const merged: AppData = {
    ...current,
    applications: apps.applications,
    profile: profile === 'added' || profile === 'replaced' ? incoming.profile : current.profile,
    // Whichever bank stays, it never hands out an id either bank retired or this one held (FRD D24).
    bank: mergedBank && incoming.bank ? mergedRetired(mine, incoming.bank, mergedBank) : mine,
    leads,
    doNotContact,
    runs: [...current.runs, ...newRuns].sort((a, b) => a.at.localeCompare(b.at)),
    // Settings come in only to a fresh browser, so a backup never quietly changes them.
    settings: fresh && incoming.settings ? { ...current.settings, ...incoming.settings } : current.settings,
  };
  return {
    records,
    data: settledLists(merged, removed, heldAfter),
    summary: { added, alreadyHere, profile, runsAdded: newRuns.filter((run) => !run.reportDeleted).length, reportsKeptAway, needsReview: incoming.needsReview, blocked, bank, applications: apps.summary },
  };
}

