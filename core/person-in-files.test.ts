// Finding a deleted person in a folder's files and copies (FR-9.5, FRD D24).
// The stated property, both ways: a file holding one of their addresses or their
// whole name in any value is always found; a file holding neither is never found.

import { describe, expect, it } from 'vitest';
import { writeCsv } from './csv';
import { checkFile, isDeletableCopy, isKeptCopy, valueHoldsPerson, type PersonToFind } from './person-in-files';

const ana: PersonToFind = { name: 'Ana Okoro', addresses: ['ana@okoro.example'], byName: true };
const enc = (text: string) => new TextEncoder().encode(text);
const check = (path: string, text: string, person = ana) => checkFile(path, enc(text), person);

describe('one value', () => {
  it('finds the whole name with case, accents and spacing aside, and an address as written or percent-encoded once', () => {
    for (const text of ['Ana Okoro', 'thanks, ana  okoro!', 'ÀNA OKORO', 'Ana\nOkoro', '**Ana Okoro**', '[Ana Okoro](https://x.example)', 'ANA@Okoro.Example', 'mailto:ana%40okoro.example', 'up 42% then mailto:ana%40okoro.example']) {
      expect(valueHoldsPerson(text, ana), text).toBe(true);
    }
  });

  it('finds neither in near words, and only addresses when the name is the company\'s', () => {
    for (const text of ['Banana Okoro', 'Ana Okorola', 'Anaokoro', 'Ana', 'Okoro', 'ana@okoro.examples.net'.replace('examples', 'exampl'), 'Ana **Okoro**']) {
      expect(valueHoldsPerson(text, ana), text).toBe(false);
    }
    const company: PersonToFind = { ...ana, byName: false };
    expect(valueHoldsPerson('Ana Okoro', company)).toBe(false);
    expect(valueHoldsPerson('write to ana@okoro.example', company)).toBe(true);
  });

  it('never finds an address inside a longer one, the erasure\'s rule too (FRD D24)', () => {
    for (const text of ['joana@okoro.example', 'jo.ana@okoro.example', 'ana@okoro.example.net', 'mailto:joana%40okoro.example', 'Contactana@okoro.example']) {
      expect(valueHoldsPerson(text, { ...ana, byName: false }), text).toBe(false);
    }
    expect(valueHoldsPerson('joana@okoro.example, ana@okoro.example.', { ...ana, byName: false })).toBe(true);
    // A space written as %20 right before it: decoded once, it is whole.
    expect(valueHoldsPerson('q=%20ana%40okoro.example', { ...ana, byName: false })).toBe(true);
    // The copy scan: a copy that holds only a longer address is not one that holds them.
    expect(check('leads.csv', writeCsv([['email'], ['joana@okoro.example']]), { ...ana, byName: false })).toBe('clear');
    expect(check('runs/2026-11-28.md', '- Contact: Jo (Founder). joana@okoro.example', { ...ana, byName: false })).toBe('clear');
    expect(check('runs/2026-11-28.md', '- Contact: Ana (Founder). ana@okoro.example', { ...ana, byName: false })).toBe('holds');
  });
});

describe('a file, read as its values', () => {
  it('reads a CSV\'s cells: a doubled quote, a line break in a cell, the formula guard', () => {
    expect(check('leads.csv', writeCsv([['name', 'note'], ['Ana\nOkoro', 'said "hi"']]))).toBe('holds');
    expect(check('leads.csv', writeCsv([['name'], ['@Ana Okoro']]))).toBe('holds');
    expect(check('leads.csv', writeCsv([['note'], ['said "hi" to Ana Okoro']]))).toBe('holds');
    // Quotes inside the name are not folded away: "Ana" Okoro is another spelling.
    expect(check('leads.csv', writeCsv([['name'], ['"Ana" Okoro']]))).toBe('clear');
    expect(check('leads.csv', writeCsv([['name'], ['Banana Okoro']]))).toBe('clear');
  });

  it('reads a JSON file\'s strings, escapes undone, keys too; a broken one can\'t be checked', () => {
    expect(check('get-me-hired.json', '{"leads":{"k":{"people":["\\u0041na Okoro"]}}}')).toBe('holds');
    expect(check('get-me-hired.json', '{"ana@okoro.example":1}')).toBe('holds');
    expect(check('get-me-hired.json', '{"x":"Banana"}')).toBe('clear');
    expect(check('get-me-hired.json', '{ broken')).toBe('unreadable');
  });

  it('reads Markdown as text: a name split across a line is found, one with markup inside it is not (a stated limit)', () => {
    expect(check('runs/2026-11-28.md', '- Contact: Ana\nOkoro, founder')).toBe('holds');
    expect(check('runs/2026-11-28.md', '- Contact: Ana **Okoro**')).toBe('clear');
  });

  it('can\'t check a file that isn\'t UTF-8: a UTF-16 file saved by a spreadsheet', () => {
    const utf16 = new Uint8Array([0xff, 0xfe, ...[...'Ana Okoro'].flatMap((char) => [char.charCodeAt(0), 0])]);
    expect(checkFile('leads.csv', utf16, ana)).toBe('unreadable');
    expect(checkFile('leads.csv', new Uint8Array([0x41, 0xc3]), ana)).toBe('unreadable');
  });
});

