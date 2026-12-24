// A short message with an Undo button, shown for 10 seconds after a move
// (FR-6.13). The time stops while the pointer is over it or focus is inside it,
// so nobody is rushed (WCAG 2.2.1). Escape closes it.
//
// `float` (the boards) stands over the page. `inline` (the Saved CV card in
// edit mode) sits in the card's own flow, so it is reached from the CV it
// changed; with `focusUndo` its Undo button takes the focus when it shows, so a
// keyboard user can always reach it in time, and the time holds while there. A
// user who went on while a slow change saved keeps the focus they have
// (app/said.ts), and the time runs.

import { RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { focusAndShow } from '@/app/said';
import { Button, cx, IconButton } from './ui';

const SHOWN_MS = 10_000;

export function UndoToast({
  message,
  undoLabel,
  dismissLabel,
  onUndo,
  onClose,
  onDismiss = onClose,
  placement = 'float',
  focusUndo = false,
  pressedIn,
}: {
  message: string;
  undoLabel: string;
  dismissLabel: string;
  onUndo: () => void;
  /** The time ran out, or the toast was dismissed. */
  onClose: () => void;
  /** The user closed it (the X or Escape). Defaults to onClose. */
  onDismiss?: () => void;
  placement?: 'float' | 'inline';
  focusUndo?: boolean;
  /** With `focusUndo`: the control that was pressed, or its row. */
  pressedIn?: Element | null;
}) {
  const [paused, setPaused] = useState(false);
  const left = useRef(SHOWN_MS);
  const box = useRef<HTMLDivElement>(null);
  const undo = useRef<HTMLButtonElement>(null);

  // Count down only while not paused, and keep what's left across pauses.
  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = setTimeout(onClose, left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started;
    };
  }, [paused, onClose]);

  // Only when it first shows: a later render never takes the focus back.
  const focusOnShow = useRef(focusUndo ? { pressedIn } : null);
  useEffect(() => {
    if (focusOnShow.current) focusAndShow(undo.current, box.current, focusOnShow.current.pressedIn);
  }, []);

  return (
    <div
      ref={box}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(box.current?.contains(document.activeElement) ?? false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!box.current?.contains(event.relatedTarget as Node | null)) setPaused(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onDismiss();
      }}
      className={cx(
        'on-inverse flex items-center gap-3 rounded-pill py-2 pr-2 pl-5',
        placement === 'float' ? 'shadow-float fixed inset-x-gutter bottom-[calc(64px+var(--gutter))] z-40 mx-auto max-w-[480px] lg:bottom-gutter' : 'w-full',
      )}
    >
      <p className="min-w-0 flex-1 type-body">{message}</p>
      <Button ref={undo} icon={RotateCcw} onClick={onUndo}>
        {undoLabel}
      </Button>
      <IconButton icon={X} label={dismissLabel} onClick={onDismiss} />
    </div>
  );
}
