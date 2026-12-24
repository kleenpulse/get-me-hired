// Editing the fact bank by hand (FR-11.8, FR-11.1, FR-11.10), part 1: the
// entries with their facts, and the person. Every change goes through
// core/bank-edit.ts, which only returns a bank that reads back, and is applied
// to the newest data inside the save (actions.editBank). Forms keep what the
// user typed when a change is refused, and ask before leaving with unsaved
// words.

import { ArrowDown, ArrowUp, Merge, Pencil, Plus, Split, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ChipField, FormSaving, INPUT, TextField } from '@/components/fields';
import { Select } from '@/components/Select';
import { Button, Card, cx, Eyebrow, IconButton, Reason } from '@/components/ui';
import { Checkbox } from '@/components/Checkbox';
import { ROLE_KINDS, SKILL_GROUPS, type Bank as FactBank, type Fact, type Person, type RoleKind, type SkillGroup } from '@/core/bank';
import {
  addFact,
  addProject,
  addRole,
  addSkill,
  editFact,
  editProject,
  editRole,
  moveFact,
  numbersOf,
  removeEntry,
  removeFact,
  mergeEntries,
  splitEntry,
  roleTwice,
  updatePerson,
  type EditResult,
} from '@/core/bank-edit';
import {
  arrowAfterMove,
  entryFactIds,
  entryLabels,
  mergeChoice,
  mergeSentence,
  removeEntrySentence,
  removeFactSentence,
  startTyping,
  confirmedBankChange,
  type HeldProblem,
} from '../bank-screen';
import { askConfirm, askLeave } from '../confirm';
import { focusLost } from '../focus';
import { useDraft } from '../form-draft';
import { setLeaveGuard } from '../router';
import { useKeptFocus } from '../kept-focus';
import { focusAndShow, SAID_ROOM, showBoth } from '../said';
import { afterSending } from '../sent-field';
import { useApp } from '../state';
import { strings } from '../strings';

const t = strings.bank;
const e = t.entries;
const w = t.edit;
const mg = t.merge;

/**
 * Where `useEdit` keeps the refusal it says. By default its own state; a holder whose card can go and come back with
 * a change (a skill card, keyed by name) passes one kept above it, so the card a take-back draws says it.
 */
export interface ProblemStore {
  problem: HeldProblem | null;
  /** A change begins: before it is drawn. */
  start: () => void;
  refuse: (text: string) => void;
  /** The change saved. */
  clear: () => void;
  /** The change is over, whatever came of it. */
  end: () => void;
  /**
   * Set when a refusal is kept while its card isn't drawn: the line drawn again with the card then takes no focus,
   * only one made since does. Left out on the Skills tab, where another browser tab can move a card, and the focus on
   * its line with it.
   */
  outlivesCard?: true;
}

const nothing = () => {};

/** One change at a time, with the reason for a refusal, announced. */
export function useEdit(held?: ProblemStore) {
  const { actions } = useApp();
  const [busy, setBusy] = useState(false);
  const [own, setOwn] = useState<HeldProblem | null>(null);
  const working = useRef(false);
  // Its own store keeps a refusal up while the next change runs, as it always has: start and end do nothing.
  const store: ProblemStore = held ?? {
    problem: own,
    start: nothing,
    refuse: (text) => setOwn((current) => ({ text, attempt: (current?.attempt ?? 0) + 1 })),
    clear: () => setOwn(null),
    end: nothing,
  };
  // The refusal this card was drawn with, if any: an old one.
  const [drawnAt] = useState(store.problem?.attempt);
  const run = async (change: (bank: FactBank, reserved: ReadonlySet<string>) => EditResult): Promise<EditResult | null> => {
    if (working.current) return null;
    working.current = true;
    setBusy(true);
    store.start();
    try {
      const result = await actions.editBank(change).finally(() => {
        working.current = false;
        setBusy(false);
      });
      if (result.kind === 'not-saved') {
        store.refuse(w.notSaved);
        return null;
      }
      // The stored applications couldn't be read, so nothing was tried. Never notSaved: that is about a save.
      if (result.kind === 'not-read') {
        store.refuse(t.import.notApplied);
        return null;
      }
      if (result.kind === 'invalid') {
        // A confirm sentence that went stale says nothing here: confirmedChange asks again with the new one.
        if (result.code !== 'changed') store.refuse(result.problem);
        return null;
      }
      store.clear();
      return result;
    } finally {
      store.end();
    }
  };
  const problem = store.problem;
  // A change that was drawn and taken back may have taken the control that was used, and the focus, with it: then
  // the sentence takes the focus (takeLostFocus), never the page.
  const reason = problem ? (
    <Reason key={problem.attempt} alert takeLostFocus={!store.outlivesCard || problem.attempt !== drawnAt}>
      {problem.text}
    </Reason>
  ) : null;
  return { run, busy, saving: working, reason, refuse: store.refuse };
}

type Change = (bank: FactBank, reserved: ReadonlySet<string>) => EditResult;

/**
 * confirmedBankChange (app/bank-screen.ts) with the app's dialog as the ask: every ask here can't be undone.
 */
