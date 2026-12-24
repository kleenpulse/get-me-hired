import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { heldNow, keptOnBlur, whereNow } from './kept-focus';

// Where the focus goes when a press took it away (app/kept-focus.ts). Seeing it move takes a browser: these hold the
// decision, and where each screen asks for it.

describe('whereNow', () => {
  const fell = { lost: true, held: 'on', busy: false, standIn: true } as const;

  it('gives it back to the control that was pressed, once that works again', () => {
    expect(whereNow(fell)).toBe('control');
  });

  it('gives it to the stand-in when the control stays off, or left the page', () => {
    expect(whereNow({ ...fell, held: 'off' })).toBe('stand-in');
    expect(whereNow({ ...fell, held: 'gone' })).toBe('stand-in');
  });

  it('waits while the change is saved: the control may come back', () => {
    for (const held of ['on', 'off', 'gone'] as const) expect(whereNow({ ...fell, held, busy: true })).toBe('wait');
  });

  it('does nothing while the focus is somewhere: the user moved it, or it never left', () => {
    for (const held of ['nothing', 'on', 'off', 'gone'] as const) for (const busy of [true, false]) expect(whereNow({ ...fell, lost: false, held, busy })).toBe('stay');
  });

  it('does nothing when no control here held it', () => {
    for (const busy of [true, false]) expect(whereNow({ ...fell, held: 'nothing', busy })).toBe('stay');
  });

  it('does nothing when the card itself has gone', () => {
    for (const held of ['on', 'off', 'gone'] as const) expect(whereNow({ ...fell, held, standIn: false })).toBe('stay');
  });
});

describe('heldNow: what became of the control', () => {
  it('tells nothing, on, off and gone apart, and gone wins over off', () => {
    expect(heldNow(null)).toBe('nothing');
    expect(heldNow({ isConnected: true, disabled: false })).toBe('on');
    expect(heldNow({ isConnected: true })).toBe('on');
    expect(heldNow({ isConnected: true, disabled: true })).toBe('off');
    expect(heldNow({ isConnected: false, disabled: true })).toBe('gone');
    expect(heldNow({ isConnected: false })).toBe('gone');
  });
});

describe('keptOnBlur: what a blur says of the note', () => {
  const body = {} as Element;
  const other = {} as Element;
  const on = { disabled: false } as unknown as Element;
  const off = { disabled: true } as unknown as Element;

  it('keeps it when the control went off and the focus fell to the page', () => {
    expect(keptOnBlur(off, body, body)).toBe(true);
    expect(keptOnBlur(off, null, body)).toBe(true);
  });

  it('drops it when the user moved the focus, or let go of it', () => {
    expect(keptOnBlur(on, other, body)).toBe(false);
    expect(keptOnBlur(on, body, body)).toBe(false);
    expect(keptOnBlur(off, other, body)).toBe(false);
  });

  it('keeps it when the window was left: the page still has its place', () => {
    expect(keptOnBlur(on, on, body)).toBe(true);
    expect(keptOnBlur(off, off, body)).toBe(true);
  });
});

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const hook = source('./kept-focus.ts');
const entries = source('./screens/BankEdit.tsx');
const parts = source('./screens/BankParts.tsx');
const skills = source('./screens/BankSkills.tsx');
const data = source('./screens/Data.tsx');
const applications = source('./screens/Applications.tsx');
const settings = source('./screens/Settings.tsx');
const profile = source('./screens/Profile.tsx');

const part = (code: string, from: string, to: string) => {
  const start = code.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  const end = code.indexOf(to, start);
  expect(end, to).toBeGreaterThan(start);
  return code.slice(start, end + to.length);
};
const inOrder = (code: string, ...marks: string[]) => {
  let at = 0;
  for (const mark of marks) {
    const next = code.indexOf(mark, at);
    expect(next, mark).toBeGreaterThanOrEqual(0);
    at = next + mark.length;
  }
};

