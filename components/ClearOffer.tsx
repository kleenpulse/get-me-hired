// The offer to clear a linked folder's copies after "Delete a person" (FR-9.5, FRD D24). Held by the screen the lead
// card is on, never by the card: the delete can take the card away, and so can another tab's save while it is open.
//
// The offer is made once: when it goes, the app holds the name no more and nothing can find the copies again. So it is
// a modal dialog from its first draw, also while its code loads and when that fails: nothing else on the page can be
// pressed meanwhile, and only the user ends it.

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { LinkedFolder } from '@/app/folder';
import { strings } from '@/app/strings';
import type { PersonToFind } from '@/core/person-in-files';
import { Button } from './ui';

const c = strings.lead.clearCopies;

/** A person just deleted, while a folder is linked: the offer to clear its copies. */
export interface ClearOffer {
  person: PersonToFind;
  folder: LinkedFolder;
}

/**
 * The offer as a screen holds it: `offer` opens it, and `dialog` is drawn by the screen. It holds the deleted person's
 * name and addresses, only in memory, until the dialog closes, another offer replaces it or the screen is left: never
 * stored or logged.
 */
export function useClearOffer(): { offer: (made: ClearOffer) => void; dialog: ReactNode } {
  const [open, setOpen] = useState<ClearOffer | null>(null);
  // Where the focus was when the offer came, to give it back when it closes: the card's people, or, when the card left
  // the list, the card now in its place.
  const from = useRef<Element | null>(null);
  const close = () => {
    setOpen(null);
    const back = from.current;
    from.current = null;
    // A frame later: Escape closes it from its cancel event, while the dialog is still open and the page is inert.
    requestAnimationFrame(() => {
      if (back instanceof HTMLElement && back.isConnected && back !== document.body) back.focus();
      else document.getElementById('main')?.focus();
    });
  };
  return {
    offer: (made) => {
      from.current = document.activeElement;
      setOpen(made);
    },
    dialog: open && <ClearOfferDialog offer={open} onClose={close} />,
  };
}

type Loaded = typeof import('./ClearCopies') | 'loading' | 'failed';

/** The clear-copies dialog, loaded only when an offer is made, so the first page load doesn't carry the folder code. */
export function ClearOfferDialog({ offer, onClose }: { offer: ClearOffer; onClose: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>('loading');
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let active = true;
    import('./ClearCopies').then(
      (module) => active && setLoaded(module),
      () => active && setLoaded('failed'),
    );
    return () => {
      active = false;
    };
  }, [tries]);
  if (typeof loaded !== 'string') return <loaded.ClearCopiesDialog person={offer.person} folder={offer.folder} onClose={onClose} />;
  const again = () => {
    setLoaded('loading');
    setTries((count) => count + 1);
  };
  return <WaitingDialog name={offer.person.name} failed={loaded === 'failed'} onAgain={again} onClose={onClose} />;
}

/** The dialog before its code is there: the same title and shape as ClearCopiesDialog, which takes its place. */
function WaitingDialog({ name, failed, onAgain, onClose }: { name: string; failed: boolean; onAgain: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  // As each stage of ClearCopiesDialog does: the heading takes the focus, so what changed is read out.
  useEffect(() => {
    heading.current?.focus();
  }, [failed]);
  const close = () => {
    dialog.current?.close();
    onClose();
  };
  return (
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={onClose} className="on-float m-auto w-[min(560px,calc(100vw-2*var(--gutter)))] rounded-card p-5">
      <div className="flex flex-col gap-4">
        <h2 id={titleId} ref={heading} tabIndex={-1} className="type-card-title outline-none">
          {c.title(name)}
        </h2>
        {failed ? (
          <>
            <p role="alert" className="max-w-[68ch] type-body">
              {strings.lead.deleteDialog.folderCopies} {c.saveFailed}
            </p>
            <p className="max-w-[68ch] text-ink-2 type-small">{c.notNowNote}</p>
            <div className="flex flex-col gap-2">
              <Button variant="primary" onClick={onAgain} className="w-full justify-center">
                {c.tryAgain}
              </Button>
              <Button onClick={close} className="w-full justify-center">
                {c.notNow}
              </Button>
            </div>
          </>
        ) : (
          <p role="status" className="type-body">
            {strings.loadingScreen}
          </p>
        )}
      </div>
    </dialog>
  );
}
