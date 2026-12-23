// What the app keeps in the browser. Keys are never part of this (FRD §11.1).

import type { Bank } from '@/core/bank';
import { folderNames, type ApplicationReview } from '@/core/applications';
import type { StoredApplication } from '@/core/application-scrub';
import type { BlockEntry } from '@/core/block';
import type { SpendRecord } from '@/core/budget';
import { DEFAULT_DISPLAY, isDisplay, type Display } from './display';
import type { DroppedLead, HuntCheckpointData, HuntResult, HuntStep } from '@/core/hunt';
import type { Lead } from '@/core/lead';
import { DEFAULT_CADENCE, type Cadence } from '@/core/lifecycle';
import { emptyProfile, type Profile } from '@/core/profile';
import type { ProviderId } from '@/core/providers';
import { DEFAULT_RETENTION_DAYS, isValidMonthlyCap, isValidRetentionDays } from '@/core/settings-bounds';
import { DEFAULT_REGIONS, readRegions, regionsChanged, type RegionSwitches } from '@/core/funding-sources';
import { DEFAULT_SOURCES, readSources, type SourceSwitches } from './sources';

/**
 * The newest format this app reads (FRD §11.4). Data is stamped with the version
 * its contents need (`formatVersionFor`), not with this, so data that holds
 * nothing new stays readable by an app that reads only version 1.
 *   1: the hunt's data.
 *   2: also the CV half's data: the fact bank (FR-9.8, FRD D24).
 *   3: a fact bank that holds retired ids (FRD D24). An app that reads only 2 would hand them out again.
 *   4: a run whose report was deleted, by the user (FR-9.5) or by retention (FR-9.7), keeping its name
 *      (FRD D24). An app that reads only 3 would save it without its report's name, and the folder's copy
 *      of the report would come back.
 *   5: an application that holds the user's notes (FR-19.7, FRD D24). An app that reads only 4 would lose
 *      them: an import there replaces the whole entry, and its Save would write get-me-hired.json without them.
 *   6: a list of removed applications (FR-19.8, FRD D24). An app that reads only 5 would bring a removed
 *      application back from a file, and its Save would write get-me-hired.json without the list.
 *   7: an application record that holds a CV version (FR-14.1, FRD D24), told by `cvFolders`, which
 *      storage.ts keeps. An app that reads only 6 would lose the version: its import's "use the backup's"
 *      writes the record again without it.
 *   8: fresh posts switched off, or a lead read from a search preview (FRD D26), told by
 *      `needsPostsFormat`. An app that reads only 7 would save the switch away (its readSources drops
 *      `posts`), turning the searches back on, and would show a preview-read lead with no mark, as if
 *      checked against the post (principle 2).
 *   9: a funding region switched away from its default (FR-10.3, FRD D27), or a stopped hunt whose steps
 *      say no region was on, told by `needsRegionsFormat`. An app that reads only 8 keeps the stored
 *      `fundingRegions` (its reader spreads the saved settings) but never reads it: it would read every
 *      listing, a region the user turned off included, and spend the credit. It has no words for the
 *      `no-region` step either.
 * This is the ceiling for stored data only. Files have their own, FILE_FORMAT_VERSION, below.
 */
export const FORMAT_VERSION = 9;
/**
 * The newest get-me-hired.json this app reads in a backup (FRD §11.4). A file's
 * format_version is 1 or 2, or 5 when it holds application notes, or 6 when it holds the list of removed
 * applications, so that an app that reads less refuses the file and never writes over it. A file never says 3 or
 * 4: bank.json carries its own version, and a deleted report needs none.
 *
 * Or 7 when the backup holds a CV version, as `applications/<folder>/cv.json` (FRD §11.8): an app that reads
 * only 6 would bring the rest in and leave the CVs out without a word, so it refuses the file instead.
 *
 * This is the one ceiling for the files: a backup ZIP and the linked folder both carry cv.json, and both say 7
 * only when they hold one.
 *
 * Or 8 by `needsPostsFormat`: fresh posts switched off (`settings.sources.posts: false`) or a lead whose
 * source carries `readFrom` (FRD D26). An app that reads only 7 would drop both on its next Save.
 *
 * Or 9 by `needsRegionsFormat`: a funding region switched away from its default, written as
 * `settings.funding_regions` (FRD D27). An app that reads only 8 builds the settings field by field, so it
 * would drop the key on its next Save and turn every region back on.
 */
