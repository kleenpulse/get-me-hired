// What this browser last settled with its linked folder (FR-9.3, FR-9.8, FRD
// D24), for the CV files a save replaces whole: bank.json, each row of
// applications.csv (by its folder name), and each posting.md, brief.json and
// cv.json.
//
// A save writes the app's copy over the folder's only when the folder's copy is
// the one this browser last settled: it read it and the user chose, or it
// wrote it. A copy changed anywhere else since (by hand, by the skill, or by
// another browser saving to the same folder) is left as it is and counted, and
// the user reads the folder to choose. Without this, one browser's save would
// write an older status, or an older bank, over another's.
//
// Each value is a SHA-256 of the file's canonical form (what the app writes for
// what it read), so a copy that only differs in spacing reads as the same. The
// base lives beside the folder's handle in its own IndexedDB record, never in a
// backup, and is dropped when the folder is unlinked or another is linked.

import { writeApplicationsCsv } from '@/core/applications';
import { writeBank } from '@/core/bank';
import { writePostingMd } from '@/core/posting';
import { writeBrief } from '@/core/brief';
import { writeCv } from '@/core/cv';
import type { Incoming } from './backup';
import type { FolderBase } from './storage';

export { emptyBase, type FolderBase } from './storage';

/** SHA-256 of a text or of bytes, as hex. In app/, since it uses the browser's crypto (NFR-12). */
export async function sha256(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The hashes of many texts at once, for code that has to look them up without waiting. */
export async function hashAll(texts: Iterable<string>): Promise<ReadonlyMap<string, string>> {
  const unique = [...new Set(texts)];
  const hashes = await Promise.all(unique.map(sha256));
  return new Map(unique.map((text, index) => [text, hashes[index] ?? '']));
}

/** An application row as one CSV, header included: the form both sides of a comparison are hashed in. */
// The hash form of a row: its values, unguarded, so a copy settled before the formula guard hashes the same after it.
// Never written anywhere: the files are written by writeApplicationsCsv with the guard on.
export const rowText = (application: { row: Parameters<typeof writeApplicationsCsv>[0][number]['row']; extraFields?: readonly string[] }) =>
  writeApplicationsCsv([{ row: application.row, extraFields: application.extraFields ?? [] }], { formulaGuard: false });

/**
 * The base after a Read the user confirmed: the folder's copies, as read, are
 * now settled, whether the user kept this browser's or took the folder's. A
 * bank.json that was refused (newer, damaged) changes nothing in the base.
 */
export async function baseAfterRead(incoming: Incoming, before: FolderBase): Promise<FolderBase> {
  const usable = incoming.applications.filter((entry) => !entry.needsReview.includes('bad-folder') && !entry.needsReview.includes('shared-folder'));
  const bankText = incoming.bank ? writeBank(incoming.bank) : null;
  const rows = usable.map((entry) => [entry.row.folder, rowText(entry)] as const);
  const posts = incoming.postings.map(({ folder, posting }) => [folder, writePostingMd(posting)] as const);
  // A brief as it was read, before checkBrief: one the app marked on import then differs, and is written back with its marks.
  // A brief the merge refused (no post anywhere) is settled too; no record holds it, so nothing ever writes it.
  const briefs = incoming.briefs.map(({ folder, brief }) => [folder, writeBrief(brief)] as const);
  // A cv.json as readCv read it, whichever side the user kept: the folder's copy is the one settled. One the
  // reader refused (newer, damaged) is not in the list, and sets nothing.
  const cvs = (incoming.versions ?? []).map(({ folder, cv }) => [folder, writeCv(cv)] as const);
  const hashes = await hashAll([
    ...(bankText ? [bankText] : []),
    ...rows.map(([, text]) => text),
    ...posts.map(([, text]) => text),
    ...briefs.map(([, text]) => text),
    ...cvs.map(([, text]) => text),
  ]);
  return {
    bank: incoming.bankProblem ? before.bank : bankText ? (hashes.get(bankText) ?? null) : before.bank,
    rows: { ...before.rows, ...Object.fromEntries(rows.map(([folder, text]) => [folder, hashes.get(text) ?? ''])) },
    posts: { ...before.posts, ...Object.fromEntries(posts.map(([folder, text]) => [folder, hashes.get(text) ?? ''])) },
    briefs: { ...(before.briefs ?? {}), ...Object.fromEntries(briefs.map(([folder, text]) => [folder, hashes.get(text) ?? ''])) },
    cvs: { ...(before.cvs ?? {}), ...Object.fromEntries(cvs.map(([folder, text]) => [folder, hashes.get(text) ?? ''])) },
  };
}
