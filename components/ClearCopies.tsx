// The offer after "Delete a person", with a folder linked (FR-9.5, FRD D24): clear
// the daily copies in the folder that still hold the person. It saves to the
// folder first, looks in the folder's files and its copies, shows every file it
// would delete in this dialog, deletes only on the user's word, and says what is
// still there. The name and addresses live only in this dialog: when it closes,
// nothing can find the copies again.

import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import type { PersonToFind } from '@/core/person-in-files';
import type { ClearResult, PersonScan } from '@/app/folder-clear';
import type { LinkedFolder } from '@/app/folder';
import type { WritableFolder } from '@/app/folder-write';
import { saveToLinkedFolder } from '@/app/folder-save';
import { isAnswer } from '@/app/question';
import { useApp } from '@/app/state';
import { strings } from '@/app/strings';
import { Button } from './ui';

const c = strings.lead.clearCopies;

type Stage =
  | { kind: 'offer' }
  | { kind: 'working'; text: string }
  | { kind: 'save-failed'; text: string }
  | { kind: 'unreadable' }
  /** Deleting couldn't start (its code failed to load): nothing was deleted, and it can be tried again. */
  | { kind: 'not-deleted'; scan: Found }
  /** Deleting threw partway (clearCopies catches each file, so this is not expected): some files may be gone. */
  | { kind: 'stopped' }
  | { kind: 'confirm'; scan: Found }
  | { kind: 'done'; scan: Found; result: ClearResult | null };

/** A scan, with the files this browser would write that hold the person (heldByThisBrowser). */
type Found = PersonScan & { held: string[] };

