import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CvEditLists, cvEditSlots, CvSectionsBlock } from '@/components/CvEditor';
import { CvSections } from '@/components/CvSections';
import { masterVersion } from '@/core/cv-edit';
import { proposalBank } from '@/fixtures/proposal';
import { offers } from './cv-edit-screen';
import { versionView } from './cv-view';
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
    // Its definition, the proposal and the master savedCvState compares with, and the click differencesFor reads.
    expect(code('./cv-save.ts').match(/ONLY_COMPARED/g)).toHaveLength(4);
    expect(code('./cv-save.ts')).toContain('const made = versionForClick(offer, record, bank, title, ONLY_COMPARED);');
    expect(code('./screens/SavedCvCard.tsx')).not.toMatch(/proposal-view|proposalView|not kept/);
  });
});

describe('the Saved CV card', () => {
  const card = code('./screens/SavedCvCard.tsx');

  it('reads the record’s version only through cv-save.ts and cv-edit-screen.ts', () => {
    expect(card).not.toMatch(/storedCv|cv-store|core\/cv|proposeVersion|readCv|cvProblems|record\.cv\b/);
    expect(card).toContain("import { differencesFor, refusalOf, savedCvState, versionForClick, type ButtonOffer } from '../cv-save';");
    // The only places a version is put into the record on screen: the one each kind of save just wrote.
    expect(card.match(/\bcv:/g)).toEqual(['cv:', 'cv:', 'cv:']);
    expect(card.match(/onRecord\(\{ \.\.\.now\.record, cv: made\.cv, writtenAt: result\.writtenAt \}\);/g)).toHaveLength(2);
    expect(card).toContain('onRecord({ ...now.record, cv: toSave.cv, writtenAt: result.writtenAt });');
  });

  it('saves only what versionForClick, editToSave and undoToSave give, each over one read of the record', () => {
    expect(card.match(/actions\.\w+/g)).toEqual(['actions.saveCv', 'actions.saveCv', 'actions.saveCv']);
    // A button's save: what versionForClick made, over the read it made it from (E2b3).
    expect(card).toContain('const made = versionForClick(offer, now.record, now.bank, now.role, new Date().toISOString());');
    expect(card).toContain("await actions.saveCv(now.record.folder, made.read, made.cv, 'button')");
    expect(card.match(/saveCv\([^)]*'button'\)/g)).toHaveLength(1);
    // 'edit' and 'undo' reach saveCv only with what their one maker returned (FIX 2 on E2b1's plan).
    expect(card).toContain('const made = editToSave(read, now.bank, now.record.brief, edit, new Date().toISOString());');
    expect(card).toContain("await actions.saveCv(now.record.folder, read, made.cv, 'edit')");
    expect(card).toContain('const toSave = undoToSave(held.ticket, now.record);');
    expect(card).toContain("await actions.saveCv(now.record.folder, toSave.read, toSave.cv, 'undo')");
    expect(card.match(/saveCv\([^)]*'edit'\)/g)).toHaveLength(1);
    expect(card.match(/saveCv\([^)]*'undo'\)/g)).toHaveLength(1);
    // Never a clear: a cleared version would come back from the linked folder (FRD D24).
    expect(card).not.toMatch(/saveCv\([^)]*null\)/);
  });

  it('one save at a time, and a save that wrote nothing says which, reading the record again when it moved', () => {
    expect(card).toContain('if (working.current) return;');
    // Every save that can find the record moved says so to refuse(), which reads it again: a button's, an edit's, an Undo's.
    expect(card).toContain('if (stale) onReload();');
    expect(card.match(/onReload\(\)/g)).toHaveLength(1);
    expect(card.match(/, result\.outcome === 'stale'\);/g)).toHaveLength(3);
    expect(card).toContain("refuse(s[refusalOf(result)], { button }, result.outcome === 'stale');");
    expect(card).toContain('if (!made) {\n      refuse(s.changed, { button });');
  });

  it('asks before Start again and Back to the master CV, in the plain tone, and never with the browser’s own confirm', () => {
    // Both can be undone for 10 seconds, so neither is the "can't be undone" confirm (the owner's choice of 2026-12-05).
    expect(card).not.toMatch(/destructive/);
    expect(card).toContain('{ title: s.startAgainTitle, body, confirm: s.startAgainConfirm, keep: s.keepMine, origin }');
    expect(card).toContain('{ title: s.toMasterTitle, body, confirm: s.toMasterConfirm, keep: s.keepMine, origin }');
    expect(card).not.toMatch(/window\.confirm|\bconfirm\(/);
    // Save is the one write outside a confirm; the other two are written only inside the step run after a yes.
    expect(card.match(/await write\([^)]*\)/g)).toEqual(["await write('save', button)", 'await write(offer, origin)']);
    expect(card.indexOf('write(offer, origin)')).toBeGreaterThan(card.indexOf('askThenAct('));
    // A yes is for one sentence about one copy of the record: either changed, and it is asked again.
    expect(card).toContain('if (now.body !== shown || now.readAt !== shownFor) {');
    // The sentence is worked out from the newest record and bank, in the step that saves too.
    expect(card).toContain('const differences = differencesFor(offer, now.record, now.bank, now.role);');
    expect(card).toContain('const now = asked();');
  });

  it('gives an Undo after Start again and Back to the master CV, putting back the read they were saved over, and none after the first Save', () => {
    expect(card).toContain('const before = made.read.cv;');
    expect(card).toMatch(/if \(offer === 'save' \|\| !before\) \{\s*setTicket\(null\);\s*setDone\(/);
    expect(card).toContain('ticket: { folder: now.record.folder, before, madeAt: result.writtenAt },');
    // Closing that Undo by hand sends the focus to the card's title, and the Undo row shows in both modes.
    expect(card).toContain("returnTo: { id: `${id}-title` },");
    expect(card).toContain('{ticket && (');
    expect(card).not.toContain('editing && ticket');
  });

  it('offers Start again and Back to the master CV in both modes, each only as savedCvState says', () => {
    expect(card).toContain("{state.offer === 'replace' && <Button onClick={(event) => void restart('replace', event.currentTarget)}>{s.startAgain}</Button>}");
    expect(card).toContain("{state.master && <Button onClick={(event) => void restart('master', event.currentTarget)}>{s.toMaster}</Button>}");
    expect(card).not.toMatch(/!editing/);
  });

  it('never disables a button: the confirm gives the focus back to the one that asked', () => {
    expect(card).not.toMatch(/disabled/);
  });

  it('sits once on an open application, with its own state for each', () => {
    const screen = source('./screens/Applications.tsx');
    expect(screen.match(/<SavedCvCard /g)).toHaveLength(1);
    expect(screen).toContain('<SavedCvCard key={record.folder} record={record} role={row.role} onRecord={keepSaved} onReload={() => setReads((count) => count + 1)} />');
    expect(screen.indexOf('<SavedCvCard ')).toBeGreaterThan(screen.indexOf('<ProposalCard '));
  });

  it('stays when a read again fails, so no sentence there says that the newest copy is shown', () => {
    const screen = source('./screens/Applications.tsx');
    // The record leaves the screen only for another application, or for what a read that worked gives.
    expect(screen.match(/setRecord\([^)]*\)/g)).toEqual(['setRecord(saved)', "setRecord('loading')", 'setRecord(found)']);
    for (const stale of [strings.applications.brief.stale, strings.applications.savedCv.stale]) {
      expect(stale).toContain('nothing was saved');
      expect(stale).not.toMatch(/newest|read again/i);
    }
  });
});

