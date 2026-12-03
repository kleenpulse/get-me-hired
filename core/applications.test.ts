import { describe, expect, it } from 'vitest';
import {
  APPLICATION_MOVES,
  APPLICATION_STATUSES,
  APPLICATIONS_CSV_HEADER,
  applicationFolder,
  applicationLeadKey,
  duplicateWarnings,
  hasBadDate,
  MOVE_CELLS,
  moveApplication,
  moveRecord,
  nextAction,
  noReplySuggestions,
  parseApplicationsCsv,
  setNextAction,
  undoMove,
  writeApplicationsCsv,
  type ApplicationReview,
  type ApplicationRow,
} from './applications';
import { leadKey } from './lead-key';

// Invented companies and roles.
function row(change: Partial<ApplicationRow> = {}): ApplicationRow {
  return {
    created_on: '2026-11-20',
    company: 'Acme',
    role: 'Frontend Engineer',
    posting_url: 'https://boards.example/acme/jobs/123',
    found_via: 'get-me-hired',
    ats: 'greenhouse',
    status: 'draft',
    applied_on: '',
    folder: '2026-11-20-acme-frontend-engineer',
    musts: '8',
    musts_backed: '6',
    lines_changed: '7',
    touch: 'choose-order',
    template: 'plain',
    pages: '1',
    outcome: '',
    outcome_on: '',
    next_action_on: '',
    lead_source_url: 'https://news.example/item?id=42',
    ...change,
  };
}

describe('applications.csv (FRD §11.7)', () => {
  it('writes the header of §11.7, in its order', () => {
    expect(writeApplicationsCsv([]).trimEnd()).toBe(
      'created_on,company,role,posting_url,found_via,ats,status,applied_on,folder,musts,musts_backed,lines_changed,touch,template,pages,outcome,outcome_on,next_action_on,lead_source_url',
    );
  });

  it('reads what it writes, and writes it again to the same bytes', () => {
    const rows = [
      { row: row() },
      { row: row({ company: 'Harbour Maps, Ltd', role: 'Product "Lead" Designer', template: 'two lines\nin one', status: 'applied', applied_on: '2026-11-21', touch: 'reword' }) },
      { row: row({ company: '=SUM(A1)', role: 'a; b; c', status: 'skipped' }) },
    ];
    const text = writeApplicationsCsv(rows);
    const read = parseApplicationsCsv(text);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.applications.map((application) => application.row)).toEqual(rows.map((entry) => entry.row));
    expect(read.applications.every((application) => application.needsReview.length === 0)).toBe(true);
    expect(writeApplicationsCsv(read.applications)).toBe(text);
    // A ";" stays part of the text, and a formula-looking cell is guarded in the file (D25) and read back as it was.
    expect(read.applications[2]?.row.role).toBe('a; b; c');
    expect(read.applications[2]?.row.company).toBe('=SUM(A1)');
    expect(text).toContain("'=SUM(A1)");
  });

  it('refuses a file whose header is not §11.7\'s, and an empty one', () => {
    expect(parseApplicationsCsv('')).toEqual({ ok: false, reason: 'empty', found: [] });
    const wrong = parseApplicationsCsv('company,role\nAcme,Engineer\n');
    expect(wrong).toEqual({ ok: false, reason: 'wrong-header', found: ['company', 'role'] });
  });

  it('loads an odd row marked for review, keeps its extra fields, and writes it back', () => {
    const header = APPLICATIONS_CSV_HEADER.join(',');
    const short = '2026-11-20,Acme,Engineer';
    const long = `${Object.values(row({ status: 'hired', ats: 'taleo', found_via: 'poster', touch: 'rewrite', outcome: 'maybe' })).join(',')},extra one,extra two`;
    const bad = Object.values(row({ created_on: '2026-02-30', musts: 'eight', next_action_on: 'soon' })).join(',');
    const read = parseApplicationsCsv(`${header}\n${short}\n${long}\n${bad}\n`);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.applications.map((application) => [application.rowNumber, application.needsReview])).toEqual([
      [2, ['field-count', 'unknown-status']],
      [3, ['field-count', 'unknown-status', 'unknown-found-via', 'unknown-ats', 'unknown-touch', 'unknown-outcome']],
      [4, ['bad-date', 'bad-count']],
    ]);
    expect(read.applications[1]?.extraFields).toEqual(['extra one', 'extra two']);
    expect(read.applications[1]?.row.status).toBe('hired');
    const again = writeApplicationsCsv(read.applications);
    expect(again.split('\n')[2]).toBe(long);
    expect(again.split('\n')[3]).toBe(bad);
  });
});

