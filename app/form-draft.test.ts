import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { changed, type Draft } from './form-draft';

// A form that closes once it is saved stands still while it is being saved (app/form-draft.ts). There are no DOM tests
// here: these hold the rule, and that every such form keeps what is typed in it in the one draft that follows it.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const edit = source('./screens/BankEdit.tsx');
const parts = source('./screens/BankParts.tsx');
const applications = source('./screens/Applications.tsx');
const bank = source('./screens/Bank.tsx');
const extras = source('./screens/BankCvExtras.tsx');
const fields = source('../components/fields.tsx');

/** A component's own code. */
const component = (code: string, name: string) => {
  const start = code.search(new RegExp(`^(export )?function ${name}[<(]`, 'm'));
  expect(start, name).toBeGreaterThanOrEqual(0);
  return code.slice(start, code.indexOf('\n}\n', start) + 3);
};
const FORMS: [string, string][] = [
  ['EntryForm', edit],
  ['FactForm', edit],
  ['HeadlineForm', parts],
  ['SummaryForm', parts],
  ['EducationForm', parts],
  ['AwardForm', parts],
  ['SampleForm', parts],
  ['LimitForm', parts],
  ['NewApplication', applications],
];

describe('changed', () => {
  const held: Draft<{ text: string; ids: string[] }> = { value: { text: 'one', ids: ['a'] }, dirty: false };

  it('takes a change, and counts it as typed', () => {
    expect(changed(held, { text: 'two' }, false)).toEqual({ value: { text: 'two', ids: ['a'] }, dirty: true });
    // On what the form holds then, not on what was drawn: two changes in one step both count.
    expect(changed(held, (now) => ({ ids: [...now.ids, 'b'] }), false).value.ids).toEqual(['a', 'b']);
    expect(held).toEqual({ value: { text: 'one', ids: ['a'] }, dirty: false });
  });

  it('changes nothing while a save runs: the very same draft, so nothing is drawn again', () => {
    expect(changed(held, { text: 'two' }, true)).toBe(held);
    expect(changed(held, () => ({ ids: [] }), true)).toBe(held);
  });
});