describe('what the card may say', () => {
  const s = strings.applications.savedCv;
  const said = [
    ...Object.values(s).flatMap((value) => (typeof value === 'string' ? [value] : [])),
    ...Object.values(s.beyondKinds),
    s.made('4 December 2026'),
    s.startAgainBody('4 December 2026', 'This changes the headline.'),
    s.toMasterBody('2 of 8 master lines shown · 6 left out', 'This changes the headline.'),
    s.differences({ headline: true, summary: true, sections: true, skills: true, order: true, entries: 2, linesOff: 3, linesOn: 5, offCvLines: 1 }),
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

  it('says what Start again and Back to the master CV do before the yes, and that each can be undone for 10 seconds', () => {
    expect(s.startAgainBody('4 December 2026', 'This changes the headline.')).toBe(
      'Your saved CV, made on 4 December 2026, is replaced by the proposal as it is now. This changes the headline. You can undo it for 10 seconds after.',
    );
    expect(s.toMasterBody('2 of 8 master lines shown · 6 left out', '3 lines put on.')).toBe(
      'Your master CV holds every fact a CV may use. Now: 2 of 8 master lines shown · 6 left out. 3 lines put on. You can undo it for 10 seconds after.',
    );
    for (const sentence of said) expect(sentence).not.toMatch(/can’t be undone|cannot be undone/);
  });

  it('names what changes by kind, and each line count only when above zero (the owner’s choice of split counts)', () => {
    const none = { headline: false, summary: false, sections: false, skills: false, order: false, entries: 0, linesOff: 0, linesOn: 0, offCvLines: 0 };
    expect(s.differences({ ...none, headline: true, skills: true })).toBe('This changes the headline and the skills.');
    expect(s.differences({ ...none, summary: true, sections: true, entries: 1, order: true })).toBe('This changes the summary, the sections, 1 role or project and the order.');
    expect(s.differences({ ...none, entries: 2 })).toBe('This changes 2 roles or projects.');
    expect(s.differences({ ...none, linesOff: 3, offCvLines: 1, linesOn: 5 })).toBe('3 lines taken off (1 of them in sections not on this CV), 5 put on.');
    expect(s.differences({ ...none, linesOff: 3, linesOn: 5 })).toBe('3 lines taken off, 5 put on.');
    expect(s.differences({ ...none, linesOff: 1, offCvLines: 1 })).toBe('1 line taken off (in a section not on this CV).');
    expect(s.differences({ ...none, linesOff: 2 })).toBe('2 lines taken off.');
    expect(s.differences({ ...none, linesOn: 1 })).toBe('1 line put on.');
    expect(s.differences({ ...none, headline: true, linesOn: 4 })).toBe('This changes the headline. 4 lines put on.');
    expect(s.differences({ ...none, linesOff: 2 })).not.toMatch(/\b0\b/);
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

describe('edit mode (E2b1)', () => {
  const card = code('./screens/SavedCvCard.tsx');
  const editor = code('../components/CvEditor.tsx');

  it('never disables a button, and offers Start again and Back to the master CV in both modes (E2b3)', () => {
    expect(card).not.toMatch(/disabled/);
    expect(editor).not.toMatch(/disabled/);
    expect(card).toContain("{state.kind === 'ok' && (state.offer === 'replace' || state.master) && (");
    // Each takes the Undo row, as an edit does: a newer change ends the Undo of the one before.
    expect(card.match(/setTicket\(\(current\) => \(\{/g)).toHaveLength(2);
  });

  it('makes every change in the step that saves, from the newest record and bank, one at a time', () => {
    expect(card).toMatch(/const press = \(edit: CvEdit, focus: FocusAfter \| 'undo', row: string\) =>\n {4}void run\(async \(\) => \{\n(?:\s*\n)*\s*const pressedIn = [^\n]+\n\s*const at = [^\n]+\n\s*const now = latest\.current;\n\s*const read = readOf\(now\.record\);/);
    expect(card).toContain('const undo = () =>\n    void run(async () => {');
  });

  it('shows Undo in the card, its Undo button taking the focus after a change', () => {
    expect(card).toContain('placement="inline"');
    expect(card).toContain('focusUndo={ticket.focusUndo}');
    expect(card).toContain("focusUndo: focus === 'undo',");
  });

  it('says every refusal through editSentence, and what was done through doneSentence', () => {
    // The edit's kind goes with every refusal of an edit, so a summary is never called a line (E2b2).
    expect(card).toContain('refuse(editSentence(made.code, edit.edit), at)');
    expect(card).toContain("refuse(editSentence(outcomeOfSave(result), edit.edit), at, result.outcome === 'stale')");
    expect(card.match(/refuse\(editSentence\(outcomeOfSave\(result\)\), 'title', result\.outcome === 'stale'\)/g)).toHaveLength(1);
    expect(card).toContain('text: doneSentence(edit, made.before, made.cv),');
    expect(card).toContain("return refuse(e.undoChanged, 'title');");
    // Whatever comes of an Undo, its row is gone: the focus goes to the card's title, never to the page.
    // (code() takes the comment out, so the pin holds the code around it.)
    expect(card).toContain("      setFocusAfter({ id: `${id}-title` });\n      if (!toSave) return refuse(e.undoChanged, 'title');");
  });

  it('says each refusal in one place: the row it was pressed in, under the title, or by the button', () => {
    // An Undo's press, like an edit that was saved, takes the last refusal with it: nothing else says it is over.
    expect(card).toMatch(/const toSave = undoToSave\([^)]*\);\s*setTicket\(null\);\s*setProblem\(null\);/);
    // One element, drawn by say(), by the title's line or by the button's, and which one is worked out from what is drawn.
    expect(card).toContain('const saying = pressedRow && editing && view && allowed ? rowSaying(pressedRow, editRows(view, allowed)) : null;');
    expect(card).toContain('const say = (row: string) => (row === saying ? refusal : null);');
    expect(card).toContain('{!button && saying === null && refusal}');
    expect(card).toContain('{button && refusal}');
    // Its uses: these three, and its own definition.
    expect(card.match(/\brefusal\b/g)).toHaveLength(4);
    expect(card.match(/<Reason /g)).toHaveLength(1);
    // Closing edit mode takes the rows away, and what was said in one with them.
    expect(card).toMatch(/setEditing\(false\);\s*setTicket\(null\);\s*setProblem\(null\);/);
  });

  it('an old refusal moves nothing: only its first drawing, and the one its own reading brings, are the answer', () => {
    // The place of the refusal is worked out at every draw, and another tab can move its row at any time after.
    expect(card).toContain('setProblem({ text, attempt: ++attempts.current, at, stale, reads: 0 });');
    expect(card).toContain('if (record !== seen) {\n    setSeen(record);\n    setProblem((current) => current && { ...current, reads: current.reads + 1 });\n  }');
    expect(card).toContain('const answering = problem !== null && problem.reads <= (problem.stale ? 1 : 0);');
    // By then it moves only a focus that still waits in the row that was pressed, and it is no alert.
    // Asked once for each answer and each place, not for each record that comes: the page would be moved again.
    expect(card).toMatch(/showBoth\(beside, line, beside\);\s*\}, \[problem\?\.attempt, saying\]\);/);
    const look = card.slice(card.indexOf('if (!problem) return;'), card.indexOf('}, [problem?.attempt, saying]);'));
    expect(look).toContain('if (!answering && !pressedIn?.contains(document.activeElement)) return;');
    expect(look.indexOf('if (!answering')).toBeLessThan(look.indexOf('focusAndShow('));
    expect(card).not.toContain('takeLostFocus');
  });

  it('never moves the focus or the page by itself: every answer asks where the user is by now', () => {
    expect(card).not.toMatch(/\.focus\(|scrollIntoView/);
    expect(card).toContain('focusAndShow(target, null, focusAfter.pressedIn);');
    // The row that was pressed is found before the save, and every way back is given it.
    expect(card).toContain("const pressedIn = document.getElementById(ids.row(row));");
    expect(card).toContain("if (focus !== 'undo') setFocusAfter({ ...focus, pressedIn });");
    // A refusal is brought on the screen beside what was pressed; it takes the focus itself where that stands for
    // something else now, and where the control under the focus left with the read after it (app/kept-focus.ts).
    expect(card).toContain('if (pressedRow && saying !== pressedRow.key) return focusAndShow(line, line, pressedIn);');
    expect(card).toContain('showBoth(beside, line, beside);');
    expect(card).toContain('<Reason id={`${id}-refused`} alert={answering} focusable>');
    expect(card).toContain('const kept = useKeptFocus({ standIn: () => document.getElementById(`${id}-refused`) });');
    expect(card.match(/<Card [^\n]*/g)).toEqual(['<Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4" {...kept}>']);
    expect(card).toContain('pressedIn={ticket.pressedIn}');
    // What was done is read out from a line that is always there, the Undo row's words too: with the user elsewhere
    // that row takes no focus, and has its 10 seconds.
    expect(card).toContain('const spoken = ticket ?? done;');
    expect(card).toContain('<p role="status" className="sr-only">');
    expect(card.match(/role="status"/g)).toHaveLength(1);
  });

  it('the editor only names an edit: it saves nothing and reads no record', () => {
    expect(editor).not.toMatch(/actions|saveCv|editToSave|undoToSave|readOf|useApp/);
    expect(editor).toMatch(/press\(\{ edit: 'hideLine'/);
  });
});

describe('the Undo row (components/UndoToast.tsx, E2b1)', () => {
  const toast = code('../components/UndoToast.tsx');

  it('takes the focus only when asked, and only when it first shows: the boards’ toast never steals it', () => {
    // The card's own focus effect runs after the toast's, so on the card this is masked; the boards rely on it.
    expect(toast).toContain('const focusOnShow = useRef(focusUndo ? { pressedIn } : null);');
    // Through the gate: a user who went on while a slow change saved keeps the focus they have (app/said.ts).
    expect(toast).toContain('if (focusOnShow.current) focusAndShow(undo.current, box.current, focusOnShow.current.pressedIn);');
    expect(toast).not.toContain('.focus()');
    expect(toast).toContain('focusUndo = false,');
  });

  it('Escape and the X are the user’s own close; the time running out is not', () => {
    expect(toast).toContain("if (event.key === 'Escape') onDismiss();");
    expect(toast).toContain('onClick={onDismiss}');
    expect(toast).toContain('const timer = setTimeout(onClose, left.current);');
  });
});

describe('every control in edit mode is named by what it acts on (E2b2, A5)', () => {
  const long = `Led the checkout rebuild across web and mobile, ${'with many more words '.repeat(8)}to the end.`;
  const bank = { ...proposalBank(), facts: proposalBank().facts.map((held) => (held.id === 'f_acme-checkout' ? { ...held, text: long } : held)) };
  const cv = (() => {
    const version = masterVersion(bank, '2026-12-05T10:00:00.000Z');
    if (!version) throw new Error('the fixture bank has facts a CV may use');
    // A line the bank can't show, twice under one role, so their names must differ.
    return { ...version, roles: version.roles.map((role) => (role.id === 'r_old' ? { ...role, facts: [...role.facts, { factIds: ['f_gone'], backs: [] }, { factIds: ['f_gone2'], backs: [] }] } : role)) };
  })();
  const view = versionView(cv, bank, undefined);
  const allowed = offers(cv, bank);
  const press = () => undefined;
  const say = () => null;
  const html = [
    renderToStaticMarkup(createElement(CvSectionsBlock, { allowed, base: 'b', press, say })),
    renderToStaticMarkup(createElement(CvSections, { cv: view.cv, words: strings.applications.savedCv, edit: cvEditSlots(view, allowed, 'b', press, say) })),
    renderToStaticMarkup(createElement(CvEditLists, { view, allowed, base: 'b', press, say })),
  ].join('');
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attributes = '', inner = '']) => ({
    name: /aria-label="([^"]*)"/.exec(attributes)?.[1]?.replace(/&#x27;/g, '’').replace(/&amp;/g, '&') ?? '',
    visible: inner.replace(/<[^>]*>/g, '').trim(),
  }));

  it('draws the controls it is meant to', () => {
    expect(buttons.length).toBeGreaterThan(30);
  });

  it('gives each button a name with its visible word first, then what it acts on', () => {
    const e = strings.applications.savedCv.edit;
    for (const { name, visible } of buttons) {
      expect(name, visible).not.toBe('');
      // The two Selects for the CV's one headline and one summary name the part itself.
      if (name === e.headlineLabel || name === e.summaryLabel) continue;
      expect(name, name).toMatch(/^[^:]+: \S/);
      // A Select's trigger shows its current choice, so only buttons with their own word are held to it.
      if (visible && !/^(Swap for…|React|Next\.js|TypeScript)$/.test(visible) && !name.startsWith(e.swapLabel) && !name.startsWith(e.showAs)) expect(name.startsWith(`${visible}:`), `${visible} / ${name}`).toBe(true);
    }
  });

  it('cuts a long line in the name only, and tells rows that can’t be shown apart by place', () => {
    const e = strings.applications.savedCv.edit;
    const names = buttons.map((button) => button.name);
    expect(names).toContain(e.named(e.hide, long));
    expect(e.named(e.hide, long).endsWith('…')).toBe(true);
    expect(html).toContain(long.replace(/’/g, '&#x27;'));
    expect(names).toContain(e.named(e.hide, e.heldBackAt(1, 2)));
    expect(names).toContain(e.named(e.hide, e.heldBackAt(2, 2)));
  });

  it('keeps an arrow’s tooltip its own word', () => {
    expect(html).toMatch(/aria-label="Move down: [^"]+" title="Move down"/);
  });
});
