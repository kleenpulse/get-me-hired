import { describe, expect, it } from 'vitest';
import {
  applicationFolder,
  applicationLeadKey,
  fromLead,
  leadsWithoutApplication,
  newApplicationRow,
  tiedSourceUrl,
  type ApplicationRow,
} from './applications';
import type { Lead } from './lead';
import { leadKey } from './lead-key';
import { rowToLead } from './lead-row';
import { LEADS_CSV_HEADER, parseLeadsCsv } from './leads-csv';

// Invented companies, people and addresses.
const TODAY = '2026-12-03';

/** A lead as a leads.csv row gives it (the skill writes only the CSV). */
function fromRow(csvRow: string): Lead {
  const parsed = parseLeadsCsv(`${LEADS_CSV_HEADER.join(',')}\n${csvRow}\n`);
  if (!parsed.ok) throw new Error('bad header');
  return rowToLead(parsed.leads[0]!);
}

const post = fromRow('2026-12-01,post,Mosswood,,https://mosswood.example/jobs/design-engineer,2026-12-01,,12,,Design Engineer,,Lee (CTO),lee@mosswood.example,guess,,new,');
const funding = fromRow('2026-11-28,funding,Larkspur,https://larkspur.example,https://news.example/larkspur-raises,2026-11-27,,n/a,$1.2M pre-seed,,Payroll,Ana (CEO),ana@larkspur.example,guess,,emailed,');
// A community thread opening: the comment's own address, as the Hacker News stage keeps it.
const community: Lead = {
  ...fromRow('2026-12-02,post,Fernwell,,https://news.ycombinator.com/item?id=4242,2026-12-02,,n/a,,Frontend Engineer,,Kim (CEO),kim@fernwell.example,guess,,new,'),
  sources: [{ kind: 'community', url: 'https://news.ycombinator.com/item?id=4242', seen: '2026-12-02' }],
};
// A row whose source is no web address: the lead has no source to carry, and its key was made from the row's words.
const noSource = fromRow('2026-11-30,post,Quillfield,,seen on a board,,,unknown,,Engineer,,Sam (CEO),sam@quillfield.example,guess,,new,');
// A lead whose key was not made from its first source (a file's key, a source added later).
const otherKey: Lead = { ...post, key: leadKey('https://elsewhere.example/post', 'Mosswood'), company: 'Mosswood' };

const ALL = { post, funding, community, noSource, otherKey };

function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) frozen(inner);
  }
  return value;
}

/**
 * The whole way, as the form and the save go: the form opens with fromLead, the user may edit, the form says
 * whether the application will be tied (tiedSourceUrl), and the save makes the row (newApplicationRow).
 */
function start(lead: Lead, edit: Partial<{ company: string; role: string; link: string; foundVia: string }> = {}) {
  const form = { ...fromLead(lead), foundVia: 'get-me-hired', ...edit };
  const formSaysTied = tiedSourceUrl(lead, form.company) !== '';
  const row = newApplicationRow({
    createdOn: TODAY,
    company: form.company,
    role: form.role || 'Engineer',
    postingUrl: form.link,
    foundVia: form.foundVia,
    folder: applicationFolder(TODAY, form.company, form.role || 'Engineer'),
    lead,
  });
  return { form, formSaysTied, row };
}

describe('what the form starts with from a lead (FR-12.10)', () => {
  it('carries the company, the role and the link of a hiring post', () => {
    expect(fromLead(post)).toEqual({ company: 'Mosswood', role: 'Design Engineer', link: 'https://mosswood.example/jobs/design-engineer' });
  });

  it('carries the comment link of a community thread opening', () => {
    expect(fromLead(community)).toEqual({ company: 'Fernwell', role: 'Frontend Engineer', link: 'https://news.ycombinator.com/item?id=4242' });
  });

  it('leaves the link empty for a funding lead: its source is a news article, not a job post', () => {
    expect(funding.sources[0]?.kind).toBe('funding');
    expect(fromLead(funding)).toEqual({ company: 'Larkspur', role: '', link: '' });
  });

  it('leaves the link empty when the lead has no source, or one that is no web address', () => {
    expect(noSource.sources).toEqual([]);
    expect(fromLead(noSource).link).toBe('');
    const odd: Lead = { ...post, sources: [{ kind: 'post', url: 'javascript:alert(1)', seen: TODAY }] };
    expect(fromLead(odd).link).toBe('');
  });

  it('reads the first source only, so a post with a round merged in still carries the post', () => {
    const merged: Lead = { ...post, type: 'funding', sources: [...post.sources, { kind: 'funding', url: 'https://news.example/mosswood-raises', seen: TODAY }] };
    expect(fromLead(merged).link).toBe('https://mosswood.example/jobs/design-engineer');
    const roundFirst: Lead = { ...post, sources: [{ kind: 'funding', url: 'https://news.example/mosswood-raises', seen: TODAY }, ...post.sources] };
    expect(fromLead(roundFirst).link).toBe('');
  });
});

