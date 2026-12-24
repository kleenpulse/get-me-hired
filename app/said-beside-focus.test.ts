import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// What a press says stands where the focus goes, and is brought on the screen (DESIGN.md, Focus). Seeing it takes a
// browser: these hold where each screen draws its words, and that they are drawn before the focus moves.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const today = source('./screens/Today.tsx');
const data = source('./screens/Data.tsx');
const savedCv = source('./screens/SavedCvCard.tsx');
const entries = source('./screens/BankEdit.tsx');
const parts = source('./screens/BankParts.tsx');
const skills = source('./screens/BankSkills.tsx');
const profile = source('./screens/Profile.tsx');
const leadCard = source('../components/LeadCard.tsx');

/** The text from one mark up to the next one after it. */
const part = (code: string, from: string, to: string) => {
  const start = code.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  const end = code.indexOf(to, start);
  expect(end, to).toBeGreaterThan(start);
  return code.slice(start, end + to.length);
};
/** Each mark stands in the code, in this order. */
const inOrder = (code: string, ...marks: string[]) => {
  let at = 0;
  for (const mark of marks) {
    const next = code.indexOf(mark, at);
    expect(next, mark).toBeGreaterThanOrEqual(0);
    at = next + mark.length;
  }
};

describe('bringing a sentence on the screen', () => {
  it('gives the focus first: a focus centres its own element, and would undo the scroll', () => {
    inOrder(part(source('./said.ts'), 'export function focusAndShow(', '\n}'), 'const may = mayMove([target, sentence, pressed]);', "if (may === 'nothing') return;", 'target?.focus(', 'showBoth(target, sentence);');
  });

  it('the sentence comes last, so it is the one seen whole when both don’t fit', () => {
    inOrder(part(source('./said.ts'), 'export function showBoth(', '\n}'), 'const stayed = !focusLost(active, document.body) && pressed?.contains(active);', "(stayed ? active : target)?.scrollIntoView({ block: 'nearest' });", "sentence?.scrollIntoView({ block: 'nearest' });");
  });

  it('asks where the user is first, and is the only way a screen scrolls to its words', () => {
    inOrder(part(source('./said.ts'), 'export function showBoth(', '\n}'), "if (mayMove([target, sentence, pressed]) !== 'focus and page') return;", 'scrollIntoView');
    for (const screen of [today, data, savedCv, entries, parts, skills, source('./screens/Settings.tsx'), source('./screens/Applications.tsx')]) expect(screen).not.toContain('scrollIntoView');
  });

  it('the page knows its bottom bar on a phone: what is brought on the screen stops above it', () => {
    expect(source('../styles/global.css')).toContain('  @media (width < 64rem) {\n    html {\n      scroll-padding-bottom: calc(4rem + var(--gutter));\n    }\n  }\n');
    expect(source('../components/Shell.tsx')).toMatch(/className="fixed inset-x-0 bottom-0 z-30 flex h-16 [^"]*lg:hidden"/);
  });
});

describe('Today: the words of a card that left', () => {
  it('come after the focus and push its title down: both are brought on the screen', () => {
    expect(today).toContain("if (gone) showBoth(goneBox.current?.closest('li')?.querySelector('[data-lead-title]'), goneBox.current);");
  });

  it('stand in one place, worked out from the cards shown now', () => {
    expect(today).toContain('const goneAbove = keyAfterLeave(gone, shown.map((entry) => entry.lead.key));');
    expect(today).toContain("<div role=\"status\" ref={goneAbove === null ? goneBox : undefined} className={gone && goneAbove === null ? cx('flex flex-col gap-3', SAID_ROOM) : 'sr-only'}>");
    expect(today.match(/\{goneWords\}/g)).toHaveLength(2);
  });

  it('are drawn inside the next card’s own item, before the card, which keeps its key and is never made again', () => {
    const item = part(today, '<li\n                key={entry.lead.key}', '</li>');
    inOrder(item, '{goneAbove === entry.lead.key && (', 'aria-hidden="true"', '{goneWords}', '\n                )}\n                <LeadCard\n');
    expect(item).not.toContain('<LeadCard\n                  key=');
  });

  it('are placed by the list the card was last drawn in', () => {
    expect(today).toContain('for (const key of before) if (!keys.includes(key)) lists.current.set(key, before);');
    expect(today).toContain('setGone({ outcome, key, before: lists.current.get(key) ?? [] })');
  });
});

describe('Data: the words of an entry taken off the list', () => {
  it('stand in one place, worked out from the list as it is now', () => {
    expect(data).toContain('const lineAbove = line ? keyAfterLeave(line.left, data.doNotContact.map(entryKey)) : null;');
    expect(data).toContain("<div role=\"status\" ref={lineAbove === null ? said : undefined} className={lineAbove === null ? SAID_ROOM : 'sr-only'}>");
    inOrder(part(data, '<li key={entryKey(entry)}', '</li>'), '{lineAbove === entryKey(entry) && (', 'aria-hidden="true"', '{lineWords}', '<IconButton icon={X}');
  });

  it('are drawn with the change, then the focus goes to the X in the same row', () => {
    inOrder(part(data, 'const unblock = (entry: BlockEntry) => {', '\n  };'), 'flushSync(() => {', 'actions.unblock(entry);', 'setMessage(', '});', "focusAndShow(said.current?.closest('li')?.querySelector('button') ?? heading.current, said.current);");
  });
});

describe('the saved CV: what a save says', () => {
  it('stands right under the title that takes the focus; the line for the ear is always there and never drawn', () => {
    inOrder(savedCv, 'ref={title}', '{s.intro}</p>', '<p role="status" className="sr-only">', '{spoken.text}', 'ref={doneBox} aria-hidden="true" className={SAID_ROOM}>', '{done.text}', "{state.kind === 'none'");
    expect(savedCv).toContain('if (done) focusAndShow(title.current, doneBox.current);');
    expect(savedCv.match(/\{done\.text\}/g)).toHaveLength(1);
  });
});

