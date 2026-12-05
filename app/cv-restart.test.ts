import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APPLICATIONS_CSV_HEADER, type ApplicationRow } from '@/core/applications';
import type { Bank } from '@/core/bank';
import type { Brief } from '@/core/brief';
import { cvProblems, type CvVersion } from '@/core/cv';
import { masterVersion } from '@/core/cv-edit';
import { everyOffered, seeded } from '@/fixtures/cv-edits';
import { fakeIndexedDb } from '@/fixtures/idb';
import { briefOf, deepFreeze, fact, proposalBank } from '@/fixtures/proposal';
import { editToSave, undoToSave } from './cv-edit-screen';
import { anyDifference, beyondTheButton, cvDifferences, differencesFor, readOf, sameChoices, savedCvState, versionForClick, versionToSave, type CvDifferences } from './cv-save';
import { saveCvThrough, type CvSaveDeps } from './cv-store';
import { emptyData, type AppApplication, type AppData } from './data';
import { loadData, recordKey, saveData, saveRecordEdits, type ApplicationRecord } from './storage';
import { TabSync } from './tab-sync';

// Start again from the proposal and Back to the master CV (E2b3, FR-14.11, FR-16.3, FRD D24): what is offered,
// what a click saves and over which read, what the confirm says will change, and the Undo after it. Nobody here
// is real.

const ACME = '2026-12-01-acme-frontend-engineer';
const AT = '2026-12-05T10:00:00.000Z';
const LATER = '2026-12-05T11:30:00.000Z';
const TITLE = 'Frontend Engineer';
const POST = 'We need 3+ years of React.';

const linked = (): Brief => briefOf(['q1', 'must', ['f_acme-checkout'], 'backed'], ['q2', 'nice', ['f_tide-components']]);
/** The proposal for a bank, with the linked brief, or with none when `brief` is null. */
const proposal = (bank: Bank = proposalBank(), brief: Brief | null = linked()): CvVersion => {
  const version = versionToSave({ bank, brief: brief ?? undefined, post: POST, title: TITLE }, AT);
  if (!version) throw new Error('expected a proposal');
  return version;
};
const master = (bank: Bank = proposalBank()): CvVersion => {
  const version = masterVersion(bank, AT);
  if (!version) throw new Error('expected a master');
  return version;
};
const record = (extra: Partial<ApplicationRecord> = {}): ApplicationRecord => ({
  folder: ACME,
  posting: { link: '', source: 'paste', receivedAt: '2026-12-01T09:00:00.000Z', text: POST },
  brief: linked(),
  writtenAt: 4,
  ...extra,
});
const ok = (state: ReturnType<typeof savedCvState>) => {
  if (state.kind !== 'ok') throw new Error(`expected a version, got ${state.kind}`);
  return state;
};
const NONE: CvDifferences = { headline: false, summary: false, sections: false, skills: false, order: false, entries: 0, linesOff: 0, linesOn: 0, offCvLines: 0 };
/** In a table of expected differences: a count above zero, whatever it is. */
const ABOVE_ZERO = -1;
const lineCount = (cv: CvVersion) => [...cv.roles, ...cv.projects].reduce((sum, entry) => sum + entry.facts.length, 0);

describe('what is offered (savedCvState)', () => {
  it('offers Back to the master CV over a version the button could have made that is not the master', () => {
    const state = ok(savedCvState(record({ cv: proposal() }), proposalBank(), TITLE));
    expect(state).toMatchObject({ beyond: [], same: true, offer: null, master: true });
    // Start again and Back to the master CV are offered apart: each by its own comparison.
    expect(ok(savedCvState(record({ cv: proposal(), brief: undefined }), proposalBank(), TITLE))).toMatchObject({ same: false, offer: 'replace', master: true });
  });

  it('never offers it over the master itself, over what the button can’t make, or with no fact a CV may use', () => {
    expect(ok(savedCvState(record({ cv: master() }), proposalBank(), TITLE)).master).toBe(false);
    // The master's time and revision are no choice.
    expect(ok(savedCvState(record({ cv: { ...master(), revision: 6, bankVersionAt: LATER } }), proposalBank(), TITLE)).master).toBe(false);
    const own = { ...proposal(), touch: 'reword' as const };
    expect(ok(savedCvState(record({ cv: own }), proposalBank(), TITLE))).toMatchObject({ beyond: ['touch'], master: false, offer: null });
    expect(ok(savedCvState(record({ cv: { ...proposal(), colour: 'blue' } }), proposalBank(), TITLE))).toMatchObject({ beyond: ['unknown'], master: false });
    const noneForCv: Bank = { ...proposalBank(), facts: proposalBank().facts.map((held) => ({ ...held, flags: { ...held.flags, notForCv: true } })) };
    for (const bank of [null, undefined, noneForCv]) expect(ok(savedCvState(record({ cv: proposal() }), bank, TITLE)).master).toBe(false);
  });
});