describe('the whole way from a lead to its row', () => {
  it('ties a post, a community opening and a funding lead when the company is left as it was', () => {
    for (const lead of [post, community, funding]) {
      const { formSaysTied, row } = start(lead);
      expect(formSaysTied).toBe(true);
      expect(applicationLeadKey(row)).toBe(lead.key);
      expect(row.lead_source_url).toBe(lead.sources[0]?.url);
    }
  });

  it('ties a funding lead through its article even though the link field starts empty', () => {
    const { form, row } = start(funding);
    expect(form.link).toBe('');
    expect(row.posting_url).toBe('');
    expect(row.lead_source_url).toBe('https://news.example/larkspur-raises');
    expect(applicationLeadKey(row)).toBe(funding.key);
  });

  it('never ties a lead with no source, or one whose key was not made from its first source, and the form says so', () => {
    for (const lead of [noSource, otherKey]) {
      const { formSaysTied, row } = start(lead);
      expect(formSaysTied).toBe(false);
      expect(row.lead_source_url).toBe('');
      expect(applicationLeadKey(row)).toBeNull();
      // Whatever the company, it can't be tied: the form says "no link to tie to", not "you changed the company".
      expect(tiedSourceUrl(lead, lead.company)).toBe('');
    }
  });

  it('keeps the tie through a change of case or spacing in the company, and drops it for any other change', () => {
    for (const company of ['mosswood', 'MOSSWOOD', '  Mosswood  ', 'mossWOOD']) {
      const { formSaysTied, row } = start(post, { company });
      expect(formSaysTied).toBe(true);
      expect(applicationLeadKey(row)).toBe(post.key);
    }
    for (const company of ['Mosswood Inc', 'Mosswood Ltd.', 'Moss wood', 'Other Co', '']) {
      const { formSaysTied, row } = start(post, { company });
      expect(formSaysTied).toBe(false);
      expect(row.lead_source_url).toBe('');
    }
  });

  it('ends tied to this lead, or tied to nothing with the form saying so: never a third state', () => {
    const companies = (lead: Lead) => [lead.company, lead.company.toUpperCase(), ` ${lead.company} `, `${lead.company} Inc`, 'Other Co', '', 'Mosswood', 'Larkspur'];
    for (const lead of Object.values(ALL)) {
      for (const company of companies(lead)) {
        for (const link of [fromLead(lead).link, '', 'https://jobs.example/apply?id=7']) {
          const { formSaysTied, row } = start(lead, { company, link });
          const key = applicationLeadKey(row);
          if (formSaysTied) expect(key).toBe(lead.key);
          else {
            expect(row.lead_source_url).toBe('');
            expect(key).toBeNull();
          }
          // The link the user leaves in the form never decides the tie.
          expect(row.posting_url).toBe(link);
        }
      }
    }
  });

  it('writes where the user found it as they left it, and the lead decides the tie alone', () => {
    const { row } = start(post, { foundVia: 'linkedin' });
    expect(row.found_via).toBe('linkedin');
    expect(applicationLeadKey(row)).toBe(post.key);
    expect(start(post).row.found_via).toBe('get-me-hired');
  });

  it('never changes the lead', () => {
    for (const lead of Object.values(ALL)) {
      const copy = structuredClone(lead);
      const held = frozen(structuredClone(lead));
      expect(() => start(held)).not.toThrow();
      expect(() => start(held, { company: 'Other Co' })).not.toThrow();
      expect(() => leadsWithoutApplication([held], [start(held).row])).not.toThrow();
      expect(held).toEqual(copy);
    }
  });
});

