import { afterEach, describe, expect, it, vi } from 'vitest';
import { APPLICATIONS_CSV_HEADER, type ApplicationRow } from '@/core/applications';
import type { Bank } from '@/core/bank';
import type { Brief } from '@/core/brief';
import { NO_TEMPLATE, type CvVersion } from '@/core/cv';
import { fakeIndexedDb } from '@/fixtures/idb';
import { briefOf, deepFreeze, fact, proposalBank } from '@/fixtures/proposal';
import {
  BEYOND_KINDS,
  beyondTheButton,
  refusalOf,
  sameChoices,
  savedCvState,
  versionForClick,
  versionToSave,
  type Beyond,
  type ProposalSource,
  type SavedCvState,
} from './cv-save';
import { cvCheck, saveCvThrough, storedCv, type CvSaveDeps } from './cv-store';
import { versionView } from './cv-view';
import { emptyData, type AppApplication, type AppData } from './data';
import { loadData, recordKey, saveData, saveRecordEdits, type ApplicationRecord } from './storage';
import { strings } from './strings';
import { TabSync } from './tab-sync';

// Saving the proposed CV, and what the Saved CV card shows and offers
// (FR-14.1, FR-14.11, FRD D24). Nobody here is real.

const ACME = '2026-12-01-acme-frontend-engineer';
const AT = '2026-12-04T10:00:00.000Z';
const LATER = '2026-12-05T08:30:00.000Z';
const TITLE = 'Frontend Engineer';
const POST = 'We need 3+ years of React.';
/** The skills for a post that says "TS" and "React.js": the job's first, in the job's spelling. */
const SPELLED_SKILLS = [
  { name: 'React', shownAs: 'React.js' },
  { name: 'TypeScript', shownAs: 'TS' },
  { name: 'Next.js', shownAs: 'Next.js' },
];

const linked = (): Brief => briefOf(['q1', 'must', ['f_acme-checkout'], 'backed'], ['q2', 'nice', ['f_tide-components']]);
/** What the proposal is made from. A key given, `brief: undefined` too, takes the place of the fixture's. */
const source = (over: Partial<ProposalSource> = {}): ProposalSource => ({ bank: proposalBank(), brief: linked(), post: POST, title: TITLE, ...over });
/** The version the button saves for the fixture's bank and brief. */
const saved = (change: Partial<CvVersion> = {}): CvVersion => {
  const version = versionToSave(source(), AT);
  if (!version) throw new Error('expected a version');
  return { ...version, ...change };
};
const record = (extra: Partial<ApplicationRecord> = {}): ApplicationRecord => ({
  folder: ACME,
  posting: { link: '', source: 'paste', receivedAt: '2026-12-01T09:00:00.000Z', text: POST },
  brief: linked(),
  writtenAt: 1,
  ...extra,
});
/** A bank whose proposal differs from the fixture's: one more fact under a role the proposal already shows in full. */
const grown = (): Bank => {
  const bank = proposalBank();
  return { ...bank, facts: [...bank.facts, fact('f_acme-more', 'r_acme', 3)] };
};
/** The version the button saves with no brief: every role and project, so there is something of each to change. */
const whole = (): CvVersion => {
  const version = versionToSave(source({ brief: undefined }), AT);
  if (!version) throw new Error('expected a version');
  return version;
};
const allLines = (cv: CvVersion) => [...cv.roles, ...cv.projects].flatMap((entry) => entry.facts);
/** The same version with its first line changed. */
const firstLine = (cv: CvVersion, change: (line: CvVersion['roles'][number]['facts'][number]) => CvVersion['roles'][number]['facts'][number]): CvVersion => {
  const at = cv.roles.findIndex((role) => role.facts.length > 0);
  return { ...cv, roles: cv.roles.map((role, index) => (index === at ? { ...role, facts: role.facts.map((line, n) => (n === 0 ? change(line) : line)) } : role)) };
};

