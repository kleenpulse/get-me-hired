// The Proposed CV card of an open application (FR-14.2 to FR-14.5, FR-14.11):
// what the app would propose for this job, from the bank and the evidence as
// they are now. Read only: it holds no handler, calls no action, and nothing
// it shows is stored. There is no page yet (no template), and the card says so.
// Saving the proposal is the Saved CV card's (SavedCvCard.tsx).
//
// The sections are drawn by components/CvSections.tsx, shared with that card.

import { useId, useMemo } from 'react';
import { CvSections } from '@/components/CvSections';
import { StrengthMark } from '@/components/StrengthMark';
import { Card } from '@/components/ui';
import { drawnProposal } from '../cv-view';
import { proposalView } from '../proposal-view';
import { useApp } from '../state';
import type { ApplicationRecord } from '../storage';
import { strings } from '../strings';

const t = strings.applications;
const p = t.proposal;

export function ProposalCard({ record, role }: { record: ApplicationRecord; role: string }) {
  const { data } = useApp();
  const id = useId();
  // The bank the Evidence card reads, so the two cards can't show different marks.
  const bank = data.bank ?? null;
  const view = useMemo(() => proposalView({ bank, brief: record.brief, post: record.posting.text, title: role }), [bank, record.brief, record.posting.text, role]);
  const heading = 'type-body-strong';

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="type-card-title">
          {p.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-body">{p.intro}</p>
      </div>
      {!view ? (
        <p className="text-ink-2 type-body">{p.noFacts}</p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <p className="type-readout tabular">{p.readout(view.counts)}</p>
            <p className="max-w-[68ch] text-ink-2 type-small">{p.notMeasured}</p>
            {view.master && <p className="max-w-[68ch] type-small">{p.master}</p>}
            {view.counts.undecided > 0 && (
              <p className="flex max-w-[68ch] items-start gap-2 type-small">
                <span aria-hidden="true" className="flex">
                  <StrengthMark strength={null} compact />
                </span>
                <span>{p.undecided(view.counts.undecided)}</span>
              </p>
            )}
            {view.counts.cantShow > 0 && <p className="max-w-[68ch] type-small">{p.cantShow(view.counts.cantShow)}</p>}
          </div>
          <CvSections cv={drawnProposal(view)} words={p} />
          {view.skillsLeftOut.length > 0 && (
            <div className="flex flex-col gap-1">
              <h3 className={heading}>{p.leftOut}</h3>
              <p className="max-w-[68ch] text-ink-2 type-small">{p.leftOutNote}</p>
              <p className="max-w-[68ch] break-words type-body">{view.skillsLeftOut.join(', ')}</p>
            </div>
          )}
          {view.toCheck > 0 && <p className="max-w-[68ch] text-ink-2 type-small">{p.toCheck(view.toCheck)}</p>}
        </>
      )}
    </Card>
  );
}
