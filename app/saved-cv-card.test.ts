import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { strings } from './strings';

// The seams of the Saved CV card, read from the source (FR-14.1, FRD D24): who
// reads a record's version, who may save one, and what the card may say.

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
/** The code with its comments taken out, so a word in a comment is no code. */
const code = (path: string) =>
  source(path)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('the Proposed CV card stays read only', () => {
  it('holds no handler and calls no action', () => {
    const card = code('./screens/ProposalCard.tsx');
    expect(card).not.toMatch(/\bon[A-Z]\w*=|actions\b|saveCv|askConfirm|<Button|<button/);
    expect(card).toContain('const { data } = useApp();');
  });

  it('its stand-in for a time and a template never leaves proposal-view.ts', () => {
    const view = source('./proposal-view.ts');
    expect(view).toMatch(/^const NOT_KEPT = 'not kept';$/m);
    expect(view).not.toMatch(/export[^\n]*NOT_KEPT/);
    // What is saved is made in cv-save.ts, which takes nothing from the card's view.
    expect(code('./cv-save.ts')).not.toMatch(/proposal-view|not kept/);
    // The proposal cv-save.ts only compares with carries a time that is no time, so it could never be saved.
    expect(source('./cv-save.ts')).toMatch(/^const ONLY_COMPARED = '';$/m);
    expect(code('./cv-save.ts').match(/ONLY_COMPARED/g)).toHaveLength(2);
    expect(code('./screens/SavedCvCard.tsx')).not.toMatch(/proposal-view|proposalView|not kept/);
  });
});

describe('the Saved CV card', () => {
  const card = code('./screens/SavedCvCard.tsx');

  it('reads the record’s version only through cv-save.ts', () => {
    expect(card).not.toMatch(/storedCv|cv-store|core\/cv|proposeVersion|readCv|cvProblems|record\.cv\b/);
    expect(card).toContain("import { refusalOf, savedCvState, versionForClick } from '../cv-save';");
    // The one place a version is put into the record on screen: the one just saved.
    expect(card.match(/\bcv:/g)).toEqual(['cv:']);
    expect(card).toContain('onRecord({ ...now.record, cv: version, writtenAt: result.writtenAt });');
  });

  it('saves only what versionForClick gives, over the copy of the record read', () => {
    expect(card.match(/actions\.\w+/g)).toEqual(['actions.saveCv']);
    expect(card).toContain('const version = versionForClick(offer, now.record, now.bank, now.role, new Date().toISOString());');
    expect(card).toContain('await actions.saveCv(now.record.folder, now.record.writtenAt, version)');
    // Never a clear: a cleared version would come back from the linked folder (FRD D24).
    expect(card).not.toMatch(/saveCv\([^)]*null\)/);
  });

  it('one save at a time, and a save that wrote nothing says which, reading the record again when it moved', () => {
    expect(card).toContain('if (working.current) return;');
    expect(card).toContain("if (result.outcome === 'stale') onReload();");
    expect(card).toContain('refuse(s[refusalOf(result)]);');
    expect(card).toContain('if (!version) {\n      refuse(s.changed);');
  });

  it('asks before a Replace, as a change that can’t be undone, and never with the browser’s own confirm', () => {
    expect(card).toContain("askConfirm({ title: s.replaceTitle, body, confirm: s.replaceConfirm, keep: s.replaceKeep, tone: 'destructive', origin })");
    expect(card).not.toMatch(/window\.confirm|\bconfirm\(/);
    expect(card.match(/write\('replace'\)/g)).toHaveLength(1);
    // The Replace's one write is inside the step the confirm runs after a yes.
    expect(card.indexOf("write('replace')")).toBeGreaterThan(card.indexOf('askThenAct('));
    // A yes is for one sentence about one copy of the record: either changed, and it is asked again.
    expect(card).toContain('if (now.body !== shown || now.readAt !== shownFor) {');
    expect(card).toContain("return held.kind === 'ok' && held.offer === 'replace' ? { body: s.replaceBody(dayOfTime(held.view.madeAt)), readAt: now.record.writtenAt } : null;");
  });

  it('never disables a button: the confirm gives the focus back to the one that asked', () => {
    expect(card).not.toMatch(/disabled/);
  });

  it('sits once on an open application, with its own state for each', () => {
    const screen = source('./screens/Applications.tsx');
    expect(screen.match(/<SavedCvCard /g)).toHaveLength(1);
    expect(screen).toContain('<SavedCvCard key={record.folder} record={record} role={row.role} onRecord={setRecord} onReload={() => setReads((count) => count + 1)} />');
    expect(screen.indexOf('<SavedCvCard ')).toBeGreaterThan(screen.indexOf('<ProposalCard '));
  });
});

