// Saving to a linked folder (FR-9.3), the writing side. It runs only when the
// user clicks Save, and is built so the folder never loses anything:
//
// - The folder is read again and merged in first (mergeBackup's rules), so rows
//   the skill added since the last read are kept. A folder the app can't read
//   (a damaged or unknown file, or a newer format) is never written over.
// - A row the app can't hold in full (rowLosesData), a second row with the same
//   key, and every row of a lead the app doesn't have keep every cell's text as
//   the file has it (not every byte: the formula guard, D25, is added where a
//   value needs it). Only rows of leads on the do-not-contact list are taken out.
// - Before the first save of each day, the folder's files are copied to
//   .get-me-hired/backups/<date>/, and every file a save writes over is copied
//   there first (beside the first copy when it differs). After a save that made a new one, only the
//   14 newest complete day folders are kept (pruneBackups).
// - The app deletes in the user's folder in two places only, both inside
//   .get-me-hired/backups/ and both through isOurDayFolder (a day-named folder
//   directly there, holding .complete): pruneBackups, which removes whole old day
//   folders, and clearCopies (app/folder-clear.ts), which removes single copied
//   files that hold a deleted person, by the exact names isDeletableCopy allows.
// - A report is never overwritten: one with the same name but other words is
//   saved under the next free name, <date>-2.md and so on.
// - The files are the export's files (backupFiles): no sample data, no keys.
// - Each file is written through createWritable, which changes the file only
//   when the new copy is complete. New reports go first and get-me-hired.json
//   last, so a failure partway leaves every file either old or new, never torn.

import { applyBlockList } from '@/core/block';
import { writeCsv } from '@/core/csv';
import { leadToRow, rowLosesData, rowToLead } from '@/core/lead-row';
import { LEADS_CSV_HEADER, parseLeadsCsv } from '@/core/leads-csv';
import { looksLikeProfileMd, readProfileMd } from '@/core/profile';
import type { ZipFile } from '@/core/zip';
import { backupFiles, cvForFolder, mergeBackup, readBackupFiles, type ImportProblem, type Incoming, type MergeSummary } from './backup';
import { isApplicationFolder, writeApplicationsCsv } from '@/core/applications';
import { writeBank } from '@/core/bank';
import { writeBrief } from '@/core/brief';
import { writeCv } from '@/core/cv';
import { writePostingMd } from '@/core/posting';
import { hashAll, rowText, sha256 } from './folder-sync';
import { emptyBase, type ApplicationRecord, type FolderBase } from './storage';
import { applyInMemory } from './memory-records';
import type { AppApplication, AppData } from './data';
import type { Lead } from '@/core/lead';
import { collectFolderFiles, RUN_FILE, TOP_FILES, type FolderFile, type FolderHandle } from './folder';

/** The writing parts of the File System Access API, so tests can pass stand-ins. */
export interface Writable {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export interface WritableFile extends FolderFile {
  createWritable(): Promise<Writable>;
}

export interface WritableFolder extends FolderHandle {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<WritableFile>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<WritableFolder>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
}

export const BACKUP_FOLDER = '.get-me-hired';
/** Written last into a day's backup, so a backup cut short is made again. */
export const BACKUP_DONE = '.complete';
/** How many complete day folders of backups are kept. */
export const KEEP_BACKUPS = 14;
const BACKUP_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * True for a day folder of this app's backups: named like a day, directly inside .get-me-hired/backups/ (the
 * handle given), and holding the .complete marker this app writes last. The one rule both deleters follow.
 */
export async function isOurDayFolder(backups: FolderHandle, name: string): Promise<boolean> {
  if (!BACKUP_DAY.test(name)) return false;
  try {
    for await (const entry of backups.values()) {
      if (entry.name !== name) continue;
      if (entry.kind !== 'directory') return false;
      const day = await backups.getDirectoryHandle(name);
      for await (const inner of day.values()) if (inner.name === BACKUP_DONE && inner.kind === 'file') return true;
      return false;
    }
  } catch {
    return false;
  }
  return false;
}

