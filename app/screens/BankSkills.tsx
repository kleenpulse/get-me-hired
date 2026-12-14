// The fact bank's skills, by hand (FR-11.8, FR-11.3): add, rename, other names
// (aliases) one at a time, group, and delete. Every change goes through
// core/bank-edit.ts and actions.editBank, which re-reads stored requirements'
// skills in the same save; strengths are never touched, since evidence links
// facts, not skills (FRD D24).

import { CircleDashed, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { TextField } from '@/components/fields';
import { Select } from '@/components/Select';
import { Button, Card, Eyebrow, IconButton } from '@/components/ui';
import { SKILL_GROUPS, type Bank as FactBank, type Skill, type SkillGroup } from '@/core/bank';
import { addAlias, addSkill, removeAlias, removeSkill, renameSkill, setSkillGroup, skillReach } from '@/core/bank-edit';
import { heldProblems, pruneHeld, removeSkillSentence, type CardMemory } from '../bank-screen';
import { useApp } from '../state';
import { strings } from '../strings';
import { confirmedChange, useEdit, useLeaveGuard, type ProblemStore } from './BankEdit';

const w = strings.bank.edit;
const s = strings.bank.skills;

type Notice = (text: string | null) => void;

function NewSkill({ onAdding, onAdded }: { onAdding: () => void; onAdded: (name: string, applicationsChanged: number) => void }) {
  const id = useId();
  const { run, busy, reason } = useEdit();
  const [name, setName] = useState('');
  const [group, setGroup] = useState<SkillGroup>('tool');
  useLeaveGuard(name.trim() !== '');
  const add = async () => {
    onAdding();
    const result = await run((current) => addSkill(current, { name, group }));
    if (result?.kind === 'ok') {
      onAdded(name.trim().replace(/\s+/g, ' '), (result as { applicationsChanged?: number }).applicationsChanged ?? 0);
      setName('');
    }
  };
  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2 id={`${id}-title`} className="type-card-title">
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
  /** The panel's status line: it outlives this card, which goes on a rename or a delete. */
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
  useEffect(() => {
    if (!focusAsk) return;
    document.getElementById(`${id}-name`)?.focus();
    onFocused(focusAsk);
  }, [focusAsk, id, onFocused]);
  // A rename that was not saved draws this card again with no state of its own: it opens with the name typed.
  const [renaming, setRenaming] = useState(draft !== null);
  const [newName, setNewName] = useState(draft ?? skill.name);
  const [alias, setAlias] = useState('');
  useLeaveGuard((renaming && newName.trim() !== skill.name) || alias.trim() !== '');
  const facts = skillReach(bank, skill.name).facts;

  const after = (result: Awaited<ReturnType<typeof run>>) => {
    const changed = result && 'applicationsChanged' in result ? (result as { applicationsChanged?: number }).applicationsChanged ?? 0 : 0;
    notice(changed > 0 ? s.requirementsChanged(changed) : null);
  };
  const rename = async () => {
    keepDraft(newName);
    const result = await run((current) => renameSkill(current, skill.name, newName));
    // By now the card a take-back drew has read it.
    keepDraft(null);
    if (result?.kind === 'ok') {
      after(result);
      setRenaming(false);
      // The card is keyed by name, so the renamed skill is a new card: it takes the focus. The same name is the same
      // card, and a new request still puts the focus on its name, since the form that held it is gone.
      askFocus(newName.trim().replace(/\s+/g, ' '));
    }
  };
  const addOne = async () => {
    const result = await run((current) => addAlias(current, skill.name, alias));
    if (result?.kind === 'ok') {
      setAlias('');
      after(result);
      document.getElementById(`${id}-aliases`)?.querySelector('input')?.focus();
    }
  };
  const removeOne = async (other: string) => {
    after(await run((current) => removeAlias(current, skill.name, other)));
    document.getElementById(`${id}-aliases`)?.querySelector('input')?.focus();
  };
  const regroup = async (group: SkillGroup) => {
    const result = await run((current) => setSkillGroup(current, skill.name, group));
    if (result?.kind !== 'ok' || group === skill.group) return;
    notice(s.movedTo(skill.name, w.groups[group]));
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
    notice([s.removed(skill.name, facts), changed > 0 ? s.requirementsChanged(changed) : ''].filter(Boolean).join(' '));
    // On the next frame: the line is empty, and hidden, until the notice renders. The card itself is gone.
    requestAnimationFrame(() => document.getElementById(PANEL_STATUS)?.focus());
  };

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
  const [notice, setNotice] = useState<string | null>(null);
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
        onAdded={(name, changed) => setNotice([s.added(name), changed > 0 ? s.requirementsChanged(changed) : ''].filter(Boolean).join(' '))}
      />
      <p id={PANEL_STATUS} role="status" tabIndex={-1} className="type-small empty:hidden">
        {notice}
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