describe('what the card may say', () => {
  const s = strings.applications.savedCv;
  const said = [
    ...Object.values(s).flatMap((value) => (typeof value === 'string' ? [value] : [])),
    ...Object.values(s.beyondKinds),
    s.made('4 December 2026'),
    s.replaceBody('4 December 2026'),
    ...[1, 2].flatMap((count) => [s.problems(count), s.cantShow(count), s.gone(count)]),
    s.beyond(['a waiver', 'a template']),
  ];

  it('never says a saved CV is sound, in any word', () => {
    for (const sentence of said) expect(sentence).not.toMatch(/\b(sound|safe|valid|verified|correct|fine|ready|passes|passed|all good|no problems|up to date)\b/i);
    // "checked" is said once, of a reword, and it is "Not checked".
    expect(said.filter((sentence) => /checked/i.test(sentence))).toEqual(['Reworded. Not checked.']);
    // "fit" is said only of what doesn't.
    expect(said.filter((sentence) => /\bfits?\b/i.test(sentence))).toEqual([s.problems(1), s.problems(2)]);
  });

  it('“same” and “different” give no cause, and neither does the check-first banner', () => {
    expect(s.same).toBe('The proposal above makes the same CV as this one.');
    expect(s.different).toBe('The proposal above is different from this saved CV.');
    expect(s.problems(1)).toBe('1 thing in this saved CV doesn’t fit your fact bank as it is now. Check it before you use it.');
    expect(s.problems(3)).toBe('3 things in this saved CV don’t fit your fact bank as it is now. Check it before you use it.');
  });

  it('says what a Replace does before the yes, and that it can’t be undone', () => {
    expect(s.replaceBody('4 December 2026')).toBe('The saved CV made on 4 December 2026 will be replaced by the proposal as it is now. This can’t be undone.');
  });

  it('a version holding what the button can’t make says why there is no Replace', () => {
    expect(s.beyond([s.beyondKinds['line-text'], s.beyondKinds.unknown])).toBe(
      'This saved CV holds things this app can’t make yet (a line with its own wording and fields this app doesn’t know), so it can’t be replaced here.',
    );
  });
});

describe('what a delete leaves alone', () => {
  it('erase.ts names no CV version: Delete a person changes none', () => {
    expect(code('./erase.ts')).not.toMatch(/version|cv-store|cv-save|storedCv|\bcv\b/i);
  });
});

describe('the sections and the change count (E2a)', () => {
  it('the Saved CV card says the change count, what the master is, and each section not on the CV', () => {
    const card = code('./screens/SavedCvCard.tsx');
    // Shown whenever the bank holds a fact a CV may use, on every saved CV.
    expect(card).toContain('{view.changes.masterLines > 0 && (');
    expect(card).toContain('s.changes(view.changes)');
    expect(card).toContain('s.master');
    expect(card).toContain("s.offCv(section === 'summary' ? p.summary : p.sections[section], section === 'summary' ? null : s.offCvCounts[section](count))");
  });

  it('the drawing walks the version’s order, keeps the "none" sentences, and reuses the Skills card’s proof words', () => {
    const drawing = code('../components/CvSections.tsx');
    expect(drawing).toContain('cv.order.map(');
    expect(drawing).toContain('words.noSummary');
    expect(drawing).toContain('words.noSkills');
    expect(drawing).toContain('{skill.proof && skill.proof.facts === 0 && (');
    expect(drawing).toContain('t.skills.noProof');
    expect(drawing).toContain('t.skills.notForCv(');
    expect(drawing).not.toMatch(/\bon[A-Z]\w*=/);
  });

  it('the count’s words add up, keep a reword apart from the user’s own words, and say "not on this CV", never "hidden"', () => {
    const s = strings.applications.savedCv;
    expect(s.changes({ masterLines: 22, onPage: 12, inOffSections: 3, inText: 2, leftOut: 5, moved: 2 })).toBe(
      '12 of 22 master lines shown · 3 in sections not on this CV · 2 in reworded or typed lines · 5 left out · 2 moved',
    );
    expect(s.changes({ masterLines: 1, onPage: 1, inOffSections: 0, inText: 0, leftOut: 0, moved: 0 })).toBe('1 of 1 master line shown');
    expect(s.offCv('Projects', s.offCvCounts.projects(3))).toBe('Not on this CV: Projects, 3 lines.');
    expect(s.offCv('Summary', null)).toBe('Not on this CV: Summary.');
    expect(JSON.stringify(Object.keys(s))).not.toMatch(/hidden/i);
  });
});
