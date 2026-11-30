// Finding a deleted person in the files of a linked folder and its daily copies
// (FR-9.5, FRD D24), and which copied files the app may delete for them.
//
// A file is read as its values, never as raw text: a CSV as its cells (with the
// formula guard's leading ' off), a JSON file as every string in it, a Markdown
// file as its text. A value holds the person when it holds one of their
// addresses (case aside, as written or percent-encoded once) or, unless their
// name is the company's, their whole name (core/name-match.ts: case, accents and
// spacing aside, whole words). The same rules "Delete a person" uses.
//
// Stated limits: a name written another way ("A. Okoro") is not found, nor one
// with markup inside it ("Ana **Okoro**"); a name made of one common word is
// found wherever that word is. A file that is not UTF-8 can't be checked.

import { holdsAddress } from './application-scrub';
import { parseCsv } from './csv';
import { namesPerson } from './name-match';

export interface PersonToFind {
  name: string;
  /** Email addresses, as the lead held them. */
  addresses: string[];
  /** False when the name is also the company's: then only addresses are looked for, as the erasure does. */
  byName: boolean;
}

export type FileCheck = 'holds' | 'clear' | 'unreadable';

/** The strings a file holds, read by its kind; null when it can't be read as that kind. */
export function valuesOf(path: string, text: string): string[] | null {
  if (path.endsWith('.csv')) return parseCsv(text).flat();
  if (path.endsWith('.json')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
    const out: string[] = [];
    const walk = (value: unknown): void => {
      if (typeof value === 'string') out.push(value);
      else if (Array.isArray(value)) value.forEach(walk);
      else if (value !== null && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          out.push(key);
          walk(inner);
        }
      }
    };
    walk(parsed);
    return out;
  }
  return [text];
}

/**
 * The value as written and, when it holds percent-escapes, with each run of them decoded once. Run by run, so a
 * stray "42%" elsewhere in a report can't stop an encoded address from being read.
 */
function readings(value: string): string[] {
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

export function valueHoldsPerson(value: string, person: PersonToFind): boolean {
  return readings(value).some((text) => holdsAddress(text, person.addresses) || (person.byName && namesPerson(text, person.name)));
}

/** Whether a file's bytes hold the person. Bytes that aren't UTF-8, or that its kind can't parse, are "unreadable". */
export function checkFile(path: string, bytes: Uint8Array, person: PersonToFind): FileCheck {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return 'unreadable';
  }
  const values = valuesOf(path, text);
  if (values === null) return 'unreadable';
  return values.some((value) => valueHoldsPerson(value, person)) ? 'holds' : 'clear';
}

// ---- Which copied files may be deleted (approved by the owner, 2026-11-30) ----

/** A day folder's name in .get-me-hired/backups/. */
export const BACKUP_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A path inside a day folder that preserveToday may also write beside the copy: the hash before the extension. */
const BESIDE = '(?:-(?:[0-9a-f]{8}|[0-9a-f]{64}))?';

/** The application folder names the app makes (isApplicationFolder's shape, checked again by the caller). */
const APP_DIR = '[a-z0-9][a-z0-9-]*';

/**
 * The copied files that may be deleted when they hold the person, by their path inside a day folder: leads.csv,
 * get-me-hired.json, applications.csv, a run report, an application's posting.md and brief.json, and the copies
 * preserveToday writes beside those six. Never .complete, profile.md, bank.json or their beside copies, or anything
 * else.
 */
const DELETABLE = new RegExp(
  `^(?:leads${BESIDE}\\.csv|get-me-hired${BESIDE}\\.json|applications${BESIDE}\\.csv|runs/\\d{4}-\\d{2}-\\d{2}(?:-\\d+)?${BESIDE}\\.md|applications/${APP_DIR}/(?:posting${BESIDE}\\.md|brief${BESIDE}\\.json))$`,
);

/** Copies the owner chose to keep: profile.md, bank.json and their beside copies. Named in the result when they hold the person. */
const KEPT = new RegExp(`^(?:profile${BESIDE}\\.md|bank${BESIDE}\\.json)$`);

export function isDeletableCopy(path: string): boolean {
  return DELETABLE.test(path);
}

export function isKeptCopy(path: string): boolean {
  return KEPT.test(path);
}