describe('every form that closes once it is saved', () => {
  it.each(FORMS)('%s keeps what is typed in the draft, and in no state of its own', (name, code) => {
    const own = component(code, name);
    expect(own).toMatch(/useDraft[<(]/);
    // A state beside the draft is one a control could change while the save runs. These two hold no word of the user's:
    // what a summary's links were when it opened, and what a new application opened with, its errors and its save.
    const states = [...own.matchAll(/const \[(\w+)[^\]]*\] = useState/g)].map((found) => found[1]);
    expect(states).toEqual({ SummaryForm: ['start'], NewApplication: ['opened', 'showErrors', 'problem', 'busy'] }[name] ?? []);
  });

  it.each(FORMS)('%s: each control changes the draft alone', (name, code) => {
    const own = component(code, name);
    const handlers = [...own.matchAll(/onChange=\{(?:\((\w+|\{[^}]*\})?\) => )?([^\n]*)/g)].map((found) => found[2]!);
    expect(handlers.length).toBeGreaterThan(0);
    for (const handler of handlers) expect(handler).toMatch(/^\{?$|\b(?:set|draft\.set|newOne\.set|toggle)\(/);
  });

  it.each(FORMS)('%s: its longer text is read-only as well', (name, code) => {
    for (const [area] of component(code, name).matchAll(/<textarea[\s\S]*?\/>/g)) expect(area).toContain('readOnly={busy}');
  });

  it('asks the save itself at each change, not the last draw', () => {
    expect(source('./form-draft.ts')).toContain('setDraft((held) => changed(held, change, saving.current))');
    expect(edit).toContain('return { run, busy, saving: working, reason, refuse: store.refuse };');
    for (const [name, code] of FORMS) expect(component(code, name), name).toMatch(name === 'NewApplication' ? /useDraft\(opened, working\)/ : /\bsaving\b[\s\S]*useDraft/);
  });

  it('its Cancel is off with its Save: what is being saved can’t be taken back', () => {
    for (const [name, code] of [['EntryForm', edit], ['FactForm', edit], ['FormCard', parts], ['NewApplication', applications]] as const) {
      const own = component(code, name);
      const cancel = own.slice(own.lastIndexOf('<Button'));
      expect(cancel, name).toContain('<Button\n            disabled={busy}\n            onClick={async (event) => {');
      expect(cancel, name).toContain("'discard'");
    }
  });
});

describe('the fields they share', () => {
  it('take nothing in inside a form that is being saved', () => {
    expect(component(fields, 'TextField')).toContain('readOnly={saving}');
    const chips = component(fields, 'ChipField');
    expect(chips).toContain('readOnly={saving}');
    // The words not yet a chip are the field's own state, and leaving the field turns them into chips.
    for (const step of ['add = (raw: string)', 'take = ()', 'remove = (item: string)', 'addIdea = (idea: string)']) expect(chips).toContain(`const ${step} => {\n    if (saving) return;\n`);
    expect(chips).toContain('onBlur={take}');
  });

  it('are told by the two shells, and not by Person, which stays open', () => {
    expect(component(edit, 'SaveForm')).toContain('<FormSaving value={closes && busy}>{children}</FormSaving>');
    expect(component(parts, 'FormCard')).toContain('<FormSaving value={busy}>{children}</FormSaving>');
    expect(edit.match(/<SaveForm [^>]*>/g)).toEqual(['<SaveForm onSave={save} busy={busy}>', '<SaveForm onSave={save} busy={busy}>', '<SaveForm onSave={save} busy={busy} closes={false}>']);
  });
});

describe('Person, which stays open', () => {
  it('is saved only when it still holds what was sent: the words typed since are asked about on the way out', () => {
    const own = component(edit, 'PersonForm');
    expect(own).toContain('const sent = value;');
    expect(own).toContain("if (result?.kind === 'ok' && shown.current === sent) {\n      clean(sent);\n      setSaved(true);\n    }");
  });
});

describe('a save that lands', () => {
  it.each([
    ['BankEdit', edit, 'const closeForm = (', 'return say(words);', ['EntryForm', 'FactForm']],
    ['BankParts', parts, 'const close = (', 'return setNotice(line);', ['HeadlineForm', 'SummaryForm', 'EducationForm', 'AwardForm', 'LimitForm', 'SampleForm']],
  ] as const)('%s: closes only the form it came from', (_, code, closer, words, forms) => {
    const close = code.slice(code.indexOf(closer), code.indexOf('\n  };', code.indexOf(closer)));
    expect(close).toContain(`if (opening !== shownOpening.current) ${words}`);
    expect(close.indexOf('if (opening !==')).toBeLessThan(close.indexOf('formDirty.current = false;'));
    // Each opening starts a form anew: the words of the one before never stand in it.
    expect(code).toContain('setOpening((count) => count + 1);');
    for (const form of forms) for (const [use] of code.matchAll(new RegExp(`<${form}\\b[^>]*`, 'g'))) expect(use, form).toContain('key={opening}');
  });
});

describe('the import’s cards, which go with their add', () => {
  it('change nothing while it runs, by the flag Bank holds: it is still on after a way out of the tab and back', () => {
    expect(component(bank, 'SuggestionCard')).toContain('if (!adding.busy) onChange(update);');
    // Beside that, only a refusal changes the card, on what it holds then.
    expect(component(bank, 'SuggestionCard').match(/\bonChange\(/g)).toHaveLength(2);
    expect(bank).toContain('<FormSaving value={cardAdd(item.id).busy}>');
    expect(bank.slice(bank.indexOf('function EditBox('))).toContain('readOnly={saving}');
    for (const card of ['CvSkillsCard', 'CvLinksCard', 'ProfileDetailsCard']) expect(component(extras, card), card).toContain('if (adding.busy) return;');
    expect(component(extras, 'CvLinksCard').match(/<TextField readOnly=\{adding\.busy\}/g)).toHaveLength(2);
  });
});