describe('the version the button saves (versionToSave)', () => {
  it('is the proposal, made at the time given, and says itself that no template was chosen', () => {
    const version = saved();
    expect(version).toMatchObject({ revision: 1, bankVersionAt: AT, template: 'none', pageBudget: 1, touch: 'choose-order', waivers: [] });
    expect(NO_TEMPLATE).toBe('none');
    expect(allLines(version).every((line) => line.text === undefined && line.writtenByUser === undefined)).toBe(true);
  });

  it('takes every pick: with no brief, every fact a CV may use and never one marked not for CVs', () => {
    const ids = allLines(whole()).flatMap((line) => line.factIds).sort();
    expect(ids).toEqual(proposalBank().facts.filter((held) => !held.flags.notForCv).map((held) => held.id).sort());
    expect(ids).not.toContain('f_acme-private');
  });

  it('reads the post, the title and the brief it is given', () => {
    const spelled = versionToSave(source({ post: 'We use TS and React.js every day.' }), AT);
    expect(spelled?.skills).toEqual(SPELLED_SKILLS);
    expect(saved().skills).not.toEqual(SPELLED_SKILLS);
    expect(versionToSave(source({ title: 'Product Engineer' }), AT)?.headline).toBe('Product engineer');
    expect(saved().headline).toBe('Frontend engineer');
    expect(allLines(saved()).length).toBeLessThan(allLines(whole()).length);
  });

  it('passes both checks a save asks: the format and the bank', () => {
    expect(cvCheck(proposalBank(), saved())).toEqual({ kind: 'ok' });
    expect(cvCheck(proposalBank(), whole())).toEqual({ kind: 'ok' });
  });

  it('keeps the revision of the version it replaces, and nothing else of it', () => {
    const replaced = versionToSave(source(), LATER, { revision: 4 });
    expect(replaced).toEqual({ ...saved(), bankVersionAt: LATER, revision: 4 });
  });

  it('gives nothing when there is nothing to propose', () => {
    const bank = proposalBank();
    const onlyPrivate: Bank = { ...bank, facts: bank.facts.map((held) => ({ ...held, flags: { notForCv: true } })) };
    for (const none of [null, undefined, { ...bank, facts: [] }, onlyPrivate]) expect(versionToSave({ ...source(), bank: none }, AT)).toBeNull();
  });

  it('with a time that is no time, makes a version the format check refuses', () => {
    // What savedCvState compares with is made with such a time: it could never be saved by mistake.
    expect(cvCheck(proposalBank(), versionToSave(source(), ''))).toMatchObject({ kind: 'refused', why: 'format' });
  });

  it('changes neither the bank nor the brief', () => {
    const frozen = deepFreeze(source());
    expect(() => versionToSave(frozen, AT, deepFreeze({ revision: 2 }))).not.toThrow();
  });
});

