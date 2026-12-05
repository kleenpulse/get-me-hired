// The sections of a CV as the Proposed CV card and the Saved CV card of an open
// application both draw them, so a saved CV reads like the proposal it came
// from. Plain values in, no handler, nothing to focus.
//
// Edit mode (the Saved CV card, E2b1 and E2b2) passes `edit`: slots the card
// fills with its controls, under the headline, the summary, each line, each
// role or project and each skill, and the ids it moves the focus to. Skills are
// then drawn as rows, so each has room for its controls. The drawing itself
// still holds no handler; a heading or an entry's name can take the focus only
// then.
//
// Tints stand only on the strength tiles, and each is the user's own mark on a
// requirement, said in words beside it. A link the user has not judged is the
// "Not decided" tile, never lime or peach. A reword is said to be not checked,
// with the hollow circle and no tint.

import { Circle } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import type { DrawnCv, DrawnLine, DrawnProject, DrawnRole, DrawnSkill } from '@/app/cv-view';
import { strings } from '@/app/strings';
import { StrengthMark } from './StrengthMark';

const t = strings.applications;
const p = t.proposal;
const s = t.savedCv;

/** The sentences that differ between a proposal and a saved CV: a proposal gives its reasons, a saved CV can't. */
export interface CvSectionWords {
  noHeadline: string;
  noSummary: string;
  oneLine: string;
  projectsFirst: string;
  noSkills: string;
}

/** A heading edit mode can move the focus to. */
export type CvHeading = 'headline' | 'summary' | 'experience' | 'projects' | 'skills';

/** What edit mode puts into the drawing. */
export interface CvEditSlots {
  /** The id of a section's heading, so the focus can go there. */
  sectionId: (section: CvHeading) => string;
  /** The id of a role's or project's name, which can then take the focus. */
  entryId: (entry: DrawnRole | DrawnProject) => string;
  /** Controls under a line. */
  line: (line: DrawnLine) => ReactNode;
  /** Controls and lists under a role's or project's lines. */
  entry: (entry: DrawnRole | DrawnProject) => ReactNode;
  /** The control under the headline. */
  headline: () => ReactNode;
  /** The control under the summary (drawn only where the summary is). */
  summary: () => ReactNode;
  /** Controls beside a skill. Skills are drawn as rows in edit mode, so each has room for them. */
  skill: (skill: DrawnSkill) => ReactNode;
}

function Lines({ lines, noLinks, slot }: { lines: readonly DrawnLine[]; noLinks: boolean; slot?: (line: DrawnLine) => ReactNode }) {
  return (
    <ul className="flex flex-col gap-2">
      {lines.map((line) => (
        <li key={line.key} className="flex flex-col gap-2 rounded-tile bg-card p-3">
          <span className="break-words type-body">{line.text}</span>
          {line.words === 'reword' && (
            <span className="flex items-center gap-2 text-ink-2 type-small">
              <Circle size={12} strokeWidth={1.75} aria-hidden className="shrink-0" />
              {s.reworded}
            </span>
          )}
          {line.words === 'user' && <span className="text-ink-2 type-small">{s.own}</span>}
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
            // When no line has a link, the card says so once.
            !noLinks && line.why !== 'always' && <span className="text-ink-2 type-small">{p.noLink}</span>
          )}
          {slot?.(line)}
        </li>
      ))}
    </ul>
  );
}