export const FILE_FORMAT_VERSION = 9;
/** A report's file name in `runs/`: `YYYY-MM-DD.md`, or `-2`, `-3` for later hunts that day (FRD §11.1). */
export const REPORT_FILE_NAME = /^\d{4}-\d{2}-\d{2}(?:-\d+)?\.md$/;
export const DEFAULT_DAILY_TARGET = 20;
/**
 * The monthly spending cap a new user starts with, in US dollars at the list
 * price. About 60 hunts at the measured cost of one (core/budget.ts).
 */
export const DEFAULT_MONTHLY_CAP = 2;

export interface Settings {
  /** True once the user has been through the welcome screens (FR-1.2). */
  welcomeDone: boolean;
  /** True while the app shows invented sample leads (FR-1.4). */
  sampleMode: boolean;
  /** How many people to write to in a day (FR-4.14). */
  dailyTarget: number;
  /** The monthly spending cap, in whole US dollars at the list price (FR-10.2, AC-4.13). */
  monthlyCap: number;
  /** Start today's hunt when the app is opened and it hasn't run yet (FR-4.2). Off until the user turns it on. */
  runOnOpen: boolean;
  /** Days the people on closed leads, and run reports, are kept (FR-9.7). */
  retentionDays: number;
  /** Sources switched on or off (FR-10.3). Funding news and fresh posts run only with a Firecrawl key. */
  sources: SourceSwitches;
  /** The regions funding news reads (FR-10.3, FRD D27). Funding reads nothing with every region off. */
  fundingRegions: RegionSwitches;
  /** The local date of the last backup download, for the 7-day reminder (FR-9.2). */
  lastBackupOn: string | null;
  /** Theme and text size (FR-10.5). */
  display: Display;
  cadence: Cadence;
  /** The provider hunts use. Only its name: the key itself is stored apart (see storage.ts). */
  provider: ProviderId | null;
}

export interface HuntCheckpoint extends HuntCheckpointData {
  /** When the hunt started, as a UTC date-time, and the user's local date. */
  at: string;
  date: string;
  provider: ProviderId;
  steps: HuntStep[];
}

export function isHuntCheckpoint(value: unknown): value is HuntCheckpoint {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Partial<HuntCheckpoint>;
  return (
    typeof entry.at === 'string' &&
    typeof entry.date === 'string' &&
    typeof entry.provider === 'string' &&
    Array.isArray(entry.steps) &&
    Array.isArray(entry.leads) &&
    Array.isArray(entry.dropped) &&
    typeof entry.usage === 'object' &&
    entry.usage !== null &&
    (entry.chargedUsd === null || typeof entry.chargedUsd === 'number')
  );
}

export interface RunRecord {
  /** When the hunt finished, as a UTC date-time. */
  at: string;
  /** The user's local date of the hunt. */
  date: string;
  status: HuntResult['status'];
  kept: number;
  dropped: DroppedLead[];
  /** True for a sample hunt, which searched nothing. */
  sample: boolean;
  /** The provider the hunt used. Only its name, never its key. */
  provider?: ProviderId | null;
  /** Why a stopped hunt stopped. */
  problem?: HuntResult['problem'];
  /**
   * What the run cost at the list price, in US dollars (FR-4.13): `null` when its
   * model has no known price. Runs from before the cap, and reports written by
   * the skill, have none.
   */
  listCost?: number | null;
  /** Calls in the run that didn't report their tokens, so `listCost` leaves them out. */
  unreported?: number;
  /** True once the report was deleted under retention (FR-9.7). The counts stay. */
  reportExpired?: boolean;
  /**
   * True once the report was deleted and its name kept (FRD D24): by the user, after deleting a person it
   * still named (FR-9.5), or by retention, with `reportExpired` beside it (FR-9.7). The run keeps
   * `reportName` and has no `report`: the name keeps the folder's copy of the file from coming back as a
   * report of its own, and is never handed to a new report. The counts stay.
   */
  reportDeleted?: true;
  /** The run report (FR-8.1) as Markdown, and its file name in `runs/`. Hunts from before reports have none. */
  report?: string;
  reportName?: string;
}

