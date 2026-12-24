// The lead card (FR-6.2): company, freshness, facts, signals, fit, people and
// contacts with their labels, hooks and sources. A field that is not known
// says so. It is never left blank.

import { Banknote, Briefcase, Check, Clock, Copy, Info, Mail, MapPin, ThumbsUp } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { personEntry } from '@/core/block';
import { emailedCount, NOTES_MAX, type Contact, type Lead, type Person, type Signal } from '@/core/lead';
import { nextStepFor } from '@/core/lifecycle';
import { PROVIDERS } from '@/core/providers';
import { newGroupOf, type TodayReason } from '@/core/ranking';
import { ageText, freshness, roleText, roundAgeText, shortDate, whyLine } from '@/app/format';
import { nameIsCompany, reportsStillNaming, type ShownReport } from '@/app/erase';
import { focusFell, focusLeft } from '@/app/focus';
import type { LinkedFolder } from '@/app/folder';
import { linkedFolder } from '@/app/linked-folder';
import { isAnswer } from '@/app/question';
import { isScrubbed } from '@/app/retention';
import { focusAndShow } from '@/app/said';
import type { PersonToFind } from '@/core/person-in-files';
import { askConfirm } from '@/app/confirm';
import { deleteStays } from '@/app/delete-dialog';
import { useApp } from '@/app/state';
import { strings } from '@/app/strings';
import { useNotes } from '@/app/use-notes';
import { ContactLabelPill, LeadTile, TierChip } from './lead-parts';
import { Banner, Button, Card, cx, IconButton, Reason, StatPill, Tag, UnverifiedTag } from './ui';
import { Checkbox } from './Checkbox';
import type { ClearOffer } from './ClearOffer';

const t = strings.lead;
const NO_REPORTS: ShownReport[] = [];

/** Signals that mean "we could not confirm this", shown with the hollow circle and no tint. */
const UNVERIFIED: readonly Signal[] = ['pay-unknown', 'visa-unknown', 'guess-only'];

function ExternalLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={className}>
      {children}
    </a>
  );
}

function host(url: string): string {
  return URL.canParse(url) ? new URL(url).host.replace(/^www\./, '') : url;
}

function EmailRow({ contact, person }: { contact: Contact; person: Person }) {
  const [copied, setCopied] = useState(false);
  const [explained, setExplained] = useState(false);
  const explainId = useId();
  const label = contact.label ?? 'guess';

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    navigator.clipboard.writeText(contact.value).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-all type-data">{contact.value}</span>
        <ContactLabelPill label={label} />
        <span className="ml-auto flex items-center gap-2">
          <IconButton icon={copied ? Check : Copy} label={copied ? t.copied : t.copy(contact.value)} onClick={copy} />
          {/* The link holds only the address: no subject and no body (AC-6.5). */}
          <a
            href={`mailto:${contact.value}`}
            aria-label={t.openMail(person.name)}
            title={t.openMail(person.name)}
            className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-card-nested transition-transform duration-150 hover:brightness-95 active:scale-95"
          >
            <Mail size={18} strokeWidth={1.75} aria-hidden />
          </a>
        </span>
        <span role="status" className="sr-only">
          {copied ? t.copied : ''}
        </span>
      </div>

      <p className="flex flex-wrap items-center gap-x-2 text-ink-2 type-small">
        {label === 'published' && contact.evidence && (
          <ExternalLink href={contact.evidence}>{t.foundOn}</ExternalLink>
        )}
        {label === 'pattern' && contact.evidence && <span>{t.patternFrom(contact.evidence)}</span>}
        {label !== 'published' && (
          <>
            <span className="text-foreground">{t.verify}</span>
            <button
              type="button"
              aria-expanded={explained}
              aria-controls={explainId}
              onClick={() => setExplained((open) => !open)}
              className="inline-flex min-h-6 min-w-6 cursor-pointer items-center underline underline-offset-2"
            >
              {t.verifyWhy}
            </button>
          </>
        )}
      </p>
      {label !== 'published' && (
        <p id={explainId} hidden={!explained} className="max-w-[68ch] rounded-tile bg-card p-3 type-body">
          {t.verifyExplain[label]}
        </p>
      )}
    </div>
  );
}

