// The fact bank (FRD §6.11, DESIGN.md "Bank"): every true thing a CV may say,
// and the import that fills it from the user's write-ups or CV (FR-11.4,
// FR-11.5, FR-11.6),
// with the conflicts between sources for the user to settle (FR-11.7).
//
// Nothing reaches the bank without the user's word: each suggested fact is
// kept, edited or dropped, and an entry is added only by "Add to bank". The
// screen holds the suggestions and the choices; the bank itself is always the
// newest one in the data, so another tab's change is built on (FRD D24).

import { Check, CircleDashed, Copy, FileText, Info, Link2, Plus, UserRound, X } from 'lucide-react';
import { useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChipField, ChoicePills, FormSaving, INPUT, TextField } from '@/components/fields';
import { Select } from '@/components/Select';
import { Banner, Button, Card, cx, Eyebrow, EmptyState, IconTile, Reason } from '@/components/ui';
import { Checkbox } from '@/components/Checkbox';
import { emptyBank, ROLE_KINDS, type Bank as FactBank, type Fact, type RoleKind } from '@/core/bank';
import type { ClaimValue, Conflict } from '@/core/bank-conflicts';
import type { FactDecision } from '@/core/bank-import';
import { webAddress } from '@/core/web-address';
import type { WriteUpFile } from '@/core/write-ups';
import {
  addedLine,
  addGate,
  bankCounts,
  canSettle,
  cvExtras,
  draftFor,
  existingChoices,
  extrasOpen,
  heldHere,
  heldProblems,
  holdsTyping,
  importView,
  newSuggestion,
  NO_DRAFT,
  optionKey,
  pickedOption,
  profileExtras,
  profileHasAny,
  pruneHeld,
  settledAfter,
  settledKey,
  readCvImport,
  readMonth,
  readWriteUpFiles,
  refusedSuggestion,
  tabSwitch,
  targetOf,
  targetProblems,
  type CardAdd,
  type CardMemory,
  type ConflictDraft,
  type ConflictPick,
  type CvFile,
  type ImportExtras,
  type Suggestion,
  type TargetForm,
} from '../bank-screen';
import { setLeaveGuard } from '../router';
import { CvLinksCard, CvSkillsCard, ProfileDetailsCard } from './BankCvExtras';
import { EditableEntries, PersonForm, useTyping, type ProblemStore } from './BankEdit';
import { PartsPanel } from './BankParts';
import { SkillsPanel } from './BankSkills';
import { useApp } from '../state';
import { strings } from '../strings';
import { askLeave } from '../confirm';

const t = strings.bank;
const e = t.entries;
const im = t.import;

type Tab = 'entries' | 'person' | 'skills' | 'parts' | 'import';
type Decision = FactDecision['kind'];

