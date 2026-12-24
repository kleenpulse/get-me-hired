// The fact bank's skills, by hand (FR-11.8, FR-11.3): add, rename, other names
// (aliases) one at a time, group, and delete. Every change goes through
// core/bank-edit.ts and actions.editBank, which re-reads stored requirements'
// skills in the same save; strengths are never touched, since evidence links
// facts, not skills (FRD D24).

import { CircleDashed, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { TextField } from '@/components/fields';
import { Select } from '@/components/Select';
import { Button, Card, cx, Eyebrow, IconButton } from '@/components/ui';
import { SKILL_GROUPS, type Bank as FactBank, type Skill, type SkillGroup } from '@/core/bank';
import { addAlias, addSkill, removeAlias, removeSkill, renameSkill, setSkillGroup, skillReach } from '@/core/bank-edit';
import { heldProblems, pruneHeld, removeSkillSentence, type CardMemory } from '../bank-screen';
import { useKeptFocus } from '../kept-focus';
import { focusAndShow, SAID_ROOM, showBoth } from '../said';
import { afterSending } from '../sent-field';
import { useApp } from '../state';
import { strings } from '../strings';
import { confirmedChange, useEdit, useLeaveGuard, type ProblemStore } from './BankEdit';

const w = strings.bank.edit;
const s = strings.bank.skills;

/**
 * What was said, and where it stands: in the card of the skill it is about, beside what takes the focus there (the
 * skill's name, or the field for another name), or, about no card, in the panel's own line.
 */
interface Said {
  text: string;
  about: { name: string; beside: 'name' | 'names' } | null;
}

type Notice = (said: Said | null) => void;

function NewSkill({ onAdding, onAdded }: { onAdding: () => void; onAdded: (name: string, applicationsChanged: number) => void }) {
  const id = useId();
  const { run, busy, reason } = useEdit();
  const [name, setName] = useState('');
  const [group, setGroup] = useState<SkillGroup>('tool');
  useLeaveGuard(name.trim() !== '');
  // The panel's line, right under this card, says what was added.
  const said = () => document.getElementById(PANEL_STATUS);
  // Add is off once the field is empty again: the card's title takes the focus. Never the field, which would open a touch
  // keyboard over the words.
  const kept = useKeptFocus({ standIn: () => document.getElementById(`${id}-title`), busy, said });
  const add = async () => {
    onAdding();
    const result = await run((current) => addSkill(current, { name, group }));
    if (result?.kind === 'ok') {
      flushSync(() => {
        onAdded(name.trim().replace(/\s+/g, ' '), (result as { applicationsChanged?: number }).applicationsChanged ?? 0);
        setName(afterSending(name));
      });
      // Added with Enter, the focus stays in the field, and the words are brought on the screen all the same.
      const title = document.getElementById(`${id}-title`);
      showBoth(title, said(), title?.parentElement);
    }
  };
  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-3" {...kept}>
      <h2 id={`${id}-title`} tabIndex={-1} className="type-card-title">
        {s.addTitle}
      </h2>
      {/* A form, so Enter in the name field adds. The submit is the one path for Enter and the click alike; a
          disabled Add button stops Enter too. The group Select's trigger is type="button", so it never submits. */}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void add();
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <TextField label={w.newSkill} value={name} onChange={setName} className="min-w-0 flex-1 basis-48" />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-group`} className="type-body-strong">
            {w.group}
          </label>
          <Select<SkillGroup> id={`${id}-group`} label={w.group} value={group} options={SKILL_GROUPS.map((value) => ({ value, label: w.groups[value] }))} onChange={setGroup} className="w-40" />
        </div>
        <Button type="submit" icon={Plus} variant="primary" disabled={busy || !name.trim()}>
          {w.addSkill}
        </Button>
      </form>
      {reason}
    </Card>
  );
}

function SkillCard({
  bank,
  skill,
  applicationsNaming,
  said,
  notice,
  focusAsk,
  askFocus,
  onFocused,
  held,
  draft,
  keepDraft,
}: {
  bank: FactBank;
  skill: Skill;
  applicationsNaming: (name: string) => Promise<number>;
  /** What the panel holds to say about this skill, drawn here: the card goes and comes back with a rename or a group. */
  said: Said | null;
  notice: Notice;
  /** The panel's focus request for this card, 0 when there is none: a new number is a new request. */
  focusAsk: number;
  /** Ask for the focus on the card of this name: after a rename or a group change it is a new card, keyed by name. */
  askFocus: (name: string) => void;
  /** Called once the request is used, so it never moves the focus again. */
  onFocused: (ask: number) => void;
  /** This card's refusal, kept by the panel under the skill's name: the card goes and comes back with a change. */
  held: ProblemStore;
  /** The name typed in a rename of this skill that was not saved, read only as the card is made. */
  draft: string | null;
  /** Keeps the name typed in a rename while it saves, for the card a take-back draws; null drops it. */
  keepDraft: (text: string | null) => void;
}) {
  const id = useId();
  const { run, busy, reason, refuse } = useEdit(held);
  // The bank as this card holds it now, read after an await: the confirm is worked out from it.
  const shownBank = useRef(bank);
  shownBank.current = bank;
  const saidLine = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!focusAsk) return;
    focusAndShow(document.getElementById(`${id}-name`), saidLine.current);
    onFocused(focusAsk);
  }, [focusAsk, id, onFocused]);
  // A rename that was not saved draws this card again with no state of its own: it opens with the name typed.
  const [renaming, setRenaming] = useState(draft !== null);
  const [newName, setNewName] = useState(draft ?? skill.name);
  const [alias, setAlias] = useState('');
  useLeaveGuard((renaming && newName.trim() !== skill.name) || alias.trim() !== '');
  const facts = skillReach(bank, skill.name).facts;

  // `name` is the one the bank holds now: after a rename the card is the new name's.
  const after = (result: Awaited<ReturnType<typeof run>>, name: string, beside: 'name' | 'names') => {
    const changed = result && 'applicationsChanged' in result ? (result as { applicationsChanged?: number }).applicationsChanged ?? 0 : 0;
    notice(changed > 0 ? { text: s.requirementsChanged(changed), about: { name, beside } } : null);
  };
  const nameField = () => document.getElementById(`${id}-aliases`)?.querySelector('input');
  const rename = async () => {
    keepDraft(newName);
    const result = await run((current) => renameSkill(current, skill.name, newName));
    // By now the card a take-back drew has read it.
    keepDraft(null);
    if (result?.kind === 'ok') {
      const name = newName.trim().replace(/\s+/g, ' ');
      after(result, name, 'name');
      setRenaming(false);
      // The card is keyed by name, so the renamed skill is a new card: it takes the focus. The same name is the same
      // card, and a new request still puts the focus on its name, since the form that held it is gone.
      askFocus(name);
    }
  };
  const addOne = async () => {
    const result = await run((current) => addAlias(current, skill.name, alias));
    if (result?.kind === 'ok') {
      flushSync(() => {
        setAlias(afterSending(alias));
        after(result, skill.name, 'names');
      });
      focusAndShow(nameField(), saidLine.current);
    }
  };
  const removeOne = async (other: string) => {
    const result = await run((current) => removeAlias(current, skill.name, other));
    flushSync(() => after(result, skill.name, 'names'));
    focusAndShow(nameField(), saidLine.current);
  };
  const regroup = async (group: SkillGroup) => {
    const result = await run((current) => setSkillGroup(current, skill.name, group));
    if (result?.kind !== 'ok' || group === skill.group) return;
    notice({ text: s.movedTo(skill.name, w.groups[group]), about: { name: skill.name, beside: 'name' } });
    // The card moves to its new group's section: there it takes the focus, so the keyboard doesn't lose its place.
    askFocus(skill.name);
  };
  const remove = async (origin: Element) => {
    const name = skill.name;
    const result = await confirmedChange(run, refuse, {
      words: strings.confirm.removeSkill,
      origin,
      bank: () => shownBank.current,
      apps: () => applicationsNaming(name),
      sentence: (held, apps) => removeSkillSentence(held, name, apps),
      change: (current) => removeSkill(current, name),
    });
    if (result?.kind !== 'ok') return;
    const changed = (result as { applicationsChanged?: number }).applicationsChanged ?? 0;
    // Drawn before it is focused: an empty line is hidden, and can't take the focus. The card itself is gone.
    flushSync(() => notice({ text: [s.removed(skill.name, facts), changed > 0 ? s.requirementsChanged(changed) : ''].filter(Boolean).join(' '), about: null }));
    const line = document.getElementById(PANEL_STATUS);
    focusAndShow(line, line);
  };
  // The panel's status line is the one read out, so a card drawn again with its words never has to be.
  const words = (beside: 'name' | 'names') =>
    said?.about?.beside === beside && (
      <p ref={saidLine} aria-hidden="true" className={cx('type-small', SAID_ROOM)}>
        {said.text}
      </p>
    );

  return (
    <Card as="article" aria-labelledby={`${id}-name`} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`${id}-name`} tabIndex={-1} className="type-card-title">
          {skill.name}
        </h3>
        {facts > 0 ? (
          <span className="text-ink-2 type-readout tabular">{s.facts(facts)}</span>
        ) : (
          <span className="inline-flex h-6 items-center gap-1.5 rounded-pill bg-card-nested px-2.5 type-readout">
            <CircleDashed size={13} strokeWidth={1.75} aria-hidden />
            {s.noProof}
          </span>
        )}
      </div>
      {words('name')}

      {renaming ? (
        // A form, so Enter in the field saves, as Save does. The submit is the one path for Enter and the click alike.
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void rename();
          }}
          className="flex flex-col gap-2 rounded-tile bg-background p-3"
        >
          {/* The form opens on the user's Rename, which leaves the page as the form takes its place, or on the card a
              rename that was not saved draws again, with the name typed: either way the field takes the focus, where
              typing goes on. */}
          <TextField label={s.newName} value={newName} onChange={setNewName} help={s.renameHelp} autoFocus />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={busy}>
              {w.save}
            </Button>
            <Button
              onClick={() => {
                setRenaming(false);
                setNewName(skill.name);
                // Cancel leaves the page with the form: the focus goes to the skill's name, as a closed Entries form
                // puts it on its entry's heading.
                askFocus(skill.name);
              }}
            >
              {w.cancel}
            </Button>
          </div>
        </form>
      ) : null}

      <fieldset id={`${id}-aliases`} className="flex flex-col gap-2">
        <legend className="mb-1 type-body-strong">{s.aliases}</legend>
        {skill.aliases.length === 0 ? (
          <p className="text-ink-2 type-small">{s.noAliases}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {skill.aliases.map((other) => (
              <li key={other} className="inline-flex min-h-9 items-center gap-1 rounded-pill bg-card-nested pl-3">
                <span className="type-small">{other}</span>
                <IconButton icon={X} label={s.removeAlias(other)} disabled={busy} onClick={() => void removeOne(other)} />
              </li>
            ))}
          </ul>
        )}
        {words('names')}
        {/* A form, so Enter in the field adds, as a chip field's does. The submit is the one path for Enter and the
            click alike; a disabled Add button stops Enter too. */}
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (alias.trim()) void addOne();
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <TextField label={s.newAlias} value={alias} onChange={setAlias} help={s.aliasHelp} className="min-w-0 flex-1 basis-48" />
          <Button type="submit" icon={Plus} disabled={busy || !alias.trim()}>
            {s.addAlias}
          </Button>
        </form>
      </fieldset>

      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-group`} className="type-body-strong">
            {w.group}
          </label>
          <Select<SkillGroup>
            id={`${id}-group`}
            label={w.group}
            value={skill.group}
            options={SKILL_GROUPS.map((value) => ({ value, label: w.groups[value] }))}
            onChange={(group) => void regroup(group)}
            className="w-40"
          />
        </div>
        {!renaming && (
          <Button icon={Pencil} onClick={() => setRenaming(true)}>
            {s.rename}
          </Button>
        )}
        <Button icon={Trash2} variant="destructive" disabled={busy} onClick={(event) => void remove(event.currentTarget)}>
          {w.remove}
        </Button>
      </div>
      {reason}
    </Card>
  );
}

