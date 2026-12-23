// What a notes box shows when its note became another text while the user types in it: another tab changed the same
// note, and the box takes in what came of both (owed-notes.ts). A browser puts the caret at the end of a box whose
// text is set, so the next keys would land in the other tab's words. Here a place in the box goes where its line went,
// and the space just typed isn't lost. Pure: no React, no DOM.

import { NOTES_MAX } from '@/core/lead';

/**
 * For each line of `old`, the line of `now` it became, or -1. Only equal lines are taken as one, in their order. Of two
 * that fit, the lower one: where both tabs wrote at one place, the user's lines stand below the other's.
 */
function linesKept(old: readonly string[], now: readonly string[]): number[] {
  const kept = old.map(() => -1);
  // The most lines the first i of one and the first j of the other have in common.
  const common = [new Uint16Array(now.length + 1)];
  for (let i = 1; i <= old.length; i += 1) {
    const above = common[i - 1]!;
    const row = new Uint16Array(now.length + 1);
    for (let j = 1; j <= now.length; j += 1) row[j] = old[i - 1] === now[j - 1] ? above[j - 1]! + 1 : Math.max(above[j]!, row[j - 1]!);
    common.push(row);
  }
  let a = old.length;
  let b = now.length;
  while (a > 0 && b > 0) {
    if (old[a - 1] === now[b - 1]) kept[(a -= 1)] = b -= 1;
    else if (common[a - 1]![b]! >= common[a]![b - 1]!) a -= 1;
    else b -= 1;
  }
  return kept;
}

/** A place in a line that became another line: with the words both have before it, or after it. */
function placeInLine(old: string, now: string, at: number): number {
  const shorter = Math.min(old.length, now.length);
  let before = 0;
  while (before < shorter && old[before] === now[before]) before += 1;
  let after = 0;
  while (after < shorter && old.at(-1 - after) === now.at(-1 - after)) after += 1;
  const fromEnd = old.length - at;
  // Both can hold ("Bo" that became "Bo and Bo"): the longer one tells more.
  if (at <= before && (before >= after || fromEnd > after)) return at;
  return Math.max(0, now.length - fromEnd);
}

/** Where a place in the text `old` is once it became `now`. */
export function placeAfter(old: string, now: string, at: number): number {
  // Nothing of the user's to stay with.
  if (!old.trim()) return now.length;
  const was = old.split('\n');
  const lines = now.split('\n');
  // A note is stored without the white space at its end, so a line is the same one with or without its own.
  const bare = (all: string[]) => all.map((one) => one.trimEnd());
  const above = old.slice(0, at).split('\n');
  const line = above.length - 1;
  const inLine = above[line]!.length;
  const start = (index: number) => lines.slice(0, index).reduce((sum, one) => sum + one.length + 1, 0);

  const kept = linesKept(bare(was), bare(lines));
  if (kept[line]! >= 0) return start(kept[line]!) + Math.min(inLine, lines[kept[line]!]!.length);

  // The line is another one now. It stands between the nearest lines that were kept.
  let up = line - 1;
  while (up >= 0 && kept[up]! < 0) up -= 1;
  let down = line + 1;
  while (down < was.length && kept[down]! < 0) down += 1;
  const first = up < 0 ? 0 : kept[up]! + 1;
  const end = down < was.length ? kept[down]! : lines.length;
  // It was taken out: the end of the line above.
  if (first >= end) return first === 0 ? 0 : start(first) - 1;
  // Counted from below, since the user's lines are the lower ones.
  const to = Math.max(first, end - (down - line));
  return start(to) + placeInLine(was[line]!, lines[to]!, inLine);
}

/**
 * What the box shows when the note it holds became `now`. A note is stored without the white space at its end, so the
 * space or the new line the user just typed isn't in it, and the next word would be glued to the last: it goes back
 * where the user's text ends. At the note's own end that changes nothing that is stored.
 */
export function boxAfter(shown: string, now: string): string {
  const words = shown.trimEnd();
  const space = shown.slice(words.length);
  const word = /\S+$/.exec(words)?.[0];
  if (!space || !word || now.length + space.length > NOTES_MAX) return now;
  const at = placeAfter(words, now, words.length);
  // Only after the user's own last word: when their text gave way, the space has no place.
  return now.slice(0, at).endsWith(word) ? now.slice(0, at) + space + now.slice(at) : now;
}