describe('moving an application (§8.4, §8.5)', () => {
  it('follows the moves of §8.4, and refuses the rest with a reason', () => {
    expect(moveApplication(row(), 'ready', '2026-11-21').kind).toBe('ok');
    expect(moveApplication(row(), 'applied', '2026-11-21')).toEqual({ kind: 'refused', reason: "An application can't move from draft to applied." });
    expect(moveApplication(row({ status: 'offer' }), 'rejected', '2026-11-21').kind).toBe('refused');
    expect(moveApplication(row({ status: 'skipped' }), 'draft', '2026-11-21').kind).toBe('ok');
    expect(moveApplication(row({ status: 'hired' }), 'draft', '2026-11-21')).toEqual({
      kind: 'refused',
      reason: '"hired" is not a status this app knows: fix the row first.',
    });
    expect(moveApplication(row({ status: 'ready' }), 'applied', 'tomorrow').kind).toBe('refused');
  });

  it('lets the user withdraw a live application, and nothing closed', () => {
    for (const status of ['applied', 'reply', 'interview']) expect(moveApplication(row({ status }), 'withdrawn', '2026-11-21').kind).toBe('ok');
    for (const status of ['draft', 'ready', 'offer', 'rejected', 'no-reply', 'skipped']) expect(moveApplication(row({ status }), 'withdrawn', '2026-11-21').kind).toBe('refused');
  });

  it('sets applied_on when the user marks it applied, and keeps one already there', () => {
    const moved = moveApplication(row({ status: 'ready' }), 'applied', '2026-11-21');
    expect(moved.kind === 'ok' && moved.row.applied_on).toBe('2026-11-21');
    const kept = moveApplication(row({ status: 'ready', applied_on: '2026-11-19' }), 'applied', '2026-11-21');
    expect(kept.kind === 'ok' && kept.row.applied_on).toBe('2026-11-19');
  });

  it('records the furthest outcome and its date, and never takes one back (FR-19.4)', () => {
    let current = row({ status: 'applied', applied_on: '2026-11-21' });
    const step = (to: Parameters<typeof moveApplication>[1], on: string) => {
      const moved = moveApplication(current, to, on);
      if (moved.kind !== 'ok') throw new Error(moved.reason);
      current = moved.row;
    };
    step('reply', '2026-11-25');
    expect([current.outcome, current.outcome_on]).toEqual(['reply', '2026-11-25']);
    step('interview', '2026-12-01');
    expect([current.outcome, current.outcome_on]).toEqual(['interview', '2026-12-01']);
    step('rejected', '2026-12-10');
    expect([current.status, current.outcome, current.outcome_on]).toEqual(['rejected', 'interview', '2026-12-01']);
  });

  it('never changes the row passed in', () => {
    const before = row({ status: 'ready' });
    moveApplication(before, 'applied', '2026-11-21');
    expect(before).toEqual(row({ status: 'ready' }));
  });

  it('suggests no-reply only after 21 quiet days, and only for applied rows with a date', () => {
    const rows = [
      row({ company: 'A', status: 'applied', applied_on: '2026-11-01' }),
      row({ company: 'B', status: 'applied', applied_on: '2026-11-02' }),
      row({ company: 'C', status: 'applied', applied_on: '' }),
      row({ company: 'D', status: 'reply', applied_on: '2026-10-01' }),
    ];
    expect(noReplySuggestions(rows, '2026-11-22').map((entry) => entry.company)).toEqual(['A']);
    expect(noReplySuggestions(rows, '2026-11-22', 14).map((entry) => entry.company)).toEqual(['A', 'B']);
  });
});