export function confirmedChange(
  run: (change: Change) => Promise<EditResult | null>,
  refuse: (text: string) => void,
  options: {
    words: { title: string; verb: string };
    origin: Element | null;
    bank: () => FactBank;
    apps: () => Promise<number>;
    sentence: (bank: FactBank, apps: number) => string | null;
    change: Change;
  },
): Promise<EditResult | null> {
  const { words, origin, ...rest } = options;
  return confirmedBankChange(run, refuse, (body) => askConfirm({ title: words.title, body, confirm: words.verb, tone: 'destructive', origin }), rest);
}

/** Counts a form's typed words for a switch of Bank tab only (startTyping, read by the tabs in Bank.tsx). */
export function useTyping(dirty: boolean) {
  useEffect(() => (dirty ? startTyping() : undefined), [dirty]);
}

/**
 * Asks before leaving while a form holds words not yet saved: the screen (the router's guard), the browser tab, and a
 * switch of Bank tab (useTyping).
 */
export function useLeaveGuard(dirty: boolean) {
  useTyping(dirty);
  useEffect(() => {
    if (!dirty) return;
    const stop = setLeaveGuard((origin) => askLeave(w.leave, origin), 'bank');
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      stop();
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty]);
}

type EntryKind = 'role' | 'project';

interface EntryDraft {
  employer: string;
  title: string;
  start: string;
  end: string;
  present: boolean;
  roleKind: RoleKind;
  name: string;
  tagline: string;
  date: string;
  link: string;
  stack: string[];
  /** The facts picked for a split. Nothing is picked until the user picks it. */
  picks: string[];
}

const emptyDraft = (): EntryDraft => ({
  employer: '',
  title: '',
  start: '',
  end: '',
  present: false,
  roleKind: 'employee',
  name: '',
  tagline: '',
  date: '',
  link: '',
  stack: [],
  picks: [],
});

/**
 * The body of a form card, after its title: Enter in a one-line field saves, as Save (`type="submit"`) does. The
 * submit is the one path for Enter and the click alike, and a disabled Save stops Enter too. `noValidate`: the app
 * gives the reason, never the browser's bubble. A held Enter saves once: the Person form stays open after a save, so
 * each key repeat would write again (or refuse again), and only the first press is a submit.
 *
 * `closes`: the form closes once it is saved, so it stands still while it is (app/form-draft.ts).
 */
function SaveForm({ onSave, busy, closes = true, children }: { onSave: () => Promise<void>; busy: boolean; closes?: boolean; children: ReactNode }) {
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void onSave();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.repeat && event.target instanceof HTMLInputElement) event.preventDefault();
      }}
      className="flex flex-col gap-4"
    >
      <FormSaving value={closes && busy}>{children}</FormSaving>
    </form>
  );
}