describe('the hook', () => {
  it('forgets a note that is no longer true before it decides, at every draw', () => {
    const effect = part(hook, '  useLayoutEffect(() => {', '\n  });\n');
    inOrder(effect, 'const lost = focusLost(document.activeElement, document.body);', 'if (!lost && document.activeElement !== held.current) held.current = null;', 'whereNow({ lost, held: heldNow(held.current), busy, standIn: !!instead })', "if (where === 'control') focusAndShow(held.current, said?.(), part.current);", "if (where === 'stand-in') focusAndShow(instead, said?.(), part.current);");
  });

  it('looks before the browser paints, after the refusal line had its turn', () => {
    expect(hook.match(/useLayoutEffect\(\(\) => \{/g)).toHaveLength(1);
    // Reason takes a lost focus in its ref, attached before the layout effect of the card it stands in.
    const ui = source('../components/ui.tsx');
    expect(ui).toContain('ref={takeLostFocus ? focusIfFell : undefined}');
    // And asks the same gate: a refusal that comes late never throws the page back.
    expect(ui).toContain('if (node && focusFell(document.activeElement, document.body)) focusAndShow(node, node);');
  });
});

describe('a focus that was let go of', () => {
  const letGo = part(hook, 'const letGo = (event: Event) => {', '\n    };');

  it('while the control is off, a press on an empty part of the page tells it, since no blur does', () => {
    expect(letGo).toContain("if (event.type === 'focusin' || focusLost(document.activeElement, document.body)) held.current = null;");
    inOrder(hook, "for (const type of ['click', 'focusin']) document.addEventListener(type, letGo, { capture: true });", "for (const type of ['click', 'focusin']) document.removeEventListener(type, letGo, { capture: true });");
  });

  it('or a focus that went to another control, which may be off as well by the time the answer comes', () => {
    // Heard before React tells the part of a focus of its own, which is noted then.
    inOrder(letGo, 'if (held.current?.contains(on) ||', "event.type === 'focusin' ||");
    inOrder(hook, 'onFocus: (event: FocusEvent<HTMLElement>) => {', 'held.current = event.target;', 'part.current = event.currentTarget;');
  });

  it('but not a drag of the page’s bar, nor a swipe, which makes no click', () => {
    expect(letGo).toContain("on.closest?.('.scrollbar')) return;");
    expect(hook).not.toContain('pointerdown');
  });
});

describe('the presses it looks after', () => {
  it('are these, and each names a stand-in that deletes nothing', () => {
    const uses = [entries, parts, skills, data, applications, settings, profile].flatMap((code) => [...code.matchAll(/useKeptFocus\((\{.*\})\);/g)].map((found) => found[1]!));
    expect(uses).toEqual([
      '{ standIn: () => heading.current, busy, said: () => savedLine.current }',
      '{ standIn: () => document.getElementById(`${id}-title`), busy, said }',
      '{ standIn: () => heading.current, said: () => (line ? said.current : null) }',
      '{ standIn: () => document.getElementById(`${id}-title`), busy }',
      '{ standIn: () => title.current, busy: testing, said: () => (message ? said.current : null) }',
      '{ standIn: () => title.current, busy, said: () => (line ? said.current : null) }',
      '{ standIn: () => saveLine.current, busy: saving }',
    ]);
    for (const [name, code] of Object.entries({ entries, skills, data, applications, settings, profile })) expect(code.match(/\{\.\.\.kept\}/g), name).toHaveLength(name === 'settings' ? 2 : 1);
  });

  it('Person: Save alone, not the links, whose X would send the page to the top of the card', () => {
    expect(entries).toContain('<div ref={saveRow} {...kept}>\n          <Button type="submit" variant="primary" disabled={busy}>');
  });

  it('Data: the form alone; the list’s X has its own rule', () => {
    expect(data).toContain('<form\n        ref={form}\n        {...kept}\n');
  });

  it('Brief: the box Mark stands in, not the list above it', () => {
    expect(applications).toContain('<div className="flex flex-col gap-3 rounded-tile bg-background p-4" {...kept}>');
  });

  it('Profile: the bar Save stands in', () => {
    expect(profile).toContain('rounded-pill py-2 pr-2 pl-5" {...kept}>');
    expect(profile).toContain('<p ref={saveLine} role="status" tabIndex={-1} ');
  });
});

describe('a requirement or a knockout removed', () => {
  const remove = part(applications, "const remove = async (which: 'requirements' | 'knockouts', index: number, pressed: Element) => {", '\n  };');

  it('gives the focus to words, never to another X: the one at its place in the same list, else the card’s title', () => {
    inOrder(remove, 'if (!(await save(next))) return;', 'const at = Math.min(index, next[which].length - 1);', 'focusAndShow(document.getElementById(at < 0 ? `${id}-title` : `${id}-${which}-${at}`), null, pressed);');
    expect(applications).toContain('<span id={wordsId} tabIndex={-1} className="break-words type-body-strong">');
    expect(applications).toContain("item(`k${index}`, `${id}-knockouts-${index}`, ");
    expect(applications).toContain('requirement.id,\n                  `${id}-requirements-${index}`,\n');
  });

  it('is drawn before the focus moves', () => {
    const save = part(applications, 'const save = async (next: Brief): Promise<boolean> => {', '\n  };');
    inOrder(save, "if (result.outcome === 'saved') {", 'flushSync(() => {', 'onRecord({ ...record, brief: next, writtenAt: result.writtenAt });', '});', 'return true;');
  });

  it('refused, the line that says so takes a focus that fell', () => {
    expect(part(applications, 'function BriefCard({', '\nfunction useBriefSaver(')).toContain('<Reason key={problem.attempt} alert takeLostFocus>');
  });
});

describe('Profile and the Bank’s forms: a chip', () => {
  const chips = part(readFileSync(new URL('../components/fields.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n'), 'export function ChipField(', '\n}\n');

  it('removed gives the focus to the words of the one at its place, never to its X; with none left, to the field', () => {
    inOrder(part(chips, 'const remove = (item: string) => {', '\n  };'), 'const at = values.indexOf(item);', 'flushSync(() => {', 'onChange(', '});', "const left = all('chip');", 'focusAndShow(left[Math.min(at, left.length - 1)] ?? document.getElementById(id), null);');
    expect(chips).toContain('<span data-chip tabIndex={-1}>\n                {value}\n              </span>\n              <button\n');
    expect(chips.match(/data-chip/g)).toHaveLength(1);
  });

  it('added from an example gives it to the next example, else to the words of the chip it became', () => {
    inOrder(part(chips, 'const addIdea = (idea: string) => {', '\n  };'), 'const at = ideas.indexOf(idea);', 'flushSync(() => add(idea));', "const left = all('idea');", "focusAndShow(left[Math.min(at, left.length - 1)] ?? [...all('chip')].at(-1), null);");
    expect(chips).toContain('data-idea\n');
    expect(chips).toContain('onClick={() => addIdea(idea)}');
  });
});

describe('the Board: a lead moved by its menu', () => {
  const board = readFileSync(new URL('./screens/Board.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');

  it('leaves the focus in its column: the tile at its place, else the heading, else the main content', () => {
    inOrder(part(board, 'const placeOf = (left: Left): HTMLElement | null => {', '\n  };'), 'document.getElementById(`column-${left.status}`)', 'const next = keyAfterLeave(left, keys);', "return (next && tileOf(next)) || heading || document.getElementById('main');");
    expect(board).toContain('<h2 id={`column-${status}`} tabIndex={-1} className="type-card-title">');
  });

  it('is drawn before the focus moves, and a drag moves none: it never had it', () => {
    const moved = part(board, 'const moved = (lead: Lead, status: LeadStatus, snoozeUntil?: string): Left | null => {', '\n  };');
    // The tiles as they stood are taken before the change.
    inOrder(moved, 'before: columns.find(', 'return flushSync(() => {', 'actions.setStatus(');
    inOrder(part(board, 'const move = (lead: Lead, status: LeadStatus, byMenu = false) => {', '\n  };'), 'const pressed = document.activeElement;', 'const left = moved(lead, status);', 'if (left && byMenu) focusAndShow(placeOf(left), null, pressed);');
    expect(board).toContain('onMove={(status) => move(lead, status, true)}');
    expect(board).toContain('if (lead) move(lead, status);');
  });

  it('Not now: the same after its yes, and back on the menu it was asked from after a no', () => {
    expect(board).toContain('setNotNowAt({ key: lead.key, status: lead.status, byMenu });');
    inOrder(board, "const left = moved(notNowFor, 'not-now', returnOn);", 'dialog.current?.close();', 'if (left && notNowAt?.byMenu) focusAndShow(placeOf(left), null, dialog.current);');
    expect(board).toContain("if (notNowAt?.byMenu) focusAndShow(tileOf(notNowAt.key)?.closest('li')?.querySelector<HTMLElement>('[role=combobox]'), null, dialog.current);");
  });

  it('Undo: the tile that came back, else its place. The X of its row: its place, and no scroll but for a keyboard', () => {
    inOrder(part(board, 'const undo = () => {', '\n  };'), 'flushSync(() => {', 'actions.undoStatus(record)', 'focusAndShow((back && tileOf(left.key)) || placeOf(left), null);');
    inOrder(part(board, 'const dismiss = () => {', '\n  };'), "const seen = document.activeElement?.matches(':focus-visible') === true;", 'flushSync(() => setLastMove(null));', 'if (seen) focusAndShow(place, null);', 'else place?.focus({ preventScroll: true });');
    // Its time running out takes no focus: it stands still while the row has it.
    expect(board).toContain('const closeToast = useCallback(() => setLastMove(null), []);');
    expect(board).toContain('onClose={closeToast}\n          onDismiss={dismiss}\n');
  });

  it('is the one board that does so: the applications board follows its tile, both on purpose', () => {
    const design = readFileSync(new URL('../DESIGN.md', import.meta.url), 'utf8');
    expect(design).toContain('whoever goes down a column goes on there');
    expect(design).toContain('The applications board follows its tile instead');
  });
});

describe('a double click', () => {
  it('marks once, and says nothing of words that are gone', () => {
    expect(applications).toContain('onClick={(event) => void (event.detail < 2 && add())}>');
  });
});

describe('Settings: what was done stands under the title that takes the focus', () => {
  // The line for the ear never starts or stops taking room: Chrome gives up a scrolled page's place at such a change.
  it('a removed key: once for the eye there, and in the line at the end for the ear', () => {
    const card = part(settings, 'function KeyCard({', '\n/** A hidden name');
    expect(card).toContain("const atTitle = message !== null && outcome?.kind === 'removed';");
    inOrder(card, 'ref={title} tabIndex={-1}', '{atTitle && (', 'ref={said} aria-hidden="true"', '{words}', '{words && !atTitle && (', 'ref={said} aria-hidden="true"', '{words}', '<div role="status" aria-live="polite" className="sr-only">', '{words}');
    expect(card.match(/\{words\}/g)).toHaveLength(3);
  });

  it('the passphrase: only what was done; what went wrong stays by its button', () => {
    const card = part(settings, 'function PassphraseCard() {', '\nexport function Settings() {');
    expect(card).toContain("const atTitle = line?.tone === 'info';");
    inOrder(card, 'ref={title} tabIndex={-1}', '{atTitle && (', 'ref={said} aria-hidden="true"', '{words}', '{words && !atTitle && (', 'ref={said} aria-hidden="true"', '{words}', '<div role="status" aria-live="polite" className="sr-only">', '{words}');
    expect(card.match(/\{words\}/g)).toHaveLength(3);
  });

  it('an outcome that comes after Settings was opened again moves nothing: only a press in this card does', () => {
    const card = part(settings, 'function PassphraseCard() {', '\nexport function Settings() {');
    inOrder(card, 'const pressedHere = useRef(false);', 'if (!line || !pressedHere.current) return;', 'pressedHere.current = false;', "showBoth(title.current, said.current, title.current?.closest('section'));");
    expect(card.match(/pressedHere\.current = true;/g)).toHaveLength(2);
  });
});

describe('Enter in a field leaves the focus there, and the words are brought on the screen', () => {
  it('Add skill, Block and Test name the part the press was in', () => {
    expect(skills).toContain("showBoth(title, said(), title?.parentElement);");
    expect(data).toContain('if (message && !message.left) showBoth(form.current, said.current);');
    expect(settings).toContain("if (spoken) showBoth(spoken.kind === 'removed' ? title.current : form.current, said.current, form.current);");
  });
});