export interface FolderPlan {
  /** The files to write, in the order they are written. */
  writes: ZipFile[];
  /** Rows whose every cell's text is kept as the file had it (the formula guard aside). */
  keptAsWritten: number;
  /** Rows taken out because the do-not-contact list blocks their lead. */
  blockedRows: number;
  /**
   * Rows left as they were that name a person or address the app's copy of the
   * lead no longer has, for example after deleting a person (FR-9.5).
   */
  heldPeople: number;
  /**
   * The folder's current bytes of every file about to be written over, whatever the file: copied into today's
   * backup first (the owner's rule, FRD D24), so an edit made after the day's first copy survives.
   */
  preserve: ZipFile[];
  /** CV copies left as they are, changed outside this browser or not readable here (FRD D24). */
  cvLeft: number;
  /** This browser’s briefs and CV versions kept out with a post or brief that was left, where the folder holds no file in their place. */
  cvHeldBack: number;
  /** Rows of applications.csv whose every cell's text is carried over (the formula guard aside). */
  cvKeptAsWritten: number;
  /** What the folder base becomes once every write is done. */
  nextBase: FolderBase;
  /** Stored CV versions this save doesn't write: this browser holds them in a form the app can't read (FRD D24). */
  cvNotWritten: number;
  /** Which base entry each write sets. */
  sets: Map<string, { kind: 'bank' } | { kind: 'rows' | 'posts' | 'briefs' | 'cvs'; folder: string }>;
}

const decoder = new TextDecoder();
const encoder = new TextEncoder();
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, index) => byte === b[index]);

/** The next report name not taken: 2026-11-15.md, then 2026-11-15-2.md, -3 and so on. */
function freeName(wanted: string, taken: ReadonlySet<string>): string {
  if (!taken.has(wanted)) return wanted;
  const day = wanted.slice(0, 10);
  for (let n = 2; ; n += 1) {
    const name = `${day}-${n}.md`;
    if (!taken.has(name)) return name;
  }
}

/** leads.csv for the folder: the app's rows, with the rows it can't hold left as they were. */
/** True when the row names someone, or an address, that the app's lead doesn't have. */
function namesOthers(row: Lead, ours: Lead): boolean {
  const names = new Set(ours.people.map((person) => person.name.trim().toLowerCase()));
  const values = new Set(ours.people.flatMap((person) => person.contacts.map((contact) => contact.value.trim().toLowerCase())));
  return row.people.some(
    (person) =>
      (person.name.trim() !== '' && !names.has(person.name.trim().toLowerCase())) ||
      person.contacts.some((contact) => !values.has(contact.value.trim().toLowerCase())),
  );
}

function mergedLeadsCsv(existing: string, data: AppData): { text: string; keptAsWritten: number; blockedRows: number; heldPeople: number } {
  const parsed = parseLeadsCsv(existing);
  // The caller has checked the file reads; an empty one has no rows to keep.
  const imported = parsed.ok ? parsed.leads : [];
  const mine = new Map(data.leads.filter((lead) => !lead.sample).map((lead) => [lead.key, lead]));
  const written = new Set<string>();
  const rows: string[][] = [];
  let keptAsWritten = 0;
  let blockedRows = 0;
  let heldPeople = 0;

  for (const row of imported) {
    const lead = rowToLead(row);
    if (applyBlockList(lead, data.doNotContact).kind === 'drop') {
      blockedRows += 1;
      continue;
    }
    const ours = mine.get(lead.key);
    if (ours && !written.has(lead.key) && !rowLosesData(row)) {
      written.add(lead.key);
      const line = leadToRow(ours, data.settings.cadence);
      // The skill measures a post's age when it finds it; the app can't always
      // work it out again from the day alone, and it never changes, so it stays.
      if (line.age_hours === '') line.age_hours = row.row.age_hours;
      rows.push(LEADS_CSV_HEADER.map((name) => line[name]));
      continue;
    }
    // Left as it is: the app can't hold it in full, it repeats a key, or the app doesn't have it.
    keptAsWritten += 1;
    if (ours && namesOthers(lead, ours)) heldPeople += 1;
    if (ours) written.add(lead.key);
    rows.push([...LEADS_CSV_HEADER.map((name) => row.row[name]), ...row.extraFields]);
  }
  for (const [key, lead] of mine) {
    if (written.has(key)) continue;
    const line = leadToRow(lead, data.settings.cadence);
    rows.push(LEADS_CSV_HEADER.map((name) => line[name]));
  }
  return { text: writeCsv([LEADS_CSV_HEADER, ...rows]), keptAsWritten, blockedRows, heldPeople };
}

/**
 * What to write, from the folder's files as they are and the merged data. Pure,
 * so every guard can be tested without a folder.
 */
/** What a save needs for the CV files (FRD D24). */
export interface CvSave {
  /** This browser's application records (their posts). */
  records?: readonly ApplicationRecord[];
  /** What this browser last settled with the folder (folder-sync.ts). */
  base?: FolderBase;
  /** The SHA-256 of a text, already worked out (writeFolder does it first). */
  hashOf?: (text: string) => string;
}