export interface AppData {
  /** The version the data was stamped with when saved: see `formatVersionFor`. */
  formatVersion: number;
  /** `null` until the user saves a profile for the first time. */
  profile: Profile | null;
  leads: Lead[];
  settings: Settings;
  runs: RunRecord[];
  /** The do-not-contact list (FR-5.7). Kept until the user removes an entry. */
  doNotContact: BlockEntry[];
  /**
   * How many times this record was saved. Set by storage.ts on each save, so a tab
   * holding an older copy can't overwrite a newer one. Never part of a backup.
   */
  revision?: number;
  /**
   * A real hunt that is running, or that stopped partway because its tab closed
   * (FR-4.15). Saved as the hunt goes: what it found and spent so far. A finished
   * hunt clears it, and its cost counts toward the monthly cap until then.
   */
  huntInProgress?: HuntCheckpoint | null;
  /**
   * Model calls made outside a hunt, such as drafting the profile from a CV
   * (FR-3.1), as far as the monthly cap goes (FR-10.2). Only this month's are kept.
   */
  extraSpend?: SpendRecord[];
  /**
   * The fact bank (FRD §6.11, §11.6), or null before the user adds anything to it.
   * Never an empty bank kept for its own sake, so a backup holds no empty bank.json.
   */
  bank?: Bank | null;
  /**
   * The applications list (FR-19.1, §11.7): one row per job the user started.
   * Each one's files are in a record of their own (storage.ts, FRD D24). Always
   * the user's own: there are no sample applications.
   */
  applications?: AppApplication[];
  /**
   * The folder names of applications the user removed (FR-19.8), sorted, there only when not empty. A row, a
   * post or a brief under one of these names is left out when a backup or the linked folder is brought in, and
   * the name is never given to a new application. No name here is the folder of a row or a record held here.
   */
  removedApplications?: string[];
  /**
   * Names the user took off that list again (FR-19.8), sorted, there only when not empty. Only in this browser:
   * never in a file or a backup, and no part of the format version. A file's own list can't put such a name
   * back on the list here, so the file's application can come in; the name leaves once it has. It shares no
   * name with `removedApplications`, and it stays taken for new applications too.
   */
  allowedAgain?: string[];
  /**
   * The folder names of the application records that hold a CV version (FR-14.1, FRD D24), sorted, there only
   * when not empty. It is why the data is stamped 7 (`formatVersionFor`): which records hold a version can't
   * be known in a save without reading every record, each a whole job post. Like `revision`, it is storage's
   * own: saveData works it out from the stored list and what the save does to the records, and never takes a
   * tab's copy, so no change made in a tab can part the list from the records. Nothing outside storage.ts
   * reads it: what a record holds is read from the record. Only in this browser: never in a file or a backup.
   */
  cvFolders?: string[];
  /**
   * In this tab's memory only, never saved: which read of the data this copy was
   * built on (tab-sync.ts), so a copy built before another tab's data was read in
   * can't be written over it.
   */
  tabGeneration?: number;
  /**
   * In this tab's memory only, never saved: for each note typed here, the number of the last edit this copy was made
   * with or after (owed-notes.ts). A change spreads the copy it is made on, so the numbers go with it.
   */
  tabNotes?: Record<string, number>;
}

/** An application row as kept, with what the import found odd about it. */
export interface AppApplication extends StoredApplication {
  /** Empty for a row the app made. */
  needsReview: ApplicationReview[];
  /**
   * The user's own notes (FR-19.7): plain text, cleaned and capped by cleanNotes, kept as written when a person
   * is deleted, and never sent to a model. The property is there only when the notes are not empty.
   */
  notes?: string;
}

