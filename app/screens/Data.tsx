// Data: where the data lives (FR-1.5, AC-1.5), backup and restore (FR-9.2),
// the do-not-contact list (FR-5.7), sample mode, and "Delete everything"
// behind a typed confirmation (FR-9.5).

import { flushSync } from 'react-dom';
import { Ban, Check, Download, FileUp, FolderOpen, HardDrive, Save, TriangleAlert, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type RefObject } from 'react';
import { writeBank, type Bank } from '@/core/bank';
import { readTypedEntry, sameEntry, type BlockEntry } from '@/core/block';
import { INPUT } from '@/components/fields';
import { Banner, Button, Card, cx, IconButton } from '@/components/ui';
import { Checkbox } from '@/components/Checkbox';
import type { Incoming, ReadResult } from '../backup';
import { canLinkFolder, pickFolder, readFolder, type FolderAccess, type LinkedFolder } from '../folder';
import { clearFolderBase, clearFolderHandle, loadFolderBase, loadFolderHandle, saveFolderBase, saveFolderHandle } from '../storage';
import { baseAfterRead } from '../folder-sync';
import { saveToLinkedFolder } from '../folder-save';
import { checkFirst, importDialogWords, importMessage, type Source } from '../folder-message';
import { focusLost } from '../focus';
import { applyBlocks } from '../found';
import { isAnswer } from '../question';
import { useKeptFocus } from '../kept-focus';
import { focusAndShow, keyAfterLeave, SAID_ROOM, showBoth } from '../said';
import { browserName, shortDate } from '../format';
import { useApp } from '../state';
import { stable } from '../stable';
import { strings } from '../strings';

const t = strings.data;
const b = t.backup;
const k = t.block;

function describeEntry(entry: BlockEntry): string {
  if (entry.kind === 'email') return k.kinds.email(entry.value);
  if (entry.kind === 'domain') return k.kinds.domain(entry.value);
  return k.kinds.person(entry.value, entry.at);
}

const entryKey = (entry: BlockEntry) => `${entry.kind}:${entry.value}:${entry.kind === 'person' ? entry.at : ''}`;

