// Finding a person's name in text, the way "Delete a person" matches it (FR-9.5):
// the whole name, with case, accents and extra spaces set aside, so "Ana Lima"
// is in "Thanks, ana  lima!" but "Ana" is not in "Banana".
//
// The text is folded one character at a time, and each folded character
// remembers where it came from, so a match can be cut out of the original text
// span by span (`nameSpans`) and everything else stays byte for byte as it was.
// `namesPerson` and `nameSpans` read the same folding, so they always agree.

const MARK = /\p{M}/gu;
const SPACE = /\s/u;
const WORD = /[\p{L}\p{N}]/u;

export interface Folded {
  /** The folded text: lower case, accents off, each run of white space one space. */
  text: string;
  /** For each character of `text`, the start and end of the original character it came from. */
  from: { start: number; end: number }[];
}

/** The text folded for matching, with a map back to the original. */
export function foldWithMap(original: string): Folded {
  let text = '';
  const from: Folded['from'] = [];
  let at = 0;
  for (const char of original) {
    const start = at;
    at += char.length;
    if (SPACE.test(char)) {
      // A run of white space is one space, standing for the whole run.
      const last = from.at(-1);
      if (text.endsWith(' ') && last) last.end = at;
      else {
        text += ' ';
        from.push({ start, end: at });
      }
      continue;
    }
    const folded = char.normalize('NFKD').replace(MARK, '').toLowerCase();
    for (const piece of folded) {
      text += piece;
      for (let i = 0; i < piece.length; i++) from.push({ start, end: at });
    }
  }
  return { text, from };
}

/** The name as it is looked for: folded, with no space at either end. */
export function foldName(name: string): string {
  return foldWithMap(name).text.trim();
}

/** Where the whole name sits in the text, as spans of the original, in order and never overlapping. */
export function nameSpans(text: string, name: string): { start: number; end: number }[] {
  const wanted = foldName(name);
  if (wanted.length < 2) return [];
  const { text: haystack, from } = foldWithMap(text);
  const spans: { start: number; end: number }[] = [];
  for (let at = haystack.indexOf(wanted); at !== -1; ) {
    const before = haystack[at - 1];
    const after = haystack[at + wanted.length];
    if ((!before || !WORD.test(before)) && (!after || !WORD.test(after))) {
      const first = from[at];
      const last = from[at + wanted.length - 1];
      if (first && last) spans.push({ start: first.start, end: last.end });
      at = haystack.indexOf(wanted, at + wanted.length);
    } else at = haystack.indexOf(wanted, at + 1);
  }
  return spans;
}

/** True when `text` holds the whole name. */
export function namesPerson(text: string, name: string): boolean {
  return nameSpans(text, name).length > 0;
}
