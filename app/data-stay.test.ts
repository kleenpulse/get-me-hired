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
const folder = part('function FolderCard(', 'export function Data() {');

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
    expect(block).toContain('const lineWords = line && (');
    expect(block).not.toContain('message.text');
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

describe('the folder card, drawn again at each read', () => {
  it('shows what it showed last until it has read the link itself, so the cards below never jump', () => {
    expect(folder).toContain('const [looking, setLooking] = useState(true);');
    expect(folder).toContain('const [before] = useState(() => last.current);');
    expect(folder).toContain('const shown = looking ? before : folder && { name: folder.name, access };');
    expect(folder).toContain('if (!looking) last.current = folder && { name: folder.name, access };');
    // The link and what the browser allows are shown together, or "Reconnect the folder" would stand there for a moment.
    expect(folder).toMatch(/if \(!active\) return;\s+if \(handle\) \{\s+stored\.current = true;\s+setFolder\(handle\);\s+setAccess\(next \?\? 'prompt'\);\s+\}\s+setLooking\(false\);/);
  });

  it('nothing runs on what is only drawn', () => {
    expect(folder).toContain('onClick={() => void (folder && read(folder))}');
    for (const act of ['reconnect', 'save', 'unlink']) expect(folder).toContain(`const ${act} = async () => {\n    if (!folder) return;`);
  });
});
