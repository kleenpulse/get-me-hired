// Applications (FRD §6.19, FR-19.1 to FR-19.5, DESIGN.md "Applications"): every
// job the user starts, the post as they pasted it (FR-12.1, FR-12.3), and its
// status, moved only by the user and only by §8.4's rules (§8.5).
//
// Applications are always the user's own: there are no sample ones. The post
// is shown as text, never as markup, and its link becomes a link only through
// webAddress. Nothing here is sent anywhere.

import { ArrowRight, ArrowLeft, Check, Circle, CircleDot, FileText, Info, Minus, Plus } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { INPUT, TextField } from '@/components/fields';
import { Select } from '@/components/Select';
import { Banner, Button, Card, cx, EmptyState, Eyebrow, IconTile, Reason } from '@/components/ui';
import {
  APPLICATION_MOVES,
  APPLICATION_STATUSES,
  duplicateWarnings,
  FOUND_VIA,
  noReplySuggestions,
  type ApplicationRow,
  type ApplicationStatus,
} from '@/core/applications';
import { localDate } from '@/core/dates';
import { webAddress } from '@/core/web-address';
import type { AppApplication } from '../data';
import { shortDate } from '../format';
import { setLeaveGuard } from '../router';
import { useApp } from '../state';
import type { ApplicationRecord } from '../storage';
import { strings } from '../strings';

const t = strings.applications;

type FoundVia = (typeof FOUND_VIA)[number];
type View = { kind: 'list' } | { kind: 'new' } | { kind: 'open'; folder: string };

const CLOSED = new Set<string>(['rejected', 'no-reply', 'withdrawn', 'skipped']);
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

const isStatus = (value: string): value is ApplicationStatus => (APPLICATION_STATUSES as readonly string[]).includes(value);