interface CvPlan {
  writes: ZipFile[];
  /** Copies left as they are: changed outside this browser since it last settled them, or not readable here. */
  left: number;
  /**
   * Files of this browser’s kept out because the post or brief they go with was left, where the folder holds
   * no file at their path. Nothing there was changed outside or left, so they are counted apart from `left`.
   * Counting only: the same branch keeps them out either way.
   */
  heldBack: number;
  /** Rows of applications.csv whose every cell's text is carried over (a folder name the app can't use, or a repeat). */
  keptAsWritten: number;
  /** Stored CV versions this save did not write: the app can't read them as a version, or JSON can't carry them (cvForFolder). */
  notWritten: number;
  /** The base once every write is done. */
  nextBase: FolderBase;
  /** Which settled entry each write sets, so a write that can't be made leaves its entry as it was. */
  sets: Map<string, { kind: 'bank' } | { kind: 'rows' | 'posts' | 'briefs' | 'cvs'; folder: string }>;
}

const CV_PATH = /^(?:bank\.json|applications\.csv|applications\/[^/]+\/(?:posting\.md|brief\.json|cv\.json))$/;
const POST_PATH = (folder: string) => `applications/${folder}/posting.md`;
const BRIEF_PATH = (folder: string) => `applications/${folder}/brief.json`;
const VERSION_PATH = (folder: string) => `applications/${folder}/cv.json`;
const VERSION_FILE = /^applications\/([^/]+)\/cv\.json$/;
/** A cv.json under a folder name the app makes: the only place one counts (folder.ts reads no other). */
const isVersionFile = (name: string) => {
  const folder = name.match(VERSION_FILE)?.[1];
  return folder !== undefined && isApplicationFolder(folder);
};
const reviewed = (entry: AppApplication) => entry.needsReview.includes('bad-folder') || entry.needsReview.includes('shared-folder');

/**
 * Write, skip or leave one copy (FRD D24). The folder's copy is written over only
 * when it is the one this browser last settled; anything else changed it, so it
 * stays for the user to read and choose.
 */
function decide(folderText: string | undefined, appText: string, settled: string | undefined | null, hashOf: (text: string) => string): 'write' | 'skip' | 'leave' {
  if (folderText === undefined) return 'write';
  if (folderText === appText) return 'skip';
  if (settled && hashOf(folderText) === settled) return 'write';
  return 'leave';
}

