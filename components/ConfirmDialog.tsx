// The app's confirm dialog: the one host for app/confirm.ts, mounted once in
// App. It replaces window.confirm, which froze the tab and couldn't be styled.
//
// It is a native <dialog> opened with showModal(), so it joins the top layer
// above any other open modal (a confirm from inside the lead panel sits on top
// of it), and the browser traps focus and handles Escape. It grows from the
// control that asked and shrinks back into it, with Motion Garden's grow-dialog
// motion (DIALOG_SPRING); under reduced motion it neither grows nor shrinks.
// motion's features load in their own chunk after the first paint (App.tsx):
// until they are in (a slow or failed load), it shows and closes the same way,
// with no motion, since an `m` element paints its first pose and can't animate
// out of it.
//
// It closes the moment the user decides, so the page takes clicks and keys
// again at once: while the dialog shrank as a modal, the page stayed inert and
// a click or a key in that time was lost. The shrink is drawn by a ghost: a
// copy of the panel in the top layer (a manual popover, so it sits above any
// open modal and makes nothing inert) that takes no clicks or focus and is
// hidden from screen readers. It is gone when the shrink ends, or a second
// after the decision at most. A browser with no popovers closes with no shrink.
//
// Every way it closes without the yes button is a no: Cancel, Escape, a click
// on the backdrop, the dialog closed from anywhere, the screen left, or the
// host gone. The answer is given once the dialog has closed, as window.confirm
// returned only after its box was gone: the page is no longer inert then, so a
// screen can move the focus where its action leaves it.

import * as m from 'motion/react-m';
import { useReducedMotion } from 'motion/react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { DIALOG_SPRING } from '@/app/motion';
import { isAnswer } from '@/app/question';
import { dropAll, fallbackClose, setConfirmHost, type ConfirmRequest } from '@/app/confirm';
import { useRoute } from '@/app/router';
import { strings } from '@/app/strings';
import { Button } from './ui';

const t = strings.confirm;

/** The panel's widest, as in its class: only sizes the collapsed scale, so close is enough. */
const PANEL_MAX = 440;

/** The plain pop, when there is no origin to grow from. */
const POP = { opacity: 0, x: 0, y: 0, scale: 0.96 };

/** The open pose. */
const OPEN = { opacity: 1, x: 0, y: 0, scale: 1 };

/** The longest a ghost stays after the decision when its shrink never ends. */
const CLOSE_AFTER_MS = 1000;

/**
 * The panel's box, for the dialog and its ghost alike. The max width is a modal dialog's own from the browser's
 * sheet, written out so the ghost, a popover, gets it too.
 */
const BOX = 'on-float m-auto max-h-[calc(100dvh-2*var(--gutter))] w-[min(440px,calc(100vw-2*var(--gutter)))] max-w-[calc(100%-6px-2em)] flex-col gap-4 overflow-hidden rounded-card p-5 open:flex';

type Pose = { opacity: number; x: number; y: number; scale: number };

interface Open {
  /** Each request mounts its own panel, so it starts from its own origin, not from where the last one ended. */
  id: number;
  request: ConfirmRequest;
  answer: (yes: boolean) => void;
  /** Set once the user decided: the dialog closes at once, then the answer is given. */
  yes: boolean | null;
}

/** A decided request's copy, shrinking into the control that asked. */
interface Ghost {
  id: number;
  request: ConfirmRequest;
  to: Pose;
  /** The sentence's scroll position when the user decided, so a long one doesn't jump to its top. */
  scrollTop: number;
}

/** Grow-dialog's start and end: the origin's centre against the viewport's, and a scale from its width. */
function growFrom(origin: DOMRect | null): Pose | null {
  if (!origin || typeof window === 'undefined') return null;
  const width = Math.min(PANEL_MAX, window.innerWidth - 32);
  return {
    opacity: 0,
    x: origin.left + origin.width / 2 - window.innerWidth / 2,
    y: origin.top + origin.height / 2 - window.innerHeight / 2,
    scale: Math.min(0.9, Math.max(0.1, origin.width / width)),
  };
}

/** Popovers put the ghost in the top layer; without them there is no ghost. */
const canGhost = () => typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

