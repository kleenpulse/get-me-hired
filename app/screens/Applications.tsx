// Applications (FRD §6.19, FR-19.1 to FR-19.5, DESIGN.md "Applications"): every
// job the user starts, the post as they pasted it (FR-12.1, FR-12.3), and its
// status, moved only by the user and only by §8.4's rules (§8.5).
//
// Applications are always the user's own: there are no sample ones. The post
// is shown as text, never as markup, and its link becomes a link only through
// webAddress. Nothing here is sent anywhere.

import { ArrowRight, ArrowLeft, Ban, Check, Circle, CircleAlert, CircleDashed, CircleDot, FileText, Info, Lightbulb, Minus, Plus, Trash2, TriangleAlert, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { INPUT, TextField } from '@/components/fields';
import { Select } from '@/components/Select';
import { StrengthMark } from '@/components/StrengthMark';
import { Banner, Button, Card, cx, EmptyState, Eyebrow, IconButton, IconTile, Reason, SignalDot } from '@/components/ui';
import {
  addKnockout,
  addRequirement,
  appReading,
  coverage,
  evidenceFromSkills,
  KNOCKOUT_KINDS,
  linkFact,
  READINGS,
  removeRequirement,
  REQUIREMENT_KINDS,
  resolveEvidence,
  setStrength,
  STRENGTHS,
  suggestedStrength,
  unlinkFact,
  type Brief,
  type Evidence,
  type KnockoutKind,
  type Reading,
  type RequirementKind,
  type Strength,
} from '@/core/brief';
import type { Bank as FactBank, Fact } from '@/core/bank';
import { listedNoProof, noProofCount, skillsGap, type SkillFacts } from '@/core/skills-gap';
import {
  APPLICATION_MOVES,
  APPLICATION_STATUSES,
  duplicateWarnings,
  FOUND_VIA,
  fromLead,
  isDay,
  leadsWithoutApplication,
  nextAction,
  noReplySuggestions,
  notesFolders,
  tiedSourceUrl,
  type ApplicationRow,
  type ApplicationStatus,
} from '@/core/applications';
import { localDate } from '@/core/dates';
import { NOTES_MAX, type Lead } from '@/core/lead';
import { webAddress } from '@/core/web-address';
import { isClosed, isStatus, matchesSearch, nextActionLine } from '../applications-board';
import type { AppApplication } from '../data';
import { focusFell } from '../focus';
import { useDraft } from '../form-draft';
import { ageText, datedDay, freshness, roleText, shortDate } from '../format';
import { setLeaveGuard } from '../router';
import { useKeptFocus } from '../kept-focus';
import { focusAndShow } from '../said';
import { afterSending } from '../sent-field';
import { useApp, type ApplicationsView } from '../state';
import type { ApplicationRecord } from '../storage';
import { strings } from '../strings';
import { useNotes } from '../use-notes';
import { askConfirm, askLeave, askThenAct } from '../confirm';
import { ApplicationsBoard } from './ApplicationsBoard';
import { ProposalCard } from './ProposalCard';
import { SavedCvCard } from './SavedCvCard';

const t = strings.applications;

type FoundVia = (typeof FOUND_VIA)[number];
type View = { kind: 'list' } | { kind: 'new'; leadKey?: string } | { kind: 'open'; folder: string };

const GLYPHS: Record<ApplicationStatus, typeof Circle> = {
  draft: Circle,
  ready: CircleDot,
  applied: ArrowRight,
  reply: Check,
  interview: Check,
  offer: Check,
  rejected: Minus,
  'no-reply': Minus,
  withdrawn: Minus,
  skipped: Minus,
};

/** DESIGN.md, Status chip: no status is tinted; a closed one reads in ink-2 with a dash. */
function StatusChip({ status }: { status: string }) {
  const Glyph = isStatus(status) ? GLYPHS[status] : Circle;
  return (
    <span className={cx('inline-flex h-7 items-center gap-1.5 rounded-pill bg-card-nested px-3 type-readout', isClosed(status) && 'text-ink-2')}>
      <Glyph size={13} strokeWidth={1.75} aria-hidden />
      {isStatus(status) ? t.statuses[status] : status}
    </span>
  );
}

export function Applications() {
  const { data } = useApp();
  const [view, setView] = useState<View>({ kind: 'list' });
  const [status, setStatus] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const applications = data.applications ?? [];

  useEffect(() => {
    if (status) statusRef.current?.focus();
  }, [status]);

  // A view's button goes when the view changes, so focus moves to the new view's title (not on the first
  // render, and not when a status line takes it).
  const firstView = useRef(true);
  const viewName = view.kind === 'open' ? `open:${view.folder}` : view.kind;
  useEffect(() => {
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    requestAnimationFrame(() => {
      if (document.activeElement?.getAttribute('role') !== 'status') document.querySelector<HTMLElement>('[data-view-title]')?.focus();
    });
  }, [viewName]);

  const say = status ? (
    <p ref={statusRef} tabIndex={-1} role="status" className="flex items-center gap-3 rounded-card bg-card-nested px-4 py-3 type-body outline-none">
      <IconTile icon={Info} className="bg-background" />
      {status}
    </p>
  ) : null;

  if (view.kind === 'new') {
    return (
      <NewApplication
        key={view.leadKey ?? ''}
        leadKey={view.leadKey}
        // The lead as it is now: null once another tab took it away, and the form says so.
        lead={view.leadKey === undefined ? null : (data.leads.find((lead) => lead.key === view.leadKey && !lead.sample) ?? null)}
        onCancel={() => setView({ kind: 'list' })}
        onCreated={(folder, company, lead) => {
          setView({ kind: 'open', folder });
          setStatus(lead === 'gone' ? t.fromLead.createdGone(company) : lead === 'untied' ? t.fromLead.createdUntied(company) : t.created(company));
        }}
      />
    );
  }
  if (view.kind === 'open') {
    const index = applications.findIndex((application) => application.row.folder === view.folder);
    const application = applications[index];
    return (
      <OpenApplication
        application={application ?? null}
        notesOpen={notesFolders(applications.map((known) => known.row)).has(view.folder)}
        number={index + 1}
        say={say}
        onBack={() => {
          setStatus(null);
          setView({ kind: 'list' });
        }}
        onMoved={setStatus}
        onRemoved={(message) => {
          setView({ kind: 'list' });
          setStatus(message);
        }}
      />
    );
  }
  return (
    <List
      applications={applications}
      removed={data.removedApplications ?? []}
      say={say}
      onNew={(leadKey) => {
        setStatus(null);
        setView(leadKey === undefined ? { kind: 'new' } : { kind: 'new', leadKey });
      }}
      onOpen={(folder) => {
        setStatus(null);
        setView({ kind: 'open', folder });
      }}
      onMoved={setStatus}
    />
  );
}

function Header({ action }: { action?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 px-2 pt-2">
      <div>
        <h1 data-view-title tabIndex={-1} className="type-title outline-none">
          {t.title}
        </h1>
        <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{t.intro}</p>
      </div>
      {action}
    </header>
  );
}

function List({
  applications,
  removed,
  say,
  onNew,
  onOpen,
  onMoved,
}: {
  applications: AppApplication[];
  /** The folder names of removed applications (FR-19.8). */
  removed: readonly string[];
  say: React.ReactNode;
  onNew: (leadKey?: string) => void;
  onOpen: (folder: string) => void;
  onMoved: (message: string) => void;
}) {
  const { actions, today, applicationsView: view } = useApp();
  const searchId = useId();
  // The status filter is the list's. The board shows every open status as a column, so it is kept for the
  // list and not used on the board: a filter that can't be seen never empties a column.
  const [filter, setFilter] = useState<'all' | ApplicationStatus>('all');
  const [search, setSearch] = useState('');
  const shown = applications.filter(({ row }) => (view === 'board' || filter === 'all' || row.status === filter) && matchesSearch(row, search));
  // Newest first.
  const ordered = [...shown].reverse();
  const quiet = noReplySuggestions(
    applications.map((application) => application.row),
    today,
  );

  return (
    // The board's columns scroll sideways in their own scroller, so it takes the full width.
    <div className={cx('flex flex-col gap-gutter', view === 'list' && 'max-w-[1100px]')}>
      <Header
        action={
          <Button variant="primary" icon={Plus} onClick={() => onNew()}>
            {t.newAction}
          </Button>
        }
      />
      {say}
      {quiet.length > 0 && (
        <Card tone="peach" className="flex flex-col gap-3">
          <p className="type-body-strong">{t.noReply.title(quiet.length)}</p>
          <p className="max-w-[68ch] type-small">{t.noReply.body}</p>
          <ul className="flex flex-col gap-2">
            {quiet.map((row) => (
              <li key={row.folder} className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-background px-4 py-2">
                <span className="type-body">
                  {row.company}, {row.role} · {t.appliedOn(shortDate(row.applied_on))}
                </span>
                <Button
                  onClick={async () => {
                    const result = await actions.moveApplication(row.folder, 'no-reply');
                    onMoved(result.kind === 'ok' ? t.moved(t.statuses['no-reply']) : result.reason);
                  }}
                >
                  {t.noReply.action}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {applications.length === 0 ? (
        <EmptyState title={t.empty.title} body={t.empty.body} />
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3 px-2">
            <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
              <label htmlFor={searchId} className="text-ink-2 type-small">
                {t.searchLabel}
              </label>
              <input
                id={searchId}
                type="search"
                value={search}
                placeholder={t.searchPlaceholder}
                autoComplete="off"
                onChange={(event) => setSearch(event.target.value)}
                className={cx(INPUT, 'max-w-xl')}
              />
            </div>
            {view === 'list' && (
              <div className="flex flex-col gap-1">
                <span className="text-ink-2 type-small">{t.filterLabel}</span>
                <Select<'all' | ApplicationStatus>
                  label={t.filterLabel}
                  value={filter}
                  options={[{ value: 'all', label: t.all }, ...APPLICATION_STATUSES.map((value) => ({ value, label: t.statuses[value] }))]}
                  onChange={setFilter}
                  className="w-48"
                />
              </div>
            )}
            <ViewPills view={view} onPick={actions.setApplicationsView} />
          </div>
          <p role="status" className="px-2 text-ink-2 type-readout">
            {t.count(shown.length, applications.length)}
          </p>
          {view === 'board' ? (
            <ApplicationsBoard applications={applications} search={search} onOpen={onOpen} onSaid={onMoved} />
          ) : ordered.length === 0 ? (
            <p className="px-2 text-ink-2 type-body">{t.noMatch}</p>
          ) : (
            <ul className="grid gap-gutter md:grid-cols-2">
              {ordered.map(({ row, needsReview }) => {
                const next = nextActionLine(row, today);
                return (
                  <li key={`${row.folder}|${row.created_on}|${row.company}|${row.role}`}>
                    <button
                      type="button"
                      onClick={() => onOpen(row.folder)}
                      className="flex h-full w-full cursor-pointer flex-col items-start gap-2 rounded-card bg-card p-card text-left hover:brightness-95"
                    >
                      <span className="type-card-title">{row.company || '—'}</span>
                      <span className="type-body">{row.role || '—'}</span>
                      <span className="flex flex-wrap items-center gap-2">
                        <StatusChip status={row.status} />
                        <span className="text-ink-2 type-small">{t.started(shortDate(row.created_on))}</span>
                      </span>
                      {next && <span className={cx('type-small', !next.due && 'text-ink-2')}>{next.words}</span>}
                      {needsReview.length > 0 && <span className="text-ink-2 type-small">{t.needsReview}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      <LeadsToStart onStart={onNew} />
      <RemovedList names={removed} onSaid={onMoved} />
    </div>
  );
}

/** List or board (FR-19.3): two pills, the picked one pressed. The choice is kept in memory above the screens. */
function ViewPills({ view, onPick }: { view: ApplicationsView; onPick: (view: ApplicationsView) => void }) {
  return (
    <div role="group" aria-label={t.board.viewLabel} className="flex flex-col gap-1">
      <span aria-hidden className="text-ink-2 type-small">
        {t.board.viewLabel}
      </span>
      <div className="flex gap-2">
        {(['list', 'board'] as const).map((choice) => (
          <button
            key={choice}
            type="button"
            aria-pressed={view === choice}
            onClick={() => onPick(choice)}
            className={cx(
              'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-pill px-4 type-button transition-colors duration-150 ease-out-quint',
              view === choice ? 'bg-card-nested text-foreground hover:brightness-95' : 'text-ink-2 hover:text-foreground',
            )}
          >
            {view === choice && <Check size={16} strokeWidth={1.75} aria-hidden />}
            {t.board.views[choice]}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The applications the user removed (FR-19.8), by folder name, each with the way back: "Allow again" takes the
 * name off the list, so a backup or the linked folder that still holds the application can bring it in. Nothing
 * comes back on its own, and nothing here touches a file.
 */
function RemovedList({ names, onSaid }: { names: readonly string[]; onSaid: (message: string) => void }) {
  const { actions } = useApp();
  const r = t.removed;
  const id = useId();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  // The words name the linked folder only while one is linked. Until that is read, they name the backup alone,
  // which is true either way.
  const [linked, setLinked] = useState(false);
  const shown = names.length > 0;
  useEffect(() => {
    if (!shown) return;
    let live = true;
    void actions.folderLinked().then((now) => {
      if (live) setLinked(now);
    });
    return () => {
      live = false;
    };
  }, [actions, shown]);
  if (!shown) return null;
  const allow = async (name: string) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    const [saved, linkedNow] = await Promise.all([actions.allowApplicationAgain(name), actions.folderLinked()]).finally(() => {
      working.current = false;
      setBusy(false);
    });
    onSaid(saved ? r.allowed(name, linkedNow) : r.notSaved);
  };
  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2 id={`${id}-title`} className="type-card-title">
        {r.title(names.length)}
      </h2>
      <p className="max-w-[68ch] text-ink-2 type-small">{r.body(linked)}</p>
      <ul className="flex flex-col gap-2">
        {names.map((name) => (
          <li key={name} className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-background px-4 py-2">
            <span className="break-all type-data">{name}</span>
            <Button aria-label={r.allowLabel(name)} disabled={busy} onClick={() => void allow(name)}>
              {r.allow}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** How many leads the group shows before "Show all". */
const LEADS_SHOWN = 6;

/**
 * Leads with no application yet (FR-12.10): each can start one. The lead is only read. A fresh post carries
 * the signal dot beside its age, as on its lead card; any other lead says when it was found.
 */
function LeadsToStart({ onStart }: { onStart: (leadKey: string) => void }) {
  const { data, now, today } = useApp();
  const l = t.fromLead;
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [all, setAll] = useState(false);
  const leads = useMemo(
    () =>
      leadsWithoutApplication(
        data.leads,
        (data.applications ?? []).map((application) => application.row),
      ),
    [data.leads, data.applications],
  );
  if (leads.length === 0) return null;
  const nowMs = now.getTime();
  const shown = all ? leads : leads.slice(0, LEADS_SHOWN);

  return (
    <section aria-labelledby={`${id}-title`} className="mt-4 flex flex-col gap-3">
      <div className="px-2">
        <h2 id={`${id}-title`} className="text-ink-2 type-eyebrow">
          {l.eyebrow}
        </h2>
        <p className="mt-1 max-w-[68ch] text-ink-2 type-small">{l.intro}</p>
      </div>
      <ul ref={list} className="flex flex-col gap-2">
        {shown.map((lead) => {
          const fresh = freshness(lead, nowMs);
          const dot = fresh.tone === 'signal' && fresh.left !== null && fresh.left > 0;
          return (
            <li key={lead.key} className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-card px-4 py-3">
              <span className="flex min-w-0 flex-col gap-1">
                <span className="break-words type-body-strong">{lead.company || '—'}</span>
                <span className="break-words type-small">{roleText(lead)}</span>
                <span className="flex items-center gap-2 text-ink-2 type-small">
                  {dot && <SignalDot />}
                  {dot ? ageText(lead, nowMs) : l.found(datedDay(lead.foundOn, today))}
                </span>
              </span>
              <Button aria-label={lead.company.trim() ? l.startFor(lead.company) : undefined} onClick={() => onStart(lead.key)}>
                {l.start}
              </Button>
            </li>
          );
        })}
      </ul>
      {!all && leads.length > LEADS_SHOWN && (
        <div className="px-2">
          <Button
            onClick={() => {
              // This button goes once the rest show, so focus moves to the first lead it brought in.
              flushSync(() => setAll(true));
              list.current?.querySelectorAll('button')[LEADS_SHOWN]?.focus();
            }}
          >
            {l.showAll(leads.length)}
          </Button>
        </div>
      )}
    </section>
  );
}

const EMPTY_FORM = { company: '', role: '', link: '', foundVia: 'other' as FoundVia, text: '' };

/**
 * The New application form. Started from a lead (FR-12.10) it opens with the lead's company, role and link
 * and "Get Me Hired" as where it was found; every field stays the user's to change, and the lead is only read.
 * `lead` is the lead as it is now: null when the form wasn't started from one, or when the lead has left.
 */
function NewApplication({
  leadKey,
  lead,
  onCancel,
  onCreated,
}: {
  leadKey?: string;
  lead: Lead | null;
  onCancel: () => void;
  onCreated: (folder: string, company: string, lead: 'none' | 'tied' | 'untied' | 'gone') => void;
}) {
  const { data, actions } = useApp();
  const id = useId();
  const f = t.form;
  // What the form opened with. Only what the user typed since counts as work to lose.
  const [opened] = useState(() => (lead ? { ...EMPTY_FORM, ...fromLead(lead), foundVia: 'get-me-hired' as FoundVia } : EMPTY_FORM));
  const working = useRef(false);
  const { value: form, set } = useDraft(opened, working);
  const [showErrors, setShowErrors] = useState(false);
  const [problem, setProblem] = useState<{ text: string; attempt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const typed = form.company !== opened.company || form.role !== opened.role || form.link !== opened.link || form.text !== '';
  // What the tie will be if the form is saved now, by the rule the save itself uses (tiedSourceUrl).
  const tie = leadKey === undefined ? null : !lead ? 'gone' : tiedSourceUrl(lead, form.company) ? 'tied' : tiedSourceUrl(lead, lead.company) ? 'untiedCompany' : 'untiedNoLink';

  // What was typed is lost if the user leaves, so ask first. The form is never re-keyed when another tab saves.
  useEffect(() => {
    if (!typed) return;
    const stop = setLeaveGuard((origin) => askLeave(f.leave, origin), 'applications');
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      stop();
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [typed, f.leave]);

  const errors = {
    company: form.company.trim() ? null : f.required,
    role: form.role.trim() ? null : f.required,
    link: form.link.trim() && !webAddress(form.link) ? f.badLink : null,
    text: form.text.trim() ? null : f.required,
  };
  const shown = showErrors ? errors : { company: null, role: null, link: null, text: null };
  const rows = (data.applications ?? []).map((application) => application.row);
  const warnings = useMemo(
    () => (form.company.trim() && form.role.trim() ? duplicateWarnings(rows, { company: form.company, role: form.role, posting_url: form.link.trim() ? (webAddress(form.link) ?? form.link) : '' }) : null),
    [rows, form.company, form.role, form.link],
  );
  const refuse = (text: string) => setProblem((current) => ({ text, attempt: (current?.attempt ?? 0) + 1 }));

  const start = async () => {
    if (working.current) return;
    if (Object.values(errors).some(Boolean)) {
      setShowErrors(true);
      return refuse(strings.bank.import.fixFirst);
    }
    working.current = true;
    setBusy(true);
    const result = await actions.createApplication({ ...form, link: form.link.trim(), leadKey }).finally(() => {
      working.current = false;
      setBusy(false);
    });
    if (result.kind === 'invalid') return refuse(result.problem);
    if (result.kind === 'not-saved') return refuse(t.notSaved);
    if (result.kind === 'not-read') return refuse(strings.bank.import.notApplied);
    set(opened);
    onCreated(result.folder, form.company.trim(), result.lead);
  };

  return (
    <div className="flex max-w-[860px] flex-col gap-gutter">
      <header className="px-2 pt-2">
        <h1 data-view-title tabIndex={-1} className="type-title outline-none">
          {f.title}
        </h1>
        <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{f.body}</p>
      </header>
      {tie && (
        <div className="flex max-w-[68ch] flex-col gap-1 px-2">
          {lead && <p className="type-body">{t.fromLead.from(lead.company)}</p>}
          <p role="status" className={cx('type-small', tie === 'tied' && 'text-ink-2')}>
            {t.fromLead[tie]}
          </p>
        </div>
      )}
      {/* It goes once the application is started, so it stands still while it is being saved (form-draft.ts). */}
      <Card as="div" className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField readOnly={busy} label={f.company} required value={form.company} onChange={(company) => set({ company })} error={shown.company ?? undefined} autoComplete="off" />
          <TextField readOnly={busy} label={f.role} required value={form.role} onChange={(role) => set({ role })} error={shown.role ?? undefined} autoComplete="off" />
          <TextField readOnly={busy} label={f.link} type="url" value={form.link} onChange={(link) => set({ link })} help={f.linkHelp} error={shown.link ?? undefined} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-found`} className="type-body-strong">
              {f.foundVia}
            </label>
            <Select<FoundVia>
              id={`${id}-found`}
              label={f.foundVia}
              value={form.foundVia}
              options={FOUND_VIA.map((value) => ({ value, label: t.foundVia[value] }))}
              onChange={(foundVia) => set({ foundVia })}
              className="w-full"
            />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-text`} className="type-body-strong">
            {f.text} <span className="text-ink-2 type-small">{strings.profile.required}</span>
          </label>
          <textarea
            id={`${id}-text`}
            value={form.text}
            rows={14}
            readOnly={busy}
            onChange={(event) => set({ text: event.target.value })}
            aria-required
            aria-invalid={shown.text ? true : undefined}
            aria-describedby={`${id}-text-help`}
            className={cx(INPUT, 'min-h-64 rounded-tile py-3')}
          />
          <p id={`${id}-text-help`} className="max-w-[68ch] text-ink-2 type-small">
            {shown.text ?? f.textHelp}
          </p>
        </div>
        {warnings && (warnings.sameLink.length > 0 || warnings.sameRole.length > 0 || warnings.toCompany >= 2) && (
          <Banner tone="warning" icon={Info}>
            <span className="type-body-strong">{f.duplicates.title}. </span>
            {warnings.sameLink.length > 0 && `${f.duplicates.sameLink(warnings.sameLink.length)} `}
            {warnings.sameRole.length > 0 && `${f.duplicates.sameRole(warnings.sameRole.length)} `}
            {warnings.toCompany >= 2 && `${f.duplicates.toCompany(warnings.toCompany)} `}
            {f.duplicates.note}
          </Banner>
        )}
        {problem && (
          <Reason key={problem.attempt} alert takeLostFocus>
            {problem.text}
          </Reason>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={FileText} disabled={busy} onClick={() => void start()}>
            {f.start}
          </Button>
          <Button
            disabled={busy}
            onClick={async (event) => {
              // Read before the ask: the event's target is gone once the handler has awaited.
              const origin = event.currentTarget;
              if (typed && !(await askLeave(f.leave, origin, 'discard'))) return;
              set(opened);
              onCancel();
            }}
          >
            {f.cancel}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function OpenApplication({
  application,
  notesOpen,
  number,
  say,
  onBack,
  onMoved,
  onRemoved,
}: {
  application: AppApplication | null;
  /** Whether this application's folder can hold notes (notesFolders). */
  notesOpen: boolean;
  number: number;
  say: React.ReactNode;
  onBack: () => void;
  onMoved: (message: string) => void;
  /** The application was removed (FR-19.8): back to the list, with the words to say there. */
  onRemoved: (message: string) => void;
}) {
  const { actions, recordsTick } = useApp();
  const [record, setRecord] = useState<ApplicationRecord | null | 'loading'>('loading');
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const folder = application?.row.folder ?? '';
  const postRef = useRef<HTMLDivElement>(null);
  // Bumped to read the record again: after another tab saved it, or after this tab's save was refused.
  const [reads, setReads] = useState(0);
  const shownFolder = useRef('');
  // How many reads in a row failed. Kept apart from the record, so a read again that fails leaves what is on screen,
  // and the words typed there, as they are: a save over an old copy is refused by its writtenAt.
  const [failed, setFailed] = useState(0);
  // Try again was pressed and its read hasn't answered: when it works the button goes, and the card's title takes
  // the focus. A read nobody asked for never moves it.
  const retrying = useRef(false);
  const postTitle = useRef<HTMLHeadingElement>(null);
  /** A copy just saved here is the newest one, so a failed read before it no longer matters. */
  const keepSaved = (saved: ApplicationRecord) => {
    setRecord(saved);
    setFailed(0);
  };

  useEffect(() => {
    let active = true;
    if (!folder) return;
    // "Loading" only for another application; a read again keeps what is on screen until the new copy arrives.
    if (shownFolder.current !== folder) {
      setRecord('loading');
      setFailed(0);
      retrying.current = false;
    }
    shownFolder.current = folder;
    actions.readApplication(folder).then(
      (found) => {
        if (!active) return;
        setRecord(found);
        setFailed(0);
      },
      () => {
        if (!active) return;
        retrying.current = false;
        setFailed((count) => count + 1);
      },
    );
    return () => {
      active = false;
    };
  }, [actions, folder, recordsTick, reads]);

  useEffect(() => {
    if (failed > 0 || !retrying.current) return;
    retrying.current = false;
    if (focusFell(document.activeElement, document.body)) postTitle.current?.focus();
  }, [failed]);

  if (!application) {
    return (
      <div className="flex max-w-[860px] flex-col gap-gutter">
        <div className="px-2 pt-2">
          <Button icon={ArrowLeft} onClick={onBack}>
            {t.open.back}
          </Button>
        </div>
        <p className="px-2 type-body">{t.gone}</p>
      </div>
    );
  }
  const { row } = application;
  const moves = isStatus(row.status) ? APPLICATION_MOVES[row.status] : [];
  const move = async (to: ApplicationStatus) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    const result = await actions.moveApplication(row.folder, to).finally(() => {
      working.current = false;
      setBusy(false);
    });
    onMoved(result.kind === 'ok' ? t.moved(t.statuses[to]) : result.reason);
  };

  return (
    <div className="flex max-w-[860px] flex-col gap-gutter">
      <div className="px-2 pt-2">
        <Button icon={ArrowLeft} onClick={onBack}>
          {t.open.back}
        </Button>
      </div>
      <header className="flex flex-col gap-1 px-2">
        <Eyebrow>{t.open.number(number)}</Eyebrow>
        <h1 data-view-title tabIndex={-1} className="type-title outline-none">
          {row.company || '—'}, {row.role || '—'}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusChip status={row.status} />
          <span className="text-ink-2 type-small">{t.started(shortDate(row.created_on))}</span>
          {row.applied_on && <span className="text-ink-2 type-small">{t.appliedOn(shortDate(row.applied_on))}</span>}
          {row.outcome && row.outcome_on && <span className="text-ink-2 type-small">{t.outcome(t.outcomes[row.outcome] ?? row.outcome, shortDate(row.outcome_on))}</span>}
        </div>
        {application.needsReview.length > 0 && <p className="mt-1 text-ink-2 type-small">{t.needsReview}</p>}
      </header>
      {say}
      {moves.length > 0 && (
        <Card as="div" className="flex flex-col gap-3">
          <p className="type-body-strong">{t.movesLabel}</p>
          <div className="flex flex-wrap gap-2">
            {moves.map((to) => (
              <Button key={to} disabled={busy} onClick={() => void move(to)}>
                {t.moves[to]}
              </Button>
            ))}
          </div>
          {moves.includes('ready') && <p className="max-w-[68ch] text-ink-2 type-small">{t.readyNote}</p>}
        </Card>
      )}
      <NextActionCard row={row} onSaid={onMoved} />
      <NotesCard key={row.folder} application={application} open={notesOpen} />
      <Card as="article" aria-labelledby="post-title" className="flex flex-col gap-3">
        <h2 id="post-title" ref={postTitle} tabIndex={-1} className="type-card-title">
          {t.open.post}
        </h2>
        {failed > 0 && (
          <div role="alert">
            <Banner
              tone="failure"
              icon={TriangleAlert}
              action={
                <Button
                  onClick={() => {
                    retrying.current = true;
                    setReads((count) => count + 1);
                  }}
                >
                  {t.open.tryAgain}
                </Button>
              }
            >
              {/* Drawn again for each failure, so a second one is announced too. The button stays, and keeps the focus. */}
              <span key={failed}>{t.open.notRead}</span>
            </Banner>
          </div>
        )}
        {record === 'loading' ? (
          failed === 0 && (
            <p role="status" className="text-ink-2 type-body">
              {t.open.loading}
            </p>
          )
        ) : record === null ? (
          failed === 0 && <p className="text-ink-2 type-body">{t.open.noPost}</p>
        ) : (
          <Post record={record} textRef={postRef} />
        )}
      </Card>
      {record !== 'loading' && record !== null && (
        <>
          <FitCard record={record} onRecord={keepSaved} onReload={() => setReads((count) => count + 1)} />
          <BriefCard record={record} postRef={postRef} onRecord={keepSaved} onReload={() => setReads((count) => count + 1)} />
          <EvidenceCard record={record} onRecord={keepSaved} onReload={() => setReads((count) => count + 1)} />
          <SkillsCard record={record} />
          <ProposalCard record={record} role={row.role} />
          {/* Its own state per application: a message from one never shows on another. */}
          <SavedCvCard key={record.folder} record={record} role={row.role} onRecord={keepSaved} onReload={() => setReads((count) => count + 1)} />
        </>
      )}
      <RemoveCard application={application} index={number - 1} onRemoved={onRemoved} onSaid={onMoved} />
    </div>
  );
}

/**
 * Remove an application (FR-19.8): the last card of an open application. The confirm's sentence comes from the
 * newest data (application-remove.ts) and says what goes, what stays, and whether a file can bring it back.
 * The removal checks that sentence again in the same step as the change, and asks again when it changed, so
 * never more goes than the user said yes to. No file is touched.
 */
function RemoveCard({
  application,
  index,
  onRemoved,
  onSaid,
}: {
  application: AppApplication;
  /** Its place in the list, as shown. */
  index: number;
  onRemoved: (message: string) => void;
  onSaid: (message: string) => void;
}) {
  const { actions } = useApp();
  const r = t.remove;
  const id = useId();
  // One removal at a time. The button is never disabled for it: the dialog gives the focus back to the button,
  // and a disabled button can't take it.
  const working = useRef(false);

  const remove = async (origin: Element) => {
    if (working.current) return;
    working.current = true;
    try {
      // The entry as it is shown now: a removal is refused when another one sits at this place by then.
      const target = { index, application };
      const company = application.row.company || '—';
      const role = application.row.role || '—';
      const first = await actions.removalSentence(target);
      if (first === null) return onSaid(r.changed);
      const said = { listed: false, refusal: r.notSaved as string };
      const outcome = await askThenAct(
        (body) => askConfirm({ title: r.confirmTitle(company, role), body, confirm: r.confirm, tone: 'destructive', origin }),
        first,
        async (shown) => {
          const result = await actions.removeApplication(target, shown);
          if (result.kind === 'changed') return { kind: 'changed', body: result.sentence };
          if (result.kind === 'ok') {
            said.listed = result.listed;
            return { kind: 'done' };
          }
          said.refusal = result.kind === 'gone' ? r.changed : r.notSaved;
          return { kind: 'refused' };
        },
      );
      if (outcome === 'done') onRemoved(said.listed ? r.doneListed(company, role) : r.done(company, role));
      else if (outcome === 'refused') onSaid(said.refusal);
      else if (outcome === 'too-often') onSaid(strings.confirm.tooOften);
    } finally {
      working.current = false;
    }
  };

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2 id={`${id}-title`} className="type-card-title">
        {r.title}
      </h2>
      <p id={`${id}-help`} className="max-w-[68ch] text-ink-2 type-small">
        {r.help}
      </p>
      <div>
        <Button icon={Trash2} variant="destructive" aria-describedby={`${id}-help`} onClick={(event) => void remove(event.currentTarget)}>
          {r.action}
        </Button>
      </div>
    </Card>
  );
}

/**
 * The user's own notes on an application (FR-19.7). Plain text in a text box, never shown as HTML or
 * Markdown. Saved as a lead's notes are (notes-saver.ts): after a pause, when the box loses focus, when the
 * page is hidden or closed, and when the card goes away. Only a real change is saved. They stay as written
 * when a person is deleted, travel in backups by folder, and never go to a model. An application whose
 * folder can't hold notes (notesFolders) says why, and shows notes it already holds as text.
 */
function NotesCard({ application, open }: { application: AppApplication; open: boolean }) {
  const { actions } = useApp();
  const n = t.notes;
  const id = useId();
  const held = application.notes ?? '';
  const folder = application.row.folder;
  const box = useNotes(
    held,
    (notes, from) => actions.setApplicationNotes(folder, notes, from),
    (notes, from) => actions.leaveApplicationNotes(folder, notes, from),
  );

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2 id={`${id}-title`} className="type-card-title">
        {n.title}
      </h2>
      {open ? (
        <>
          <textarea
            ref={box.area}
            name="application-notes"
            rows={4}
            maxLength={NOTES_MAX}
            value={box.text}
            onChange={(event) => box.change(event.target.value)}
            onBlur={box.save}
            aria-labelledby={`${id}-title`}
            aria-describedby={`${id}-help`}
            className="min-h-24 w-full resize-y rounded-tile bg-card-nested px-4 py-3 text-foreground placeholder:text-ink-3 type-body"
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p id={`${id}-help`} className="max-w-[68ch] text-ink-2 type-small">
              {n.help} {n.left(NOTES_MAX - box.text.length)}
            </p>
            {box.dirty && <Button onClick={box.save}>{n.save}</Button>}
            <span role="status" className="text-ink-2 type-small">
              {box.saved && !box.dirty ? n.saved : ''}
            </span>
          </div>
        </>
      ) : (
        <>
          <p className="max-w-[68ch] text-ink-2 type-small">{n.closed}</p>
          {held && <p className="max-w-[68ch] whitespace-pre-wrap break-words type-body">{held}</p>}
        </>
      )}
    </Card>
  );
}

/**
 * The next-action date (FR-19.7): what is saved, in words, and a small form. Only Save and Clear change the
 * date: a status move never does. A day already past and a cell from a file that is no date are shown as
 * they are, and the field starts empty for them, since neither is a day it could save.
 */
function NextActionCard({ row, onSaid }: { row: ApplicationRow; onSaid: (message: string) => void }) {
  const { actions, today } = useApp();
  const n = t.nextAction;
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const state = nextAction(row, today);
  const saved = state.kind === 'ahead' || state.kind === 'today' ? state.day : '';
  const [value, setValue] = useState(saved);
  // The saved date changed (a save here or in another tab, or midnight passed): the field follows it.
  const [followed, setFollowed] = useState(saved);
  if (followed !== saved) {
    setFollowed(saved);
    setValue(saved);
  }
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const canSave = isDay(value) && value >= today && value !== saved;
  const words =
    state.kind === 'none'
      ? n.none
      : state.kind === 'odd'
        ? n.odd(state.value)
        : state.kind === 'today'
          ? n.today
          : state.kind === 'ahead'
            ? n.ahead(datedDay(state.day, today))
            : n.past(datedDay(state.day, today));

  const change = async (day: string) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    const result = await actions.setNextAction(row.folder, day).finally(() => {
      working.current = false;
      setBusy(false);
    });
    // The button pressed switches off or goes. The status line takes focus when its words change; when they
    // are the same as last time, focus stays here, on the field.
    field.current?.focus();
    onSaid(result.kind === 'refused' ? result.reason : result.day ? n.saved(datedDay(result.day, today)) : n.cleared);
  };

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2 id={`${id}-title`} className="type-card-title">
        {n.title}
      </h2>
      <p className="max-w-[68ch] text-ink-2 type-small">{n.intro}</p>
      <p className="max-w-[68ch] break-words type-body">{words}</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) void change(value);
        }}
      >
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-date`} className="type-body-strong">
            {n.dateLabel}
          </label>
          <input
            ref={field}
            id={`${id}-date`}
            type="date"
            min={today}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            className={cx(INPUT, 'max-w-56')}
          />
        </div>
        <Button type="submit" variant="primary" disabled={busy || !canSave}>
          {n.save}
        </Button>
        {state.kind !== 'none' && (
          <Button disabled={busy} onClick={() => void change('')}>
            {n.clear}
          </Button>
        )}
      </form>
    </Card>
  );
}

function Post({ record, textRef }: { record: ApplicationRecord; textRef: React.RefObject<HTMLDivElement | null> }) {
  const { posting } = record;
  const href = posting.link ? webAddress(posting.link) : null;
  const received = new Date(posting.receivedAt);
  return (
    <>
      <p className="min-w-0 break-words type-small">
        {href ? (
          <a href={href} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">
            {posting.link}
          </a>
        ) : (
          (posting.link || t.open.noLink)
        )}
      </p>
      <p className="text-ink-2 type-small">
        {t.open.source[posting.source] ?? posting.source} · {t.open.received(Number.isNaN(received.getTime()) ? posting.receivedAt : `${shortDate(localDate(received))}`)}
      </p>
      {/* Peach means "check first": the text is no longer exactly what was received. */}
      {posting.changed ? (
        <Banner tone="warning" icon={Info}>
          {t.open.changed(posting.changed.count, shortDate(posting.changed.on))}
        </Banner>
      ) : (
        <p className="max-w-[68ch] text-ink-2 type-small">{t.open.asReceived}</p>
      )}
      {/* The post is data: shown as text, never as markup (NFR-4). */}
      <div ref={textRef} className="max-h-[60vh] overflow-y-auto rounded-tile bg-card-nested p-4 whitespace-pre-wrap break-words type-body">
        {posting.text}
      </div>
    </>
  );
}

type MarkKind = RequirementKind | KnockoutKind;
const MARK_KINDS: readonly MarkKind[] = [...REQUIREMENT_KINDS, ...KNOCKOUT_KINDS];
const isRequirementKind = (kind: MarkKind): kind is RequirementKind => (REQUIREMENT_KINDS as readonly string[]).includes(kind);

/**
 * The brief by hand (FR-12.5, FR-12.7, AC-12.3): the user marks words from the
 * post as a requirement or a knockout. Every quote must be in the post
 * (quoteInPost), and is shown as text. Saved on its own over the copy read
 * (saveBrief): when another tab changed the application since, nothing is
 * saved, the record is read again, and what was typed stays in the box.
 */
function BriefCard({
  record,
  postRef,
  onRecord,
  onReload,
}: {
  record: ApplicationRecord;
  postRef: React.RefObject<HTMLDivElement | null>;
  onRecord: (record: ApplicationRecord) => void;
  onReload: () => void;
}) {
  const { data, actions } = useApp();
  const b = t.brief;
  const id = useId();
  const brief = record.brief ?? { requirements: [], knockouts: [] };
  const [quote, setQuote] = useState('');
  const [kind, setKind] = useState<MarkKind>('must');
  const [label, setLabel] = useState('');
  const [problem, setProblem] = useState<{ text: string; attempt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const refuse = (text: string) => setProblem((current) => ({ text, attempt: (current?.attempt ?? 0) + 1 }));
  const skills = { skills: data.bank?.skills ?? [] };

  // Words typed but not yet added are lost if the user leaves, so ask first.
  useEffect(() => {
    if (!quote.trim() && !label.trim()) return;
    const stop = setLeaveGuard((origin) => askLeave(b.leave, origin), 'applications');
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      stop();
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [quote, label, b.leave]);

  const save = async (next: Brief): Promise<boolean> => {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    const result = await actions.saveBrief(record.folder, record.writtenAt, next).finally(() => {
      working.current = false;
      setBusy(false);
    });
    if (result.outcome === 'saved') {
      // Drawn before this answers, so what a removal gives the focus to is on the page.
      flushSync(() => {
        onRecord({ ...record, brief: next, writtenAt: result.writtenAt });
        setProblem(null);
      });
      return true;
    }
    if (result.outcome === 'stale') {
      onReload();
      refuse(b.stale);
    } else if (result.outcome === 'failed') refuse(b.failed);
    return false;
  };

  const takeSelection = () => {
    const selection = window.getSelection();
    const post = postRef.current;
    if (!selection || selection.isCollapsed || !post || !post.contains(selection.anchorNode) || !post.contains(selection.focusNode)) return refuse(b.selectFirst);
    setQuote(selection.toString());
    setProblem(null);
  };

  const add = async () => {
    if (!quote.trim()) return refuse(b.quoteFirst);
    const change = isRequirementKind(kind)
      ? addRequirement(brief, record.posting.text, skills, { kind, quote, label })
      : addKnockout(brief, record.posting.text, { kind, quote });
    if (change.kind !== 'ok') return refuse(change.code === 'not-in-post' ? b.notInPost : change.problem);
    if (await save(change.brief)) {
      setQuote(afterSending(quote));
      setLabel(afterSending(label));
    }
  };

  // Mark is off while it saves, and drops the focus: it has it again once it works. Only the box it stands in is looked
  // after: an X has its own rule, below.
  const kept = useKeptFocus({ standIn: () => document.getElementById(`${id}-title`), busy });

  // A requirement goes with its evidence, so a requirement marked later can never inherit its links or strength.
  //
  // Its X is gone with it. The focus goes to the words of the one at its place in the same list, never to that one's X: a
  // second press would remove it unread, and nothing brings it back. With that list empty, to the card's title.
  const remove = async (which: 'requirements' | 'knockouts', index: number, pressed: Element) => {
    const next =
      which === 'requirements'
        ? removeRequirement(brief, brief.requirements[index]?.id ?? '')
        : { ...brief, knockouts: brief.knockouts.filter((_, at) => at !== index) };
    if (!(await save(next))) return;
    const at = Math.min(index, next[which].length - 1);
    focusAndShow(document.getElementById(at < 0 ? `${id}-title` : `${id}-${which}-${at}`), null, pressed);
  };

  const item = (key: string, wordsId: string, kindWord: string, text: string, quoteText: string, needsReview: boolean | undefined, onRemove: (pressed: Element) => void, extra?: React.ReactNode) => (
    <li key={key} className={cx('flex flex-col gap-2 rounded-tile p-4', needsReview ? 'on-tint bg-tint-peach' : 'bg-background')}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-ink-2 type-eyebrow">{kindWord}</span>
          <span id={wordsId} tabIndex={-1} className="break-words type-body-strong">
            {text}
          </span>
          {/* The post's own words, as text: a quote is data, never markup. */}
          <q className="break-words text-ink-2 type-small">{quoteText}</q>
        </div>
        <IconButton icon={X} label={b.remove(text)} data-one-of={brief.requirements.length + brief.knockouts.length} disabled={busy} onClick={(event) => onRemove(event.currentTarget)} />
      </div>
      {extra}
      {needsReview && (
        <p className="flex items-start gap-1.5 type-small">
          <Info size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
          {b.needsReview}
        </p>
      )}
    </li>
  );

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} tabIndex={-1} className="type-card-title">
          {b.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-body">{b.intro}</p>
      </div>

      {brief.requirements.length + brief.knockouts.length === 0 ? (
        <p className="text-ink-2 type-body">{b.empty}</p>
      ) : (
        <>
          {brief.knockouts.length > 0 && (
            <ul aria-label={b.knockouts} className="flex flex-col gap-2">
              {brief.knockouts.map((knockout, index) =>
                item(`k${index}`, `${id}-knockouts-${index}`, b.knockoutWord, b.knockoutKinds[knockout.kind], knockout.quote, knockout.needsReview, (pressed) => void remove('knockouts', index, pressed)),
              )}
            </ul>
          )}
          {brief.requirements.length > 0 && (
            <ul aria-label={b.requirements} className="flex flex-col gap-2">
              {brief.requirements.map((requirement, index) =>
                item(
                  requirement.id,
                  `${id}-requirements-${index}`,
                  b.requirementKinds[requirement.kind],
                  requirement.label,
                  requirement.quote,
                  requirement.needsReview,
                  (pressed) => void remove('requirements', index, pressed),
                  requirement.skills.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {requirement.skills.map((skill) => (
                        <span key={skill} className="inline-flex h-7 items-center rounded-pill bg-card-nested px-3 type-small">
                          {skill}
                        </span>
                      ))}
                    </div>
                  ) : undefined,
                ),
              )}
            </ul>
          )}
        </>
      )}

      <div className="flex flex-col gap-3 rounded-tile bg-background p-4" {...kept}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-quote`} className="type-body-strong">
            {b.quote}
          </label>
          <textarea
            id={`${id}-quote`}
            value={quote}
            rows={3}
            onChange={(event) => setQuote(event.target.value)}
            aria-describedby={`${id}-quote-help`}
            className={cx(INPUT, 'min-h-20 rounded-tile py-2')}
          />
          <p id={`${id}-quote-help`} className="max-w-[68ch] text-ink-2 type-small">
            {b.quoteHelp}
          </p>
          <div>
            <Button onClick={takeSelection}>{b.useSelection}</Button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-kind`} className="type-body-strong">
              {b.kind}
            </label>
            <Select<MarkKind>
              id={`${id}-kind`}
              label={b.kind}
              value={kind}
              options={MARK_KINDS.map((value) => ({ value, label: isRequirementKind(value) ? b.requirementKinds[value] : `${b.knockoutWord}: ${b.knockoutKinds[value]}` }))}
              onChange={setKind}
              className="w-full"
            />
          </div>
          {isRequirementKind(kind) && <TextField label={b.label} help={b.labelHelp} value={label} onChange={setLabel} />}
        </div>
        {problem && (
          <Reason key={problem.attempt} alert takeLostFocus>
            {problem.text}
          </Reason>
        )}
        <div>
          {/* A double click marks once: its second click would come after the words are marked, and say there are none. */}
          <Button icon={Plus} disabled={busy} onClick={(event) => void (event.detail < 2 && add())}>
            {b.add}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/**
 * Saves the brief on its own, over the copy on screen (saveBrief), for the Fit
 * and Evidence cards: a stale save reads the record again and says so.
 */
function useBriefSaver(record: ApplicationRecord, onRecord: (record: ApplicationRecord) => void, onReload: () => void) {
  const { actions } = useApp();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; attempt: number } | null>(null);
  const working = useRef(false);
  const refuse = (text: string) => setProblem((current) => ({ text, attempt: (current?.attempt ?? 0) + 1 }));
  const save = async (next: Brief): Promise<boolean> => {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    const result = await actions.saveBrief(record.folder, record.writtenAt, next).finally(() => {
      working.current = false;
      setBusy(false);
    });
    if (result.outcome === 'saved') {
      onRecord({ ...record, brief: next, writtenAt: result.writtenAt });
      setProblem(null);
      return true;
    }
    if (result.outcome === 'stale') {
      onReload();
      refuse(t.brief.stale);
    } else if (result.outcome === 'failed') refuse(t.brief.failed);
    return false;
  };
  const reason = problem ? (
    <Reason key={problem.attempt} alert>
      {problem.text}
    </Reason>
  ) : null;
  return { save, busy, refuse, reason };
}

const READING_TONE: Record<Reading, 'lime' | 'peach' | 'rose'> = { fine: 'lime', check: 'peach', blocked: 'rose' };
const READING_MARK: Record<Reading, typeof Check> = { fine: Check, check: CircleAlert, blocked: Ban };
// Written out whole, so the stylesheet holds each class.
const READING_TILE: Record<Reading, string> = { fine: 'bg-tint-lime-deep', check: 'bg-tint-peach-deep', blocked: 'bg-tint-rose-deep' };

/** What the bank holds for a kind of knockout (FR-13.1), or null when it holds nothing for it. */
function bankValue(kind: KnockoutKind, bank: FactBank | null): string | null {
  const person = bank?.person;
  if (!person) return null;
  const value =
    kind === 'place'
      ? person.place
      : kind === 'time-zone' || kind === 'hours'
        ? [person.timeZone, person.overlap].filter(Boolean).join(', ')
        : kind === 'work-permit'
          ? person.workStatus
          : kind === 'years'
            ? person.yearsOfExperience > 0
              ? t.fit.years(person.yearsOfExperience)
              : ''
            : '';
  return value.trim() ? value : null;
}

/**
 * The fit check (FR-13.1, §9.5): each knockout beside what the bank holds. The
 * app reads only what code can: a years knockout asking for more than the
 * bank's total years is "likely blocked"; everything else is "check this",
 * never "fine". The user's own reading is theirs, shown as theirs.
 */
function FitCard({ record, onRecord, onReload }: { record: ApplicationRecord; onRecord: (record: ApplicationRecord) => void; onReload: () => void }) {
  const { data } = useApp();
  const f = t.fit;
  const id = useId();
  const brief = record.brief;
  const { save, busy, reason } = useBriefSaver(record, onRecord, onReload);
  if (!brief || brief.knockouts.length === 0) return null;
  const setReading = (index: number, reading: Reading | 'none') =>
    void save({
      ...brief,
      knockouts: brief.knockouts.map((knockout, at) => {
        if (at !== index) return knockout;
        const { reading: _old, ...rest } = knockout;
        return reading === 'none' ? rest : { ...rest, reading };
      }),
    });

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="type-card-title">
          {f.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-body">{f.intro}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {brief.knockouts.map((knockout, index) => {
          const app = appReading(knockout, data.bank?.person ?? null);
          const shown = knockout.reading ?? app;
          const held = bankValue(knockout.kind, data.bank ?? null);
          const Mark = shown ? READING_MARK[shown] : Info;
          return (
            <li key={index}>
              <Card as="div" tone={shown ? READING_TONE[shown] : 'plain'} className="flex flex-col gap-3">
                <div className="flex items-start gap-3">
                  <IconTile icon={Mark} className={shown ? READING_TILE[shown] : undefined} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-ink-2 type-eyebrow">{t.brief.knockoutKinds[knockout.kind]}</span>
                    <q className="break-words type-body">{knockout.quote}</q>
                    <span className="type-small">{held ? f.bank(held) : f.notInBank}</span>
                  </div>
                </div>
                {knockout.needsReview ? (
                  <p className="type-small">{t.brief.needsReview}</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {app && <p className="type-body-strong">{f.appSays(f.readings[app])}</p>}
                    {knockout.reading && <p className="type-body-strong">{f.youSay(f.readings[knockout.reading])}</p>}
                    <div className="flex max-w-sm flex-col gap-1.5">
                      <label htmlFor={`${id}-r${index}`} className="type-small">
                        {f.yourReading}
                      </label>
                      <Select<Reading | 'none'>
                        id={`${id}-r${index}`}
                        label={f.yourReading}
                        value={knockout.reading ?? 'none'}
                        disabled={busy}
                        options={[{ value: 'none', label: f.noReading }, ...READINGS.map((value) => ({ value, label: f.readings[value] }))]}
                        onChange={(value) => setReading(index, value)}
                        className="w-full"
                      />
                    </div>
                  </div>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
      {reason}
    </Card>
  );
}

/**
 * The evidence map with no provider (FR-13.2, FR-13.3): each requirement with
 * the bank's facts that back it, as the user links them, read against the bank
 * as it is now. A strength is only ever the user's own; a skill match is shown
 * as a suggestion beside an undecided one (FRD §9.6, the owner to decide).
 * Coverage is counts only (FR-13.5).
 */
function EvidenceCard({ record, onRecord, onReload }: { record: ApplicationRecord; onRecord: (record: ApplicationRecord) => void; onReload: () => void }) {
  const { data } = useApp();
  const e = t.evidence;
  const id = useId();
  const bank = data.bank ?? null;
  const brief = record.brief;
  const { save, busy, refuse, reason } = useBriefSaver(record, onRecord, onReload);
  const [pick, setPick] = useState<Record<string, string>>({});
  if (!brief || brief.requirements.length === 0) return null;
  const facts = bank?.facts ?? [];
  const { evidence } = resolveEvidence(brief, { facts });
  const entryFor = (requirementId: string) => evidence.find((entry) => entry.requirementId === requirementId);
  const counts = coverage(brief, evidence);
  const open = brief.requirements.filter((requirement) => !requirement.needsReview);
  const marked = brief.requirements.filter((requirement) => requirement.needsReview);
  const musts = open.filter((requirement) => requirement.kind === 'must');

  // Every change is made to the evidence as read against the bank now, so a link to a fact that is gone is dropped.
  const write = (next: Evidence[]) => void save({ ...brief, evidence: next });
  const withEntry = (requirementId: string, change: (entry: Evidence) => Evidence) => {
    const known = entryFor(requirementId) ?? { requirementId, factIds: [], strength: null };
    return [...evidence.filter((entry) => entry.requirementId !== requirementId), change(known)];
  };
  const findBySkill = () => {
    if (!bank) return;
    const found = evidenceFromSkills({ ...brief, requirements: open }, bank);
    let next = evidence;
    for (const suggestion of found) {
      if (suggestion.factIds.length === 0) continue;
      next = withEntryIn(next, suggestion.requirementId, (entry) => ({
        ...entry,
        factIds: [...new Set([...entry.factIds, ...suggestion.factIds])],
        // New links never set a strength: a gap that gains a fact becomes undecided, for the user to judge.
        strength: entry.strength === 'gap' ? null : entry.strength,
      }));
    }
    write(next);
  };
  const link = (requirementId: string) => {
    const factId = pick[requirementId];
    if (!factId || !bank) return refuse(e.pickFirst);
    const result = linkFact(withEntry(requirementId, (entry) => entry), bank, requirementId, factId);
    if (result.kind !== 'ok') return refuse(result.problem);
    setPick((current) => ({ ...current, [requirementId]: '' }));
    write(result.evidence);
  };
  const strength = (requirementId: string, value: Strength) => {
    const result = setStrength(withEntry(requirementId, (entry) => entry), requirementId, value);
    if (result.kind !== 'ok') return refuse(value === 'gap' ? e.gapHasLinks : e.linkFirst);
    write(result.evidence);
  };

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="type-card-title">
          {e.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-body">{e.intro}</p>
      </div>
      <div className="flex flex-col gap-2">
        <p className="type-readout tabular">{e.coverage(counts)}</p>
        {musts.length > 0 && (
          <ul aria-label={e.squaresLabel} className="flex flex-wrap gap-1">
            {musts.map((requirement) => (
              <li key={requirement.id}>
                <StrengthMark strength={entryFor(requirement.id)?.strength ?? (entryFor(requirement.id) ? null : 'gap')} compact />
              </li>
            ))}
          </ul>
        )}
      </div>
      {!bank || facts.length === 0 ? (
        <p className="text-ink-2 type-body">{e.noBank}</p>
      ) : (
        <div>
          <Button disabled={busy} onClick={findBySkill}>
            {e.findBySkill}
          </Button>
        </div>
      )}
      <ul className="flex flex-col gap-3">
        {open.map((requirement) => {
          const entry = entryFor(requirement.id);
          const current = entry ? entry.strength : 'gap';
          const linked = (entry?.factIds ?? []).map((factId) => facts.find((fact) => fact.id === factId)).filter((fact): fact is Fact => fact !== undefined);
          const suggestion = current === null && bank ? suggestedStrength(requirement, entry, bank) : null;
          const choices = facts.filter((fact) => !fact.flags.notForCv && !(entry?.factIds ?? []).includes(fact.id));
          return (
            <li key={requirement.id} className="flex flex-col gap-3 rounded-tile bg-background p-4">
              <div className="flex items-start gap-3">
                <StrengthMark strength={current} />
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-ink-2 type-eyebrow">
                    {t.brief.requirementKinds[requirement.kind]} · {e.strengths[current ?? 'undecided']}
                  </span>
                  <span className="break-words type-body-strong">{requirement.label}</span>
                  <span className="text-ink-2 type-small">{e.factCount(linked.length)}</span>
                </div>
              </div>
              {suggestion && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-7 items-center gap-1.5 rounded-pill bg-card-nested px-3 type-small">
                    <Lightbulb size={14} strokeWidth={1.75} aria-hidden />
                    {e.suggested(e.strengths[suggestion])}
                  </span>
                  <Button variant="quiet" disabled={busy} onClick={() => strength(requirement.id, suggestion)}>
                    {e.accept}
                  </Button>
                </div>
              )}
              {linked.length > 0 && (
                <ul className="flex flex-col gap-2">
                  {linked.map((fact) => (
                    <li key={fact.id} className="flex items-start justify-between gap-3 rounded-tile bg-card p-3">
                      <span className="break-words type-small">{fact.text}</span>
                      <IconButton
                        icon={X}
                        label={e.unlink(fact.text)}
                        disabled={busy}
                        onClick={() => write(unlinkFact(withEntry(requirement.id, (known) => known), requirement.id, fact.id))}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {choices.length > 0 && (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1.5">
                    <label htmlFor={`${id}-${requirement.id}-fact`} className="type-small">
                      {e.linkLabel}
                    </label>
                    <Select
                      id={`${id}-${requirement.id}-fact`}
                      label={e.linkLabel}
                      value={pick[requirement.id] ?? ''}
                      options={[{ value: '', label: e.pickFact }, ...choices.map((fact) => ({ value: fact.id, label: fact.text }))]}
                      onChange={(value) => setPick((known) => ({ ...known, [requirement.id]: value }))}
                      className="w-full"
                    />
                  </div>
                  <Button disabled={busy} onClick={() => link(requirement.id)}>
                    {e.link}
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap gap-2" role="group" aria-label={e.setStrength}>
                {STRENGTHS.map((value) => (
                  <Button key={value} disabled={busy || current === value} aria-pressed={current === value} onClick={() => strength(requirement.id, value)}>
                    {e.strengths[value]}
                  </Button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {marked.length > 0 && <p className="max-w-[68ch] text-ink-2 type-small">{e.toCheck(marked.length)}</p>}
      {reason}
    </Card>
  );
}

/** A skill's facts in three states, never two: facts a CV may use, none at all ("listed, no proof"), or only ones marked not for CVs. */
function SkillFactsWord({ skill }: { skill: SkillFacts }) {
  const s = t.skills;
  if (skill.facts > 0) return <span className="shrink-0 text-ink-2 type-readout tabular">{s.facts(skill.facts)}</span>;
  if (listedNoProof(skill))
    return (
      <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-pill bg-card-nested px-2.5 type-readout">
        <CircleDashed size={13} strokeWidth={1.75} aria-hidden />
        {s.noProof}
      </span>
    );
  // Small, not readout: the readout's capitals would turn "CVs" into "CVS".
  return <span className="shrink-0 text-ink-2 type-small">{s.notForCv(skill.notForCv)}</span>;
}

/**
 * The skills gap view (FR-13.7), built in part and read only: the bank's skills
 * named by a requirement the user marked, apart from those only matched
 * elsewhere in the post, and the requirements that name none of the bank's
 * skills. There is no CV page yet, so nothing here says what is on one. Every
 * name shown is the bank's own; opening this card writes nothing.
 */
function SkillsCard({ record }: { record: ApplicationRecord }) {
  const { data } = useApp();
  const s = t.skills;
  const id = useId();
  const bank = data.bank ?? null;
  const gap = useMemo(() => skillsGap(record.brief, record.posting.text, bank), [record.brief, record.posting.text, bank]);
  const hasSkills = (bank?.skills.length ?? 0) > 0;
  const named = gap.marked.length + gap.also.length > 0;
  const row = 'flex flex-wrap items-baseline justify-between gap-2 rounded-tile bg-background p-3';

  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="type-card-title">
          {s.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-body">{s.intro}</p>
      </div>
      {!hasSkills ? (
        <p className="text-ink-2 type-body">{s.noSkills}</p>
      ) : (
        <>
          {named ? (
            <p className="type-readout tabular">{s.readout({ marked: gap.marked.length, also: gap.also.length, noProof: noProofCount(gap) })}</p>
          ) : (
            <p className="text-ink-2 type-body">{s.nothing}</p>
          )}
          {gap.marked.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 id={`${id}-marked`} className="type-body-strong">
                {s.marked}
              </h3>
              <ul aria-labelledby={`${id}-marked`} className="flex flex-col gap-2">
                {gap.marked.map((skill) => (
                  <li key={skill.name} className={row}>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="break-words type-body-strong">{skill.name}</span>
                      <span className="text-ink-2 type-small">{s.kinds(skill.kinds)}</span>
                    </div>
                    <SkillFactsWord skill={skill} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {gap.also.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 id={`${id}-also`} className="type-body-strong">
                  {s.also}
                </h3>
                <span className="inline-flex h-6 items-center gap-1.5 rounded-pill bg-card-nested px-2.5 type-readout">
                  <Circle size={13} strokeWidth={1.75} aria-hidden />
                  {s.notChecked}
                </span>
              </div>
              <p className="max-w-[68ch] text-ink-2 type-small">{s.alsoNote}</p>
              <ul aria-labelledby={`${id}-also`} className="flex flex-col gap-2">
                {gap.also.map((skill) => (
                  <li key={skill.name} className={row}>
                    <span className="min-w-0 break-words type-body-strong">{skill.name}</span>
                    <SkillFactsWord skill={skill} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {gap.unnamed.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 id={`${id}-unnamed`} className="type-body-strong">
                {s.noneOfYours}
              </h3>
              <p className="max-w-[68ch] text-ink-2 type-small">{s.noneOfYoursNote}</p>
              <ul aria-labelledby={`${id}-unnamed`} className="flex flex-col gap-2">
                {gap.unnamed.map((requirement) => (
                  <li key={requirement.id} className={row}>
                    <span className="min-w-0 break-words type-body">{requirement.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {gap.toCheck > 0 && <p className="max-w-[68ch] text-ink-2 type-small">{s.toCheck(gap.toCheck)}</p>}
    </Card>
  );
}

function withEntryIn(evidence: Evidence[], requirementId: string, change: (entry: Evidence) => Evidence): Evidence[] {
  const known = evidence.find((entry) => entry.requirementId === requirementId) ?? { requirementId, factIds: [], strength: null };
  return [...evidence.filter((entry) => entry.requirementId !== requirementId), change(known)];
}
