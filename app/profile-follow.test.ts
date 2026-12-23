import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyProfile, type Profile } from '@/core/profile';
import { followed, sameProfile } from './profile-follow';

const profile = (change: Partial<Profile> = {}): Profile => ({ ...emptyProfile(), roles: ['Engineer'], floor: '$1k a year', ...change });
const BEFORE = profile();
const NOW = profile({ floor: '$2k a year' });

describe('the Profile form when another tab saves', () => {
  it('takes the profile saved there when it holds no unsaved change', () => {
    expect(followed(BEFORE, BEFORE, NOW, false)).toBe(NOW);
    // The read gives a new object each time, so it is the values that count.
    expect(followed(profile(), profile(), NOW, false)).toBe(NOW);
  });

  it('takes the empty profile, and a first one', () => {
    const empty = emptyProfile();
    expect(followed(emptyProfile(), empty, NOW, false)).toBe(NOW);
    expect(followed(profile(), BEFORE, empty, false)).toBe(empty);
  });

  it('keeps unsaved changes', () => {
    expect(followed(profile({ location: 'Accra' }), BEFORE, NOW, false)).toBeNull();
    // Also when they are what the other tab saved: there is nothing to take.
    expect(followed(profile({ floor: '$2k a year' }), BEFORE, NOW, false)).toBeNull();
  });

  it('keeps what it has when the profile reads the same, so a row added and still empty stays', () => {
    const started = profile({ proofLinks: [{ url: '', line: '' }] });
    expect(sameProfile(started, BEFORE)).toBe(true);
    expect(followed(started, BEFORE, profile(), false)).toBeNull();
  });

  it('takes nothing while a save runs: a refused save takes its own profile back, and the typed words must stay', () => {
    const typed = profile({ location: 'Accra' });
    // The save puts the typed profile in, then its refusal takes it out. The form equals it the second time.
    expect(followed(typed, BEFORE, typed, true)).toBeNull();
    expect(followed(typed, typed, BEFORE, true)).toBeNull();
    expect(followed(typed, typed, NOW, true)).toBeNull();
    // Without the rule the words would go.
    expect(followed(typed, typed, BEFORE, false)).toBe(BEFORE);
  });
});

// The screen needs a browser to run whole. These hold where each step stands.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

describe('the Profile screen stays when another tab saves', () => {
  const app = source('./App.tsx');
  const state = source('./state.tsx');
  const screen = source('./screens/Profile.tsx');

  it('is keyed by the times this tab started over, never by the times it read another tab’s data', () => {
    expect(app).toContain("{route === 'profile' && <Profile key={starts} />}");
    expect(state.match(/setStarts\(/g)).toHaveLength(1);
    const deleted = /          if \(deleted\) \{\n[\s\S]*?\n          \}/.exec(state)?.[0] ?? '';
    expect(deleted).toContain('startOver(read);');
    expect(deleted).toContain('setStarts((count) => count + 1);');
  });

  it('follows the saved profile as it is drawn, and always knows the one before', () => {
    const follow = /  if \(data\.profile !== seen\) \{\n[\s\S]*?\n  \}/.exec(screen)?.[0] ?? '';
    // The one before is taken down on every change, during a save too: only the form waits.
    expect(follow.startsWith('  if (data.profile !== seen) {\n    setSeen(data.profile);\n')).toBe(true);
    expect(follow).toContain('followed(draft, seen ?? emptyProfile(), saved, saving)');
  });

  it('sends to the provider the question named, not to the one set by the time it is sent', () => {
    expect(screen).toContain('actions.draftProfile(document, controller.signal, named)');
    expect(screen).toContain('actions.readPortfolio(source.url, controller.signal, named)');
    for (const step of ['draftProfile: async (document, signal, provider) => {', 'readPortfolio: async (url, signal, provider) => {']) {
      const from = state.indexOf(step);
      expect(from, step).toBeGreaterThan(0);
      expect(state.slice(from, state.indexOf('\n      },\n', from))).not.toContain('settings.provider');
    }
  });

  it('a question that names another provider starts its time again', () => {
    expect(screen).toMatch(/askedAt\.current = step\.kind === 'ask' \? performance\.now\(\) : Infinity;\n  \}, \[step\.kind, named\]\);/);
  });
});