describe('what a click saves (versionForClick)', () => {
  it('Back to the master CV: the master made at the click, at the stored revision, over the read it was made from', () => {
    const held = record({ cv: { ...proposal(), revision: 3 } });
    const made = versionForClick('master', held, proposalBank(), TITLE, LATER);
    expect(made).toEqual({ read: readOf(held), cv: { ...master(), bankVersionAt: LATER, revision: 3 } });
    expect(made?.read).toEqual({ writtenAt: 4, cv: held.cv });
    // The master has no brief, so no line backs anything (D24).
    expect([...(made?.cv.roles ?? []), ...(made?.cv.projects ?? [])].flatMap((entry) => entry.facts).every((line) => line.backs.length === 0)).toBe(true);
  });

  it('Start again from the proposal: the proposal at the stored revision, over the same read', () => {
    const held = record({ cv: { ...proposal(proposalBank(), null), revision: 2 } });
    const made = versionForClick('replace', held, proposalBank(), TITLE, LATER);
    expect(made?.read).toEqual({ writtenAt: 4, cv: held.cv });
    expect(made?.cv).toEqual({ ...proposal(), bankVersionAt: LATER, revision: 2 });
  });

  it('Save: over no version, so the read holds none and there is nothing for an Undo to put back', () => {
    expect(versionForClick('save', record(), proposalBank(), TITLE, LATER)?.read).toEqual({ writtenAt: 4, cv: null });
  });

  it('gives nothing when the card no longer offers it', () => {
    expect(versionForClick('master', record({ cv: master() }), proposalBank(), TITLE, LATER)).toBeNull();
    expect(versionForClick('master', record(), proposalBank(), TITLE, LATER)).toBeNull();
    expect(versionForClick('master', record({ cv: { revision: 'two' } }), proposalBank(), TITLE, LATER)).toBeNull();
    expect(versionForClick('master', record({ cv: { ...proposal(), touch: 'reword' } }), proposalBank(), TITLE, LATER)).toBeNull();
    expect(versionForClick('master', record({ cv: proposal() }), null, TITLE, LATER)).toBeNull();
  });

  it('changes neither the record nor the bank', () => {
    const held = deepFreeze(record({ cv: proposal() }));
    const bank = deepFreeze(proposalBank());
    expect(() => versionForClick('master', held, bank, TITLE, LATER)).not.toThrow();
    expect(() => differencesFor('master', held, bank, TITLE)).not.toThrow();
  });
});