/** The CV files a save writes, under the rule above. Everything is compared in the form the app writes. */
function planCvFiles(existing: readonly ZipFile[], data: AppData, cv: CvSave): CvPlan {
  const hashOf = cv.hashOf ?? ((text: string) => text);
  const base = cv.base ?? emptyBase();
  const nextBase: FolderBase = { bank: base.bank, rows: { ...base.rows }, posts: { ...base.posts }, briefs: { ...(base.briefs ?? {}) }, cvs: { ...(base.cvs ?? {}) } };
  const plan: CvPlan = { writes: [], left: 0, heldBack: 0, keptAsWritten: 0, notWritten: 0, nextBase, sets: new Map() };
  const raw = new Map(existing.filter((file) => CV_PATH.test(file.name)).map((file) => [file.name, file.data]));
  const read = raw.size > 0 ? readBackupFiles([...raw].map(([name, bytes]) => ({ name, data: bytes }))) : null;
  const folder = read?.ok ? read.incoming : null;

  const put = (name: string, text: string, sets: CvPlan['sets'] extends Map<string, infer V> ? V : never) => {
    plan.writes.push({ name, data: encoder.encode(text) });
    plan.sets.set(name, sets);
  };

  // The posts: one per record, under a folder name the app makes.
  const postMine = new Set<string>();
  const postsHere = new Map((folder?.postings ?? []).map(({ folder: name, posting }) => [name, writePostingMd(posting)]));
  for (const record of cv.records ?? []) {
    if (!isApplicationFolder(record.folder)) continue;
    const path = POST_PATH(record.folder);
    const appText = writePostingMd(record.posting);
    // A posting.md that is there but couldn't be read is never written over.
    if (raw.has(path) && !postsHere.has(record.folder)) {
      plan.left += 1;
      continue;
    }
    const choice = decide(postsHere.get(record.folder), appText, base.posts[record.folder], hashOf);
    if (choice === 'leave') plan.left += 1;
    else {
      nextBase.posts[record.folder] = hashOf(appText);
      postMine.add(record.folder);
      if (choice === 'write') put(path, appText, { kind: 'posts', folder: record.folder });
    }
  }

  // The briefs: decided with their posts. A brief is written only beside this browser's post (written now, or
  // already the same), since its quotes were checked against that post and no other: a brief.json never sits on
  // disk beside a post it wasn't checked against, unmarked (FRD D24).
  const briefsHere = new Map((folder?.briefs ?? []).map(({ folder: name, brief }) => [name, writeBrief(brief)]));
  // Where the brief in the folder after this save is this browser's: written now, already the same, or neither
  // side holds one. A cv.json is written only there (below).
  const briefMine = new Set<string>();
  for (const record of cv.records ?? []) {
    if (!isApplicationFolder(record.folder)) continue;
    const path = BRIEF_PATH(record.folder);
    if (!record.brief) {
      // The folder has a brief this browser never took in: it stays, and a deletion here can't reach it.
      if (raw.has(path)) plan.left += 1;
      else briefMine.add(record.folder);
      continue;
    }
    const appText = writeBrief(record.brief);
    // A brief.json that is there but couldn't be read is never written over.
    if (raw.has(path) && !briefsHere.has(record.folder)) {
      plan.left += 1;
      continue;
    }
    if (!postMine.has(record.folder)) {
      // Its post was left as the folder has it, so the brief stays with it. With no brief.json there, nothing
      // in the folder is left: this browser’s is kept out, and counted apart.
      if (!raw.has(path)) plan.heldBack += 1;
      else if (briefsHere.get(record.folder) !== appText) plan.left += 1;
      continue;
    }
    const choice = decide(briefsHere.get(record.folder), appText, base.briefs?.[record.folder], hashOf);
    if (choice === 'leave') plan.left += 1;
    else {
      nextBase.briefs[record.folder] = hashOf(appText);
      briefMine.add(record.folder);
      if (choice === 'write') put(path, appText, { kind: 'briefs', folder: record.folder });
    }
  }

  // The CV versions: decided with their post and their brief. A cv.json is written only beside this browser's
  // post and this browser's brief, since its lines name that brief's requirements and no other's (FRD D24).
  // It is not tied to bank.json: like a brief's evidence, it can sit beside a bank the folder kept.
  const cvsHere = new Map((folder?.versions ?? []).map(({ folder: name, cv: version }) => [name, writeCv(version)]));
  for (const record of cv.records ?? []) {
    if (!isApplicationFolder(record.folder)) continue;
    const path = VERSION_PATH(record.folder);
    const mine = cvForFolder(record);
    if (mine.kind === 'none') {
      // Not counted as left when the folder's was read, unlike a brief in the same place: a version comes into a
      // record that has none by the merge that follows this save (backup.ts), and a brief never does. It is not
      // settled here either: this browser doesn't hold it until that merge is saved, and the next save settles
      // it once both are the same. One the reader couldn't read stays, and is counted.
      if (raw.has(path) && !cvsHere.has(record.folder)) plan.left += 1;
      continue;
    }
    if (mine.kind === 'unwritable') {
      // Never written to the folder, and said (the owner's choice, 2026-12-04). What the folder holds there stays.
      plan.notWritten += 1;
      continue;
    }
    // A cv.json that is there but couldn't be read (damaged, or from a newer app) is never written over.
    if (raw.has(path) && !cvsHere.has(record.folder)) {
      plan.left += 1;
      continue;
    }
    if (!postMine.has(record.folder) || !briefMine.has(record.folder)) {
      // Its post or its brief was left as the folder has it, so the version stays with them. With no cv.json
      // there, nothing in the folder is left: this browser’s is kept out, and counted apart.
      if (!raw.has(path)) plan.heldBack += 1;
      else if (cvsHere.get(record.folder) !== mine.text) plan.left += 1;
      continue;
    }
    const choice = decide(cvsHere.get(record.folder), mine.text, base.cvs?.[record.folder], hashOf);
    if (choice === 'leave') plan.left += 1;
    else {
      nextBase.cvs[record.folder] = hashOf(mine.text);
      if (choice === 'write') put(path, mine.text, { kind: 'cvs', folder: record.folder });
    }
  }

  // The bank, whole.
  if (data.bank) {
    const appText = writeBank(data.bank);
    if (raw.has('bank.json') && (!folder || folder.bankProblem || !folder.bank)) plan.left += 1;
    else {
      const choice = decide(folder?.bank ? writeBank(folder.bank) : undefined, appText, base.bank, hashOf);
      if (choice === 'leave') plan.left += 1;
      else {
        nextBase.bank = hashOf(appText);
        if (choice === 'write') put('bank.json', appText, { kind: 'bank' });
      }
    }
  }

  // The rows, one by one, in the folder's order, then the app's new ones.
  if (raw.has('applications.csv') && (!folder || folder.applicationsDamaged)) {
    // A file the app can't read is never written over.
    plan.left += 1;
    return plan;
  }
  const mine = new Map<string, AppApplication>();
  for (const entry of data.applications ?? []) if (!reviewed(entry) && !mine.has(entry.row.folder)) mine.set(entry.row.folder, entry);
  const theirs = folder?.applications ?? [];
  const out: AppApplication[] = [];
  const done = new Set<string>();
  for (const entry of theirs) {
    if (reviewed(entry)) {
      out.push(entry);
      plan.keptAsWritten += 1;
      continue;
    }
    const app = mine.get(entry.row.folder);
    done.add(entry.row.folder);
    if (!app) {
      out.push(entry);
      continue;
    }
    const appText = rowText(app);
    const choice = decide(rowText(entry), appText, base.rows[entry.row.folder], hashOf);
    if (choice === 'leave') {
      out.push(entry);
      plan.left += 1;
      continue;
    }
    out.push(app);
    nextBase.rows[entry.row.folder] = hashOf(appText);
  }
  for (const [name, app] of mine) {
    if (done.has(name)) continue;
    out.push(app);
    nextBase.rows[name] = hashOf(rowText(app));
  }
  // The app's own rows marked for review go in only when the folder doesn't already carry them.
  const carried = new Set(theirs.filter(reviewed).map(rowText));
  for (const entry of data.applications ?? []) if (reviewed(entry) && !carried.has(rowText(entry))) out.push(entry);
  if (out.length > 0) {
    const text = writeApplicationsCsv(out);
    const old = raw.get('applications.csv');
    if (!old || decoder.decode(old) !== text) plan.writes.push({ name: 'applications.csv', data: encoder.encode(text) });
  }
  return plan;
}