let requests = 0;

/** The panel's words and buttons. The ghost draws it with no ids and no handlers (only the scroll ref). */
function Panel({
  request,
  ids,
  cancelRef,
  scrollRef,
  onDecide,
}: {
  request: ConfirmRequest;
  ids?: { title: string; body: string };
  cancelRef?: Ref<HTMLButtonElement>;
  scrollRef?: Ref<HTMLDivElement>;
  onDecide?: (yes: boolean, event: { timeStamp: number }) => void;
}) {
  return (
    <>
      <h2 id={ids?.title} className="shrink-0 type-card-title">
        {request.title}
      </h2>
      {/* A long sentence scrolls here; the buttons below never leave the screen. */}
      <div ref={scrollRef} className="min-h-0 overflow-y-auto">
        <p id={ids?.body} className="max-w-[68ch] whitespace-pre-line type-body">
          {request.body}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap justify-end gap-2">
        <Button ref={cancelRef} onClick={onDecide && ((event) => onDecide(false, event))}>
          {request.keep ?? t.cancel}
        </Button>
        <Button variant={request.tone === 'destructive' ? 'destructive' : 'primary'} onClick={onDecide && ((event) => onDecide(true, event))}>
          {request.confirm}
        </Button>
      </div>
    </>
  );
}

/** The decided panel shrinking into the control that asked: shown in the top layer, inert, then `onDone`. */
function ConfirmGhost({ ghost, onDone }: { ghost: Ghost; onDone: () => void }) {
  const element = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // StrictMode runs this twice in development, and an older engine throws on showing a shown popover.
    if (element.current && !element.current.matches(':popover-open')) element.current.showPopover();
    if (scroll.current) scroll.current.scrollTop = ghost.scrollTop;
  }, [ghost.scrollTop]);
  return (
    <m.div
      ref={element}
      popover="manual"
      inert
      aria-hidden
      initial={OPEN}
      animate={ghost.to}
      transition={DIALOG_SPRING}
      onAnimationComplete={onDone}
      className={`${BOX} pointer-events-none`}
    >
      <div className="flex min-h-0 flex-col gap-4">
        <Panel request={ghost.request} scrollRef={scroll} />
      </div>
    </m.div>
  );
}