function BlockCard() {
  const { data, today, actions } = useApp();
  const inputId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const [pending, setPending] = useState<BlockEntry | null>(null);
  // Counted on the data as it is now: another tab can add or remove a lead while the question is open.
  const removes = useMemo(() => (pending ? applyBlocks(data, [pending]).removed : 0), [data, pending]);
  // When its question was opened, or its number changed: a press too soon after that answers nothing (question.ts).
  const openedAt = useRef(Infinity);
  useEffect(() => {
    openedAt.current = pending ? performance.now() : Infinity;
    // Nothing is left to ask about: the leads went in another tab. What was typed stays in the field.
    if (pending && removes === 0) dialog.current?.close();
  }, [pending, removes]);
  const [message, setMessage] = useState<{ tone: 'info' | 'failure'; text: string; about?: { entry: BlockEntry; listed: boolean }; left?: { key: string; before: readonly string[] } } | null>(null);
  const listed = (entry: BlockEntry) => data.doNotContact.some((known) => sameEntry(known, entry));
  // A line about an entry goes once it is no longer true: another tab changed the list, or the change wasn't saved.
  const line = message && (!message.about || listed(message.about.entry) === message.about.listed) ? message : null;
  const heading = useRef<HTMLHeadingElement>(null);
  // What an X said stands above the row at the place of the one that went, else in the line over the list: one value,
  // worked out from the list as it is now, so the words are never in both and never in neither.
  const lineAbove = line ? keyAfterLeave(line.left, data.doNotContact.map(entryKey)) : null;
  const said = useRef<HTMLDivElement>(null);
  // Block is off once the field is empty again: the card's heading takes the focus. Only the form is looked after: an X
  // below has its own rule.
  const form = useRef<HTMLFormElement>(null);
  const kept = useKeptFocus({ standIn: () => heading.current, said: () => (line ? said.current : null) });
  // What the form says stands right under it, and is brought on the screen with it, whatever was pressed.
  useEffect(() => {
    if (message && !message.left) showBoth(form.current, said.current);
  }, [message]);
  const lineWords = line && (
    <Banner tone={line.tone} icon={line.tone === 'info' ? Check : TriangleAlert}>
      {line.text}
    </Banner>
  );

  // The row and its X are gone: focus goes to the X of the row at its place, where the words are, or the card's heading
  // when the list is empty. Never the text field, which would open a touch keyboard over the list.
  const unblock = (entry: BlockEntry) => {
    const left = { key: entryKey(entry), before: data.doNotContact.map(entryKey) };
    flushSync(() => {
      actions.unblock(entry);
      setMessage({ tone: 'info', text: k.unblocked(entry.value), about: { entry, listed: false }, left });
    });
    focusAndShow(said.current?.closest('li')?.querySelector('button') ?? heading.current, said.current);
  };

  /** False when the number of leads it removes isn't `shown` any more: nothing was blocked. */
  const block = (entry: BlockEntry, shown: number): boolean => {
    if (!actions.blockIf(entry, shown)) return false;
    setText('');
    setMessage({ tone: 'info', text: k.done(entry.value, shown), about: { entry, listed: true } });
    return true;
  };

  const submit = () => {
    const read = readTypedEntry(text, today);
    if (!read.ok) return setMessage({ tone: 'failure', text: read.reason === 'shared' ? k.shared : k.invalid });
    if (listed(read.entry)) return setMessage({ tone: 'failure', text: k.already, about: { entry: read.entry, listed: true } });
    // A domain can remove saved leads, so it asks first and says how many (it can't be undone).
    if (block(read.entry, 0)) return;
    setPending(read.entry);
    dialog.current?.showModal();
  };

  return (
    <Card className="flex flex-col gap-3">
      <h2 ref={heading} tabIndex={-1} className="type-card-title">
        {k.title}
      </h2>
      <p className="max-w-[68ch] type-body">{k.body}</p>
      <form
        ref={form}
        {...kept}
        className="flex flex-col gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor={inputId} className="type-body-strong">
          {k.label}
        </label>
        <div className="flex gap-2">
          <input
            id={inputId}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setMessage(null);
            }}
            placeholder={k.placeholder}
            autoComplete="off"
            spellCheck={false}
            className={INPUT}
          />
          <Button type="submit" icon={Ban} disabled={!text.trim()}>
            {k.add}
          </Button>
        </div>
      </form>
      <div role="status" ref={lineAbove === null ? said : undefined} className={lineAbove === null ? SAID_ROOM : 'sr-only'}>
        {lineWords}
      </div>

      {data.doNotContact.length === 0 ? (
        <p className="text-ink-2 type-small">{k.empty}</p>
      ) : (
        <ul aria-label={k.listLabel} className="flex flex-col gap-1">
          {data.doNotContact.map((entry) => (
            <li key={entryKey(entry)} className="flex flex-col gap-1">
              {lineAbove === entryKey(entry) && (
                <div ref={said} aria-hidden="true" className={cx('py-1', SAID_ROOM)}>
                  {lineWords}
                </div>
              )}
              <div className="flex items-center gap-2 rounded-pill bg-background py-1 pr-1 pl-4">
                <span className="min-w-0 flex-1 break-words type-body">{describeEntry(entry)}</span>
                <IconButton icon={X} label={k.unblock(entry.value)} onClick={() => unblock(entry)} />
              </div>
            </li>
          ))}
        </ul>
      )}

      <dialog
        ref={dialog}
        aria-labelledby="block-title"
        onClose={() => setPending(null)}
        className="on-float m-auto w-[min(440px,calc(100vw-2*var(--gutter)))] rounded-card p-5"
      >
        {pending && removes > 0 && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              // Refused, the question stays, with the number as it is now.
              if (block(pending, removes)) dialog.current?.close();
            }}
          >
            <h3 id="block-title" className="type-card-title">
              {k.confirmTitle(pending.value)}
            </h3>
            {/* Read out when another tab changes the number. */}
            <p aria-live="polite" className="type-body">
              {k.confirmBody(removes)}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={() => dialog.current?.close()}>{k.cancel}</Button>
              {/* Checked at the click, not at the submit, which has its own, later time. */}
              <Button type="submit" variant="destructive" onClick={(event) => !isAnswer(openedAt.current, event.timeStamp) && event.preventDefault()}>
                {k.confirm}
              </Button>
            </div>
          </form>
        )}
      </dialog>
    </Card>
  );
}