export function planFolderWrite(existing: readonly ZipFile[], data: AppData, cv: CvSave = {}): FolderPlan {
  const byName = new Map(existing.map((file) => [file.name, file.data]));
  // A deleted report's name stays taken, even once its file is gone from the folder: a new report never takes it.
  const taken = new Set([
    ...existing.flatMap((file) => (file.name.startsWith('runs/') ? [file.name.slice(5)] : [])),
    ...data.runs.flatMap((run) => (run.reportDeleted && run.reportName ? [run.reportName] : [])),
  ]);
  const reports = new Map(existing.flatMap((file) => (file.name.startsWith('runs/') ? [[decoder.decode(file.data), file.name.slice(5)] as const] : [])));

  // Each report keeps the name of the folder's copy with the same words, or gets a free one.
  const newReports: ZipFile[] = [];
  const runs = data.runs.map((run) => {
    if (run.sample || !run.report || !run.reportName) return run;
    const there = reports.get(run.report);
    if (there) return { ...run, reportName: there };
    const name = freeName(RUN_FILE.test(run.reportName) ? run.reportName : `${run.date}.md`, taken);
    taken.add(name);
    reports.set(run.report, name);
    newReports.push({ name: `runs/${name}`, data: encoder.encode(run.report) });
    return { ...run, reportName: name };
  });

  const cvPlan = planCvFiles(existing, data, cv);
  const exported = backupFiles({ ...data, runs }, cv.records ?? []);
  const file = (name: string) => exported.find((entry) => entry.name === name);
  let keptAsWritten = 0;
  let blockedRows = 0;
  let heldPeople = 0;

  const writes: ZipFile[] = [...newReports, ...cvPlan.writes];
  const leads = file('leads.csv');
  const oldLeads = byName.get('leads.csv');
  if (leads) {
    if (oldLeads) {
      const merged = mergedLeadsCsv(decoder.decode(oldLeads), data);
      keptAsWritten = merged.keptAsWritten;
      blockedRows = merged.blockedRows;
      heldPeople = merged.heldPeople;
      writes.push({ name: 'leads.csv', data: encoder.encode(merged.text) });
    } else {
      writes.push(leads);
    }
  }

  const profile = file('profile.md');
  const oldProfile = byName.get('profile.md');
  const oldText = oldProfile ? decoder.decode(oldProfile) : null;
  // A profile.md the app can't read is never written over. One that reads the
  // same is left alone too, so the skill's own layout stays.
  const keepProfile = oldText !== null && (!looksLikeProfileMd(oldText) || JSON.stringify(readProfileMd(oldText)) === JSON.stringify(data.profile));
  if (profile && !keepProfile) writes.push(profile);

  const extras = file('get-me-hired.json');
  // The format version says what the folder holds after the save, CV files left in place included.
  const leftCvFiles = existing.some((entry) => CV_PATH.test(entry.name));
  // 7 when the folder will hold a cv.json: one that was read there, whatever is in it, or one this save writes.
  // Never from this browser's records alone: a version that isn't written leaves the number as it is. An app
  // that reads only 6 then stops saving here, and never writes a post or a brief over the ones a cv.json was
  // made beside (FRD §11.4).
  const holdsVersion = existing.some((entry) => isVersionFile(entry.name)) || cvPlan.writes.some((entry) => isVersionFile(entry.name));
  const atLeast = holdsVersion ? 7 : leftCvFiles ? 2 : 0;
  if (extras && (JSON.parse(decoder.decode(extras.data)) as { format_version: number }).format_version < atLeast) {
    const json = JSON.parse(decoder.decode(extras.data)) as Record<string, unknown>;
    writes.push({ name: extras.name, data: encoder.encode(`${JSON.stringify({ ...json, format_version: atLeast }, null, 2)}
`) });
  } else if (extras) writes.push(extras);

  // A file whose bytes wouldn't change isn't written at all.
  const kept = writes.filter((entry) => {
    const old = byName.get(entry.name);
    return !old || !same(old, entry.data);
  });
  return {
    writes: kept,
    keptAsWritten,
    blockedRows,
    heldPeople,
    // One rule for every file: each one this save writes over has its current bytes copied first. A file that is
    // equal, unreadable or left is not in `kept`, so it is never copied for nothing.
    preserve: kept.flatMap((entry) => {
      const old = byName.get(entry.name);
      return old ? [{ name: entry.name, data: old }] : [];
    }),
    cvLeft: cvPlan.left,
    cvHeldBack: cvPlan.heldBack,
    cvNotWritten: cvPlan.notWritten,
    cvKeptAsWritten: cvPlan.keptAsWritten,
    nextBase: cvPlan.nextBase,
    sets: cvPlan.sets,
  };
}