describe('what a stored version holds that the button can’t make (beyondTheButton)', () => {
  const lineWith = (extra: Partial<CvVersion['roles'][number]['facts'][number]>) => firstLine(saved(), (line) => ({ ...line, ...extra }));
  const CASES: [string, CvVersion, string[], Beyond[]][] = [
    ['a version the button made', saved(), [], []],
    ['the same at another revision and time', saved({ revision: 7, bankVersionAt: LATER }), [], []],
    ['a line with its own wording', lineWith({ text: 'Rebuilt the checkout.' }), [], ['line-text']],
    ['a line with empty wording of its own', lineWith({ text: '' }), [], ['line-text']],
    ['a line marked as the user’s', lineWith({ writtenByUser: true }), [], ['line-text']],
    ['a line marked as not the user’s', lineWith({ writtenByUser: false }), [], []],
    ['a summary that is the file’s own text', saved({ summary: { from: 'written', text: 'I build calm software.' } }), [], ['summary']],
    ['no summary at all', saved({ summary: { from: 'written', text: '' } }), [], []],
    ['a bank summary’s id with text of its own', saved({ summary: { from: 's_main', text: 'Words I typed in the file myself.' } }), [], ['summary']],
    ['a bank summary’s id with no text', saved({ summary: { from: 's_main', text: '' } }), [], []],
    ['a waiver', saved({ waivers: [{ check: 'one-page', reason: 'Two pages asked for.', at: AT }] }), [], ['waiver']],
    ['rewording switched on', saved({ touch: 'reword' }), [], ['touch']],
    ['a template', saved({ template: 'plain' }), [], ['template']],
    ['two pages', saved({ pageBudget: 2 }), [], ['page-budget']],
    ['the How I work section', saved({ sections: [...saved().sections, 'how-i-work'] }), [], ['how-i-work']],
    ['a field this app doesn’t know', saved(), ['cv.roles[0].colour'], ['unknown']],
  ];

  it.each(CASES)('%s', (_name, cv, unknown, expected) => {
    expect(beyondTheButton({ cv, unknown })).toEqual(expected);
  });

  it('names every kind once, in the list’s order, when a version holds them all', () => {
    const cv = firstLine(
      saved({ summary: { from: 'written', text: 'Mine.' }, waivers: [{ check: 'c', reason: 'r', at: AT }], touch: 'reword', template: 'plain', pageBudget: 2, sections: ['how-i-work', 'experience'] }),
      (line) => ({ ...line, text: 'Mine too.', writtenByUser: true }),
    );
    expect(beyondTheButton({ cv, unknown: ['cv.a', 'cv.b'] })).toEqual([...BEYOND_KINDS]);
    expect([...BEYOND_KINDS]).toEqual(['line-text', 'summary', 'waiver', 'touch', 'template', 'page-budget', 'how-i-work', 'unknown']);
  });

  it('has a word on the card for every kind, and for nothing else', () => {
    expect(Object.keys(strings.applications.savedCv.beyondKinds).sort()).toEqual([...BEYOND_KINDS].sort());
  });

  it('finds a line with its own wording in a project too', () => {
    const cv = saved();
    const inProject: CvVersion = { ...cv, projects: cv.projects.map((project, at) => (at === 0 ? { ...project, facts: project.facts.map((line) => ({ ...line, text: 'Mine.' })) } : project)) };
    expect(cv.projects[0]?.facts.length).toBeGreaterThan(0);
    expect(beyondTheButton({ cv: inProject, unknown: [] })).toEqual(['line-text']);
  });
});