/** Two banks are the same when they write the same bank.json (AC-16.4). */
const sameBank = (a: Bank, b: Bank) => writeBank(a) === writeBank(b);

/** A backup is a few megabytes at most. A bigger file is refused before it is read. */
const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

// 'warning' (peach, check first) when bringing files in changed what the user had judged (FRD D24).
type Message = { tone: 'info' | 'warning' | 'failure'; text: string };

/** What the import question compares, with no question open. */
const NOTHING_HELD = { profile: '', bank: '', applications: '' };

/**
 * A tick that lets the import write over something held here (`held`). When another tab changes that, it comes off for
 * good: the user never said yes to losing the new one, and a choice that went and came back must not come back ticked.
 */
function useTick(held: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  const [seen, setSeen] = useState(held);
  if (seen !== held) {
    setSeen(held);
    setOn(false);
  }
  return [on, setOn];
}

/**
 * "Bring in this backup?": the same check and merge for a backup ZIP and a linked
 * folder (FR-9.2, FR-9.3). This browser's status, marks and notes win. Every word
 * that names the source comes from `from` (folder-message.ts), so a folder Read
 * never says "backup".
 */
function ImportConfirm({
  ref,
  pending,
  from,
  onClose,
  onDone,
  afterSaved,
}: {
  ref: React.RefObject<HTMLDialogElement | null>;
  pending: Incoming | null;
  /** Where the files come from: it words the title, the three choices, the refusal and the message. */
  from: Source;
  onClose: () => void;
  onDone: (message: Message) => void;
  /** Runs once what was brought in is saved: a folder records which of its copies are now settled. */
  afterSaved?: (incoming: Incoming) => Promise<void>;
}) {
  const { data, actions } = useApp();
  // Compared by value: each read of another tab's data gives new objects.
  const held = useMemo(
    () => (pending ? { profile: stable(data.profile), bank: stable(data.bank), applications: stable(data.applications ?? []) } : NOTHING_HELD),
    [pending, data.profile, data.bank, data.applications],
  );
  const [replaceProfile, setReplaceProfile] = useTick(held.profile);
  const [replaceBank, setReplaceBank] = useTick(held.bank);
  const [replaceApplications, setReplaceApplications] = useTick(held.applications);
  const words = importDialogWords(from);
  // Each file or folder read opens the question anew, and so does a change to what a tick is about: a press too soon
  // after that answers nothing (question.ts).
  const openedAt = useRef(Infinity);
  useEffect(() => {
    openedAt.current = pending ? performance.now() : Infinity;
  }, [pending, held.profile, held.bank, held.applications]);

  const bringIn = async () => {
    if (!pending) return;
    const summary = await actions.importBackup(pending, replaceProfile, replaceBank, replaceApplications);
    ref.current?.close();
    if ('notRead' in summary) return onDone({ tone: 'failure', text: words.notRead });
    if (!summary.saved) return onDone({ tone: 'failure', text: words.notSaved });
    await afterSaved?.(pending).catch(() => {});
    onDone({ tone: checkFirst(summary) ? 'warning' : 'info', text: importMessage(summary, from) });
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="import-title"
      onClose={() => {
        setReplaceProfile(false);
        setReplaceBank(false);
        setReplaceApplications(false);
        onClose();
      }}
      className="on-float m-auto w-[min(480px,calc(100vw-2*var(--gutter)))] rounded-card p-5"
    >
      {pending && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void bringIn();
          }}
        >
          <h3 id="import-title" className="type-card-title">
            {words.confirmTitle}
          </h3>
          <p className="type-body">{b.contents(pending.leads.length, pending.runs.filter((run) => run.report).length, pending.profile !== null)}</p>
          <p className="max-w-[68ch] text-ink-2 type-small">{b.mergeNote}</p>
          {words.keepNote && <p className="max-w-[68ch] text-ink-2 type-small">{words.keepNote}</p>}
          {/* A choice that another tab's change adds or takes away is read out. */}
          <div aria-live="polite" className="flex flex-col gap-4 empty:hidden">
            {/* Only asked when there is a profile on both sides. Keeping yours is the default. */}
            {pending.profile && data.profile && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
                <Checkbox
                  checked={replaceProfile}
                  onChange={(event) => setReplaceProfile(event.target.checked)}
                />
                {words.replaceProfile}
              </label>
            )}
            {/* Only asked when both sides hold a bank and they differ. Keeping yours is the default (FRD D24). */}
            {pending.bank && data.bank && !sameBank(pending.bank, data.bank) && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
                <Checkbox
                  checked={replaceBank}
                  onChange={(event) => setReplaceBank(event.target.checked)}
                />
                {words.replaceBank}
              </label>
            )}
            {pending.bankProblem && <p className="max-w-[68ch] type-small">{b.bankRefused[pending.bankProblem]}</p>}
            {/* Asked only when both sides hold applications. Keeping yours is the default (FRD D24). */}
            {(pending.applications.length > 0 || pending.postings.length > 0) && (data.applications?.length ?? 0) > 0 && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 type-body-strong">
                <Checkbox
                  checked={replaceApplications}
                  onChange={(event) => setReplaceApplications(event.target.checked)}
                />
                {words.replaceApplications}
              </label>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={() => ref.current?.close()}>{b.cancel}</Button>
            {/* Checked at the click, not at the submit, which has its own, later time. */}
            <Button type="submit" variant="primary" onClick={(event) => !isAnswer(openedAt.current, event.timeStamp) && event.preventDefault()}>
              {b.confirm}
            </Button>
          </div>
        </form>
      )}
    </dialog>
  );
}