/** What the post asked for, shown second: the method says to email even then (FR-5.6). */
function AskedRow({ contact }: { contact: Contact }) {
  if (contact.method === 'email') return null;
  return (
    <p className="text-ink-2 type-small">
      {t.asked}:{' '}
      {contact.method === 'dm' ? (
        <span className="text-foreground">
          {t.askedMethods.dm} {contact.value}
        </span>
      ) : (
        <ExternalLink href={contact.value} className="text-foreground">
          {t.askedMethods[contact.method]}
        </ExternalLink>
      )}
    </p>
  );
}

function PersonBlock({
  lead,
  person,
  index,
  onHold,
  onDeleted,
}: {
  lead: Lead;
  person: Person;
  index: number;
  /** The focus came to the block or to its delete question, or left them. */
  onHold: (held: boolean) => void;
  /**
   * Called after a delete or a "Don't contact", with what to tell screen readers.
   * `failed`: nothing was deleted, and the message says why. `offer`: a folder is linked, so its copies can be
   * cleared. `left`: what to say about reports still mentioning them and longer addresses left as they are.
   * `done`: how many saved reports were deleted too, when the user ticked that.
   */
  onDeleted: (message: string, failed?: boolean, offer?: ClearOffer, left?: string, done?: string) => void;
}) {
  const { actions, data, today } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  // When the delete dialog was opened: a press too soon after that answers nothing (question.ts).
  const openedAt = useRef(Infinity);
  const answer = (event: { timeStamp: number }, act: () => void) => {
    if (isAnswer(openedAt.current, event.timeStamp)) act();
  };
  const titleId = useId();
  const d = t.deleteDialog;
  const emails = person.contacts.filter((contact) => contact.method === 'email');
  const others = person.contacts.filter((contact) => contact.method !== 'email');
  const emailedOn = person.emailedOn[0];
  const step = lead.status === 'emailed' ? nextStepFor(person, data.settings.cadence) : null;
  const followupDue = step?.kind === 'followup' && step.dueOn <= today ? step : null;
  const blockThem = personEntry(person.name, lead, today);
  // Each of the row's buttons is replaced by the row's new state, so focus goes there and isn't dropped to the page.
  const emailedLine = useRef<HTMLSpanElement>(null);
  const lastFollowup = useRef<HTMLSpanElement>(null);
  const markButton = useRef<HTMLButtonElement>(null);
  const markThen = (origin: HTMLElement, change: () => void, next: React.RefObject<HTMLElement | null>) => {
    // Committed at once, so the new state is drawn before it takes focus. When nothing changed, the button is still
    // there and keeps focus. When the change took the card off Today's list, the element is gone too and Today has
    // already moved focus (app/card-leave.ts).
    flushSync(change);
    if (!origin.isConnected) next.current?.focus();
  };
  // The linked folder, looked up when the dialog opens: its daily copies still hold the person (FRD D24).
  const [folder, setFolder] = useState<LinkedFolder | null>(null);
  // The same lookup, for `remove`: Delete can be pressed before it answers.
  const lookup = useRef<Promise<LinkedFolder | null> | null>(null);
  const [asking, setAsking] = useState(false);
  // The saved reports the delete would leave still mentioning them (FRD D24), from the data as it is now: another tab can
  // add or delete one while the question is open. A delete is sent the list as last drawn, never one the user didn't see.
  const naming = useMemo(() => (asking ? reportsStillNaming(data, lead.key, index, person.name) : NO_REPORTS), [asking, data, lead.key, index, person.name]);
  const [dropNaming, setDropNaming] = useState(false);
  // Each opening starts its own time, and so does each list: with another one it is another question, so its tick comes
  // off and a press made for the list before answers nothing.
  const listed = naming.map((report) => `${report.at}|${report.reportName}|${report.text}`).join('\n');
  useLayoutEffect(() => {
    openedAt.current = asking ? performance.now() : Infinity;
    setDropNaming(false);
  }, [asking, listed]);
  const remove = async (block: boolean) => {
    // This opening's own lookup: the dialog can be opened again while the delete runs.
    const looking = lookup.current;
    dialog.current?.close();
    // Taken before the delete: once it is done, nothing in the app holds the name or the addresses.
    const find: PersonToFind = {
      name: person.name,
      addresses: person.contacts.filter((contact) => contact.method === 'email').map((contact) => contact.value.trim()).filter(Boolean),
      byName: !nameIsCompany(person.name, lead),
    };
    const ticked = dropNaming && naming.length > 0;
    const result = await actions.deletePerson(lead.key, index, person.name, block ? blockThem : null, ticked ? naming : []);
    const { outcome, longerLeft, reportsDeleted, reportsStill } = result;
    // What happened, not what was asked: a report kept by the check, or not on the list, is named.
    const still = ticked && reportsStill.length > 0 ? t.reportsStill(reportsStill.length, reportsStill.map((report) => `${shortDate(report.date)} (${report.reportName})`).join(', ')) : '';
    const left = [still, longerLeft > 0 ? t.longerLeft(longerLeft) : ''].filter(Boolean).join(' ') || undefined;
    const done = reportsDeleted > 0 ? t.reportsDeleted(reportsDeleted) : undefined;
    // Waited for after the delete, so a slow lookup never holds the delete back. A failed one is tried once more: this
    // offer is the only one the user gets.
    const linked = outcome === 'deleted' ? await (looking ?? linkedFolder()).catch(() => linkedFolder()).catch(() => null) : null;
    if (outcome === 'deleted') onDeleted(block ? t.deletedAndBlocked(person.name) : t.deleted(person.name), false, linked ? { person: find, folder: linked } : undefined, left, done);
    // Another tab saved first, or storage failed: nothing was deleted, and the user is told so in those words.
    else if (outcome === 'not-saved') onDeleted(t.notDeleted(person.name), true);
  };

  return (
    // A block that holds its own controls takes the ground colour, so the buttons in it can still be seen.
    <li
      onFocus={() => onHold(true)}
      onBlur={(event) => focusLeft(event.target, document.activeElement) && onHold(false)}
      className="flex flex-col gap-2.5 rounded-tile bg-background p-3.5"
    >
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="type-body-strong">{person.name}</span>
        <span className="text-ink-2 type-small">{person.role}</span>
      </div>

      {emails.map((contact) => (
        <EmailRow key={contact.value} contact={contact} person={person} />
      ))}
      {others.map((contact) => (
        <AskedRow key={`${contact.method}:${contact.value}`} contact={contact} />
      ))}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {emailedOn ? (
          <>
            <span ref={emailedLine} tabIndex={-1} className="inline-flex items-center gap-1.5 type-body-strong">
              <Check size={16} strokeWidth={1.75} aria-hidden />
              {t.emailedOn(shortDate(emailedOn))}
            </span>
            {person.followupsSent.map((date, sent) => (
              <span
                key={date + sent}
                ref={sent === person.followupsSent.length - 1 ? lastFollowup : undefined}
                tabIndex={sent === person.followupsSent.length - 1 ? -1 : undefined}
                className="text-ink-2 type-small"
              >
                {t.followupSentOn(sent + 1, shortDate(date))}
              </span>
            ))}
            {followupDue ? (
              <Button onClick={(event) => markThen(event.currentTarget, () => actions.markFollowupSent(lead.key, index), lastFollowup)}>
                {t.markFollowup(followupDue.number)}
              </Button>
            ) : (
              emailedOn === today &&
              person.followupsSent.length === 0 && (
                <Button variant="quiet" onClick={(event) => markThen(event.currentTarget, () => actions.unmarkEmailed(lead.key, index), markButton)}>
                  {t.undo}
                </Button>
              )
            )}
          </>
        ) : (
          <Button ref={markButton} onClick={(event) => markThen(event.currentTarget, () => actions.markEmailed(lead.key, index), emailedLine)}>
            {t.markEmailed}
          </Button>
        )}
        {/* FR-5.7: block this person at this company. It asks first, and can be undone under Data. */}
        {blockThem && (
          <Button
            variant="quiet"
            aria-label={t.dontContactFor(person.name)}
            onClick={(event) => {
              // It can be undone under Data, so this ask is not a destructive one.
              const words = strings.confirm.dontContact;
              void askConfirm({ title: words.title, body: t.dontContactConfirm(person.name, lead.company), confirm: words.verb, origin: event.currentTarget }).then((yes) => {
                if (!yes) return;
                // Committed at once, as a delete is, so the sentence below comes after the screen has decided whether
                // this card stays: Today says it when the card left its list (app/card-leave.ts).
                flushSync(() => actions.block([blockThem]));
                // Their block is gone with this button: the card says so and gives focus to the people section.
                onDeleted(t.blockedPerson(person.name));
              });
            }}
            className="ml-auto text-ink-2"
          >
            {t.dontContact}
          </Button>
        )}
        {/* FR-9.5: delete this person's name and contacts everywhere, and keep the lead. */}
        <Button
          variant="quiet"
          aria-label={t.deletePersonFor(person.name)}
          onClick={() => {
            setAsking(true);
            dialog.current?.showModal();
            // The safe choice gets focus, not the first button (Delete).
            cancel.current?.focus();
            const looking = linkedFolder();
            lookup.current = looking;
            looking.then(
              (found) => {
                setFolder(found);
                // The offer's code, fetched early: it is wanted right after the delete. A failure here is met there.
                if (found) import('./ClearCopies').catch(() => {});
              },
              () => setFolder(null),
            );
          }}
          className={cx('text-ink-2', !blockThem && 'ml-auto')}
        >
          {t.deletePerson}
        </Button>
      </div>

      {/* In the page's body, not in the card: Today can give the card another place in its list, and a browser no longer
          shows a dialog as modal once its element was moved. */}
      {createPortal(
        <dialog
          ref={dialog}
          aria-labelledby={titleId}
          onClose={() => setAsking(false)}
          className="on-float m-auto w-[min(480px,calc(100vw-2*var(--gutter)))] rounded-card p-5"
        >
          <div className="flex flex-col gap-4">
            <h2 id={titleId} className="type-card-title">
              {d.title(person.name)}
            </h2>
            <p className="max-w-[68ch] type-body">{d.body(lead.company)}</p>
            <ul className="flex list-disc flex-col gap-1.5 pl-5">
              {deleteStays(data, Boolean(folder), lead).map((line) => (
                <li key={line} className="max-w-[68ch] text-ink-2 type-body">
                  {line}
                </li>
              ))}
            </ul>
            {/* Always present, so a list that changes while the question is open is read out. */}
            <div aria-live="polite" className="empty:hidden">
              {naming.length > 0 && (
                // A block that holds its own control takes the ground colour. Unticked unless the user ticks it.
                <div className="flex flex-col gap-2 rounded-tile bg-background p-3.5">
                  <p className="max-w-[68ch] type-body">{d.reportsIntro(person.name)}</p>
                  <ul className="flex flex-col gap-1">
                    {naming.map((report) => (
                      <li key={`${report.at}|${report.reportName}`} className="type-data">
                        {shortDate(report.date)} · {report.reportName}
                      </li>
                    ))}
                  </ul>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 type-body-strong">
                    <Checkbox
                      checked={dropNaming}
                      onChange={(event) => setDropNaming(event.target.checked)}
                      top
                    />
                    {d.reportsDelete}
                  </label>
                </div>
              )}
            </div>
            {/* Three choices don't fit on one line, so they stack. Focus starts on Cancel. */}
            <div className="flex flex-col gap-2">
              <Button variant="destructive" onClick={(event) => answer(event, () => void remove(false))} className="w-full justify-center">
                {d.deleteOnly}
              </Button>
              {blockThem && (
                <Button onClick={(event) => answer(event, () => void remove(true))} className="w-full justify-center">
                  {d.deleteAndBlock}
                </Button>
              )}
              <Button ref={cancel} onClick={() => dialog.current?.close()} className="w-full justify-center">
                {d.cancel}
              </Button>
            </div>
          </div>
        </dialog>,
        document.body,
      )}
    </li>
  );
}

