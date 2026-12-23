import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The marker behind the chosen screen's name, in the rail and in the bottom bar. There are no DOM tests here, so this
// holds the one line that keeps it on its item; what it does was checked in a browser.
describe('the marker of the chosen screen', () => {
  const shell = readFileSync(new URL('../components/Shell.tsx', import.meta.url), 'utf8');

  it('is measured only when another screen is chosen: its layoutDependency is its item’s route, not a constant', () => {
    const markers = [...shell.matchAll(/<m\.span\s[\s\S]*?\/>/g)].map(([tag]) => tag).filter((tag) => tag.includes('layoutId'));
    expect(markers).toHaveLength(1);
    expect(markers[0]).toContain('layoutDependency={item.route}');
  });
});