describe('the rest of the list', () => {
  it('names an application\'s folder from its date, company and role, and never gives two the same', () => {
    expect(applicationFolder('2026-11-29', 'Acme', 'Frontend Engineer')).toBe('2026-11-29-acme-frontend-engineer');
    expect(applicationFolder('2026-11-29', 'Acme', 'Frontend Engineer', ['2026-11-29-acme-frontend-engineer'])).toBe('2026-11-29-acme-frontend-engineer-2');
    expect(applicationFolder('2026-11-29', 'Акме', 'Инженер', ['2026-11-29-entry-entry', '2026-11-29-entry-entry-2'])).toBe('2026-11-29-entry-entry-3');
  });

  it('warns about the same link, the same role, and a third application to one company (FR-19.5)', () => {
    const rows = [
      row({ status: 'applied' }),
      row({ role: 'Designer', posting_url: 'https://boards.example/acme/jobs/456', status: 'interview' }),
      row({ role: 'Analyst', posting_url: '', status: 'skipped' }),
      row({ company: 'Harbour Maps', posting_url: '' }),
    ];
    const warnings = duplicateWarnings(rows, { company: ' acme ', role: 'frontend  engineer', posting_url: 'http://www.boards.example/acme/jobs/123/?utm_source=x#apply' });
    expect(warnings.sameLink).toEqual([rows[0]]);
    expect(warnings.sameRole).toEqual([rows[0]]);
    // Only applications that were sent count: the skipped one doesn't.
    expect(warnings.toCompany).toBe(2);
    expect(duplicateWarnings(rows, { company: 'Globex', role: 'Engineer', posting_url: '' })).toEqual({ sameLink: [], sameRole: [], toCompany: 0 });
  });

  it('keeps the query that names a job, and drops only tracking and the fragment', () => {
    const list = [row({ posting_url: 'https://jobs.acme.example/apply?id=1' })];
    const link = (url: string) => duplicateWarnings(list, { company: 'Acme', role: 'Data Engineer', posting_url: url }).sameLink.length;
    expect(link('https://jobs.acme.example/apply?id=3')).toBe(0);
    expect(link('https://jobs.acme.example/apply?id=1&utm_source=x&ref=feed')).toBe(1);
    expect(link('http://www.jobs.acme.example/apply/?id=1#top')).toBe(1);
    expect(link('https://jobs.acme.example/apply?gh_jid=1')).toBe(0);
    // The order of the parameters that remain doesn't matter.
    const two = [row({ posting_url: 'https://jobs.acme.example/apply?team=web&id=1' })];
    expect(duplicateWarnings(two, { company: 'Acme', role: 'X', posting_url: 'https://jobs.acme.example/apply?id=1&team=web' }).sameLink).toHaveLength(1);
  });

  it('ties an application to its lead by the lead key, and names none when it has no source', () => {
    expect(applicationLeadKey(row())).toBe(leadKey('https://news.example/item?id=42', 'Acme'));
    expect(applicationLeadKey(row({ lead_source_url: '' }))).toBeNull();
  });
});