/** DESIGN.md, Status chip: no status is tinted; a closed one reads in ink-2 with a dash. */
function StatusChip({ status }: { status: string }) {
  const Glyph = isStatus(status) ? GLYPHS[status] : Circle;
  return (
    <span className={cx('inline-flex h-7 items-center gap-1.5 rounded-pill bg-card-nested px-3 type-readout', CLOSED.has(status) && 'text-ink-2')}>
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
        onCancel={() => setView({ kind: 'list' })}
        onCreated={(folder, company) => {
          setView({ kind: 'open', folder });
          setStatus(t.created(company));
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
        number={index + 1}
        say={say}
        onBack={() => {
          setStatus(null);
          setView({ kind: 'list' });
        }}
        onMoved={setStatus}
      />
    );
  }
  return (
    <List
      applications={applications}
      say={say}
      onNew={() => {
        setStatus(null);
        setView({ kind: 'new' });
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
  say,
  onNew,
  onOpen,
  onMoved,
}: {
  applications: AppApplication[];
  say: React.ReactNode;
  onNew: () => void;
  onOpen: (folder: string) => void;
  onMoved: (message: string) => void;
}) {
  const { actions, today } = useApp();
  const searchId = useId();
  const [filter, setFilter] = useState<'all' | ApplicationStatus>('all');
  const [search, setSearch] = useState('');
  const words = search.trim().toLowerCase();
  const shown = applications.filter(
    ({ row }) => (filter === 'all' || row.status === filter) && (!words || `${row.company} ${row.role}`.toLowerCase().includes(words)),
  );
  // Newest first.
  const ordered = [...shown].reverse();
  const quiet = noReplySuggestions(
    applications.map((application) => application.row),
    today,
  );

  return (
    <div className="flex max-w-[1100px] flex-col gap-gutter">
      <Header
        action={
          <Button variant="primary" icon={Plus} onClick={onNew}>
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
          </div>
          <p role="status" className="px-2 text-ink-2 type-readout">
            {t.count(shown.length, applications.length)}
          </p>
          {ordered.length === 0 ? (
            <p className="px-2 text-ink-2 type-body">{t.noMatch}</p>
          ) : (
            <ul className="grid gap-gutter md:grid-cols-2">
              {ordered.map(({ row, needsReview }) => (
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
                    {needsReview.length > 0 && <span className="text-ink-2 type-small">{t.needsReview}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

const EMPTY_FORM = { company: '', role: '', link: '', foundVia: 'other' as FoundVia, text: '' };

function NewApplication({ onCancel, onCreated }: { onCancel: () => void; onCreated: (folder: string, company: string) => void }) {
  const { data, actions } = useApp();
  const id = useId();
  const f = t.form;
  const [form, setForm] = useState(EMPTY_FORM);
  const [showErrors, setShowErrors] = useState(false);
  const [problem, setProblem] = useState<{ text: string; attempt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const typed = form.company || form.role || form.link || form.text;

  // What was typed is lost if the user leaves, so ask first. The form is never re-keyed when another tab saves.
  useEffect(() => {
    if (!typed) return;
    const stop = setLeaveGuard(() => window.confirm(f.leave), 'applications');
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
    const result = await actions.createApplication({ ...form, link: form.link.trim() }).finally(() => {
      working.current = false;
      setBusy(false);
    });
    if (result.kind === 'invalid') return refuse(result.problem);
    if (result.kind === 'not-saved') return refuse(t.notSaved);
    setForm(EMPTY_FORM);
    onCreated(result.folder, form.company.trim());
  };

  return (
    <div className="flex max-w-[860px] flex-col gap-gutter">
      <header className="px-2 pt-2">
        <h1 data-view-title tabIndex={-1} className="type-title outline-none">
          {f.title}
        </h1>
        <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{f.body}</p>
      </header>
      <Card as="div" className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={f.company} required value={form.company} onChange={(company) => setForm({ ...form, company })} error={shown.company ?? undefined} autoComplete="off" />
          <TextField label={f.role} required value={form.role} onChange={(role) => setForm({ ...form, role })} error={shown.role ?? undefined} autoComplete="off" />
          <TextField label={f.link} type="url" value={form.link} onChange={(link) => setForm({ ...form, link })} help={f.linkHelp} error={shown.link ?? undefined} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-found`} className="type-body-strong">
              {f.foundVia}
            </label>
            <Select<FoundVia>
              id={`${id}-found`}
              label={f.foundVia}
              value={form.foundVia}
              options={FOUND_VIA.map((value) => ({ value, label: t.foundVia[value] }))}
              onChange={(foundVia) => setForm({ ...form, foundVia })}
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
            onChange={(event) => setForm({ ...form, text: event.target.value })}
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
          <Reason key={problem.attempt} alert>
            {problem.text}
          </Reason>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={FileText} disabled={busy} onClick={() => void start()}>
            {f.start}
          </Button>
          <Button
            onClick={() => {
              if (typed && !window.confirm(f.leave)) return;
              setForm(EMPTY_FORM);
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
  number,
  say,
  onBack,
  onMoved,
}: {
  application: AppApplication | null;
  number: number;
  say: React.ReactNode;
  onBack: () => void;
  onMoved: (message: string) => void;
}) {
  const { actions } = useApp();
  const [record, setRecord] = useState<ApplicationRecord | null | 'loading'>('loading');
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const folder = application?.row.folder ?? '';

  useEffect(() => {
    let active = true;
    if (!folder) return;
    setRecord('loading');
    actions.readApplication(folder).then(
      (found) => active && setRecord(found),
      () => active && setRecord(null),
    );
    return () => {
      active = false;
    };
  }, [actions, folder]);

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
      <Card as="article" aria-labelledby="post-title" className="flex flex-col gap-3">
        <h2 id="post-title" className="type-card-title">
          {t.open.post}
        </h2>
        {record === 'loading' ? (
          <p role="status" className="text-ink-2 type-body">
            {t.open.loading}
          </p>
        ) : record === null ? (
          <p className="text-ink-2 type-body">{t.open.noPost}</p>
        ) : (
          <Post record={record} />
        )}
      </Card>
    </div>
  );
}

function Post({ record }: { record: ApplicationRecord }) {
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
      <div className="max-h-[60vh] overflow-y-auto rounded-tile bg-card-nested p-4 whitespace-pre-wrap break-words type-body">{posting.text}</div>
    </>
  );
}