describe('the row of an application the user starts', () => {
  it('is a draft with only the cells the user gave, trimmed, and no lead when none is given', () => {
    const row = newApplicationRow({ createdOn: TODAY, company: '  Acme ', role: ' Engineer ', postingUrl: 'https://acme.example/jobs/1', foundVia: 'other', folder: '2026-12-03-acme-engineer' });
    expect(row).toEqual({
      created_on: TODAY,
      company: 'Acme',
      role: 'Engineer',
      posting_url: 'https://acme.example/jobs/1',
      found_via: 'other',
      ats: 'unknown',
      status: 'draft',
      applied_on: '',
      folder: '2026-12-03-acme-engineer',
      musts: '',
      musts_backed: '',
      lines_changed: '',
      touch: '',
      template: '',
      pages: '',
      outcome: '',
      outcome_on: '',
      next_action_on: '',
      lead_source_url: '',
    } satisfies ApplicationRow);
    expect(newApplicationRow({ createdOn: TODAY, company: 'Acme', role: 'Engineer', postingUrl: '', foundVia: 'other', folder: 'x', lead: null }).lead_source_url).toBe('');
  });
});

describe('leads with no application yet', () => {
  const rows = (...made: ApplicationRow[]) => made;

  it('lists leads that are new or emailed, newest found first', () => {
    expect(leadsWithoutApplication([funding, post, community], rows()).map((lead) => lead.company)).toEqual(['Fernwell', 'Mosswood', 'Larkspur']);
  });

  it('keeps the order given among leads found on one day, and changes neither list', () => {
    const a: Lead = { ...post, key: 'a', company: 'A' };
    const b: Lead = { ...post, key: 'b', company: 'B' };
    const c: Lead = { ...post, key: 'c', company: 'C', foundOn: '2026-12-02' };
    const leads = frozen([a, c, b]);
    const made = frozen(rows(start(funding).row));
    expect(leadsWithoutApplication(leads, made).map((lead) => lead.company)).toEqual(['C', 'A', 'B']);
    expect(leads.map((lead) => lead.company)).toEqual(['A', 'C', 'B']);
  });

  it('leaves out every other status', () => {
    for (const status of ['replied', 'call', 'offer', 'not-now', 'no-reply', 'rejected', 'skip'] as const) {
      expect(leadsWithoutApplication([{ ...post, status }], rows())).toEqual([]);
    }
    for (const status of ['new', 'emailed'] as const) expect(leadsWithoutApplication([{ ...post, status }], rows())).toHaveLength(1);
  });

  it('never lists a sample lead: there are no sample applications', () => {
    expect(leadsWithoutApplication([{ ...post, sample: true }, community], rows()).map((lead) => lead.company)).toEqual(['Fernwell']);
  });

  it('leaves out a lead once an application is tied to it, whatever became of that application', () => {
    for (const status of ['draft', 'applied', 'rejected', 'skipped']) {
      const tied = { ...start(post).row, status };
      expect(leadsWithoutApplication([post, community], rows(tied)).map((lead) => lead.company)).toEqual(['Fernwell']);
    }
  });

  it('still lists a lead whose application was untied by a changed company, or typed by hand for the same job', () => {
    const untied = start(post, { company: 'Mosswood Inc' }).row;
    const byHand = newApplicationRow({ createdOn: TODAY, company: 'Mosswood', role: 'Design Engineer', postingUrl: 'https://mosswood.example/jobs/design-engineer', foundVia: 'other', folder: 'x' });
    expect(leadsWithoutApplication([post], rows(untied, byHand))).toEqual([post]);
  });

  it('is not confused by another lead of the same company, or the same thread', () => {
    const sameThread: Lead = { ...community, key: leadKey('https://news.ycombinator.com/item?id=4242', 'Gladewater'), company: 'Gladewater' };
    const made = start(community).row;
    expect(leadsWithoutApplication([community, sameThread], rows(made))).toEqual([sameThread]);
  });
});
