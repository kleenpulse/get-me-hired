import { describe, expect, it } from 'vitest';
import { guardCell, parseCsv, writeCsv } from './csv';
import { APPLICATIONS_CSV_HEADER, APPLICATION_STATUSES, ATS, FOUND_VIA, OUTCOMES, TOUCH } from './applications';
import { LEADS_CSV_HEADER, LEAD_STATUSES, LEAD_TYPES } from './leads-csv';
import { SIGNALS } from './lead';

describe('parseCsv', () => {
  it('reads plain rows', () => {
    expect(parseCsv('a,b,c\n1,2,3\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
  });

  it('reads quoted fields with commas, quotes and line breaks', () => {
    const text = 'name,note\n"Quarry, Finch & Co","She said ""hi""\nthen left"\n';
    expect(parseCsv(text)).toEqual([
      ['name', 'note'],
      ['Quarry, Finch & Co', 'She said "hi"\nthen left'],
    ]);
  });

  it('keeps empty fields, at the start, middle and end', () => {
    expect(parseCsv(',a,,b,\n')).toEqual([['', 'a', '', 'b', '']]);
  });

  it('reads a last row with no line ending', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a,b\n1,')).toEqual([
      ['a', 'b'],
      ['1', ''],
    ]);
  });

  it('accepts CRLF and lone CR line endings', () => {
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a,b\r1,2\r')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('keeps a CRLF inside a quoted field as written', () => {
    expect(parseCsv('"one\r\ntwo",x\n')).toEqual([['one\r\ntwo', 'x']]);
  });

  it('drops a leading BOM', () => {
    expect(parseCsv('﻿a,b\n')).toEqual([['a', 'b']]);
  });

  it('skips empty and whitespace-only lines', () => {
    expect(parseCsv('a,b\n\n   \n1,2\n\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('keeps a row that is one quoted empty field', () => {
    expect(parseCsv('a\n""\n')).toEqual([['a'], ['']]);
  });

  it('keeps spaces around unquoted fields', () => {
    expect(parseCsv(' a , b \n')).toEqual([[' a ', ' b ']]);
  });

  it('treats a quote in the middle of an unquoted field as text', () => {
    expect(parseCsv('5" screen,ok\n')).toEqual([['5" screen', 'ok']]);
  });

  it('takes the rest of the text when a quote is never closed', () => {
    expect(parseCsv('a,"b,c\nd')).toEqual([['a', 'b,c\nd']]);
  });

  it('reads non-ASCII text', () => {
    expect(parseCsv('Zoë Ålund,“quoted” — café ☕\n')).toEqual([['Zoë Ålund', '“quoted” — café ☕']]);
  });

  it('returns no rows for empty text', () => {
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv('\n')).toEqual([]);
  });
});

describe('writeCsv', () => {
  it('writes LF line endings and ends with one LF', () => {
    expect(
      writeCsv([
        ['a', 'b'],
        ['1', '2'],
      ]),
    ).toBe('a,b\n1,2\n');
  });

  it('quotes only the fields that need it', () => {
    expect(writeCsv([['plain', 'has,comma', 'has "quote"', 'two\nlines', 'a\rb', ' padded ', '']])).toBe(
      'plain,"has,comma","has ""quote""","two\nlines","a\rb"," padded ",\n',
    );
  });

  it('writes no BOM by default, and one for Excel copies', () => {
    expect(writeCsv([['a']])).toBe('a\n');
    expect(writeCsv([['a']], { bom: true })).toBe('﻿a\n');
  });

  it('writes nothing for no rows', () => {
    expect(writeCsv([])).toBe('');
  });

  it('round-trips awkward values', () => {
    const rows = [
      ['', ' ', '"', '""', ',', '\n', '\r\n', 'a,"b"\nc'],
      ['; ', 'x; y', 'it is', 'Zoë', '\t', 'trailing ', ' leading', 'end'],
    ];
    expect(parseCsv(writeCsv(rows))).toEqual(rows);
    expect(parseCsv(writeCsv(rows, { bom: true }))).toEqual(rows);
  });
});

describe('the formula guard (FRD §11.2, D25)', () => {
  const TRIGGER = /^[=+\-@\t\r]/;
  /** A small seeded generator, so a failure can be replayed. */
  const rng = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  // A hostile alphabet, or the fuzz would almost never start a cell with a trigger.
  const ALPHABET = ["'", '=', '+', '-', '@', '\t', '\r', '\n', '"', ',', ' ', 'a'];

  it('writes a guarded value, then quotes it: never a quote outside the guard', () => {
    expect(writeCsv([['=1+1,x', 'b']])).toBe(`"'=1+1,x",b\n`);
    // Quoting is decided on the guarded value: it no longer starts with white space, so it needs no quotes.
    expect(writeCsv([['\tx', 'b']])).toBe(`'\tx,b\n`);
    expect(writeCsv([['\rx', 'b']])).toBe(`"'\rx",b\n`);
    expect(writeCsv([['-5', '+44 20 7946 0000', '@home', 'plain']])).toBe(`'-5,'+44 20 7946 0000,'@home,plain\n`);
    expect(writeCsv([["'=x", "''-y", "'plain"]])).toBe(`''=x,'''-y,'plain\n`);
  });

  it('reads each value back exactly, and only takes off a guard before a trigger', () => {
    const values = ['=1+1,x', '\tx', '\rx', '-5', '+44', '@home', "'=x", "''-y", "'plain", "'", 'a=b', ''];
    expect(parseCsv(writeCsv([values, ['end']]))).toEqual([values, ['end']]);
    expect(parseCsv(`'plain,''x\n`)).toEqual([["'plain", "''x"]]);
  });

  it('leaves the cells exactly as the file has them when asked', () => {
    expect(parseCsv(`'=x,'-y\n`, { formulaGuard: false })).toEqual([["'=x", "'-y"]]);
    expect(writeCsv([['=x']], { formulaGuard: false })).toBe('=x\n');
  });

  it('holds both properties for any cell (seeded, hostile alphabet)', () => {
    const next = rng(20261130);
    for (let run = 0; run < 3000; run++) {
      const rows = Array.from({ length: 1 + Math.floor(next() * 3) }, () =>
        // Two or more cells: a lone empty cell is a blank line, which the reader skips by design.
        Array.from({ length: 2 + Math.floor(next() * 3) }, () => Array.from({ length: Math.floor(next() * 6) }, () => ALPHABET[Math.floor(next() * ALPHABET.length)]).join('')),
      );
      const text = writeCsv(rows);
      // (a) No raw cell, after unquoting, starts with a trigger.
      for (const row of parseCsv(text, { formulaGuard: false })) for (const cell of row) expect(TRIGGER.test(cell), JSON.stringify(cell)).toBe(false);
      // (b) The guarded reader gives back the rows.
      expect(parseCsv(text)).toEqual(rows);
    }
  });

  it('never changes a name or fixed value the app writes (headers, statuses, labels, markers)', () => {
    const fixed = [
      ...LEADS_CSV_HEADER,
      ...APPLICATIONS_CSV_HEADER,
      ...LEAD_STATUSES,
      ...LEAD_TYPES,
      ...APPLICATION_STATUSES,
      ...FOUND_VIA,
      ...ATS,
      ...TOUCH,
      ...OUTCOMES,
      ...SIGNALS,
      // What leadToRow and contactText put in front of a value, and the confidence words.
      '~',
      'DM: ',
      'form: ',
      'apply: ',
      'method',
      'guess',
      'published (',
      'pattern (from ',
    ];
    for (const value of fixed) expect(guardCell(value), value).toBe(value);
  });
});
