// Stored briefs follow the fact bank (FR-11.8, FRD D24), in the same transaction
// as the bank, by two rules applied in order to each application record:
// - Evidence: a change that removes a fact, marks it not for CVs or changes its
//   numbers rewrites every record whose evidence leaned on it, so no record names
//   an id the bank no longer holds, and a fact made later can't inherit a strength
//   the user gave another fact.
// - Skills: when the bank's skill names or aliases change, each requirement's
//   skills are read again from its own quote (skillsIn), as they are when it is
//   marked. A requirement under review keeps none. Strengths are never touched:
//   evidence links facts, not skills.

import type { Bank } from '@/core/bank';
import { evidenceAfterBankChange, skillsIn, type Brief } from '@/core/brief';
import type { ApplicationRecord, RecordChange } from './storage';

type Facts = Pick<Bank, 'facts'>;
type FactsAndSkills = Pick<Bank, 'facts' | 'skills'>;
export interface RepairOptions {
  /** 'replace' for a bank that came whole from a backup or the folder (evidenceAfterBankChange). */
  across?: 'edit' | 'replace';
  /** Folders the same save writes from elsewhere: left alone. */
  skip?: ReadonlySet<string>;
}

/** What names the bank's skills answer to: when this differs, requirements read their skills again. */
const skillNames = (bank: Partial<Pick<Bank, 'skills'>> | null) => JSON.stringify((bank?.skills ?? []).map((skill) => [skill.name, skill.aliases]));
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, at) => value === b[at]);

/**
 * The record's brief after the bank went from `before` (null when there was none) to `after`: evidence first, then
 * the requirements' skills on that result, so neither undoes the other. Null when nothing changes, so an untouched
 * record isn't written. `reset` counts strengths set back; `skills` says whether any requirement's skills changed.
 */
export function repairedRecord(
  record: ApplicationRecord,
  before: Facts | FactsAndSkills | null,
  after: Facts | FactsAndSkills,
  { across = 'edit', skip }: RepairOptions = {},
): { brief: Brief; reset: number; skills: boolean } | null {
  if (!record.brief || skip?.has(record.folder)) return null;
  let brief = record.brief;
  let reset = 0;
  let changed = false;
  if (before && brief.evidence) {
    const next = evidenceAfterBankChange(brief.evidence, before, after, across);
    if (next) {
      brief = { ...brief, evidence: next.evidence };
      reset = next.reset;
      changed = true;
    }
  }
  let skills = false;
  if ('skills' in after && skillNames(before as Partial<Pick<Bank, 'skills'>> | null) !== skillNames(after)) {
    const requirements = brief.requirements.map((requirement) => {
      if (requirement.needsReview) return requirement;
      const found = skillsIn(requirement.quote, after);
      return sameList(found, requirement.skills) ? requirement : { ...requirement, skills: found };
    });
    if (requirements.some((requirement, at) => requirement !== brief.requirements[at])) {
      brief = { ...brief, requirements };
      skills = true;
      changed = true;
    }
  }
  return changed ? { brief, reset, skills } : null;
}

/** The record change for a bank going from `before` to `after`, or nothing when there is no bank after. */
export function bankRepair(before: Facts | FactsAndSkills | null, after: Facts | FactsAndSkills | null, options: RepairOptions = {}): RecordChange | undefined {
  if (!after) return undefined;
  return {
    each: (record) => {
      // Only the brief goes into the record: the counts are for the messages, never stored.
      const repaired = repairedRecord(record, before, after, options);
      return repaired ? { brief: repaired.brief } : null;
    },
  };
}

/** Every fact id the records' evidence names: ids a new fact must not take. */
export function evidenceFactIds(records: readonly ApplicationRecord[]): Set<string> {
  return new Set(records.flatMap((record) => record.brief?.evidence?.flatMap((entry) => entry.factIds) ?? []));
}
