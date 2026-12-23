import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanNotes, NOTES_MAX } from '@/core/lead';
import { boxAfter, placeAfter } from './note-place';
import { meetNotes } from './owed-notes';

/** The text with the caret drawn in it. */
const drawn = (text: string, at: number) => `${text.slice(0, at)}|${text.slice(at)}`;

/** What the box shows once words typed over `from` met what the note holds. `typed` has the caret drawn in it. */
function follow(from: string, typed: string, held: string): string {
  const at = typed.indexOf('|');
  const box = typed.replace('|', '');
  const next = boxAfter(box, meetNotes(held, from, cleanNotes(box)).notes);
  return drawn(next, placeAfter(box, next, at));
}

describe('the caret in a note another tab changed too', () => {
  it('stays where it was when they changed another line, above or below it', () => {
    expect(follow('Top\nEnd', 'Top\nEnd w|', 'Top\nNew\nEnd')).toBe('Top\nNew\nEnd w|');
    expect(follow('Top\nEnd', 'Top w|\nEnd', 'Top\nEnd\nNew')).toBe('Top w|\nEnd\nNew');
    expect(follow('1\n2\n3', '1\n2|\n3', '1!\n2\n3!')).toBe('1!\n2|\n3!');
  });

  it('is in the user’s own line when theirs starts with the same words, above it or below it', () => {
    expect(follow('Call Bo tomorrow', 'Cal|l Bo tomorrow', 'Call Ann\n\nCall Bo tomorrow')).toBe('Call Ann\n\nCal|l Bo tomorrow');
    expect(follow('Call Bo tomorrow', 'Cal|l Bo tomorrow', 'Call Bo tomorrow\n\nCall Ann')).toBe('Cal|l Bo tomorrow\n\nCall Ann');
    expect(follow('', 'Call B|', 'Call Ann')).toBe('Call Ann\n\nCall B|');
  });

  it('is in the lower one of two equal lines, where the user’s stand when both wrote at one place', () => {
    expect(follow('a\na', 'a\na|', 'a\na\na')).toBe('a\na\na|');
    expect(follow('A', 'A\n|\nmine', 'A\n\ntheirs')).toBe('A\n\ntheirs\n|\nmine');
  });

  it('is after the user’s own words when both changed one line', () => {
    expect(follow('Call Bo', 'Call Bo on|', 'Call Bo or Dee')).toBe('Call Bo or Dee\n\non|');
    expect(follow('Call Bo\nEnd', 'Call Bo on|\nEnd', 'Call Bo or Dee\nEnd')).toBe('Call Bo or Dee\n\non|\nEnd');
    // In the part of the line that is in the note only once, theirs: before the user's own words.
    expect(follow('Call Bo', 'Cal|l Bo on', 'Call Bo or Dee')).toBe('Call Bo or Dee\n\n|on');
  });

  it('nothing typed: it follows the line they changed, by the words before or after it', () => {
    expect(follow('Call Bo now', 'Call Bo| now', 'Call Bo or Dee now')).toBe('Call Bo| or Dee now');
    expect(follow('Call Bo now', 'Call Bo now|', 'Call Dee now')).toBe('Call Dee now|');
    expect(follow('Bo', 'Bo|', 'Bo and Bo')).toBe('Bo| and Bo');
    expect(follow('Call Bo tomorrow', 'Cal|l Bo tomorrow', 'Call Ann, Call Bo tomorrow')).toBe('Call Ann, Cal|l Bo tomorrow');
  });

  it('is at the end of the line above when they took its line out, and at the end of a note that was empty', () => {
    expect(follow('1\n2\n3', '1\n2|\n3', '1\n3')).toBe('1|\n3');
    expect(follow('1\n2', '1|\n2', '2')).toBe('|2');
    expect(follow('', '|', 'Theirs')).toBe('Theirs|');
  });

  it('every place in every line the user wrote is in that line after it (3,000 seeded meetings)', () => {
    let seed = 7;
    const random = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    let id = 0;
    let moved = 0;
    let shortened = 0;
    for (let round = 0; round < 3000; round += 1) {
      const from = Array.from({ length: 1 + random(5) }, () => ['', 'Call', `old${(id += 1)} words`][random(3)]!);
      const change = (who: string) => {
        const lines = [...from];
        const at = random(lines.length + 1);
        const fresh = Array.from({ length: 1 + random(2) }, () => `Call ${who}${(id += 1)} now`);
        lines.splice(at, random(3), ...fresh);
        return { text: lines.join('\n'), fresh };
      };
      const mine = change('mine');
      const typed = cleanNotes(mine.text);
      const now = meetNotes(cleanNotes(change('theirs').text), cleanNotes(from.join('\n')), typed).notes;
      const next = boxAfter(typed, now);
      if (next !== typed) moved += 1;
      for (const line of mine.fresh) {
        const start = typed.indexOf(line);
        // When both went on from the same word, that word stands in theirs, and the user's line holds what they added.
        const shared = next.split('\n').includes(line) ? 0 : 'Call '.length;
        if (shared) shortened += 1;
        for (let at = 0; at <= line.length; at += 1) {
          const place = placeAfter(typed, next, start + at);
          const its = drawn(next, place).split('\n').find((one) => one.includes('|'));
          expect(its, JSON.stringify({ from, typed, now, at })).toBe(drawn(line.slice(shared), Math.max(0, at - shared)));
        }
      }
    }
    expect(moved).toBeGreaterThan(2000);
    expect(shortened).toBeGreaterThan(20);
  });
});