describe('the property, fuzzed both ways (seeded)', () => {
  it('holds for 600 files of every kind: found exactly when the name or an address was put in', () => {
    let state = 2026;
    const next = () => {
      state = (state * 1103515245 + 12345) % 2 ** 31;
      return state / 2 ** 31;
    };
    const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)] as T;
    // Near words that never form the name or hold the address on their own or side by side.
    const words = ['Banana', 'Okorola', 'Anaokoro', 'Anna', 'Okoro', 'Acme', 'lead', 'seed', 'ana@other.example', 'okoro.example', 'Ana-Lima', '"', ',', '\n', '42%', 'é'];
    const inserts = ['Ana Okoro', 'ANA  OKORO', 'Ana\nOkoro', 'Àna Okoro', 'ana@okoro.example', 'ANA@OKORO.EXAMPLE', 'mailto:ana%40okoro.example'];
    const value = (insert: boolean) => {
      const parts = Array.from({ length: 1 + Math.floor(next() * 5) }, () => pick(words));
      if (insert) parts.splice(Math.floor(next() * (parts.length + 1)), 0, pick(inserts));
      return parts.join(' ');
    };
    for (let run = 0; run < 600; run++) {
      const holds = next() < 0.5;
      const values = Array.from({ length: 1 + Math.floor(next() * 4) }, () => value(false));
      if (holds) values[Math.floor(next() * values.length)] = value(true);
      const kind = pick(['csv', 'json', 'md'] as const);
      const text =
        kind === 'csv'
          ? writeCsv([values])
          : kind === 'json'
            ? // Every letter A escaped, as a serializer may write it.
              JSON.stringify({ values }).replace(/A/g, '\\u0041')
            : values.join('\n');
      const path = kind === 'csv' ? 'leads.csv' : kind === 'json' ? 'get-me-hired.json' : 'runs/2026-11-28.md';
      expect(check(path, text), `run ${run}: ${JSON.stringify(text)}`).toBe(holds ? 'holds' : 'clear');
    }
  });
});

describe('which copied files may be deleted (approved by the owner)', () => {
  it('names the six kinds and their beside copies, and nothing else', () => {
    const hash8 = 'a1b2c3d4';
    const hash64 = 'f'.repeat(64);
    for (const path of [
      'leads.csv',
      `leads-${hash8}.csv`,
      `leads-${hash64}.csv`,
      'get-me-hired.json',
      `get-me-hired-${hash8}.json`,
      'applications.csv',
      'runs/2026-11-28.md',
      'runs/2026-11-28-2.md',
      `runs/2026-11-28-${hash8}.md`,
      'applications/2026-11-30-acme-engineer/posting.md',
      `applications/2026-11-30-acme-engineer/brief-${hash8}.json`,
    ]) {
      expect(isDeletableCopy(path), path).toBe(true);
    }
    for (const path of [
      '.complete',
      'profile.md',
      `profile-${hash8}.md`,
      'bank.json',
      `bank-${hash8}.json`,
      'notes.txt',
      'leads.csv.bak',
      'LEADS.csv',
      `leads-${hash8.toUpperCase()}.csv`,
      'leads-abc.csv',
      'runs/notes.md',
      'runs/2026-11-28.md/x',
      'applications/x/other.md',
      '../leads.csv',
      'sub/leads.csv',
    ]) {
      expect(isDeletableCopy(path), path).toBe(false);
    }
    expect(isKeptCopy('profile.md') && isKeptCopy('bank.json') && isKeptCopy(`bank-${hash8}.json`)).toBe(true);
    expect(isKeptCopy('leads.csv')).toBe(false);
  });
});
