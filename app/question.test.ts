import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isAnswer, SEEN_AFTER_MS } from './question';

describe('a press answers a question only once it could be seen', () => {
  it('is no answer before that: the second press of a double click, or one made before the question was drawn', () => {
    expect(isAnswer(1000, 1000)).toBe(false);
    expect(isAnswer(1000, 1200)).toBe(false);
    expect(isAnswer(1000, 1000 + SEEN_AFTER_MS - 1)).toBe(false);
    expect(isAnswer(1000, 940)).toBe(false);
  });

  it('is no answer while no question is open', () => {
    expect(isAnswer(Infinity, 1000)).toBe(false);
  });

  it('is an answer from then on', () => {
    expect(isAnswer(1000, 1000 + SEEN_AFTER_MS)).toBe(true);
    expect(isAnswer(1000, 60_000)).toBe(true);
  });

  it('waits longer than a slow double click', () => {
    // Windows' default time between the two clicks.
    expect(SEEN_AFTER_MS).toBeGreaterThan(500);
  });
});

describe('the questions that use it (they need a browser: these hold only where the rule stands)', () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

  it('a confirm dialog’s yes goes through it, by the open request’s own id; its Cancel, Escape and backdrop don’t', () => {
    const code = source('../components/ConfirmDialog.tsx');
    expect(code).toContain('if (yes && !(openedAt.current.id === current.current?.id && isAnswer(openedAt.current.at, event.timeStamp))) return;');
    expect(code).toContain('onDecide={press}');
    expect(code).toMatch(/element\.showModal\(\);\s+openedAt\.current = \{ id: open\.id, at: performance\.now\(\) \};/);
    expect(code.match(/decide\(false\)/g)).toHaveLength(2);
  });

  it('no yes in the delete dialog or on Data goes past it', () => {
    const card = source('../components/LeadCard.tsx');
    expect(card.match(/remove\((?:true|false)\)/g)).toHaveLength(2);
    expect(card.match(/answer\(event, \(\) => void remove\((?:true|false)\)\)/g)).toHaveLength(2);
    // Block and remove, and Bring it in: checked at the click, since a submit has a later time of its own.
    expect(source('./screens/Data.tsx').match(/!isAnswer\(openedAt\.current, event\.timeStamp\) && event\.preventDefault\(\)/g)).toHaveLength(2);
  });

  it('nothing in the offer to clear copies saves or deletes past it, and no press counts while a stage works', () => {
    const code = source('../components/ClearCopies.tsx');
    expect(code).toContain('const shownAt = useRef(Infinity);');
    expect(code).toContain("shownAt.current = stage.kind === 'working' ? Infinity : performance.now();");
    expect(code).toContain('if (isAnswer(shownAt.current, event.timeStamp)) void act();');
    expect(code.match(/onClick=\{\(event\) => answer\(event, start\)\}/g)).toHaveLength(2);
    expect(code.match(/onClick=\{\(event\) => answer\(event, \(\) => remove\(stage\.scan\)\)\}/g)).toHaveLength(2);
    // Each is called nowhere else.
    expect(code.match(/\bstart\b(?=\)|\()/g)).toHaveLength(2);
    expect(code.match(/\bremove\(/g)).toHaveLength(2);
  });
});

describe('a dialog that holds another', () => {
  it('closes only for its own close: the lead panel holds the card’s delete question', () => {
    const panel = readFileSync(new URL('../components/LeadPanel.tsx', import.meta.url), 'utf8');
    expect(panel).toContain('onClose={(event) => event.target === event.currentTarget && onClose()}');
  });
});