describe('the next-action date (FR-19.7)', () => {
  const TODAY = '2026-12-03';
  const application = (change: Partial<ApplicationRow> = {}, needsReview: ApplicationReview[] = []) => ({ row: row(change), needsReview });

  it('sets a date that is today or later, and changes no other cell', () => {
    for (const day of ['2026-12-03', '2026-12-04', '2027-01-01']) {
      const before = application();
      const result = setNextAction(before, day, TODAY);
      expect(result).toEqual({ kind: 'ok', row: row({ next_action_on: day }), needsReview: [] });
      // The application passed in is not changed.
      expect(before).toEqual(application());
    }
  });

  it('clears the date with an empty day', () => {
    expect(setNextAction(application({ next_action_on: '2026-12-20' }), '', TODAY)).toEqual({ kind: 'ok', row: row(), needsReview: [] });
    // Clearing an empty cell is no error: the row comes back the same.
    expect(setNextAction(application(), '', TODAY)).toEqual({ kind: 'ok', row: row(), needsReview: [] });
  });

  it('refuses a day before today, words that are no date, and a clock that is no date, each with a reason', () => {
    expect(setNextAction(application(), '2026-12-02', TODAY)).toEqual({ kind: 'refused', reason: 'Pick today or a later day.' });
    for (const day of ['soon', '2026-02-30', '2026-12-3', ' 2026-12-20', '12/20/2026']) {
      expect(setNextAction(application(), day, TODAY)).toEqual({ kind: 'refused', reason: 'That is not a date.' });
    }
    expect(setNextAction(application(), '2026-12-20', 'today')).toEqual({ kind: 'refused', reason: '"today" is not a date.' });
    // A clear needs a real clock too, so one rule holds for every call.
    expect(setNextAction(application(), '', '').kind).toBe('refused');
  });

  it('takes a date on any status, one the app does not know included', () => {
    for (const status of ['draft', 'ready', 'applied', 'reply', 'interview', 'offer', 'rejected', 'no-reply', 'withdrawn', 'skipped', 'hired']) {
      const result = setNextAction(application({ status }, status === 'hired' ? ['unknown-status'] : []), '2026-12-20', TODAY);
      expect(result).toEqual({ kind: 'ok', row: row({ status, next_action_on: '2026-12-20' }), needsReview: status === 'hired' ? ['unknown-status'] : [] });
    }
  });

  it('is never set or cleared by a status move', () => {
    const moved = moveApplication(row({ status: 'applied', applied_on: '2026-11-21', next_action_on: '2026-12-20' }), 'rejected', TODAY);
    expect(moved.kind === 'ok' && moved.row.next_action_on).toBe('2026-12-20');
    const sent = moveApplication(row({ status: 'ready' }), 'applied', TODAY);
    expect(sent.kind === 'ok' && sent.row.next_action_on).toBe('');
  });

  describe('a cell from a file that is no date', () => {
    it('loses its "bad-date" mark once the user sets a good date or clears it', () => {
      const odd = application({ next_action_on: 'soon' }, ['bad-date']);
      expect(hasBadDate(odd.row)).toBe(true);
      expect(setNextAction(odd, '2026-12-20', TODAY)).toEqual({ kind: 'ok', row: row({ next_action_on: '2026-12-20' }), needsReview: [] });
      expect(setNextAction(odd, '', TODAY)).toEqual({ kind: 'ok', row: row(), needsReview: [] });
      // The marks passed in are not changed.
      expect(odd.needsReview).toEqual(['bad-date']);
    });

    it('keeps the mark while another date cell is still bad', () => {
      for (const other of [{ applied_on: 'last week' }, { outcome_on: '2026-13-01' }, { created_on: '' }] satisfies Partial<ApplicationRow>[]) {
        const result = setNextAction(application({ next_action_on: 'soon', ...other }, ['bad-date']), '2026-12-20', TODAY);
        expect(result.kind === 'ok' && result.needsReview).toEqual(['bad-date']);
      }
    });

    it('takes off only "bad-date", and leaves every other mark and its order', () => {
      const marks: ApplicationReview[] = ['field-count', 'unknown-status', 'bad-date', 'bad-count', 'bad-folder', 'shared-folder'];
      const result = setNextAction(application({ next_action_on: 'soon', status: 'hired' }, marks), '', TODAY);
      expect(result.kind === 'ok' && result.needsReview).toEqual(['field-count', 'unknown-status', 'bad-count', 'bad-folder', 'shared-folder']);
    });

    it('leaves the marks of a row with no "bad-date" as they were', () => {
      for (const marks of [[], ['unknown-status'], ['bad-folder', 'shared-folder']] satisfies ApplicationReview[][]) {
        const result = setNextAction(application({}, marks), '2026-12-20', TODAY);
        expect(result.kind === 'ok' && result.needsReview).toEqual(marks);
      }
    });

    it('is refused like any other when the new day is wrong, so the mark and the cell stay', () => {
      expect(setNextAction(application({ next_action_on: 'soon' }, ['bad-date']), '2026-12-01', TODAY).kind).toBe('refused');
    });
  });

  it('reads the cell for a screen: none, ahead, today, past, or odd as written', () => {
    expect(nextAction(row(), TODAY)).toEqual({ kind: 'none' });
    expect(nextAction(row({ next_action_on: '2026-12-04' }), TODAY)).toEqual({ kind: 'ahead', day: '2026-12-04' });
    expect(nextAction(row({ next_action_on: '2027-01-01' }), TODAY)).toEqual({ kind: 'ahead', day: '2027-01-01' });
    expect(nextAction(row({ next_action_on: '2026-12-03' }), TODAY)).toEqual({ kind: 'today', day: '2026-12-03' });
    expect(nextAction(row({ next_action_on: '2026-12-02' }), TODAY)).toEqual({ kind: 'past', day: '2026-12-02' });
    expect(nextAction(row({ next_action_on: '2025-12-31' }), TODAY)).toEqual({ kind: 'past', day: '2025-12-31' });
    for (const value of ['soon', '2026-02-30', ' ', '2026-12-3']) expect(nextAction(row({ next_action_on: value }), TODAY)).toEqual({ kind: 'odd', value });
  });

  it('agrees with the import about which cells are odd', () => {
    for (const value of ['', '2026-12-20', 'soon', ' ', '2026-02-30']) {
      const parsed = parseApplicationsCsv(writeApplicationsCsv([{ row: row({ next_action_on: value }) }]));
      const marked = parsed.ok && parsed.applications[0]?.needsReview.includes('bad-date');
      expect(marked).toBe(nextAction(row({ next_action_on: value }), TODAY).kind === 'odd');
    }
  });
});

