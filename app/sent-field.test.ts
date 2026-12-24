import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { afterSending } from './sent-field';

describe('a field once what was typed in it is saved', () => {
  it('is empty when it still holds what was sent', () => {
    expect(afterSending('Go')('Go')).toBe('');
    // To the letter: a space typed after it is something typed since.
    expect(afterSending(' Go ')(' Go ')).toBe('');
  });

  it('keeps what was typed since, a word added to the sent one included', () => {
    expect(afterSending('Go')('Rust')).toBe('Rust');
    expect(afterSending('Go')('Go lang')).toBe('Go lang');
    expect(afterSending('Go')('')).toBe('');
  });

  it('a new skill in a fact’s form: its name is part of a draft, and is asked there', () => {
    expect(readFileSync(new URL('./screens/BankEdit.tsx', import.meta.url), 'utf8')).toContain('newOne.set((held) => ({ name: afterSending(name)(held.name) }));');
  });

  it('and the focus goes back to a fact’s New skill field only from there: its text may be typed in by then', () => {
    const form = readFileSync(new URL('./screens/BankEdit.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    expect(form).toContain("focusAndShow(document.getElementById(`${id}-skills`)?.querySelector('input'), null);");
    expect(form).not.toContain("querySelector('input')?.focus()");
  });

  // There are no DOM tests here: these hold that no field is emptied after a wait without a look.
  it.each([
    ['Add a skill', './screens/BankSkills.tsx', 'setName(afterSending(name));'],
    ['another name of a skill', './screens/BankSkills.tsx', 'setAlias(afterSending(alias));'],
    ['a word to avoid', './screens/BankParts.tsx', 'setWord(afterSending(word))'],
    ['the quote to mark', './screens/Applications.tsx', 'setQuote(afterSending(quote));'],
    ['its label', './screens/Applications.tsx', 'setLabel(afterSending(label));'],
    ['a key', './screens/Settings.tsx', 'setKey(afterSending(key));'],
  ])('%s', (_, path, line) => {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(source.split(line)).toHaveLength(2);
    const setter = line.slice(0, line.indexOf('('));
    expect(source).not.toContain(`${setter}('')`);
  });
});
