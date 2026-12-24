// Your profile (FRD §6.3): the five questions and every field in FR-3.3, with
// ideas to tap next to the list fields (FR-3.4). Nothing is saved until "Save
// profile", and leaving with unsaved changes asks first (AC-3.2). The profile
// downloads and opens as the skill's `profile.md` (FR-3.5, AC-3.3).
//
// "Fill in from your CV or portfolio" (FR-3.1) reads a Word file in the browser,
// or a web page through Firecrawl (FRD D28), asks before anything leaves and names
// who gets it (FR-3.7, AC-3.7), and adds what the draft found to the form. Nothing
// is saved until "Save profile" (FR-3.2): only the call's cost is kept, toward the
// monthly cap. A PDF (a CV or a LinkedIn export) is not read yet.

import { Check, Download, FileText, FileUp, Globe, Info, Plus, Send, TriangleAlert, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import {
  badProofLinks,
  cleanProfile,
  emptyProfile,
  looksLikeProfileMd,
  missingFields,
  readProfileMd,
  REMOTE_PREFERENCES,
  writeProfileMd,
  type Profile as ProfileData,
} from '@/core/profile';
import type { DocumentText } from '@/core/docx';
import type { PageDocument } from '@/core/page-text';
import { DRAFT_FIELDS, hasText, type ProfileDraft } from '@/core/profile-draft';
import { PROVIDERS } from '@/core/providers';
import { ChipField, FieldLabel, INPUT, TextField } from '@/components/fields';
import { Banner, Button, Card, cx, IconButton, StatusPill } from '@/components/ui';
import { mergeDraft, readCvFile } from '../cv-file';
import { useKeptFocus } from '../kept-focus';
import { creditsLine, portfolioAddress, readNote } from '../portfolio';
import { followed, sameProfile } from '../profile-follow';
import { isAnswer } from '../question';
import { downloadText } from '../download';
import { useOnline } from '../online';
import { Link, setLeaveGuard } from '../router';
import { focusAndShow, SAID_ROOM } from '../said';
import { useApp } from '../state';
import { strings } from '../strings';
import { askLeave } from '../confirm';

const t = strings.profile;
const f = t.fields;

/** A profile.md is a few kilobytes. Anything this big is something else. */
const MAX_FILE_BYTES = 1_000_000;

function Group({ id, title, caption, children }: { id: string; title: string; caption: string; children: ReactNode }) {
  return (
    <Card aria-labelledby={id} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="type-card-title">
          {title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-small">{caption}</p>
      </div>
      {children}
    </Card>
  );
}

function RemoteChoice({ value, onChange }: { value: ProfileData['remote']; onChange: (value: ProfileData['remote']) => void }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 type-body-strong">{f.remote.label}</legend>
      <div className="flex flex-wrap gap-2">
        {REMOTE_PREFERENCES.map((option) => (
          <label
            key={option}
            className={cx(
              'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-pill px-4 type-button transition-colors duration-150 ease-out-quint',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
              value === option ? 'bg-inverse text-inverse-foreground' : 'text-ink-2 hover:bg-card-nested hover:text-foreground',
            )}
          >
            <input
              type="radio"
              name="remote"
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {value === option && <Check size={16} strokeWidth={1.75} aria-hidden />}
            {f.remote.options[option]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ProofLinks({
  links,
  showErrors,
  onChange,
}: {
  links: ProfileData['proofLinks'];
  showErrors: boolean;
  onChange: (links: ProfileData['proofLinks']) => void;
}) {
  const p = f.proofLinks;
  const bad = new Set(badProofLinks({ ...emptyProfile(), proofLinks: links }));
  const addButton = useRef<HTMLButtonElement>(null);
  const [focusRow, setFocusRow] = useState<number | null>(null);
  const list = useRef<HTMLOListElement>(null);

  // After adding a row, move focus into it. After removing one, back to the add button.
  useEffect(() => {
    if (focusRow === null) return;
    if (focusRow < 0) addButton.current?.focus();
    else list.current?.querySelectorAll<HTMLInputElement>('input[type="url"]')[focusRow]?.focus();
    setFocusRow(null);
  }, [focusRow]);

  const change = (index: number, part: 'url' | 'line', text: string) =>
    onChange(links.map((link, at) => (at === index ? { ...link, [part]: text } : link)));

  return (
    <div className="flex flex-col gap-2">
      <FieldLabel id="proof-label">{p.label}</FieldLabel>
      <p className="max-w-[68ch] text-ink-2 type-small">{p.help}</p>
      {links.length > 0 && (
        <ol ref={list} aria-labelledby="proof-label" className="flex flex-col gap-2">
          {links.map((link, index) => {
            const error = showErrors && bad.has(index);
            const number = index + 1;
            return (
              // Rows have no stable id, and their order is the order the user typed them.
              <li key={index} className="flex flex-col gap-2 rounded-tile bg-background p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-2 type-small">{p.item(number)}</span>
                  <IconButton
                    icon={X}
                    label={p.remove(number)}
                    data-one-of={links.length}
                    onClick={() => {
                      onChange(links.filter((_, at) => at !== index));
                      setFocusRow(-1);
                    }}
                  />
                </div>
                <TextField
                  label={p.url}
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  spellCheck={false}
                  placeholder="https://"
                  value={link.url}
                  error={error ? p.bad : undefined}
                  onChange={(text) => change(index, 'url', text)}
                />
                <TextField label={p.line} value={link.line} onChange={(text) => change(index, 'line', text)} />
              </li>
            );
          })}
        </ol>
      )}
      <div>
        <Button
          ref={addButton}
          icon={Plus}
          onClick={() => {
            onChange([...links, { url: '', line: '' }]);
            setFocusRow(links.length);
          }}
        >
          {p.add}
        </Button>
      </div>
    </div>
  );
}

function Facts({ facts, onChange }: { facts: string[]; onChange: (facts: string[]) => void }) {
  const b = f.background;
  const list = useRef<HTMLOListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [focusRow, setFocusRow] = useState<number | null>(null);

  useEffect(() => {
    if (focusRow === null) return;
    if (focusRow < 0) addButton.current?.focus();
    else list.current?.querySelectorAll<HTMLInputElement>('input')[focusRow]?.focus();
    setFocusRow(null);
  }, [focusRow]);

  return (
    <div className="flex flex-col gap-2">
      <FieldLabel id="facts-label">{b.label}</FieldLabel>
      <p className="max-w-[68ch] text-ink-2 type-small">{b.help}</p>
      {facts.length > 0 && (
        <ol ref={list} aria-labelledby="facts-label" className="flex flex-col gap-2">
          {facts.map((fact, index) => (
            <li key={index} className="flex items-center gap-2">
              <input
                aria-label={b.item(index + 1)}
                value={fact}
                onChange={(event) => onChange(facts.map((value, at) => (at === index ? event.target.value : value)))}
                className={INPUT}
              />
              <IconButton
                icon={X}
                label={b.remove(index + 1)}
                data-one-of={facts.length}
                onClick={() => {
                  onChange(facts.filter((_, at) => at !== index));
                  setFocusRow(-1);
                }}
              />
            </li>
          ))}
        </ol>
      )}
      <div>
        <Button
          ref={addButton}
          icon={Plus}
          onClick={() => {
            onChange([...facts, '']);
            setFocusRow(facts.length);
          }}
        >
          {b.add}
        </Button>
      </div>
    </div>
  );
}

type CvSource = { kind: 'file'; document: DocumentText; fileName: string } | { kind: 'page'; url: string };

type CvStep =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'ask'; source: CvSource }
  /** `label` says who is reading: Firecrawl the page, or the provider the text. */
  | { kind: 'working'; controller: AbortController; label: string };

type CvNote = { tone: 'info' | 'warning' | 'failure'; lines: string[] };

/**
 * Fill in from your CV or portfolio (FR-3.1). `fill` adds a draft to the form and
 * says what it added. `decline` is the user's no to sending, which points them
 * to the five questions (FR-3.7). A page is read by Firecrawl only after the ask
 * (FRD D28), and every ending says the credits the read used.
 */
function FromCv({ fill, decline }: { fill: (draft: ProfileDraft) => string[]; decline: () => void }) {
  const c = t.fromCv;
  const p = c.page;
  const { data, keyProviders, keyLock, readerKey, actions } = useApp();
  const online = useOnline();
  const [step, setStep] = useState<CvStep>({ kind: 'idle' });
  const [note, setNote] = useState<CvNote | null>(null);
  const [address, setAddress] = useState('');
  const [addressError, setAddressError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const question = useRef<HTMLDivElement>(null);
  /** When the question opened, on the clock an event's timeStamp uses. Infinity while none is open: no press answers it. */
  const askedAt = useRef(Infinity);
  const stopButton = useRef<HTMLButtonElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const pageButton = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  /** What the card says about the last file or page. */
  const said = useRef<HTMLDivElement>(null);
  const control = useRef<AbortController | null>(null);
  const lastStep = useRef<CvStep['kind']>('idle');
  const lastSource = useRef<CvSource['kind']>('file');

  const provider = data.settings.provider;
  // The provider a question names, and the one its Send goes to. When another tab removes the only key while the question
  // is open there is none to name, so it keeps the last one, and Send says the key is missing.
  const lastProvider = useRef(provider);
  if (provider) lastProvider.current = provider;
  const named = lastProvider.current;
  const name = named ? PROVIDERS[named].name : '';

  // A call still running when the screen goes away is stopped, and nothing is added.
  useEffect(() => () => control.current?.abort(), []);
  // Each step unmounts the button that started it, so focus moves to the next one a keyboard
  // user needs: the question itself when it opens, Stop while it works, then back to the button that started it.
  // Never the question's Send: a second press of the key that opened it would send before the question was read.
  // After No, `decline` has already moved focus to the five questions, so it stays there.
  useEffect(() => {
    const from = lastStep.current;
    lastStep.current = step.kind;
    if (step.kind === 'ask') question.current?.focus();
    else if (step.kind === 'working') stopButton.current?.focus();
    else if (step.kind === 'idle' && (from === 'working' || from === 'reading')) {
      // Either button is disabled while the keys are locked or the browser is offline.
      const back = lastSource.current === 'page' ? pageButton.current : chooseButton.current;
      // An answer takes seconds, and the form below can be filled in meanwhile: whoever types there by now keeps the focus.
      focusAndShow(back && !back.disabled ? back : title.current, said.current);
    }
  }, [step.kind]);
  // Each opening starts its own time, once the question is drawn. So does each provider it names: another tab can change
  // it while the question is open, and a press made for the one before is no answer for this one.
  useEffect(() => {
    askedAt.current = step.kind === 'ask' ? performance.now() : Infinity;
  }, [step.kind, named]);

  const hasKey = provider !== null && keyProviders.includes(provider);
  const blocked = !hasKey ? c.noKey : keyLock === 'locked' || keyLock === 'damaged' ? c.locked : !online ? c.offline : null;
  // The page part says on its own when only the Firecrawl key is missing.
  const pageBlocked = blocked !== null || !readerKey;

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    lastSource.current = 'file';
    setNote(null);
    setStep({ kind: 'reading' });
    const read = await readCvFile(file);
    if (read.kind !== 'ok') {
      setStep({ kind: 'idle' });
      const text = read.kind === 'too-big' ? c.tooBig : read.kind === 'pdf' ? c.pdfLater : c.notWord;
      return setNote({ tone: 'failure', lines: [text] });
    }
    // An image-only file is caught here, before anything is sent (AC-3.1).
    if (!hasText(read.document)) {
      setStep({ kind: 'idle' });
      return setNote({ tone: 'failure', lines: [c.noText] });
    }
    setStep({ kind: 'ask', source: { kind: 'file', document: read.document, fileName: file.name } });
  };

  /** Runs an answer to the question, unless the press came too soon to be one (question.ts). */
  const answer = (event: { timeStamp: number }, act: () => void) => {
    if (isAnswer(askedAt.current, event.timeStamp)) act();
  };

  const askForPage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pageBlocked) return;
    const checked = portfolioAddress(address);
    if (checked.kind !== 'ok') {
      // Refused here: no request is made.
      return setAddressError(checked.kind === 'linkedin' ? p.linkedIn : checked.kind === 'pdf' ? p.pdf : p.notWeb);
    }
    lastSource.current = 'page';
    setAddressError(null);
    setNote(null);
    setStep({ kind: 'ask', source: { kind: 'page', url: checked.url } });
  };

  /** Drafts from a document's text and says what was added. `credits` are what the page read used, said on every ending. */
  const draft = async (document: DocumentText | PageDocument, controller: AbortController, from: 'file' | 'page', credits: number) => {
    const words = from === 'page' ? p : c;
    const used = creditsLine(credits);
    setStep({ kind: 'working', controller, label: from === 'page' ? p.working(name) : c.working(name) });
    const outcome = await actions.draftProfile(document, controller.signal, named);
    control.current = null;
    setStep({ kind: 'idle' });
    if (outcome.kind === 'cancelled') return setNote({ tone: 'info', lines: [c.stopped, ...used] });
    if (outcome.kind === 'no-key') return setNote({ tone: 'failure', lines: [c.noKey, ...used] });
    if (outcome.kind === 'locked') return setNote({ tone: 'failure', lines: [c.locked, ...used] });
    if (outcome.kind === 'no-text') return setNote({ tone: 'failure', lines: [from === 'page' ? p.noText : c.noText, ...used] });
    if (outcome.kind === 'failed') {
      const problem = from === 'page' && outcome.problem === 'unknown' ? p.draftUnknown(name) : c.problems[outcome.problem](name);
      return setNote({ tone: 'failure', lines: [problem, ...used] });
    }
    const { draft: drafted } = outcome;
    const leftOut = DRAFT_FIELDS.reduce((total, field) => total + (drafted.leftOut[field] ?? 0), 0);
    const added = fill(drafted);
    // Peach, check first: each value is printed in the document, which is all the code could check.
    setNote({
      tone: added.length > 0 ? 'warning' : 'info',
      lines: [
        added.length > 0 ? words.added(added) : words.nothingNew,
        ...(leftOut > 0 ? [words.leftOut(leftOut)] : []),
        ...(drafted.truncated ? [words.truncated] : []),
        words.wishes,
        ...used,
      ],
    });
  };

  const send = async (source: CvSource) => {
    const controller = new AbortController();
    control.current = controller;
    if (source.kind === 'file') return draft(source.document, controller, 'file', 0);

    setStep({ kind: 'working', controller, label: p.reading });
    const read = await actions.readPortfolio(source.url, controller.signal, named);
    if (read.kind !== 'ok') {
      control.current = null;
      setStep({ kind: 'idle' });
      return setNote(readNote(read));
    }
    // Too little text: nothing goes to the provider (AC-3.1).
    if (!hasText(read.document)) {
      control.current = null;
      setStep({ kind: 'idle' });
      return setNote({ tone: 'failure', lines: [p.noText, ...creditsLine(read.credits)] });
    }
    // Stopped as the read came back: nothing goes to the provider either.
    if (controller.signal.aborted) {
      control.current = null;
      setStep({ kind: 'idle' });
      return setNote({ tone: 'info', lines: [c.stopped, ...creditsLine(read.credits)] });
    }
    return draft(read.document, controller, 'page', read.credits);
  };

  return (
    <Card aria-labelledby="cv-title" className="flex flex-col gap-3">
      <h2 ref={title} id="cv-title" tabIndex={-1} className="type-card-title">
        {c.title}
      </h2>
      <p className="max-w-[68ch] type-body">{c.body}</p>
      <p className="max-w-[68ch] text-ink-2 type-small">{c.pdfLater}</p>

      {step.kind === 'ask' ? (
        <div
          ref={question}
          tabIndex={-1}
          role="group"
          aria-labelledby="cv-ask-title"
          aria-describedby="cv-ask-body"
          className="flex flex-col gap-3 rounded-tile bg-background p-4"
        >
          {/* Heard again when another tab changes the provider it names. */}
          <h3 id="cv-ask-title" aria-live="polite" className="type-body-strong">
            {step.source.kind === 'page' ? p.askTitle(name) : c.askTitle(name)}
          </h3>
          <p id="cv-ask-body" className="max-w-[68ch] break-words type-body">
            {step.source.kind === 'page' ? p.askBody(step.source.url, name) : c.askBody(step.source.fileName, name)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button icon={Send} onClick={(event) => answer(event, () => void send(step.source))}>
              {step.source.kind === 'page' ? p.send(name) : c.send(name)}
            </Button>
            <Button
              variant="quiet"
              onClick={(event) =>
                answer(event, () => {
                  setStep({ kind: 'idle' });
                  setNote({ tone: 'info', lines: [c.declined] });
                  decline();
                })
              }
            >
              {c.decline}
            </Button>
          </div>
        </div>
      ) : step.kind === 'working' ? (
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill dot pulsing>
            {step.label}
          </StatusPill>
          <Button ref={stopButton} onClick={() => step.controller.abort()}>
            {c.stop}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Button ref={chooseButton} icon={FileText} disabled={blocked !== null || step.kind === 'reading'} onClick={() => fileInput.current?.click()}>
              {step.kind === 'reading' ? c.reading : c.choose}
            </Button>
            {blocked && <p className="min-w-0 flex-1 basis-56 text-ink-2 type-small">{blocked}</p>}
            {!hasKey && (
              <Link
                to="settings"
                className="inline-flex min-h-10 items-center rounded-pill bg-card-nested px-5 no-underline type-button hover:brightness-95"
              >
                {c.addKey}
              </Link>
            )}
            {/* The button above opens this. It stays hidden, and its label keeps form tools happy. */}
            <label className="hidden">
              {c.choose}
              <input
                ref={fileInput}
                type="file"
                name="cv"
                accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                tabIndex={-1}
                onChange={(event) => void pick(event)}
              />
            </label>
          </div>

          <p className="max-w-[68ch] type-body">{p.body}</p>
          <form noValidate onSubmit={askForPage} className="flex flex-wrap items-start gap-3">
            <TextField
              label={p.label}
              help={p.help}
              error={addressError ?? undefined}
              value={address}
              onChange={(value) => {
                setAddress(value);
                setAddressError(null);
              }}
              type="url"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              disabled={pageBlocked}
              className="min-w-0 flex-1 basis-64"
            />
            {/* Lined up with the input: the label above it is one line of small text. */}
            <Button ref={pageButton} type="submit" icon={Globe} disabled={pageBlocked || step.kind === 'reading'} className="sm:mt-7">
              {p.read}
            </Button>
          </form>
          {blocked === null && !readerKey && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 basis-56 text-ink-2 type-small">{p.needsReader}</p>
              <Link
                to="settings"
                className="inline-flex min-h-10 items-center rounded-pill bg-card-nested px-5 no-underline type-button hover:brightness-95"
              >
                {p.addReaderKey}
              </Link>
            </div>
          )}
        </>
      )}

      <div ref={said} role="status" className={cx(SAID_ROOM, 'empty:hidden')}>
        {note && (
          <Banner tone={note.tone} icon={note.tone === 'failure' ? X : note.tone === 'warning' ? TriangleAlert : Info}>
            {note.lines.join(' ')}
          </Banner>
        )}
      </div>
    </Card>
  );
}

export function Profile() {
  const { data, savingOff, actions } = useApp();
  const saved = data.profile ?? emptyProfile();
  const [draft, setDraft] = useState<ProfileData>(saved);
  const [showErrors, setShowErrors] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'info' | 'failure' } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // The form as it is now, for a draft that lands after an await.
  const current = useRef(draft);
  current.current = draft;
  const basics = useRef<HTMLDivElement>(null);
  // The profile as saved now, for a save that ends after an await.
  const stored = useRef(saved);
  stored.current = saved;

  // Until a save has landed, the form still holds unsaved changes: another tab's profile must not replace them.
  const [saving, setSaving] = useState(false);
  // The saved profile the form was last drawn beside. When it changes, the form takes the new one if it held the old one.
  const [seen, setSeen] = useState(data.profile);
  if (data.profile !== seen) {
    setSeen(data.profile);
    const next = followed(draft, seen ?? emptyProfile(), saved, saving);
    if (next) {
      setDraft(next);
      setShowErrors(false);
      setMessage(null);
    }
  }
  const dirty = saving || !sameProfile(draft, saved);
  // Save is off once nothing is left to save: the line beside it, which says so, takes the focus.
  const saveLine = useRef<HTMLParagraphElement>(null);
  const kept = useKeptFocus({ standIn: () => saveLine.current, busy: saving });
  const missing = missingFields(cleanProfile(draft));
  const set = <K extends keyof ProfileData>(key: K) => (value: ProfileData[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setMessage(null);
  };

  // Ask before leaving with unsaved changes (AC-3.2): inside the app, and when the tab closes.
  useEffect(() => {
    if (!dirty) return;
    const stopGuard = setLeaveGuard((origin) => askLeave(t.leave, origin), 'profile');
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      stopGuard();
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty]);

  const save = async () => {
    if (saving) return;
    if (badProofLinks(draft).length > 0) {
      setShowErrors(true);
      setMessage({ text: t.fixFirst, tone: 'failure' });
      return;
    }
    const clean = cleanProfile(draft);
    setSaving(true);
    setMessage(null);
    const kept = await actions.saveProfile(clean);
    setSaving(false);
    if (!kept) {
      // Another tab saved another profile: Save again would replace it, so the user is told that, not just to try again.
      const theirs = !sameProfile(stored.current, saved);
      return setMessage({ text: theirs ? strings.errors.draftKept : t.notSaved, tone: 'failure' });
    }
    setShowErrors(false);
    // What was typed while the save ran is newer than what it saved, and still to be saved.
    if (current.current !== draft) return;
    setDraft(clean);
    setMessage({ text: savingOff ? t.savedForNow : t.saved, tone: 'info' });
  };

  const open = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return setMessage({ text: t.file.tooBig, tone: 'failure' });
    let text: string;
    try {
      text = await file.text();
    } catch {
      return setMessage({ text: t.file.unreadable, tone: 'failure' });
    }
    if (!looksLikeProfileMd(text)) return setMessage({ text: t.file.notProfile, tone: 'failure' });
    setDraft(readProfileMd(text));
    setShowErrors(true);
    setMessage({ text: t.file.opened, tone: 'info' });
  };

  return (
    <div className="flex max-w-[760px] flex-col gap-gutter">
      <header className="px-2 pt-2">
        <h1 className="type-title">{t.title}</h1>
        <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{t.intro}</p>
      </header>

      {missing.length > 0 && (
        <Banner tone="warning" icon={TriangleAlert}>
          {t.missing(missing)}
        </Banner>
      )}

      <FromCv
        fill={(drafted) => {
          const { profile, added } = mergeDraft(current.current, drafted);
          setDraft(profile);
          setShowErrors(true);
          setMessage(null);
          return DRAFT_FIELDS.flatMap((field) => {
            const count = added[field];
            return count ? [t.fromCv.parts[field](count)] : [];
          });
        }}
        decline={() => basics.current?.querySelector<HTMLInputElement>('input')?.focus()}
      />

      <div ref={basics} className="contents">
        <Group id="group-basics" title={t.groups.basics.title} caption={t.groups.basics.caption}>
          <ChipField
            label={f.roles.label}
            help={f.roles.help}
            required
            values={draft.roles}
            onChange={set('roles')}
            examples={f.roles.examples}
          />
          <ChipField
            label={f.skills.label}
            help={f.skills.help}
            required
            values={draft.skills}
            onChange={set('skills')}
            examples={f.skills.examples}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              label={f.location.label}
              help={f.location.help}
              placeholder={f.location.placeholder}
              required
              autoComplete="address-level2"
              value={draft.location}
              onChange={set('location')}
            />
            <TextField
              label={f.timeZone.label}
              help={f.timeZone.help}
              placeholder={f.timeZone.placeholder}
              value={draft.timeZone}
              onChange={set('timeZone')}
            />
          </div>
          <RemoteChoice value={draft.remote} onChange={set('remote')} />
          <TextField
            label={f.floor.label}
            help={f.floor.help}
            placeholder={f.floor.placeholder}
            required
            value={draft.floor}
            onChange={set('floor')}
          />
          <ProofLinks links={draft.proofLinks} showErrors={showErrors} onChange={set('proofLinks')} />
        </Group>
      </div>

      <Group id="group-prefer" title={t.groups.prefer.title} caption={t.groups.prefer.caption}>
        <ChipField
          label={f.domains.label}
          help={f.domains.help}
          values={draft.domains}
          onChange={set('domains')}
          examples={f.domains.examples}
        />
        <ChipField
          label={f.stages.label}
          help={f.stages.help}
          values={draft.stages}
          onChange={set('stages')}
          examples={f.stages.examples}
        />
        <TextField
          label={f.teamSize.label}
          help={f.teamSize.help}
          placeholder={f.teamSize.placeholder}
          value={draft.teamSize}
          onChange={set('teamSize')}
        />
      </Group>

      <Group id="group-skip" title={t.groups.skip.title} caption={t.groups.skip.caption}>
        <ChipField
          label={f.skipCompanies.label}
          help={f.skipCompanies.help}
          values={draft.skipCompanies}
          onChange={set('skipCompanies')}
          examples={f.skipCompanies.examples}
        />
        <ChipField
          label={f.skipRoles.label}
          help={f.skipRoles.help}
          values={draft.skipRoles}
          onChange={set('skipRoles')}
          examples={f.skipRoles.examples}
        />
      </Group>

      <Group id="group-moving" title={t.groups.moving.title} caption={t.groups.moving.caption}>
        <TextField label={f.relocation.label} help={f.relocation.help} value={draft.relocation} onChange={set('relocation')} />
        <TextField label={f.visa.label} help={f.visa.help} value={draft.visa} onChange={set('visa')} />
      </Group>

      <Group id="group-background" title={t.groups.background.title} caption={t.groups.background.caption}>
        <Facts facts={draft.background} onChange={set('background')} />
      </Group>

      <Card aria-labelledby="file-title" className="flex flex-col gap-3">
        <h2 id="file-title" className="type-card-title">
          {t.file.title}
        </h2>
        <p className="max-w-[68ch] type-body">{t.file.body}</p>
        <div className="flex flex-wrap gap-2">
          <Button icon={Download} onClick={() => downloadText('profile.md', writeProfileMd(cleanProfile(draft)), 'text/markdown')}>
            {t.file.download}
          </Button>
          <Button icon={FileUp} onClick={() => fileInput.current?.click()}>
            {t.file.open}
          </Button>
          {/* The button above opens this. It stays hidden, and its label keeps form tools happy. */}
          <label className="hidden">
            {t.file.open}
            <input
              ref={fileInput}
              type="file"
              name="profile-md"
              accept=".md,text/markdown,text/plain"
              tabIndex={-1}
              onChange={(event) => void open(event)}
            />
          </label>
        </div>
      </Card>

      {/* The save bar stays in view while the form scrolls. */}
      <div className="sticky bottom-[calc(64px+var(--gutter))] z-10 lg:bottom-gutter">
        <div className="on-float flex items-center justify-between gap-3 rounded-pill py-2 pr-2 pl-5" {...kept}>
          <p ref={saveLine} role="status" tabIndex={-1} className="flex min-w-0 flex-1 items-center gap-2 type-body outline-none">
            {/* A failed save is marked with the cross, never with coloured text. */}
            {message?.tone === 'failure' && <X size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />}
            {message?.text ?? (dirty ? t.unsaved : savingOff ? t.allSavedForNow : t.allSaved)}
          </p>
          <Button variant="primary" onClick={() => void save()} disabled={!dirty && data.profile !== null} className="shrink-0">
            {t.save}
          </Button>
        </div>
      </div>
    </div>
  );
}