export function Bank() {
  const { data } = useApp();
  const bank = data.bank ?? null;
  const profile = data.profile ?? null;
  const [tab, setTab] = useState<Tab>('entries');
  const [files, setFiles] = useState<WriteUpFile[]>([]);
  const [cvs, setCvs] = useState<CvFile[]>([]);
  const [pending, setPending] = useState<Suggestion[]>([]);
  // A CV's skills and links, one entry per CV with any the bank doesn't hold (FR-11.5, part 2a).
  const [extras, setExtras] = useState<ImportExtras[]>([]);
  // The newest cards, bank and profile, for a step that resumes after an await (a file being read).
  const latest = useRef({ pending, extras, bank, profile });
  latest.current = { pending, extras, bank, profile };
  const waiting = pending.length + extras.length;
  const [read, setRead] = useState<ReadState | null>(null);
  // Conflicts not drawn, each by the key it has once its pick is in the bank (settledAfter): `settled` for the
  // session, `landing` while the pick is being saved. Both here, since Bank stays when the Import tab is left.
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [landing, setLanding] = useState<ReadonlySet<string>>(new Set());
  // The cards whose add runs now, here for the same reason: one drawn again after a switch of tabs still knows.
  const running = useRef(new Set<string>());
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set());
  const gate = addGate(running.current, setAdding);
  const cardAdd = (key: string): CardAdd => ({ busy: adding.has(key), run: (work) => gate(key, work) });
  // The skills, links and details cards' refusals, by the same keys and for the same reason (a suggestion card's is in
  // `pending`). An attempt comes from one counter, so a new refusal is always told from the one a card was drawn with.
  const [refusals, setRefusals] = useState<ReadonlyMap<string, CardMemory>>(() => new Map());
  const attempts = useRef(0);
  const cardStore = (key: string): ProblemStore => ({
    problem: refusals.get(key)?.problem ?? null,
    // The old line stays up while the next add runs: only a refusal, a save or a changed row replaces it.
    start: () => {},
    refuse: (text) => {
      const attempt = ++attempts.current;
      setRefusals((current) => heldProblems(current, key, { kind: 'refuse', text, attempt }));
    },
    clear: () => setRefusals((current) => heldProblems(current, key, { kind: 'clear' })),
    end: () => {},
    outlivesCard: true,
  });
  // Lime only for what reached the bank (DESIGN.md, Tints). A skip is plain news.
  const [status, setStatus] = useState<{ text: string; saved: boolean; at: number } | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const nextId = useRef(0);
  const tabsId = useId();

  // Leaving with suggestions not yet added or skipped loses the choices made on them: ask first.
  useEffect(() => {
    if (waiting === 0) return;
    const stopGuard = setLeaveGuard((origin) => askLeave(im.leave, origin), 'bank');
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      stopGuard();
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [waiting]);

  const view = useMemo(() => importView(bank, files, cvs), [bank, files, cvs]);
  // Memoised: ConflictCards drops drafts when this list changes, and it changes only with the view or a settle.
  const conflicts = useMemo(
    () =>
      view.conflicts.filter((conflict) => {
        const key = settledKey(conflict);
        return !settled.has(key) && !landing.has(key);
      }),
    [view.conflicts, settled, landing],
  );
  const landed = (after: string) => setLanding((current) => (current.has(after) ? new Set([...current].filter((key) => key !== after)) : current));

  const announce = (text: string, saved: boolean) => setStatus({ text, saved, at: Date.now() });

  // A tab's forms are gone once another tab shows: with typed words in them, ask once first. True when it switched.
  const switchTo = async (next: Tab, origin?: Element | null): Promise<boolean> => {
    // The line on screen at the click. Import is the one tab that shows it.
    const seen = tab === 'import' ? status : null;
    if ((await tabSwitch(tab, next, holdsTyping(), () => askLeave(t.leaveTab, origin))) === 'stay') return false;
    setTab(next);
    // It has been read, and what it says was added may be changed or deleted on another tab before the way back. A line
    // that came since, under the ask or while the tab is left, has not: it is kept for the way back.
    setStatus((current) => (current === seen ? null : current));
    return true;
  };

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
      const added = entries.filter((entry) => !known.has(entry.file)).map((entry) => newSuggestion(`s${nextId.current++}`, entry, bank));
      return [...current, ...added];
    });
    setRead({ files: result.files.length, skipped: result.skipped.map(im.skipped), overLimit: result.overLimit });
    setStatus(null);
  };

  const onCv = async (picked: File) => {
    const result = await readCvImport(picked);
    if (result.kind === 'skipped') {
      setRead({ files: 0, skipped: [im.cvSkipped(result.name, result.reason)], overLimit: 0 });
      setStatus(null);
      return;
    }
    const cv = result.file;
    // Read after the await: a card added or skipped while the file was read counts, and so does the bank as it is now.
    const now = latest.current;
    // A CV whose jobs are still waiting keeps the text its cards were made from, so the cards and the conflicts read
    // the same words, and its cards keep the choices made on them. The user is told, so an edited copy isn't lost.
    if (now.pending.some((item) => item.entry.from === 'cv' && item.entry.file === cv.name) || now.extras.some((item) => item.source.kind === 'cv' && item.source.file === cv.name)) {
      setRead({ files: 0, skipped: [], overLimit: 0, banner: im.cvWaiting(cv.name) });
      setStatus(null);
      return;
    }
    setCvs((current) => [...current.filter((known) => known.name !== cv.name), cv]);
    const entries = importView(null, [], [cv]).entries;
    setPending((current) => [...current, ...entries.map((entry) => newSuggestion(`s${nextId.current++}`, entry, now.bank))]);
    const found = cvExtras(`x${nextId.current++}`, cv, now.bank);
    if (found.extras) setExtras((current) => [...current, found.extras as ImportExtras]);
    setRead({ files: 1, skipped: [], overLimit: 0, notes: found.allHeld ? [im.cvAllHeld(cv.name)] : [] });
    setStatus(null);
  };

  // The saved profile, read once at the click (FR-11.5, part 2b): the newest one this tab holds. While its cards wait
  // it is not read again, so the choices made on them stay; the user is told.
  const onProfile = () => {
    const now = latest.current;
    if (!now.profile) return;
    if (now.extras.some((item) => item.source.kind === 'profile')) {
      setRead({ files: 0, skipped: [], overLimit: 0, banner: im.profile.waiting });
      setStatus(null);
      return;
    }
    const found = profileExtras(`x${nextId.current++}`, now.profile, now.bank);
    if (found.extras) setExtras((current) => [...current, found.extras as ImportExtras]);
    const notes = [
      ...(found.allHeld ? [im.profile.allHeld] : []),
      ...(found.tooLong.skills > 0 ? [im.profile.tooLongSkills(found.tooLong.skills)] : []),
      ...(found.tooLong.links > 0 ? [im.profile.tooLongLinks(found.tooLong.links)] : []),
      ...(found.tooLong.place ? [im.profile.tooLongDetail('place')] : []),
      ...(found.tooLong.timeZone ? [im.profile.tooLongDetail('timeZone')] : []),
    ];
    setRead({ files: 0, skipped: [], overLimit: 0, notes, from: 'profile' });
    setStatus(null);
  };

  const panels: Record<Tab, ReactNode> = {
    person: <PersonForm bank={bank} />,
    skills: <SkillsPanel bank={bank ?? emptyBank()} />,
    parts: <PartsPanel bank={bank ?? emptyBank()} />,
    entries: (
      <EditableEntries
        bank={bank ?? emptyBank()}
        renderFact={(fact) => <FactBody fact={fact} />}
        empty={
          <EmptyState
            title={t.empty.title}
            body={t.empty.body}
            action={
              <Button
                variant="primary"
                onClick={async (event) => {
                  const origin = event.currentTarget;
                  if (!(await switchTo('import', origin))) return;
                  // The button goes with the panel: focus moves to the tab now shown, not to the page.
                  requestAnimationFrame(() => document.getElementById(`${tabsId}-import`)?.focus());
                }}
              >
                {t.empty.action}
              </Button>
            }
          />
        }
      />
    ),
    import: (
      <div className="flex flex-col gap-gutter">
        <CvIntro waiting={waiting > 0} onFile={onCv} />
        {profileHasAny(profile) && <ProfileIntro onRead={onProfile} />}
        <ImportIntro others={pending.some((item) => item.entry.from !== 'cv')} onFiles={onFiles} />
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
        {/* Always drawn here, with no card too: it holds the cards' drafts, and a pick being saved has no card. */}
        <ConflictCards
          conflicts={conflicts}
          bank={bank}
          onLanding={(after) => setLanding((current) => new Set([...current, after]))}
          onSettled={(after, what) => {
            landed(after);
            setSettled((current) => new Set([...current, after]));
            announce(im.settled(what), true);
          }}
          onNotSettled={landed}
          onLost={() => announce(im.notApplied, false)}
        />
        {pending.length > 0 && (
          <ol className="flex flex-col gap-gutter">
            {pending.map((item) => (
              <li key={item.id}>
                <FormSaving value={cardAdd(item.id).busy}>
                  <SuggestionCard
                    item={item}
                    bank={bank}
                    adding={cardAdd(item.id)}
                    onChange={(update) => setPending((current) => current.map((known) => (known.id === item.id ? update(known) : known)))}
                    onDone={(message, saved) => {
                      setPending((current) => current.filter((known) => known.id !== item.id));
                      announce(message, saved);
                    }}
                  />
                </FormSaving>
              </li>
            ))}
          </ol>
        )}
        {extras.length > 0 && (
          <ol className="flex flex-col gap-gutter">
            {extras.flatMap((item) => {
              // A card goes once its rows are added or skipped; the source's entry goes with its last card.
              const done = (part: 'skills' | 'links' | 'details') => (message: string, saved: boolean) => {
                setExtras((current) =>
                  current.flatMap((known) => {
                    if (known.id !== item.id) return [known];
                    const next = { ...known, [part]: [] };
                    return extrasOpen(next) ? [next] : [];
                  }),
                );
                // An add that closes its card may have been refused first (every row taken by another tab).
                cardStore(`${item.id}-${part}`).clear();
                announce(message, saved);
              };
              // Skills and links change by an update of the rows held then, never of the rows as they were drawn.
              const changeSkills = (update: (rows: ImportExtras['skills']) => ImportExtras['skills']) =>
                setExtras((current) => current.map((known) => (known.id === item.id ? { ...known, skills: update(known.skills) } : known)));
              const changeLinks = (update: (rows: ImportExtras['links']) => ImportExtras['links']) =>
                setExtras((current) => current.map((known) => (known.id === item.id ? { ...known, links: update(known.links) } : known)));
              const changeDetails = (rows: ImportExtras['details']) =>
                setExtras((current) => current.map((known) => (known.id === item.id ? { ...known, details: rows } : known)));
              const cards: ReactNode[] = [];
              if (item.skills.some((row) => !row.held)) {
                cards.push(
                  <li key={`${item.id}-skills`}>
                    <CvSkillsCard extras={item} adding={cardAdd(`${item.id}-skills`)} held={cardStore(`${item.id}-skills`)} onChange={changeSkills} onDone={done('skills')} />
                  </li>,
                );
              }
              if (item.links.some((row) => !row.held)) {
                cards.push(
                  <li key={`${item.id}-links`}>
                    <CvLinksCard extras={item} adding={cardAdd(`${item.id}-links`)} held={cardStore(`${item.id}-links`)} onChange={changeLinks} onDone={done('links')} />
                  </li>,
                );
              }
              if (item.details.length > 0) {
                cards.push(
                  <li key={`${item.id}-details`}>
                    <ProfileDetailsCard extras={item} adding={cardAdd(`${item.id}-details`)} held={cardStore(`${item.id}-details`)} onChange={changeDetails} onDone={done('details')} />
                  </li>,
                );
              }
              return cards;
            })}
          </ol>
        )}
        {read && waiting === 0 && !status && <p className="px-2 text-ink-2 type-body">{im.allDone}</p>}
        {view.untied.length > 0 && <Untied untied={view.untied} />}
      </div>
    ),
  };

  const order: Tab[] = ['entries', 'person', 'skills', 'parts', 'import'];
  const onTabKey = async (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const origin = event.currentTarget;
    const next = order[(order.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length] ?? 'entries';
    // Asked before anything moves: when the user stays, the selected tab and focus stay where they are.
    if (!(await switchTo(next, origin))) return;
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
            onClick={(event) => void switchTo(name, event.currentTarget)}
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

/** A fact's card body: its words, its source, skills, flags and proof. */
function FactBody({ fact }: { fact: Fact }) {
  return (
    <>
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
    </>
  );
}

/** `others`: write-ups picked earlier still wait, so this pick is of other ones. */
function ImportIntro({ others, onFiles }: { others: boolean; onFiles: (files: File[]) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="type-card-title">{im.title}</h2>
      <p className="max-w-[68ch] text-ink-2 type-body">{im.body}</p>
      <div className="flex flex-wrap items-center gap-3">
        {/* Never the main action: the CV card's button is, until there are suggestions (FRD D30). */}
        <Button variant="secondary" icon={FileText} disabled={reading} onClick={() => input.current?.click()}>
          {others ? im.chooseOthers : im.choose}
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

function CvIntro({ waiting, onFile }: { waiting: boolean; onFile: (file: File) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="type-card-title">{im.cvTitle}</h2>
      <p className="max-w-[68ch] text-ink-2 type-body">{im.cvBody}</p>
      <div className="flex flex-wrap items-center gap-3">
        {/* The main action until there are suggestions; then each card's own button leads. */}
        <Button variant={waiting ? 'secondary' : 'primary'} icon={FileText} disabled={reading} onClick={() => input.current?.click()}>
          {im.cvChoose}
        </Button>
        {reading && (
          <span role="status" className="text-ink-2 type-small">
            {im.cvReading}
          </span>
        )}
        <input
          ref={input}
          type="file"
          accept=".docx,.html,.htm,.txt,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/html,text/plain"
          hidden
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = '';
            if (!picked) return;
            setReading(true);
            void onFile(picked).finally(() => setReading(false));
          }}
        />
      </div>
    </Card>
  );
}

/** The saved profile as a source (FR-11.5, part 2b): shown only while it holds something the bank can take. */
function ProfileIntro({ onRead }: { onRead: () => void }) {
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="type-card-title">{im.profile.title}</h2>
      <p className="max-w-[68ch] text-ink-2 type-body">{im.profile.body}</p>
      <div className="flex flex-wrap items-center gap-3">
        {/* Never the main action: the CV card's button is, until there are suggestions. */}
        <Button variant="secondary" icon={UserRound} onClick={onRead}>
          {im.profile.read}
        </Button>
      </div>
    </Card>
  );
}

/**
 * What the last pick read: how many files (or the saved profile), a sentence for each one skipped, and plain notes on
 * what was read. `banner`, when set, is said in place of the count (and wins over `from` and `files`): a CV or the
 * profile not read again while its suggestions wait.
 */
type ReadState = { files: number; skipped: string[]; overLimit: number; notes?: string[]; from?: 'files' | 'profile'; banner?: string };

function ReadSummary({ read, waiting }: { read: ReadState; waiting: number }) {
  return (
    <div className="flex flex-col gap-2">
      <Banner icon={FileText}>{read.banner ?? (read.from === 'profile' ? im.profile.readDone : im.read(read.files, waiting))}</Banner>
      {(read.notes ?? []).map((note, index) => (
        <p key={index} className="flex items-start gap-1.5 px-2 type-small">
          <Info size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
          {note}
        </p>
      ))}
      {(read.skipped.length > 0 || read.overLimit > 0) && (
        <ul className="flex flex-col gap-1 px-2">
          {read.skipped.map((sentence, index) => (
            <li key={index} className="flex items-start gap-1.5 type-small">
              <X size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
              {sentence}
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
  adding,
  onChange,
  onDone,
}: {
  item: Suggestion;
  bank: FactBank | null;
  adding: CardAdd;
  /** Changes the card as it is held then, never as it was drawn. */
  onChange: (update: (held: Suggestion) => Suggestion) => void;
  onDone: (message: string, saved: boolean) => void;
}) {
  const { actions } = useApp();
  const id = useId();
  // A refusal outlives a switch to another tab (Bank holds it), so its line can be drawn again on the way back. Only one
  // made while this card is drawn takes a lost focus: an old one would pull the page to it.
  const [drawnAt] = useState(item.attempt);
  const { entry, form, decisions, edits, showErrors } = item;
  const problems = targetProblems(form, bank);
  const shownProblems = showErrors ? problems : {};
  const left = decisions.filter((decision) => decision === null).length;
  const emptyEdits = decisions.map((decision, index) => decision === 'edit' && !(edits[index] ?? '').trim());
  const hasBankItems = bank !== null && bank.roles.length + bank.projects.length > 0;
  const kinds: TargetForm['kind'][] = hasBankItems ? ['project', 'role', 'existing'] : ['project', 'role'];

  // The card goes with its add, and so would a choice made meanwhile: while the add runs, the controls change nothing.
  const choose = (update: (held: Suggestion) => Suggestion) => {
    if (!adding.busy) onChange(update);
  };
  const changeForm = (update: (form: TargetForm) => TargetForm) => choose((held) => ({ ...held, form: update(held.form), problem: null }));
  const setForm = (change: Partial<TargetForm>) => changeForm((held) => ({ ...held, ...change }));
  const setProject = (change: Partial<TargetForm['project']>) => changeForm((held) => ({ ...held, project: { ...held.project, ...change } }));
  const setRole = (change: Partial<TargetForm['role']>) => changeForm((held) => ({ ...held, role: { ...held.role, ...change } }));
  const decide = (index: number, decision: Decision) =>
    choose((held) => ({ ...held, decisions: held.decisions.map((known, at) => (at === index ? decision : known)), problem: null }));

  const refuse = (problem: string) => onChange((held) => refusedSuggestion(held, problem));

  const add = async () => {
    if (Object.keys(problems).length > 0 || left > 0 || emptyEdits.some(Boolean)) {
      return refuse(Object.keys(problems).length > 0 ? im.fixFirst : left > 0 ? im.left(left) : im.emptyEdit);
    }
    const facts: FactDecision[] = decisions.map((decision, index) =>
      decision === 'edit' ? { kind: 'edit', text: edits[index] ?? '' } : decision === 'drop' ? { kind: 'drop' } : { kind: 'keep' },
    );
    const result = await adding.run(() => actions.acceptSuggestion(entry, { target: targetOf(form), facts }));
    // This card's add already runs: a second press adds nothing.
    if (result === null) return;
    // The choices stay on the card when it can't be added, so another target can be picked without deciding again.
    if (result.kind !== 'ok') return refuse(im.couldNotAdd(result.problems.join('; ')));
    const name =
      form.kind === 'project'
        ? form.project.name.trim()
        : form.kind === 'role'
          ? `${form.role.title.trim()}, ${form.role.employer.trim()}`
          : (labels.get(form.existing) ?? '');
    const line = addedLine(form.kind, result.factIds.length, name);
    onDone(line.text, line.saved);
  };

  const choices = existingChoices(bank);
  const labels = new Map(choices.map((choice) => [choice.value, choice.label]));
  const existingOptions = [{ value: '', label: im.fields.existingPick }, ...choices];
  const fromCv = entry.from === 'cv';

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
              <Checkbox
                checked={form.role.present}
                onChange={(event) => setRole({ present: event.target.checked })}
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
              <Button variant="quiet" onClick={() => choose((held) => ({ ...held, decisions: held.decisions.map((known) => known ?? 'keep'), problem: null }))}>
                {im.keepRest}
              </Button>
            </div>
          )}
        </div>
        {entry.facts.length === 0 ? (
          <p className="text-ink-2 type-body">{fromCv ? im.cvNoFacts : im.noFacts}</p>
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
                  {/* A hint, never a block: no tint, since nothing was checked and nothing is wrong (DESIGN.md, Bank). */}
                  {heldHere(bank, form, fact.text) && (
                    <p className="flex items-center gap-1.5 text-ink-2 type-small">
                      <Copy size={14} strokeWidth={1.75} aria-hidden className="shrink-0" />
                      {im.alreadyHere}
                    </p>
                  )}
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
                    onChange={(text) => choose((held) => ({ ...held, edits: held.edits.map((known, at) => (at === index ? text : known)), problem: null }))}
                  />
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {item.problem && (
        <Reason key={item.attempt} alert takeLostFocus={item.attempt !== drawnAt}>
          {item.problem}
        </Reason>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={Plus} disabled={adding.busy} onClick={() => void add()}>
          {im.add}
        </Button>
        {/* Off while the add runs: it says nothing from the entry was saved, and the add may yet save it. */}
        <Button variant="quiet" disabled={adding.busy} onClick={() => onDone(fromCv ? im.skippedRole(entry.title) : im.skippedFile(entry.file), false)}>
          {fromCv ? im.skipRole : im.skip}
        </Button>
      </div>
    </Card>
  );
}

function EditBox({ value, invalid, onChange }: { value: string; invalid: boolean; onChange: (text: string) => void }) {
  const id = useId();
  const saving = useContext(FormSaving);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="type-body-strong">
        {im.yourWords}
      </label>
      <textarea
        id={id}
        value={value}
        rows={3}
        readOnly={saving}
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

const conflictWhat = (conflict: Conflict) =>
  conflict.subject.kind === 'role' ? im.roleWhat(conflict.subject.title ?? '', conflict.subject.employer) : conflict.subject.name;

type SettlePick = { option: number } | { typed: ClaimValue };

/**
 * The conflict cards of the Import tab, and what each one holds before it is settled (its ConflictDraft, by
 * settledKey). The drafts are kept here, not in a card: a pick is drawn at once, so the card that asked is gone
 * before the answer comes (the conflict leaves the list, or shows other values), and a pick that couldn't be saved is
 * taken back as a new card, which reads its draft. And here, not in Bank: this is drawn with the Import tab only, at
 * one fixed place and also when it has no card to show. So every draft goes when the tab's content goes (the leave
 * ask says typed words will be lost, and a refusal is never said again on the way back), and none goes while its
 * settle runs.
 *
 * A pick that changes the bank's value leaves a conflict with other values, so another key. That key (settledAfter)
 * is what Bank is told: while the pick is being saved (onLanding) it draws no card for it, since a card for a question
 * being saved could be pressed, and once saved (onSettled) it remembers it for the session.
 */
function ConflictCards({
  conflicts,
  bank,
  onLanding,
  onSettled,
  onNotSettled,
  onLost,
}: {
  /** The conflicts to draw: none that is settled, and none whose pick is being saved. */
  conflicts: readonly Conflict[];
  bank: FactBank | null;
  /** A pick is being saved. `after` is the key its conflict will have with the pick in the bank; only told when that is another key than the card's. */
  onLanding: (after: string) => void;
  /** The pick was saved: `after` is the key the conflict has now. Also called when the tab was left meanwhile: the save landed all the same. */
  onSettled: (after: string, what: string) => void;
  /** The try ended with nothing saved (refused, taken back, or thrown). */
  onNotSettled: (after: string) => void;
  /** The pick wasn't saved, and no card is left to say so. */
  onLost: () => void;
}) {
  const { actions } = useApp();
  const [drafts, setDrafts] = useState<ReadonlyMap<string, ConflictDraft>>(() => new Map());
  // One counter for every refusal on every card, the checks before a try included: each refusal is a new line, so
  // it is read out again and takes a lost focus again.
  const attempts = useRef(0);
  const inFlight = useRef(new Set<string>());
  // The cards drawn now, set as they are drawn: a settle that ends right after its take-back finds the list the
  // take-back drew.
  const keys = conflicts.map(settledKey);
  const drawn = useRef(keys);
  drawn.current = keys;
  // Set by every run of the effect: in development React runs it, cleans it up and runs it again.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // A draft is kept only for a conflict in the list, or one whose settle is still running.
  const prune = () => {
    const flying = new Set(inFlight.current);
    const held = drawn.current;
    setDrafts((current) => pruneHeld(current, held, flying));
  };
  useEffect(() => {
    const flying = new Set(inFlight.current);
    setDrafts((current) => pruneHeld(current, conflicts.map(settledKey), flying));
  }, [conflicts]);

  const change = (key: string, make: (was: ConflictDraft) => ConflictDraft) =>
    setDrafts((current) => draftFor(current, key, make(current.get(key) ?? NO_DRAFT)));
  const refuse = (key: string, text: string) => {
    const attempt = ++attempts.current;
    change(key, (was) => ({ ...was, problem: { text, attempt } }));
  };

  const settle = async (conflict: Conflict, pick: SettlePick) => {
    const key = settledKey(conflict);
    // One try at a time on a conflict: the card a take-back draws is new, and not busy.
    if (inFlight.current.has(key)) return;
    const value = 'typed' in pick ? pick.typed : conflict.options[pick.option]?.value;
    // The conflict as it will stand with the pick in the bank. "Your bank" leaves it as it is: its card stays, busy.
    const after = value ? settledAfter(conflict, value) : key;
    inFlight.current.add(key);
    change(key, (was) => ({ ...was, problem: null }));
    // Before the try: the pick is drawn at once, and the conflict it leaves gets no card while it is being saved.
    if (after !== key) onLanding(after);
    let result: Awaited<ReturnType<typeof actions.settleConflict>>;
    try {
      result = await actions.settleConflict(conflict, pick);
    } catch (error) {
      inFlight.current.delete(key);
      prune();
      onNotSettled(after);
      throw error;
    }
    if (result.kind === 'ok') {
      inFlight.current.delete(key);
      setDrafts((current) => draftFor(current, key, NO_DRAFT));
      onSettled(after, conflictWhat(conflict));
      return;
    }
    onNotSettled(after);
    if (mounted.current && drawn.current.includes(key)) {
      // The sentence first, and only then is the key out of the flight: a draft is never left under a key no card holds.
      refuse(key, result.problem);
      inFlight.current.delete(key);
      prune();
      return;
    }
    // No card to say it on: the conflict isn't in the copy now shown, or the tab was left. The status line says it.
    inFlight.current.delete(key);
    prune();
    onLost();
  };

  if (conflicts.length === 0) return null;
  return (
    <section aria-labelledby="conflicts-title" className="flex flex-col gap-3">
      <header className="px-2">
        <h2 id="conflicts-title" className="type-card-title">
          {im.conflictsTitle}
        </h2>
        <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{im.conflictsBody}</p>
      </header>
      {conflicts.map((conflict) => {
        const key = settledKey(conflict);
        return (
          <ConflictCard
            key={key}
            conflict={conflict}
            settleable={canSettle(bank, conflict)}
            draft={drafts.get(key) ?? NO_DRAFT}
            onDraft={(make) => change(key, make)}
            onRefuse={(text) => refuse(key, text)}
            onUse={(pick) => settle(conflict, pick)}
          />
        );
      })}
    </section>
  );
}

function ConflictCard({
  conflict,
  settleable,
  draft,
  onDraft,
  onRefuse,
  onUse,
}: {
  conflict: Conflict;
  settleable: boolean;
  /** The pick, the typed words and the refusal: held by ConflictCards, so the card a take-back draws shows them. */
  draft: ConflictDraft;
  onDraft: (make: (was: ConflictDraft) => ConflictDraft) => void;
  onRefuse: (text: string) => void;
  onUse: (pick: SettlePick) => Promise<void>;
}) {
  const id = useId();
  const { picked, typed, problem } = draft;
  // The picked value's place now: the tiles change places when a file is picked again, and the pick stays with its value.
  const at = pickedOption(conflict, picked);
  const neither = picked?.kind === 'typed';
  // "Neither, I'll type it" keeps its words in the draft, not in the bank: lost with the tab's content, so a tab switch
  // asks first. Only for the tab switch: the router holds one leave guard, and setting one here would replace the import's own.
  useTyping(neither && (typed.start.trim() !== '' || typed.end.trim() !== '' || typed.present || typed.link.trim() !== ''));
  const [busy, setBusy] = useState(false);
  const what = conflictWhat(conflict);
  const setTyped = (next: ConflictDraft['typed']) => onDraft((was) => ({ ...was, typed: next }));

  const use = async () => {
    let pick: SettlePick;
    if (neither) {
      if (conflict.field === 'dates') {
        const start = readMonth(typed.start);
        const end = typed.present ? 'present' : readMonth(typed.end);
        if (!start || !end) return onRefuse(im.problems['not-a-month']);
        if (end !== 'present' && end < start) return onRefuse(im.problems['end-before-start']);
        pick = { typed: { field: 'dates', start, end } };
      } else {
        if (!typed.link.trim()) return onRefuse(im.problems.empty);
        pick = { typed: { field: 'link', url: typed.link.trim() } };
      }
    } else if (at === null) return onRefuse(im.pickFirst);
    else pick = { option: at };
    // A second try on this conflict while one runs is refused by ConflictCards.
    setBusy(true);
    await onUse(pick).finally(() => setBusy(false));
  };

  const tile = (name: number | 'typed', checked: boolean, pick: ConflictPick, body: ReactNode) => (
    <label
      key={name}
      className={cx(
        'flex min-w-0 flex-1 basis-56 cursor-pointer flex-col gap-2 rounded-tile p-4',
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
        checked ? 'on-inverse' : 'bg-background',
      )}
    >
      <input
        type="radio"
        name={`${id}-pick`}
        checked={checked}
        onChange={() => onDraft((was) => ({ ...was, picked: pick, problem: null }))}
        className="sr-only"
      />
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
              tile(index, at === index, { kind: 'value', key: optionKey(option.value) }, <OptionBody value={option.value} claims={option.claims} checked={at === index} />)
            ) : (
              <div key={index} className="flex min-w-0 flex-1 basis-56 flex-col gap-2 rounded-tile bg-background p-4">
                <OptionBody value={option.value} claims={option.claims} checked={false} />
              </div>
            ),
          )}
          {settleable &&
            tile(
              'typed',
              neither,
              { kind: 'typed' },
              <span className="flex items-center gap-2 type-body-strong">
                {neither ? <Check size={16} strokeWidth={1.75} aria-hidden /> : <CircleDashed size={16} strokeWidth={1.75} aria-hidden />}
                {im.neither}
              </span>,
            )}
        </div>
      </fieldset>
      {settleable && neither && (
        <div className="grid gap-4 rounded-tile bg-background p-4 sm:grid-cols-2">
          {conflict.field === 'dates' ? (
            <>
              <TextField label={im.typedStart} inputMode="numeric" placeholder="2024-09" help={im.fields.monthHelp} value={typed.start} onChange={(start) => setTyped({ ...typed, start })} />
              <div className="flex flex-col gap-2">
                {!typed.present && (
                  <TextField label={im.typedEnd} inputMode="numeric" placeholder="2025-03" help={im.fields.monthHelp} value={typed.end} onChange={(end) => setTyped({ ...typed, end })} />
                )}
                <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
                  <Checkbox
                    checked={typed.present}
                    onChange={(event) => setTyped({ ...typed, present: event.target.checked })}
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
            <Reason key={problem.attempt} alert takeLostFocus>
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