function PathList({ label, paths }: { label: string; paths: readonly string[] }) {
  if (paths.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="max-w-[68ch] type-body">{label}</p>
      <ul className="flex max-h-[30vh] flex-col gap-1 overflow-y-auto rounded-tile bg-background p-3">
        {paths.map((path) => (
          <li key={path} className="break-all type-data">
            {path}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ClearCopiesDialog({ person, folder, onClose }: { person: PersonToFind; folder: LinkedFolder; onClose: () => void }) {
  const { actions, today } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const [stage, setStage] = useState<Stage>({ kind: 'offer' });
  // When the stage's buttons came up: Infinity while there is none to press.
  const shownAt = useRef(Infinity);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  // Each new stage takes the focus at its heading, so a screen reader hears it and the keyboard isn't lost.
  useEffect(() => {
    shownAt.current = stage.kind === 'working' ? Infinity : performance.now();
    if (stage.kind !== 'working') heading.current?.focus();
  }, [stage.kind]);

  /**
   * A press that saves or deletes counts only once its stage could be seen (question.ts): each stage's button takes the
   * place of the one before it, so a double tap on the offer reached "Delete N files" before the list was read.
   */
  const answer = (event: MouseEvent, act: () => Promise<void>) => {
    if (isAnswer(shownAt.current, event.timeStamp)) void act();
  };

  const close = () => {
    dialog.current?.close();
    onClose();
  };

  const start = async () => {
    setStage({ kind: 'working', text: c.saving });
    // Saved first: a later Save's copy of today would otherwise take the person back (FRD D24).
    const saved = await saveToLinkedFolder(folder, actions, today);
    if (!saved.ok) return setStage({ kind: 'save-failed', text: saved.text });
    setStage({ kind: 'working', text: c.checking });
    // Any failure from here on ends on a stage with a button: a modal dialog must never be left without a way out.
    try {
      const [{ scanForPerson, heldByThisBrowser }, { backupFiles }] = await Promise.all([import('@/app/folder-clear'), import('@/app/backup')]);
      const found = await scanForPerson(folder, person);
      if ('problem' in found) return setStage({ kind: 'unreadable' });
      // What this browser itself would write: the Save may just have brought a report in that names them.
      const snapshot = await actions.savedSnapshot();
      const scan: Found = { ...found, held: heldByThisBrowser(backupFiles(snapshot.data, snapshot.records), person) };
      setStage(scan.copies.length > 0 ? { kind: 'confirm', scan } : { kind: 'done', scan, result: null });
    } catch {
      setStage({ kind: 'unreadable' });
    }
  };

  const remove = async (scan: Found) => {
    setStage({ kind: 'working', text: c.deleting });
    let clear: typeof import('@/app/folder-clear')['clearCopies'];
    try {
      clear = (await import('@/app/folder-clear')).clearCopies;
    } catch {
      // Nothing can have been deleted yet: the code that deletes didn't load.
      return setStage({ kind: 'not-deleted', scan });
    }
    try {
      setStage({ kind: 'done', scan, result: await clear(folder as unknown as WritableFolder, scan.copies) });
    } catch {
      setStage({ kind: 'stopped' });
    }
  };

  const title =
    stage.kind === 'confirm' ? c.confirmTitle(stage.scan.copies.length, person.name) : stage.kind === 'done' ? (stage.result ? c.deleted(stage.result.deleted.length) : c.noneFound) : c.title(person.name);

  const done = stage.kind === 'done' ? stage : null;
  const clean =
    done !== null &&
    done.scan.live.length === 0 &&
    done.scan.held.length === 0 &&
    done.scan.kept.length === 0 &&
    done.scan.unreadable.length === 0 &&
    (done.result === null || (done.result.changed.length === 0 && done.result.failed.length === 0));

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      // While the app is saving or deleting, Escape doesn't close it: the result must be seen.
      onCancel={(event) => {
        if (stage.kind === 'working') event.preventDefault();
        else onClose();
      }}
      className="on-float m-auto w-[min(560px,calc(100vw-2*var(--gutter)))] rounded-card p-5"
    >
      <div className="flex flex-col gap-4">
        <h2 id={titleId} ref={heading} tabIndex={-1} className="type-card-title outline-none">
          {title}
        </h2>

        {stage.kind === 'offer' && (
          <>
            <p className="max-w-[68ch] type-body">{c.body}</p>
            <p className="max-w-[68ch] text-ink-2 type-small">{c.notNowNote}</p>
            <div className="flex flex-col gap-2">
              <Button variant="primary" onClick={(event) => answer(event, start)} className="w-full justify-center">
                {c.clear}
              </Button>
              <Button onClick={close} className="w-full justify-center">
                {c.notNow}
              </Button>
            </div>
          </>
        )}

        {stage.kind === 'working' && (
          <p role="status" className="type-body">
            {stage.text}
          </p>
        )}

        {stage.kind === 'save-failed' && (
          <>
            <p role="alert" className="max-w-[68ch] type-body">
              {stage.text} {c.saveFailed}
            </p>
            <p className="max-w-[68ch] text-ink-2 type-small">{c.notNowNote}</p>
            <div className="flex flex-col gap-2">
              <Button variant="primary" onClick={(event) => answer(event, start)} className="w-full justify-center">
                {c.tryAgain}
              </Button>
              <Button onClick={close} className="w-full justify-center">
                {c.notNow}
              </Button>
            </div>
          </>
        )}

        {stage.kind === 'unreadable' && (
          <>
            <p role="alert" className="max-w-[68ch] type-body">
              {c.unreadable}
            </p>
            <Button onClick={close} className="w-full justify-center">
              {c.close}
            </Button>
          </>
        )}

        {stage.kind === 'stopped' && (
          <>
            <p role="alert" className="max-w-[68ch] type-body">
              {c.stopped}
            </p>
            <Button onClick={close} className="w-full justify-center">
              {c.close}
            </Button>
          </>
        )}

        {stage.kind === 'not-deleted' && (
          <>
            <p role="alert" className="max-w-[68ch] type-body">
              {c.notDeleted}
            </p>
            <div className="flex flex-col gap-2">
              <Button variant="destructive" onClick={(event) => answer(event, () => remove(stage.scan))} className="w-full justify-center">
                {c.tryAgain}
              </Button>
              <Button onClick={close} className="w-full justify-center">
                {c.close}
              </Button>
            </div>
          </>
        )}

        {stage.kind === 'confirm' && (
          <>
            <p className="max-w-[68ch] type-body">{c.confirmBody}</p>
            <PathList label={c.listLabel} paths={stage.scan.copies.map((copy) => `${copy.day}/${copy.path}`)} />
            <div className="flex flex-col gap-2">
              <Button variant="destructive" onClick={(event) => answer(event, () => remove(stage.scan))} className="w-full justify-center">
                {c.deleteFiles(stage.scan.copies.length)}
              </Button>
              <Button onClick={close} className="w-full justify-center">
                {c.cancel}
              </Button>
            </div>
          </>
        )}

        {done && (
          <>
            <PathList label={c.held} paths={done.scan.held} />
            <PathList label={c.live} paths={done.scan.live} />
            <PathList label={c.kept} paths={done.scan.kept} />
            <PathList label={c.couldNotCheck} paths={done.scan.unreadable} />
            <PathList label={c.changed} paths={done.result?.changed ?? []} />
            <PathList label={c.failed} paths={done.result?.failed ?? []} />
            <p className="max-w-[68ch] text-ink-2 type-small">{c.scope}</p>
            {clean && <p className="max-w-[68ch] type-body">{c.clean(person.name)}</p>}
            <Button onClick={close} className="w-full justify-center">
              {c.close}
            </Button>
          </>
        )}
      </div>
    </dialog>
  );
}
