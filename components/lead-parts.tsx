// The small product pieces from DESIGN.md: the contact label, the tier chip
// and the lead tile. Each one pairs its fill with a mark and a word, so
// nothing depends on colour alone.

import { Check, Circle, Contrast } from 'lucide-react';
import type { ContactLabel, Tier } from '@/core/lead';
import { strings } from '@/app/strings';
import { cx } from './ui';

const LABEL_STYLES: Record<ContactLabel, string> = {
  // Lime: confirmed. Peach: check before you act.
  published: 'on-tint bg-tint-lime',
  pattern: 'on-tint bg-tint-peach',
  // No tint: nobody confirmed this address. The hollow circle says so.
  guess: 'bg-card-nested text-ink-2',
};

const LABEL_ICONS = { published: Check, pattern: Contrast, guess: Circle };

/** How sure we are about an address (FR-5.3). The word is always shown. */
export function ContactLabelPill({ label }: { label: ContactLabel }) {
  const Glyph = LABEL_ICONS[label];
  return (
    <span className={cx('inline-flex min-h-6 items-center gap-1 rounded-pill px-2.5 type-readout', LABEL_STYLES[label])}>
      <Glyph size={13} strokeWidth={2} aria-hidden />
      {strings.lead.labels[label]}
    </span>
  );
}

const TIER_STYLES: Record<Tier, string> = {
  A: 'bg-inverse text-inverse-foreground',
  B: 'bg-card-nested text-foreground',
  C: 'text-ink-2',
};

/** The tier, on the system's own ladder with no hue (FRD §9.3). */
export function TierChip({ tier }: { tier: Tier }) {
  return (
    <span
      role="img"
      aria-label={strings.lead.tier(tier)}
      title={strings.lead.tier(tier)}
      className={cx('flex size-6 shrink-0 items-center justify-center rounded-pill type-readout', TIER_STYLES[tier])}
    >
      {tier}
    </span>
  );
}

const TILE_TONES = {
  // The window is open and hours matter: the signal dot sits on the tile.
  signal: 'bg-card-nested text-foreground',
  ink: 'bg-card-nested text-foreground',
  // A follow-up is due: peach, "check before you act".
  warn: 'on-tint bg-tint-peach-deep',
};

interface LeadTileProps {
  /** Shown in the tile. A company's first letter: the app never loads logos. */
  letter: string;
  /** False when the lead's age is unknown: no dot then, because nothing was checked. */
  ageKnown: boolean;
  tone: keyof typeof TILE_TONES;
}

/**
 * A lead's monogram tile. A fresh lead carries the signal dot. The tile is
 * hidden from screen readers, because the age is always written beside it.
 */
export function LeadTile({ letter, ageKnown, tone }: LeadTileProps) {
  return (
    <span aria-hidden className="relative flex shrink-0">
      <span className={cx('flex size-11 items-center justify-center rounded-tile type-card-title', TILE_TONES[tone])}>{letter}</span>
      {ageKnown && tone === 'signal' && <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-pill bg-signal" />}
    </span>
  );
}
