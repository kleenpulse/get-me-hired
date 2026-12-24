// Edit mode's controls on the Saved CV card (FR-14.4, FR-14.5, FR-14.11, FR-16.5, E2b1 and E2b2): what goes into
// CvSections' slots, the Sections block above the CV, and the lists under it (roles, projects and skills not on
// the CV, and the roles and projects the fact bank no longer holds).
//
// Every control here is one the dry run allowed (offers in app/cv-edit-screen.ts), so no button offers what the
// save would refuse; where a part's own wording or unknown data stops a change, one line says so instead. A
// press only names the edit: the card makes and saves it (editToSave), one at a time. No button is disabled.
//
// Every control's name says what it acts on, its visible word first (named in app/strings.ts). An icon button's
// tooltip stays its visible word.
//
// Each row ends with `say(its key)`: a press that wrote nothing is answered in the row it was made in, or wherever what
// it was about stands now (app/cv-edit-rows.ts, which lists these rows: a new kind of row goes in both).

import { ArrowDown, ArrowUp, EyeOff, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { goneShown, rowKey } from '@/app/cv-edit-rows';
import type { DrawnLine, DrawnProject, DrawnRole, DrawnSkill, VersionView } from '@/app/cv-view';
import { entryKey, lineKey, sectionName, sectionNote, skillKey, type CvEdit, type Kept, type Offers } from '@/app/cv-edit-screen';
import { strings } from '@/app/strings';
import type { CvEditSlots, CvHeading } from './CvSections';
import { Select } from './Select';
import { Button, cx, IconButton } from './ui';

const t = strings.applications;
const e = t.savedCv.edit;

/** Where the focus goes after an edit: an element id, then one to try when the first is gone. */
export interface FocusAfter {
  id: string;
  fallback?: string;
}

/** The ids the card moves the focus to. */
export const editIds = (base: string) => ({
  section: (section: CvHeading) => `${base}-${section}`,
  entry: (key: string) => `${base}-entry-${key}`,
  control: (key: string, control: 'up' | 'down' | 'hide') => `${base}-line-${key}-${control}`,
  sectionControl: (index: number, way: 'up' | 'down') => `${base}-section-${index}-${way}`,
  skillControl: (key: string, way: 'up' | 'down') => `${base}-skill-${key}-${way}`,
  sections: `${base}-sections`,
  lists: `${base}-lists`,
  /** The part of a row that holds its controls. */
  row: (key: string) => `${base}-row-${key}`,
});

/** Makes an edit. `row` is the key of the row it was pressed in. */
type Press = (edit: CvEdit, focus: FocusAfter | 'undo', row: string) => void;

/** What a row says about the last press: a refusal, or nothing. */
export type Say = (row: string) => ReactNode;

function KeptLine({ kept }: { kept: Kept }) {
  return <p className="text-ink-2 type-small">{e.kept[kept]}</p>;
}

/** An arrow whose name says what it moves, and whose tooltip stays its own word. */
function Arrow({ id, way, what, onClick }: { id?: string; way: 'up' | 'down'; what: string; onClick: () => void }) {
  const word = way === 'up' ? e.up : e.down;
  return <IconButton id={id} icon={way === 'up' ? ArrowUp : ArrowDown} label={e.named(word, what)} title={word} onClick={onClick} />;
}

/** After a move the item stands one place up or down: its arrow there, or the other one at the edge. */
const afterMove = (id: (way: 'up' | 'down') => string, way: 'up' | 'down'): FocusAfter => ({ id: id(way), fallback: id(way === 'up' ? 'down' : 'up') });

const roleName = (role: DrawnRole) => t.proposal.role(role.title, role.employer);

/** The slots for CvSections, from the view and what it allows. */
export function cvEditSlots(view: VersionView, allowed: Offers, base: string, press: Press, say: Say): CvEditSlots {
  const ids = editIds(base);
  const heldBack = new Map<string, VersionView['heldBack']>();
  for (const held of view.heldBack) {
    const key = entryKey(held.at);
    heldBack.set(key, [...(heldBack.get(key) ?? []), held]);
  }

  const line = (drawn: DrawnLine) => {
    const at = drawn.at;
    if (!at) return null;
    const key = lineKey(at);
    const can = allowed.lines.get(key);
    if (!can) return null;
    const movedTo = (way: 'up' | 'down') => lineKey({ ...at, line: at.line + (way === 'up' ? -1 : 1) });
    const row = rowKey.line(at);
    return (
      <div id={ids.row(row)} className="flex flex-wrap items-center gap-2">
        {can.up && <Arrow id={ids.control(key, 'up')} way="up" what={drawn.text} onClick={() => press({ edit: 'moveLine', at, way: 'up' }, afterMove((way) => ids.control(movedTo('up'), way), 'up'), row)} />}
        {can.down && (
          <Arrow id={ids.control(key, 'down')} way="down" what={drawn.text} onClick={() => press({ edit: 'moveLine', at, way: 'down' }, afterMove((way) => ids.control(movedTo('down'), way), 'down'), row)} />
        )}
        {can.hide === true && (
          <Button id={ids.control(key, 'hide')} icon={EyeOff} aria-label={e.named(e.hide, drawn.text)} onClick={() => press({ edit: 'hideLine', at }, 'undo', row)}>
            {e.hide}
          </Button>
        )}
        {can.swap.length > 0 && (
          <Select
            value=""
            label={e.named(e.swapLabel, drawn.text)}
            options={[{ value: '', label: e.swap }, ...can.swap.map((choice) => ({ value: choice.factId, label: choice.text }))]}
            onChange={(factId) => {
              if (factId) press({ edit: 'swapLine', at, factId }, 'undo', row);
            }}
          />
        )}
        {can.kept && <KeptLine kept={can.kept} />}
        {say(row)}
      </div>
    );
  };

  const entry = (drawn: DrawnRole | DrawnProject) => {
    const at = drawn.at;
    if (!at) return null;
    const key = entryKey(at);
    const can = allowed.entries.get(key);
    if (!can) return null;
    const held = 'held' in drawn ? (drawn.held ?? 0) : 0;
    const name = 'employer' in drawn ? roleName(drawn) : drawn.name;
    const backs = heldBack.get(key) ?? [];
    const row = rowKey.entry(at);
    // What stops One line only or Take off, when it is the part's own wording or unknown data: said once.
    const kept: Kept | null = typeof can.oneLine === 'string' ? can.oneLine : typeof can.takeOff === 'string' ? can.takeOff : null;
    return (
      <div className="flex flex-col gap-2">
        {held > 0 && <p className="text-ink-2 type-small">{e.held(held)}</p>}
        {backs.map((back, place) => {
          const lineCan = allowed.lines.get(lineKey(back.at));
          const backRow = rowKey.line(back.at);
          return (
            <div key={backRow} id={ids.row(backRow)} className="flex flex-wrap items-center gap-2 rounded-tile bg-card p-3">
              <span className="type-body">{e.heldBack}</span>
              {lineCan?.hide === true && (
                <Button icon={EyeOff} aria-label={e.named(e.hide, e.heldBackAt(place + 1, backs.length))} onClick={() => press({ edit: 'hideLine', at: back.at }, 'undo', backRow)}>
                  {e.hide}
                </Button>
              )}
              {lineCan?.kept && <KeptLine kept={lineCan.kept} />}
              {say(backRow)}
            </div>
          );
        })}
        <div id={ids.row(row)} className="flex flex-wrap items-center gap-2">
          {can.up && <Arrow way="up" what={name} onClick={() => press({ edit: 'moveProject', at, way: 'up' }, 'undo', row)} />}
          {can.down && <Arrow way="down" what={name} onClick={() => press({ edit: 'moveProject', at, way: 'down' }, 'undo', row)} />}
          {can.oneLine === true && (
            <Button aria-label={e.named(e.oneLine, name)} onClick={() => press({ edit: 'oneLineOnly', at }, 'undo', row)}>
              {e.oneLine}
            </Button>
          )}
          {can.takeOff === true && (
            <Button aria-label={e.named(e.takeOff, name)} onClick={() => press({ edit: 'takeOff', at }, 'undo', row)}>
              {e.takeOff}
            </Button>
          )}
          {kept && <KeptLine kept={kept} />}
          {say(row)}
        </div>
        {can.show.length > 0 && <FactList title={e.notOnCv} facts={can.show} owner={row} base={base} press={press} say={say} />}
      </div>
    );
  };

  const headline = () => {
    const { current, inBank, choices } = allowed.headline;
    if (choices.length === 0) return say(rowKey.headline);
    const label = (headline: string) => (headline === '' ? e.noHeadline : headline);
    return (
      <div id={ids.row(rowKey.headline)} className="flex flex-col items-start gap-1">
        <Select
          value="current"
          label={e.headlineLabel}
          options={[{ value: 'current', label: current === '' ? e.noHeadline : inBank ? current : e.headlineGone(current) }, ...choices.map((choice, at) => ({ value: `c${at}`, label: label(choice) }))]}
          onChange={(value) => {
            const choice = value === 'current' ? undefined : choices[Number(value.slice(1))];
            if (choice !== undefined) press({ edit: 'setHeadline', headline: choice }, 'undo', rowKey.headline);
          }}
        />
        {say(rowKey.headline)}
      </div>
    );
  };

  const summary = () => {
    const held = allowed.summary;
    const said = say(rowKey.summary);
    if (held.kind === 'kept')
      return (
        <>
          <KeptLine kept={held.why} />
          {said}
        </>
      );
    if (held.kind === 'off' || held.choices.length === 0) return said;
    const { current, choices } = held;
    return (
      <div id={ids.row(rowKey.summary)} className="flex flex-col items-start gap-1">
        <Select
          value="current"
          label={e.summaryLabel}
          options={[
            { value: 'current', label: current === null ? e.noSummary : current.usable && current.text !== null ? current.text : e.summaryNotUsable(current.text) },
            ...choices.map((choice, at) => ({ value: `c${at}`, label: choice.id === null ? e.noSummary : choice.text })),
          ]}
          onChange={(value) => {
            const choice = value === 'current' ? undefined : choices[Number(value.slice(1))];
            if (choice !== undefined) press({ edit: 'setSummary', id: choice.id }, 'undo', rowKey.summary);
          }}
        />
        {said}
      </div>
    );
  };

  const skill = (drawn: DrawnSkill) => {
    const at = drawn.at;
    if (!at) return null;
    const key = skillKey(at);
    const can = allowed.skills.get(key);
    if (!can) return null;
    const movedTo = (way: 'up' | 'down') => skillKey({ ...at, index: at.index + (way === 'up' ? -1 : 1) });
    const row = rowKey.skill(at);
    return (
      <div id={ids.row(row)} className="flex flex-wrap items-center gap-2">
        {can.up && <Arrow id={ids.skillControl(key, 'up')} way="up" what={drawn.shownAs} onClick={() => press({ edit: 'moveSkill', at, way: 'up' }, afterMove((way) => ids.skillControl(movedTo('up'), way), 'up'), row)} />}
        {can.down && (
          <Arrow id={ids.skillControl(key, 'down')} way="down" what={drawn.shownAs} onClick={() => press({ edit: 'moveSkill', at, way: 'down' }, afterMove((way) => ids.skillControl(movedTo('down'), way), 'down'), row)} />
        )}
        {can.hide === true && (
          <Button icon={EyeOff} aria-label={e.named(e.hide, drawn.shownAs)} onClick={() => press({ edit: 'hideSkill', at }, 'undo', row)}>
            {e.hide}
          </Button>
        )}
        {can.names.length > 0 && (
          // The trigger shows only the current spelling, so its word stands beside it (nit 1 on E2b2's diff); the two
          // wrap as one, so a narrow row never leaves the word behind.
          <span className="inline-flex items-center gap-2">
            <span className="text-ink-2 type-small" aria-hidden="true">
              {e.showAs}
            </span>
            <Select
              value="current"
              label={e.named(e.showAs, drawn.shownAs)}
              options={[{ value: 'current', label: drawn.shownAs }, ...can.names.map((name, place) => ({ value: `n${place}`, label: name }))]}
              onChange={(value) => {
                const shownAs = value === 'current' ? undefined : can.names[Number(value.slice(1))];
                if (shownAs !== undefined) press({ edit: 'spellSkill', at, shownAs }, 'undo', row);
              }}
            />
          </span>
        )}
        {can.hide === 'unknown' && <KeptLine kept="unknown" />}
        {say(row)}
      </div>
    );
  };

  return { sectionId: ids.section, entryId: (drawn) => (drawn.at ? ids.entry(entryKey(drawn.at)) : ''), line, entry, headline, summary, skill };
}

function FactList({ title, facts, owner, base, press, say, onCard = false }: { title: string; facts: Offers['projectsOff'][number]['show']; owner: string; base: string; press: Press; say: Say; onCard?: boolean }) {
  const ids = editIds(base);
  // On the card's own fill (the lists under the block) a block with buttons is the ground colour; inside the CV
  // block, which is the ground colour, it is the card's.
  return (
    <div className={cx('flex flex-col gap-2 rounded-tile p-3', onCard ? 'bg-background' : 'bg-card')}>
      <p className="text-ink-2 type-small">{title}</p>
      <ul className="flex flex-col gap-2">
        {facts.map((fact) => {
          const row = rowKey.fact(owner, fact.factId);
          return (
            <li key={fact.factId} id={ids.row(row)} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 flex-1 break-words type-body">{fact.text}</span>
              <Button icon={Plus} aria-label={e.showNamed(fact.text)} onClick={() => press({ edit: 'showFact', factId: fact.factId }, 'undo', row)}>
                {e.show}
              </Button>
              {say(row)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Above the CV block: the sections, in the version's order, then those not on the CV that can be shown. */
export function CvSectionsBlock({ allowed, base, press, say }: { allowed: Offers; base: string; press: Press; say: Say }) {
  const ids = editIds(base);
  if (allowed.sections.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 id={ids.sections} tabIndex={-1} className="type-body-strong">
        {e.sections}
      </h3>
      <ul aria-labelledby={ids.sections} className="flex flex-col gap-2">
        {allowed.sections.map((row) => {
          const name = sectionName(row.section);
          const note = sectionNote(row);
          const index = row.index;
          const key = rowKey.section(row);
          return (
            <li key={key} id={ids.row(key)} className="flex flex-wrap items-center gap-2 rounded-tile bg-background p-3">
              <span className="min-w-0 flex-1 break-words type-body">
                {name}
                {note && <span className="block text-ink-2 type-small">{note}</span>}
              </span>
              {index !== null && row.up && (
                <Arrow id={ids.sectionControl(index, 'up')} way="up" what={name} onClick={() => press({ edit: 'moveSection', section: row.section, way: 'up' }, afterMove((way) => ids.sectionControl(index - 1, way), 'up'), key)} />
              )}
              {index !== null && row.down && (
                <Arrow
                  id={ids.sectionControl(index, 'down')}
                  way="down"
                  what={name}
                  onClick={() => press({ edit: 'moveSection', section: row.section, way: 'down' }, afterMove((way) => ids.sectionControl(index + 1, way), 'down'), key)}
                />
              )}
              {row.hide && (
                <Button icon={EyeOff} aria-label={e.named(e.hide, name)} onClick={() => press({ edit: 'hideSection', section: row.section }, 'undo', key)}>
                  {e.hide}
                </Button>
              )}
              {row.show && (
                <Button icon={Plus} aria-label={e.named(e.show, name)} onClick={() => press({ edit: 'showSection', section: row.section }, 'undo', key)}>
                  {e.show}
                </Button>
              )}
              {say(key)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Under the CV block: the roles and projects the bank no longer holds, and the roles, projects and skills the CV doesn't hold. */
export function CvEditLists({ view, allowed, base, press, say }: { view: VersionView; allowed: Offers; base: string; press: Press; say: Say }) {
  const ids = editIds(base);
  const gone = goneShown(view, allowed);
  const showFirst = (section: 'experience' | 'projects' | 'skills') =>
    allowed.showFirst.includes(section) && <p className="max-w-[68ch] text-ink-2 type-small">{e.showFirst(sectionName(section))}</p>;
  return (
    <div id={ids.lists} className="flex flex-col gap-4">
      {gone.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="type-body-strong">{e.gone}</h3>
          <ul className="flex flex-col gap-2">
            {gone.map((held) => {
              const row = rowKey.entry(held.at);
              return (
                <li key={row} id={ids.row(row)} className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-background p-3">
                  <span className="min-w-0 flex-1 break-words type-data">{held.at.id}</span>
                  <Button aria-label={e.named(e.takeOff, held.at.id)} onClick={() => press({ edit: 'takeOff', at: held.at }, 'undo', row)}>
                    {e.takeOff}
                  </Button>
                  {say(row)}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {showFirst('experience')}
      {allowed.rolesOff.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="type-body-strong">{e.rolesOff}</h3>
          <ul className="flex flex-col gap-2">
            {allowed.rolesOff.map((role) => {
              const row = rowKey.roleOff(role.roleId);
              return (
                <li key={role.roleId} id={ids.row(row)} className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-background p-3">
                  <span className="min-w-0 flex-1 break-words type-body">{t.proposal.role(role.title, role.employer)}</span>
                  <Button icon={Plus} aria-label={e.putOnNamed(t.proposal.role(role.title, role.employer))} onClick={() => press({ edit: 'putOn', roleId: role.roleId }, 'undo', row)}>
                    {e.putOn}
                  </Button>
                  {say(row)}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {showFirst('projects')}
      {allowed.projectsOff.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="type-body-strong">{e.projectsOff}</h3>
          <ul className="flex flex-col gap-3">
            {allowed.projectsOff.map((project) => {
              const row = rowKey.projectOff(project.projectId);
              return (
                <li key={project.projectId} className="flex flex-col gap-2">
                  <span id={ids.row(row)} className="break-words type-body">
                    {project.name}
                  </span>
                  {say(row)}
                  <FactList title={e.notOnCv} facts={project.show} owner={row} base={base} press={press} say={say} onCard />
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {showFirst('skills')}
      {allowed.skillsOff.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="type-body-strong">{e.skillsOff}</h3>
          <ul className="flex flex-col gap-2">
            {allowed.skillsOff.map((skill) => (
              <li key={skill.name} id={ids.row(rowKey.skillOff(skill.name))} className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-background p-3">
                <span className="min-w-0 flex-1 break-words type-body">
                  {skill.name}
                  {/* The Skills card's own words: having no fact a CV may use is said, never drawn as a strength. */}
                  {skill.proof.facts === 0 && <span className="block text-ink-2 type-small">{skill.proof.notForCv > 0 ? t.skills.notForCv(skill.proof.notForCv) : t.skills.noProof}</span>}
                </span>
                <Button icon={Plus} aria-label={e.named(e.add, skill.name)} onClick={() => press({ edit: 'showSkill', name: skill.name }, 'undo', rowKey.skillOff(skill.name))}>
                  {e.add}
                </Button>
                {say(rowKey.skillOff(skill.name))}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
