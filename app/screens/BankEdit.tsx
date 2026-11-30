// Editing the fact bank by hand (FR-11.8, FR-11.1, FR-11.10), part 1: the
// entries with their facts, and the person. Every change goes through
// core/bank-edit.ts, which only returns a bank that reads back, and is applied
// to the newest data inside the save (actions.editBank). Forms keep what the
// user typed when a change is refused, and ask before leaving with unsaved
// words.

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChipField, INPUT, TextField } from '@/components/fields';
import { Select } from '@/components/Select';
import { Button, Card, cx, Eyebrow, IconButton, Reason } from '@/components/ui';
import { ROLE_KINDS, SKILL_GROUPS, type Bank as FactBank, type Fact, type Person, type RoleKind, type SkillGroup } from '@/core/bank';
import {
  addFact,
  addProject,
  addRole,
  addSkill,
  editFact,
  editProject,
  editRole,
  entryReach,
  factReach,
  moveFact,
  numbersOf,
  removeEntry,
  removeFact,
  roleTwice,
  updatePerson,
  type EditResult,
} from '@/core/bank-edit';
import { setLeaveGuard } from '../router';
import { useApp } from '../state';
import { strings } from '../strings';

const t = strings.bank;
const e = t.entries;
const w = t.edit;

/** One change at a time, with the reason for a refusal, announced. */
export function useEdit() {
  const { actions } = useApp();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{
    text: string;
    attempt: number;
  } | null>(null);
  const working = useRef(false);
  const refuse = (text: string) => setProblem((current) => ({ text, attempt: (current?.attempt ?? 0) + 1 }));
  const run = async (change: (bank: FactBank, reserved: ReadonlySet<string>) => EditResult): Promise<EditResult | null> => {
    if (working.current) return null;
    working.current = true;
    setBusy(true);
    const result = await actions.editBank(change).finally(() => {
      working.current = false;
      setBusy(false);
    });
    if (result.kind === 'not-saved') {
      refuse(w.notSaved);
      return null;
    }
    if (result.kind === 'invalid') {
      refuse(result.problem);
      return null;
    }
    setProblem(null);
    return result;
  };
  const reason = problem ? (
    <Reason key={problem.attempt} alert>
      {problem.text}
    </Reason>
  ) : null;
  return { run, busy, reason };
}

/** Asks before leaving while a form holds words not yet saved. */
export function useLeaveGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const stop = setLeaveGuard(() => window.confirm(w.leave), 'bank');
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
});

/** Adds or edits a role or a project. */
function EntryForm({ kind, bank, editing, onDone, onCancel, onDirty }: { kind: EntryKind; bank: FactBank; editing?: string; onDone: (id: string) => void; onCancel: () => void; onDirty: (dirty: boolean) => void }) {
  const id = useId();
  const { run, busy, reason } = useEdit();
  const role = editing ? bank.roles.find((item) => item.id === editing) : undefined;
  const project = editing ? bank.projects.find((item) => item.id === editing) : undefined;
  const [draft, setDraft] = useState<EntryDraft>(() =>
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
        : emptyDraft(),
  );
  const [dirty, setDirty] = useState(false);
  useLeaveGuard(dirty);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  // An opened form takes focus at its title.
  useEffect(() => document.getElementById(`${id}-title`)?.focus(), [id]);
  const set = (change: Partial<EntryDraft>) => {
    setDraft((current) => ({ ...current, ...change }));
    setDirty(true);
  };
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
      kind === 'role' ? (editing ? editRole(current, editing, roleInput) : addRole(current, roleInput)) : editing ? editProject(current, editing, projectInput) : addProject(current, projectInput),
    );
    if (result?.kind === 'ok') {
      setDirty(false);
      onDone(result.id ?? editing ?? '');
    }
  };

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <h2 id={`${id}-title`} tabIndex={-1} className="type-card-title">
        {editing ? (kind === 'role' ? w.editRole : w.editProject) : kind === 'role' ? w.addRole : w.addProject}
      </h2>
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
              <input type="checkbox" checked={draft.present} onChange={(event) => set({ present: event.target.checked })} className="size-5 cursor-pointer accent-[var(--foreground)]" />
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
        <Button variant="primary" disabled={busy} onClick={() => void save()}>
          {w.save}
        </Button>
        <Button
          onClick={() => {
            if (dirty && !window.confirm(w.leave)) return;
            setDirty(false);
            onCancel();
          }}
        >
          {w.cancel}
        </Button>
      </div>
    </Card>
  );
}