/** Adds or edits a role or a project. */
function EntryForm({
  kind,
  bank,
  editing,
  split,
  onDone,
  onCancel,
  onDirty,
}: {
  kind: EntryKind;
  bank: FactBank;
  editing?: string;
  /** Split picked facts off this entry into the new one the form fills in (part 2c). */
  split?: { from: string; name: string; facts: Fact[] };
  onDone: (id: string, count?: number) => void;
  onCancel: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const id = useId();
  const { run, busy, saving, reason } = useEdit();
  const role = editing ? bank.roles.find((item) => item.id === editing) : undefined;
  const project = editing ? bank.projects.find((item) => item.id === editing) : undefined;
  const start = (): EntryDraft =>
    role
      ? {
          ...emptyDraft(),
          employer: role.employer,
          title: role.title,
          start: role.start,
          end: role.end === 'present' ? '' : role.end,
          present: role.end === 'present',
          roleKind: role.kind,
          link: role.link ?? '',
          stack: role.stack,
        }
      : project
        ? {
            ...emptyDraft(),
            name: project.name,
            tagline: project.tagline,
            date: project.date ?? '',
            link: project.link ?? '',
            stack: project.stack,
          }
        : emptyDraft();
  const { value: draft, dirty, set, clean } = useDraft(start, saving, onDirty);
  useLeaveGuard(dirty);
  // An opened form takes focus at its title.
  useEffect(() => document.getElementById(`${id}-title`)?.focus(), [id]);
  const twice = kind === 'role' && draft.employer.trim() && draft.title.trim() && roleTwice(bank, draft, editing);

  const save = async () => {
    const roleInput = {
      employer: draft.employer,
      title: draft.title,
      start: draft.start.trim(),
      end: draft.present ? 'present' : draft.end.trim(),
      kind: draft.roleKind,
      stack: draft.stack,
      link: draft.link,
    };
    const projectInput = {
      name: draft.name,
      tagline: draft.tagline,
      date: draft.date,
      link: draft.link,
      stack: draft.stack,
    };
    const result = await run((current) =>
      split
        ? splitEntry(current, split.from, draft.picks, kind === 'role' ? roleInput : projectInput)
        : kind === 'role'
          ? editing
            ? editRole(current, editing, roleInput)
            : addRole(current, roleInput)
          : editing
            ? editProject(current, editing, projectInput)
            : addProject(current, projectInput),
    );
    if (result?.kind === 'ok') {
      clean();
      onDone(result.id ?? editing ?? '', result.count);
    }
  };

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <h2 id={`${id}-title`} tabIndex={-1} className="type-card-title">
        {split ? mg.splitTitle(split.name) : editing ? (kind === 'role' ? w.editRole : w.editProject) : kind === 'role' ? w.addRole : w.addProject}
      </h2>
      <SaveForm onSave={save} busy={busy}>
        {split && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 type-body-strong">{mg.splitPick}</legend>
            <p className="max-w-[68ch] text-ink-2 type-small">{mg.splitPickHelp}</p>
            {split.facts.map((fact) => (
              <label key={fact.id} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-tile bg-background p-3 type-body">
                <Checkbox
                  checked={draft.picks.includes(fact.id)}
                  onChange={(event) => {
                    const on = event.target.checked;
                    set((held) => ({ picks: on ? [...held.picks, fact.id] : held.picks.filter((known) => known !== fact.id) }));
                  }}
                  top
                />
                {fact.text}
              </label>
            ))}
          </fieldset>
        )}
        {kind === 'role' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t.import.fields.employer} required value={draft.employer} onChange={(employer) => set({ employer })} />
            <TextField label={t.import.fields.title} required value={draft.title} onChange={(title) => set({ title })} />
            <TextField label={t.import.fields.start} required placeholder="2024-09" inputMode="numeric" value={draft.start} onChange={(start) => set({ start })} help={t.import.fields.monthHelp} />
            <div className="flex flex-col gap-2">
              {!draft.present && (
                <TextField label={t.import.fields.end} required placeholder="2025-03" inputMode="numeric" value={draft.end} onChange={(end) => set({ end })} help={t.import.fields.monthHelp} />
              )}
              <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
                <Checkbox checked={draft.present} onChange={(event) => set({ present: event.target.checked })} />
                {t.import.fields.present}
              </label>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-kind`} className="type-body-strong">
                {t.import.fields.roleKind}
              </label>
              <Select<RoleKind>
                id={`${id}-kind`}
                label={t.import.fields.roleKind}
                value={draft.roleKind}
                options={ROLE_KINDS.map((value) => ({
                  value,
                  label: e.kinds[value],
                }))}
                onChange={(roleKind) => set({ roleKind })}
                className="w-full"
              />
            </div>
            <TextField label={t.import.fields.link} type="url" value={draft.link} onChange={(link) => set({ link })} help={t.import.fields.linkHelp} />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={t.import.fields.name} required value={draft.name} onChange={(name) => set({ name })} />
            <TextField label={e.fields.tagline} value={draft.tagline} onChange={(tagline) => set({ tagline })} />
            <TextField label={t.import.fields.link} type="url" value={draft.link} onChange={(link) => set({ link })} help={t.import.fields.linkHelp} />
            <TextField label={t.import.fields.date} value={draft.date} onChange={(date) => set({ date })} />
          </div>
        )}
        <ChipField label={t.import.fields.stack} help={t.import.fields.stackHelp} values={draft.stack} onChange={(stack) => set({ stack })} />
        {twice && <p className="max-w-[68ch] type-small">{w.roleTwice}</p>}
        {reason}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" disabled={busy}>
            {w.save}
          </Button>
          {/* Off with Save: what is being saved can't be taken back by a Cancel. */}
          <Button
            disabled={busy}
            onClick={async (event) => {
              // Read before the ask: the event's target is gone once the handler has awaited.
              const origin = event.currentTarget;
              if (dirty && !(await askLeave(w.leave, origin, 'discard'))) return;
              clean();
              onCancel();
            }}
          >
            {w.cancel}
          </Button>
        </div>
      </SaveForm>
    </Card>
  );
}

/** Adds or edits a fact. Skills are the bank's own; a new one can be added here. */
function FactForm({ bank, parent, fact, onDone, onCancel, onDirty }: { bank: FactBank; parent: string; fact?: Fact; onDone: () => void; onCancel: () => void; onDirty: (dirty: boolean) => void }) {
  const id = useId();
  const skillForm = `${id}-new-skill`;
  const { run, busy, saving, reason } = useEdit();
  // The new-skill row has its own reason, shown beside it.
  const skillEdit = useEdit();
  const working = busy || skillEdit.busy;
  const { value, dirty, set, clean } = useDraft(
    () => ({ text: fact?.text ?? '', proof: fact?.proof ?? '', skills: fact?.skills ?? [], notForCv: Boolean(fact?.flags.notForCv), alwaysShow: Boolean(fact?.flags.alwaysShow) }),
    saving,
    onDirty,
  );
  const { text, proof, skills, notForCv, alwaysShow } = value;
  // Typed for the bank, not for the fact, so it alone is no work to lose. It closes with the form all the same.
  const newOne = useDraft({ name: '', group: 'tool' as SkillGroup }, saving);
  useLeaveGuard(dirty);
  // An opened form takes focus at its title.
  useEffect(() => document.getElementById(`${id}-title`)?.focus(), [id]);
  // A fact from a file keeps its source only while its numbers stay the same (FRD D24).
  const ownsNow = fact && fact.from.kind !== 'self' && numbersOf(text).sort().join('|') !== [...fact.numbers].sort().join('|');

  const save = async () => {
    const input = { text, proof, skills, notForCv, alwaysShow };
    const result = await run((current, reserved) => (fact ? editFact(current, fact.id, input) : addFact(current, parent, input, reserved)));
    if (result?.kind === 'ok') {
      clean();
      onDone();
    }
  };
  const newSkill = async () => {
    const { name, group } = newOne.value;
    const result = await skillEdit.run((current) => addSkill(current, { name, group }));
    if (result?.kind === 'ok') {
      set((held) => ({ skills: [...held.skills, name.trim().replace(/\s+/g, ' ')] }));
      newOne.set((held) => ({ name: afterSending(name)(held.name) }));
      // The button turns off once the name is cleared, so focus goes back to the name. Not from the fact's own text, where
      // somebody may be typing again by now.
      focusAndShow(document.getElementById(`${id}-skills`)?.querySelector('input'), null);
    }
  };

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <h3 id={`${id}-title`} tabIndex={-1} className="type-card-title">
        {fact ? w.editFact : w.addFact}
      </h3>
      <SaveForm onSave={save} busy={busy}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-text`} className="type-body-strong">
            {w.factText}
          </label>
          <textarea
            id={`${id}-text`}
            value={text}
            rows={3}
            readOnly={busy}
            onChange={(event) => set({ text: event.target.value })}
            aria-describedby={`${id}-help`}
            className={cx(INPUT, 'min-h-20 rounded-tile py-2')}
          />
          <p id={`${id}-help`} className="max-w-[68ch] text-ink-2 type-small">
            {fact && fact.from.kind !== 'self' ? w.numbersRule(fact.from.kind) : w.factHelp}
          </p>
          {ownsNow && fact.from.kind !== 'self' && <p className="max-w-[68ch] type-small">{w.becomesYours(fact.from.kind)}</p>}
        </div>
        <TextField label={w.proof} type="url" value={proof} onChange={(proof) => set({ proof })} help={w.proofHelp} />
        <fieldset id={`${id}-skills`} className="flex flex-col gap-2">
          <legend className="mb-1 type-body-strong">{w.skills}</legend>
          {bank.skills.length === 0 ? (
            <p className="text-ink-2 type-small">{w.noSkills}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {bank.skills.map((skill) => {
                const on = skills.includes(skill.name);
                return (
                  <button
                    key={skill.name}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set((held) => ({ skills: on ? held.skills.filter((name) => name !== skill.name) : [...held.skills, skill.name] }))}
                    className={cx('inline-flex min-h-9 cursor-pointer items-center rounded-pill px-3 type-button', on ? 'bg-inverse text-inverse-foreground' : 'bg-card-nested hover:brightness-95')}
                  >
                    {skill.name}
                  </button>
                );
              })}
            </div>
          )}
          {/* The name field and Add belong to the New skill form after the fact's form (forms can't nest), so Enter in
              the name adds a skill and never saves the fact. A disabled Add button stops Enter too. The group Select's
              trigger is type="button", so it never submits. */}
          <div className="flex flex-wrap items-end gap-2">
            <TextField form={skillForm} label={w.newSkill} value={newOne.value.name} onChange={(name) => newOne.set({ name })} className="min-w-0 flex-1 basis-48" />
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-group`} className="type-body-strong">
                {w.group}
              </label>
              <Select<SkillGroup>
                id={`${id}-group`}
                label={w.group}
                value={newOne.value.group}
                options={SKILL_GROUPS.map((value) => ({
                  value,
                  label: w.groups[value],
                }))}
                onChange={(group) => newOne.set({ group })}
                className="w-40"
              />
            </div>
            <Button type="submit" form={skillForm} icon={Plus} disabled={working || !newOne.value.name.trim()}>
              {w.addSkill}
            </Button>
          </div>
          {skillEdit.reason}
        </fieldset>
        <div className="flex flex-col gap-1">
          <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
            <Checkbox checked={notForCv} onChange={(event) => set({ notForCv: event.target.checked })} />
            {e.notForCv}
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
            <Checkbox checked={alwaysShow} onChange={(event) => set({ alwaysShow: event.target.checked })} />
            {e.alwaysShow}
          </label>
        </div>
        {reason}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" disabled={working}>
            {w.save}
          </Button>
          <Button
            disabled={busy}
            onClick={async (event) => {
              // Read before the ask: the event's target is gone once the handler has awaited.
              const origin = event.currentTarget;
              if (dirty && !(await askLeave(w.leave, origin, 'discard'))) return;
              clean();
              onCancel();
            }}
          >
            {w.cancel}
          </Button>
        </div>
      </SaveForm>
      {/* Empty and hidden: the New skill name field and Add reach it by their form attribute. */}
      <form
        id={skillForm}
        noValidate
        hidden
        onSubmit={(event) => {
          event.preventDefault();
          if (newOne.value.name.trim()) void newSkill();
        }}
      />
    </Card>
  );
}

/**
 * The entries with their facts, editable. `renderFact` draws a fact's words, so
 * the Bank screen's fact card stays in one place. `empty` shows while there are
 * no entries.
 */
export function EditableEntries({ bank, renderFact, empty }: { bank: FactBank; renderFact: (fact: Fact) => ReactNode; empty: ReactNode }) {
  const { actions } = useApp();
  // Labels that tell twins apart (two roles with one employer and title), for the list and the merge choice.
  const labels = entryLabels(bank);
  const items = [
    ...bank.roles.map((role) => ({
      id: role.id,
      kind: 'role' as const,
      name: labels.get(role.id) ?? `${role.title}, ${role.employer}`,
    })),
    ...bank.projects.map((project) => ({
      id: project.id,
      kind: 'project' as const,
      name: labels.get(project.id) ?? project.name,
    })),
  ];
  const [selected, setSelected] = useState(items[0]?.id ?? '');
  // A form about one entry keeps the entry it was opened on: if another tab takes that entry away, the list falls
  // back to another entry, and the form must never follow it there (FRD D24).
  type OnEntry = { entry: string; entryKind: EntryKind; entryName: string };
  const [form, setForm] = useState<
    | { kind: 'add-role' | 'add-project' }
    | ({ kind: 'edit-entry' } & OnEntry)
    | ({ kind: 'add-fact' } & OnEntry)
    | { kind: 'edit-fact'; id: string }
    | ({ kind: 'merge' } & OnEntry)
    | ({ kind: 'split' } & OnEntry)
    | null
  >(null);
  // Each opening of a form has its number, so a form opened anew starts anew, and a save that lands after its own form was
  // replaced (a switch asks about the words, and can't stop the save) closes no other one.
  const [opening, setOpening] = useState(0);
  const shownOpening = useRef(opening);
  shownOpening.current = opening;
  // What the last merge or split moved, in the newest data: a stale screen's count may differ (part 2c).
  const [said, setSaid] = useState<{ text: string; count: number } | null>(null);
  const saidLine = useRef<HTMLParagraphElement>(null);
  const [mergeTarget, setMergeTarget] = useState('');
  const { run, busy, reason, refuse } = useEdit();
  const headingId = `${useId()}-entry`;
  const arrowId = (index: number, way: 'up' | 'down') => `${headingId}-fact-${index}-${way}`;
  // Whether the open form holds words not yet saved: switching away asks first.
  const formDirty = useRef(false);
  const onDirty = useCallback((dirty: boolean) => {
    formDirty.current = dirty;
  }, []);
  const switchTo = async (next: typeof form, entry?: string): Promise<boolean> => {
    if (formDirty.current && !(await askLeave(w.leave))) return false;
    formDirty.current = false;
    setSaid(null);
    setForm(next);
    setOpening((count) => count + 1);
    if (entry !== undefined) setSelected(entry);
    return true;
  };
  const addRole = useRef<HTMLButtonElement>(null);
  // The one way out of a change: what changed is drawn first, with what it says, and only then the focus moves and the
  // sentence is brought on the screen. Focus goes to the entry's heading, never to the page: with no entry left, to Add a
  // role, which is always drawn. The sentence stands right beside either. `pressed` is the Delete that was pressed:
  // it can stay on the page as the next entry's.
  const say = (words?: string) => {
    // Counted, so the same sentence twice (a second fact deleted) is drawn anew and still read out.
    if (words !== undefined) setSaid((before) => ({ text: words, count: (before?.count ?? 0) + 1 }));
  };
  const finish = (change: () => void, words?: string, pressed?: Element) => {
    flushSync(() => {
      change();
      say(words);
    });
    focusAndShow(document.getElementById(headingId) ?? addRole.current, saidLine.current, pressed);
  };
  const closeForm = (entry?: string, words?: string, pressed?: Element) => {
    // `opening` is the one this was drawn with. With another form open by now, only the words are said.
    if (opening !== shownOpening.current) return say(words);
    formDirty.current = false;
    finish(() => {
      setForm(null);
      if (entry !== undefined) setSelected(entry);
    }, words, pressed);
  };
  const current = items.find((item) => item.id === selected) ?? items[0];
  // The entry the open form was opened on, and whether it is still in the bank.
  const onEntry = form && 'entry' in form ? form : null;
  const formEntryGone = onEntry !== null && !items.some((item) => item.id === onEntry.entry);
  const on = (kind: 'edit-entry' | 'add-fact' | 'merge' | 'split') => (current ? { kind, entry: current.id, entryKind: current.kind, entryName: current.name } : null);
  const facts = current ? bank.facts.filter((fact) => fact.parent === current.id).sort((a, b) => a.order - b.order) : [];
  const role = current ? bank.roles.find((known) => known.id === current.id) : undefined;
  const project = current ? bank.projects.find((known) => known.id === current.id) : undefined;
  const count = (id: string) => bank.facts.filter((fact) => fact.parent === id).length;

  // Entries this one can be merged into: the others of its kind.
  const sameKind = current ? items.filter((item) => item.kind === current.kind && item.id !== current.id) : [];
  // Worked out from what is offered now: a target another tab took away is never kept.
  const target = mergeChoice(sameKind, mergeTarget);
  // The bank as this screen holds it now, read after an await: the confirm is worked out from it.
  const shownBank = useRef(bank);
  shownBank.current = bank;
  const linking = (ids: string[]) => (ids.length > 0 ? actions.applicationsLinking(ids) : Promise.resolve(0));
  const mergeNow = async (origin: Element) => {
    // With its entry gone, the confirm could only name the entry the list fell back to: no confirm, no merge.
    if (!current || !target || form?.kind !== 'merge' || formEntryGone) return;
    const source = form.entry;
    const into = target.id;
    const result = await confirmedChange(run, refuse, {
      words: strings.confirm.merge,
      origin,
      bank: () => shownBank.current,
      apps: () => linking(entryFactIds(shownBank.current, source)),
      sentence: (held, apps) => mergeSentence(held, source, into, apps),
      change: (latest) => mergeEntries(latest, source, into),
    });
    if (result?.kind !== 'ok') return;
    // The count is what moved in the newest data, not what this screen showed.
    closeForm(into, mg.merged(result.count ?? 0, target.name));
  };
  const removeThis = async (origin: Element) => {
    if (!current) return;
    const id = current.id;
    const name = current.name;
    const result = await confirmedChange(run, refuse, {
      words: current.kind === 'role' ? strings.confirm.removeRole : strings.confirm.removeProject,
      origin,
      bank: () => shownBank.current,
      apps: () => linking(entryFactIds(shownBank.current, id)),
      sentence: (held, apps) => removeEntrySentence(held, id, apps),
      change: (latest) => removeEntry(latest, id),
    });
    if (result?.kind !== 'ok') return;
    closeForm('', w.entryRemoved(name), origin);
  };
  // The fact's card is gone with its buttons: the status line says so, and the entry's heading takes focus.
  const removeOne = async (fact: Fact, origin: Element) => {
    const result = await confirmedChange(run, refuse, {
      words: strings.confirm.removeFact,
      origin,
      bank: () => shownBank.current,
      apps: () => linking([fact.id]),
      sentence: (held, apps) => removeFactSentence(held, fact.id, apps),
      change: (latest) => removeFact(latest, fact.id),
    });
    if (result?.kind !== 'ok') return;
    finish(() => {}, w.factRemoved, origin);
  };

  // A move disables both arrows while it is saved, and the one that was pressed drops the focus. The move only asks
  // for the focus here; the effect below gives it once the arrows can be used again.
  const [moved, setMoved] = useState<{ id: string; way: 'up' | 'down' } | null>(null);
  const moveOne = async (fact: Fact, way: 'up' | 'down') => {
    const result = await run((latest) => moveFact(latest, fact.id, way));
    if (result?.kind === 'ok') setMoved({ id: fact.id, way });
  };

  // No list of deps: `facts` is a new array on every render, so a list would say the same. With nothing asked this
  // returns at once. It is a passive effect, run after the render where `busy` is false is on the page, so the arrow
  // it names is enabled there (a frame callback could run before that render, and focus a disabled button).
  useEffect(() => {
    if (!moved || busy) return;
    // Used once: a later render never moves the focus.
    setMoved(null);
    // The focus stays wherever the user put it while the move was saved.
    if (!focusLost(document.activeElement, document.body)) return;
    // The place is read from the facts this render drew, the shown entry's alone: the fact's row, or none.
    const index = facts.findIndex((fact) => fact.id === moved.id);
    const arrow = arrowAfterMove(index, facts.length, moved.way);
    const target = (arrow ? document.getElementById(arrowId(index, arrow)) : null) ?? document.getElementById(headingId) ?? addRole.current;
    target?.focus();
  });

  const words = said && <span key={said.count}>{said.text}</span>;
  const fields: [string, string][] = role
    ? [
        [e.fields.dates, e.dates(role.start, role.end)],
        [e.fields.kind, e.kinds[role.kind]],
        [e.fields.stack, role.stack.join(', ') || e.none],
        ...(role.link ? [[e.fields.link, role.link] as [string, string]] : []),
      ]
    : project
      ? [
          ...(project.tagline ? [[e.fields.tagline, project.tagline] as [string, string]] : []),
          ...(project.date ? [[e.fields.date, project.date] as [string, string]] : []),
          [e.fields.stack, project.stack.join(', ') || e.none],
          ...(project.link ? [[e.fields.link, project.link] as [string, string]] : []),
        ]
      : [];

  const adding = form?.kind === 'add-role' || form?.kind === 'add-project';

  return (
    <div className="flex flex-col gap-gutter">
      <div className="flex flex-wrap gap-2">
        <Button ref={addRole} icon={Plus} onClick={() => switchTo({ kind: 'add-role' })}>
          {w.addRole}
        </Button>
        <Button icon={Plus} onClick={() => switchTo({ kind: 'add-project' })}>
          {w.addProject}
        </Button>
      </div>
      {/* What was said when no entry is left. Always present, empty until then, so it is read out when it arrives. */}
      <p ref={current ? undefined : saidLine} role="status" className={cx('type-small empty:hidden', SAID_ROOM)}>
        {!current && words}
      </p>
      {adding && (
        <EntryForm
          key={opening}
          kind={form.kind === 'add-role' ? 'role' : 'project'}
          bank={bank}
          onDone={(id) => closeForm(id)}
          onCancel={() => closeForm()}
          onDirty={onDirty}
        />
      )}
      {items.length === 0 || !current ? (
        !adding && empty
      ) : (
        <div className="grid gap-gutter lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <section aria-label={e.listLabel}>
            <ul className="flex flex-col gap-2">
              {items.map((item) => {
                const active = item.id === current.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => switchTo(null, item.id)}
                      className={cx('flex w-full cursor-pointer flex-col items-start gap-1 rounded-card p-4 text-left', active ? 'on-inverse' : 'bg-card hover:brightness-95')}
                    >
                      <span className="text-ink-2 type-eyebrow">{item.kind === 'role' ? e.role : e.project}</span>
                      <span className="type-body-strong">{item.name}</span>
                      <span className="text-ink-2 type-readout tabular">{e.facts(count(item.id))}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          <div className="flex min-w-0 flex-col gap-3">
            {/* Above the entry whose heading takes the focus: on a phone the whole list stands between it and the top. */}
            <p ref={saidLine} role="status" className={cx('px-2 type-small empty:hidden', SAID_ROOM)}>
              {words}
            </p>
            {formEntryGone && (
              <p role="status" className="max-w-[68ch] type-small">
                {w.entryGone}
              </p>
            )}
            {form?.kind === 'edit-entry' ? (
              <EntryForm key={opening} kind={form.entryKind} bank={bank} editing={form.entry} onDone={() => closeForm()} onCancel={() => closeForm()} onDirty={onDirty} />
            ) : form?.kind === 'split' ? (
              <EntryForm
                key={opening}
                kind={form.entryKind}
                bank={bank}
                split={{ from: form.entry, name: form.entryName, facts: formEntryGone ? [] : facts }}
                onDone={(id, count) => {
                  closeForm(id, mg.splitDone(count ?? 0));
                }}
                onCancel={() => closeForm()}
                onDirty={onDirty}
              />
            ) : (
              <Card className="flex flex-col gap-3">
                <Eyebrow>{current.kind === 'role' ? e.role : e.project}</Eyebrow>
                <h2 id={headingId} tabIndex={-1} className="type-card-title">
                  {current.name}
                </h2>
                <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[max-content_minmax(0,1fr)]">
                  {fields.map(([name, value]) => (
                    <div key={name} className="contents">
                      <dt className="text-ink-2 type-small">{name}</dt>
                      <dd className="min-w-0 break-words type-body">{value}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex flex-wrap gap-2">
                  <Button icon={Pencil} onClick={() => switchTo(on('edit-entry'))}>
                    {w.edit}
                  </Button>
                  {sameKind.length > 0 && (
                    <Button
                      icon={Merge}
                      onClick={async () => {
                        if (await switchTo(on('merge'))) setMergeTarget(sameKind[0]?.id ?? '');
                      }}
                    >
                      {mg.mergeInto}
                    </Button>
                  )}
                  {facts.length > 0 && (
                    <Button icon={Split} onClick={() => switchTo(on('split'))}>
                      {mg.split}
                    </Button>
                  )}
                  <Button icon={Trash2} variant="destructive" disabled={busy} onClick={(event) => void removeThis(event.currentTarget)}>
                    {w.remove}
                  </Button>
                </div>
              </Card>
            )}
            {form?.kind === 'merge' && (
              <Card as="section" aria-labelledby={`${headingId}-merge`} className="flex flex-col gap-3">
                <h3 id={`${headingId}-merge`} tabIndex={-1} className="type-card-title">
                  {mg.mergeInto}
                </h3>
                {target ? (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={`${headingId}-target`} className="type-body-strong">
                      {mg.target}
                    </label>
                    <Select<string>
                      id={`${headingId}-target`}
                      label={mg.target}
                      value={target.id}
                      options={sameKind.map((item) => ({ value: item.id, label: item.name }))}
                      onChange={setMergeTarget}
                      className="w-full"
                    />
                  </div>
                ) : (
                  <p role="status" className="max-w-[68ch] type-body">
                    {mg.noTarget}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button icon={Merge} variant="primary" disabled={busy || !target || formEntryGone} onClick={(event) => void mergeNow(event.currentTarget)}>
                    {mg.merge}
                  </Button>
                  <Button onClick={() => closeForm()}>{w.cancel}</Button>
                </div>
              </Card>
            )}
            {facts.length === 0 && form?.kind !== 'add-fact' && <p className="px-2 text-ink-2 type-body">{e.noFacts}</p>}
            <ol className="flex flex-col gap-3">
              {facts.map((fact, index) => (
                <li key={fact.id}>
                  {form?.kind === 'edit-fact' && form.id === fact.id ? (
                    <FactForm key={opening} bank={bank} parent={current.id} fact={fact} onDone={() => closeForm()} onCancel={() => closeForm()} onDirty={onDirty} />
                  ) : (
                    <Card as="article" className="flex flex-col gap-2">
                      {renderFact(fact)}
                      <div className="flex flex-wrap gap-2">
                        <Button icon={Pencil} onClick={() => switchTo({ kind: 'edit-fact', id: fact.id })}>
                          {w.edit}
                        </Button>
                        <IconButton id={arrowId(index, 'up')} icon={ArrowUp} label={w.up} disabled={busy || index === 0} onClick={() => void moveOne(fact, 'up')} />
                        <IconButton id={arrowId(index, 'down')} icon={ArrowDown} label={w.down} disabled={busy || index === facts.length - 1} onClick={() => void moveOne(fact, 'down')} />
                        <IconButton icon={X} label={w.removeFactLabel} disabled={busy} onClick={(event) => void removeOne(fact, event.currentTarget)} />
                      </div>
                    </Card>
                  )}
                </li>
              ))}
            </ol>
            {form?.kind === 'add-fact' ? (
              <FactForm key={opening} bank={bank} parent={form.entry} onDone={() => closeForm()} onCancel={() => closeForm()} onDirty={onDirty} />
            ) : (
              <div>
                <Button icon={Plus} onClick={() => switchTo(on('add-fact'))}>
                  {w.addFact}
                </Button>
              </div>
            )}
            {reason}
          </div>
        </div>
      )}
    </div>
  );
}

/** The person (FR-11.1). Saved whole, by Save or Enter in a field. */
export function PersonForm({ bank }: { bank: FactBank | null }) {
  const p = w.person;
  const start = bank?.person;
  const { run, busy, reason } = useEdit();
  // This form stays open, so its fields work while it is being saved, and what is typed then is unsaved.
  const never = useRef(false);
  const { value, dirty, set: change, clean } = useDraft<{ person: Person; years: string }>(
    () => ({
      person: start ?? {
        name: '',
        email: '',
        phone: '',
        place: '',
        timeZone: '',
        overlap: '',
        workStatus: '',
        yearsOfExperience: 0,
        links: [],
      },
      years: String(start?.yearsOfExperience ?? 0),
    }),
    never,
  );
  const { person, years } = value;
  const shown = useRef(value);
  shown.current = value;
  const [saved, setSaved] = useState(false);
  useLeaveGuard(dirty);
  const heading = useRef<HTMLHeadingElement>(null);
  const saveRow = useRef<HTMLDivElement>(null);
  const savedLine = useRef<HTMLParagraphElement>(null);
  // Save is off while it saves, and drops the focus: it has it again once it works. "Saved." stands right above it.
  const kept = useKeptFocus({ standIn: () => heading.current, busy, said: () => savedLine.current });
  useEffect(() => {
    if (saved) showBoth(saveRow.current, savedLine.current);
  }, [saved]);
  const set = (part: Partial<Person>) => {
    change((held) => ({ person: { ...held.person, ...part } }));
    setSaved(false);
  };
  const save = async () => {
    const sent = value;
    const count = Number(years.trim() || '0');
    const result = await run((current) =>
      updatePerson(current, {
        ...person,
        yearsOfExperience: Number.isFinite(count) ? count : -1,
      }),
    );
    // Saved only when it still holds what was sent: the words typed since are asked about on the way out.
    if (result?.kind === 'ok' && shown.current === sent) {
      clean(sent);
      setSaved(true);
    }
  };
  const field = (key: 'name' | 'email' | 'phone' | 'place' | 'timeZone' | 'overlap' | 'workStatus', help?: string) => (
    <TextField label={p[key]} value={person[key]} onChange={(value) => set({ [key]: value })} help={help} />
  );

  return (
    <Card as="section" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 ref={heading} tabIndex={-1} className="type-card-title">
          {p.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-body">{p.intro}</p>
      </div>
      <SaveForm onSave={save} busy={busy} closes={false}>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('name')}
          {field('email')}
          {field('phone')}
          {field('place', p.placeHelp)}
          {field('timeZone')}
          {field('overlap', p.overlapHelp)}
          {field('workStatus', p.workStatusHelp)}
          <TextField label={p.years} inputMode="numeric" value={years} onChange={(years) => (change({ years }), setSaved(false))} help={p.yearsHelp} />
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 type-body-strong">{p.links}</legend>
          <p className="max-w-[68ch] text-ink-2 type-small">{p.linksHelp}</p>
          {person.links.map((link, index) => (
            <div key={index} className="grid items-end gap-2 rounded-tile bg-background p-3 sm:grid-cols-[1fr_2fr_1fr_auto]">
              <TextField
                label={p.linkLabel}
                value={link.label}
                onChange={(label) =>
                  set({
                    links: person.links.map((known, at) => (at === index ? { ...known, label } : known)),
                  })
                }
              />
              <TextField
                label={p.linkUrl}
                type="url"
                value={link.url}
                onChange={(url) =>
                  set({
                    links: person.links.map((known, at) => (at === index ? { ...known, url } : known)),
                  })
                }
              />
              <TextField
                label={p.linkShow}
                value={link.show}
                onChange={(show) =>
                  set({
                    links: person.links.map((known, at) => (at === index ? { ...known, show } : known)),
                  })
                }
              />
              <IconButton icon={X} label={p.removeLink} data-one-of={person.links.length} onClick={() => set({ links: person.links.filter((_, at) => at !== index) })} />
            </div>
          ))}
          <div>
            <Button
              icon={Plus}
              onClick={() =>
                set({
                  links: [...person.links, { label: '', url: '', show: '' }],
                })
              }
            >
              {p.addLink}
            </Button>
          </div>
        </fieldset>
        {reason}
        {saved && (
          <p ref={savedLine} role="status" className={cx('type-small', SAID_ROOM)}>
            {p.saved}
          </p>
        )}
        <div ref={saveRow} {...kept}>
          <Button type="submit" variant="primary" disabled={busy}>
            {w.save}
          </Button>
        </div>
      </SaveForm>
    </Card>
  );
}
