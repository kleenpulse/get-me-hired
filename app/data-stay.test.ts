import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// It takes a browser and a second tab to run these whole: they hold where each rule stands.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const data = source('./screens/Data.tsx');
const part = (from: string, to: string) => {
  const start = data.indexOf(from);
  const end = data.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`Not found: ${start < 0 ? from : to}`);
  return data.slice(start, end);
};
const block = part('function BlockCard() {', '/** Two banks are the same');
const importing = part('function useTick(', 'function FolderCard(');
const folder = part('function FolderCard(', 'function BackupCard() {');

describe('the block question, while another tab saves', () => {
  it('its number is counted on the data as it is now, by the count the change itself uses', () => {
    expect(block).toContain('useMemo(() => (pending ? applyBlocks(data, [pending]).removed : 0), [data, pending])');
    expect(source('./state.tsx')).toMatch(/const made = applyBlocks\(current, \[entry\]\);\s+done = made\.removed === removes;\s+return done \? made\.data : current;/);
  });

  it('a changed number starts the time before an answer again, is read out, and none left closes it', () => {
    expect(block).toContain('openedAt.current = pending ? performance.now() : Infinity;');
    expect(block).toContain('if (pending && removes === 0) dialog.current?.close();\n  }, [pending, removes]);');
    expect(block).toMatch(/<p aria-live="polite"[^>]*>\s+\{k\.confirmBody\(removes\)\}/);
    // Never "0 saved leads", for the moment before it closes.
    expect(block).toContain('{pending && removes > 0 && (');
  });

  it('a yes blocks only the number shown, and a refused one leaves the question', () => {
    expect(block).toContain('if (!actions.blockIf(entry, shown)) return false;');
    expect(block).toContain('if (block(pending, removes)) dialog.current?.close();');
    expect(block).toContain('if (block(read.entry, 0)) return;');
  });

  it('a line about an entry is drawn only while it is true', () => {
    expect(block).toContain('const line = message && (!message.about || listed(message.about.entry) === message.about.listed) ? message : null;');
    expect(block).toContain('{line && (');
    for (const about of ['k.unblocked(entry.value), about: { entry, listed: false }', 'k.done(entry.value, shown), about: { entry, listed: true }', 'k.already, about: { entry: read.entry, listed: true }']) expect(block).toContain(about);
  });
});

describe('the import question, while another tab saves', () => {
  it('each tick comes off for good when what it was given over changes, compared by value', () => {
    expect(importing).toContain('  if (seen !== held) {\n    setSeen(held);\n    setOn(false);\n  }\n  return [on, setOn];');
    expect(importing).toContain('{ profile: stable(data.profile), bank: stable(data.bank), applications: stable(data.applications ?? []) }');
    for (const [tick, over] of [['Profile', 'profile'], ['Bank', 'bank'], ['Applications', 'applications']]) expect(importing).toContain(`const [replace${tick}, setReplace${tick}] = useTick(held.${over});`);
  });

  it('a change to what a tick is about starts the time before an answer again', () => {
    expect(importing).toContain('}, [pending, held.profile, held.bank, held.applications]);');
  });

  it('a choice that comes or goes is read out, and closing takes every tick off', () => {
    const live = importing.slice(importing.indexOf('<div aria-live="polite"'));
    const choices = live.slice(0, live.indexOf('\n          </div>'));
    for (const words of ['{words.replaceProfile}', '{words.replaceBank}', '{words.replaceApplications}']) expect(choices).toContain(words);
    for (const tick of ['Profile', 'Bank', 'Applications']) expect(importing).toContain(`setReplace${tick}(false);`);
  });
});

/** One of the card's functions, whole. */
const act = (name: string) => {
  const start = folder.indexOf(`  const ${name} = async (`);
  if (start < 0) throw new Error(`Not found: ${name}`);
  return folder.slice(start, folder.indexOf('\n  };\n', start));
};
/** Where each of these stands in a text, in this order and once each. */
const inOrder = (text: string, marks: string[]) => {
  const places = marks.map((mark) => text.indexOf(mark));
  for (const [at, mark] of marks.entries()) expect(text.split(mark), mark).toHaveLength(2 + marks.slice(0, at).filter((other) => other.includes(mark)).length);
  expect(places).toEqual([...places].sort((a, b) => a - b));
};

