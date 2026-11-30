// The fact bank (FRD §6.11, DESIGN.md "Bank"): every true thing a CV may say,
// and the import that fills it from the user's write-ups (FR-11.4, FR-11.6),
// with the conflicts between sources for the user to settle (FR-11.7).
//
// Nothing reaches the bank without the user's word: each suggested fact is
// kept, edited or dropped, and an entry is added only by "Add to bank". The
// screen holds the suggestions and the choices; the bank itself is always the
// newest one in the data, so another tab's change is built on (FRD D24).

import { Check, CircleDashed, FileText, Info, Link2, Plus, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChipField, ChoicePills, INPUT, TextField } from '@/components/fields';
import { Select } from '@/components/Select';
import { Banner, Button, Card, cx, Eyebrow, EmptyState, IconTile, Reason } from '@/components/ui';
import { ROLE_KINDS, type Bank as FactBank, type Fact, type RoleKind } from '@/core/bank';
import type { ClaimValue, Conflict } from '@/core/bank-conflicts';
import type { FactDecision } from '@/core/bank-import';
import { webAddress } from '@/core/profile-draft';
import type { SuggestedEntry, WriteUpFile } from '@/core/write-ups';
import {
  bankCounts,
  canSettle,
  importView,
  settledKey,
  readMonth,
  readWriteUpFiles,
  startingTarget,
  targetOf,
  targetProblems,
  type SkippedFile,
  type TargetForm,
} from '../bank-screen';
import { setLeaveGuard } from '../router';
import { useApp } from '../state';
import { strings } from '../strings';

const t = strings.bank;
const e = t.entries;
const im = t.import;

type Tab = 'entries' | 'import';
type Decision = FactDecision['kind'];

interface Pending {
  id: string;
  entry: SuggestedEntry;
  form: TargetForm;
  decisions: (Decision | null)[];
  edits: string[];
  showErrors: boolean;
  problem: string | null;
  /** Counts tries that were refused, so each refusal is announced again, even with the same words. */
  attempt: number;
}

const fresh = (id: string, entry: SuggestedEntry): Pending => ({
  id,
  entry,
  form: startingTarget(entry),
  decisions: entry.facts.map(() => null),
  edits: entry.facts.map((fact) => fact.text),
  showErrors: false,
  problem: null,
  attempt: 0,
});