export type WriteResult =
  | {
      ok: true;
      /** What the folder held, to merge into this browser too. `null` for a folder with none of the skill's files. */
      incoming: Incoming | null;
      summary: MergeSummary | null;
      wrote: number;
      keptAsWritten: number;
      blockedRows: number;
      heldPeople: number;
      backedUp: boolean;
      /** Copies this save added to today's backup of files it wrote over (the day's first copy aside). */
      copied: number;
      /** CV copies left as they are: changed outside this browser, not readable, or there but never read (FRD D24). */
      cvLeft: number;
      /** This browser’s briefs and CV versions kept out with a post or brief that was left, where the folder holds no file in their place. */
      cvHeldBack: number;
      /** Stored CV versions not written to the folder: this browser holds them in a form the app can't read (FRD D24). */
      cvNotWritten: number;
      /** What the folder base is now. Store it: the save is complete. */
      nextBase: FolderBase;
    }
  | { ok: false; problem: ImportProblem; incoming: Incoming | null }
  /** Stopped at a write. `wrote` counts the user's own files written before it: at 0 none of them changed. */
  | { ok: false; problem: 'write-failed'; incoming: Incoming | null; wrote: number };

async function exists(folder: WritableFolder, name: string, kind: 'file' | 'directory'): Promise<boolean> {
  try {
    await (kind === 'file' ? folder.getFileHandle(name) : folder.getDirectoryHandle(name));
    return true;
  } catch {
    return false;
  }
}

/** Writes one file through createWritable. A file this call created is removed again if the write fails. */
async function writeOne(folder: WritableFolder, path: string, data: Uint8Array): Promise<void> {
  const parts = path.split('/');
  const name = parts.pop() ?? path;
  let dir = folder;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
  const isNew = !(await exists(dir, name, 'file'));
  const handle = await dir.getFileHandle(name, { create: true });
  let writable: Writable | null = null;
  try {
    writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
  } catch (error) {
    await writable?.abort().catch(() => {});
    if (isNew) await dir.removeEntry(name).catch(() => {});
    throw error;
  }
}

/** Copies the folder's files to .get-me-hired/backups/<day>/, once a day. False when today's copy was already there. */
async function backUp(folder: WritableFolder, files: readonly ZipFile[], day: string): Promise<boolean> {
  const backups = await (await folder.getDirectoryHandle(BACKUP_FOLDER, { create: true })).getDirectoryHandle('backups', { create: true });
  if ((await exists(backups, day, 'directory')) && (await exists(await backups.getDirectoryHandle(day), BACKUP_DONE, 'file'))) return false;
  for (const file of files) await writeOne(backups, `${day}/${file.name}`, file.data);
  await writeOne(backups, `${day}/${BACKUP_DONE}`, new Uint8Array());
  return true;
}