function SectionLabel({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h4 className="text-ink-2 type-eyebrow">{children}</h4>
      {aside && <span className="text-ink-2 type-readout">{aside}</span>}
    </div>
  );
}

/**
 * The user's own notes on a lead (FR-6.7). Plain text in a text box, never
 * shown as HTML or Markdown. Saved when the box loses focus, or with Save.
 * They stay with the lead when a person is deleted or removed, travel in
 * backups, and never go into a hunt.
 */
function NotesBlock({ lead }: { lead: Lead }) {
  const { actions } = useApp();
  const id = useId();
  const key = lead.key;
  const box = useNotes(
    lead.notes,
    (notes, from) => actions.setNotes(key, notes, from),
    (notes, from) => actions.leaveNotes(key, notes, from),
  );

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-ink-2 type-small">
        {t.notesLabel}
      </label>
      <textarea
        ref={box.area}
        id={id}
        name="notes"
        rows={3}
        maxLength={NOTES_MAX}
        value={box.text}
        onChange={(event) => box.change(event.target.value)}
        onBlur={box.save}
        aria-describedby={`${id}-help`}
        className="min-h-24 w-full resize-y rounded-tile bg-card-nested px-4 py-3 text-foreground placeholder:text-ink-3 type-body"
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p id={`${id}-help`} className="max-w-[68ch] text-ink-2 type-small">
          {t.notesHelp} {t.notesLeft(NOTES_MAX - box.text.length)}
        </p>
        {box.dirty && <Button onClick={box.save}>{t.saveNotes}</Button>}
        <span role="status" className="text-ink-2 type-small">
          {box.saved && !box.dirty ? t.notesSaved : ''}
        </span>
      </div>
    </div>
  );
}