export function CvSections({ cv, words, edit }: { cv: DrawnCv; words: CvSectionWords; edit?: CvEditSlots }) {
  const own = useId();
  const sectionId = (section: CvHeading) => edit?.sectionId(section) ?? `${own}-${section}`;
  const focusable = edit ? -1 : undefined;
  const heading = 'type-body-strong';

  const experience = cv.roles.length > 0 && (
    <div key="experience" className="flex flex-col gap-2">
      <h3 id={sectionId('experience')} tabIndex={edit ? -1 : undefined} className={heading}>
        {p.sections.experience}
      </h3>
      <ul aria-labelledby={sectionId('experience')} className="flex flex-col gap-3">
        {cv.roles.map((held) => (
          <li key={held.key} className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              <span id={edit?.entryId(held)} tabIndex={edit ? -1 : undefined} className="break-words type-body">
                {p.role(held.title, held.employer)}
              </span>
              <span className="text-ink-2 type-small tabular">{strings.bank.entries.dates(held.start, held.end)}</span>
            </div>
            {held.mode === 'line' ? <span className="text-ink-2 type-small">{words.oneLine}</span> : <Lines lines={held.lines} noLinks={cv.noLinks} slot={edit?.line} />}
            {edit?.entry(held)}
          </li>
        ))}
      </ul>
    </div>
  );
  const projects = cv.projects.length > 0 && (
    <div key="projects" className="flex flex-col gap-2">
      <h3 id={sectionId('projects')} tabIndex={edit ? -1 : undefined} className={heading}>
        {p.sections.projects}
      </h3>
      {cv.projectsFirst && <p className="max-w-[68ch] text-ink-2 type-small">{words.projectsFirst}</p>}
      <ul aria-labelledby={sectionId('projects')} className="flex flex-col gap-3">
        {cv.projects.map((held) => (
          <li key={held.key} className="flex flex-col gap-2">
            <span id={edit?.entryId(held)} tabIndex={edit ? -1 : undefined} className="break-words type-body">
              {held.name}
            </span>
            <Lines lines={held.lines} noLinks={cv.noLinks} slot={edit?.line} />
            {edit?.entry(held)}
          </li>
        ))}
      </ul>
    </div>
  );

  const summary = (
    <div key="summary" className="flex flex-col gap-1">
      <h3 id={sectionId('summary')} tabIndex={focusable} className={heading}>
        {p.summary}
      </h3>
      {cv.summary ? <p className="max-w-[68ch] break-words type-body">{cv.summary}</p> : <p className="text-ink-2 type-small">{words.noSummary}</p>}
      {cv.summary && cv.summaryOwn && <p className="text-ink-2 type-small">{s.own}</p>}
      {edit?.summary()}
    </div>
  );
  const skillWords = (skill: DrawnSkill) => (
    <>
      <span className="break-words">{skill.shownAs}</span>
      {skill.shownAs !== skill.name && <span className="break-words text-ink-2">{p.inBank(skill.name)}</span>}
      {/* The Skills card's own words: having no fact a CV may use is said, never drawn as a strength. */}
      {skill.proof && skill.proof.facts === 0 && (
        <span className="break-words text-ink-2">{skill.proof.notForCv > 0 ? t.skills.notForCv(skill.proof.notForCv) : t.skills.noProof}</span>
      )}
    </>
  );
  const skills = (
    <div key="skills" className="flex flex-col gap-2">
      <h3 id={sectionId('skills')} tabIndex={focusable} className={heading}>
        {p.sections.skills}
      </h3>
      {cv.skills.length === 0 ? (
        <p className="text-ink-2 type-small">{words.noSkills}</p>
      ) : edit ? (
        <ul aria-labelledby={sectionId('skills')} className="flex flex-col gap-2">
          {cv.skills.map((skill, at) => (
            <li key={`${at}/${skill.name}`} className="flex flex-col gap-2 rounded-tile bg-card p-3">
              <span className="flex flex-wrap items-center gap-x-1.5 type-small">{skillWords(skill)}</span>
              {edit.skill(skill)}
            </li>
          ))}
        </ul>
      ) : (
        <ul aria-labelledby={sectionId('skills')} className="flex flex-wrap gap-2">
          {cv.skills.map((skill, at) => (
            // By place too: a saved CV from a file can name a skill twice.
            <li key={`${at}/${skill.name}`} className="inline-flex min-h-7 flex-wrap items-center gap-x-1.5 rounded-pill bg-card px-3 py-1 type-small">
              {skillWords(skill)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-5 rounded-tile bg-background p-4">
      <div className="flex flex-col gap-1">
        <h3 id={sectionId('headline')} tabIndex={focusable} className={heading}>
          {p.headline}
        </h3>
        {cv.headline ? <p className="break-words type-body">{cv.headline}</p> : <p className="text-ink-2 type-small">{words.noHeadline}</p>}
        {edit?.headline()}
      </div>
      {cv.order.map((section, at) => {
        switch (section.kind) {
          case 'summary':
            return summary;
          case 'experience':
            return experience;
          case 'projects':
            return projects;
          case 'skills':
            return skills;
          default:
            return (
              <p key={`fixed/${at}`} className="max-w-[68ch] text-ink-2 type-small">
                {p.fixed(section.education, section.awards)}
              </p>
            );
        }
      })}
    </div>
  );
}
