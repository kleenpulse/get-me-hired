// The Applications board (FR-19.3): which column an application sits in, what its tile may do, and what a
// drop on a column should do. Pulled out of the screen so the rules can be tested: a column also receives
// text, links and files dragged in from other pages and apps, and those must change nothing.
//
// Every move here is one of §8.4's, so the board can never make a move the open application's buttons
// couldn't. Every action is by folder name, as in the rest of the screen, and the first row on a folder is the
// one it lands on: a later row on a shared folder (from a file only) gets a tile that does nothing.

import {
  APPLICATION_MOVES,
  APPLICATION_STATUSES,
  moveApplication,
  moveRecord,
  nextAction,
  undoMove,
  type ApplicationRow,
  type ApplicationStatus,
  type MoveRecord,
  type MoveResult,
} from '@/core/applications';
import type { AppApplication, AppData } from './data';
import { datedDay } from './format';
import { strings } from './strings';

/** The board's columns: the open statuses, in §8.4's order. A closed application has no column. */
export const BOARD_STATUSES = ['draft', 'ready', 'applied', 'reply', 'interview', 'offer'] as const satisfies readonly ApplicationStatus[];
export type BoardStatus = (typeof BOARD_STATUSES)[number];

const CLOSED = new Set<string>(['rejected', 'no-reply', 'withdrawn', 'skipped']);

export const isStatus = (value: string): value is ApplicationStatus => (APPLICATION_STATUSES as readonly string[]).includes(value);
/** Closed: rejected, no reply, withdrawn or skipped. An offer is an end, and still open. */
export const isClosed = (status: string): boolean => CLOSED.has(status);
const isBoardStatus = (value: string): value is BoardStatus => (BOARD_STATUSES as readonly string[]).includes(value);

/** The drag data type of a board tile. Anything dragged without it is ignored. */
export const DRAG_TYPE = 'application/x-get-me-hired-application';

/** Where the user may move this row (§8.4). Nowhere from a status the app doesn't know. */
export function moveOptions(row: Pick<ApplicationRow, 'status'>): readonly ApplicationStatus[] {
  return isStatus(row.status) ? APPLICATION_MOVES[row.status] : [];
}

/** The search of both views: the typed words, as one phrase, in the company and role. */
export function matchesSearch(row: Pick<ApplicationRow, 'company' | 'role'>, search: string): boolean {
  const words = search.trim().toLowerCase();
  return !words || `${row.company} ${row.role}`.toLowerCase().includes(words);
}

/**
 * A card's next-action line (FR-19.7), or null when there is none to show: no date, a closed application
 * (its date is kept, not shown), or a cell from a file that is no date, which the card's "Needs a look" covers.
 */
export function nextActionLine(row: ApplicationRow, today: string): { words: string; due: boolean } | null {
  if (isClosed(row.status)) return null;
  const card = strings.applications.nextAction.card;
  const next = nextAction(row, today);
  if (next.kind === 'ahead') return { words: card.ahead(datedDay(next.day, today)), due: false };
  if (next.kind === 'today') return { words: card.today, due: true };
  if (next.kind === 'past') return { words: card.past(datedDay(next.day, today)), due: true };
  return null;
}

export interface BoardTile {
  application: AppApplication;
  /** False for a later row on a shared folder: an action by folder would land on the first row, so this tile has none. */
  acts: boolean;
}

export interface BoardColumn {
  status: BoardStatus;
  tiles: BoardTile[];
}

export interface BoardView {
  /** One column per open status, always all six, each newest first. */
  columns: BoardColumn[];
  /** Applications with a closed status: not on the board. */
  closed: number;
  /** Applications whose status the app doesn't know (from a file): not on the board. */
  unknown: number;
}

/**
 * The board for these applications, of which only the ones `shown` picks are placed or counted. Which row is
 * first on its folder is worked out over all of them, so a search never makes a later row act.
 */
export function boardView(applications: readonly AppApplication[], shown: (row: ApplicationRow) => boolean = () => true): BoardView {
  const columns: BoardColumn[] = BOARD_STATUSES.map((status) => ({ status, tiles: [] }));
  const seen = new Set<string>();
  let closed = 0;
  let unknown = 0;
  for (const application of applications) {
    const { row } = application;
    const acts = !seen.has(row.folder);
    seen.add(row.folder);
    if (!shown(row)) continue;
    if (isBoardStatus(row.status)) columns[BOARD_STATUSES.indexOf(row.status)]!.tiles.unshift({ application, acts });
    else if (isClosed(row.status)) closed += 1;
    else unknown += 1;
  }
  return { columns, closed, unknown };
}

/**
 * The application to move, or null when the drop should do nothing: it isn't one of this board's tiles, no
 * application is on that folder, or §8.4 has no move from its status to that column (its own column included).
 * The application is the first row on the folder, the one a move by folder changes.
 */
export function droppedApplication(types: readonly string[], folder: string, applications: readonly AppApplication[], status: string): AppApplication | null {
  if (!types.includes(DRAG_TYPE) || !folder) return null;
  const application = applications.find((entry) => entry.row.folder === folder);
  if (!application || !isBoardStatus(status)) return null;
  return moveOptions(application.row).includes(status) ? application : null;
}

/** Whether a tile can be dragged at all: it acts, and §8.4 gives it a move to some column. */
export function canDrag(tile: BoardTile): boolean {
  return tile.acts && moveOptions(tile.application.row).some(isBoardStatus);
}

/** What moving an application gave: the moved row with the record to undo it by, or why it was refused. */
export type ApplicationMoved = (Extract<MoveResult, { kind: 'ok' }> & { record: MoveRecord }) | Extract<MoveResult, { kind: 'refused' }>;

/**
 * Moves the first application on `folder` by §8.4's rules, in the data given (the newest, in a save). Only
 * that one row changes. A move that was made carries its record, taken from the row as it was here, not
 * from what a screen showed. The data passed in is not changed.
 */
export function moveIn(data: AppData, folder: string, to: ApplicationStatus, today: string): { data: AppData; result: ApplicationMoved } {
  const applications = data.applications ?? [];
  const index = applications.findIndex((application) => application.row.folder === folder);
  const application = applications[index];
  if (!application) return { data, result: { kind: 'refused', reason: strings.applications.gone } };
  const result = moveApplication(application.row, to, today);
  if (result.kind !== 'ok') return { data, result };
  return {
    data: { ...data, applications: applications.map((known, at) => (at === index ? { ...known, row: result.row } : known)) },
    result: { ...result, record: moveRecord(application.row, result.row) },
  };
}

/**
 * Undoes one move in the data given (§8.5, undoMove): on the first row on the record's folder, and only
 * while that is the row the move was made on and still as the move left it. "changed" when it moved again or
 * was changed since, "gone" when no row is on that folder. Only that one row changes, and only its four move
 * cells. The data passed in is not changed.
 */
export function undoMoveIn(data: AppData, record: MoveRecord): { data: AppData; result: 'undone' | 'changed' | 'gone' } {
  const applications = data.applications ?? [];
  const index = applications.findIndex((application) => application.row.folder === record.folder);
  const application = applications[index];
  if (!application) return { data, result: 'gone' };
  const back = undoMove(application.row, record);
  if (!back) return { data, result: 'changed' };
  return { data: { ...data, applications: applications.map((known, at) => (at === index ? { ...known, row: back } : known)) }, result: 'undone' };
}