/** What the folder card showed last: the folder's name and whether the browser lets the app read it. */
type ShownLink = { name: string; access: FolderAccess | null };

/**
 * FR-9.3: link the folder the agent skill writes to, read it in, and save to it.
 * Opening and reading never change the folder; only Save writes, with the
 * guards in folder-write.ts.
 */
function FolderCard({ last }: { last: RefObject<ShownLink | null> }) {
  const { data, today, actions } = useApp();
  const f = t.folder;
  const dialog = useRef<HTMLDialogElement>(null);
  const [folder, setFolder] = useState<LinkedFolder | null>(null);
  const [access, setAccess] = useState<FolderAccess | null>(null);
  // Until the stored link is read, the card shows what it showed last, or the cards below would jump at every save in
  // another tab. Only the drawing: `folder` is empty until then, so nothing is read or saved from a name on the screen.
  const [looking, setLooking] = useState(true);
  const [before] = useState(() => last.current);
  const shown = looking ? before : folder && { name: folder.name, access };
  const [pending, setPending] = useState<Incoming | null>(null);
  // One thing at a time: a Read or a Save goes on in the folder it started in, so the link can't go meanwhile.
  // 'asking' is the browser's own question, for read access.
  const [busy, setBusy] = useState<'reading' | 'saving' | 'asking' | 'unlinking' | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  // Unlink, or the question for access, has ended. Its button was off meanwhile, so the focus was dropped: the effect
  // below gives it back, or to the card's title when Unlink worked and its button is gone. Never to "Link a folder",
  // which takes its place: Enter held a moment too long would press it and open the folder picker.
  const [ended, setEnded] = useState<'unlink' | 'ask' | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const reconnectButton = useRef<HTMLButtonElement>(null);
  const unlinkButton = useRef<HTMLButtonElement>(null);
  // Whether this browser may hold the link: false when it couldn't be saved, so it is only this tab's.
  const stored = useRef(false);
  const supported = canLinkFolder();

  // The linked folder, if any, and whether the browser still lets the app read it.
  useEffect(() => {
    if (!supported) return;
    let active = true;
    void (async () => {
      const handle = (await loadFolderHandle().catch(() => null)) as LinkedFolder | null | undefined;
      const next = await handle?.queryPermission({ mode: 'read' }).catch(() => 'prompt' as const);
      if (!active) return;
      if (handle) {
        stored.current = true;
        setFolder(handle);
        setAccess(next ?? 'prompt');
      }
      setLooking(false);
    })();
    return () => {
      active = false;
    };
  }, [supported]);

  useEffect(() => {
    if (!looking) last.current = folder && { name: folder.name, access };
  }, [last, looking, folder, access]);

  // No list of deps: with nothing asked it returns at once, and it runs once the buttons work again.
  useEffect(() => {
    if (!ended || busy) return;
    // Used once: a later render never moves the focus.
    setEnded(null);
    // The focus stays wherever the user put it meanwhile.
    if (!focusLost(document.activeElement, document.body)) return;
    (ended === 'ask' ? reconnectButton.current : (unlinkButton.current ?? title.current))?.focus();
  });

  const read = async (handle: LinkedFolder) => {
    setBusy('reading');
    setMessage(null);
    let result: ReadResult;
    try {
      result = await readFolder(handle);
    } catch {
      return setMessage({ tone: 'failure', text: f.notRead });
    } finally {
      setBusy(null);
    }
    if (!result.ok) return setMessage({ tone: 'failure', text: f.problems[result.problem] });
    setPending(result.incoming);
    dialog.current?.showModal();
  };

  const link = async () => {
    try {
      const handle = await pickFolder();
      // A newly linked folder starts with nothing settled (folder-sync.ts).
      await clearFolderBase().catch(() => {});
      // Kept so the link survives a reload. If this browser can't save, it still reads now.
      stored.current = await saveFolderHandle(handle).then(
        () => true,
        () => false,
      );
      setFolder(handle);
      setAccess('granted');
      await read(handle);
    } catch (error) {
      // Closing the picker is not a problem.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessage({ tone: 'failure', text: f.failed });
    }
  };

  const reconnect = async () => {
    if (!folder) return;
    setBusy('asking');
    const next = await folder.requestPermission({ mode: 'read' }).catch(() => 'denied' as const);
    setBusy(null);
    setAccess(next);
    if (next === 'granted') await read(folder);
    else setEnded('ask');
  };

  const save = async () => {
    if (!folder) return;
    setMessage(null);
    setBusy('saving');
    try {
      const outcome = await saveToLinkedFolder(folder, actions, today);
      setMessage(outcome.ok ? { tone: outcome.tone, text: outcome.text } : { tone: 'failure', text: outcome.text });
    } finally {
      setBusy(null);
    }
  };

  const unlink = async () => {
    if (!folder) return;
    // Emptied first, so the same sentence twice is still read out.
    setMessage(null);
    setBusy('unlinking');
    // Only the app's link goes. The folder and its files are left as they are.
    const gone = await clearFolderHandle().then(
      () => true,
      () => false,
    );
    setBusy(null);
    setEnded('unlink');
    // Still held by the browser, so it would be linked again after a reload. A link that was never stored just goes.
    if (!gone && stored.current) return setMessage({ tone: 'failure', text: f.notUnlinked });
    stored.current = false;
    setFolder(null);
    setAccess(null);
    setMessage({ tone: 'info', text: f.unlinked });
  };

  return (
    <Card className="flex flex-col gap-3">
      <h2 ref={title} tabIndex={-1} className="type-card-title">
        {f.title}
      </h2>
      {!supported ? (
        <p className="max-w-[68ch] type-body">{f.unsupported}</p>
      ) : (
        <>
          <p className="max-w-[68ch] type-body">{shown ? f.linked(shown.name) : f.body}</p>
          <p className="max-w-[68ch] text-ink-2 type-small">{f.note}</p>
          <p className="max-w-[68ch] text-ink-2 type-small">{f.personCopies}</p>
          <div className="flex flex-wrap gap-2">
            {!shown && (
              <Button icon={FolderOpen} onClick={() => void link()}>
                {f.link}
              </Button>
            )}
            {shown?.access === 'granted' && (
              <>
                <Button icon={FolderOpen} disabled={busy !== null} onClick={() => void (folder && read(folder))}>
                  {busy === 'reading' ? f.reading : f.read}
                </Button>
                <Button icon={Save} disabled={busy !== null} onClick={() => void save()}>
                  {busy === 'saving' ? f.saving : f.save}
                </Button>
              </>
            )}
            {shown && shown.access !== 'granted' && (
              <Button ref={reconnectButton} icon={FolderOpen} disabled={busy !== null} onClick={() => void reconnect()}>
                {f.reconnect}
              </Button>
            )}
            {shown && (
              <Button ref={unlinkButton} variant="quiet" disabled={busy !== null} onClick={() => void unlink()}>
                {f.unlink}
              </Button>
            )}
          </div>
        </>
      )}
      <div role="status">
        {message && (
          <Banner tone={message.tone} icon={message.tone === 'info' ? Check : TriangleAlert}>
            {message.text}
          </Banner>
        )}
      </div>
      <ImportConfirm
        ref={dialog}
        pending={pending}
        from="folder"
        onClose={() => setPending(null)}
        onDone={setMessage}
        // What the user just settled from the folder is what the next Save may write over (FRD D24).
        afterSaved={async (incoming) => saveFolderBase(await baseAfterRead(incoming, await loadFolderBase()))}
      />
    </Card>
  );
}