export function ConfirmHost() {
  const [open, setOpen] = useState<Open | null>(null);
  // The same, for the dialog's own events, which can fire before React has drawn the newest state.
  const current = useRef<Open | null>(null);
  const show = (next: Open | null) => {
    current.current = next;
    setOpen(next);
  };
  const [ghost, setGhost] = useState<Ghost | null>(null);
  // The same, for the ghost's timer: it takes away only the ghost it was set for.
  const shownGhost = useRef<Ghost | null>(null);
  const showGhost = (next: Ghost | null) => {
    shownGhost.current = next;
    setGhost(next);
  };
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const reduce = useReducedMotion();
  const route = useRoute();
  // The same module LazyMotion loads (App.tsx): once it resolves, motion can animate.
  const [featuresIn, setFeaturesIn] = useState(false);
  useEffect(() => {
    let live = true;
    import('@/app/motion-features').then(
      () => live && setFeaturesIn(true),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  const still = Boolean(reduce) || !featuresIn;

  // The ghost's last resort, cancelled when the ghost goes or the host does (fallbackClose in app/confirm.ts).
  const ghostTimer = useRef<(() => void) | null>(null);
  const cancelGhostTimer = () => {
    ghostTimer.current?.();
    ghostTimer.current = null;
  };
  /** Takes away ghost `id`, only while it is the one shown: a newer one stays. */
  const ghostDone = (id: number) => {
    if (shownGhost.current?.id !== id) return;
    cancelGhostTimer();
    showGhost(null);
  };

  useEffect(() => {
    const stop = setConfirmHost((request, answer) => {
      requests += 1;
      show({ id: requests, request, answer, yes: null });
    });
    return () => {
      cancelGhostTimer();
      stop();
    };
    // cancelGhostTimer reads only a ref.
  }, []);

  // A screen left with an ask open: every ask is a no, and the dialog goes at once. A ghost already shrinking
  // keeps going over the new screen (a Leave): it takes nothing, and it is gone within a second.
  const shownRoute = useRef(route);
  useEffect(() => {
    if (shownRoute.current === route) return;
    shownRoute.current = route;
    dropAll();
    // Nothing is left to show: an ask made in the same moment never opens on a request already answered.
    show(null);
    if (dialog.current?.open) dialog.current.close();
  }, [route]);

  // When the open request was shown. Kept with its id, so the next one in the queue, or the same question asked again
  // with a changed sentence, never takes the time of the one before it.
  const openedAt = useRef({ id: 0, at: Infinity });
  useEffect(() => {
    const element = dialog.current;
    if (!open || open.yes !== null || !element || element.open) return;
    element.showModal();
    openedAt.current = { id: open.id, at: performance.now() };
    // Cancel first: Enter on a destructive ask never deletes by accident.
    cancel.current?.focus();
  }, [open]);

  const closeNow = () => {
    if (dialog.current?.open) dialog.current.close();
  };

  /** Closes at once; with motion and an origin, a ghost shrinks back into the origin over the live page. */
  const decide = (yes: boolean) => {
    const was = current.current;
    if (!was || was.yes !== null) return;
    show({ ...was, yes });
    const to = still ? null : growFrom(was.request.origin);
    if (to && canGhost()) {
      cancelGhostTimer();
      showGhost({ id: was.id, request: was.request, to, scrollTop: scroll.current?.scrollTop ?? 0 });
      ghostTimer.current = fallbackClose(was.id, () => shownGhost.current?.id ?? null, () => ghostDone(was.id), CLOSE_AFTER_MS);
    }
    closeNow();
  };

  /** A press on one of the two buttons. A yes too soon to be one (question.ts) does nothing: the question stays. */
  const press = (yes: boolean, event: { timeStamp: number }) => {
    if (yes && !(openedAt.current.id === current.current?.id && isAnswer(openedAt.current.at, event.timeStamp))) return;
    decide(yes);
  };

  const onClose = () => {
    const was = current.current;
    show(null);
    if (!was) return;
    // The focus goes back to the control that asked. When it is gone, the main content takes it, never the
    // page itself; the screen's own action may move it again once it has the answer.
    const back = was.request.returnTo;
    if (back instanceof HTMLElement && back.isConnected) back.focus();
    else document.getElementById('main')?.focus();
    // Whatever closed it, only the yes button says yes (confirm.ts takes the first answer only).
    was.answer(was.yes === true);
  };

  const request = open?.request;
  const grow = request && !still ? growFrom(request.origin) : null;
  const destructive = request?.tone === 'destructive';

  return (
    <>
      <m.dialog
        key={open?.id ?? 0}
        ref={dialog}
        role={destructive ? 'alertdialog' : undefined}
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onCancel={(event) => {
          // Escape is Cancel: the dialog closes at once and answers no.
          event.preventDefault();
          decide(false);
        }}
        onClose={onClose}
        onClick={(event) => {
          // A click on the backdrop lands on the dialog itself, outside its box; one on its own padding is inside.
          if (event.target !== event.currentTarget) return;
          const box = event.currentTarget.getBoundingClientRect();
          const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
          if (!inside) decide(false);
        }}
        // With no motion, the first pose is the open one: an `m` element paints `initial` before it can animate.
        initial={still ? false : (grow ?? POP)}
        animate={OPEN}
        transition={still ? { duration: 0 } : DIALOG_SPRING}
        className={BOX}
      >
        {request && (
          <m.div
            className="flex min-h-0 flex-col gap-4"
            initial={still || !grow ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={still ? { duration: 0 } : { duration: 0.18, delay: 0.12 }}
          >
            <Panel request={request} ids={{ title: titleId, body: bodyId }} cancelRef={cancel} scrollRef={scroll} onDecide={press} />
          </m.div>
        )}
      </m.dialog>
      {/* Its own keys: the dialog is keyed by the same request id while the two are both mounted. */}
      {ghost && <ConfirmGhost key={`ghost-${ghost.id}`} ghost={ghost} onDone={() => ghostDone(ghost.id)} />}
    </>
  );
}