const PANEL_STATUS = 'bank-skills-status';

/** The Skills tab: skills by group, each editable, and a form to add one. */
export function SkillsPanel({ bank }: { bank: FactBank }) {
  const { actions } = useApp();
  const [notice, setNotice] = useState<Said | null>(null);
  // Which card takes the focus, once. A card is keyed by its name alone: it mounts again only when it moved itself
  // (a new name, or a new group's section), never because another card moved, so no card loses what the user typed
  // in it. A request is used once, so a card that mounts later (the same name added again) never takes the focus,
  // and its number is new each time, so the same name asked twice (a rename that kept the name) is asked again.
  // It relies on the order of an edit: the commit in app/state.tsx sets the data in flushSync, so the moved card is
  // already drawn when the edit resolves and the card asks; the old card, gone by then, can never use the request.
  const [focus, setFocus] = useState<{ name: string; ask: number } | null>(null);
  // The first ask is 1: 0 is a card's "no request".
  const asks = useRef(0);
  const askFocus = useCallback((name: string) => setFocus({ name, ask: ++asks.current }), []);
  // Only its own request: a newer one asked in the meantime stays.
  const focused = useCallback((ask: number) => setFocus((current) => (current?.ask === ask ? null : current)), []);
  // Each card's refusal and unsaved rename, by skill name (cardStore). A refusal's attempt comes from one counter,
  // so a refusal after a start is always new. Kept only for skills the bank holds or a change on them still running:
  // the Bank screen isn't drawn again when another tab changes the data, so a gone skill's entry would otherwise
  // open a card added later under its name.
  const [memory, setMemory] = useState<ReadonlyMap<string, CardMemory>>(() => new Map());
  const attempts = useRef(0);
  const inFlight = useRef(new Set<string>());
  const names = bank.skills.map((skill) => skill.name);
  // The skill whose card draws the words now, or null: the panel's line does. One value, worked out from the bank as it
  // is: another tab can delete or rename the skill while the words are up.
  const saidOn = notice?.about && names.includes(notice.about.name) ? notice.about.name : null;
  const shownNames = useRef(names);
  shownNames.current = names;
  useEffect(() => {
    const flying = new Set(inFlight.current);
    setMemory((current) => pruneHeld(current, bank.skills.map((skill) => skill.name), flying));
  }, [bank.skills]);
  const cardStore = (name: string): ProblemStore => ({
    problem: memory.get(name)?.problem ?? null,
    // Called by run before editBank, so the change is drawn with this name's old refusal gone: a card it moves (a new
    // group) shows none. A change asked first (a delete) starts after the confirm, not in the click's handler.
    start: () => {
      inFlight.current.add(name);
      setMemory((current) => heldProblems(current, name, { kind: 'start' }));
    },
    refuse: (text) => {
      const attempt = ++attempts.current;
      setMemory((current) => heldProblems(current, name, { kind: 'refuse', text, attempt }));
    },
    clear: () => setMemory((current) => heldProblems(current, name, { kind: 'clear' })),
    // Pruned again once the change is over: another tab may have taken the skill while it ran.
    end: () => {
      inFlight.current.delete(name);
      const flying = new Set(inFlight.current);
      const held = shownNames.current;
      setMemory((current) => pruneHeld(current, held, flying));
    },
  });
  const groups = SKILL_GROUPS.map((group) => ({ group, skills: bank.skills.filter((skill) => skill.group === group) })).filter((entry) => entry.skills.length > 0);
  return (
    <div className="flex flex-col gap-gutter">
      <p className="max-w-[68ch] text-ink-2 type-body">{s.intro}</p>
      <NewSkill
        // A request still waiting is one whose card never came (another tab took the skill away): dropped before the
        // add starts, since the new card is drawn inside the edit's commit (flushSync), and its effect may run there,
        // before the add resolves.
        onAdding={() => setFocus(null)}
        onAdded={(name, changed) => setNotice({ text: [s.added(name), changed > 0 ? s.requirementsChanged(changed) : ''].filter(Boolean).join(' '), about: null })}
      />
      {/* Always present, so it is read out when the words arrive. For the ear only while a card draws them. */}
      <p id={PANEL_STATUS} role="status" tabIndex={-1} className={saidOn === null ? cx('type-small empty:hidden', SAID_ROOM) : 'sr-only'}>
        {notice?.text}
      </p>
      {groups.length === 0 ? (
        <p className="px-2 text-ink-2 type-body">{s.none}</p>
      ) : (
        groups.map(({ group, skills }) => (
          <section key={group} aria-label={w.groups[group]} className="flex flex-col gap-3">
            <Eyebrow as="h2">{w.groups[group]}</Eyebrow>
            <div className="grid gap-3 lg:grid-cols-2">
              {skills.map((skill) => (
                // Keyed by name: a rename is a new card, so no stale form state carries over.
                <SkillCard
                  key={skill.name}
                  bank={bank}
                  skill={skill}
                  applicationsNaming={actions.applicationsNaming}
                  said={saidOn === skill.name ? notice : null}
                  notice={setNotice}
                  focusAsk={focus?.name === skill.name ? focus.ask : 0}
                  askFocus={askFocus}
                  onFocused={focused}
                  held={cardStore(skill.name)}
                  draft={memory.get(skill.name)?.rename ?? null}
                  keepDraft={(text) => setMemory((current) => heldProblems(current, skill.name, { kind: 'draft', text }))}
                />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