/**
 * True when the data needs format 8 (FRD D26): fresh posts switched off, or a lead read from a search preview,
 * among the saved leads or a stopped hunt's (Run again and Dismiss bring those in). Any `readFrom` counts, though
 * the readers keep only 'search-preview': counting more is the stricter side. Sample leads are counted as
 * the rest are: they never carry the mark, so it changes nothing. Used by `formatVersionFor` for stored data and
 * by backupFiles for get-me-hired.json, so both say 8 for the same data.
 */
export function needsPostsFormat(data: { settings?: Pick<Settings, 'sources'>; leads?: readonly Lead[]; huntInProgress?: HuntCheckpoint | null }): boolean {
  // Runs inside the save's transaction, so odd stored data (a lead with no sources list, settings with no
  // sources) must not throw there.
  const marked = (leads: readonly Lead[] | undefined) =>
    (leads ?? []).some((lead) => Array.isArray(lead?.sources) && lead.sources.some((source) => source?.readFrom !== undefined));
  return data.settings?.sources?.posts === false || marked(data.leads) || marked(data.huntInProgress?.leads);
}

/**
 * True when the data needs format 9 (FRD D27): a funding region switched away from its default, or a stopped
 * hunt whose steps say no region was on (an app that reads only 8 has no words for that step). Runs inside
 * the save's transaction, so odd stored data must not throw. Used by `formatVersionFor` for stored data and
 * by backupFiles for get-me-hired.json.
 */
export function needsRegionsFormat(data: { settings?: Pick<Settings, 'fundingRegions'>; huntInProgress?: HuntCheckpoint | null }): boolean {
  const regions = readRegions(data.settings?.fundingRegions);
  const steps = data.huntInProgress?.steps;
  return (regions !== null && regionsChanged(regions)) || (Array.isArray(steps) && steps.some((step) => step?.skipReason === 'no-region'));
}

/**
 * The format version data must be stamped with: 2 once it holds CV data (a
 * bank, an application row, or an application record: `hasRecords`, counted
 * inside the save), else 1 (FRD D24). An app that reads only version 1 then
 * refuses data it would be blind to, and data with nothing new stays as it
 * was. When the last CV data goes, nothing is left that a version 1 app can't
 * read, so 1 is right again. The same holds for 5: when the last note is
 * cleared, the data needs it no longer. And for 6: when the last removed
 * application is allowed again, the list is empty and nothing needs 6. And
 * for 7: when the last CV version is cleared, or goes with its application,
 * storage leaves `cvFolders` out. And for 8: when posts are on again and no lead holds the mark. And for 9:
 * when every region is back at its default and no stopped hunt says no region was on.
 * `allowedAgain` is no part of this: it never leaves the browser.
 */
export function formatVersionFor(
  data: Pick<AppData, 'bank' | 'applications'> & {
    runs?: readonly RunRecord[];
    removedApplications?: readonly string[];
    cvFolders?: readonly string[];
    settings?: Pick<Settings, 'sources' | 'fundingRegions'>;
    leads?: readonly Lead[];
    huntInProgress?: HuntCheckpoint | null;
  },
  hasRecords = false,
): number {
  // An app that reads only 8 would read every funding region, one the user turned off included.
  if (needsRegionsFormat(data)) return 9;
  // An app that reads only 7 would save the posts switch away, and show a preview-read lead as checked.
  if (needsPostsFormat(data)) return 8;
  // An app that reads only 6 writes a record again without its CV version (an import's "use the backup's").
  if ((data.cvFolders?.length ?? 0) > 0) return 7;
  // An app that reads only 5 would bring a removed application back, and save the folder's file without the list.
  if ((data.removedApplications?.length ?? 0) > 0) return 6;
  // An app that reads only 4 would replace the whole entry on an import, and save the folder's file without the notes.
  if (data.applications?.some((application) => application.notes)) return 5;
  // An app that reads only 3 would write the run without its report's name, so the folder's copy would come back.
  if (data.runs?.some((run) => run.reportDeleted)) return 4;
  // An app that reads only 2 reads the bank straight from storage, without readBank, so it would mint ids blind.
  if ((data.bank?.retiredIdHashes?.length ?? 0) > 0) return 3;
  return data.bank || (data.applications?.length ?? 0) > 0 || hasRecords ? 2 : 1;
}

