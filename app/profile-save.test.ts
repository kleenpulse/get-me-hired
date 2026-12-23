import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { strings } from './strings';

// Profile's Save (FR-3.2, NFR-7) needs a browser and a second tab to run whole. These hold where each step stands.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const state = source('./state.tsx');
const screen = source('./screens/Profile.tsx');
const save = /  const save = async \(\) => \{\n[\s\S]*?\n  \};/.exec(screen)?.[0] ?? '';

/** Every part is there, in this order. */
const inOrder = (text: string, ...parts: string[]) => {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    expect(at, part).toBeGreaterThanOrEqual(0);
    from = at + part.length;
  }
};

describe('a profile that wasn’t saved is never called saved, and its form is never emptied', () => {
  it('the save takes itself back when its write doesn’t land, and answers whether it is kept', () => {
    const action = /      saveProfile: async \(profile\) => \{\n[\s\S]*?\n      \},/.exec(state)?.[0] ?? '';
    expect(action).toContain("await commit(answeredFor((current) => ({ ...current, profile: clean })), undefined, 'take-back')");
    expect(action).toContain("return outcome === 'saved' || outcome === 'memory';");
  });

  it('the form counts as unsaved until the write has landed, so another tab’s data can’t start it over', () => {
    expect(screen).toContain('const dirty = saving || !sameProfile(draft, saved);');
    inOrder(save, 'if (saving) return;', 'setSaving(true);', 'await actions.saveProfile(clean)', 'setSaving(false);');
  });

  it('refused: the typed words stay, and the line beside Save says so', () => {
    const refused = /    if \(!kept\) \{\n[\s\S]*?\n    \}/.exec(save)?.[0] ?? '';
    expect(refused).toContain("setMessage({ text: theirs ? strings.errors.draftKept : t.notSaved, tone: 'failure' })");
    expect(refused).toContain('return');
    expect(refused).not.toContain('setDraft');
    // Saving over a profile another tab just saved is the user's to decide, so the line says that Save replaces it.
    expect(refused).toContain('const theirs = !sameProfile(stored.current, saved);');
  });

  it('typed on while it ran: the newer words stay, still to be saved', () => {
    inOrder(save, 'if (!kept)', 'if (current.current !== draft) return;', 'setDraft(clean);', 't.saved');
    expect(save.match(/setDraft\(/g)).toHaveLength(1);
  });

  it('only the copy that held the profile alone is dropped without the app’s banner', () => {
    // The form answers for its own copy, as a hunt's saves are made again (keep.ts). Anything else that was refused is
    // said, whatever the screen.
    expect(state).toContain('if (next !== current && loaded.current === current) spokenFor.current.add(next);');
    expect(state).toMatch(/dropped: \(copy\) => \{\n\s+if \(!spokenFor\.current\.has\(copy\) \|\| lastWriteFailed\.current\) setChangedElsewhere\('dropped'\);\n\s+\},/);
    expect(state.match(/spokenFor\.current\.add\(/g)).toHaveLength(2);
    // What is up already, such as that a change wasn't saved, isn't covered by "your profile changes are kept".
    expect(state).toContain("if (unsavedScreen() === 'profile') setChangedElsewhere((current) => current || 'draft-kept');");
  });

  it('says it in the words the app already uses', () => {
    expect(strings.profile.notSaved).toBe(strings.applications.notSaved);
    expect(strings.errors.draftKept).toContain('Saving them replaces the profile saved there.');
  });
});