describe('the Bank’s entries: what a delete, a merge or a split says', () => {
  it('has one way out: the words are drawn, then the focus moves, then the words are brought on the screen', () => {
    const finish = part(entries, 'const finish = (change: () => void, words?: string, pressed?: Element) => {', '\n  };');
    inOrder(finish, 'flushSync(() => {', 'change();', 'say(words);', '});', 'focusAndShow(document.getElementById(headingId) ?? addRole.current, saidLine.current, pressed);');
    // Of the panel: a fact's form gives the focus to a field of its own, with no words.
    expect(part(entries, 'export function EditableEntries(', '\nexport function PersonForm(').match(/focusAndShow\(/g)).toHaveLength(1);
    // Beside `finish`, the words are only ever taken away.
    expect(entries.match(/setSaid\((?!null\))/g)).toHaveLength(1);
    for (const caller of ['closeForm(into, mg.merged(', "closeForm('', w.entryRemoved(name), origin);", 'finish(() => {}, w.factRemoved, origin);', 'closeForm(id, mg.splitDone(']) expect(entries).toContain(caller);
  });

  it('stands above the entry, or in the line at the top when none is left, which is there before the words are', () => {
    const top = '<p ref={current ? undefined : saidLine} role="status" className={cx(\'type-small empty:hidden\', SAID_ROOM)}>\n        {!current && words}\n      </p>\n      {adding && (';
    inOrder(entries, '\n      ' + top, 'items.length === 0 || !current ? (', '<p ref={saidLine} role="status"', '{words}', '{formEntryGone && (');
  });
});

describe('the CV parts: what a part says', () => {
  it('stands in that part: every part draws its own line, and no other line is drawn', () => {
    for (const name of ['headlines', 'summaries', 'education', 'awards', 'avoid', 'limit', 'samples']) expect(parts.split(`said('${name}')`), name).toHaveLength(2);
    expect(parts.match(/role="status"/g)).toHaveLength(1);
    const line = part(parts, 'const said = (part: Part) => (', '\n  );');
    inOrder(line, 'role="status"', '{notice?.part === part && notice.text}', '{refused?.part === part && (', '{reason}');
  });

  it('is drawn before the focus moves, after a save and after a delete', () => {
    inOrder(part(parts, 'const close = (section: Section, words?: string) => {', '\n  };'), 'flushSync(', 'focusAndShow(');
    inOrder(parts, 'flushSync(() => setNotice({ part: section, text: p.removed[section] }));', 'focusAndShow(line, line, origin);');
    expect(parts).not.toContain('requestAnimationFrame');
  });

  it('a refusal is said in the part the press was in: the part is set before each try', () => {
    expect(parts.match(/trying\.current = /g)).toHaveLength(2);
    inOrder(parts, 'trying.current = { part: section, pressed: origin };\n    const result = await run(change);');
    inOrder(parts, "trying.current = { part: 'headlines', pressed: origin };\n    const result = await run((current) => moveHeadline(");
    expect(parts).toContain('if (refused) showBoth(trying.current.pressed, reasonBox.current);');
  });
});

describe('the skills: what a card’s change says', () => {
  it('stands in the card of the name the bank holds now, else in the panel’s line', () => {
    expect(skills).toContain('const saidOn = notice?.about && names.includes(notice.about.name) ? notice.about.name : null;');
    expect(skills).toContain("className={saidOn === null ? cx('type-small empty:hidden', SAID_ROOM) : 'sr-only'}");
    expect(skills).toContain('said={saidOn === skill.name ? notice : null}');
    // A rename makes the card the new name's, and the focus and the words both go there.
    inOrder(part(skills, 'const rename = async () => {', '\n  };'), "after(result, name, 'name');", 'askFocus(name);');
  });

  it('stands beside what takes the focus: the skill’s name, or the field for another name', () => {
    inOrder(skills, 'id={`${id}-name`}', "{words('name')}", '{renaming ? (', 'id={`${id}-aliases`}', '{skill.aliases.map(', "{words('names')}", '<TextField label={s.newAlias}');
    expect(part(skills, "const words = (beside: 'name' | 'names') =>", '\n    );')).toContain('aria-hidden="true"');
  });

  it('is drawn before the focus moves', () => {
    for (const name of ['const addOne = async () => {', 'const removeOne = async (other: string) => {', 'const remove = async (']) inOrder(part(skills, name, '\n  };'), 'flushSync(', 'focusAndShow(');
    expect(skills).not.toContain('requestAnimationFrame');
  });
});

describe('an answer that took seconds gives the focus back only to a user who waited for it', () => {
  it('Profile: after a CV or a page was read, the button that started it and what the card says', () => {
    inOrder(part(profile, "else if (step.kind === 'idle' && (from === 'working' || from === 'reading')) {", '\n    }'), "const back = lastSource.current === 'page' ? pageButton.current : chooseButton.current;", 'focusAndShow(back && !back.disabled ? back : title.current, said.current);');
    expect(profile).toContain("<div ref={said} role=\"status\" className={cx(SAID_ROOM, 'empty:hidden')}>");
    expect(profile).not.toContain('scrollIntoView');
  });

  it('a lead card: after a person was deleted, the people and what was said at their top', () => {
    inOrder(part(leadCard, 'onDeleted={(message, failed, offer, left, done) => {', 'if (offer) onOffer(offer);'), 'flushSync(() => {', 'focusAndShow(people.current, failed || left || done ? notes.current : null);');
    expect(leadCard).not.toContain('scrollIntoView');
  });
});