/** Adds or edits a fact. Skills are the bank's own; a new one can be added here. */
function FactForm({ bank, parent, fact, onDone, onCancel, onDirty }: { bank: FactBank; parent: string; fact?: Fact; onDone: () => void; onCancel: () => void; onDirty: (dirty: boolean) => void }) {
  const id = useId();
  const { run, busy, reason } = useEdit();
  // The new-skill row has its own reason, shown beside it.
  const skillEdit = useEdit();
  const working = busy || skillEdit.busy;
  const [text, setText] = useState(fact?.text ?? '');
  const [proof, setProof] = useState(fact?.proof ?? '');
  const [skills, setSkills] = useState<string[]>(fact?.skills ?? []);
  const [notForCv, setNotForCv] = useState(Boolean(fact?.flags.notForCv));
  const [alwaysShow, setAlwaysShow] = useState(Boolean(fact?.flags.alwaysShow));
  const [dirty, setDirty] = useState(false);
  const [skillName, setSkillName] = useState('');
  const [skillGroup, setSkillGroup] = useState<SkillGroup>('tool');
  useLeaveGuard(dirty);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  // An opened form takes focus at its title.
  useEffect(() => document.getElementById(`${id}-title`)?.focus(), [id]);
  const touch =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setDirty(true);
    };
  // A fact from a file keeps its source only while its numbers stay the same (FRD D24).
  const ownsNow = fact && fact.from.kind !== 'self' && numbersOf(text).sort().join('|') !== [...fact.numbers].sort().join('|');

  const save = async () => {
    const input = { text, proof, skills, notForCv, alwaysShow };
    const result = await run((current, reserved) => (fact ? editFact(current, fact.id, input) : addFact(current, parent, input, reserved)));
    if (result?.kind === 'ok') {
      setDirty(false);
      onDone();
    }
  };
  const newSkill = async () => {
    const result = await skillEdit.run((current) => addSkill(current, { name: skillName, group: skillGroup }));
    if (result?.kind === 'ok') {
      setSkills((current) => [...current, skillName.trim().replace(/\s+/g, ' ')]);
      setSkillName('');
      setDirty(true);
      // The button turns off once the name is cleared, so focus goes back to the name.
      document.getElementById(`${id}-skills`)?.querySelector('input')?.focus();
    }
  };

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <h3 id={`${id}-title`} tabIndex={-1} className="type-card-title">
        {fact ? w.editFact : w.addFact}
      </h3>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-text`} className="type-body-strong">
          {w.factText}
        </label>
        <textarea
          id={`${id}-text`}
          value={text}
          rows={3}
          onChange={(event) => touch(setText)(event.target.value)}
          aria-describedby={`${id}-help`}
          className={cx(INPUT, 'min-h-20 rounded-tile py-2')}
        />
        <p id={`${id}-help`} className="max-w-[68ch] text-ink-2 type-small">
          {fact && fact.from.kind !== 'self' ? w.numbersRule : w.factHelp}
        </p>
        {ownsNow && <p className="max-w-[68ch] type-small">{w.becomesYours}</p>}
      </div>
      <TextField label={w.proof} type="url" value={proof} onChange={touch(setProof)} help={w.proofHelp} />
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
                  onClick={() => touch(setSkills)(on ? skills.filter((name) => name !== skill.name) : [...skills, skill.name])}
                  className={cx('inline-flex min-h-9 cursor-pointer items-center rounded-pill px-3 type-button', on ? 'bg-inverse text-inverse-foreground' : 'bg-card-nested hover:brightness-95')}
                >
                  {skill.name}
                </button>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <TextField label={w.newSkill} value={skillName} onChange={setSkillName} className="min-w-0 flex-1 basis-48" />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-group`} className="type-body-strong">
              {w.group}
            </label>
            <Select<SkillGroup>
              id={`${id}-group`}
              label={w.group}
              value={skillGroup}
              options={SKILL_GROUPS.map((value) => ({
                value,
                label: w.groups[value],
              }))}
              onChange={setSkillGroup}
              className="w-40"
            />
          </div>
          <Button icon={Plus} disabled={working || !skillName.trim()} onClick={() => void newSkill()}>
            {w.addSkill}
          </Button>
        </div>
        {skillEdit.reason}
      </fieldset>
      <div className="flex flex-col gap-1">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
          <input type="checkbox" checked={notForCv} onChange={(event) => touch(setNotForCv)(event.target.checked)} className="size-5 cursor-pointer accent-[var(--foreground)]" />
          {e.notForCv}
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
          <input type="checkbox" checked={alwaysShow} onChange={(event) => touch(setAlwaysShow)(event.target.checked)} className="size-5 cursor-pointer accent-[var(--foreground)]" />
          {e.alwaysShow}
        </label>
      </div>
      {reason}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={working} onClick={() => void save()}>
          {w.save}
        </Button>
        <Button
          onClick={() => {
            if (dirty && !window.confirm(w.leave)) return;
            setDirty(false);
            onCancel();
          }}
        >
          {w.cancel}
        </Button>
      </div>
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
  const items = [
    ...bank.roles.map((role) => ({
      id: role.id,
      kind: 'role' as const,
      name: `${role.title}, ${role.employer}`,
    })),
    ...bank.projects.map((project) => ({
      id: project.id,
      kind: 'project' as const,
      name: project.name,
    })),
  ];
  const [selected, setSelected] = useState(items[0]?.id ?? '');
  const [form, setForm] = useState<{ kind: 'add-role' | 'add-project' } | { kind: 'edit-entry' } | { kind: 'add-fact' } | { kind: 'edit-fact'; id: string } | null>(null);
  const { run, busy, reason } = useEdit();
  const headingId = `${useId()}-entry`;
  // Whether the open form holds words not yet saved: switching away asks first.
  const formDirty = useRef(false);
  const onDirty = useCallback((dirty: boolean) => {
    formDirty.current = dirty;
  }, []);
  const switchTo = (next: typeof form, entry?: string): boolean => {
    if (formDirty.current && !window.confirm(w.leave)) return false;
    formDirty.current = false;
    setForm(next);
    if (entry !== undefined) setSelected(entry);
    return true;
  };
  // A closed form gives focus to the entry's heading, never to the page.
  const closeForm = (entry?: string) => {
    formDirty.current = false;
    setForm(null);
    if (entry !== undefined) setSelected(entry);
    requestAnimationFrame(() => document.getElementById(headingId)?.focus());
  };
  const current = items.find((item) => item.id === selected) ?? items[0];
  const facts = current ? bank.facts.filter((fact) => fact.parent === current.id).sort((a, b) => a.order - b.order) : [];
  const role = current ? bank.roles.find((known) => known.id === current.id) : undefined;
  const project = current ? bank.projects.find((known) => known.id === current.id) : undefined;
  const count = (id: string) => bank.facts.filter((fact) => fact.parent === id).length;

  const removeThis = async () => {
    if (!current) return;
    const reach = entryReach(bank, current.id);
    const apps = await actions.applicationsLinking(facts.map((fact) => fact.id));
    if (!window.confirm(w.removeEntry(current.name, reach.facts, reach.emptiedSummaries, apps))) return;
    const result = await run((latest) => removeEntry(latest, current.id));
    if (result?.kind === 'ok') closeForm('');
  };
  const removeOne = async (fact: Fact) => {
    const reach = factReach(bank, fact.id);
    const apps = await actions.applicationsLinking([fact.id]);
    if (!window.confirm(w.removeFact(reach.emptiedSummaries, apps))) return;
    await run((latest) => removeFact(latest, fact.id));
  };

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
        <Button icon={Plus} onClick={() => switchTo({ kind: 'add-role' })}>
          {w.addRole}
        </Button>
        <Button icon={Plus} onClick={() => switchTo({ kind: 'add-project' })}>
          {w.addProject}
        </Button>
      </div>
      {adding && (
        <EntryForm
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
            {form?.kind === 'edit-entry' ? (
              <EntryForm kind={current.kind} bank={bank} editing={current.id} onDone={() => closeForm()} onCancel={() => closeForm()} onDirty={onDirty} />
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
                  <Button icon={Pencil} onClick={() => switchTo({ kind: 'edit-entry' })}>
                    {w.edit}
                  </Button>
                  <Button icon={Trash2} variant="destructive" disabled={busy} onClick={() => void removeThis()}>
                    {w.remove}
                  </Button>
                </div>
              </Card>
            )}
            {facts.length === 0 && form?.kind !== 'add-fact' && <p className="px-2 text-ink-2 type-body">{e.noFacts}</p>}
            <ol className="flex flex-col gap-3">
              {facts.map((fact, index) => (
                <li key={fact.id}>
                  {form?.kind === 'edit-fact' && form.id === fact.id ? (
                    <FactForm bank={bank} parent={current.id} fact={fact} onDone={() => closeForm()} onCancel={() => closeForm()} onDirty={onDirty} />
                  ) : (
                    <Card as="article" className="flex flex-col gap-2">
                      {renderFact(fact)}
                      <div className="flex flex-wrap gap-2">
                        <Button icon={Pencil} onClick={() => switchTo({ kind: 'edit-fact', id: fact.id })}>
                          {w.edit}
                        </Button>
                        <IconButton icon={ArrowUp} label={w.up} disabled={busy || index === 0} onClick={() => void run((latest) => moveFact(latest, fact.id, 'up'))} />
                        <IconButton icon={ArrowDown} label={w.down} disabled={busy || index === facts.length - 1} onClick={() => void run((latest) => moveFact(latest, fact.id, 'down'))} />
                        <IconButton icon={X} label={w.removeFactLabel} disabled={busy} onClick={() => void removeOne(fact)} />
                      </div>
                    </Card>
                  )}
                </li>
              ))}
            </ol>
            {form?.kind === 'add-fact' ? (
              <FactForm bank={bank} parent={current.id} onDone={() => closeForm()} onCancel={() => closeForm()} onDirty={onDirty} />
            ) : (
              <div>
                <Button icon={Plus} onClick={() => switchTo({ kind: 'add-fact' })}>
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

/** The person (FR-11.1). Saved whole, by the user's click. */
export function PersonForm({ bank }: { bank: FactBank | null }) {
  const p = w.person;
  const start = bank?.person;
  const { run, busy, reason } = useEdit();
  const [person, setPerson] = useState<Person>(
    () =>
      start ?? {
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
  );
  const [years, setYears] = useState(String(start?.yearsOfExperience ?? 0));
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  useLeaveGuard(dirty);
  const set = (change: Partial<Person>) => {
    setPerson((current) => ({ ...current, ...change }));
    setDirty(true);
    setSaved(false);
  };
  const save = async () => {
    const value = Number(years.trim() || '0');
    const result = await run((current) =>
      updatePerson(current, {
        ...person,
        yearsOfExperience: Number.isFinite(value) ? value : -1,
      }),
    );
    if (result?.kind === 'ok') {
      setDirty(false);
      setSaved(true);
    }
  };
  const field = (key: 'name' | 'email' | 'phone' | 'place' | 'timeZone' | 'overlap' | 'workStatus', help?: string) => (
    <TextField label={p[key]} value={person[key]} onChange={(value) => set({ [key]: value })} help={help} />
  );

  return (
    <Card as="section" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="type-card-title">{p.title}</h2>
        <p className="max-w-[68ch] text-ink-2 type-body">{p.intro}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('name')}
        {field('email')}
        {field('phone')}
        {field('place', p.placeHelp)}
        {field('timeZone')}
        {field('overlap', p.overlapHelp)}
        {field('workStatus', p.workStatusHelp)}
        <TextField label={p.years} inputMode="numeric" value={years} onChange={(value) => (setYears(value), setDirty(true), setSaved(false))} help={p.yearsHelp} />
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
            <IconButton icon={X} label={p.removeLink} onClick={() => set({ links: person.links.filter((_, at) => at !== index) })} />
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
        <p role="status" className="type-small">
          {p.saved}
        </p>
      )}
      <div>
        <Button variant="primary" disabled={busy} onClick={() => void save()}>
          {w.save}
        </Button>
      </div>
    </Card>
  );
}