describe('whether two versions make the same CV (sameChoices)', () => {
  it('sets aside the time, the revision, the template, the waivers and each line’s backs', () => {
    const cv = saved();
    const other: CvVersion = {
      ...cv,
      bankVersionAt: LATER,
      revision: 9,
      template: 'plain',
      waivers: [{ check: 'c', reason: 'r', at: AT }],
      roles: cv.roles.map((role) => ({ ...role, facts: role.facts.map((line) => ({ ...line, backs: ['q9'] })) })),
      projects: cv.projects.map((project) => ({ ...project, facts: project.facts.map((line) => ({ ...line, backs: [] })) })),
    };
    expect(sameChoices(cv, other)).toBe(true);
  });

  const cv = whole();
  const full = cv.roles.findIndex((role) => role.mode === 'full');
  const DIFFERENT: [string, CvVersion][] = [
    ['the headline', { ...cv, headline: 'Product engineer' }],
    ['which summary', { ...cv, summary: { from: 's_other', text: '' } }],
    ['the summary’s own text', { ...cv, summary: { from: cv.summary.from, text: 'Mine.' } }],
    ['the sections’ order', { ...cv, sections: [...cv.sections].reverse() }],
    ['a section left out', { ...cv, sections: cv.sections.slice(1) }],
    ['the roles’ order', { ...cv, roles: [...cv.roles].reverse() }],
    ['a role left out', { ...cv, roles: cv.roles.slice(1) }],
    ['a role’s mode', { ...cv, roles: cv.roles.map((role, at) => (at === full ? { ...role, mode: 'line' } : role)) }],
    ['a line left out', { ...cv, roles: cv.roles.map((role, at) => (at === full ? { ...role, facts: role.facts.slice(1) } : role)) }],
    ['a line’s fact', firstLine(cv, (line) => ({ ...line, factIds: ['f_other'] }))],
    ['a line’s wording', firstLine(cv, (line) => ({ ...line, text: 'Reworded.' }))],
    ['a line marked as the user’s', firstLine(cv, (line) => ({ ...line, writtenByUser: true }))],
    ['which role, its lines the same', { ...cv, roles: cv.roles.map((role, at) => (at === 0 ? { ...role, id: 'r_other' } : role)) }],
    ['which project, its lines the same', { ...cv, projects: cv.projects.map((project, at) => (at === 0 ? { ...project, id: 'p_other' } : project)) }],
    ['a skill’s name, shown the same', { ...cv, skills: cv.skills.map((skill, at) => (at === 0 ? { ...skill, name: 'Another skill' } : skill)) }],
    ['a project left out', { ...cv, projects: cv.projects.slice(1) }],
    ['a project’s line left out', { ...cv, projects: cv.projects.map((project, at) => (at === 0 ? { ...project, facts: [] } : project)) }],
    ['the projects’ order', { ...cv, projects: [...cv.projects].reverse() }],
    ['a skill left out', { ...cv, skills: cv.skills.slice(1) }],
    ['the skills’ order', { ...cv, skills: [...cv.skills].reverse() }],
    ['how a skill is shown', { ...cv, skills: cv.skills.map((skill, at) => (at === 0 ? { ...skill, shownAs: 'Another name' } : skill)) }],
    ['the page budget', { ...cv, pageBudget: 2 }],
    ['the touch level', { ...cv, touch: 'reword' }],
  ];

  it('the fixture has what the cases below change', () => {
    expect(full).toBeGreaterThanOrEqual(0);
    expect(cv.roles.length).toBeGreaterThan(1);
    expect(cv.projects.length).toBeGreaterThan(1);
    expect(cv.skills.length).toBeGreaterThan(1);
    expect(cv.sections.length).toBeGreaterThan(1);
    expect(cv.roles[full]?.facts.length).toBeGreaterThan(0);
  });

  it.each(DIFFERENT)('says different for %s', (_name, other) => {
    expect(sameChoices(cv, other)).toBe(false);
    expect(sameChoices(other, cv)).toBe(false);
  });
});

