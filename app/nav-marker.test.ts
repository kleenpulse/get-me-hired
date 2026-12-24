import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The marker behind the chosen screen's name, in the rail and in the bottom bar. There are no DOM tests here, so this
// holds the lines that keep it on its item; what they do was checked in a browser.
describe('the marker of the chosen screen', () => {
  const shell = readFileSync(new URL('../components/Shell.tsx', import.meta.url), 'utf8');

  it('is measured only when another screen is chosen: its layoutDependency is its item’s route, not a constant', () => {
    const markers = [...shell.matchAll(/<m\.span\s[\s\S]*?\/>/g)].map(([tag]) => tag).filter((tag) => tag.includes('layoutId'));
    expect(markers).toHaveLength(1);
    expect(markers[0]).toContain('layoutDependency={item.route}');
  });

  it('leaves the page’s scroll out: the rail and the bar are both `fixed`, with `layoutScroll`', () => {
    // motion asks for both on one element (motion-dom's checkIsScrollRoot): a sticky rail, or a plain <nav>, and the
    // marker flies in from as far away as the page was scrolled, on Back and on Forward.
    const navs = [...shell.matchAll(/<(?:m\.)?nav\b[^>]*>/g)].map(([tag]) => tag);
    expect(navs).toHaveLength(2);
    for (const nav of navs) {
      expect(nav).toMatch(/^<m\.nav\s+layoutScroll\s/);
      const classes = nav.match(/className="([^"]*)"/)![1]!.split(' ');
      expect(classes).toContain('fixed');
      expect(classes.filter((name) => /(^|:)(sticky|relative|static)$/.test(name))).toEqual([]);
    }
    // Every item with a marker is inside one of them.
    const outside = shell.slice(shell.indexOf('export function Shell')).replace(/<m\.nav\b[\s\S]*?<\/m\.nav>/g, '');
    expect(outside).not.toContain('<NavItem');
  });

  it('leaves the rail’s empty column out of what the browser holds on to while the page changes above', () => {
    // The first thing on the screen is the browser's anchor. This column is as tall as the page and never moves: with it
    // as the anchor, a sentence that came in above pushed down what the user was reading, on every wide screen.
    const column = shell.match(/<div className="([^"]*)">\s*<m\.nav\b[^>]*on-rail/)![1]!.split(' ');
    expect(column).toContain('[overflow-anchor:none]');
    expect(shell.match(/overflow-anchor/g)).toHaveLength(1);
  });

  it('is printed with its rail once, not on every page', () => {
    const rail = shell.match(/<m\.nav\b[^>]*on-rail[^>]*>/)![0];
    expect(rail).toMatch(/[ "]print:absolute[ "]/);
  });
});