describe('what the confirm says will change (cvDifferences)', () => {
  const bank = proposalBank();
  const to = master(bank);

  it('nothing differs from itself', () => {
    expect(cvDifferences(to, to)).toEqual(NONE);
    expect(cvDifferences(proposal(), { ...proposal(), revision: 9, bankVersionAt: LATER })).toEqual(NONE);
  });

  const at0 = <T>(list: readonly T[], change: (item: T) => T): T[] => list.map((item, at) => (at === 0 ? change(item) : item));
  const CASES: [string, CvVersion, Partial<CvDifferences>][] = [
    ['the headline', { ...to, headline: 'Product engineer' }, { headline: true }],
    ['the summary picked', { ...to, summary: { from: 'written', text: '' } }, { summary: true }],
    ['the sections’ order', { ...to, sections: [...to.sections].reverse() }, { sections: true }],
    ['a skill’s spelling', { ...to, skills: at0(to.skills, (skill) => ({ ...skill, shownAs: 'Another spelling' })) }, { skills: true }],
    ['the skills’ order', { ...to, skills: [...to.skills].reverse() }, { skills: true }],
    ['the projects’ order', { ...to, projects: [...to.projects].reverse() }, { order: true }],
    ['two lines swapped under one role', { ...to, roles: at0(to.roles, (role) => ({ ...role, facts: [...role.facts].reverse() })) }, { order: true }],
    // From the saved CV to the master: what the saved one lacks is put on.
    ['a role shown as one line', { ...to, roles: at0(to.roles, (role) => ({ ...role, mode: 'line' as const, facts: [] })) }, { entries: 1, linesOn: ABOVE_ZERO }],
    ['a project taken off', { ...to, projects: to.projects.slice(1) }, { entries: 1, linesOn: ABOVE_ZERO }],
    ['a line hidden', { ...to, roles: at0(to.roles, (role) => ({ ...role, facts: role.facts.slice(1) })) }, { linesOn: 1 }],
  ];

  it.each(CASES)('says %s, and only that', (_name, from, expected) => {
    const said = cvDifferences(from, to);
    const counted = (part: number | undefined, held: number) => (part === ABOVE_ZERO ? held > 0 : held === (part ?? 0));
    expect(counted(expected.linesOff, said.linesOff), `linesOff ${said.linesOff}`).toBe(true);
    expect(counted(expected.linesOn, said.linesOn), `linesOn ${said.linesOn}`).toBe(true);
    const { linesOff: _off, linesOn: _on, ...rest } = expected;
    expect({ ...said, linesOff: 0, linesOn: 0 }).toEqual({ ...NONE, ...rest });
    expect(sameChoices(from, to)).toBe(false);
  });

  it('counts lines both ways, each read as its role or project and its facts', () => {
    const off = { ...to, roles: at0(to.roles, (role) => ({ ...role, facts: [...role.facts, { factIds: ['f_old-a'], backs: [] }] })) };
    // The fact is the same, but under another role: one line taken off, and the one it stands for put on is still there.
    expect(cvDifferences(off, to)).toMatchObject({ linesOff: 1, linesOn: 0 });
    expect(cvDifferences(to, off)).toMatchObject({ linesOff: 0, linesOn: 1 });
  });

  it('a repeat a file holds is counted once too many, never called a change of order', () => {
    const role = to.roles[0];
    const line = role?.facts[0];
    if (!role || !line) throw new Error('expected a role with a line');
    const factTwice = { ...to, roles: at0(to.roles, (held) => ({ ...held, facts: [...held.facts, line] })) };
    expect(cvDifferences(factTwice, to)).toEqual({ ...NONE, linesOff: 1 });
    const roleTwice = { ...to, roles: [role, ...to.roles] };
    expect(cvDifferences(roleTwice, to)).toEqual({ ...NONE, entries: 1, linesOff: role.facts.length });
  });

  it('says apart the lines taken off from sections not on this CV', () => {
    const hidden = { ...proposal(), sections: proposal().sections.filter((section) => section !== 'experience') };
    const said = cvDifferences(hidden, to);
    expect(said.sections).toBe(true);
    // The proposal holds no line the master lacks; it lacks some the master holds, so only lines put on here.
    expect(said.offCvLines).toBe(0);
    const extra = { ...hidden, roles: at0(hidden.roles, (role) => ({ ...role, facts: [...role.facts, { factIds: ['f_lint-rule'], backs: [] }] })) };
    expect(cvDifferences(extra, to)).toMatchObject({ linesOff: 1, offCvLines: 1 });
  });
});