describe('the white space just typed', () => {
  it('goes back at the note’s end, where it changes nothing that is stored', () => {
    expect(follow('Top\nEnd', 'Top\nEnd w |', 'Top\nNew\nEnd')).toBe('Top\nNew\nEnd w |');
    expect(follow('Call Bo', 'Call Bo on |', 'Call Bo or Dee')).toBe('Call Bo or Dee\n\non |');
    expect(follow('A', 'A\nmine\n|', 'A\ntheirs')).toBe('A\ntheirs\nmine\n|');
  });

  it('goes back after the user’s last word when their line is below it', () => {
    expect(follow('A', 'A b |', 'A\ntheirs')).toBe('A b |\ntheirs');
    expect(follow('A', 'A\n|', 'A\ntheirs')).toBe('A\n|\ntheirs');
  });

  it('is there still when both changed one line inside the note', () => {
    expect(follow('Call Bo\nEnd', 'Call Bo on |\nEnd', 'Call Bo or Dee\nEnd')).toBe('Call Bo or Dee\n\non |\nEnd');
  });

  it('left out, it takes nothing with it: the caret is after the user’s last word', () => {
    expect(drawn('Call Bo on\nTheirs', placeAfter('Call Bo on ', 'Call Bo on\nTheirs', 11))).toBe('Call Bo on|\nTheirs');
    expect(drawn('Call Bo on \nTheirs', placeAfter('Call Bo on', 'Call Bo on \nTheirs', 10))).toBe('Call Bo on| \nTheirs');
  });

  it('is left out when the user’s words gave way, when there are none, and when the note would be too long', () => {
    const long = 'x'.repeat(NOTES_MAX - 4);
    expect(boxAfter('Old words ', long)).toBe(long);
    expect(boxAfter('  ', 'Theirs')).toBe('Theirs');
    const full = `${'x'.repeat(NOTES_MAX - 1)}y`;
    expect(boxAfter('y ', full)).toBe(full);
    expect(boxAfter('y ', full.slice(1))).toBe(`${full.slice(1)} `);
  });

  it('never changes what is stored when it goes back at the end, and is all that is added otherwise', () => {
    for (const [from, typed, held] of [['A', 'A b ', 'A\nT'], ['A', 'A\nT m ', 'A\nT'], ['', 'm\n\n', 'T'], ['A\nB', 'A x \nB', 'A y\nB']] as const) {
      const now = meetNotes(held, from, cleanNotes(typed)).notes;
      const next = boxAfter(typed, now);
      expect(next.replace(/\s/g, '')).toBe(now.replace(/\s/g, ''));
      if (next.startsWith(now)) expect(cleanNotes(next)).toBe(now);
    }
  });
});

describe('the box (it needs a browser: these hold only where each step stands)', () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const hook = source('./use-notes.ts');

  it('is drawn before the next key: a read in a layout effect, the saver’s timer at once', () => {
    expect(hook).toMatch(/useLayoutEffect\(\(\) => \{\n\s+if \(held === lastSaved\.current\) return;/);
    expect(hook).toContain('window.setTimeout(() => flushSync(run), ms)');
    // Only there: React can't draw at once inside an effect or while a card goes away.
    expect(hook.match(/flushSync\(/g)).toHaveLength(1);
  });

  it('counts the text as saved in the same step that sets it, and gives the selection back after it is drawn', () => {
    const show = hook.slice(hook.indexOf('const show = (now: string) => {'), hook.indexOf('if (!saver.current) {'));
    expect(show).toContain('saver.current?.saved(now);');
    expect(show).toContain('if (!box || document.activeElement !== box) return setText(now);');
    expect(show).toContain('const next = owed && !document.hasFocus() ? now : spaced;');
    expect(show).toContain('if (owed && next === spaced) saver.current?.change(next);');
    expect(show).toContain('const was = next === now ? box.value.trimEnd() : box.value;');
    expect(show).toContain('placeAfter(was, next, Math.min(at, was.length))');
    expect(show).toMatch(/setText\(next\);\n\s+\};\n\s*$/);
    expect(hook.match(/setText\(/g)).toHaveLength(3);
    // Before the effect that follows a read, or it would use up a place that read has just set.
    expect(hook.indexOf('box.setSelectionRange(to.start, to.end, to.direction);')).toBeLessThan(hook.indexOf('if (held === lastSaved.current) return;'));
    expect(hook).toMatch(/box\.scrollTop = to\.scrollTop;\n\s+\}, \[text\]\);/);
  });

  it('both boxes hand it their element', () => {
    for (const path of ['../components/LeadCard.tsx', './screens/Applications.tsx']) expect(source(path)).toMatch(/<textarea\n\s+ref=\{box\.area\}/);
  });
});