describe('what the Saved CV card shows and offers (savedCvState)', () => {
  const ok = (state: SavedCvState) => {
    if (state.kind !== 'ok') throw new Error(`expected a version, got ${state.kind}`);
    return state;
  };

  it('with nothing saved, offers to save when there is a proposal, and nothing when there is none', () => {
    expect(savedCvState(record(), proposalBank(), TITLE)).toEqual({ kind: 'none', offer: 'save' });
    expect(savedCvState(record({ brief: undefined }), proposalBank(), TITLE)).toEqual({ kind: 'none', offer: 'save' });
    for (const none of [null, undefined, { ...proposalBank(), facts: [] }]) expect(savedCvState(record(), none, TITLE)).toEqual({ kind: 'none', offer: null });
  });

  it('says a stored value it can’t read is unreadable, and offers nothing', () => {
    for (const odd of [{ revision: 'two', note: 'from somewhere else' }, 'a text', 7, null, [], {}]) {
      expect(savedCvState(record({ cv: odd }), proposalBank(), TITLE)).toEqual({ kind: 'unreadable' });
    }
  });

  it('a version just saved is the same as the proposal: no offer', () => {
    const state = ok(savedCvState(record({ cv: saved() }), proposalBank(), TITLE));
    expect(state).toMatchObject({ revision: 1, beyond: [], same: true, offer: null });
  });

  it('draws the version against the bank and the evidence in force', () => {
    const held = record({ cv: saved() });
    expect(ok(savedCvState(held, grown(), TITLE)).view).toEqual(versionView(saved(), grown(), held.brief));
    const fewer: Bank = { ...proposalBank(), facts: proposalBank().facts.filter((entry) => entry.id !== 'f_acme-checkout') };
    const state = ok(savedCvState(held, fewer, TITLE));
    expect(state.view.counts.cantShow).toBe(1);
    expect(state.view.problems).toBeGreaterThan(0);
  });

  it('offers Replace once the proposal is different: the bank grew, the evidence moved, the title changed', () => {
    const held = record({ cv: saved({ revision: 3 }) });
    expect(ok(savedCvState(held, grown(), TITLE))).toMatchObject({ revision: 3, beyond: [], same: false, offer: 'replace' });
    const moved = record({ cv: saved(), brief: briefOf(['q1', 'must', ['f_tide-docs'], 'backed'], ['q2', 'must', ['f_tide-components'], 'backed']) });
    expect(ok(savedCvState(moved, proposalBank(), TITLE))).toMatchObject({ same: false, offer: 'replace' });
    expect(ok(savedCvState(record({ cv: saved() }), proposalBank(), 'Product Engineer'))).toMatchObject({ same: false, offer: 'replace' });
    const reposted = record({ cv: saved(), posting: { ...record().posting, text: 'We use TS and React.js every day.' } });
    expect(ok(savedCvState(reposted, proposalBank(), TITLE))).toMatchObject({ same: false, offer: 'replace' });
  });

  it('a fact reworded in the bank changes no choice: the version holds ids, so it is still the same', () => {
    const bank = proposalBank();
    const reworded: Bank = { ...bank, facts: bank.facts.map((held) => (held.id === 'f_now-a' ? { ...held, text: 'New words for the same fact.' } : held)) };
    expect(ok(savedCvState(record({ cv: saved() }), reworded, TITLE))).toMatchObject({ same: true, offer: null });
  });

  it('never offers Replace over a version holding what the button can’t make, and doesn’t say same or different', () => {
    const own = firstLine(saved(), (line) => ({ ...line, text: 'Rebuilt the checkout.' }));
    // Against a bank whose proposal differs, and against the one it was made from.
    for (const bank of [grown(), proposalBank()]) {
      expect(ok(savedCvState(record({ cv: { ...own, touch: 'reword' } }), bank, TITLE))).toMatchObject({ beyond: ['line-text', 'touch'], same: null, offer: null });
    }
    expect(ok(savedCvState(record({ cv: saved({ template: 'plain' }) }), grown(), TITLE))).toMatchObject({ beyond: ['template'], same: null, offer: null });
    expect(ok(savedCvState(record({ cv: { ...saved(), colour: 'blue' } }), grown(), TITLE))).toMatchObject({ beyond: ['unknown'], same: null, offer: null });
    // A bank summary's id with text: the card draws the bank's words, so a Replace would lose this text unseen.
    const typed = saved({ summary: { from: saved().summary.from, text: 'Words I typed in the file myself.' } });
    for (const bank of [grown(), proposalBank()]) {
      expect(ok(savedCvState(record({ cv: typed }), bank, TITLE))).toMatchObject({ beyond: ['summary'], same: null, offer: null });
      expect(versionForClick('replace', record({ cv: typed }), bank, TITLE, LATER)?.cv ?? null).toBeNull();
    }
  });

  it('with nothing to propose now, shows the stored version and offers nothing', () => {
    for (const none of [null, { ...proposalBank(), facts: [] }]) {
      expect(ok(savedCvState(record({ cv: saved() }), none, TITLE))).toMatchObject({ beyond: [], same: null, offer: null });
    }
  });

  it('gives no version out: the proposal and the master it compares with never leave it', () => {
    const state = savedCvState(record({ cv: saved() }), grown(), TITLE);
    expect(Object.keys(state).sort()).toEqual(['beyond', 'kind', 'master', 'offer', 'revision', 'same', 'view']);
    expect(JSON.stringify(state)).not.toMatch(/bankVersionAt|"template"|"waivers"/);
  });

  it('changes neither the record nor the bank', () => {
    const held = deepFreeze(record({ cv: saved() }));
    const bank = deepFreeze(grown());
    expect(() => savedCvState(held, bank, TITLE)).not.toThrow();
  });
});