export function Bank() {
  const { data } = useApp();
  const bank = data.bank ?? null;
  const [tab, setTab] = useState<Tab>('entries');
  const [files, setFiles] = useState<WriteUpFile[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [read, setRead] = useState<{ files: number; skipped: SkippedFile[]; overLimit: number } | null>(null);
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  // Lime only for what reached the bank (DESIGN.md, Tints). A skip is plain news.
  const [status, setStatus] = useState<{ text: string; saved: boolean; at: number } | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const nextId = useRef(0);
  const tabsId = useId();

  // Leaving with suggestions not yet added or skipped loses the choices made on them: ask first.
  useEffect(() => {
    if (pending.length === 0) return;
    const stopGuard = setLeaveGuard(() => window.confirm(im.leave), 'bank');
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      stopGuard();
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [pending.length]);

  const view = useMemo(() => importView(bank, files), [bank, files]);
  const conflicts = view.conflicts.filter((conflict) => !settled.has(settledKey(conflict)));

  const announce = (text: string, saved: boolean) => setStatus({ text, saved, at: Date.now() });

  // After the card it came from is gone, focus goes to what happened, so it isn't lost on the page. Run once the
  // status is on the page, for every new one.
  useEffect(() => {
    if (status) statusRef.current?.focus();
  }, [status]);

  const onFiles = async (picked: File[]) => {
    const result = await readWriteUpFiles(picked);
    // A file still waiting keeps the text its card was made from, so the card and the conflicts read the same words.
    const waiting = new Set(pending.map((item) => item.entry.file));
    const incoming = result.files.filter((file) => !waiting.has(file.name));
    const names = new Set(incoming.map((file) => file.name));
    setFiles((current) => [...current.filter((file) => !names.has(file.name)), ...incoming]);
    const entries = importView(null, incoming).entries;
    setPending((current) => {
      // A file already waiting keeps the choices made on it.
      const known = new Set(current.map((item) => item.entry.file));
      const added = entries.filter((entry) => !known.has(entry.file)).map((entry) => fresh(`s${nextId.current++}`, entry));
      return [...current, ...added];
    });
    setRead({ files: result.files.length, skipped: result.skipped, overLimit: result.overLimit });
    setStatus(null);
  };

  const panels: Record<Tab, ReactNode> = {
    entries: bank && bank.roles.length + bank.projects.length > 0 ? (
      <Entries bank={bank} />
    ) : (
      <EmptyState
        title={t.empty.title}
        body={t.empty.body}
        action={
          <Button
            variant="primary"
            onClick={() => {
              setTab('import');
              // The button goes with the panel: focus moves to the tab now shown, not to the page.
              requestAnimationFrame(() => document.getElementById(`${tabsId}-import`)?.focus());
            }}
          >
            {t.empty.action}
          </Button>
        }
      />
    ),
    import: (
      <div className="flex flex-col gap-gutter">
        <ImportIntro waiting={pending.length > 0} onFiles={onFiles} />
        {read && <ReadSummary read={read} waiting={pending.length} />}
        {status && (
          <p
            ref={statusRef}
            tabIndex={-1}
            role="status"
            className={cx('flex items-center gap-3 rounded-card px-4 py-3 type-body outline-none', status.saved ? 'on-tint bg-tint-lime' : 'bg-card-nested')}
          >
            <IconTile icon={status.saved ? Check : Info} className={status.saved ? 'bg-tint-lime-deep' : 'bg-background'} />
            {status.text}
          </p>
        )}
        {conflicts.length > 0 && (
          <section aria-labelledby="conflicts-title" className="flex flex-col gap-3">
            <header className="px-2">
              <h2 id="conflicts-title" className="type-card-title">
                {im.conflictsTitle}
              </h2>
              <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{im.conflictsBody}</p>
            </header>
            {conflicts.map((conflict) => (
              <ConflictCard
                key={settledKey(conflict)}
                conflict={conflict}
                settleable={canSettle(bank, conflict)}
                onSettled={(what) => {
                  setSettled((current) => new Set([...current, settledKey(conflict)]));
                  announce(im.settled(what), true);
                }}
              />
            ))}
          </section>
        )}
        {pending.length > 0 && (
          <ol className="flex flex-col gap-gutter">
            {pending.map((item) => (
              <li key={item.id}>
                <SuggestionCard
                  item={item}
                  bank={bank}
                  onChange={(next) => setPending((current) => current.map((known) => (known.id === item.id ? next : known)))}
                  onDone={(message, saved) => {
                    setPending((current) => current.filter((known) => known.id !== item.id));
                    announce(message, saved);
                  }}
                />
              </li>
            ))}
          </ol>
        )}
        {read && pending.length === 0 && !status && <p className="px-2 text-ink-2 type-body">{im.allDone}</p>}
        {view.untied.length > 0 && <Untied untied={view.untied} />}
      </div>
    ),
  };

  const order: Tab[] = ['entries', 'import'];
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next = order[(order.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length] ?? 'entries';
    setTab(next);
    document.getElementById(`${tabsId}-${next}`)?.focus();
  };

  return (
    <div className="flex max-w-[1100px] flex-col gap-gutter">
      <header className="px-2 pt-2">
        <h1 className="type-title">{t.title}</h1>
        <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{t.intro}</p>
        <p className="mt-3 text-ink-2 type-readout tabular">{t.readout(bankCounts(bank))}</p>
      </header>
      <div role="tablist" aria-label={t.tabsLabel} className="flex flex-wrap gap-2 px-2">
        {order.map((name) => (
          <button
            key={name}
            id={`${tabsId}-${name}`}
            type="button"
            role="tab"
            aria-selected={tab === name}
            aria-controls={`${tabsId}-${name}-panel`}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => setTab(name)}
            onKeyDown={onTabKey}
            className={cx(
              'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-pill px-4 type-button transition-[background-color,color] duration-150 ease-out-quint',
              tab === name ? 'bg-inverse text-inverse-foreground' : 'text-ink-2 hover:bg-card-nested hover:text-foreground',
            )}
          >
            {tab === name && <Check size={16} strokeWidth={1.75} aria-hidden />}
            {t.tabs[name]}
          </button>
        ))}
      </div>
      <div id={`${tabsId}-${tab}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`}>
        {panels[tab]}
      </div>
    </div>
  );
}

/** A fact's words, whole, with its numbers set in the data face so they stand out for checking (DESIGN.md, Fact card). */
function FactText({ text, numbers }: { text: string; numbers: readonly string[] }) {
  const escaped = [...new Set(numbers)].filter(Boolean).sort((a, b) => b.length - a.length).map((number) => number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return <>{text}</>;
  const parts = text.split(new RegExp(`(?<![\\d.,])(${escaped.join('|')})(?![\\d])`, 'g'));
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className="type-data">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** A proof as a link only when it is a web address; anything else is shown as text, never made clickable. */
function ProofLink({ proof }: { proof: string }) {
  const href = webAddress(proof);
  if (!href) return <>{proof}</>;
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">
      {proof}
    </a>
  );
}

function SourceBadge({ fact }: { fact: Fact }) {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-pill bg-card-nested px-2.5 type-readout">
      {fact.proof ? <Link2 size={13} strokeWidth={1.75} aria-hidden /> : <CircleDashed size={13} strokeWidth={1.75} aria-hidden />}
      {e.sources[fact.from.kind]}
    </span>
  );
}

function Entries({ bank }: { bank: FactBank }) {
  const items = [
    ...bank.roles.map((role) => ({ id: role.id, kind: 'role' as const, name: `${role.title}, ${role.employer}` })),
    ...bank.projects.map((project) => ({ id: project.id, kind: 'project' as const, name: project.name })),
  ];
  const [selected, setSelected] = useState(items[0]?.id ?? '');
  // An entry another tab removed falls back to the first one.
  const current = items.find((item) => item.id === selected) ?? items[0];
  if (!current) return null;
  const facts = bank.facts.filter((fact) => fact.parent === current.id).sort((a, b) => a.order - b.order);
  const role = bank.roles.find((known) => known.id === current.id);
  const project = bank.projects.find((known) => known.id === current.id);
  const count = (id: string) => bank.facts.filter((fact) => fact.parent === id).length;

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

  return (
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
                  onClick={() => setSelected(item.id)}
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
        <Card className="flex flex-col gap-3">
          <Eyebrow>{current.kind === 'role' ? e.role : e.project}</Eyebrow>
          <h2 className="type-card-title">{current.name}</h2>
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[max-content_minmax(0,1fr)]">
            {fields.map(([name, value]) => (
              <div key={name} className="contents">
                <dt className="text-ink-2 type-small">{name}</dt>
                <dd className="min-w-0 break-words type-body">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="max-w-[68ch] text-ink-2 type-small">{e.editLater}</p>
        </Card>
        {facts.length === 0 ? (
          <p className="px-2 text-ink-2 type-body">{e.noFacts}</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {facts.map((fact) => (
              <li key={fact.id}>
                <Card as="article" className="flex flex-col gap-2">
                  <p className="type-body">
                    <FactText text={fact.text} numbers={fact.numbers} />
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <SourceBadge fact={fact} />
                    {fact.skills.map((skill) => (
                      <span key={skill} className="inline-flex h-7 items-center rounded-pill bg-card-nested px-3 type-small">
                        {skill}
                      </span>
                    ))}
                    {fact.flags.notForCv && <span className="text-ink-2 type-small">{e.notForCv}</span>}
                    {fact.flags.alwaysShow && <span className="text-ink-2 type-small">{e.alwaysShow}</span>}
                  </div>
                  {fact.proof ? (
                    <p className="min-w-0 break-words type-small">
                      {e.proof}: <ProofLink proof={fact.proof} />
                    </p>
                  ) : (
                    <p className="text-ink-2 type-small">{e.noProof}</p>
                  )}
                </Card>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function ImportIntro({ waiting, onFiles }: { waiting: boolean; onFiles: (files: File[]) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="type-card-title">{im.title}</h2>
      <p className="max-w-[68ch] text-ink-2 type-body">{im.body}</p>
      <div className="flex flex-wrap items-center gap-3">
        {/* The main action until there are suggestions; then each card's own button leads. */}
        <Button variant={waiting ? 'secondary' : 'primary'} icon={FileText} disabled={reading} onClick={() => input.current?.click()}>
          {waiting ? im.chooseOthers : im.choose}
        </Button>
        {reading && (
          <span role="status" className="text-ink-2 type-small">
            {im.reading}
          </span>
        )}
        <input
          ref={input}
          type="file"
          multiple
          accept=".md,.markdown,text/markdown"
          hidden
          onChange={(event) => {
            const picked = [...(event.target.files ?? [])];
            event.target.value = '';
            if (picked.length === 0) return;
            setReading(true);
            void onFiles(picked).finally(() => setReading(false));
          }}
        />
      </div>
    </Card>
  );
}

function ReadSummary({ read, waiting }: { read: { files: number; skipped: SkippedFile[]; overLimit: number }; waiting: number }) {
  return (
    <div className="flex flex-col gap-2">
      <Banner icon={FileText}>{im.read(read.files, waiting)}</Banner>
      {(read.skipped.length > 0 || read.overLimit > 0) && (
        <ul className="flex flex-col gap-1 px-2">
          {read.skipped.map((file) => (
            <li key={file.name} className="flex items-start gap-1.5 type-small">
              <X size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
              {im.skipped(file)}
            </li>
          ))}
          {read.overLimit > 0 && (
            <li className="flex items-start gap-1.5 type-small">
              <X size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
              {im.overLimit(read.overLimit)}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function SuggestionCard({
  item,
  bank,
  onChange,
  onDone,
}: {
  item: Pending;
  bank: FactBank | null;
  onChange: (next: Pending) => void;
  onDone: (message: string, saved: boolean) => void;
}) {
  const { actions } = useApp();
  const id = useId();
  // While an add is being applied, a second press can't add the same entry twice. The ref is set at once, so two
  // presses before the next render are caught too; the state only greys the button.
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const { entry, form, decisions, edits, showErrors } = item;
  const problems = targetProblems(form, bank);
  const shownProblems = showErrors ? problems : {};
  const left = decisions.filter((decision) => decision === null).length;
  const emptyEdits = decisions.map((decision, index) => decision === 'edit' && !(edits[index] ?? '').trim());
  const hasBankItems = bank !== null && bank.roles.length + bank.projects.length > 0;
  const kinds: TargetForm['kind'][] = hasBankItems ? ['project', 'role', 'existing'] : ['project', 'role'];

  const setForm = (change: Partial<TargetForm>) => onChange({ ...item, form: { ...form, ...change }, problem: null });
  const setProject = (change: Partial<TargetForm['project']>) => setForm({ project: { ...form.project, ...change } });
  const setRole = (change: Partial<TargetForm['role']>) => setForm({ role: { ...form.role, ...change } });
  const decide = (index: number, decision: Decision) => onChange({ ...item, decisions: decisions.map((known, at) => (at === index ? decision : known)), problem: null });

  const refuse = (problem: string) => onChange({ ...item, showErrors: true, problem, attempt: item.attempt + 1 });

  const add = async () => {
    if (working.current) return;
    if (Object.keys(problems).length > 0 || left > 0 || emptyEdits.some(Boolean)) {
      return refuse(Object.keys(problems).length > 0 ? im.fixFirst : left > 0 ? im.left(left) : im.emptyEdit);
    }
    const facts: FactDecision[] = decisions.map((decision, index) =>
      decision === 'edit' ? { kind: 'edit', text: edits[index] ?? '' } : decision === 'drop' ? { kind: 'drop' } : { kind: 'keep' },
    );
    working.current = true;
    setBusy(true);
    const result = await actions.acceptSuggestion(entry, { target: targetOf(form), facts }).finally(() => {
      working.current = false;
      setBusy(false);
    });
    // The choices stay on the card when it can't be added, so another target can be picked without deciding again.
    if (result.kind !== 'ok') return refuse(im.couldNotAdd(result.problems.join('; ')));
    const name =
      form.kind === 'project'
        ? form.project.name.trim()
        : form.kind === 'role'
          ? `${form.role.title.trim()}, ${form.role.employer.trim()}`
          : ([...(bank?.roles.map((role) => [role.id, `${role.title}, ${role.employer}`]) ?? []), ...(bank?.projects.map((project) => [project.id, project.name]) ?? [])].find(
              ([known]) => known === form.existing,
            )?.[1] ?? '');
    onDone(im.added(result.factIds.length, name), true);
  };

  const existingOptions = [
    { value: '', label: im.fields.existingPick },
    ...(bank?.roles.map((role) => ({ value: role.id, label: `${role.title}, ${role.employer}` })) ?? []),
    ...(bank?.projects.map((project) => ({ value: project.id, label: project.name })) ?? []),
  ];

  return (
    <Card as="article" aria-labelledby={`${id}-title`} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <Eyebrow>{entry.file}</Eyebrow>
        <h3 id={`${id}-title`} className="type-card-title">
          {entry.title || entry.file}
        </h3>
      </div>

      <ChoicePills label={im.target} name={`${id}-target`} options={kinds} labels={im.targetKinds} value={form.kind} onChange={(kind) => setForm({ kind })} />

      {form.kind === 'project' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={im.fields.name} required value={form.project.name} onChange={(name) => setProject({ name })} error={shownProblems.name && im.problems[shownProblems.name]} />
          <TextField
            label={im.fields.link}
            type="url"
            value={form.project.link}
            onChange={(link) => setProject({ link })}
            help={im.fields.linkHelp}
            error={shownProblems.link && im.problems[shownProblems.link]}
          />
          <TextField label={im.fields.date} value={form.project.date} onChange={(date) => setProject({ date })} help={im.fields.dateHelp} />
          <div className="sm:col-span-2">
            <ChipField label={im.fields.stack} help={im.fields.stackHelp} values={form.project.stack} onChange={(stack) => setProject({ stack })} />
          </div>
        </div>
      )}

      {form.kind === 'role' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={im.fields.employer} required value={form.role.employer} onChange={(employer) => setRole({ employer })} error={shownProblems.employer && im.problems[shownProblems.employer]} />
          <TextField label={im.fields.title} required value={form.role.title} onChange={(title) => setRole({ title })} error={shownProblems.title && im.problems[shownProblems.title]} />
          <TextField
            label={im.fields.start}
            required
            inputMode="numeric"
            placeholder="2024-09"
            value={form.role.start}
            onChange={(start) => setRole({ start })}
            help={im.fields.monthHelp}
            error={shownProblems.start && im.problems[shownProblems.start]}
          />
          <div className="flex flex-col gap-2">
            {!form.role.present && (
              <TextField
                label={im.fields.end}
                required
                inputMode="numeric"
                placeholder="2025-03"
                value={form.role.end}
                onChange={(end) => setRole({ end })}
                help={im.fields.monthHelp}
                error={shownProblems.end && im.problems[shownProblems.end]}
              />
            )}
            <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
              <input
                type="checkbox"
                checked={form.role.present}
                onChange={(event) => setRole({ present: event.target.checked })}
                className="size-5 cursor-pointer accent-[var(--foreground)]"
              />
              {im.fields.present}
            </label>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-kind`} className="type-body-strong">
              {im.fields.roleKind}
            </label>
            <Select<RoleKind>
              id={`${id}-kind`}
              label={im.fields.roleKind}
              value={form.role.roleKind}
              options={ROLE_KINDS.map((kind) => ({ value: kind, label: e.kinds[kind] }))}
              onChange={(roleKind) => setRole({ roleKind })}
              className="w-full"
            />
          </div>
          <div className="sm:col-span-2">
            <ChipField label={im.fields.stack} help={im.fields.stackHelp} values={form.role.stack} onChange={(stack) => setRole({ stack })} />
          </div>
        </div>
      )}

      {form.kind === 'existing' && (
        <div className="flex max-w-md flex-col gap-1.5">
          <label htmlFor={`${id}-existing`} className="type-body-strong">
            {im.fields.existing}
          </label>
          <Select
            id={`${id}-existing`}
            label={im.fields.existing}
            value={form.existing}
            options={existingOptions}
            onChange={(existing) => setForm({ existing })}
            className="w-full"
            aria-describedby={shownProblems.existing ? `${id}-existing-problem` : undefined}
          />
          {shownProblems.existing && <Reason id={`${id}-existing-problem`}>{im.problems[shownProblems.existing]}</Reason>}
        </div>
      )}

      <section aria-labelledby={`${id}-facts`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 id={`${id}-facts`} className="type-body-strong">
            {im.facts}
          </h4>
          {left > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-ink-2 type-small">{im.left(left)}</span>
              <Button variant="quiet" onClick={() => onChange({ ...item, decisions: decisions.map((known) => known ?? 'keep'), problem: null })}>
                {im.keepRest}
              </Button>
            </div>
          )}
        </div>
        {entry.facts.length === 0 ? (
          <p className="text-ink-2 type-body">{im.noFacts}</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {entry.facts.map((fact, index) => (
              <li key={index} className="flex flex-col gap-3 rounded-tile bg-background p-4">
                <div className="flex flex-col gap-1">
                  <span className="text-ink-2 type-eyebrow">
                    {im.factLabel(index + 1)}
                    {fact.heading ? ` · ${im.under(fact.heading)}` : ''}
                  </span>
                  <p className={cx('type-body', decisions[index] === 'drop' && 'text-ink-2 line-through')}>
                    <FactText text={fact.text} numbers={fact.numbers.map((number) => number.value)} />
                  </p>
                </div>
                <ChoicePills
                  label={im.decisionLabel(index + 1)}
                  name={`${id}-fact-${index}`}
                  options={['keep', 'edit', 'drop'] as const}
                  labels={im.decisions}
                  value={decisions[index] ?? ('' as Decision)}
                  onChange={(decision) => decide(index, decision)}
                />
                {decisions[index] === 'edit' && (
                  <EditBox
                    value={edits[index] ?? ''}
                    invalid={showErrors && emptyEdits[index] === true}
                    onChange={(text) => onChange({ ...item, edits: edits.map((known, at) => (at === index ? text : known)), problem: null })}
                  />
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {item.problem && (
        <Reason key={item.attempt} alert>
          {item.problem}
        </Reason>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={Plus} disabled={busy} onClick={() => void add()}>
          {im.add}
        </Button>
        <Button variant="quiet" onClick={() => onDone(im.skippedFile(entry.file), false)}>
          {im.skip}
        </Button>
      </div>
    </Card>
  );
}

function EditBox({ value, invalid, onChange }: { value: string; invalid: boolean; onChange: (text: string) => void }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="type-body-strong">
        {im.yourWords}
      </label>
      <textarea
        id={id}
        value={value}
        rows={3}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-help`}
        className={cx(INPUT, 'min-h-24 rounded-tile py-2')}
      />
      <p id={`${id}-help`} className="max-w-[68ch] text-ink-2 type-small">
        {invalid ? im.emptyEdit : im.yourWordsHelp}
      </p>
    </div>
  );
}

const valueText = (value: ClaimValue) => (value.field === 'dates' ? e.dates(value.start, value.end) : value.url);

function ConflictCard({ conflict, settleable, onSettled }: { conflict: Conflict; settleable: boolean; onSettled: (what: string) => void }) {
  const { actions } = useApp();
  const id = useId();
  const [picked, setPicked] = useState<number | 'typed' | null>(null);
  const [typed, setTyped] = useState({ start: '', end: '', present: false, link: '' });
  const [problem, setProblem] = useState<{ text: string; attempt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const refuse = (text: string) => setProblem((current) => ({ text, attempt: (current?.attempt ?? 0) + 1 }));
  const what =
    conflict.subject.kind === 'role' ? im.roleWhat(conflict.subject.title ?? '', conflict.subject.employer) : conflict.subject.name;

  const use = async () => {
    if (working.current) return;
    if (picked === null) return refuse(im.pickFirst);
    let pick: { option: number } | { typed: ClaimValue };
    if (picked === 'typed') {
      if (conflict.field === 'dates') {
        const start = readMonth(typed.start);
        const end = typed.present ? 'present' : readMonth(typed.end);
        if (!start || !end) return refuse(im.problems['not-a-month']);
        if (end !== 'present' && end < start) return refuse(im.problems['end-before-start']);
        pick = { typed: { field: 'dates', start, end } };
      } else {
        if (!typed.link.trim()) return refuse(im.problems.empty);
        pick = { typed: { field: 'link', url: typed.link.trim() } };
      }
    } else pick = { option: picked };
    working.current = true;
    setBusy(true);
    const result = await actions.settleConflict(conflict, pick).finally(() => {
      working.current = false;
      setBusy(false);
    });
    if (result.kind !== 'ok') return refuse(result.problem);
    onSettled(what);
  };

  const tile = (index: number | 'typed', body: ReactNode) => (
    <label
      key={index}
      className={cx(
        'flex min-w-0 flex-1 basis-56 cursor-pointer flex-col gap-2 rounded-tile p-4',
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
        picked === index ? 'on-inverse' : 'bg-background',
      )}
    >
      <input type="radio" name={`${id}-pick`} checked={picked === index} onChange={() => (setPicked(index), setProblem(null))} className="sr-only" />
      {body}
    </label>
  );

  return (
    <Card tone="peach" as="article" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <h3 id={`${id}-title`} className="type-card-title">
        {im.conflictTitle(what, conflict.field)}
      </h3>
      <fieldset className="flex flex-col gap-3" disabled={!settleable}>
        <legend className="sr-only">{im.conflictTitle(what, conflict.field)}</legend>
        <div className="flex flex-wrap gap-3">
          {conflict.options.map((option, index) =>
            settleable ? (
              tile(index, <OptionBody value={option.value} claims={option.claims} checked={picked === index} />)
            ) : (
              <div key={index} className="flex min-w-0 flex-1 basis-56 flex-col gap-2 rounded-tile bg-background p-4">
                <OptionBody value={option.value} claims={option.claims} checked={false} />
              </div>
            ),
          )}
          {settleable &&
            tile(
              'typed',
              <span className="flex items-center gap-2 type-body-strong">
                {picked === 'typed' ? <Check size={16} strokeWidth={1.75} aria-hidden /> : <CircleDashed size={16} strokeWidth={1.75} aria-hidden />}
                {im.neither}
              </span>,
            )}
        </div>
      </fieldset>
      {settleable && picked === 'typed' && (
        <div className="grid gap-4 rounded-tile bg-background p-4 sm:grid-cols-2">
          {conflict.field === 'dates' ? (
            <>
              <TextField label={im.typedStart} inputMode="numeric" placeholder="2024-09" help={im.fields.monthHelp} value={typed.start} onChange={(start) => setTyped({ ...typed, start })} />
              <div className="flex flex-col gap-2">
                {!typed.present && (
                  <TextField label={im.typedEnd} inputMode="numeric" placeholder="2025-03" help={im.fields.monthHelp} value={typed.end} onChange={(end) => setTyped({ ...typed, end })} />
                )}
                <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
                  <input
                    type="checkbox"
                    checked={typed.present}
                    onChange={(event) => setTyped({ ...typed, present: event.target.checked })}
                    className="size-5 cursor-pointer accent-[var(--foreground)]"
                  />
                  {im.typedPresent}
                </label>
              </div>
            </>
          ) : (
            <TextField label={im.typedLink} type="url" help={im.fields.linkHelp} value={typed.link} onChange={(link) => setTyped({ ...typed, link })} className="sm:col-span-2" />
          )}
        </div>
      )}
      {settleable ? (
        <div className="flex flex-col gap-2">
          {problem && (
            <Reason key={problem.attempt} alert>
              {problem.text}
            </Reason>
          )}
          <div>
            <Button disabled={busy} onClick={() => void use()}>
              {im.use}
            </Button>
          </div>
        </div>
      ) : (
        <p className="max-w-[68ch] type-small">{im.notInBank}</p>
      )}
    </Card>
  );
}

function OptionBody({ value, claims, checked }: { value: ClaimValue; claims: Conflict['options'][number]['claims']; checked: boolean }) {
  return (
    <>
      <span className="flex items-center gap-2">
        {checked ? <Check size={16} strokeWidth={1.75} aria-hidden /> : <CircleDashed size={16} strokeWidth={1.75} aria-hidden />}
        <span className="min-w-0 break-words type-data">{valueText(value)}</span>
      </span>
      <ul className="flex flex-col gap-2">
        {claims.map((claim, index) => (
          <li key={index} className="flex flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-6 items-center rounded-pill bg-card-nested px-2.5 type-readout">{im.sourceNames[claim.source.kind]}</span>
              {claim.source.kind !== 'bank' && <span className="min-w-0 break-words text-ink-2 type-small">{claim.source.ref}</span>}
            </span>
            <q className="text-ink-2 type-small">{claim.quote}</q>
          </li>
        ))}
      </ul>
    </>
  );
}

function Untied({ untied }: { untied: Conflict['options'][number]['claims'] }) {
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="type-card-title">{im.untiedTitle}</h2>
      <p className="max-w-[68ch] text-ink-2 type-body">{im.untiedBody}</p>
      <ul className="flex flex-col gap-2">
        {untied.map((claim, index) => (
          <li key={index} className="flex flex-col gap-1 rounded-tile bg-card-nested p-3">
            <span className="text-ink-2 type-small">{claim.source.ref}</span>
            <q className="type-body">{claim.quote}</q>
          </li>
        ))}
      </ul>
    </Card>
  );
}
