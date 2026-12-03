// The Applications board (FR-19.3, DESIGN.md "Applications"): open applications in one column per status.
// An application moves by its "Move to" menu, which works by keyboard and on phones, or on wide screens by
// dragging its tile to a column. Either way the move is one of §8.4's, made only on the user's action (§8.5),
// and it can be undone for 10 seconds (undoMove in core/applications.ts). Closed applications have no
// column: one line counts them and says they are in the list.

import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { Select } from '@/components/Select';
import { UndoToast } from '@/components/UndoToast';
import { Card, cx } from '@/components/ui';
import type { ApplicationStatus, MoveRecord } from '@/core/applications';
import { BOARD_STATUSES, boardView, canDrag, DRAG_TYPE, droppedApplication, isClosed, isStatus, matchesSearch, moveOptions, nextActionLine, type BoardStatus, type BoardTile } from '../applications-board';
import type { AppApplication } from '../data';
import { shortDate } from '../format';
import { useApp } from '../state';
import { strings } from '../strings';

const t = strings.applications;
const b = t.board;

/** Dragging needs a pointer and room for columns side by side: wide screens only, as on the lead Board. */
const WIDE = '(min-width: 768px)';

function subscribeWide(onChange: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

const nameOf = (application: AppApplication): string => `${application.row.company || '—'}, ${application.row.role || '—'}`;
const statusName = (status: string): string => (isStatus(status) ? t.statuses[status] : status);

function Tile({
  tile,
  today,
  draggable,
  dragging,
  busy,
  onOpen,
  onMove,
  onDragChange,
}: {
  tile: BoardTile;
  today: string;
  /** False under 768px, where the board is a list and the menu is the way to move. */
  draggable: boolean;
  dragging: boolean;
  busy: boolean;
  onOpen: () => void;
  onMove: (to: ApplicationStatus) => void;
  onDragChange: (folder: string | null) => void;
}) {
  const { application, acts } = tile;
  const { row } = application;
  const moves = acts ? moveOptions(row) : [];
  const next = nextActionLine(row, today);
  const drag = draggable && canDrag(tile);
  return (
    // Dragging is a shortcut for a pointer on wide screens. The "Move to" menu does the same moves by
    // keyboard and on phones, and is on every tile that can move.
    <li
      draggable={drag}
      onDragStart={(event) => {
        // Words selected inside a tile can be dragged too. On a tile that can't be dragged that is no move:
        // by folder it would land on the first row, which is another application.
        if (!drag) return;
        event.dataTransfer.setData(DRAG_TYPE, row.folder);
        event.dataTransfer.effectAllowed = 'move';
        onDragChange(row.folder);
      }}
      onDragEnd={() => onDragChange(null)}
      className={cx('flex flex-col gap-2.5 rounded-tile bg-background p-3.5', drag && 'cursor-grab active:cursor-grabbing', dragging && 'opacity-60')}
    >
      <div className="flex min-w-0 flex-col">
        {acts ? (
          <button type="button" data-board-open={row.folder} onClick={onOpen} className="cursor-pointer text-left underline-offset-4 type-body-strong hover:underline">
            {row.company || '—'}
          </button>
        ) : (
          <span className="type-body-strong">{row.company || '—'}</span>
        )}
        <span className="text-ink-2 type-small">{row.role || '—'}</span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-ink-2 type-small">{t.started(shortDate(row.created_on))}</span>
        {next && <span className={cx('type-small', !next.due && 'text-ink-2')}>{next.words}</span>}
        {application.needsReview.length > 0 && <span className="text-ink-2 type-small">{t.needsReview}</span>}
      </div>
      {!acts ? (
        <p className="text-ink-2 type-small">{b.shared}</p>
      ) : (
        moves.length > 0 &&
        isStatus(row.status) && (
          <div className="flex flex-col gap-1">
            <span aria-hidden className="text-ink-2 type-small">
              {b.moveTo}
            </span>
            {/* The status it has now, by name, then only §8.4's moves from it, in the open application's own words. */}
            <Select<ApplicationStatus>
              label={b.moveToFor(nameOf(application))}
              value={row.status}
              options={[{ value: row.status, label: t.statuses[row.status] }, ...moves.map((to) => ({ value: to, label: t.moves[to] }))]}
              onChange={(to) => {
                if (to !== row.status) onMove(to);
              }}
              disabled={busy}
              className="w-full"
            />
          </div>
        )
      )}
    </li>
  );
}

export function ApplicationsBoard({
  applications,
  search,
  onOpen,
  onSaid,
}: {
  /** Every application, in the data's order: the board works out which row is first on its folder from all of them. */
  applications: AppApplication[];
  /** The home's search, which picks what the board shows. The list's status filter is not used here. */
  search: string;
  onOpen: (folder: string) => void;
  /** A refusal, said in the home's status line, where it can be seen. Empty words clear the line. */
  onSaid: (message: string) => void;
}) {
  const { actions, today } = useApp();
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches);
  const root = useRef<HTMLDivElement>(null);
  const offBoard = useRef<HTMLParagraphElement>(null);
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [dragFolder, setDragFolder] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<BoardStatus | null>(null);
  const [lastMove, setLastMove] = useState<{ id: number; record: MoveRecord; name: string; to: ApplicationStatus } | null>(null);
  const moveCount = useRef(0);

  const view = boardView(applications, (row) => matchesSearch(row, search));

  /** After a move the tile is in another place: the focus follows it, or goes to the line that says where it went. */
  const followTile = useCallback((folder: string) => {
    requestAnimationFrame(() => {
      const open = [...(root.current?.querySelectorAll<HTMLElement>('[data-board-open]') ?? [])].find((button) => button.dataset.boardOpen === folder);
      (open ?? offBoard.current)?.focus();
    });
  }, []);

  const move = async (application: AppApplication, to: ApplicationStatus) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    const result = await actions.moveApplication(application.row.folder, to).finally(() => {
      working.current = false;
      setBusy(false);
    });
    if (result.kind !== 'ok') return onSaid(result.reason);
    const name = nameOf(application);
    // An older refusal no longer speaks for what is on the screen.
    onSaid('');
    moveCount.current += 1;
    // A new move takes the toast: the one before it can no longer be undone.
    setLastMove({ id: moveCount.current, record: result.record, name, to });
    setAnnouncement([b.moved(name, t.statuses[to]), isClosed(to) ? b.leftBoard : ''].filter(Boolean).join(' '));
    followTile(application.row.folder);
  };

  const undo = async () => {
    const last = lastMove;
    if (!last || working.current) return;
    working.current = true;
    const result = await actions.undoApplicationMove(last.record).finally(() => {
      working.current = false;
    });
    // Not saved: the toast stays, so Undo can be tried again.
    if (result === 'not-saved') return onSaid(t.notSaved);
    setLastMove(null);
    if (result === 'changed') return onSaid(b.cantUndo(last.name));
    if (result === 'gone') return onSaid(t.gone);
    onSaid('');
    setAnnouncement(b.undone(last.name, statusName(last.record.before.status)));
    followTile(last.record.folder);
  };

  // The toast went (its time ran out, Dismiss or Escape). If the focus was in it, it follows the tile.
  const folderOfLast = lastMove?.record.folder ?? null;
  const closeToast = useCallback(() => {
    setLastMove(null);
    requestAnimationFrame(() => {
      if (folderOfLast !== null && (document.activeElement === null || document.activeElement === document.body)) followTile(folderOfLast);
    });
  }, [folderOfLast, followTile]);

  return (
    <div ref={root} className="flex flex-col gap-gutter">
      <p className="max-w-[68ch] px-2 text-ink-2 type-small">{wide ? b.intro : b.introMenuOnly}</p>
      {/* Screen readers hear where an application went. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <div className="flex flex-col gap-gutter md:flex-row md:items-start md:overflow-x-auto md:pb-2">
        {view.columns.map(({ status, tiles }) => (
          <Card
            key={status}
            // Lilac means "selected by you": the column a dragged application would land in.
            tone={dropOn === status ? 'lilac' : 'plain'}
            aria-labelledby={`applications-column-${status}`}
            onDragOver={(event) => {
              // Only a column §8.4 lets this application move to takes the drop.
              if (!wide || !dragFolder || !droppedApplication(event.dataTransfer.types, dragFolder, applications, status)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              if (dropOn !== status) setDropOn(status);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropOn(null);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDropOn(null);
              setDragFolder(null);
              const types = [...event.dataTransfer.types];
              const application = droppedApplication(types, types.includes(DRAG_TYPE) ? event.dataTransfer.getData(DRAG_TYPE) : '', applications, status);
              // The same move as the menu's.
              if (application) void move(application, status);
            }}
            className="flex flex-col gap-3 transition-colors duration-150 md:w-[300px] md:shrink-0"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 id={`applications-column-${status}`} className="type-card-title">
                {t.statuses[status]}
              </h2>
              <span className="text-ink-2 type-readout">{b.count(tiles.length)}</span>
            </div>
            {status === 'ready' && <p className="text-ink-2 type-small">{t.readyNote}</p>}
            {tiles.length === 0 ? (
              <p className="text-ink-2 type-small">{b.emptyColumn}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {tiles.map((tile) => (
                  <Tile
                    key={`${tile.application.row.folder}|${tile.application.row.created_on}|${tile.application.row.company}|${tile.application.row.role}`}
                    tile={tile}
                    today={today}
                    draggable={wide}
                    dragging={tile.acts && dragFolder === tile.application.row.folder}
                    busy={busy}
                    onOpen={() => onOpen(tile.application.row.folder)}
                    onMove={(to) => void move(tile.application, to)}
                    onDragChange={setDragFolder}
                  />
                ))}
              </ul>
            )}
          </Card>
        ))}
      </div>
      {view.closed + view.unknown > 0 && (
        <p ref={offBoard} tabIndex={-1} className="px-2 text-ink-2 type-small outline-none">
          {b.offBoard(view.closed, view.unknown)}
        </p>
      )}

      {lastMove && (
        <UndoToast
          // A new toast for each move, with its own 10 seconds.
          key={lastMove.id}
          message={b.moved(lastMove.name, t.statuses[lastMove.to])}
          undoLabel={b.undo}
          dismissLabel={b.dismiss}
          onUndo={() => void undo()}
          onClose={closeToast}
        />
      )}
    </div>
  );
}