function BackupCard() {
  const { data, actions } = useApp();
  const fileInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<Incoming | null>(null);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const last = data.settings.lastBackupOn;

  const open = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setMessage(null);
    if (file.size > MAX_BACKUP_BYTES) return setMessage({ tone: 'failure', text: b.problems['too-big'] });
    setReading(true);
    let result: ReadResult;
    try {
      const [{ readBackup }, { inflateRaw }] = await Promise.all([import('../backup'), import('../inflate')]);
      result = await readBackup(new Uint8Array(await file.arrayBuffer()), inflateRaw);
    } catch {
      return setMessage({ tone: 'failure', text: b.notOpened });
    } finally {
      setReading(false);
    }
    if (!result.ok) return setMessage({ tone: 'failure', text: b.problems[result.problem] });
    setPending(result.incoming);
    dialog.current?.showModal();
  };

  const download = async () => {
    setMessage(null);
    const made = await actions.exportBackup();
    if (made.kind === 'not-made') return setMessage({ tone: 'failure', text: b.notMade });
    // A backup that leaves something out says so (FRD D24).
    if (made.cvsLeftOut > 0) setMessage({ tone: 'warning', text: b.cvsNotInBackup(made.cvsLeftOut) });
  };

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="type-card-title">{b.title}</h2>
      <p className="max-w-[68ch] type-body">{b.body}</p>
      <p className="text-ink-2 type-small">{last ? b.last(shortDate(last)) : b.never}</p>
      <div className="flex flex-wrap gap-2">
        <Button icon={Download} onClick={() => void download()}>
          {b.export}
        </Button>
        <Button icon={FileUp} disabled={reading} onClick={() => fileInput.current?.click()}>
          {reading ? b.reading : b.import}
        </Button>
        <label className="hidden">
          {b.import}
          <input ref={fileInput} type="file" accept=".zip,application/zip" tabIndex={-1} onChange={(event) => void open(event)} />
        </label>
      </div>
      <div role="status">
        {message && (
          <Banner tone={message.tone} icon={message.tone === 'info' ? Check : TriangleAlert}>
            {message.text}
          </Banner>
        )}
      </div>

      <ImportConfirm ref={dialog} pending={pending} from="backup" onClose={() => setPending(null)} onDone={setMessage} />
    </Card>
  );
}

