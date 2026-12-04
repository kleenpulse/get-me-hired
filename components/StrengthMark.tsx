// The strength mark (DESIGN.md, Strength mark), shared by the Evidence card and the Proposed CV card of an open
// application, so both draw how well a requirement is backed the same way.

import { Check, Circle, CircleDashed, CircleDot } from 'lucide-react';
import { strings } from '@/app/strings';
import type { Strength } from '@/core/brief';
import { cx } from './ui';

const t = strings.applications;

const STRENGTH_TILE: Record<Strength | 'undecided', { mark: typeof Check; fill: string }> = {
  backed: { mark: Check, fill: 'bg-tint-lime-deep' },
  partly: { mark: CircleDot, fill: 'bg-tint-peach-deep' },
  gap: { mark: Circle, fill: 'bg-card-nested' },
  undecided: { mark: CircleDashed, fill: 'bg-card-nested' },
};

/** DESIGN.md, Strength mark: the tile, its mark, and its word, never colour alone. */
export function StrengthMark({ strength, compact }: { strength: Strength | null; compact?: boolean }) {
  const key = strength ?? 'undecided';
  const { mark: Mark, fill } = STRENGTH_TILE[key];
  return (
    <span className={cx('flex shrink-0 items-center justify-center rounded-tile', compact ? 'size-5' : 'size-9', fill)} title={t.evidence.strengths[key]}>
      <Mark size={compact ? 12 : 18} strokeWidth={1.75} aria-hidden />
      <span className="sr-only">{t.evidence.strengths[key]}</span>
    </span>
  );
}
