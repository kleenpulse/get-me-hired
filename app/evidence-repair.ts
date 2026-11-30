// Stored evidence follows the fact bank (FR-11.8, FRD D24). A bank change that
// removes a fact, marks it not for CVs or changes its numbers rewrites every
// application record whose evidence leaned on it, in the same transaction as the
// bank, so no record names an id the bank no longer holds, and a fact made later
// can't inherit a strength the user gave another fact.

import type { Bank } from '@/core/bank';
import { evidenceAfterBankChange } from '@/core/brief';
import type { ApplicationRecord, RecordChange } from './storage';

/** The record change for a bank going from `before` to `after`, or nothing when the bank didn't change. */
export function evidenceRepair(before: Bank | null, after: Bank | null): RecordChange | undefined {
  if (!before || !after) return undefined;
  return {
    each: (record) => {
      const brief = record.brief;
      if (!brief?.evidence) return null;
      const next = evidenceAfterBankChange(brief.evidence, before, after);
      return next ? { brief: { ...brief, evidence: next.evidence } } : null;
    },
  };
}

/** Every fact id the records' evidence names: ids a new fact must not take. */
export function evidenceFactIds(records: readonly ApplicationRecord[]): Set<string> {
  return new Set(records.flatMap((record) => record.brief?.evidence?.flatMap((entry) => entry.factIds) ?? []));
}
