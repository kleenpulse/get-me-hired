// Edit mode's controls on the Saved CV card (FR-14.11, FR-16.5, E2b1): what goes into CvSections' slots, and the
// lists under the CV block (roles and projects not on the CV, and those the fact bank no longer holds).
//
// Every control here is one the dry run allowed (offers in app/cv-edit-screen.ts), so no button offers what the
// save would refuse; where a part's own wording or unknown data stops a change, one line says so instead. A
// press only names the edit: the card makes and saves it (editToSave), one at a time. No button is disabled.

import { ArrowDown, ArrowUp, EyeOff, Plus } from 'lucide-react';
import type { DrawnLine, DrawnProject, DrawnRole, VersionView } from '@/app/cv-view';
import { entryKey, lineKey, type CvEdit, type Kept, type Offers } from '@/app/cv-edit-screen';
import { strings } from '@/app/strings';
import type { CvEditSlots } from './CvSections';
import { Select } from './Select';
import { Button, cx, IconButton } from './ui';

const e = strings.applications.savedCv.edit;

/** Where the focus goes after an edit: an element id, then one to try when the first is gone. */
export interface FocusAfter {
  id: string;
  fallback?: string;
}

/** The ids the card moves the focus to. */
export const editIds = (base: string) => ({
  section: (section: 'experience' | 'projects') => `${base}-${section}`,
  entry: (key: string) => `${base}-entry-${key}`,
  control: (key: string, control: 'up' | 'down' | 'hide') => `${base}-line-${key}-${control}`,
  lists: `${base}-lists`,
});

type Press = (edit: CvEdit, focus: FocusAfter | 'undo') => void;

function KeptLine({ kept }: { kept: Kept }) {
  return <p className="text-ink-2 type-small">{e.kept[kept]}</p>;
}

