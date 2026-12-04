// The Proposed CV card of an open application (FR-14.2 to FR-14.5, FR-14.11):
// what the app would propose for this job, from the bank and the evidence as
// they are now. Read only: it holds no handler, calls no action, and nothing
// it shows is stored. There is no page yet (no template), and the card says so.
//
// Tints stand only on the strength tiles, and each is the user's own mark on a
// requirement, said in words beside it. A link the user has not judged is the
// "Not decided" tile, never lime or peach.

import { useId, useMemo } from 'react';
import { StrengthMark } from '@/components/StrengthMark';
import { Card } from '@/components/ui';
import { proposalView, type LineView } from '../proposal-view';
import { useApp } from '../state';
import type { ApplicationRecord } from '../storage';
import { strings } from '../strings';

const t = strings.applications;
const p = t.proposal;

function Lines({ lines, master }: { lines: readonly LineView[]; master: boolean }) {
  return (
    <ul className="flex flex-col gap-2">
      {lines.map((line) => (
        <li key={line.factId} className="flex flex-col gap-2 rounded-tile bg-card p-3">
          <span className="break-words type-body">{line.text}</span>
          {line.why === 'always' && <span className="text-ink-2 type-small">{p.alwaysShow}</span>}
          {line.links.length > 0 ? (
            <ul className="flex flex-col gap-1.5">
              {line.links.map((link) => (
                <li key={link.requirementId} className="flex items-start gap-2 text-ink-2 type-small">
                  {/* The words beside it say the mark, so the tile's own word is kept from being read twice. */}
                  <span aria-hidden="true" className="flex">
                    <StrengthMark strength={link.mark} compact />
                  </span>
                  <span className="min-w-0 break-words">{p.link(t.brief.requirementKinds[link.kind], link.label, p.marks[link.mark ?? 'undecided'])}</span>
                </li>
              ))}
            </ul>
          ) : (
            // In the master case no line has a link, and the card says so once.
            !master && line.why !== 'always' && <span className="text-ink-2 type-small">{p.noLink}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ProposalCard({ record, role }: { record: ApplicationRecord; role: string }) {
  const { data } = useApp();
  const id = useId();
  // The bank the Evidence card reads, so the two cards can't show different marks.
  const bank = data.bank ?? null;
  const view = useMemo(() => proposalView({ bank, brief: record.brief, post: record.posting.text, title: role }), [bank, record.brief, record.posting.text, role]);
  const heading = 'type-body-strong';

  const experience = view && view.roles.length > 0 && (
    <div key="experience" className="flex flex-col gap-2">
      <h3 id={`${id}-experience`} className={heading}>
        {p.sections.experience}
      </h3>
      <ul aria-labelledby={`${id}-experience`} className="flex flex-col gap-3">
        {view.roles.map((held) => (
          <li key={held.id} className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="break-words type-body">{p.role(held.title, held.employer)}</span>
              <span className="text-ink-2 type-small tabular">{strings.bank.entries.dates(held.start, held.end)}</span>
            </div>
            {held.mode === 'line' ? <span className="text-ink-2 type-small">{p.oneLine}</span> : <Lines lines={held.lines} master={view.master} />}
          </li>
        ))}
      </ul>
    </div>
  );
  const projects = view && view.projects.length > 0 && (
    <div key="projects" className="flex flex-col gap-2">
      <h3 id={`${id}-projects`} className={heading}>
        {p.sections.projects}
      </h3>
      {view.projectsFirst && <p className="max-w-[68ch] text-ink-2 type-small">{p.projectsFirst}</p>}
      <ul aria-labelledby={`${id}-projects`} className="flex flex-col gap-3">
        {view.projects.map((held) => (
          <li key={held.id} className="flex flex-col gap-2">
            <span className="break-words type-body">{held.name}</span>
            <Lines lines={held.lines} master={view.master} />
          </li>
        ))}
      </ul>
    </div>
  );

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
          <div className="flex flex-col gap-5 rounded-tile bg-background p-4">
            <div className="flex flex-col gap-1">
              <h3 className={heading}>{p.headline}</h3>
              {view.headline ? <p className="break-words type-body">{view.headline}</p> : <p className="text-ink-2 type-small">{p.noHeadline}</p>}
            </div>
            <div className="flex flex-col gap-1">
              <h3 className={heading}>{p.summary}</h3>
              {view.summary ? <p className="max-w-[68ch] break-words type-body">{view.summary}</p> : <p className="text-ink-2 type-small">{p.noSummary}</p>}
            </div>
            {view.projectsFirst ? [projects, experience] : [experience, projects]}
            <div className="flex flex-col gap-2">
              <h3 id={`${id}-skills`} className={heading}>
                {p.sections.skills}
              </h3>
              {view.skills.length === 0 ? (
                <p className="text-ink-2 type-small">{p.noSkills}</p>
              ) : (
                <ul aria-labelledby={`${id}-skills`} className="flex flex-wrap gap-2">
                  {view.skills.map((skill) => (
                    <li key={skill.name} className="inline-flex min-h-7 flex-wrap items-center gap-x-1.5 rounded-pill bg-card px-3 py-1 type-small">
                      <span className="break-words">{skill.shownAs}</span>
                      {skill.shownAs !== skill.name && <span className="break-words text-ink-2">{p.inBank(skill.name)}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {view.education + view.awards > 0 && <p className="max-w-[68ch] text-ink-2 type-small">{p.fixed(view.education, view.awards)}</p>}
          </div>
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
