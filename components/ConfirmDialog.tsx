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
// out of it. A close never waits on an animation for more than a second.
//
// Every way it closes without the yes button is a no: Cancel, Escape (once or
// twice), a click on the backdrop, the dialog closed from anywhere, the screen
// left, or the host gone. The answer is given once the dialog has closed, as
// window.confirm returned only after its box was gone: the page is no longer
// inert then, so a screen can move the focus where its action leaves it.

import * as m from 'motion/react-m';
import { useReducedMotion } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import { DIALOG_SPRING } from '@/app/motion';
import { dropAll, fallbackClose, setConfirmHost, type ConfirmRequest } from '@/app/confirm';
import { useRoute } from '@/app/router';
import { strings } from '@/app/strings';
import { Button } from './ui';

const t = strings.confirm;

/** The panel's widest, as in its class: only sizes the collapsed scale, so close is enough. */
const PANEL_MAX = 440;

/** The plain pop, when there is no origin to grow from. */
const POP = { opacity: 0, x: 0, y: 0, scale: 0.96 };

/** The longest a decided dialog waits for its shrink before it closes anyway. */
const CLOSE_AFTER_MS = 1000;

interface Open {
  /** Each request mounts its own panel, so it starts from its own origin, not from where the last one ended. */
  id: number;
  request: ConfirmRequest;
  answer: (yes: boolean) => void;
  /** Set once the user decided: the panel shrinks, then the dialog closes and the answer is given. */
  yes: boolean | null;
}

/** Grow-dialog's start and end: the origin's centre against the viewport's, and a scale from its width. */
function growFrom(origin: DOMRect | null): { opacity: number; x: number; y: number; scale: number } | null {
  if (!origin || typeof window === 'undefined') return null;
  const width = Math.min(PANEL_MAX, window.innerWidth - 32);
  return {
    opacity: 0,
    x: origin.left + origin.width / 2 - window.innerWidth / 2,
    y: origin.top + origin.height / 2 - window.innerHeight / 2,
    scale: Math.min(0.9, Math.max(0.1, origin.width / width)),
  };
}

let requests = 0;

export function ConfirmHost() {
  const [open, setOpen] = useState<Open | null>(null);
  // The same, for the dialog's own events, which can fire before React has drawn the newest state.
  const current = useRef<Open | null>(null);
  const show = (next: Open | null) => {
    current.current = next;
    setOpen(next);
  };
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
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

  useEffect(() => {
    const stop = setConfirmHost((request, answer) => {
      requests += 1;
      show({ id: requests, request, answer, yes: null });
    });
    return () => {
      cancelFallback();
      stop();
    };
    // cancelFallback reads only a ref.
  }, []);

  // A screen left with an ask open: every ask is a no, and the dialog goes at once.
  const shownRoute = useRef(route);
  useEffect(() => {
    if (shownRoute.current === route) return;
    shownRoute.current = route;
    cancelFallback();
    dropAll();
    // Nothing is left to show: an ask made in the same moment never opens on a request already answered.
    show(null);
    if (dialog.current?.open) dialog.current.close();
  }, [route]);

  useEffect(() => {
    const element = dialog.current;
    if (!open || open.yes !== null || !element || element.open) return;
    element.showModal();
    // Cancel first: Enter on a destructive ask never deletes by accident.
    cancel.current?.focus();
  }, [open]);

  const closeNow = () => {
    if (dialog.current?.open) dialog.current.close();
  };

  // The decided request's fallback close, cancelled by every close (fallbackClose in app/confirm.ts).
  const fallback = useRef<(() => void) | null>(null);
  const cancelFallback = () => {
    fallback.current?.();
    fallback.current = null;
  };

  /** Shrinks back into the origin, then closes; with no motion, closes at once. */
  const decide = (yes: boolean) => {
    const was = current.current;
    if (!was || was.yes !== null) return;
    show({ ...was, yes });
    if (still || !growFrom(was.request.origin)) closeNow();
    else fallback.current = fallbackClose(was.id, () => current.current?.id ?? null, closeNow, CLOSE_AFTER_MS);
  };

  const onClose = () => {
    cancelFallback();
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
    <m.dialog
      key={open?.id ?? 0}
      ref={dialog}
      role={destructive ? 'alertdialog' : undefined}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(event) => {
        // The first Escape shrinks it like Cancel. A second one may close it at once: onClose answers no then.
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
      animate={open && open.yes === null ? { opacity: 1, x: 0, y: 0, scale: 1 } : (grow ?? POP)}
      transition={still ? { duration: 0 } : DIALOG_SPRING}
      onAnimationComplete={() => {
        if (current.current?.yes !== null && current.current?.yes !== undefined) closeNow();
      }}
      className="on-float m-auto max-h-[calc(100dvh-2*var(--gutter))] w-[min(440px,calc(100vw-2*var(--gutter)))] flex-col gap-4 overflow-hidden rounded-card p-5 open:flex"
    >
      {request && (
        <m.div
          className="flex min-h-0 flex-col gap-4"
          initial={still || !grow ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={still ? { duration: 0 } : { duration: 0.18, delay: 0.12 }}
        >
          <h2 id={titleId} className="shrink-0 type-card-title">
            {request.title}
          </h2>
          {/* A long sentence scrolls here; the buttons below never leave the screen. */}
          <div className="min-h-0 overflow-y-auto">
            <p id={bodyId} className="max-w-[68ch] whitespace-pre-line type-body">
              {request.body}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            <Button ref={cancel} onClick={() => decide(false)}>
              {request.keep ?? t.cancel}
            </Button>
            <Button variant={destructive ? 'destructive' : 'primary'} onClick={() => decide(true)}>
              {request.confirm}
            </Button>
          </div>
        </m.div>
      )}
    </m.dialog>
  );
}