describe('the folder card, while another tab unlinks the folder or links another one', () => {
  it('every press turns the buttons off first, then reads the link, then acts', () => {
    inOrder(act('readAgain'), ["begin('reading');", 'const now = await linkAtPress(folder, f.notRead);', 'if (now) await read(folder, now.link);']);
    inOrder(act('save'), ["begin('saving');", 'const now = await linkAtPress(folder, f.notStarted);', 'if (!now) return;', 'await saveToLinkedFolder(folder, actions, today, now.link);', 'if (!outcome.ok && outcome.changed) return await refuse();']);
    inOrder(act('unlink'), ["begin('unlinking');", "const now = await linkAtPress(folder, f.notUnlinked, 'unlink');", 'if (!now) return;', 'await clearLink(now.link.id)', "if (gone === null) return end({ tone: 'failure', text: f.notUnlinked }, 'unlink');", 'if (!gone) return refuse();', 'setFolder(null);']);
    // The browser's own question can stay open for long: the link is read again after it, before the folder is.
    inOrder(act('reconnect'), ["begin('asking');", "if (!(await linkAtPress(folder, f.notRead, 'ask'))) return;", "folder.requestPermission({ mode: 'read' })", "const now = await linkAtPress(folder, f.notRead, 'ask');", 'if (!now) return;', 'setAccess(next);', 'read(folder, now.link)']);
    expect(folder.match(/readFolder\(|saveToLinkedFolder\(|clearLink\(/g)).toHaveLength(3);
  });

  it('every button goes through the one check of when it was pressed', () => {
    for (const name of ['link', 'readAgain', 'save', 'reconnect', 'unlink']) expect(folder).toContain(`onClick={(event) => press(event, ${name})}`);
    expect(folder.match(/onClick=/g)).toHaveLength(5);
    expect(folder).toContain('if (isAnswer(changedAt.current, event.timeStamp)) void act();');
    // From before it is drawn until it has been: the time counts from the drawing.
    expect(act('follow')).toContain('if (!first) changedAt.current = Infinity;');
    expect(folder).toMatch(/if \(changedAt\.current === Infinity\) changedAt\.current = performance\.now\(\);\s+\}, \[folder\]\);/);
  });

  it('looks when it is drawn, at each read and when the tab is shown, never over something running or asked', () => {
    expect(folder).toContain('if (!supported || busy || pending || (folder && !linked.current)) return;\n    void follow();');
    expect(folder).toContain('useEffect(() => look(), [reloads]);');
    expect(folder).toContain("if (document.visibilityState === 'visible') look();");
  });

  it('a look that a press or a newer look overtook changes nothing, and one that finds the same folder touches no message', () => {
    const follow = act('follow');
    inOrder(follow, ['const at = (turn.current += 1);', 'if (!link) return;', "queryPermission({ mode: 'read' })", 'if (at !== turn.current) return;', 'setAccess(next);', 'if (same) return;', 'setFolder(handle);', 'setMessage(null);']);
    expect(follow.slice(0, follow.indexOf('if (at !== turn.current) return;'))).not.toMatch(/\bset[A-Z]|linked\.current =|looked\.current =/);
    expect(folder).toMatch(/const begin = [^\n]+\n    turn\.current \+= 1;/);
  });

  it('a refused press says so as something to look at, and gives the focus to the card’s title', () => {
    expect(act('refuse')).toContain("await follow();\n    end({ tone: 'warning', text: f.linkChanged }, 'changed');");
    // On a phone the sentence is a screen away from the title: it is brought on the screen after the focus, or the
    // focus would scroll it off again.
    inOrder(folder, ["const button = ended === 'ask' ? reconnectButton.current : ended === 'unlink' ? unlinkButton.current : null;", 'if (button) return button.focus();', 'title.current?.focus();', "if (message) said.current?.scrollIntoView({ block: 'nearest' });"]);
    expect(folder).toContain('<div ref={said} role="status" className="scroll-mb-20 lg:scroll-mb-2">');
  });

  it('what a Read settles goes to the link it was read under', () => {
    expect(act('read')).toContain('setPending({ incoming: result.incoming, link });');
    expect(folder).toContain('afterSaved={(incoming) => settleRead(incoming, pending?.link ?? null)}');
  });
});
