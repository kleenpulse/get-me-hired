import { describe, expect, it } from 'vitest';
import {
  APPLICATIONS_CSV_HEADER,
  applicationFolder,
  applicationLeadKey,
  duplicateWarnings,
  moveApplication,
  noReplySuggestions,
  parseApplicationsCsv,
  writeApplicationsCsv,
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
