// A small RFC 4180 reader and writer for the hunt files (FRD §11.2).
//
// The reader is lenient because files may come from the agent skill, a
// spreadsheet or a text editor. The writer is strict: UTF-8 with no BOM, LF
// line endings, and quotes only where a field needs them.

const BOM = '﻿';

/**
 * The formula guard (FRD §11.2, D25). A spreadsheet runs a cell that starts
 * with = + - @, a tab or a carriage return as a formula, so on write such a cell
 * gets one leading ' and on read one is taken off again. It works on the cell's
 * value: before quoting on write, after unquoting on read. A cell that already
 * starts with one or more ' and then a trigger gets one more, so every value
 * reads back exactly as it was written. The one loss: a cell in a file written
 * before the guard, typed by hand as '=x, reads back as =x.
 */
const NEEDS_GUARD = /^'*[=+\-@\t\r]/;
const GUARDED = /^'+[=+\-@\t\r]/;
export const guardCell = (value: string): string => (NEEDS_GUARD.test(value) ? `'${value}` : value);
export const unguardCell = (value: string): string => (GUARDED.test(value) ? value.slice(1) : value);

export interface ReadCsvOptions {
  /** Take the formula guard's ' off each value. On unless a caller needs the cells exactly as the file has them. */
  formulaGuard?: boolean;
}

/**
 * Parses CSV text into rows of fields. Accepts LF, CRLF or CR line endings and
 * a leading BOM. Empty lines are skipped. It never throws: a quote that is
 * never closed takes the rest of the text as its field.
 */
export function parseCsv(text: string, options: ReadCsvOptions = {}): string[][] {
  const value = options.formulaGuard === false ? (cell: string) => cell : unguardCell;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  // True once the current field began with a quote, so `""` is an empty field and not a missing one.
  let quoted = false;

  const endRow = () => {
    row.push(value(field));
    const blank = row.length === 1 && field.trim() === '' && !quoted;
    if (!blank) rows.push(row);
    row = [];
    field = '';
    quoted = false;
  };

  let i = text.startsWith(BOM) ? 1 : 0;
  for (; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char !== '"') {
        field += char;
      } else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        inQuotes = false;
      }
      continue;
    }

    if (char === '"' && field === '' && !quoted) {
      inQuotes = true;
      quoted = true;
    } else if (char === ',') {
      row.push(value(field));
      field = '';
      quoted = false;
    } else if (char === '\n') {
      endRow();
    } else if (char === '\r') {
      if (text[i + 1] === '\n') i++;
      endRow();
    } else {
      field += char;
    }
  }

  // The last row may have no line ending.
  if (field !== '' || quoted || row.length > 0) endRow();

  return rows;
}

export interface WriteCsvOptions {
  /** Start the file with a BOM so Excel reads it as UTF-8. Only for "Export for Excel" copies. */
  bom?: boolean;
  /**
   * Guard cells a spreadsheet would run as formulas. On for every file the app writes; off only for a form that
   * is hashed and never written, so a settled copy hashes the same before and after the guard (folder-sync.ts).
   */
  formulaGuard?: boolean;
}

const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

function writeField(value: string): string {
  return NEEDS_QUOTES.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** Writes rows as CSV with LF line endings, ending with one LF. Each value is guarded first, then quoted. */
export function writeCsv(rows: readonly (readonly string[])[], options: WriteCsvOptions = {}): string {
  const cell = options.formulaGuard === false ? writeField : (value: string) => writeField(guardCell(value));
  const body = rows.map((row) => row.map(cell).join(',') + '\n').join('');
  return options.bom ? BOM + body : body;
}