/** The slots for CvSections, from the view and what it allows. */
export function cvEditSlots(view: VersionView, allowed: Offers, base: string, press: Press): CvEditSlots {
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
    // After a move the line stands one place up or down: its arrow there, or the other one at the edge.
    const movedTo = (way: 'up' | 'down') => lineKey({ ...at, line: at.line + (way === 'up' ? -1 : 1) });
    return (
      <div className="flex flex-wrap items-center gap-2">
        {can.up && (
          <IconButton id={ids.control(key, 'up')} icon={ArrowUp} label={e.up} onClick={() => press({ edit: 'moveLine', at, way: 'up' }, { id: ids.control(movedTo('up'), 'up'), fallback: ids.control(movedTo('up'), 'down') })} />
        )}
        {can.down && (
          <IconButton
            id={ids.control(key, 'down')}
            icon={ArrowDown}
            label={e.down}
            onClick={() => press({ edit: 'moveLine', at, way: 'down' }, { id: ids.control(movedTo('down'), 'down'), fallback: ids.control(movedTo('down'), 'up') })}
          />
        )}
        {can.hide === true && (
          <Button id={ids.control(key, 'hide')} icon={EyeOff} onClick={() => press({ edit: 'hideLine', at }, 'undo')}>
            {e.hide}
          </Button>
        )}
        {can.swap.length > 0 && (
          <Select
            value=""
            label={e.swapLabel}
            options={[{ value: '', label: e.swap }, ...can.swap.map((choice) => ({ value: choice.factId, label: choice.text }))]}
            onChange={(factId) => {
              if (factId) press({ edit: 'swapLine', at, factId }, 'undo');
            }}
          />
        )}
        {can.kept && <KeptLine kept={can.kept} />}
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
    // What stops One line only or Take off, when it is the part's own wording or unknown data: said once.
    const kept: Kept | null = typeof can.oneLine === 'string' ? can.oneLine : typeof can.takeOff === 'string' ? can.takeOff : null;
    return (
      <div className="flex flex-col gap-2">
        {held > 0 && <p className="text-ink-2 type-small">{e.held(held)}</p>}
        {(heldBack.get(key) ?? []).map((back) => {
          const lineCan = allowed.lines.get(lineKey(back.at));
          return (
            <div key={lineKey(back.at)} className="flex flex-wrap items-center gap-2 rounded-tile bg-card p-3">
              <span className="type-body">{e.heldBack}</span>
              {lineCan?.hide === true && (
                <Button icon={EyeOff} onClick={() => press({ edit: 'hideLine', at: back.at }, 'undo')}>
                  {e.hide}
                </Button>
              )}
              {lineCan?.kept && <KeptLine kept={lineCan.kept} />}
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-2">
          {can.up && <IconButton icon={ArrowUp} label={e.up} onClick={() => press({ edit: 'moveProject', at, way: 'up' }, 'undo')} />}
          {can.down && <IconButton icon={ArrowDown} label={e.down} onClick={() => press({ edit: 'moveProject', at, way: 'down' }, 'undo')} />}
          {can.oneLine === true && drawn.lines.length + held > 0 && <Button onClick={() => press({ edit: 'oneLineOnly', at }, 'undo')}>{e.oneLine}</Button>}
          {can.takeOff === true && <Button onClick={() => press({ edit: 'takeOff', at }, 'undo')}>{e.takeOff}</Button>}
          {kept && <KeptLine kept={kept} />}
        </div>
        {can.show.length > 0 && <FactList title={e.notOnCv} facts={can.show} press={press} />}
      </div>
    );
  };

  return { sectionId: ids.section, entryId: (drawn) => (drawn.at ? ids.entry(entryKey(drawn.at)) : ''), line, entry };
}

function FactList({ title, facts, press, onCard = false }: { title: string; facts: Offers['projectsOff'][number]['show']; press: Press; onCard?: boolean }) {
  // On the card's own fill (the lists under the block) a block with buttons is the ground colour; inside the CV
  // block, which is the ground colour, it is the card's.
  return (
    <div className={cx('flex flex-col gap-2 rounded-tile p-3', onCard ? 'bg-background' : 'bg-card')}>
      <p className="text-ink-2 type-small">{title}</p>
      <ul className="flex flex-col gap-2">
        {facts.map((fact) => (
          <li key={fact.factId} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 flex-1 break-words type-body">{fact.text}</span>
            <Button icon={Plus} aria-label={e.showNamed(fact.text)} onClick={() => press({ edit: 'showFact', factId: fact.factId }, 'undo')}>
              {e.show}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Under the CV block: the roles and projects the bank no longer holds, and those the CV doesn't hold. */
export function CvEditLists({ view, allowed, base, press }: { view: VersionView; allowed: Offers; base: string; press: Press }) {
  const ids = editIds(base);
  const gone = view.goneEntries.filter((held) => allowed.entries.get(entryKey(held.at))?.takeOff === true);
  return (
    <div id={ids.lists} className="flex flex-col gap-4">
      {gone.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="type-body-strong">{e.gone}</h3>
          <ul className="flex flex-col gap-2">
            {gone.map((held) => (
              <li key={entryKey(held.at)} className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-background p-3">
                <span className="min-w-0 flex-1 break-words type-data">{held.at.id}</span>
                <Button onClick={() => press({ edit: 'takeOff', at: held.at }, 'undo')}>{e.takeOff}</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {allowed.rolesOff.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="type-body-strong">{e.rolesOff}</h3>
          <ul className="flex flex-col gap-2">
            {allowed.rolesOff.map((role) => (
              <li key={role.roleId} className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-background p-3">
                <span className="min-w-0 flex-1 break-words type-body">{strings.applications.proposal.role(role.title, role.employer)}</span>
                <Button icon={Plus} aria-label={e.putOnNamed(strings.applications.proposal.role(role.title, role.employer))} onClick={() => press({ edit: 'putOn', roleId: role.roleId }, 'undo')}>
                  {e.putOn}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {allowed.projectsOff.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="type-body-strong">{e.projectsOff}</h3>
          <ul className="flex flex-col gap-3">
            {allowed.projectsOff.map((project) => (
              <li key={project.projectId} className="flex flex-col gap-2">
                <span className="break-words type-body">{project.name}</span>
                <FactList title={e.notOnCv} facts={project.show} press={press} onCard />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