describe('the claim the confirm stands on: different exactly when a part is set', () => {
  /** What the walk may give: a version made by E1 edits from a proposal or a master. */
  const walk = (start: CvVersion, bank: Bank, next: () => number, steps: number): CvVersion => {
    let cv = start;
    for (let step = 0; step < steps; step++) {
      const offered = everyOffered(cv, bank);
      if (offered.length === 0) break;
      const edit = offered[Math.floor(next() * offered.length)];
      if (!edit) break;
      const made = editToSave(readOf({ cv, writtenAt: 1 }), bank, undefined, edit, AT);
      if (made.kind === 'ok') cv = made.cv;
    }
    return cv;
  };
  /** Shapes only a file gives: an entry twice, a fact twice, a line with no fact or several, a one-line role holding lines, a skill twice. */
  const fileShapes = (cv: CvVersion): [string, CvVersion][] => {
    const role = cv.roles[0];
    const project = cv.projects[0];
    const firstLine = role?.facts[0];
    return [
      ['a role twice', role ? { ...cv, roles: [role, ...cv.roles] } : cv],
      ['a project twice', project ? { ...cv, projects: [...cv.projects, project] } : cv],
      ['a fact twice', role && firstLine ? { ...cv, roles: cv.roles.map((held, at) => (at === 0 ? { ...held, facts: [...held.facts, firstLine] } : held)) } : cv],
      ['a line with no fact', role ? { ...cv, roles: cv.roles.map((held, at) => (at === 0 ? { ...held, facts: [...held.facts, { factIds: [], backs: [] }] } : held)) } : cv],
      ['a line with two facts', role ? { ...cv, roles: cv.roles.map((held, at) => (at === 0 ? { ...held, facts: [{ factIds: ['f_acme-checkout', 'f_acme-forms'], backs: [] }, ...held.facts] } : held)) } : cv],
      ['a one-line role holding lines', role && firstLine ? { ...cv, roles: cv.roles.map((held, at) => (at === 0 ? { ...held, mode: 'line' as const, facts: [firstLine] } : held)) } : cv],
      ['a skill twice', cv.skills[0] ? { ...cv, skills: [...cv.skills, cv.skills[0]] } : cv],
    ];
  };
  const banks: [string, Bank][] = [
    ['the fixture', proposalBank()],
    ['a wider bank', { ...proposalBank(), facts: [...proposalBank().facts, fact('f_acme-more', 'r_acme', 3), fact('f_old-b', 'r_old', 1), fact('f_tide-more', 'p_tide', 2)] }],
  ];

  it('holds over versions E1 makes and shapes a file gives, against a proposal and a master', () => {
    let checked = 0;
    let different = 0;
    for (const [, bank] of banks) {
      const targets = [proposal(bank), proposal(bank, null), master(bank)];
      for (let seed = 1; seed <= 40; seed++) {
        const next = seeded(seed);
        const start = targets[seed % targets.length] as CvVersion;
        // Every fifth seed takes no step, so the claim's "same" side is reached too.
        const walked = walk(start, bank, next, seed % 5);
        for (const [name, from] of [['walked', walked] as [string, CvVersion], ...fileShapes(walked)]) {
          expect(beyondTheButton({ cv: from, unknown: [] }), name).toEqual([]);
          for (const to of targets) {
            const said = cvDifferences(from, to);
            expect(anyDifference(said), `${name}, seed ${seed}: ${JSON.stringify(said)}`).toBe(!sameChoices(from, to));
            // The lines add up both ways, and the off-CV ones are among those taken off.
            expect(lineCount(from) - said.linesOff).toBe(lineCount(to) - said.linesOn);
            expect(said.offCvLines).toBeLessThanOrEqual(said.linesOff);
            checked += 1;
            if (anyDifference(said)) different += 1;
          }
        }
      }
    }
    // The walk reaches both sides of the claim, many times.
    expect(checked).toBe(2 * 40 * 8 * 3);
    expect(different).toBeGreaterThan(checked / 2);
    expect(checked - different).toBeGreaterThan(10);
  });
});