function DeleteEverything() {
  const { actions } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const [failed, setFailed] = useState(false);
  const d = t.deleteAll;

  const close = () => {
    dialog.current?.close();
    setTyped('');
    setFailed(false);
  };

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="type-card-title">{d.title}</h2>
      <p className="max-w-[68ch] type-body">{d.body}</p>
      <div>
        <Button onClick={() => dialog.current?.showModal()}>{d.open}</Button>
      </div>

      <dialog
        ref={dialog}
        aria-labelledby="delete-title"
        onClose={() => {
          setTyped('');
          setFailed(false);
        }}
        className="on-float m-auto w-[min(440px,calc(100vw-2*var(--gutter)))] rounded-card p-5"
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (typed !== d.word) return;
            actions.deleteEverything().then(close, () => setFailed(true));
          }}
        >
          <h3 id="delete-title" className="type-card-title">
            {d.confirmTitle}
          </h3>
          {failed && (
            <p role="alert" className="on-tint rounded-tile bg-tint-rose px-4 py-3 type-body">
              {d.failed}
            </p>
          )}
          <p className="type-body">{d.confirmBody}</p>
          <label className="flex flex-col gap-1.5">
            <span className="type-body-strong">{d.typeLabel}</span>
            <input
              name="confirm"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="min-h-10 rounded-pill bg-card-nested px-4 type-data"
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={close}>{d.cancel}</Button>
            <Button type="submit" variant="destructive" disabled={typed !== d.word}>
              {d.confirm}
            </Button>
          </div>
        </form>
      </dialog>
    </Card>
  );
}

