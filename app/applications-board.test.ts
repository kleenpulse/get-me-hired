import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APPLICATION_MOVES, APPLICATION_STATUSES, APPLICATIONS_CSV_HEADER, moveApplication, writeApplicationsCsv, type ApplicationRow, type ApplicationStatus } from '@/core/applications';
import { BOARD_STATUSES, boardView, canDrag, DRAG_TYPE, droppedApplication, isClosed, matchesSearch, moveIn, moveOptions, nextActionLine, undoMoveIn } from './applications-board';
import { emptyData, type AppApplication, type AppData } from './data';
import { strings } from './strings';

// Invented companies and roles.
const TODAY = '2026-12-03';
const ACME = '2026-12-01-acme-frontend-engineer';
const BIRCH = '2026-12-02-birch-designer';
const CEDAR = '2026-12-03-cedar-data-engineer';
const blank = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((column) => [column, ''])) as ApplicationRow;
const app = (folder: string, change: Partial<ApplicationRow> = {}, notes?: string): AppApplication => ({
  row: { ...blank, created_on: folder.slice(0, 10), company: 'Acme', role: 'Frontend engineer', status: 'draft', ats: 'unknown', folder, ...change },
  extraFields: [],
  needsReview: [],
  ...(notes === undefined ? {} : { notes }),
});
const withApps = (...applications: AppApplication[]): AppData => ({ ...emptyData(), applications });
const csv = (data: AppData) => writeApplicationsCsv(data.applications ?? []);
const b = strings.applications.board;
/** Every status the app knows, and one it doesn't (a row from a file). */
const EVERY_STATUS: string[] = [...APPLICATION_STATUSES, 'hired'];