/**
 * Keeps the newest complete day folders of backups and deletes the older ones.
 * It deletes only folders directly inside .get-me-hired/backups/ that are named
 * like a day and hold the .complete marker this app writes; anything else there
 * is left alone. Returns the names it deleted.
 */
export async function pruneBackups(folder: WritableFolder, keep = KEEP_BACKUPS): Promise<string[]> {
  let backups: WritableFolder;
  try {
    backups = await (await folder.getDirectoryHandle(BACKUP_FOLDER)).getDirectoryHandle('backups');
  } catch {
    return [];
  }
  const names: string[] = [];
  for await (const entry of backups.values()) if (entry.kind === 'directory') names.push(entry.name);
  const complete: string[] = [];
  for (const name of names) if (await isOurDayFolder(backups, name)) complete.push(name);
  // Day names sort as dates, so the newest come first when sorted down.
  const old = complete.sort().reverse().slice(keep);
  const removed: string[] = [];
  for (const name of old) {
    try {
      await backups.removeEntry(name, { recursive: true });
      removed.push(name);
    } catch {
      // A folder that can't be removed stays; the save itself already succeeded.
    }
  }
  return removed;
}

/** True when the path, folders included, is there. Nothing is made on the way. */
async function existsAt(folder: WritableFolder, path: string): Promise<boolean> {
  const parts = path.split('/');
  const name = parts.pop() ?? path;
  let dir = folder;
  try {
    for (const part of parts) dir = await dir.getDirectoryHandle(part);
  } catch {
    return false;
  }
  return exists(dir, name, 'file');
}