describe('what the confirm is built from (differencesFor)', () => {
  it('is the stored version against what the click would save, from the same call', () => {
    const held = record({ cv: proposal() });
    const made = versionForClick('master', held, proposalBank(), TITLE, LATER);
    expect(differencesFor('master', held, proposalBank(), TITLE)).toEqual(cvDifferences(held.cv as CvVersion, made?.cv as CvVersion));
    const loose = record({ cv: proposal(), brief: undefined });
    expect(differencesFor('replace', loose, proposalBank(), TITLE)).toEqual(cvDifferences(proposal(), proposal(proposalBank(), null)));
  });

  it('is null when the card doesn’t offer it, and never says nothing when it does', () => {
    expect(differencesFor('master', record({ cv: master() }), proposalBank(), TITLE)).toBeNull();
    expect(differencesFor('replace', record({ cv: proposal() }), proposalBank(), TITLE)).toBeNull();
    for (const held of [record({ cv: proposal() }), record({ cv: proposal(), brief: undefined })]) {
      const said = differencesFor('master', held, proposalBank(), TITLE);
      expect(said && anyDifference(said)).toBe(true);
    }
  });

  it('cvDifferences is called in one place, with what versionForClick made (a source pin)', () => {
    const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
    const files: string[] = [];
    const visit = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) visit(path);
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(path);
      }
    };
    for (const dir of ['app', 'components', 'core']) visit(join(root, dir));
    const calls = files.flatMap((path) => (readFileSync(path, 'utf8').match(/cvDifferences\(/g) ?? []).map(() => path.replace(/\\/g, '/').replace(/^.*\/(app|components|core)\//, '$1/')));
    // The definition and its one call.
    expect(calls).toEqual(['app/cv-save.ts', 'app/cv-save.ts']);
    const save = readFileSync(join(root, 'app', 'cv-save.ts'), 'utf8');
    expect(save).toContain('const made = versionForClick(offer, record, bank, title, ONLY_COMPARED);\n  return made && made.read.cv ? cvDifferences(made.read.cv, made.cv) : null;');
  });
});

describe('Back to the master CV and its Undo, through storage', () => {
  const blank = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow;
  const application: AppApplication = {
    row: { ...blank, created_on: '2026-12-01', company: 'Acme', role: TITLE, status: 'draft', ats: 'unknown', folder: ACME },
    extraFields: [],
    needsReview: [],
  };
  const setUp = (bank: Bank) => {
    const data: AppData = { ...emptyData(), bank, applications: [application] };
    const idb = fakeIndexedDb({ data: { ...data, formatVersion: 2, revision: 1 }, [recordKey(ACME)]: record({ writtenAt: 1 }) });
    vi.stubGlobal('indexedDB', idb.factory);
    vi.stubGlobal('IDBKeyRange', idb.keyRange);
    return idb;
  };
  const recordIn = (idb: ReturnType<typeof setUp>) => idb.records.get(recordKey(ACME)) as ApplicationRecord;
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

  it('saves the master as a button’s save, and Undo puts back the version it was saved over, problems and all', async () => {
    const idb = setUp(proposalBank());
    const { deps, seen } = await tab();
    const first = versionForClick('save', recordIn(idb), proposalBank(), TITLE, AT);
    expect(await saveCvThrough(deps, ACME, first?.read ?? { writtenAt: 1, cv: null }, first?.cv ?? null, 'button')).toEqual({ outcome: 'saved', writtenAt: 2 });
    // The bank changes under the saved CV: one of its facts goes, so it no longer fits, and nothing rewrites it.
    const fewer: Bank = { ...proposalBank(), facts: proposalBank().facts.filter((held) => held.id !== 'f_acme-forms') };
    seen.data = { ...seen.data, bank: fewer };
    const before = recordIn(idb).cv as CvVersion;
    expect(cvProblems(before, fewer).length).toBeGreaterThan(0);

    const made = versionForClick('master', recordIn(idb), fewer, TITLE, LATER);
    if (!made || !made.read.cv) throw new Error('expected the master offered');
    expect(made.read).toEqual({ writtenAt: 2, cv: before });
    expect(await saveCvThrough(deps, ACME, made.read, made.cv, 'button')).toEqual({ outcome: 'saved', writtenAt: 3 });
    expect(recordIn(idb).cv).toEqual(made.cv);
    expect(ok(savedCvState(recordIn(idb), fewer, TITLE)).master).toBe(false);

    // The card's ticket: the read's version, at the write the save made.
    const toSave = undoToSave({ folder: ACME, before: made.read.cv, madeAt: 3 }, recordIn(idb));
    if (!toSave) throw new Error('expected the Undo');
    expect(await saveCvThrough(deps, ACME, toSave.read, toSave.cv, 'undo')).toEqual({ outcome: 'saved', writtenAt: 4 });
    expect(recordIn(idb).cv).toEqual(before);
  });

  it('an Undo after another write to the record puts nothing back', async () => {
    const idb = setUp(proposalBank());
    const { deps } = await tab();
    await saveCvThrough(deps, ACME, { writtenAt: 1, cv: null }, versionForClick('save', recordIn(idb), proposalBank(), TITLE, AT)?.cv ?? null, 'button');
    const made = versionForClick('master', recordIn(idb), proposalBank(), TITLE, LATER);
    if (!made || !made.read.cv) throw new Error('expected the master offered');
    await saveCvThrough(deps, ACME, made.read, made.cv, 'button');
    // Another tab starts again from the proposal over it.
    const other = versionForClick('replace', recordIn(idb), proposalBank(), TITLE, LATER);
    if (!other) throw new Error('expected Start again offered over the master');
    expect(await saveCvThrough(deps, ACME, other.read, other.cv, 'button')).toEqual({ outcome: 'saved', writtenAt: 4 });
    expect(undoToSave({ folder: ACME, before: made.read.cv, madeAt: 3 }, recordIn(idb))).toBeNull();
  });
});