describe('undoing a move (§8.5): the inverse of the last move, guarded on the row as it is now', () => {
  const DAY = '2026-12-03';
  const bytes = (rows: ApplicationRow[]) => writeApplicationsCsv(rows.map((entry) => ({ row: entry, extraFields: [] })));
  const moved = (from: ApplicationRow, to: (typeof APPLICATION_STATUSES)[number]) => {
    const result = moveApplication(from, to, DAY);
    if (result.kind !== 'ok') throw new Error(result.reason);
    return { after: result.row, record: moveRecord(from, result.row) };
  };

  it('a move writes only the four move cells, for every move §8.4 allows', () => {
    for (const status of APPLICATION_STATUSES) {
      for (const to of APPLICATION_MOVES[status]) {
        // With and without a sent date and an outcome already there, so both branches of each cell are seen.
        for (const start of [row({ status }), row({ status, applied_on: '2026-11-25', outcome: 'reply', outcome_on: '2026-11-28' })]) {
          const { after } = moved(start, to);
          for (const column of APPLICATIONS_CSV_HEADER) {
            if (!(MOVE_CELLS as readonly string[]).includes(column)) expect(after[column]).toBe(start[column]);
          }
        }
      }
    }
  });

  it('move then undo gives the row back byte for byte, for every move §8.4 allows', () => {
    let count = 0;
    for (const status of APPLICATION_STATUSES) {
      for (const to of APPLICATION_MOVES[status]) {
        for (const start of [row({ status }), row({ status, applied_on: '2026-11-25', outcome: 'reply', outcome_on: '2026-11-28', next_action_on: '2026-12-20' })]) {
          const { after, record } = moved(start, to);
          const back = undoMove(after, record);
          expect(back).not.toBeNull();
          expect(bytes([back!])).toBe(bytes([start]));
          count += 1;
        }
      }
    }
    // 2 + 2 + 5 + 3 + 3 + 0 + 0 + 0 + 0 + 1 moves in §8.4's table, each from two starting rows.
    expect(count).toBe(32);
  });

  it('takes off a sent date the move set, and keeps one that was there before it', () => {
    const fresh = moved(row({ status: 'ready' }), 'applied');
    expect(fresh.after.applied_on).toBe(DAY);
    expect(undoMove(fresh.after, fresh.record)).toMatchObject({ status: 'ready', applied_on: '' });
    const kept = moved(row({ status: 'ready', applied_on: '2026-11-25' }), 'applied');
    expect(undoMove(kept.after, kept.record)).toMatchObject({ status: 'ready', applied_on: '2026-11-25' });
  });

  it('takes back an outcome the move recorded, and never one recorded before it', () => {
    const first = moved(row({ status: 'applied', applied_on: '2026-11-25' }), 'reply');
    expect(first.after).toMatchObject({ outcome: 'reply', outcome_on: DAY });
    expect(undoMove(first.after, first.record)).toMatchObject({ status: 'applied', outcome: '', outcome_on: '' });
    const later = moved(row({ status: 'reply', applied_on: '2026-11-25', outcome: 'reply', outcome_on: '2026-11-28' }), 'interview');
    expect(undoMove(later.after, later.record)).toMatchObject({ status: 'reply', outcome: 'reply', outcome_on: '2026-11-28' });
  });

  it('keeps every other cell as it is now: a next-action date set since the move stays', () => {
    const { after, record } = moved(row({ status: 'ready' }), 'applied');
    const since = { ...after, next_action_on: '2026-12-20', posting_url: 'https://boards.example/acme/jobs/999' };
    const back = undoMove(since, record);
    expect(back).toMatchObject({ status: 'ready', applied_on: '', next_action_on: '2026-12-20', posting_url: 'https://boards.example/acme/jobs/999' });
    // The row passed in is not changed.
    expect(since.status).toBe('applied');
  });

  it('refuses once the row moved again, and once any of the four cells was changed', () => {
    const { after, record } = moved(row({ status: 'ready' }), 'applied');
    const again = moveApplication(after, 'reply', DAY);
    expect(again.kind === 'ok' && undoMove(again.row, record)).toBeNull();
    for (const cell of MOVE_CELLS) expect(undoMove({ ...after, [cell]: `${after[cell]}x` }, record)).toBeNull();
    // Moved away and back to the same status by hand is still "as the move left it" only when all four cells agree.
    expect(undoMove({ ...after, applied_on: '2026-12-01' }, record)).toBeNull();
  });

  it('refuses another row: a different folder, or another application that now sits on the same folder', () => {
    const { after, record } = moved(row({ status: 'ready' }), 'applied');
    expect(undoMove({ ...after, folder: '2026-11-20-acme-frontend-engineer-2' }, record)).toBeNull();
    expect(undoMove({ ...after, company: 'Birch' }, record)).toBeNull();
    expect(undoMove({ ...after, role: 'Designer' }, record)).toBeNull();
    expect(undoMove({ ...after, created_on: '2026-11-21' }, record)).toBeNull();
  });

  it('takes nothing from a record but the four cells', () => {
    const { after, record } = moved(row({ status: 'ready' }), 'applied');
    const loud = { ...record, before: { ...record.before, company: 'Mallory', folder: '../x' } as typeof record.before };
    const back = undoMove(after, loud);
    expect(back).toMatchObject({ company: 'Acme', folder: '2026-11-20-acme-frontend-engineer', status: 'ready' });
  });
});