describe('the version a click saves (versionForClick)', () => {
  it('Save: only over no version, with the click’s time', () => {
    expect(versionForClick('save', record(), proposalBank(), TITLE, LATER)?.cv ?? null).toEqual({ ...saved(), bankVersionAt: LATER });
    // From the record's own post and brief, and the title given.
    const other = record({ brief: undefined, posting: { ...record().posting, text: 'We use TS and React.js every day.' } });
    expect(versionForClick('save', other, proposalBank(), 'Product Engineer', LATER)?.cv ?? null).toEqual(
      versionToSave(source({ brief: undefined, post: 'We use TS and React.js every day.', title: 'Product Engineer' }), LATER),
    );
    expect(versionForClick('save', other, proposalBank(), 'Product Engineer', LATER)?.cv ?? null).toMatchObject({ headline: 'Product engineer', skills: expect.arrayContaining([{ name: 'TypeScript', shownAs: 'TS' }]) });
    expect(versionForClick('save', record({ cv: saved() }), grown(), TITLE, LATER)?.cv ?? null).toBeNull();
    expect(versionForClick('save', record({ cv: { revision: 'two' } }), proposalBank(), TITLE, LATER)?.cv ?? null).toBeNull();
    expect(versionForClick('save', record(), null, TITLE, LATER)?.cv ?? null).toBeNull();
  });

  it('Replace: only over a version the button made that differs, keeping its revision', () => {
    const version = versionForClick('replace', record({ cv: saved({ revision: 3 }) }), grown(), TITLE, LATER)?.cv ?? null;
    expect(version).toEqual(versionToSave(source({ bank: grown() }), LATER, { revision: 3 }));
    expect(version).toMatchObject({ revision: 3, bankVersionAt: LATER, template: 'none' });
    expect(cvCheck(grown(), version)).toEqual({ kind: 'ok' });
  });

  it('Replace: nothing when the card no longer offers it', () => {
    const own = firstLine(saved(), (line) => ({ ...line, writtenByUser: true, text: 'Mine.' }));
    const NOT_OFFERED: [string, ApplicationRecord, Bank | null][] = [
      ['nothing is saved', record(), grown()],
      ['the stored value can’t be read', record({ cv: { revision: 'two' } }), grown()],
      ['the proposal makes the same CV', record({ cv: saved() }), proposalBank()],
      ['the version holds what the button can’t make', record({ cv: own }), grown()],
      ['there is nothing to propose', record({ cv: saved() }), null],
    ];
    for (const [name, held, bank] of NOT_OFFERED) expect(versionForClick('replace', held, bank, TITLE, LATER)?.cv ?? null, name).toBeNull();
  });
});

describe('which sentence a save that wrote nothing gets (refusalOf)', () => {
  it('keeps the two causes of a refusal apart, and passes the rest through', () => {
    expect(refusalOf({ outcome: 'stale' })).toBe('stale');
    expect(refusalOf({ outcome: 'newer' })).toBe('newer');
    expect(refusalOf({ outcome: 'failed' })).toBe('failed');
    expect(refusalOf({ outcome: 'refused', why: 'bank', problems: ['x'] })).toBe('refusedBank');
    expect(refusalOf({ outcome: 'refused', why: 'format', problems: ['x'] })).toBe('refusedFormat');
  });

  it('has a sentence for each, all different', () => {
    const s = strings.applications.savedCv;
    const said = [s.stale, s.newer, s.failed, s.refusedBank, s.refusedFormat];
    expect(said.every((sentence) => typeof sentence === 'string' && sentence.length > 0)).toBe(true);
    expect(new Set(said).size).toBe(5);
  });
});