export function emptyData(): AppData {
  return {
    formatVersion: 1,
    profile: null,
    leads: [],
    settings: {
      welcomeDone: false,
      sampleMode: false,
      dailyTarget: DEFAULT_DAILY_TARGET,
      monthlyCap: DEFAULT_MONTHLY_CAP,
      runOnOpen: false,
      retentionDays: DEFAULT_RETENTION_DAYS,
      sources: DEFAULT_SOURCES,
      fundingRegions: DEFAULT_REGIONS,
      cadence: DEFAULT_CADENCE,
      provider: null,
      lastBackupOn: null,
      display: DEFAULT_DISPLAY,
    },
    runs: [],
    doNotContact: [],
  };
}

function isSpendRecord(value: unknown): value is SpendRecord {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Partial<SpendRecord>;
  return (
    typeof entry.date === 'string' &&
    entry.sample === false &&
    (entry.listCost === null || (typeof entry.listCost === 'number' && Number.isFinite(entry.listCost) && entry.listCost >= 0)) &&
    (entry.unreported === undefined || (Number.isInteger(entry.unreported) && entry.unreported >= 0))
  );
}

/** Adds one call's cost to `extraSpend`, and drops entries from before this month. */
export function addExtraSpend(data: AppData, record: SpendRecord): AppData {
  const month = record.date.slice(0, 7);
  return { ...data, extraSpend: [...(data.extraSpend ?? []).filter((entry) => entry.date.slice(0, 7) === month), record] };
}

/** Fills in parts that data saved by an earlier build of the app doesn't have yet. */
export function withDefaults(saved: AppData): AppData {
  const fresh = emptyData();
  // The two lists of folder names (FR-19.8): only names the app makes, and a key only for a list that holds one.
  const { removedApplications: _removed, allowedAgain: _allowed, ...rest } = saved;
  const removed = folderNames(saved.removedApplications);
  const allowed = folderNames(saved.allowedAgain).filter((name) => !removed.includes(name));
  return {
    ...fresh,
    ...rest,
    ...(removed.length > 0 ? { removedApplications: removed } : {}),
    ...(allowed.length > 0 ? { allowedAgain: allowed } : {}),
    profile: saved.profile ? { ...emptyProfile(), ...saved.profile } : null,
    doNotContact: Array.isArray(saved.doNotContact) ? saved.doNotContact : [],
    huntInProgress: isHuntCheckpoint(saved.huntInProgress) ? saved.huntInProgress : null,
    extraSpend: Array.isArray(saved.extraSpend) ? saved.extraSpend.filter(isSpendRecord) : undefined,
    bank: typeof saved.bank === 'object' && saved.bank !== null ? saved.bank : null,
    applications: Array.isArray(saved.applications) ? saved.applications : [],
    settings: {
      ...fresh.settings,
      ...saved.settings,
      // Older data has no display settings, and a bad value falls back to the defaults.
      display: isDisplay(saved.settings?.display) ? saved.settings.display : DEFAULT_DISPLAY,
      monthlyCap: isValidMonthlyCap(saved.settings?.monthlyCap) ? saved.settings.monthlyCap : DEFAULT_MONTHLY_CAP,
      runOnOpen: saved.settings?.runOnOpen === true,
      retentionDays: isValidRetentionDays(saved.settings?.retentionDays) ? saved.settings.retentionDays : DEFAULT_RETENTION_DAYS,
      sources: readSources(saved.settings?.sources) ?? DEFAULT_SOURCES,
      // After the spread, so a bad stored value never passes through: it reads as the default.
      fundingRegions: readRegions(saved.settings?.fundingRegions) ?? DEFAULT_REGIONS,
    },
  };
}
