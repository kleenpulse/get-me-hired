// Stored evidence follows the fact bank (FR-11.8, FRD D24). A bank change that
// removes a fact, marks it not for CVs or changes its numbers rewrites every
// application record whose evidence leaned on it, in the same transaction as the
// bank, so no record names an id the bank no longer holds, and a fact made later
// can't inherit a strength the user gave another fact.

import type { Bank } from '@/core/bank';
import { evidenceAfterBankChange } from '@/core/brief';
import type { ApplicationRecord, RecordChange } from './storage';

/**
 * The record change for a bank going from `before` to `after`, or nothing when the bank didn't change.
 * `across: 'replace'` is for a bank that came whole from a backup or the folder (evidenceAfterBankChange);
 * `skip` names folders the same save writes from elsewhere, which the change leaves alone.
 */
export function evidenceRepair(
  before: Pick<Bank, 'facts'> | null,
  after: Pick<Bank, 'facts'> | null,
  options: { across?: 'edit' | 'replace'; skip?: ReadonlySet<string> } = {},
): RecordChange | undefined {
  if (!before || !after) return undefined;
  return {
    each: (record) => {
      // Only the brief goes into the record: the count is for the summary, never stored.
      const repaired = repairedBrief(record, before, after, options);
      return repaired ? { brief: repaired.brief } : null;
    },
  };
}

/** The record's brief with its evidence read across the change, or null when nothing changes. */
export function repairedBrief(
  record: ApplicationRecord,
  before: Pick<Bank, 'facts'>,
  after: Pick<Bank, 'facts'>,
  { across = 'edit', skip }: { across?: 'edit' | 'replace'; skip?: ReadonlySet<string> } = {},
): { brief: NonNullable<ApplicationRecord['brief']>; reset: number } | null {
  const brief = record.brief;
  if (!brief?.evidence || skip?.has(record.folder)) return null;
  const next = evidenceAfterBankChange(brief.evidence, before, after, across);
  return next ? { brief: { ...brief, evidence: next.evidence }, reset: next.reset } : null;
}

/** Every fact id the records' evidence names: ids a new fact must not take. */
export function evidenceFactIds(records: readonly ApplicationRecord[]): Set<string> {
  return new Set(records.flatMap((record) => record.brief?.evidence?.flatMap((entry) => entry.factIds) ?? []));
}