export function Data() {
  const { data, persistence, savingOff, reloads, actions } = useApp();
  const browser = browserName(navigator.userAgent);
  const lastLink = useRef<ShownLink | null>(null);

  return (
    <div className="flex flex-col gap-gutter">
      <header className="px-2 pt-2">
        <h1 className="type-title">{t.title}</h1>
      </header>

      <div className="grid gap-gutter md:grid-cols-2 md:items-start">
        <Card className="flex flex-col gap-3">
          <h2 className="type-card-title">{t.storage.title}</h2>
          {savingOff ? (
            <p className="max-w-[68ch] type-body">{t.storage.savingOff(browser)}</p>
          ) : (
            <>
              <p className="max-w-[68ch] type-body">{t.storage.body(browser)}</p>
              <Banner
                tone={persistence === 'granted' || persistence === 'unknown' ? 'info' : 'warning'}
                icon={persistence === 'granted' || persistence === 'unknown' ? HardDrive : TriangleAlert}
              >
                {t.storage.persistent[persistence]}
              </Banner>
              <p className="max-w-[68ch] text-ink-2 type-small">{t.storage.warning}</p>
            </>
          )}
        </Card>

        <div className="flex flex-col gap-gutter">
          {/* It reads the stored link once, as it is drawn. Another tab can unlink the folder, or link another one, so it
              starts over at each read: Read and Save must work on the folder that is linked now. */}
          <FolderCard key={reloads} last={lastLink} />
          <BackupCard />
          <BlockCard />
          <Card className="flex flex-col gap-3">
            <h2 className="type-card-title">{t.sample.title}</h2>
            <p className="max-w-[68ch] type-body">{data.settings.sampleMode ? t.sample.on : t.sample.off}</p>
            <div>
              {data.settings.sampleMode ? (
                <Button onClick={actions.clearSampleData}>{t.sample.turnOff}</Button>
              ) : (
                <Button onClick={actions.startSampleMode}>{t.sample.turnOn}</Button>
              )}
            </div>
          </Card>

          <DeleteEverything />
        </div>
      </div>
    </div>
  );
}