describe('a click, through storage', () => {
  const blank = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow;
  const application: AppApplication = {
    row: { ...blank, created_on: '2026-12-01', company: 'Acme', role: TITLE, status: 'draft', ats: 'unknown', folder: ACME },
    extraFields: [],
    needsReview: [],
  };
  const stored = (bank: Bank = proposalBank()): AppData => ({ ...emptyData(), bank, applications: [application] });
  const setUp = () => {
    const idb = fakeIndexedDb({ data: { ...stored(), formatVersion: 2, revision: 1 }, [recordKey(ACME)]: record() });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    return idb;
  };
  const recordIn = (idb: ReturnType<typeof setUp>) => idb.records.get(recordKey(ACME)) as ApplicationRecord;
  const dataIn = (idb: ReturnType<typeof setUp>) => idb.records.get('data') as AppData & { revision: number };
  /** A tab over the stored data, as state.tsx's saveCv runs it. `bank` is the bank the tab holds now. */
  const tab = async () => {
    const sync = new TabSync({ load: loadData, save: saveData, saveRecords: saveRecordEdits }, { replace: () => {}, dropped: () => {}, newer: () => {} });
    const first = sync.start(await loadData());
    if (!first) throw new Error('no data');
    const seen = { data: first };
    const deps: CvSaveDeps = {
      bank: () => seen.data.bank,
      commit: (change, records) => {
        seen.data = change(seen.data);
        return sync.write(seen.data, records());
      },
      tell: () => {},
    };
    return { deps, seen };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Save stores the version, the card then reads it as the same, and the data is stamped 7', async () => {
    const idb = setUp();
    const { deps } = await tab();
    const version = versionForClick('save', recordIn(idb), proposalBank(), TITLE, AT)?.cv ?? null;
    expect(await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, version, 'button')).toEqual({ outcome: 'saved', writtenAt: 2 });
    expect(recordIn(idb)).toEqual({ ...record(), cv: version, writtenAt: 2 });
    expect(storedCv(recordIn(idb))).toEqual({ kind: 'ok', cv: version, unknown: [] });
    expect(savedCvState(recordIn(idb), proposalBank(), TITLE)).toMatchObject({ kind: 'ok', revision: 1, beyond: [], same: true, offer: null });
    expect(dataIn(idb).formatVersion).toBe(7);
    // The stored version carries the click's time and the reserved word, never a stand-in.
    expect(recordIn(idb).cv).toMatchObject({ bankVersionAt: AT, template: 'none' });
  });

  it('Replace writes the new proposal over it at the same revision', async () => {
    const idb = setUp();
    const { deps, seen } = await tab();
    await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, versionForClick('save', recordIn(idb), proposalBank(), TITLE, AT)?.cv ?? null, 'button');
    seen.data = { ...seen.data, bank: grown() };
    const next = versionForClick('replace', recordIn(idb), grown(), TITLE, LATER)?.cv ?? null;
    expect(next).not.toBeNull();
    expect(await saveCvThrough(deps, ACME, { writtenAt: 2, cv: null }, next, 'button')).toEqual({ outcome: 'saved', writtenAt: 3 });
    expect(recordIn(idb).cv).toEqual(next);
    expect(recordIn(idb).cv).toMatchObject({ revision: 1, bankVersionAt: LATER });
    expect(savedCvState(recordIn(idb), grown(), TITLE)).toMatchObject({ kind: 'ok', same: true, offer: null });
  });

  it('a click on a copy of the record that has moved writes nothing, and is told to read again', async () => {
    const idb = setUp();
    const { deps } = await tab();
    const first = versionForClick('save', recordIn(idb), proposalBank(), TITLE, AT)?.cv ?? null;
    await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, first, 'button');
    // The card still holds the copy it read before: writtenAt 1, no version.
    const late = versionForClick('save', record(), proposalBank(), TITLE, LATER)?.cv ?? null;
    const result = await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, late, 'button');
    expect(result).toEqual({ outcome: 'stale' });
    if (result.outcome !== 'saved') expect(refusalOf(result)).toBe('stale');
    expect(recordIn(idb)).toEqual({ ...record(), cv: first, writtenAt: 2 });
  });

  it('a bank that changed between the click and the save refuses it, with the bank as the cause', async () => {
    const idb = setUp();
    const { deps, seen } = await tab();
    const version = versionForClick('save', recordIn(idb), proposalBank(), TITLE, AT)?.cv ?? null;
    const bank = proposalBank();
    seen.data = { ...seen.data, bank: { ...bank, facts: bank.facts.filter((held) => held.id !== 'f_acme-checkout') } };
    const result = await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, version, 'button');
    expect(result).toMatchObject({ outcome: 'refused', why: 'bank' });
    if (result.outcome !== 'saved') expect(refusalOf(result)).toBe('refusedBank');
    expect(Object.hasOwn(recordIn(idb), 'cv')).toBe(false);
  });
});