/** A file's bytes at a path, or null when it isn't there. */
async function bytesAt(folder: WritableFolder, path: string): Promise<Uint8Array | null> {
  const parts = path.split('/');
  const name = parts.pop() ?? path;
  try {
    let dir = folder;
    for (const part of parts) dir = await dir.getDirectoryHandle(part);
    const file = await (await dir.getFileHandle(name)).getFile();
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Makes sure today's backup holds these exact bytes of a file before it is
 * written over (FRD D24): under its own path when that is free or already holds
 * them, otherwise beside it as <name>-<first 8 of its hash><ext>. Only inside
 * .get-me-hired/backups/<day>/, so pruneBackups needs no change.
 */
async function preserveToday(folder: WritableFolder, day: string, file: ZipFile, hash: string): Promise<boolean> {
  const backups = await (await folder.getDirectoryHandle(BACKUP_FOLDER, { create: true })).getDirectoryHandle('backups', { create: true });
  const there = await bytesAt(backups, `${day}/${file.name}`);
  if (there && same(there, file.data)) return false;
  if (!there) return writeOne(backups, `${day}/${file.name}`, file.data).then(() => true);
  const dot = file.name.lastIndexOf('.');
  const beside = `${file.name.slice(0, dot)}-${hash.slice(0, 8)}${file.name.slice(dot)}`;
  const kept = await bytesAt(backups, `${day}/${beside}`);
  if (kept && same(kept, file.data)) return false;
  if (!kept) return writeOne(backups, `${day}/${beside}`, file.data).then(() => true);
  // Eight characters of the hash were taken by other bytes: the whole hash names these bytes and no others.
  const full = `${day}/${file.name.slice(0, dot)}-${hash}${file.name.slice(dot)}`;
  if (await bytesAt(backups, full)) return false;
  await writeOne(backups, full, file.data);
  return true;
}

/**
 * Saves the app's data to the folder: read, merge, back up, then write. Call it
 * only after the user clicked Save and the browser granted write access.
 *
 * `cv` carries this browser's application records and the folder base (FRD
 * D24). The base it returns is to be stored only because the whole save is done.
 */
export async function writeFolder(folder: WritableFolder, current: AppData, day: string, cv: { records?: readonly ApplicationRecord[]; base?: FolderBase } = {}): Promise<WriteResult> {
  const collected = await collectFolderFiles(folder);
  if (!collected.ok) return { ok: false, problem: collected.problem, incoming: null };

  let data = current;
  let records = cv.records ?? [];
  let incoming: Incoming | null = null;
  let summary: MergeSummary | null = null;
  if (collected.files.some((file) => (TOP_FILES as readonly string[]).includes(file.name) || CV_PATH.test(file.name))) {
    const read = readBackupFiles(collected.files);
    // Never write over files the app can't read: they would be lost.
    if (!read.ok) return { ok: false, problem: read.problem, incoming: null };
    // What only the folder holds comes in; this browser's copies are kept, and each one is written only by the rule in planCvFiles.
    const merged = mergeBackup(current, read.incoming, false, false, { records: cv.records ?? [], replace: false });
    data = merged.data;
    incoming = read.incoming;
    summary = merged.summary;
    // The plan writes the records as they will be once the folder is brought in here: a bank the folder adds
    // reads the evidence held here across it (FRD D24), so no brief.json goes out with links about to be dropped.
    const each = merged.records.each;
    if (each) {
      const asTheyWillBe = new Map((cv.records ?? []).map((record) => [record.folder, record]));
      applyInMemory(asTheyWillBe, { each });
      records = [...asTheyWillBe.values()];
    }
  }

  // The plan looks hashes up at once, so they are worked out first. A pass that asks for one not known yet is
  // planned again with it; the texts are finite, so this ends, and the plan used is one made with every hash known.
  let hashes: ReadonlyMap<string, string> = new Map();
  let plan: FolderPlan | null = null;
  while (!plan) {
    const missing = new Set<string>();
    const known = hashes;
    const attempt = planFolderWrite(collected.files, data, {
      ...cv,
      records,
      hashOf: (text) => {
        const found = known.get(text);
        if (found === undefined) missing.add(text);
        return found ?? '';
      },
    });
    if (missing.size === 0) plan = attempt;
    else hashes = new Map([...known, ...(await hashAll(missing))]);
  }
  const read = new Set(collected.files.map((file) => file.name));
  const nextBase: FolderBase = {
    bank: plan.nextBase.bank,
    rows: { ...plan.nextBase.rows },
    posts: { ...plan.nextBase.posts },
    briefs: { ...plan.nextBase.briefs },
    cvs: { ...plan.nextBase.cvs },
  };
  // A post that couldn't be written at write time takes its brief and its cv.json with it, and a brief takes its
  // cv.json: the three stay together.
  const postSkipped = new Set<string>();
  const briefSkipped = new Set<string>();
  const before = cv.base ?? emptyBase();
  let cvLeft = plan.cvLeft;
  let cvHeldBack = plan.cvHeldBack;
  let wrote = 0;
  let backedUp = false;
  let copied = 0;
  try {
    if (plan.writes.length > 0 && collected.files.length > 0) backedUp = await backUp(folder, collected.files, day);
    // Every file about to be written over is in today's backup first, so a hand edit made since that copy survives.
    // All copies come before the first write, on purpose: a write then skipped below (a name never read, a brief
    // whose post was left) leaves a copy with no overwrite, which is harmless. Don't move a copy after its check.
    for (const file of plan.preserve) if (await preserveToday(folder, day, file, await sha256(file.data))) copied += 1;
    for (const file of plan.writes) {
      // A file that is there but was never read (another case of a name, on a disk that ignores case) is never written over.
      const entry = plan.sets.get(file.name);
      const pairLeft =
        (entry?.kind === 'briefs' && postSkipped.has(entry.folder)) || (entry?.kind === 'cvs' && (postSkipped.has(entry.folder) || briefSkipped.has(entry.folder)));
      if (pairLeft || (!read.has(file.name) && (await existsAt(folder, file.name)))) {
        // Kept out with its post or brief, and no file is in its place: counted apart, since nothing there is
        // left. The folder is asked only for such a file, and the answer changes the count alone.
        const nothingThere = pairLeft && !(await existsAt(folder, file.name));
        if (nothingThere) cvHeldBack += 1;
        else cvLeft += 1;
        if (entry?.kind === 'posts') postSkipped.add(entry.folder);
        if (entry?.kind === 'briefs') briefSkipped.add(entry.folder);
        if (entry?.kind === 'bank') nextBase.bank = before.bank;
        else if (entry) {
          // A base stored before briefs, or before CV versions, were carried has none.
          const was = (before[entry.kind] ?? {})[entry.folder];
          if (was === undefined) delete nextBase[entry.kind][entry.folder];
          else nextBase[entry.kind][entry.folder] = was;
        }
        continue;
      }
      await writeOne(folder, file.name, file.data);
      wrote += 1;
    }
  } catch {
    return { ok: false, problem: 'write-failed', incoming, wrote };
  }
  // Only after today's backup and the whole save succeeded.
  if (backedUp) await pruneBackups(folder).catch(() => []);
  return {
    ok: true,
    incoming,
    summary,
    wrote,
    keptAsWritten: plan.keptAsWritten + plan.cvKeptAsWritten,
    blockedRows: plan.blockedRows,
    heldPeople: plan.heldPeople,
    backedUp,
    copied,
    cvLeft,
    cvHeldBack,
    cvNotWritten: plan.cvNotWritten,
    nextBase,
  };
}