interface LeadCardProps {
  lead: Lead;
  /** Why the lead is in Today's list. Left out on the Board. */
  reason?: TodayReason;
  /** `div` when the card sits inside another surface, such as the side panel. */
  as?: 'article' | 'div';
  className?: string;
  /**
   * Told what the card shows after a delete or a block, once the change is committed: its sentence and its notes. A
   * screen whose list the card has left shows them instead (app/card-leave.ts).
   */
  onOutcome?: (outcome: CardOutcome) => void;
  /** A delete with a folder linked: the screen holds the offer to clear its copies (useClearOffer). */
  onOffer: (offer: ClearOffer) => void;
}

/** What a card shows after a delete or a block. Never sent for a failed delete, which leaves the card where it was. */
export interface CardOutcome {
  /** The sentence: who was deleted or blocked. */
  said: string;
  /** Check first: reports still mentioning them, longer addresses left as they are. */
  left?: string;
  /** Saved reports deleted too, when the user ticked that. */
  done?: string;
}

export function LeadCard({ lead, reason, as = 'article', className, onOutcome, onOffer }: LeadCardProps) {
  const { now, today } = useApp();
  const nowMs = now.getTime();
  const group = newGroupOf(lead);
  const fresh = freshness(lead, nowMs);
  const followupDue = reason?.kind === 'followup';
  // People retention removed (FR-9.7) aren't people to write to.
  const scrubbed = isScrubbed(lead);
  const total = scrubbed ? 0 : lead.people.length;
  const titleId = useId();
  const [deleted, setDeleted] = useState('');
  // Shown, not only read out: the person is still on screen, so the user must see why.
  const [notDeleted, setNotDeleted] = useState('');
  // Shown after a delete that left longer addresses holding theirs (FRD D24): check first.
  const [leftNote, setLeftNote] = useState('');
  // Shown after a delete that also deleted saved reports: the user ticked it, so it is said where it can be seen.
  const [doneNote, setDoneNote] = useState('');
  const people = useRef<HTMLDivElement>(null);
  const notes = useRef<HTMLDivElement>(null);
  // A person's block can go while it holds the focus, its delete question included: deleted or blocked here, or in
  // another tab. The focus then goes to the section the block was in, never to the page. A block the focus had left
  // before moves nothing: the user may have scrolled on.
  const focusedPerson = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (focusedPerson.current === null) return;
    const fell = focusFell(document.activeElement, document.body);
    const gone = !lead.people.some((person) => person.name === focusedPerson.current);
    // It can fall with the block still there: a change made elsewhere replaced the button that held it, with no blur.
    if (fell || gone) focusedPerson.current = null;
    if (fell && gone) people.current?.focus();
  }, [lead.people]);
  const readBy = lead.sources.find((source) => source.readBy)?.readBy;
  const previewRead = lead.sources.some((source) => source.readFrom === 'search-preview');

  return (
    <Card as={as} aria-labelledby={titleId} className={cx('flex flex-col gap-4', className)}>
      <header className="flex items-start gap-3.5">
        <LeadTile
          letter={lead.company.charAt(0).toUpperCase()}
          ageKnown={fresh.left !== null}
          tone={followupDue ? 'warn' : fresh.tone}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={titleId} tabIndex={-1} data-lead-title className="type-card-title">
              {lead.company}
            </h3>
            {lead.sample && <Tag>{t.sample}</Tag>}
          </div>
          <p className="max-w-[68ch] type-body">{lead.about || strings.unknown}</p>
          {reason && <p className="text-ink-2 type-small">{whyLine(reason, lead, today, nowMs)}</p>}
        </div>
        <TierChip tier={lead.tier} />
      </header>

      <div className="flex flex-wrap gap-2">
        {lead.postedAt === null ? (
          <UnverifiedTag>{t.age.unknown}</UnverifiedTag>
        ) : group === 'funding' ? (
          <StatPill icon={Clock} value={roundAgeText(lead, nowMs)} name={t.facts.announced} />
        ) : (
          <StatPill icon={Clock} value={ageText(lead, nowMs)} name={t.facts.posted} />
        )}
        {typeof lead.likes === 'number' && <StatPill icon={ThumbsUp} value={lead.likes} name={t.facts.likes} />}
        {lead.likes === 'unknown' && <UnverifiedTag>{t.facts.likesUnknown}</UnverifiedTag>}
        {lead.round && <StatPill icon={Banknote} value={lead.round} name={t.facts.round} />}
        <StatPill icon={Briefcase} value={roleText(lead)} name={t.facts.role} />
        <StatPill icon={MapPin} value={lead.location || strings.unknown} name={t.facts.location} />
      </div>
      {/* Facts an AI read for the app, which the app could not check itself (principle 2). */}
      {readBy && <p className="max-w-[68ch] text-ink-2 type-small">{t.readBy(PROVIDERS[readBy].name)}</p>}
      {/* Built from a search result's preview (FRD D26): never shown as checked against the post. */}
      {previewRead && <p className="max-w-[68ch] text-ink-2 type-small">{t.previewRead}</p>}

      {lead.signals.length > 0 && (
        <div className="flex flex-col gap-2">
          <SectionLabel>{t.signalsLabel}</SectionLabel>
          <ul className="flex flex-wrap gap-2">
            {lead.signals.map((signal) => (
              <li key={signal}>
                {UNVERIFIED.includes(signal) ? (
                  <UnverifiedTag>{t.signals[signal]}</UnverifiedTag>
                ) : (
                  <Tag>{t.signals[signal]}</Tag>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <SectionLabel>{t.fitLabel}</SectionLabel>
        <p className="max-w-[68ch] type-body">{lead.fit || strings.unknown}</p>
      </div>

      <div ref={people} tabIndex={-1} className="flex flex-col gap-2 outline-none">
        <p role="status" className="sr-only">
          {deleted}
        </p>
        <div ref={notes} className="flex scroll-m-gutter flex-col gap-2 empty:hidden">
          {notDeleted && <Reason alert>{notDeleted}</Reason>}
          {doneNote && (
            <Banner icon={Check}>
              {doneNote}
            </Banner>
          )}
          {leftNote && (
            <Banner tone="warning" icon={Info}>
              {leftNote}
            </Banner>
          )}
        </div>
        <SectionLabel aside={total > 0 ? t.peopleProgress(emailedCount(lead), total) : undefined}>
          {t.peopleLabel}
        </SectionLabel>
        {scrubbed ? (
          <p className="text-ink-2 type-body">{t.peopleRemoved}</p>
        ) : total === 0 ? (
          <p className="type-body">{t.noPeople}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {lead.people.map((person, index) => (
              <PersonBlock
                key={person.name}
                lead={lead}
                person={person}
                index={index}
                onHold={(held) => (focusedPerson.current = held ? person.name : null)}
                onDeleted={(message, failed, offer, left, done) => {
                  // Emptied first, so the same sentence twice is still read out.
                  setDeleted('');
                  const said = failed ? '' : [message, done, left].filter(Boolean).join(' ');
                  requestAnimationFrame(() => setDeleted(said));
                  if (!failed) onOutcome?.({ said: message, left, done });
                  // Drawn at once, so it can be brought on the screen below.
                  flushSync(() => {
                    setNotDeleted(failed ? message : '');
                    setLeftNote(failed ? '' : (left ?? ''));
                    setDoneNote(failed ? '' : (done ?? ''));
                  });
                  // The person's block is gone, so focus moves to the section it was in. The offer gives it back there.
                  // On a phone the section is taller than the screen and the focus shows its middle, so what was said at its
                  // top is brought on the screen as well. Neither for a user who went on while it was being deleted.
                  focusAndShow(people.current, failed || left || done ? notes.current : null);
                  if (offer) onOffer(offer);
                }}
              />
            ))}
          </ul>
        )}
      </div>

      {lead.hooks.length > 0 && (
        <div className="flex flex-col gap-2">
          <SectionLabel>{t.hooksLabel}</SectionLabel>
          <ul className="flex flex-col gap-2">
            {lead.hooks.map((hook) => (
              <li key={hook.text} className="rounded-tile bg-card-nested p-3">
                <p className="max-w-[68ch] type-body">{hook.text}</p>
                <p className="mt-1 text-ink-2 type-small">
                  {t.hookSource}: <ExternalLink href={hook.url}>{host(hook.url)}</ExternalLink>
                </p>
              </li>
            ))}
          </ul>
          <p className="text-ink-2 type-small">{t.hooksNote}</p>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <SectionLabel>{t.sourcesLabel}</SectionLabel>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 type-small">
          {lead.sources.map((source) => (
            <li key={source.url}>
              {t.sourceKinds[source.kind]}: <ExternalLink href={source.url}>{host(source.url)}</ExternalLink>
            </li>
          ))}
        </ul>
      </div>

      <NotesBlock lead={lead} />
    </Card>
  );
}