describe('the board’s columns', () => {
  it('is one column per open status, in §8.4’s order, all six even when empty', () => {
    expect(boardView([]).columns.map((column) => column.status)).toEqual(['draft', 'ready', 'applied', 'reply', 'interview', 'offer']);
    expect(BOARD_STATUSES.filter(isClosed)).toEqual([]);
    expect(APPLICATION_STATUSES.filter((status) => !isClosed(status))).toEqual([...BOARD_STATUSES]);
  });

  it('places each open application once, under its status, newest first', () => {
    const view = boardView([app(ACME), app(BIRCH, { company: 'Birch', status: 'applied' }), app(CEDAR, { company: 'Cedar' })]);
    expect(view.columns.find((column) => column.status === 'draft')?.tiles.map((tile) => tile.application.row.company)).toEqual(['Cedar', 'Acme']);
    expect(view.columns.find((column) => column.status === 'applied')?.tiles.map((tile) => tile.application.row.company)).toEqual(['Birch']);
    expect(view.columns.flatMap((column) => column.tiles)).toHaveLength(3);
    expect(view).toMatchObject({ closed: 0, unknown: 0 });
  });

  it('gives a closed application no column, and counts it apart from a status the app doesn’t know', () => {
    const rows = EVERY_STATUS.map((status, at) => app(`2026-12-01-acme-role-${at}`, { status }));
    const view = boardView(rows);
    expect(view.columns.map((column) => column.tiles.length)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(view.closed).toBe(4);
    expect(view.unknown).toBe(1);
    // Every application is on the board or counted, never both and never lost.
    expect(view.columns.flatMap((column) => column.tiles).length + view.closed + view.unknown).toBe(rows.length);
  });

  it('shows and counts only what the search picks', () => {
    const rows = [app(ACME), app(BIRCH, { company: 'Birch', role: 'Designer', status: 'rejected' }), app(CEDAR, { company: 'Cedar', role: 'Data engineer', status: 'applied' })];
    const view = boardView(rows, (row) => matchesSearch(row, 'engineer'));
    expect(view.columns.flatMap((column) => column.tiles).map((tile) => tile.application.row.company)).toEqual(['Acme', 'Cedar']);
    expect(view.closed).toBe(0);
    expect(matchesSearch(rows[1]!.row, '  BIRCH des ')).toBe(true);
    expect(matchesSearch(rows[1]!.row, 'designer birch')).toBe(false);
    expect(matchesSearch(rows[1]!.row, '')).toBe(true);
  });

  it('a later row on a shared folder gets a tile that does nothing, also when the search hides the first', () => {
    const rows = [app(BIRCH, { company: 'Birch' }), app(BIRCH, { company: 'Birch', role: 'Designer' }), app(ACME)];
    const tiles = (view: ReturnType<typeof boardView>) => view.columns.flatMap((column) => column.tiles).map((tile) => [tile.application.row.role, tile.acts]);
    expect(tiles(boardView(rows))).toEqual([
      ['Frontend engineer', true],
      ['Designer', false],
      ['Frontend engineer', true],
    ]);
    expect(tiles(boardView(rows, (row) => row.role === 'Designer'))).toEqual([['Designer', false]]);
    expect(canDrag({ application: rows[1]!, acts: false })).toBe(false);
  });
});

describe('what a tile may do is §8.4, no more and no less', () => {
  it('the menu offers exactly the moves moveApplication accepts, for every status and one the app doesn’t know', () => {
    for (const status of EVERY_STATUS) {
      const row = app(ACME, { status }).row;
      const accepted = APPLICATION_STATUSES.filter((to) => moveApplication(row, to, TODAY).kind === 'ok');
      expect([...moveOptions(row)].sort()).toEqual([...accepted].sort());
    }
    expect(moveOptions({ status: 'hired' })).toEqual([]);
    expect(moveOptions({ status: 'offer' })).toEqual([]);
  });

  it('a drop lands only where moveApplication accepts the move, for every status and every column', () => {
    for (const status of EVERY_STATUS) {
      const applications = [app(ACME, { status })];
      for (const column of EVERY_STATUS) {
        const landed = droppedApplication([DRAG_TYPE], ACME, applications, column);
        const accepted = (BOARD_STATUSES as readonly string[]).includes(column) && moveApplication(applications[0]!.row, column as ApplicationStatus, TODAY).kind === 'ok';
        expect(landed !== null, `${status} to ${column}`).toBe(accepted);
      }
    }
  });

  it('a drag can never close an application: no closed status is a column to drop on', () => {
    for (const status of APPLICATION_STATUSES) {
      for (const closed of APPLICATION_STATUSES.filter(isClosed)) expect(droppedApplication([DRAG_TYPE], ACME, [app(ACME, { status })], closed)).toBeNull();
    }
    // Every move between two columns goes forward, except ready back to draft.
    const backward = BOARD_STATUSES.flatMap((from) => APPLICATION_MOVES[from].filter((to) => (BOARD_STATUSES as readonly string[]).indexOf(to) > -1 && BOARD_STATUSES.indexOf(to as never) < BOARD_STATUSES.indexOf(from)).map((to) => `${from}>${to}`));
    expect(backward).toEqual(['ready>draft']);
  });

  it('ignores what is not one of this board’s tiles', () => {
    const applications = [app(ACME, { status: 'ready' })];
    expect(droppedApplication([DRAG_TYPE], ACME, applications, 'applied')?.row.folder).toBe(ACME);
    expect(droppedApplication(['text/plain', 'text/uri-list'], ACME, applications, 'applied')).toBeNull();
    expect(droppedApplication(['Files'], ACME, applications, 'applied')).toBeNull();
    // The lead Board's own tiles are another type.
    expect(droppedApplication(['application/x-get-me-hired-lead'], ACME, applications, 'applied')).toBeNull();
    expect(droppedApplication([DRAG_TYPE], '', applications, 'applied')).toBeNull();
    expect(droppedApplication([DRAG_TYPE], BIRCH, applications, 'applied')).toBeNull();
    // Its own column, and a column it can't move to.
    expect(droppedApplication([DRAG_TYPE], ACME, applications, 'ready')).toBeNull();
    expect(droppedApplication([DRAG_TYPE], ACME, applications, 'offer')).toBeNull();
  });

  it('a tile can be dragged only when it acts and has a column to go to', () => {
    expect(canDrag({ application: app(ACME, { status: 'applied' }), acts: true })).toBe(true);
    expect(canDrag({ application: app(ACME, { status: 'offer' }), acts: true })).toBe(false);
    expect(canDrag({ application: app(ACME, { status: 'hired' }), acts: true })).toBe(false);
    expect(canDrag({ application: app(ACME, { status: 'applied' }), acts: false })).toBe(false);
  });

  it('on a shared folder a drop names the folder, and the first row is the one it gives', () => {
    const applications = [app(BIRCH, { status: 'ready', role: 'First' }), app(BIRCH, { status: 'draft', role: 'Later' })];
    expect(droppedApplication([DRAG_TYPE], BIRCH, applications, 'applied')?.row.role).toBe('First');
    // The later row's own move (draft to ready) is never read from the folder: ready is the first row's own column.
    expect(droppedApplication([DRAG_TYPE], BIRCH, applications, 'ready')).toBeNull();
  });
});

describe('a move in the data', () => {
  const data = withApps(app(ACME, { status: 'ready' }, 'My notes'), app(BIRCH, { company: 'Birch' }), app(CEDAR, { company: 'Cedar', status: 'applied', applied_on: '2026-12-01' }));

  it('changes only the one row, and gives the record of it from the data’s own row', () => {
    const before = csv(data);
    const moved = moveIn(data, ACME, 'applied', TODAY);
    expect(moved.result).toMatchObject({ kind: 'ok', record: { folder: ACME, company: 'Acme', before: { status: 'ready', applied_on: '' }, after: { status: 'applied', applied_on: TODAY } } });
    expect(moved.data.applications?.[0]).toMatchObject({ notes: 'My notes', row: { status: 'applied', applied_on: TODAY } });
    expect(moved.data.applications?.slice(1)).toEqual(data.applications?.slice(1));
    // The data passed in is not changed.
    expect(csv(data)).toBe(before);
  });

  it('refuses a folder with no row, and a move §8.4 doesn’t have, and then changes nothing', () => {
    const gone = moveIn(data, '2026-12-09-nobody-role', 'ready', TODAY);
    expect(gone.result).toEqual({ kind: 'refused', reason: strings.applications.gone });
    expect(gone.data).toBe(data);
    const wrong = moveIn(data, BIRCH, 'applied', TODAY);
    expect(wrong.result.kind).toBe('refused');
    expect(wrong.data).toBe(data);
  });

  it('on a shared folder moves the first row and never the later one', () => {
    const shared = withApps(app(BIRCH, { role: 'First' }), app(BIRCH, { role: 'Later' }));
    const moved = moveIn(shared, BIRCH, 'ready', TODAY);
    expect(moved.data.applications?.map((application) => [application.row.role, application.row.status])).toEqual([
      ['First', 'ready'],
      ['Later', 'draft'],
    ]);
    expect(moved.data.applications?.[1]).toBe(shared.applications?.[1]);
  });
});

describe('undoing a move in the data', () => {
  const data = withApps(app(ACME, { status: 'ready' }, 'My notes'), app(BIRCH, { company: 'Birch' }), app(CEDAR, { company: 'Cedar', status: 'applied', applied_on: '2026-12-01' }));
  const made = (from: AppData, folder: string, to: ApplicationStatus) => {
    const moved = moveIn(from, folder, to, TODAY);
    if (moved.result.kind !== 'ok') throw new Error(moved.result.reason);
    return { data: moved.data, record: moved.result.record };
  };

  it('gives the whole file back byte for byte, for every move §8.4 allows, with the other rows untouched', () => {
    for (const status of APPLICATION_STATUSES) {
      for (const to of APPLICATION_MOVES[status]) {
        const start = withApps(app(BIRCH, { company: 'Birch' }), app(ACME, { status, applied_on: status === 'draft' || status === 'ready' ? '' : '2026-11-25', next_action_on: '2026-12-20' }), app(CEDAR, { company: 'Cedar' }));
        const moved = made(start, ACME, to);
        expect(csv(moved.data)).not.toBe(csv(start));
        const undone = undoMoveIn(moved.data, moved.record);
        expect(undone.result, `${status} to ${to}`).toBe('undone');
        expect(csv(undone.data)).toBe(csv(start));
        expect(undone.data.applications?.[0]).toBe(start.applications?.[0]);
        expect(undone.data.applications?.[2]).toBe(start.applications?.[2]);
      }
    }
  });

  it('keeps the notes on the entry and what was marked for a look', () => {
    const start = withApps({ ...app(ACME, { status: 'ready' }, 'My notes'), needsReview: ['bad-date'] });
    const moved = made(start, ACME, 'applied');
    expect(undoMoveIn(moved.data, moved.record).data.applications?.[0]).toEqual(start.applications?.[0]);
  });

  it('says "gone" when the application was removed since, and changes nothing', () => {
    const moved = made(data, ACME, 'applied');
    const removed: AppData = { ...moved.data, applications: (moved.data.applications ?? []).slice(1) };
    expect(undoMoveIn(removed, moved.record)).toEqual({ data: removed, result: 'gone' });
  });

  it('says "changed" after a second move, and changes nothing', () => {
    const first = made(data, ACME, 'applied');
    const second = made(first.data, ACME, 'reply');
    const undone = undoMoveIn(second.data, first.record);
    expect(undone.result).toBe('changed');
    expect(undone.data).toBe(second.data);
    // The second move's own record still undoes it.
    expect(csv(undoMoveIn(second.data, second.record).data)).toBe(csv(first.data));
  });

  it('says "changed" when one of the four move cells was edited since', () => {
    const moved = made(data, ACME, 'applied');
    for (const cell of ['status', 'applied_on', 'outcome', 'outcome_on'] as const) {
      const edited: AppData = { ...moved.data, applications: (moved.data.applications ?? []).map((known, at) => (at === 0 ? { ...known, row: { ...known.row, [cell]: 'x' } } : known)) };
      expect(undoMoveIn(edited, moved.record).result).toBe('changed');
    }
  });

  it('never lands on another application that now sits first on the folder (a file read in since)', () => {
    const moved = made(data, ACME, 'applied');
    // Another application under the same folder name, with the very same four cells the move left.
    const other = app(ACME, { company: 'Mallory', status: 'applied', applied_on: TODAY });
    const swapped: AppData = { ...moved.data, applications: [other, ...(moved.data.applications ?? [])] };
    const undone = undoMoveIn(swapped, moved.record);
    expect(undone.result).toBe('changed');
    expect(undone.data).toBe(swapped);
  });

  it('keeps a next-action date set since the move', () => {
    const moved = made(data, ACME, 'applied');
    const dated: AppData = { ...moved.data, applications: (moved.data.applications ?? []).map((known, at) => (at === 0 ? { ...known, row: { ...known.row, next_action_on: '2026-12-20' } } : known)) };
    expect(undoMoveIn(dated, moved.record).data.applications?.[0]?.row).toMatchObject({ status: 'ready', applied_on: '', next_action_on: '2026-12-20' });
  });
});

describe('the next-action line, shared by the list and the board', () => {
  it('is in words for an open application, and none for a closed one or a cell that is no date', () => {
    expect(nextActionLine(app(ACME, { next_action_on: TODAY }).row, TODAY)).toEqual({ words: strings.applications.nextAction.card.today, due: true });
    expect(nextActionLine(app(ACME, { next_action_on: '2026-12-01' }).row, TODAY)?.due).toBe(true);
    expect(nextActionLine(app(ACME, { next_action_on: '2026-12-20' }).row, TODAY)?.due).toBe(false);
    expect(nextActionLine(app(ACME).row, TODAY)).toBeNull();
    expect(nextActionLine(app(ACME, { next_action_on: 'soon' }).row, TODAY)).toBeNull();
    expect(nextActionLine(app(ACME, { status: 'rejected', next_action_on: TODAY }).row, TODAY)).toBeNull();
  });
});

describe('the board’s words', () => {
  it('counts what is not on the board, with a status the app doesn’t know said in its own words', () => {
    expect(b.offBoard(1, 0)).toBe('1 closed application is not on the board. It is in the list.');
    expect(b.offBoard(3, 0)).toBe('3 closed applications are not on the board. They are in the list.');
    expect(b.offBoard(0, 1)).toBe('1 application has a status the app doesn’t know, so it has no column. It is in the list.');
    expect(b.offBoard(2, 2)).toBe('2 closed applications are not on the board. 2 applications have a status the app doesn’t know, so they have no column. They are in the list.');
    // Not the words of a row marked for a look, which a tile on the board can carry too.
    expect(b.offBoard(0, 1)).not.toContain('look');
  });

  it('offers dragging only where a tile can be dragged', () => {
    expect(b.intro).toContain('drag');
    expect(b.introMenuOnly).not.toContain('drag');
    const source = readFileSync('app/screens/ApplicationsBoard.tsx', 'utf8');
    expect(source).toContain('{wide ? b.intro : b.introMenuOnly}');
  });

  it('a tile that can’t be dragged starts no drag, so words dragged out of it move nothing', () => {
    const source = readFileSync('app/screens/ApplicationsBoard.tsx', 'utf8');
    const start = source.slice(source.indexOf('onDragStart={'), source.indexOf('onDragEnd={'));
    expect(start.indexOf('if (!drag) return;')).toBeGreaterThan(-1);
    expect(start.indexOf('if (!drag) return;')).toBeLessThan(start.indexOf('setData(DRAG_TYPE'));
    expect(start.indexOf('if (!drag) return;')).toBeLessThan(start.indexOf('onDragChange('));
  });

  it('the menu speaks the open application’s own words for each move', () => {
    const source = readFileSync('app/screens/ApplicationsBoard.tsx', 'utf8');
    expect(source).toContain('moves.map((to) => ({ value: to, label: t.moves[to] }))');
    // The column a drag is over, and the drop itself, both ask the one rule.
    expect(source.match(/droppedApplication\(/g)).toHaveLength(2);
  });
});
